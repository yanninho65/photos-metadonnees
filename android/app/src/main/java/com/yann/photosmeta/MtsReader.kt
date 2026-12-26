package com.yann.photosmeta

// Pure Kotlin, tested on a plain JVM (tests/kotlin). Camcorder videos (AVCHD: .mts, .m2ts): date, zone, camera and position that
// the camera writes beside the pictures, and the duration, under the names of src/mts.js mtsMeta(), which it follows.
object MtsReader {
    private const val HEAD = 4 shl 20
    private const val STEP = 256 shl 10
    private const val TAIL = 2 shl 20
    private val MAKES = mapOf(0x0103 to "Panasonic", 0x0108 to "Sony", 0x1011 to "Canon", 0x1104 to "JVC")
    private val MDPM = intArrayOf(0x17, 0xee, 0x8c, 0x60, 0xf8, 0x4d, 0x11, 0xd9, 0x8c, 0xd6, 0x08, 0x00, 0x20, 0x0c, 0x9a, 0x66, 0x4d, 0x44, 0x50, 0x4d)
    private fun u(b: ByteArray, p: Int) = b[p].toInt() and 255

    /** Size of a packet: 192 (time stamp first) or 188; 0 when the file is not a transport stream. */
    fun unit(b: ByteArray): Int {
        for ((n, at) in listOf(192 to 4, 188 to 0)) if (b.size >= 2 * n && (0 until minOf(5, b.size / n)).all { u(b, it * n + at) == 0x47 }) return n
        return 0
    }

    private class State(val out: MutableMap<String, Any?>) {
        var pmt = -1; var video = -1
        var first = -1L; var last = -1L; var found = false
        var pes: java.io.ByteArrayOutputStream? = null

        fun packet(b: ByteArray, p: Int) {
            val start = u(b, p + 1) and 0x40 != 0
            val pid = ((u(b, p + 1) and 0x1f) shl 8) or u(b, p + 2)
            val ctl = (u(b, p + 3) shr 4) and 3
            if (ctl and 1 == 0) return
            var q = p + 4; if (ctl and 2 != 0) q += 1 + u(b, q)
            val end = p + 188; if (q >= end) return
            if (pid == 0 || pid == pmt) { if (start) { val f = q + 1 + u(b, q); if (f < end) table(b.copyOfRange(f, end), pid) }; return }
            if (pid != video) return
            if (start) { end(); pes = java.io.ByteArrayOutputStream() }
            pes?.write(b, q, end - q)
        }

        private fun table(t: ByteArray, pid: Int) {
            if (t.size < 12) return
            val end = minOf(t.size, 3 + (((u(t, 1) and 15) shl 8) or u(t, 2)) - 4)
            if (pid == 0) {
                var i = 8
                while (u(t, 0) == 0 && i + 4 <= end) { if (u(t, i) or u(t, i + 1) != 0) { pmt = ((u(t, i + 2) and 0x1f) shl 8) or u(t, i + 3); return }; i += 4 }
                return
            }
            if (u(t, 0) != 2 || video >= 0) return
            var i = 12 + (((u(t, 10) and 15) shl 8) or u(t, 11))
            while (i + 5 <= end) {
                if (u(t, i) == 0x1b) { video = ((u(t, i + 1) and 0x1f) shl 8) or u(t, i + 2); return }
                i += 5 + (((u(t, i + 3) and 15) shl 8) or u(t, i + 4))
            }
        }

        fun end() {
            val b = pes?.toByteArray() ?: return; pes = null
            if (b.size < 14 || u(b, 0) != 0 || u(b, 1) != 0 || u(b, 2) != 1) return
            if (u(b, 7) and 0x80 != 0) {
                last = (((u(b, 9) shr 1) and 7).toLong() shl 30) or ((((u(b, 10) shl 8) or u(b, 11)) shr 1).toLong() shl 15) or (((u(b, 12) shl 8) or u(b, 13)) shr 1).toLong()
                if (first < 0) first = last
            }
            if (!found) units(b, 9 + u(b, 8))
        }

        private fun units(b: ByteArray, from: Int) {
            var at = -1; var i = from + 2
            while (i <= b.size) {
                val code = i < b.size && u(b, i) == 1 && u(b, i - 1) == 0 && u(b, i - 2) == 0
                if (code || i == b.size) {
                    if (at >= 0 && at < b.size && u(b, at) and 31 == 6) sei(b, at, if (code) i - 2 else b.size)
                    at = i + 1
                }
                i++
            }
        }

