package com.yann.photosmeta

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.BatteryManager
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import org.json.JSONObject
import java.text.NumberFormat
import java.util.Locale
import kotlin.concurrent.thread

/**
 * Keeps the long analyses (faces, file check, duplicates) and the saving of photos (SAVES: never paused; its changes are kept by the
 * page as it goes, so it goes on off screen too, with « Accès à tous les fichiers » only) going once the app is left: a foreground service with a notification
 * that shows how far they are and stops them. The work itself is done by the page, which tells its progress
 * (op 'job'): the app's own WebView (DAY), or one that is never shown (NightFaces) while charging (NIGHT) or when the app
 * was closed in the middle of an analysis. The app's page is kept awake by PageView. If Android ends the whole app, it
 * starts this service again (START_STICKY, intent null), which goes on off screen with what was kept (KEEP). Pauses when the phone is hot or the battery low.
 */
class AnalysisService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private var lock: PowerManager.WakeLock? = null
    @Volatile private var pause = ""
    @Volatile private var ended = false
    private val power by lazy { getSystemService(PowerManager::class.java) }
    private val notes by lazy { getSystemService(NotificationManager::class.java) }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action
        if (action == STOP) { stopAll(); return START_NOT_STICKY }
        try { startForeground(ID, note(), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) }
        catch (e: Exception) { // today's 6 hours are used up
            Log.w(TAG, "foreground", e)
            // Without this service, in short sessions; once the work that started it is over
            if (action == NIGHT) { val index = PhotoIndex.get(this); main.postDelayed({ index.scheduleCharge(60_000L, 2, System.currentTimeMillis()) }, 5000) }
            if (action == CLOCK) AutoClock.work(applicationContext)
            finish(false)
            return START_NOT_STICKY
        }
        if (inst === this) return START_STICKY
        inst = this; ended = false
        val kept = if (intent == null) keep.getString(KEEP, "") ?: "" else ""
        if (action == NIGHT) keep(NIGHT)
        lock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "photosmeta:analysis").apply { setReferenceCounted(false) }
        tick.run()
        if (action == NIGHT || kept == NIGHT) offScreen("", true)
        else if (action == CLOCK) offScreen(NightFaces.CLOCK, false)
        else if (kept.isNotEmpty()) offScreen(kept, false)
        else if (synchronized(jobs) { jobs.isEmpty() }) endSoon()
        return START_STICKY
    }

    /** The page in a WebView never shown; what: "faces|checks|dups", or "" for the settings; night: the work of a charge. */
    private fun offScreen(what: String, night: Boolean) {
        val timed = what == NightFaces.CLOCK
        val saves = SAVES in what.split("|")
        hidden = true; stopped = false; clock = timed; cutSaves = saves
        if (saves) synchronized(resume) { resume.add(SAVES) } // the app opened meanwhile goes on with it
        thread(name = "analysis") {
            val end = System.currentTimeMillis() + MAX_MS
            val stop = { stopped || ended || MainActivity.visible || (night && !charging()) }
            if (timed) try { PhotoIndex.get(this).sync() } catch (e: Exception) { Log.w(TAG, "sync", e) }
            var more = true
            var round = 0
            while (more && round < (if (saves) 20 else 6) && !stop() && end - System.currentTimeMillis() > 120_000L) {
                more = try { NightFaces.run(this, end - System.currentTimeMillis(), round > 0, stop, what, night) { pause.isNotEmpty() } }
                    catch (e: Exception) { Log.w(TAG, "off screen", e); false }
                round++
                if (more && saves) for (i in 1..10) if (!stop()) Thread.sleep(1000) // ended for want of memory: a moment before the next one
            }
            // The next one: the rest soon (unplugged, app opened: as soon as it charges again), else after a while
            if (night) PhotoIndex.get(this).scheduleCharge(if (stopped) PhotoIndex.HOLD_MS else if (more || stop()) PhotoIndex.AGAIN_MS else PhotoIndex.REST_MS)
            if (timed && !stopped && (more || stop())) AutoClock.plan(applicationContext, true)
            hidden = false; clock = false
            val cut = synchronized(jobs) { if (SAVES !in ofPage) jobs[SAVES] else null } // never told its end
            if (cut != null && saves && !stopped && !MainActivity.visible) tellCut(cut)
            val left = synchronized(jobs) { jobs.keys.retainAll(ofPage); jobs.isNotEmpty() } // the app opened meanwhile may be saving
            if (!MainActivity.visible) synchronized(resume) { resume.clear() } // done: nothing left for the page to go on with
            main.post { if (left && !stopped) { keepJobs(); show(); endSoon() } else finish(!night && !timed && !stopped && !MainActivity.visible) }
        }
    }

    // Every 10 s: heat, battery, notification
    private val tick = object : Runnable {
        override fun run() {
            if (ended) return
            val heat = power.currentThermalStatus
            val battery = getSystemService(BatteryManager::class.java).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
            val was = pause
            pause = when {
                synchronized(jobs) { jobs.isNotEmpty() && jobs.keys.all { it == SAVES } } -> "" // a save goes to its end
                heat >= PowerManager.THERMAL_STATUS_SEVERE || (was == HOT && heat > PowerManager.THERMAL_STATUS_LIGHT) -> HOT
                !charging() && battery in 1..(if (was == LOW) 20 else 15) -> LOW
                else -> ""
            }
            if (pause != was) { since = null; told = SystemClock.elapsedRealtime() }
            if (pause != was) command(if (pause.isEmpty()) "go" else "pause", pause)
            if (pause.isEmpty()) lock?.acquire(MAX_MS) else lock?.release()
            show()
            main.postDelayed(this, 10_000)
        }
    }

    private val keep by lazy { getSharedPreferences("analysis", Context.MODE_PRIVATE) }
    private var keptNow: String? = null
    /** What to go on with if Android ends the app: NIGHT, "saves|faces|checks|dups", or "" (nothing). */
    private fun keep(what: String) { if (what != keptNow) { keptNow = what; keep.edit().putString(KEEP, what).apply() } }

    // Only the phone's photos can be found again without the app's page
    private fun keepJobs() { if (!hidden) keep(if (phone) synchronized(jobs) { jobs.keys.filter { it != SAVES || allFiles() }.joinToString("|") } else "") }

    private fun charging() = PhotoIndex.get(this).plugged()

    private fun show() { if (!ended) try { notes.notify(ID, note()) } catch (e: Exception) { Log.w(TAG, "notify", e) } }

    private fun builder(channel: String): Notification.Builder {
        notes.createNotificationChannel(NotificationChannel(channel, "Analyse et enregistrement", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java).setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, channel).setSmallIcon(R.drawable.ic_stat).setContentIntent(open)
    }

    private fun note(): Notification {
        val l = synchronized(jobs) { jobs.map { Triple(it.key, it.value[0], it.value[1]) } }
        val names = synchronized(jobs) { steps.toMap() }
        val nf = NumberFormat.getIntegerInstance(Locale.FRANCE)
        val counts = l.joinToString(" · ") { "${LABELS[it.first] ?: it.first}${names[it.first]?.let { s -> " · $s" } ?: ""} ${nf.format(it.second)} / ${nf.format(it.third)}" }.ifEmpty { "Préparation…" }
        val silent = (SystemClock.elapsedRealtime() - told) / 60_000L
        val text = when {
            l.isEmpty() || pause.isNotEmpty() -> counts
            silent >= 2 -> "$counts · rien depuis $silent min"
            else -> counts + remaining(l.sumOf { it.third - it.second })
        }
        val stop = PendingIntent.getService(this, 1, Intent(this, AnalysisService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        val saving = l.any { it.first == SAVES }
        val title = when {
            pause.isNotEmpty() -> "Analyse en pause : $pause"
            clock -> "Automatisations"
            saving && l.size > 1 -> "Enregistrement et analyse des photos"
            saving || (l.isEmpty() && (if (hidden) cutSaves else lastSave)) -> "Enregistrement des photos"
            else -> "Analyse des photos"
        }
        val b = builder(CHANNEL).setContentTitle(title).setContentText(text)
            .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setCategory(Notification.CATEGORY_PROGRESS)
            .setProgress(l.sumOf { it.third }, l.sumOf { it.second }, l.isEmpty())
            .addAction(Notification.Action.Builder(null, "Arrêter", stop).build())
        if (android.os.Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        return b.build()
    }

    // Speed since the first count (or the last pause), once it is known well enough
    private fun remaining(left: Int): String {
        val from = since ?: return ""
        val done = from.second - left
        val ms = told - from.first
        if (done < 5 || ms < 20_000L || left <= 0) return ""
        val min = (left.toLong() * ms / done + 59_999L) / 60_000L
        return if (min < 60) " · encore $min min" else " · encore ${min / 60} h ${"%02d".format(min % 60)}"
    }

    private fun stopAll() {
        if (hidden && !cutSaves && synchronized(jobs) { SAVES in jobs && SAVES !in ofPage }) PhotoIndex.get(this).holdSaves()
        stopped = true
        command("stop", "")
        synchronized(jobs) { jobs.clear(); ofPage.clear() }
        synchronized(resume) { resume.clear() }
        finish(false)
    }

    // The next analysis may follow at once
    private fun endSoon() { main.postDelayed({ if (!hidden && synchronized(jobs) { jobs.isEmpty() }) finish(!MainActivity.visible) }, 2000) }

    private fun finish(tell: Boolean) {
        if (ended) return
        ended = true
        main.removeCallbacks(tick)
        if (pause.isNotEmpty()) command("go", "")
        lock?.release()
        keep("")
        if (inst === this) inst = null
        appFree?.invoke()
        stopForeground(STOP_FOREGROUND_REMOVE)
        if (tell && last.isNotEmpty()) try {
            notes.notify(ID + 1, builder(CHANNEL).setContentTitle(if (lastSave) "Enregistrement terminé" else "Analyse terminée").setContentText(last).setAutoCancel(true).build())
        } catch (e: Exception) { Log.w(TAG, "notify", e) }
        stopSelf()
    }

    /** A save cut short that cannot go on by itself: the app proposes the rest when it opens (page: cutOffer()). */
    private fun tellCut(c: IntArray) = try {
        notes.notify(ID + 2, builder(CHANNEL).setContentTitle("Enregistrement interrompu")
            .setContentText("${c[0]} photos enregistrées sur ${c[1]} : ouvrez l'application pour reprendre").setAutoCancel(true).build())
    } catch (e: Exception) { Log.w(TAG, "notify", e) }

    /** Android 15: 6 hours a day at most. */
    override fun onTimeout(startId: Int, fgsType: Int) { stopAll() }

    override fun onDestroy() {
        ended = true
        main.removeCallbacks(tick)
        lock?.release()
        if (inst === this) inst = null
        appFree?.invoke()
        super.onDestroy()
    }

    companion object {
        private const val TAG = "PhotosMetaJob"
        private const val CHANNEL = "analysis"
        private const val ID = 7
        private const val STOP = "stop"
        private const val NIGHT = "night"
        private const val CLOCK = "clock"
        private const val SAVES = "saves"
        private const val KEEP = "going"
        private const val MAX_MS = 5 * 3600_000L + 30 * 60_000L
        private const val HOT = "téléphone chaud"
        private const val LOW = "batterie faible"
        private val LABELS = mapOf("faces" to "Visages", "checks" to "Vérification", "dups" to "Doublons", "conv" to "Conversion", SAVES to "Photos")

        @Volatile private var inst: AnalysisService? = null
        @Volatile private var hidden = false
        @Volatile private var stopped = false
        @Volatile private var clock = false // hidden: the automations of a time of the day
        @Volatile private var cutSaves = false // hidden: goes on with a save cut short
        @Volatile private var phone = false
        @Volatile private var last = ""
        @Volatile private var lastSave = false
        private val jobs = LinkedHashMap<String, IntArray>() // kind → done, total
        private val ofPage = HashSet<String>() // those of the app's page, the others being done off screen (under jobs)
        private val steps = HashMap<String, String>() // kind → name of its step, if any (under jobs)
        private val resume = LinkedHashSet<String>()
        /** Sends a command to the page doing the work (MainActivity, NightFaces). */
        @Volatile var appPage: ((String) -> Unit)? = null
        @Volatile var hiddenPage: ((String) -> Unit)? = null

        /** The service is over: the app's page may sleep again (main thread). */
        @Volatile var appFree: (() -> Unit)? = null
        @Volatile private var told = 0L // last progress (elapsedRealtime)
        @Volatile private var since: Pair<Long, Int>? = null // when the speed is counted from, and what was left then

        val running get() = inst != null
        /** The app's page has an analysis going on. */
        val working get() = running || synchronized(jobs) { jobs.isNotEmpty() }

        private fun command(cmd: String, why: String) {
            val js = "window.__photoMetaJob && __photoMetaJob(${JSONObject.quote(cmd)}, ${JSONObject.quote(why)})"
            if (hidden) hiddenPage?.invoke(js)
            if (!hidden || synchronized(jobs) { ofPage.isNotEmpty() }) appPage?.invoke(js)
        }

        /** Progress told by a page (op 'job'). The app's page starts the service: it is on screen then. */
        fun report(ctx: Context, j: JSONObject, fromHidden: Boolean) {
            if (fromHidden && !hidden) return // last words of a page already left
            val kind = j.getString("kind")
            val end = j.optString("state") == "end"
            val counts = intArrayOf(j.optInt("done"), j.optInt("total"))
            synchronized(jobs) {
                told = SystemClock.elapsedRealtime()
                val step = if (end) "" else j.optString("step")
                if (end || !jobs.containsKey(kind) || step != (steps[kind] ?: "")) since = null // another speed
                if (step.isEmpty()) steps.remove(kind) else steps[kind] = step
                if (end || fromHidden) ofPage.remove(kind) else ofPage.add(kind)
                if (end) {
                    jobs.remove(kind)
                    lastSave = kind == SAVES
                    val note = j.optString("note")
                    last = "${LABELS[kind] ?: kind} : " + if (note.isNotEmpty()) note else "${NumberFormat.getIntegerInstance(Locale.FRANCE).format(counts[0])}" + (if (lastSave && counts[0] < counts[1]) " / ${counts[1]}" else "")
                } else jobs[kind] = counts
                if (since == null && counts[0] > 0) since = told to jobs.values.sumOf { it[1] - it[0] }
            }
            val s = inst
            if (end) {
                if (s == null) Handler(Looper.getMainLooper()).post { if (!working) appFree?.invoke() }
                else if (!fromHidden) s.main.post { s.keepJobs(); s.show(); s.endSoon() }
                return
            }
            if (!fromHidden) phone = j.optBoolean("phone")
            if (s != null) { s.main.post { s.keepJobs(); s.show() }; return }
            // Left meanwhile: Android still allows it when the battery is not restricted
            if (!fromHidden && (MainActivity.visible || unrestricted(ctx))) try {
                ctx.startForegroundService(Intent(ctx, AnalysisService::class.java))
            } catch (e: Exception) { Log.w(TAG, "start", e) }
        }

        /** The analysis of a charge with a notification, without the 10 minutes limit; false when Android does not allow it. */
        fun startNight(ctx: Context): Boolean {
            if (running || !unrestricted(ctx)) return false
            return try { ctx.startForegroundService(Intent(ctx, AnalysisService::class.java).setAction(NIGHT)); true }
            catch (e: Exception) { Log.w(TAG, "night", e); false }
        }

        /** The automations of a time of the day (AutoClock: an exact alarm allows it from the background). */
        fun startClock(ctx: Context): Boolean = try { ctx.startForegroundService(Intent(ctx, AnalysisService::class.java).setAction(CLOCK)); true }
            catch (e: Exception) { Log.w(TAG, "clock", e); false }

        /** Notifications have just been allowed: shown at once. */
        fun refresh() { inst?.show() }

        /** Allowed by the user, for the app and for this kind of notification. */
        fun canNotify(ctx: Context): Boolean {
            val n = ctx.getSystemService(NotificationManager::class.java)
            return n.areNotificationsEnabled() && n.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
        }

        /** The app's page is gone (app closed): what it was doing goes on without it. page: its appPage; a newer one is left alone. */
        fun pageGone(page: ((String) -> Unit)?) {
            if (appPage !== page) return
            appPage = null; appFree = null
            val s = inst
            val cut = synchronized(jobs) { if (ofPage.remove(SAVES)) jobs.remove(SAVES) else null } // the night's page may be saving too
            val goes = cut != null && !hidden && phone && allFiles()
            if (cut != null && !goes) s?.tellCut(cut)
            if (goes) { lastSave = true; last = "${LABELS[SAVES]} : ${NumberFormat.getIntegerInstance(Locale.FRANCE).format(cut!![1])}" }
            if (hidden) { synchronized(jobs) { jobs.keys.removeAll(ofPage); ofPage.clear() }; return }
            val kinds = synchronized(jobs) { val k = (if (goes) listOf(SAVES) else listOf()) + jobs.keys; jobs.clear(); ofPage.clear(); k }
            if (s == null) return
            if (kinds.isEmpty() || !phone) { s.finish(false); return }
            synchronized(resume) { resume.clear(); resume.addAll(kinds) }
            s.keep(kinds.joinToString("|"))
            s.offScreen(kinds.joinToString("|"), false)
        }

        /** Analyses to go on with in the page just opened. */
        fun takeResume(): List<String> = synchronized(resume) { val l = resume.toList(); resume.clear(); l }

        private fun allFiles() = android.os.Build.VERSION.SDK_INT >= 30 && android.os.Environment.isExternalStorageManager()

        fun unrestricted(ctx: Context) = ctx.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(ctx.packageName)
    }
}
