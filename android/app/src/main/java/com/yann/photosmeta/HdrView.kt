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
import android.util.Log
import android.view.View
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * The photo of the large view in HDR and with all its colours (P3), as the phone's gallery shows it. A WebView brings HDR
 * down to standard: Android draws the photo here, under the page, which leaves its place transparent (hdrPlace() in src/app.js).
 */
class HdrView(private val act: Activity) : View(act) {
    private class Pic(val key: Int, val bmp: Bitmap, val hdr: Boolean)

    private val pool = Executors.newSingleThreadExecutor { Thread(it, "hdr").apply { isDaemon = true } }
    @Volatile private var want = 0
    private var next: Pic? = null  // read, not placed yet
    private var pic: Pic? = null   // drawn
    private val at = RectF(); private val clip = RectF(); private val box = Path()
    private var paper = 0
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
    private val black = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.BLACK }
    private val clear = Runnable {
        pic = null; next = null; visibility = INVISIBLE
        act.window.colorMode = ActivityInfo.COLOR_MODE_DEFAULT
    }

    init { visibility = INVISIBLE }

    /** Reads a photo; done(false): neither HDR nor wide colours (or unreadable), the page shows it as well by itself. */
    fun load(uri: Uri, key: Int, done: (Boolean) -> Unit) {
        want = key; next = null
        removeCallbacks(clear)
        pool.execute {
            val p = if (want != key) null else try { read(uri, key) } catch (e: Throwable) { Log.w(MediaFiles.TAG, "hdr $uri", e); null }
            act.runOnUiThread {
                if (want == key) next = p
                done(p != null && want == key)
            }
        }
    }

    private fun read(uri: Uri, key: Int): Pic? {
        val bmp = ImageDecoder.decodeBitmap(ImageDecoder.createSource(act.contentResolver, uri)) { d, info, _ ->
            val k = MAX.toDouble() / maxOf(info.size.width, info.size.height)
            if (k < 1) d.setTargetSize(maxOf(1, Math.round(info.size.width * k).toInt()), maxOf(1, Math.round(info.size.height * k).toInt()))
        }
        val hdr = Build.VERSION.SDK_INT >= 34 && bmp.hasGainmap()
        if (!hdr && bmp.colorSpace?.isWideGamut != true) { bmp.recycle(); return null }
        bmp.setHasMipMap(true) // reduced without jagged edges
        return Pic(key, bmp, hdr)
    }

    /** Where the page shows the photo (screen pixels): pic, clip = its stage, box = the black frame (corner r), paper = colour of the page. */
    fun place(j: JSONObject) {
        val key = j.optInt("key")
        if (key != want) return
        next?.let {
            pic = it; next = null
            act.window.colorMode = if (it.hdr) ActivityInfo.COLOR_MODE_HDR else ActivityInfo.COLOR_MODE_WIDE_COLOR_GAMUT
        }
        if (pic?.key != key) return
        set(at, j.getJSONArray("pic")); set(clip, j.getJSONArray("clip"))
        val b = RectF(); set(b, j.getJSONArray("box"))
        val r = j.optDouble("r", 0.0).toFloat()
        box.rewind(); box.addRoundRect(b, r, r, Path.Direction.CW)
        val c = j.getJSONArray("paper"); paper = Color.rgb(c.getInt(0), c.getInt(1), c.getInt(2))
        visibility = VISIBLE
        invalidate()
    }

    /** The large view is left. A little later: the page must have painted its place again. */
    fun hide() { want = 0; removeCallbacks(clear); postDelayed(clear, 200) }

    private fun set(r: RectF, a: JSONArray) = r.set(a.getDouble(0).toFloat(), a.getDouble(1).toFloat(), a.getDouble(2).toFloat(), a.getDouble(3).toFloat())

    override fun onDraw(canvas: Canvas) {
        val p = pic ?: return
        canvas.drawColor(paper)
        canvas.drawPath(box, black)
        canvas.clipRect(clip)
        canvas.drawBitmap(p.bmp, null, at, paint)
    }

    companion object {
        /** Longest side: a 12 Mpx photo whole; beyond about 100 MB Android refuses to draw a picture. */
        const val MAX = 4608
    }
}