        private fun sei(b: ByteArray, from: Int, to: Int) {
            val d = ByteArray(to - from); var n = 0; var z = 0
            for (i in from until to) { val x = u(b, i); if (z >= 2 && x == 3) { z = 0; continue }; d[n++] = b[i]; z = if (x != 0) 0 else z + 1 }
            var p = 1
            while (p + 2 < n) {
                var t = 0; var l = 0
                while (p < n && u(d, p) == 255) { t += 255; p++ }; if (p >= n) return; t += u(d, p++)
                while (p < n && u(d, p) == 255) { l += 255; p++ }; if (p >= n) return; l += u(d, p++)
                if (t == 5) mdpm(d.copyOfRange(p, minOf(n, p + l)))
                p += l
            }
        }

        private fun mdpm(d: ByteArray) {
            if (d.size < 21 || MDPM.indices.any { u(d, it) != MDPM[it] }) return
            val t = HashMap<Int, ByteArray>(); var p = 21
            for (i in 0 until u(d, 20)) { if (p + 5 > d.size) break; t[u(d, p)] = d.copyOfRange(p + 1, p + 5); p += 5 }
            fun text(vararg k: Int) = k.flatMap { (t[it] ?: ByteArray(0)).toList() }.filter { it.toInt() != 0 }.map { (it.toInt() and 255).toChar() }.joinToString("").trim()
            val a = t[0x18]; val b = t[0x19]
            if (a != null && b != null) {
                fun x(v: ByteArray, i: Int) = "%02x".format(u(v, i))
                val at = "${x(a, 1)}${x(a, 2)}:${x(a, 3)}:${x(b, 0)} ${x(b, 1)}:${x(b, 2)}:${x(b, 3)}"
                if (Regex("(19|20)\\d\\d:(0[1-9]|1[0-2]):(0[1-9]|[12]\\d|3[01]) ([01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d").matches(at)) {
                    val z = u(a, 0); val half = ((z shr 1) and 15) * 2 + (z and 1)
                    val m = (if (z and 0x20 != 0) -30 else 30) * half + (if (z and 0x40 != 0) 60 else 0); val n = Math.abs(m)
                    val zone = if (z and 0x7f == 0 || z and 0x80 != 0 || m < -720 || m > 840) "" else "%s%02d:%02d".format(if (m < 0) "-" else "+", n / 60, n % 60)
                    out["Keys:CreationDate"] = at + zone; found = true
                }
            }
            val make = t[0xe0]?.let { MAKES[(u(it, 0) shl 8) or u(it, 1)] }
            if (make != null) {
                out["Keys:Make"] = make
                val model = if (make == "Sony") text(0xe4, 0xe5, 0xe6) else ""
                if (model.isNotEmpty() && model.all { it in ' '..'~' }) out["Keys:Model"] = model
            }
            fun deg(k: Int): Double {
                var v = 0.0; var f = 1.0
                for (i in 0 until 3) { val r = t[k + i] ?: return Double.NaN; val q = (u(r, 2) shl 8) or u(r, 3); if (q == 0) return if (i > 0) v else Double.NaN; v += ((u(r, 0) shl 8) or u(r, 1)).toDouble() / q / f; f *= 60 }
                return v
            }
            val la = deg(0xb2); val lo = deg(0xb6); val ns = text(0xb1); val ew = text(0xb5)
            if (la <= 90 && lo <= 180 && (la != 0.0 || lo != 0.0) && (ns == "N" || ns == "S") && (ew == "E" || ew == "W")) {
                out["GPS:GPSLatitude"] = la; out["GPS:GPSLatitudeRef"] = ns; out["GPS:GPSLongitude"] = lo; out["GPS:GPSLongitudeRef"] = ew
            }
        }
    }

    fun read(src: Src, n: Int, out: MutableMap<String, Any?>) {
        val at = if (n == 192) 4 else 0
        val s = State(out)
        var pos = 0L
        while (pos < minOf(HEAD.toLong(), src.size) && !s.found) {
            val b = src.read(pos, STEP / n * n); if (b.size < n) break
            var p = 0
            while (p + n <= b.size) { if (u(b, p + at) == 0x47) s.packet(b, p + at); p += n }
            pos += p
        }
        s.end()
        val from = s.first; if (s.video < 0 || from < 0) return
        val e = State(LinkedHashMap()); e.video = s.video; e.found = true
        pos = maxOf(0L, src.size - TAIL) / n * n
        val b = src.read(pos, TAIL + n); var p = 0
        while (p + n <= b.size) { if (u(b, p + at) == 0x47) e.packet(b, p + at); p += n }
        e.end()
        if (e.last < 0) return
        var d = e.last - from; if (d < 0) d += 1L shl 33
        if (d > 0 && d / 90000 < 86400) out["QuickTime:Duration"] = Math.round(d / 900.0) / 100.0
    }
}
