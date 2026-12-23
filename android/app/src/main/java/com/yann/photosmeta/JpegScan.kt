package com.yann.photosmeta

/**
 * A photo read for the file check (« Vérifier », src/check.js): whether it stops before its end, and what of it the
 * check needs: for a JPEG, everything but the picture data itself. Same rules as jpegScan() in src/motion.js.
 * Pure Kotlin (JVM-tested, tests/kotlin/faces.sh).
 */
object JpegScan {
    /** from until to: picture data that may be left out; fill: its room must be kept (addresses counted across it). */
    class Scan(val from: Int, val to: Int, val fill: Boolean)

    fun isJpeg(b: ByteArray) = b.size > 2 && u8(b, 0) == 0xFF && u8(b, 1) == 0xD8
    private fun u8(b: ByteArray, p: Int) = b[p].toInt() and 0xFF

    /** null: the picture has no end. */
    fun scan(b: ByteArray): Scan? {
        if (!isJpeg(b)) return null
        var p = 2; var sos = -1; var mpf = false
        while (p + 2 <= b.size) {
            if (u8(b, p) != 0xFF) return null
            val m = u8(b, p + 1)
            if (m == 0xFF) { p++; continue }
            if (m == 0xD9) {
                val n = b.size
                val sef = n > 4 && String(b, n - 4, 4, Charsets.ISO_8859_1) == "SEFT"
                return Scan(if (sos < 0) p else sos, p, mpf || !(p + 2 == n || sef))
            }
            if (m == 0x01 || m in 0xD0..0xD7) { p += 2; continue }
            if (p + 4 > b.size) return null
            val len = (u8(b, p + 2) shl 8) or u8(b, p + 3)
            if (m == 0xE2 && p + 8 <= b.size && String(b, p + 4, 4, Charsets.ISO_8859_1) == "MPF\u0000") mpf = true
            p += 2 + len
            if (m == 0xDA) {
                if (sos < 0) sos = p
                while (true) {
                    while (p < b.size && b[p] != 0xFF.toByte()) p++
                    if (p + 1 >= b.size) return null
                    val x = u8(b, p + 1)
                    if (x != 0 && x !in 0xD0..0xD7) break
                    p++
                }
            }
        }
        return null
    }
}
