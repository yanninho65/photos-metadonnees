package com.yann.photosmeta

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * The faces of a picture as face-api finds them in the page (src/facecore.js: SSD MobileNet at 0.5, 68 points, aligned
 * 150 px face, 128 numbers), step by step the same so that faces analysed here and on a computer compare. Pure Kotlin
 * (JVM-tested against the page by tests/kotlin/faces.sh); the three networks are run by FaceEngine.
 */
object FaceMath {
    class Pic(val w: Int, val h: Int, val px: IntArray) // ARGB
    class Hit(val x: Double, val y: Double, val w: Double, val h: Double, val desc: FloatArray)

    /** Inputs: planes R, G, B (0-255) of a square picture. */
    interface Nets {
        fun detect(x: FloatArray): Pair<FloatArray, FloatArray> // boxes (top, left, bottom, right), scores
        fun landmarks(x: FloatArray): FloatArray
        fun descriptor(x: FloatArray): FloatArray
    }

    private const val MIN_SCORE = 0.5f
    private const val MAX_FACES = 60

    fun find(p: Pic, nets: Nets): List<Hit> {
        val (b, s) = nets.detect(square(p, 0, 0, p.w, p.h, 512, false))
        val keep = ArrayList<Int>()
        for (i in s.indices.filter { s[it] > MIN_SCORE }.sortedByDescending { s[it] }) {
            if (keep.size >= MAX_FACES) break
            if (keep.none { iou(b, i, it) > 0.5 }) keep.add(i)
        }
        val k = 512.0 / max(p.w, p.h)
        val padX = 512 / round2(p.w * k)
        val padY = 512 / round2(p.h * k)
        return keep.map { i ->
            val top = max(0.0, b[i * 4].toDouble()) * padY
            val left = max(0.0, b[i * 4 + 1].toDouble()) * padX
            val bottom = min(1.0, b[i * 4 + 2].toDouble()) * padY
            val right = min(1.0, b[i * 4 + 3].toDouble()) * padX
            val x = left * p.w; val y = top * p.h; val w = (right - left) * p.w; val h = (bottom - top) * p.h
            Hit(x, y, w, h, describe(p, x, y, w, h, nets))
        }
    }

    private fun describe(p: Pic, bx: Double, by: Double, bw: Double, bh: Double, nets: Nets): FloatArray {
        val c = clip(p, floor(bx), floor(by), floor(bw), floor(bh))
        if (c[2] <= 0 || c[3] <= 0) return FloatArray(128)
        val y = nets.landmarks(square(p, c[0], c[1], c[2], c[3], 112, true))
        // Points of the padded 112 px square → picture
        val k = 112.0 / max(c[2], c[3]); val w = c[2] * k; val h = c[3] * k
        val px = if (w < h) abs(w - h) / 2 else 0.0; val py = if (h < w) abs(w - h) / 2 else 0.0
        fun center(a: Int, b: Int): DoubleArray {
            var sx = 0.0; var sy = 0.0
            for (i in a until b) { sx += (y[2 * i] * 112 - px) / w * c[2] + bx; sy += (y[2 * i + 1] * 112 - py) / h * c[3] + by }
            return doubleArrayOf(sx / (b - a), sy / (b - a))
        }
        val eyes = center(36, 42); val eye2 = center(42, 48); val mouth = center(48, 68)
        fun dist(q: DoubleArray) = sqrt((mouth[0] - q[0]) * (mouth[0] - q[0]) + (mouth[1] - q[1]) * (mouth[1] - q[1]))
        val size = floor((dist(eyes) + dist(eye2)) / 2 / 0.45)
        val x0 = floor(max(0.0, (eyes[0] + eye2[0] + mouth[0]) / 3 - 0.5 * size))
        val y0 = floor(max(0.0, (eyes[1] + eye2[1] + mouth[1]) / 3 - 0.43 * size))
        val a = clip(p, x0, y0, min(size, c[2] + x0), min(size, c[3] + y0))
        if (a[2] <= 0 || a[3] <= 0) return FloatArray(128)
        return nets.descriptor(square(p, a[0], a[1], a[2], a[3], 150, true))
    }

    private fun round2(d: Double) = floor(d + 0.5) // Math.round of the page
    private fun clip(p: Pic, x: Double, y: Double, w: Double, h: Double): IntArray {
        val cx = max(x, 0.0); val cy = max(y, 0.0)
        return intArrayOf(floor(cx).toInt(), floor(cy).toInt(), floor(min(x + w - cx, p.w - cx)).toInt(), floor(min(y + h - cy, p.h - cy)).toInt())
    }

    private fun iou(b: FloatArray, i: Int, j: Int): Double {
        val a = i * 4; val c = j * 4
        val ai = (b[a + 2] - b[a]).toDouble() * (b[a + 3] - b[a + 1]); val aj = (b[c + 2] - b[c]).toDouble() * (b[c + 3] - b[c + 1])
        if (ai <= 0 || aj <= 0) return 0.0
        val x = max(0f, min(b[a + 2], b[c + 2]) - max(b[a], b[c])).toDouble() * max(0f, min(b[a + 3], b[c + 3]) - max(b[a + 1], b[c + 1]))
        return x / (ai + aj - x)
    }

    /** A part of the picture fitted in a square (rest black), bilinear like a canvas; centred or at the top left. */
    fun square(p: Pic, sx: Int, sy: Int, sw: Int, sh: Int, n: Int, centre: Boolean): FloatArray {
        val out = FloatArray(3 * n * n); val nn = n * n
        val k = n.toDouble() / max(sw, sh); val w = sw * k; val h = sh * k
        val dx = if (centre && w < h) (h - w) / 2 else 0.0; val dy = if (centre && h < w) (w - h) / 2 else 0.0
        val x0 = max(0, ceil(dx - 0.5).toInt()); val x1 = min(n, ceil(dx + w - 0.5).toInt()) // pixels whose centre is covered
        val y0 = max(0, ceil(dy - 0.5).toInt()); val y1 = min(n, ceil(dy + h - 0.5).toInt())
        val ia = IntArray(n); val ib = IntArray(n); val fx = FloatArray(n)
        for (x in x0 until x1) {
            val u = (x + 0.5 - dx) / k - 0.5; val i = floor(u).toInt()
            fx[x] = (u - i).toFloat(); ia[x] = sx + i.coerceIn(0, sw - 1); ib[x] = sx + (i + 1).coerceIn(0, sw - 1)
        }
        for (y in y0 until y1) {
            val v = (y + 0.5 - dy) / k - 0.5; val j = floor(v).toInt(); val fy = (v - j).toFloat()
            val r0 = (sy + j.coerceIn(0, sh - 1)) * p.w; val r1 = (sy + (j + 1).coerceIn(0, sh - 1)) * p.w
            var o = y * n + x0
            for (x in x0 until x1) {
                val a = p.px[r0 + ia[x]]; val b = p.px[r0 + ib[x]]; val c = p.px[r1 + ia[x]]; val d = p.px[r1 + ib[x]]
                val f = fx[x]; val wd = f * fy; val wb = f - wd; val wc = fy - wd; val wa = 1 - f - wc
                out[o] = (a shr 16 and 255) * wa + (b shr 16 and 255) * wb + (c shr 16 and 255) * wc + (d shr 16 and 255) * wd
                out[o + nn] = (a shr 8 and 255) * wa + (b shr 8 and 255) * wb + (c shr 8 and 255) * wc + (d shr 8 and 255) * wd
                out[o + 2 * nn] = (a and 255) * wa + (b and 255) * wb + (c and 255) * wc + (d and 255) * wd
                o++
            }
        }
        return out
    }
}
