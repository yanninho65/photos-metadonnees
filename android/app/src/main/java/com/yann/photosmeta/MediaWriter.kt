package com.yann.photosmeta

import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Writes the phone's files for the page: contents, name, copy of the original. One write at a time per object. Used by the app
 * (MainActivity) and by the page of the night (NightFaces: saves put off by the user), which can ask nothing: « Accès à tous les fichiers ».
 */
class MediaWriter(private val ctx: Context, private val files: MediaFiles) {
    private val cr get() = ctx.contentResolver
    private var tmp: File? = null
    private var out: FileOutputStream? = null
    private var uri: Uri? = null

    // Left by a write the phone cut short
    init { ctx.cacheDir.listFiles { x -> x.name.endsWith(".tmp") && System.currentTimeMillis() - x.lastModified() > 864e5 }?.forEach { it.delete() } }

    // --- Writing: chunks into a temporary file, then copied over the document

    fun begin(u: Uri): Boolean {
        close()
        val f = File.createTempFile("write", ".tmp", ctx.cacheDir)
        tmp = f; out = FileOutputStream(f); uri = u
        return true
    }

    fun chunk(bytes: ByteArray) {
        try { out?.write(bytes) } catch (e: Exception) { Log.w(MainActivity.TAG, "chunk", e); close() }
    }

    fun close() {
        try { out?.close() } catch (_: Exception) {}
        tmp?.delete()
        out = null; tmp = null; uri = null
    }

    fun end(u: Uri): JSONObject {
        val tmp = this.tmp
        val out = this.out
        if (tmp == null || out == null || uri != u) { close(); throw MainActivity.FsError("Écriture interrompue", "InvalidStateError") }
        try {
            out.close()
            cr.openOutputStream(u, "wt")?.use { dst -> tmp.inputStream().use { it.copyTo(dst, 1 shl 20) } }
                ?: throw MainActivity.FsError("Écriture impossible", "NotAllowedError")
        } finally {
            tmp.delete(); this.out = null; this.tmp = null; uri = null
        }
        if (u.authority == MediaStore.AUTHORITY) rescan(u)
        return files.entry(u)
    }

    // --- New video beside another file (camcorder video converted by the page): chunks into a file of the same folder, seen by
    // nobody until it is whole, then named. Nothing is replaced: a name already taken gets _1, _2…

    private var aside: File? = null

    fun beginNew(src: Uri): Boolean {
        close()
        val info = info(src) ?: throw MainActivity.FsError("Vidéo introuvable", "NotFoundError")
        val from = info.data?.let { File(it) }
        // left by a conversion the phone cut short
        if (allFiles()) from?.parentFile?.listFiles { x -> x.name.startsWith(".conversion-") && x.name.endsWith(".tmp") && System.currentTimeMillis() - x.lastModified() > 864e5 }?.forEach { it.delete() }
        val f = if (allFiles() && from?.parentFile?.canWrite() == true) File(from.parentFile, ".conversion-${System.nanoTime()}.tmp") else File.createTempFile("conv", ".tmp", ctx.cacheDir)
        val need = from?.length() ?: 0L
        if (need > 0 && (f.parentFile?.usableSpace ?: 0L) < need + (64L shl 20)) { f.delete(); throw MainActivity.FsError("Pas assez de place sur le téléphone", "QuotaExceededError") }
        aside = from; tmp = f; out = FileOutputStream(f); uri = src
        return true
    }

    /** The page waits for this from time to time: what it sent is on the disk. */
    fun sync(): Boolean { if (out == null) throw MainActivity.FsError("Écriture interrompue", "InvalidStateError"); return true }

    private fun videoMime(name: String) = if (name.endsWith(".mov", true)) "video/quicktime" else "video/mp4"

