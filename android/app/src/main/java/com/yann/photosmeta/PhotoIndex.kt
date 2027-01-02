package com.yann.photosmeta

import android.Manifest
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import android.util.Log
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import org.json.JSONObject
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.ExecutorCompletionService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Index of the phone's photos and videos (SQLite, app storage): MediaStore row + the metadata read by MetaReader
 * (ExifTool names, parsed by the page). A sync lists MediaStore (a light query) and reads again only the files that
 * are new or changed (size, date, MediaStore generation) and drops the ones that are gone. Every row change gets a
 * sequence number, so the page asks only for what changed since it last asked.
 */
class PhotoIndex private constructor(ctx: Context) {
    private val app = ctx.applicationContext
    private val db: SQLiteDatabase = Helper(app).writableDatabase
    private val listeners = CopyOnWriteArrayList<(JSONObject) -> Unit>()
    private val bg = Executors.newSingleThreadExecutor()
    private val lock = Object()
    @Volatile private var running = false
    @Volatile private var again = false
    @Volatile private var done = 0
    @Volatile private var total = 0
    @Volatile private var lastEvent = 0L

    fun addListener(l: (JSONObject) -> Unit) { listeners.add(l) }
    fun removeListener(l: (JSONObject) -> Unit) { listeners.remove(l) }
    private fun emit(o: JSONObject) { for (l in listeners) try { l(o) } catch (e: Exception) { Log.w(TAG, "listener", e) } }

    private class Helper(c: Context) : SQLiteOpenHelper(c, "index.db", null, 1) {
        override fun onCreate(db: SQLiteDatabase) {
            db.execSQL("CREATE TABLE media(id INTEGER PRIMARY KEY, uri TEXT, rel TEXT, name TEXT, mime TEXT, size INTEGER, mtime INTEGER, " +
                "gen INTEGER, taken INTEGER, w INTEGER, h INTEGER, dur INTEGER, meta TEXT, seq INTEGER, parser INTEGER)")
            db.execSQL("CREATE INDEX media_seq ON media(seq)")
            db.execSQL("CREATE TABLE gone(id INTEGER PRIMARY KEY, seq INTEGER)")
            db.execSQL("CREATE TABLE excl(rel TEXT PRIMARY KEY)")
            db.execSQL("CREATE TABLE kv(k TEXT PRIMARY KEY, v TEXT)")
        }
        override fun onUpgrade(db: SQLiteDatabase, old: Int, new: Int) {
            for (t in listOf("media", "gone", "excl", "kv")) db.execSQL("DROP TABLE IF EXISTS $t")
            onCreate(db)
        }
    }

    // --- Settings and state

    private fun kv(k: String): String? = db.rawQuery("SELECT v FROM kv WHERE k = ?", arrayOf(k)).use { if (it.moveToFirst()) it.getString(0) else null }
    private fun setKv(k: String, v: String) { db.insertWithOnConflict("kv", null, ContentValues().apply { put("k", k); put("v", v) }, SQLiteDatabase.CONFLICT_REPLACE) }
    // Sequence number of the last change. Every writer (sync, reindex after a save) takes dbLock, reads it from kv,
    // numbers its rows and stores it back in the same transaction.
    private val dbLock = Object()
    private var seq: Long = 0
    private fun loadSeq() { seq = kv("seq")?.toLongOrNull() ?: 0 }
    private fun nextSeq(): Long { seq++; return seq }

    fun excluded(): List<String> = db.rawQuery("SELECT rel FROM excl ORDER BY rel", null).use { c -> buildList { while (c.moveToNext()) add(c.getString(0)) } }

    fun setExcluded(rel: String, on: Boolean) {
        val r = normRel(rel)
        if (on) db.insertWithOnConflict("excl", null, ContentValues().apply { put("rel", r) }, SQLiteDatabase.CONFLICT_IGNORE)
        else db.delete("excl", "rel = ?", arrayOf(r))
        requestSync()
    }

    fun background(): Boolean = kv("bg") != "0"

    /** Update and analyses while charging (WorkManager); on by default. */
    fun setBackground(on: Boolean) { setKv("bg", if (on) "1" else "0"); scheduleBackground() }

