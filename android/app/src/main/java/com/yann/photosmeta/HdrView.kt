package com.yann.photosmeta

import android.app.Activity
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.view.View
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * The photo of the large view in HDR and with all its colours (P3), as the phone's gallery shows it. A WebView brings HDR
 * down to standard: Android draws the photo here, under the page, which leaves its place transparent (hdrPlace() in src/app.js).
 * The page asks ahead for the photos around: they are kept at the size of the screen, the whole picture is read for a zoom.
 */
class HdrView(private val act: Activity) : View(act) {
    private class Pic(val key: Int, val bmp: Bitmap, val hdr: Boolean, val whole: Boolean)

    private val pool = Executors.newFixedThreadPool(2) { Thread(it, "hdr").apply { isDaemon = true } }
    @Volatile private var keep = emptySet<Int>()
    private val ready = HashMap<Int, Pic>()
    private var pic: Pic? = null   // drawn
    private var full: Pic? = null  // the same, whole
    private val at = RectF(); private val clip = RectF(); private val box = Path()
    private var paper = 0
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
    private val black = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLACK }
    private val clear = Runnable {
        pic = null; full = null; ready.clear(); visibility = INVISIBLE
        mode(ActivityInfo.COLOR_MODE_DEFAULT)
    }

    init { visibility = INVISIBLE }

    private fun mode(m: Int) { if (act.window.colorMode != m) act.window.colorMode = m }

    /** Reads a photo; done(null): unreadable or no longer wanted (wanted: keys the page still wants, the others are dropped). */
    fun load(uri: Uri, key: Int, wanted: Set<Int>, whole: Boolean, done: (JSONObject?) -> Unit) {
        keep = wanted + key
        ready.keys.retainAll(keep)
        removeCallbacks(clear)
        val dm = act.resources.displayMetrics
        val w = if (width > 0) width else dm.widthPixels; val h = if (height > 0) height else dm.heightPixels
        pool.execute {
            val p = if (key !in keep) null else try { read(uri, key, w, h, whole) } catch (e: Throwable) { Log.w(MediaFiles.TAG, "hdr $uri", e); null }
            act.runOnUiThread {
                if (p == null || key !in keep) return@runOnUiThread done(null)
                if (!whole) ready[key] = p else if (pic?.key == key) { full = p; invalidate() }
                done(JSONObject().put("w", p.bmp.width).put("h", p.bmp.height).put("whole", p.whole))
            }
        }
    }

    private fun read(uri: Uri, key: Int, vw: Int, vh: Int, whole: Boolean): Pic {
        val t = SystemClock.elapsedRealtime(); var all = true
        val bmp = ImageDecoder.decodeBitmap(ImageDecoder.createSource(act.contentResolver, uri)) { d, info, _ ->
            val w = info.size.width.toDouble(); val h = info.size.height.toDouble()
            // Fits the screen, held either way
            val fit = maxOf(minOf(vw / w, vh / h), minOf(vh / w, vw / h))
            val k = minOf(MAX / maxOf(w, h), if (whole) 1.0 else fit)
            if (k < 1) { d.setTargetSize(maxOf(1, Math.round(w * k).toInt()), maxOf(1, Math.round(h * k).toInt())); all = false }
        }
        bmp.setHasMipMap(true) // reduced without jagged edges
        val hdr = Build.VERSION.SDK_INT >= 34 && bmp.hasGainmap()
        Log.i(MediaFiles.TAG, "photo ${bmp.width}x${bmp.height} hdr=$hdr ${SystemClock.elapsedRealtime() - t} ms")
        return Pic(key, bmp, hdr, all || whole)
    }

    /** Where the page shows the photo (screen pixels): pic, clip = its stage, box = the black frame (corner r), paper = colour of the page. */
    fun place(j: JSONObject) {
        val key = j.optInt("key")
        if (pic?.key != key) {
            pic = ready[key] ?: return; full = null
            // Kept until the large view is left: a change of mode makes the screen adapt
            if (pic!!.hdr) mode(ActivityInfo.COLOR_MODE_HDR)
            else if (act.window.colorMode == ActivityInfo.COLOR_MODE_DEFAULT) mode(ActivityInfo.COLOR_MODE_WIDE_COLOR_GAMUT)
        }
        set(at, j.getJSONArray("pic")); set(clip, j.getJSONArray("clip"))
        val b = RectF(); set(b, j.getJSONArray("box"))
        val r = j.optDouble("r", 0.0).toFloat()
        box.rewind(); box.addRoundRect(b, r, r, Path.Direction.CW)
        val c = j.getJSONArray("paper"); paper = Color.rgb(c.getInt(0), c.getInt(1), c.getInt(2))
        visibility = VISIBLE
        invalidate()
    }

    /** The large view is left. A little later: the page must have painted its place again. */
    fun hide() { keep = emptySet(); removeCallbacks(clear); postDelayed(clear, 200) }

    private fun set(r: RectF, a: JSONArray) = r.set(a.getDouble(0).toFloat(), a.getDouble(1).toFloat(), a.getDouble(2).toFloat(), a.getDouble(3).toFloat())

    override fun onDraw(canvas: Canvas) {
        val p = pic ?: return
        canvas.drawColor(paper)
        canvas.drawPath(box, black)
        canvas.clipRect(clip)
        canvas.drawBitmap((full ?: p).bmp, null, at, paint)
    }

    companion object {
        /** Longest side: a 12 Mpx photo whole; beyond about 100 MB Android refuses to draw a picture. */
        const val MAX = 4608
    }
}
