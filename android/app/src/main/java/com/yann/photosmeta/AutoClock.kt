package com.yann.photosmeta

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.Calendar

/**
 * Automations of a time of the day (page: autoFiles(), op 'autoAt'): an exact alarm at the next one, which starts AnalysisService (page off
 * screen, ?heure=1). The page knows itself which ones are due, so one missed (phone off) is done at the next alarm or charge.
 */
object AutoClock {
    const val RING = "com.yann.photosmeta.AUTO"
    private const val TAG = "PhotosMetaClock"
    private const val AGAIN_MS = 10 * 60_000L // app on screen, or work left
    private fun kept(ctx: Context) = ctx.getSharedPreferences("clock", Context.MODE_PRIVATE)

    /** Times « HH:MM » asked by the page (none: no alarm any more). */
    fun set(ctx: Context, at: List<String>) { kept(ctx).edit().putString("at", at.joinToString(",")).commit(); plan(ctx) }

    private fun next(at: String): Long? {
        val (h, m) = Regex("""(\d\d):(\d\d)""").matchEntire(at)?.destructured ?: return null
        val c = Calendar.getInstance().apply { set(Calendar.HOUR_OF_DAY, h.toInt()); set(Calendar.MINUTE, m.toInt()); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }
        if (c.timeInMillis <= System.currentTimeMillis()) c.add(Calendar.DAY_OF_YEAR, 1)
        return c.timeInMillis
    }

    /** One alarm: the next time, or soon again. */
    fun plan(ctx: Context, again: Boolean = false) {
        val am = ctx.getSystemService(AlarmManager::class.java)
        val p = PendingIntent.getBroadcast(ctx, 3, Intent(ctx, ClockReceiver::class.java).setAction(RING), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val times = (kept(ctx).getString("at", "") ?: "").split(",").mapNotNull { next(it) }
        val t = if (times.isEmpty()) null else if (again) minOf(times.min(), System.currentTimeMillis() + AGAIN_MS) else times.min()
        if (t == null) { am.cancel(p); return }
        if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, p)
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, p)
        Log.i(TAG, "next: ${java.util.Date(t)}")
    }

    fun ring(ctx: Context) {
        val busy = MainActivity.visible || AnalysisService.running
        plan(ctx, busy)
        Log.i(TAG, "ring, busy $busy")
        if (!busy && !AnalysisService.startClock(ctx)) work(ctx)
    }

    /** Without the service (Android refused it). */
    fun work(ctx: Context) { WorkManager.getInstance(ctx).enqueueUniqueWork("photos-clock", ExistingWorkPolicy.KEEP, OneTimeWorkRequestBuilder<ClockWorker>().build()) }
}

/** The alarm; and what loses it or moves it: phone started, app updated, clock or time zone changed. */
class ClockReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        try { if (intent.action == AutoClock.RING) AutoClock.ring(ctx.applicationContext) else AutoClock.plan(ctx.applicationContext) }
        catch (e: Exception) { Log.w("PhotosMetaClock", "receive", e) }
    }
}

class ClockWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {
    override fun doWork(): Result {
        val t0 = System.currentTimeMillis()
        val stop = { isStopped || MainActivity.visible }
        if (stop() || AnalysisService.running) { AutoClock.plan(applicationContext, true); return Result.success() }
        PhotoIndex.get(applicationContext).sync()
        val more = NightFaces.run(applicationContext, 9 * 60_000L - (System.currentTimeMillis() - t0), false, stop, NightFaces.CLOCK, false)
        if (more || stop()) AutoClock.plan(applicationContext, true)
        return Result.success()
    }
}