    /** Battery level (%) from which the work put off to a charge may start; 0 = any. */
    fun level(): Int = kv("level")?.toIntOrNull() ?: 50
    fun setLevel(v: Int) { setKv("level", v.coerceIn(0, 100).toString()) }
    private fun battery() = app.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    fun plugged(): Boolean = (battery()?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0
    fun charged(): Boolean {
        val i = battery() ?: return true
        val now = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        return now < 0 || now * 100 >= level() * i.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
    }

    fun scheduleBackground() {
        val wm = WorkManager.getInstance(app)
        wm.cancelUniqueWork(OLD); wm.cancelAllWorkByTag("$OLD-next") // older versions: once a day, at night
        if (background()) scheduleCharge(0, how = ExistingWorkPolicy.KEEP) else wm.cancelUniqueWork(WORK)
    }
    private fun charging() = Constraints.Builder().setRequiresCharging(true).build()

    /**
     * The next update and analyses, as soon as the phone charges, after a pause (ms). session > 1: goes on with the work left,
     * t0 = start of the first one. how: APPEND_OR_REPLACE from the work itself (REPLACE would cancel it), REPLACE from elsewhere.
     */
    fun scheduleCharge(after: Long, session: Int = 1, t0: Long = 0, how: ExistingWorkPolicy = ExistingWorkPolicy.REPLACE) {
        if (!background()) return
        WorkManager.getInstance(app).enqueueUniqueWork(WORK, how,
            OneTimeWorkRequestBuilder<IndexWorker>().setConstraints(charging()).setInitialDelay(after, TimeUnit.MILLISECONDS)
                .setInputData(workDataOf("session" to session, "t0" to t0)).build())
    }

    /** Saves put off to a charge by the page: not before when (ms), 0 = none. */
    fun saves(): Long = kv("savesAt")?.toLongOrNull() ?: 0
    fun setSaves(at: Long) { setKv("savesAt", at.toString()) }
    /** Stopped by the user in the middle: not again before a while. */
    fun holdSaves() { setKv("savesHold", (System.currentTimeMillis() + HOLD_MS).toString()) }

    /** Plans them, whatever the analyses' setting is. after: pause before trying again. Never replaces the work that calls it (slot). */
    fun scheduleSaves(after: Long = 0) {
        val wm = WorkManager.getInstance(app)
        val at = saves()
        val hold = kv("savesHold")?.toLongOrNull() ?: 0
        if (at <= 0) { for (s in 0..1) wm.cancelUniqueWork("$SAVES-$s"); return }
        val s = 1 - slot
        wm.enqueueUniqueWork("$SAVES-$s", ExistingWorkPolicy.REPLACE,
            OneTimeWorkRequestBuilder<IndexWorker>().setConstraints(charging()).setInitialDelay(maxOf(maxOf(at, hold) - System.currentTimeMillis(), after, 0L), TimeUnit.MILLISECONDS)
                .setInputData(workDataOf("slot" to s)).build())
    }

    fun status(): JSONObject {
        val count = db.rawQuery("SELECT COUNT(*) FROM media", null).use { if (it.moveToFirst()) it.getLong(0) else 0 }
        return JSONObject().put("count", count).put("running", running).put("done", done).put("total", total)
            .put("last", kv("last")?.toLongOrNull() ?: 0).put("bg", background()).put("level", level()).put("perm", canRead())
            .put("seq", kv("seq")?.toLongOrNull() ?: 0).put("media", try { MediaStore.getVersion(app) } catch (e: Exception) { "" })
            .put("facesAt", kv("facesAt")?.toLongOrNull() ?: 0).put("facesN", kv("facesN")?.toLongOrNull() ?: 0)
            .put("checksAt", kv("checksAt")?.toLongOrNull() ?: 0).put("checksN", kv("checksN")?.toLongOrNull() ?: 0)
            .put("dupsAt", kv("dupsAt")?.toLongOrNull() ?: 0).put("dupsN", kv("dupsN")?.toLongOrNull() ?: 0)
    }

    /** Last analysis of faces while charging (NightFaces): when, and how many photos. */
    fun noteFaces(n: Int, add: Boolean) = note("faces", n, add)
    /** Last check of the files while charging: when, and how many. */
    fun noteChecks(n: Int, add: Boolean) = note("checks", n, add)
    /** Last preparation while charging of the duplicates: when, and how many photos. */
    fun noteDups(n: Int, add: Boolean) = note("dups", n, add)
    // add: a later session of the same charge, counted with the others
    private fun note(k: String, n: Int, add: Boolean) {
        setKv("${k}At", System.currentTimeMillis().toString())
        setKv("${k}N", (n + (if (add) kv("${k}N")?.toIntOrNull() ?: 0 else 0)).toString())
    }

    private fun granted(p: String) = app.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    fun canRead(): Boolean = if (Build.VERSION.SDK_INT >= 33)
        granted(Manifest.permission.READ_MEDIA_IMAGES) || granted(Manifest.permission.READ_MEDIA_VIDEO) || granted(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
        else granted(Manifest.permission.READ_EXTERNAL_STORAGE)
    private fun original(): Boolean = granted(Manifest.permission.ACCESS_MEDIA_LOCATION)

    // --- Sync

    /** Runs a sync in the background (or once more after the one running). */
    fun requestSync() {
        synchronized(lock) { if (running) { again = true; return } }
        bg.execute { sync() }
    }

    private class Row(val id: Long, val uri: Uri, val rel: String, val name: String, val mime: String, val size: Long,
        val mtime: Long, val gen: Long, val taken: Long, val w: Int, val h: Int, val dur: Long)

    /** Reads what changed since the last sync. Blocking; one at a time. */
    fun sync() {
        synchronized(lock) { if (running) { again = true; return }; running = true; again = false }
        try {
            do {
                again = false
                runSync()
            } while (again)
        } catch (e: Exception) {
            Log.w(TAG, "sync", e)
            emit(JSONObject().put("event", "idx").put("running", false).put("error", e.toString()))
        } finally {
            synchronized(lock) { running = false }
            emit(status().put("event", "idx"))
        }
    }

    private fun runSync() {
        if (!canRead()) return
        // A new MediaStore database (reset, restore) gives other ids: start again.
        val version = MediaStore.getVersion(app)
        if (kv("version") != version) {
            clearAll()
            setKv("version", version)
        }
        val rows = listMedia()
        val known = HashMap<Long, LongArray>() // id → size, mtime, gen, parser
        db.rawQuery("SELECT id, size, mtime, gen, parser FROM media", null).use { c ->
            while (c.moveToNext()) known[c.getLong(0)] = longArrayOf(c.getLong(1), c.getLong(2), c.getLong(3), c.getLong(4))
        }
        val seen = HashSet<Long>(rows.size * 2)
        val todo = ArrayList<Row>()
        for (r in rows) {
            seen.add(r.id)
            val k = known[r.id]
            if (k == null || k[0] != r.size || k[1] != r.mtime || k[2] != r.gen || k[3] != MetaReader.VERSION.toLong()) todo.add(r)
        }
        val gone = known.keys.filter { it !in seen }
        if (gone.isNotEmpty()) synchronized(dbLock) {
            db.beginTransaction()
            try {
                loadSeq()
                for (id in gone) {
                    db.delete("media", "id = ?", arrayOf(id.toString()))
                    db.insertWithOnConflict("gone", null, ContentValues().apply { put("id", id); put("seq", nextSeq()) }, SQLiteDatabase.CONFLICT_REPLACE)
                }
                setKv("seq", seq.toString())
                db.setTransactionSuccessful()
            } finally { db.endTransaction() }
        }
        // Newest first: the photos the user is most likely to look for are ready first.
        todo.sortByDescending { maxOf(it.taken, it.mtime * 1000) }
        total = todo.size; done = 0
        progress(true)
        if (todo.isNotEmpty()) readAll(todo)
        setKv("last", System.currentTimeMillis().toString())
    }

    /** Reads the files on a few threads; rows are written in batches. */
    private fun readAll(todo: List<Row>) {
        val threads = (Runtime.getRuntime().availableProcessors() - 2).coerceIn(2, 6) // mostly waiting for the storage
        val pool = Executors.newFixedThreadPool(threads)
        try {
            val cs = ExecutorCompletionService<Pair<Row, String>>(pool)
            var next = 0; var inFlight = 0
            val batch = ArrayList<Pair<Row, String>>(100)
            fun submit() { val r = todo[next++]; inFlight++; cs.submit { r to read(r) } }
            while (next < todo.size && inFlight < 4 * threads) submit()
            while (inFlight > 0) {
                val res = cs.take().get(); inFlight--
                batch.add(res)
                if (next < todo.size) submit()
                if (batch.size >= 100 || inFlight == 0) { write(batch); done += batch.size; batch.clear(); progress(inFlight == 0) }
            }
        } finally { pool.shutdownNow() }
    }

    private fun write(batch: List<Pair<Row, String>>) = synchronized(dbLock) {
        db.beginTransaction()
        try {
            loadSeq()
            for ((r, meta) in batch) {
                db.insertWithOnConflict("media", null, ContentValues().apply {
                    put("id", r.id); put("uri", r.uri.toString()); put("rel", r.rel); put("name", r.name); put("mime", r.mime)
                    put("size", r.size); put("mtime", r.mtime); put("gen", r.gen); put("taken", r.taken); put("w", r.w); put("h", r.h)
                    put("dur", r.dur); put("meta", meta); put("seq", nextSeq()); put("parser", MetaReader.VERSION)
                }, SQLiteDatabase.CONFLICT_REPLACE)
                db.delete("gone", "id = ?", arrayOf(r.id.toString()))
            }
            setKv("seq", seq.toString())
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }

    private fun progress(force: Boolean) {
        val now = System.currentTimeMillis()
        if (!force && now - lastEvent < 400) return
        lastEvent = now
        emit(JSONObject().put("event", "idx").put("running", true).put("done", done).put("total", total)
            .put("seq", seq))
    }

    /** The metadata of one file, as JSON (ExifTool names); "{}" when it cannot be read. */
    private fun read(r: Row): String = try {
        val pfd = open(r.uri)
        ParcelFileDescriptor.AutoCloseInputStream(pfd).use { s -> Json.write(MetaReader.read(ChannelSrc(s.channel))) }
    } catch (e: Exception) {
        Log.w(TAG, "read ${r.name}", e); "{}"
    }

    /** The original file (GPS position kept) when the app may have it. */
    private fun open(u: Uri): ParcelFileDescriptor {
        if (original()) {
            try { app.contentResolver.openFileDescriptor(MediaStore.setRequireOriginal(u), "r")?.let { return it } }
            catch (e: Exception) { /* not allowed: the redacted file */ }
        }
        return app.contentResolver.openFileDescriptor(u, "r") ?: throw java.io.FileNotFoundException(u.toString())
    }

    // all: excluded and hidden folders too
    private fun listMedia(where: String? = null, args: Array<String>? = null, all: Boolean = false): List<Row> {
        val cols = mutableListOf(MediaStore.Files.FileColumns._ID, MediaStore.Files.FileColumns.MEDIA_TYPE,
            MediaStore.MediaColumns.MIME_TYPE, MediaStore.MediaColumns.RELATIVE_PATH, MediaStore.MediaColumns.DISPLAY_NAME,
            MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_MODIFIED, MediaStore.MediaColumns.DATE_TAKEN,
            MediaStore.MediaColumns.WIDTH, MediaStore.MediaColumns.HEIGHT, MediaStore.MediaColumns.DURATION,
            MediaStore.MediaColumns.VOLUME_NAME)
        if (Build.VERSION.SDK_INT >= 30) cols.add(MediaStore.MediaColumns.GENERATION_MODIFIED)
        var sel = MEDIA
        if (Build.VERSION.SDK_INT < 30) sel += " AND ${MediaStore.MediaColumns.IS_PENDING} = 0"
        if (where != null) sel += " AND ($where)"
        val excl = excluded()
        val out = ArrayList<Row>()
        app.contentResolver.query(MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL), cols.toTypedArray(), sel, args, null)?.use { c ->
            while (c.moveToNext()) {
                val name = c.getString(4) ?: continue
                val rel = normRel(c.getString(3) ?: "")
                if (!all && !indexable(name, rel, excl)) continue
                val id = c.getLong(0)
                val vol = c.getString(11) ?: MediaStore.VOLUME_EXTERNAL
                val video = c.getInt(1) == MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO
                val coll = when {
                    video -> MediaStore.Video.Media.getContentUri(vol)
                    c.getInt(1) == MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE -> MediaStore.Images.Media.getContentUri(vol)
                    else -> MediaStore.Files.getContentUri(vol)
                }
                out.add(Row(id, ContentUris.withAppendedId(coll, id), rel, name, c.getString(2) ?: "", c.getLong(5), c.getLong(6),
                    if (cols.size > 12) c.getLong(12) else 0, if (c.isNull(7)) 0 else c.getLong(7), c.getInt(8), c.getInt(9),
                    if (c.isNull(10)) 0 else c.getLong(10)))
            }
        }
        return out
    }

    /** Folders of the phone that hold photos or videos (excluded ones too): rel → count. */
    fun folders(): JSONObject {
        val counts = HashMap<String, Int>()
        val sel = MEDIA
        app.contentResolver.query(MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL),
            arrayOf(MediaStore.MediaColumns.RELATIVE_PATH, MediaStore.MediaColumns.DISPLAY_NAME), sel, null, null)?.use { c ->
            while (c.moveToNext()) {
                val rel = normRel(c.getString(0) ?: ""); val name = c.getString(1) ?: continue
                if (!indexable(name, rel, emptyList())) continue
                counts[rel] = (counts[rel] ?: 0) + 1
            }
        }
        val list = org.json.JSONArray()
        for ((k, v) in counts) list.put(org.json.JSONArray().put(k).put(v))
        return JSONObject().put("folders", list).put("excluded", org.json.JSONArray(excluded()))
    }

    /** Rows changed after `after` (sequence number), oldest first, as JSON text (metadata inlined as is). */
    fun rows(after: Long, limit: Int): String {
        val b = StringBuilder(limit * 900)
        var last = after; var n = 0
        b.append("{\"rows\":[")
        db.rawQuery("SELECT id, uri, rel, name, mime, size, mtime, taken, w, h, dur, seq, meta FROM media WHERE seq > ? ORDER BY seq LIMIT ?",
            arrayOf(after.toString(), limit.toString())).use { c ->
            while (c.moveToNext()) {
                if (n++ > 0) b.append(',')
                appendRow(b, c)
                last = maxOf(last, c.getLong(11))
            }
        }
        b.append("],\"gone\":[")
        var g = 0
        var goneMax = after
        db.rawQuery("SELECT id, seq FROM gone WHERE seq > ?", arrayOf(after.toString())).use { c ->
            while (c.moveToNext()) { if (g++ > 0) b.append(','); b.append(c.getLong(0)); goneMax = maxOf(goneMax, c.getLong(1)) }
        }
        val more = n >= limit
        // When this is the last page, the page has everything up to the newest change (removals included).
        if (!more) last = maxOf(last, goneMax)
        b.append("],\"seq\":").append(last).append(",\"more\":").append(more).append('}')
        return b.toString()
    }

    private fun appendRow(b: StringBuilder, c: android.database.Cursor) {
        b.append('[').append(c.getLong(0)).append(',').append(JSONObject.quote(c.getString(1))).append(',')
            .append(JSONObject.quote(c.getString(2))).append(',').append(JSONObject.quote(c.getString(3))).append(',')
            .append(JSONObject.quote(c.getString(4))).append(',').append(c.getLong(5)).append(',').append(c.getLong(6)).append(',')
            .append(c.getLong(7)).append(',').append(c.getInt(8)).append(',').append(c.getInt(9)).append(',')
            .append(c.getLong(10)).append(',').append(c.getLong(11)).append(',').append(c.getString(12) ?: "{}").append(']')
    }

    /** Rows of some photos at once (shared to the app), those of the index only → as rows(), without « gone ». */
    fun rowsOf(uris: List<Uri>): String {
        val b = StringBuilder("{\"rows\":[")
        var n = 0
        for (ids in uris.mapNotNull { it.lastPathSegment?.toLongOrNull() }.distinct().chunked(500)) {
            db.rawQuery("SELECT id, uri, rel, name, mime, size, mtime, taken, w, h, dur, seq, meta FROM media WHERE id IN (${ids.joinToString(",")})", null).use { c ->
                while (c.moveToNext()) { if (n++ > 0) b.append(','); appendRow(b, c) }
            }
        }
        return b.append("]}").toString()
    }

    /** Files as MediaStore has them now, trash left out: { ids: [id] } or { paths: [[folder, name]] } → rows as rows(), without metadata. */
    fun find(j: JSONObject): String {
        val ids = j.optJSONArray("ids")
        val paths = j.optJSONArray("paths")
        val found = ArrayList<Row>()
        if (ids != null && ids.length() > 0) found.addAll(listMedia("${MediaStore.Files.FileColumns._ID} IN (${(0 until ids.length()).joinToString(",") { ids.getLong(it).toString() }})", null, true))
        if (paths != null) for (i in 0 until paths.length()) {
            val p = paths.getJSONArray(i)
            found.addAll(listMedia("${MediaStore.MediaColumns.RELATIVE_PATH} = ? AND ${MediaStore.MediaColumns.DISPLAY_NAME} = ?", arrayOf(normRel(p.getString(0)).ifEmpty { "/" }, p.getString(1)), true))
        }
        val out = org.json.JSONArray()
        for (r in found) out.put(org.json.JSONArray().put(r.id).put(r.uri.toString()).put(r.rel).put(r.name).put(r.mime).put(r.size).put(r.mtime)
            .put(r.taken).put(r.w).put(r.h).put(r.dur).put(0).put(JSONObject()))
        return JSONObject().put("rows", out).toString()
    }

    /** Reads again some files now (after the page saved them); returns the new sequence number. */
    fun reindex(uris: List<Uri>): Long {
        val ids = uris.mapNotNull { try { ContentUris.parseId(it) } catch (e: Exception) { null } }
        if (ids.isNotEmpty()) {
            val rows = listMedia("${MediaStore.Files.FileColumns._ID} IN (${ids.joinToString(",")})")
            write(rows.map { it to read(it) })
        }
        return kv("seq")?.toLongOrNull() ?: 0
    }

    /** A folder renamed by the app: its rows (and its exclusions) take the new path at once, without reading the files again. */
    fun folderRenamed(from: String, to: String) {
        val a = normRel(from)
        val b = normRel(to)
        synchronized(dbLock) {
            db.beginTransaction()
            try {
                loadSeq()
                val rows = ArrayList<Pair<Long, String>>()
                db.rawQuery("SELECT id, rel FROM media WHERE substr(rel, 1, ${a.length}) = ?", arrayOf(a)).use { c ->
                    while (c.moveToNext()) rows.add(c.getLong(0) to c.getString(1))
                }
                for ((id, rel) in rows) db.update("media", ContentValues().apply { put("rel", b + rel.substring(a.length)); put("seq", nextSeq()) }, "id = ?", arrayOf(id.toString()))
                for (e in excluded().filter { it.startsWith(a) }) {
                    db.delete("excl", "rel = ?", arrayOf(e))
                    db.insertWithOnConflict("excl", null, ContentValues().apply { put("rel", b + e.substring(a.length)) }, SQLiteDatabase.CONFLICT_IGNORE)
                }
                setKv("seq", seq.toString())
                db.setTransactionSuccessful()
            } finally { db.endTransaction() }
        }
    }

    /** Forgets everything and reads every file again. */
    fun reset() {
        clearAll()
        requestSync()
    }

    private fun clearAll() = synchronized(dbLock) {
        db.beginTransaction()
        try {
            loadSeq()
            db.rawQuery("SELECT id FROM media", null).use { c ->
                while (c.moveToNext()) db.insertWithOnConflict("gone", null, ContentValues().apply { put("id", c.getLong(0)); put("seq", nextSeq()) }, SQLiteDatabase.CONFLICT_REPLACE)
            }
            db.delete("media", null, null)
            setKv("seq", seq.toString())
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }

    companion object {
        const val TAG = "PhotosMetaIndex"
        private const val WORK = "photos-charge"
        private const val OLD = "photos-index"
        /** Pause before looking again: battery too low, app on screen or phone unplugged, everything done, stopped by the user. */
        const val LOW_MS = 10 * 60_000L
        const val AGAIN_MS = 5 * 60_000L
        const val REST_MS = 3 * 3600_000L
        const val HOLD_MS = 6 * 3600_000L
        private const val SAVES = "photos-saves"
        /** Slot of the saves' work now running: the next one takes the other. */
        @Volatile var slot = 0
        @Volatile private var inst: PhotoIndex? = null
        fun get(ctx: Context): PhotoIndex = inst ?: synchronized(this) { inst ?: PhotoIndex(ctx).also { inst = it } }

        private val EXTS = setOf("heic", "heif", "hif", "jpg", "jpeg", "png", "tif", "tiff", "webp", "dng", "mp4", "mov", "m4v", "3gp", "mts", "m2ts")
        /** Photos and videos; camcorder videos too, which some phones do not count among them. */
        private val MEDIA = "(${MediaStore.Files.FileColumns.MEDIA_TYPE} IN (${MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE}, ${MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO}) OR " +
            "${MediaStore.MediaColumns.DISPLAY_NAME} LIKE '%.mts' OR ${MediaStore.MediaColumns.DISPLAY_NAME} LIKE '%.m2ts')"

        /** "DCIM/Camera/" (always ending with /; "" for the root of the storage). */
        fun normRel(r: String): String { val t = r.trim().trim('/'); return if (t.isEmpty()) "" else "$t/" }

        /** A file the page can open, outside hidden folders, backup copies (_originaux) and excluded folders. */
        fun indexable(name: String, rel: String, excl: List<String>): Boolean {
            val ext = name.substringAfterLast('.', "").lowercase()
            if (ext !in EXTS || name.startsWith(".")) return false
            if (rel.split('/').any { it.startsWith(".") || it == "_originaux" }) return false
            return excl.none { rel.startsWith(it) }
        }
    }
}

/**
 * Update of the index as soon as the phone charges and its battery has reached the level asked (PhotoIndex.level()), then, with
 * the time left (a worker gets 10 minutes), the saves put off, the faces and the file check (NightFaces), unless the app is on
 * screen. While there is work left and it goes forward, another session follows after a pause, at most SESSIONS in a row. When the
 * user allowed it, AnalysisService does that work in one go instead. Two kinds: the update (one after the other, scheduleCharge())
 * and the saves (« slot », scheduleSaves()).
 */
class IndexWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {
    override fun doWork(): Result {
        val t0 = System.currentTimeMillis()
        val index = PhotoIndex.get(applicationContext)
        val mine = inputData.getInt("slot", -1) // ≥ 0: saves put off
        if (mine >= 0) { PhotoIndex.slot = mine; if (index.saves() <= 0) return Result.success() }
        var session = inputData.getInt("session", 1)
        var first = inputData.getLong("t0", 0)
        if (session <= 1 || t0 - first > NIGHT_MS) { session = 1; first = t0 } // left over from another charge: a new one
        // Stopped by Android (phone unplugged): it starts this same work again at the next charge
        fun next(after: Long, session: Int = 1) {
            if (mine < 0 && !isStopped) index.scheduleCharge(after, session, first, ExistingWorkPolicy.APPEND_OR_REPLACE)
        }
        fun saves(after: Long) { if (index.saves() > 0) index.scheduleSaves(after) }
        Log.i(PhotoIndex.TAG, "work: slot $mine, session $session, level ${index.charged()}, plugged ${index.plugged()}, busy ${busy.get()}, visible ${MainActivity.visible}")
        if (!index.charged()) { next(PhotoIndex.LOW_MS, session); if (mine >= 0) saves(PhotoIndex.LOW_MS); return Result.success() }
        if (!busy.compareAndSet(false, true)) { next(PhotoIndex.AGAIN_MS, session); if (mine >= 0) saves(PhotoIndex.AGAIN_MS); return Result.success() }
        var after = PhotoIndex.REST_MS
        var then = 1
        try {
            if (AnalysisService.running) { after = PhotoIndex.AGAIN_MS; if (mine >= 0) return Result.success() }
            index.sync()
            if (AnalysisService.running) { after = PhotoIndex.AGAIN_MS; return Result.success() } // an analysis is already going on
            // Allowed by the user (battery without restriction): one long analysis with a notification, which plans the next one at its end
            if (session == 1 && index.canRead() && !MainActivity.visible && AnalysisService.startNight(applicationContext)) return Result.success()
            val stop = { isStopped || MainActivity.visible || !index.plugged() }
            val left = 9 * 60_000L - (System.currentTimeMillis() - t0)
            var more = left <= 90_000L // the index took all the time
            if (!more && !stop()) {
                try { more = NightFaces.run(applicationContext, left, session > 1, stop) } catch (e: Exception) { Log.w(PhotoIndex.TAG, "night", e) }
            }
            if (stop()) after = PhotoIndex.AGAIN_MS
            else if (more && session < SESSIONS) {
                after = 3 * 60_000L; then = session + 1
                if (mine >= 0) index.scheduleCharge(after, then, first)
            }
        } finally {
            busy.set(false)
            next(after, then)
            // What was not written (app opened, phone unplugged) or not due yet; also looked at again after AnalysisService
            saves(PhotoIndex.AGAIN_MS)
        }
        return Result.success()
    }
    companion object {
        private const val SESSIONS = 6
        private const val NIGHT_MS = 10 * 3600_000L
        private val busy = AtomicBoolean(false)
    }
}