    fun endNew(src: Uri, name: String, head: ByteArray): JSONObject {
        val f = tmp; val o = out; val from = aside
        if (f == null || o == null || uri != src) { close(); throw MainActivity.FsError("Écriture interrompue", "InvalidStateError") }
        try {
            o.flush(); o.fd.sync(); o.close()
            java.io.RandomAccessFile(f, "rw").use { it.seek(0); it.write(head); it.fd.sync() }
            if (from != null && f.parentFile == from.parentFile) {
                val dst = DirMerge.freeFile(from.parentFile!!, name)
                if (!f.renameTo(dst)) throw MainActivity.FsError("Écriture impossible", "NotAllowedError")
                dst.setLastModified(from.lastModified())
                val done = java.util.concurrent.CountDownLatch(1); var got: Uri? = null
                MediaScannerConnection.scanFile(ctx, arrayOf(dst.path), arrayOf(videoMime(name))) { _, u -> got = u; done.countDown() }
                done.await(60, java.util.concurrent.TimeUnit.SECONDS)
                return files.entry(got ?: Uri.fromFile(dst))
            }
            val rel = info(src)?.rel ?: throw MainActivity.FsError("Dossier inconnu", "NotFoundError")
            val dst = cr.insert(MediaStore.Video.Media.getContentUri(MediaStore.getVolumeName(src)), ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, name); put(MediaStore.MediaColumns.MIME_TYPE, videoMime(name))
                put(MediaStore.MediaColumns.RELATIVE_PATH, rel); put(MediaStore.MediaColumns.IS_PENDING, 1)
            }) ?: throw MainActivity.FsError("Écriture impossible", "NotAllowedError")
            try {
                (cr.openOutputStream(dst, "w") ?: throw MainActivity.FsError("Écriture impossible", "NotAllowedError")).use { w -> f.inputStream().use { it.copyTo(w, 1 shl 20) } }
                cr.update(dst, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            } catch (e: Exception) { try { cr.delete(dst, null, null) } catch (_: Exception) {}; throw e }
            return files.entry(dst)
        } finally { close(); aside = null }
    }

    /** A conversion that did not read back as it was written: only a file made just before by endNew(). */
    fun dropNew(u: Uri): Boolean = try { cr.delete(u, null, null) > 0 } catch (e: Exception) { Log.w(MainActivity.TAG, "drop", e); false }

    class Info(val name: String, val mime: String, val rel: String?, val data: String?)

    fun allFiles() = Build.VERSION.SDK_INT >= 30 && Environment.isExternalStorageManager()
    fun needAllFiles() { if (!allFiles()) throw MainActivity.FsError("Accès à tous les fichiers non autorisé", MainActivity.NEED_ALL) }

    fun info(u: Uri): Info? = cr.query(u, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME,
        MediaStore.MediaColumns.MIME_TYPE, MediaStore.MediaColumns.RELATIVE_PATH, MediaStore.MediaColumns.DATA), null, null, null)
        ?.use { c -> if (c.moveToFirst()) Info(c.getString(0) ?: "", c.getString(1) ?: "", c.getString(2), c.getString(3)) else null }

    /** A folder of the phone from its path under the storage ("DCIM/Vacances"); never outside it nor in Android/. */
    fun cleanRel(rel: String): String {
        val parts = rel.trim('/').split('/')
        if (parts.any { it.isBlank() || it == "." || it == ".." } || parts[0].equals("Android", ignoreCase = true))
            throw MainActivity.FsError("Dossier non autorisé : $rel", "NotAllowedError")
        return parts.joinToString("/")
    }

    /** Moves photos into a folder of the same storage (created if needed). Result: { moved: [uri], errors: [text] }. */
    fun move(uris: List<Uri>, to: String): JSONObject {
        needAllFiles()
        val rel = cleanRel(to)
        val index = PhotoIndex.get(ctx)
        val moved = mutableListOf<Uri>()
        val errors = JSONArray()
        val paths = mutableListOf<String>()
        for (u in uris) {
            val info = info(u)
            val src = info?.data?.let { File(it) }
            if (info == null || src == null || info.rel == null) { errors.put("${info?.name ?: u} : introuvable"); continue }
            val root = src.parentFile?.path?.removeSuffix("/" + info.rel.trim('/')) ?: continue
            val dir = File(root, rel)
            if (dir.path == src.parent) continue
            if (!dir.isDirectory && !dir.mkdirs()) { errors.put("Impossible de créer $rel"); break }
            val dst = DirMerge.freeFile(dir, src.name)
            if (!src.renameTo(dst)) { errors.put("${info.name} : déplacement refusé"); continue }
            moved.add(u); paths.add(src.path); paths.add(dst.path)
        }
        if (paths.isNotEmpty()) MediaScannerConnection.scanFile(ctx, paths.toTypedArray(), null, null)
        index.reindex(moved)
        index.requestSync()
        return JSONObject().put("moved", JSONArray(moved.map { it.toString() })).put("errors", errors)
    }

    /** Lets the Gallery see the new contents (date, place…) at once. */
    private fun rescan(u: Uri) {
        try { info(u)?.data?.let { MediaScannerConnection.scanFile(ctx, arrayOf(it), null, null) } }
        catch (e: Exception) { Log.w(MainActivity.TAG, "scan", e) }
    }

    /** Renames a photo of the phone in its folder; a name already taken there gets _1, _2… */
    fun rename(u: Uri, wanted: String): JSONObject {
        val info = info(u) ?: throw MainActivity.FsError("Photo introuvable", "NotFoundError")
        if (wanted.equals(info.name, ignoreCase = true)) return files.entry(u)
        val taken = mutableSetOf<String>()
        if (info.rel != null) {
            val vol = MediaStore.getVolumeName(u)
            cr.query(MediaStore.Files.getContentUri(vol), arrayOf(MediaStore.MediaColumns.DISPLAY_NAME),
                "${MediaStore.MediaColumns.RELATIVE_PATH} = ?", arrayOf(info.rel), null)?.use { c ->
                while (c.moveToNext()) c.getString(0)?.let { taken.add(it.lowercase()) }
            }
        }
        val dot = wanted.lastIndexOf('.')
        val base = if (dot > 0) wanted.substring(0, dot) else wanted
        val ext = if (dot > 0) wanted.substring(dot) else ""
        var name = wanted
        var n = 1
        while (name.lowercase() in taken && !name.equals(info.name, ignoreCase = true)) name = "${base}_${n++}$ext"
        val cv = ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, name) }
        try {
            if (cr.update(u, cv, null, null) < 1) throw MainActivity.FsError("Impossible de renommer ${info.name}", "NotAllowedError")
        } catch (e: IllegalArgumentException) {
            // MediaStore refuses some folders (outside DCIM, Pictures…): direct file access
            Log.w(MainActivity.TAG, "rename", e); needAllFiles()
            val src = File(info.data ?: throw MainActivity.FsError("Photo introuvable", "NotFoundError"))
            if (!src.renameTo(File(src.parentFile, name))) throw MainActivity.FsError("Impossible de renommer ${info.name}", "NotAllowedError")
        }
        rescan(u)
        return files.entry(u)
    }

    /** Copy of the original (GPS included) into the _originaux subfolder of its folder, before it is replaced. */
    fun backup(u: Uri, dir: String): JSONObject {
        val info = info(u) ?: throw MainActivity.FsError("Photo introuvable", "NotFoundError")
        val rel = info.rel ?: throw MainActivity.FsError("Dossier de ${info.name} inconnu", "NotFoundError")
        val vol = MediaStore.getVolumeName(u)
        val coll = if (info.mime.startsWith("video/")) MediaStore.Video.Media.getContentUri(vol) else MediaStore.Images.Media.getContentUri(vol)
        val cv = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, info.name)
            put(MediaStore.MediaColumns.MIME_TYPE, info.mime)
            put(MediaStore.MediaColumns.RELATIVE_PATH, rel.trimEnd('/') + "/" + dir + "/")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val dst = cr.insert(coll, cv) ?: throw MainActivity.FsError("Copie de ${info.name} impossible", "NotAllowedError")
        try {
            files.openOriginal(u).use { inp ->
                (cr.openOutputStream(dst, "w") ?: throw MainActivity.FsError("Copie de ${info.name} impossible", "NotAllowedError"))
                    .use { inp.copyTo(it, 1 shl 20) }
            }
            cr.update(dst, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
        } catch (e: Exception) {
            try { cr.delete(dst, null, null) } catch (_: Exception) {}
            throw e
        }
        return files.entry(dst)
    }
}
