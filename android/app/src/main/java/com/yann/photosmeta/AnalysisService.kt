package com.yann.photosmeta

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.BatteryManager
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import org.json.JSONObject
import java.text.NumberFormat
import java.util.Locale
import kotlin.concurrent.thread

/**
 * Keeps the long analyses (faces, file check) going once the app is left: a foreground service with a notification
 * that shows how far they are and stops them. The work itself is done by the page, which tells its progress
 * (op 'job'): the app's own WebView (DAY), or one that is never shown (NightFaces) at night (NIGHT) or when the app
 * was closed in the middle of an analysis. Pauses when the phone is hot or the battery low.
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
            if (action == NIGHT) PhotoIndex.get(this).scheduleNext(2, System.currentTimeMillis())
            finish(false)
            return START_NOT_STICKY
        }
        if (inst === this) return START_NOT_STICKY
        inst = this; ended = false
        lock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "photosmeta:analysis").apply { setReferenceCounted(false) }
        tick.run()
        if (action == NIGHT) offScreen("", true)
        else if (synchronized(jobs) { jobs.isEmpty() }) endSoon()
        return START_NOT_STICKY
    }

    /** The page in a WebView never shown; what: "faces|checks", or "" for the night settings. */
    private fun offScreen(what: String, night: Boolean) {
        hidden = true; stopped = false
        thread(name = "analysis") {
            val end = System.currentTimeMillis() + MAX_MS
            val stop = { stopped || ended || MainActivity.visible || (night && !charging()) }
            var more = true
            var round = 0
            while (more && round < 6 && !stop() && end - System.currentTimeMillis() > 120_000L) {
                more = try { NightFaces.run(this, end - System.currentTimeMillis(), round > 0, stop, what, night) { pause.isNotEmpty() } }
                    catch (e: Exception) { Log.w(TAG, "off screen", e); false }
                round++
            }
            hidden = false
            synchronized(jobs) { jobs.clear() }
            if (!MainActivity.visible) synchronized(resume) { resume.clear() } // done: nothing left for the page to go on with
            main.post { finish(!night && !stopped && !MainActivity.visible) }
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
                heat >= PowerManager.THERMAL_STATUS_SEVERE || (was == HOT && heat > PowerManager.THERMAL_STATUS_LIGHT) -> HOT
                !charging() && battery in 1..(if (was == LOW) 20 else 15) -> LOW
                else -> ""
            }
            if (pause != was) command(if (pause.isEmpty()) "go" else "pause", pause)
            if (pause.isEmpty()) lock?.acquire(MAX_MS) else lock?.release()
            show()
            main.postDelayed(this, 10_000)
        }
    }

    private fun charging(): Boolean {
        val i = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return false
        return i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0
    }

    private fun show() { if (!ended) try { notes.notify(ID, note()) } catch (e: Exception) { Log.w(TAG, "notify", e) } }

    private fun builder(channel: String): Notification.Builder {
        notes.createNotificationChannel(NotificationChannel(channel, "Analyse des photos", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java).setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, channel).setSmallIcon(R.drawable.ic_stat).setContentIntent(open)
    }

    private fun note(): Notification {
        val l = synchronized(jobs) { jobs.map { Triple(it.key, it.value[0], it.value[1]) } }
        val nf = NumberFormat.getIntegerInstance(Locale.FRANCE)
        val text = l.joinToString(" · ") { "${LABELS[it.first] ?: it.first} ${nf.format(it.second)} / ${nf.format(it.third)}" }.ifEmpty { "Préparation…" }
        val stop = PendingIntent.getService(this, 1, Intent(this, AnalysisService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        val b = builder(CHANNEL).setContentTitle(if (pause.isEmpty()) "Analyse des photos" else "Analyse en pause : $pause").setContentText(text)
            .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setCategory(Notification.CATEGORY_PROGRESS)
            .setProgress(l.sumOf { it.third }, l.sumOf { it.second }, l.isEmpty())
            .addAction(Notification.Action.Builder(null, "Arrêter", stop).build())
        if (android.os.Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        return b.build()
    }

    private fun stopAll() {
        stopped = true
        command("stop", "")
        synchronized(jobs) { jobs.clear() }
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
        if (inst === this) inst = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        if (tell && last.isNotEmpty()) try {
            notes.notify(ID + 1, builder(CHANNEL).setContentTitle("Analyse terminée").setContentText(last).setAutoCancel(true).build())
        } catch (e: Exception) { Log.w(TAG, "notify", e) }
        stopSelf()
    }

    /** Android 15: 6 hours a day at most. */
    override fun onTimeout(startId: Int, fgsType: Int) { stopAll() }

    override fun onDestroy() {
        ended = true
        main.removeCallbacks(tick)
        lock?.release()
        if (inst === this) inst = null
        super.onDestroy()
    }

    companion object {
        private const val TAG = "PhotosMetaJob"
        private const val CHANNEL = "analysis"
        private const val ID = 7
        private const val STOP = "stop"
        private const val NIGHT = "night"
        private const val MAX_MS = 5 * 3600_000L + 30 * 60_000L
        private const val HOT = "téléphone chaud"
        private const val LOW = "batterie faible"
        private val LABELS = mapOf("faces" to "Visages", "checks" to "Vérification")

        @Volatile private var inst: AnalysisService? = null
        @Volatile private var hidden = false
        @Volatile private var stopped = false
        @Volatile private var phone = false
        @Volatile private var last = ""
        private val jobs = LinkedHashMap<String, IntArray>() // kind → done, total
        private val resume = LinkedHashSet<String>()
        /** Sends a command to the page doing the work (MainActivity, NightFaces). */
        @Volatile var appPage: ((String) -> Unit)? = null
        @Volatile var hiddenPage: ((String) -> Unit)? = null

        val running get() = inst != null

        private fun command(cmd: String, why: String) {
            val js = "window.__photoMetaJob && __photoMetaJob(${JSONObject.quote(cmd)}, ${JSONObject.quote(why)})"
            (if (hidden) hiddenPage else appPage)?.invoke(js)
        }

        /** Progress told by a page (op 'job'). The app's page starts the service: it is on screen then. */
        fun report(ctx: Context, j: JSONObject, fromHidden: Boolean) {
            val kind = j.getString("kind")
            val end = j.optString("state") == "end"
            val counts = intArrayOf(j.optInt("done"), j.optInt("total"))
            synchronized(jobs) {
                if (end) {
                    jobs.remove(kind)
                    last = "${LABELS[kind] ?: kind} : ${NumberFormat.getIntegerInstance(Locale.FRANCE).format(counts[0])}"
                } else jobs[kind] = counts
            }
            val s = inst
            if (end) { if (s != null && !fromHidden) s.main.post { s.show(); s.endSoon() }; return }
            if (!fromHidden) phone = j.optBoolean("phone")
            if (s != null) { s.main.post { s.show() }; return }
            if (!fromHidden && MainActivity.visible) try {
                ctx.startForegroundService(Intent(ctx, AnalysisService::class.java))
            } catch (e: Exception) { Log.w(TAG, "start", e) } // the app was left meanwhile: no notification
        }

        /** The night's analysis with a notification, without the 10 minutes limit; false when Android does not allow it. */
        fun startNight(ctx: Context): Boolean {
            if (running || !unrestricted(ctx)) return false
            return try { ctx.startForegroundService(Intent(ctx, AnalysisService::class.java).setAction(NIGHT)); true }
            catch (e: Exception) { Log.w(TAG, "night", e); false }
        }

        /** The app's page is gone (app closed): what it was doing goes on without it. */
        fun pageGone() {
            appPage = null
            val s = inst ?: return
            if (hidden) return
            val kinds = synchronized(jobs) { val k = jobs.keys.toList(); jobs.clear(); k }
            if (kinds.isEmpty() || !phone) { s.finish(false); return }
            synchronized(resume) { resume.clear(); resume.addAll(kinds) }
            s.offScreen(kinds.joinToString("|"), false)
        }

        /** Analyses to go on with in the page just opened. */
        fun takeResume(): List<String> = synchronized(resume) { val l = resume.toList(); resume.clear(); l }

        fun unrestricted(ctx: Context) = ctx.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(ctx.packageName)
    }
}
