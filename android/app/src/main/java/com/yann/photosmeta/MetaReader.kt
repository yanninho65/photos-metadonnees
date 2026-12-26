package com.yann.photosmeta

import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.util.Calendar
import java.util.TimeZone

// Pure Kotlin (no Android classes): also compiled and tested on a plain JVM (tests/kotlin).
//
// Reads, from the start of a photo or video (and the few blocks it points to), the metadata the phone index
// needs, under the names ExifTool gives them with `-json -G1 -n -struct` (src/worker-et.js READ_TAGS), so the
// page parses them with its own parseMeta(). Only headers are read: never the image or video data.

/** Random access to a file's bytes. */
interface Src {
    val size: Long
    /** Up to len bytes from pos (fewer at the end of the file). */
    fun read(pos: Long, len: Int): ByteArray
}

class ByteSrc(private val b: ByteArray, private val off: Int = 0, private val len: Int = b.size - off) : Src {
    override val size: Long get() = len.toLong()
    override fun read(pos: Long, len: Int): ByteArray {
        if (pos < 0 || pos >= this.len) return ByteArray(0)
        val n = minOf(len.toLong(), this.len - pos).toInt()
        return b.copyOfRange(off + pos.toInt(), off + pos.toInt() + n)
    }
}

/** A file, read through 64 KB pages kept in a small cache (headers are read in many small pieces). */
class ChannelSrc(private val ch: FileChannel, override val size: Long = ch.size()) : Src {
    private val pages = object : LinkedHashMap<Long, ByteArray>(16, 0.75f, true) {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<Long, ByteArray>) = size > 24
    }
    private fun page(n: Long): ByteArray = pages.getOrPut(n) {
        val start = n * PAGE
        val want = minOf(PAGE.toLong(), size - start).toInt().coerceAtLeast(0)
        val buf = ByteBuffer.allocate(want)
        var p = start
        while (buf.hasRemaining()) { val r = ch.read(buf, p); if (r <= 0) break; p += r }
        buf.array().copyOf(buf.position())
    }
    override fun read(pos: Long, len: Int): ByteArray {
        if (pos < 0 || pos >= size || len <= 0) return ByteArray(0)
        val n = minOf(len.toLong(), size - pos).toInt()
        if (n > 4 * PAGE) { // large block (XMP of a TIFF, a video's moov): straight from the file
            val buf = ByteBuffer.allocate(n); var p = pos
            while (buf.hasRemaining()) { val r = ch.read(buf, p); if (r <= 0) break; p += r }
            return buf.array().copyOf(buf.position())
        }
        val out = ByteArray(n); var done = 0
        while (done < n) {
            val at = pos + done
            val pg = page(at / PAGE); val o = (at % PAGE).toInt()
            if (o >= pg.size) break
            val k = minOf(n - done, pg.size - o)
            System.arraycopy(pg, o, out, done, k); done += k
        }
        return if (done == n) out else out.copyOf(done)
    }
    companion object { const val PAGE = 65536 }
}

object MetaReader {
    /** Bumped when the reader changes: the index reads every file again. */
    const val VERSION = 2

    private const val MAX_BLOCK = 8 shl 20 // a metadata block larger than this is not read

    /** After read(), on the same thread: some text was not UTF-8. */
    val oldText = ThreadLocal<Boolean>()

    fun read(src: Src): LinkedHashMap<String, Any?> {
        oldText.set(false)
        val out = LinkedHashMap<String, Any?>()
        val h = src.read(0, 16)
        if (h.size < 12) return out
        try {
            when {
                u8(h, 0) == 0xFF && u8(h, 1) == 0xD8 -> { out["File:FileType"] = "JPEG"; jpeg(src, out) }
                (h[0] == 'I'.code.toByte() && h[1] == 'I'.code.toByte() && u8(h, 2) == 42) ||
                    (h[0] == 'M'.code.toByte() && h[1] == 'M'.code.toByte() && u8(h, 3) == 42) -> {
                    out["File:FileType"] = "TIFF"; tiffAll(src, 0, out, true)
                }
                fourcc(h, 4) == "ftyp" -> isobmff(src, out, fourcc(h, 8))
                u8(h, 0) == 0x89 && fourcc(h, 1) == "PNG\r" -> { out["File:FileType"] = "PNG"; png(src, out) }
                fourcc(h, 0) == "RIFF" && fourcc(h, 8) == "WEBP" -> { out["File:FileType"] = "WEBP"; webp(src, out) }
                u8(h, 0) == 0x47 || u8(h, 4) == 0x47 -> { val n = MtsReader.unit(src.read(0, 960)); if (n > 0) { out["File:FileType"] = "M2TS"; MtsReader.read(src, n, out) } }
            }
        } catch (e: Exception) {
            out["_error"] = e.toString()
        }
        out.remove("IFD0:_seen"); out.remove("_xmp")
        return out
    }

    // --- JPEG: APP1 (EXIF, XMP), APP13 (IPTC), Samsung trailer

    private fun jpeg(src: Src, out: MutableMap<String, Any?>) {
        var p = 2L
        while (p + 4 <= src.size) {
            val m = src.read(p, 4)
            if (m.size < 4 || u8(m, 0) != 0xFF) break
            val marker = u8(m, 1)
            if (marker == 0xFF) { p++; continue }
            if (marker == 0xD8 || marker in 0xD0..0xD7 || marker == 0x01) { p += 2; continue }
            if (marker == 0xDA || marker == 0xD9) break // image data: no metadata after this point (except trailers)
            val len = u16be(m, 2)
            if (len < 2) break
            val segStart = p + 4; val segLen = len - 2
            if (marker == 0xE1 || marker == 0xED) {
                val seg = src.read(segStart, segLen)
                if (marker == 0xE1 && startsWith(seg, "Exif\u0000")) {
                    var h = 6; while (startsWith(seg.copyOfRange(minOf(h, seg.size), minOf(h + 6, seg.size)), "Exif\u0000")) h += 6 // header repeated by another program: mendExif() in src/check.js
                    if (!out.containsKey("IFD0:_seen")) tiffAll(ByteSrc(seg, h), 0, out, false)
                } else if (marker == 0xE1 && startsWith(seg, XMP_SIG)) {
                    if (!out.containsKey("_xmp")) { out["_xmp"] = true; Xmp.parse(String(seg, XMP_SIG.length, seg.size - XMP_SIG.length, Charsets.UTF_8), out) }
                } else if (marker == 0xED && startsWith(seg, "Photoshop 3.0\u0000")) {
                    photoshop(seg, 14, out)
                }
            }
            p = segStart + segLen
        }
        out.remove("IFD0:_seen"); out.remove("_xmp")
        // Samsung motion photo: the video sits in a trailer at the end of the file, named in its last block
        if (src.size > 32) {
            val tail = src.read(maxOf(0, src.size - 65536), 65536)
            if (indexOf(tail, "MotionPhoto_Data".toByteArray()) >= 0) out["Samsung:EmbeddedVideoType"] = "MotionPhoto_Data"
        }
    }

    private const val XMP_SIG = "http://ns.adobe.com/xap/1.0/\u0000"

    /** Photoshop image resources (8BIM blocks); 0x0404 holds IPTC. */
    private fun photoshop(b: ByteArray, start: Int, out: MutableMap<String, Any?>) {
        var p = start
        while (p + 12 <= b.size && fourcc(b, p) == "8BIM") {
            val id = u16be(b, p + 4)
            val nameLen = u8(b, p + 6)
            var q = p + 6 + 1 + nameLen
            if ((1 + nameLen) % 2 == 1) q++
            if (q + 4 > b.size) break
            val size = u32be(b, q).toInt(); q += 4
            if (size < 0 || q + size > b.size) break
            if (id == 0x0404) iptc(b, q, q + size, out)
            p = q + size + (size and 1)
        }
    }

    // --- IPTC IIM (record 2), dates and times as ExifTool -n gives them

    private val IPTC_TAGS = mapOf(5 to "ObjectName", 25 to "Keywords", 55 to "DateCreated", 60 to "TimeCreated",
        80 to "By-line", 90 to "City", 92 to "Sub-location", 95 to "Province-State", 100 to "Country-PrimaryLocationCode",
        101 to "Country-PrimaryLocationName", 116 to "CopyrightNotice", 120 to "Caption-Abstract")
    private val IPTC_LISTS = setOf(25, 80)

    private fun iptc(b: ByteArray, start: Int, end: Int, out: MutableMap<String, Any?>) {
        var p = start
        var utf8 = false
        val raw = mutableListOf<Pair<Int, ByteArray>>()
        while (p + 5 <= end && u8(b, p) == 0x1C) {
            val rec = u8(b, p + 1); val ds = u8(b, p + 2)
            var len = u16be(b, p + 3); p += 5
            if (len and 0x8000 != 0) { // extended length
                val n = len and 0x7FFF; var l = 0L
                for (i in 0 until n) l = (l shl 8) or u8(b, p + i).toLong()
                p += n; len = l.toInt()
            }
            if (len < 0 || p + len > end) break
            val v = b.copyOfRange(p, p + len); p += len
            if (rec == 1 && ds == 90) utf8 = v.contentEquals(byteArrayOf(0x1B, 0x25, 0x47))
            if (rec == 2 && IPTC_TAGS.containsKey(ds)) raw.add(ds to v)
        }
        for ((ds, v) in raw) {
            var s = if (utf8) String(v, Charsets.UTF_8) else decodeText(v)
            if (ds == 55 && s.length == 8) s = "${s.substring(0, 4)}:${s.substring(4, 6)}:${s.substring(6, 8)}"
            if (ds == 60 && s.length >= 6) s = "${s.substring(0, 2)}:${s.substring(2, 4)}:${s.substring(4, 6)}" +
                (if (s.length >= 11) "${s[6]}${s.substring(7, 9)}:${s.substring(9, 11)}" else "")
            val key = "IPTC:" + IPTC_TAGS[ds]
            if (ds in IPTC_LISTS) addToList(out, key, s)
            else if (!out.containsKey(key)) out[key] = s
        }
    }

    // --- TIFF structure (EXIF block, TIFF and DNG files)

    private class Tiff(val s: Src, val base: Long) {
        val le: Boolean
        init {
            val h = s.read(base, 2)
            le = h.size == 2 && h[0] == 'I'.code.toByte()
        }
        fun bytes(p: Long, n: Int) = s.read(base + p, n)
        fun u16(p: Long): Int { val b = bytes(p, 2); if (b.size < 2) return -1; return if (le) u8(b, 0) or (u8(b, 1) shl 8) else (u8(b, 0) shl 8) or u8(b, 1) }
        fun u32(p: Long): Long { val b = bytes(p, 4); if (b.size < 4) return -1; return if (le) u32le(b, 0) else u32be(b, 0) }
        fun u16of(b: ByteArray, o: Int) = if (le) u8(b, o) or (u8(b, o + 1) shl 8) else (u8(b, o) shl 8) or u8(b, o + 1)
        fun u32of(b: ByteArray, o: Int) = if (le) u32le(b, o) else u32be(b, o)
    }

    private class Entry(val tag: Int, val type: Int, val count: Long, val at: Long)

    private val TYPE_SIZE = intArrayOf(0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4)

    private fun ifd(t: Tiff, off: Long): List<Entry> {
        if (off <= 0) return emptyList()
        val n = t.u16(off)
        if (n <= 0 || n > 1000) return emptyList()
        val b = t.bytes(off + 2, n * 12)
        val out = ArrayList<Entry>(n)
        for (i in 0 until n) {
            val o = i * 12
            if (o + 12 > b.size) break
            val tag = t.u16of(b, o); val type = t.u16of(b, o + 2); val count = t.u32of(b, o + 4)
            val size = if (type in 1..13) TYPE_SIZE[type] * count else 0
            val at = if (size in 0..4) off + 2 + o + 8 else t.u32of(b, o + 8)
            out.add(Entry(tag, type, count, at))
        }
        return out
    }

    private fun raw(t: Tiff, e: Entry): ByteArray {
        if (e.type !in 1..13) return ByteArray(0)
        val n = TYPE_SIZE[e.type] * e.count
        if (n <= 0 || n > MAX_BLOCK) return ByteArray(0)
        return t.bytes(e.at, n.toInt())
    }

    /** A value as ExifTool -n gives it: text, a number, or numbers separated by spaces. */
    private fun value(t: Tiff, e: Entry): Any? {
        val b = raw(t, e)
        if (b.isEmpty()) return null
        return when (e.type) {
            2 -> decodeText(trimNul(b)).trim()
            1, 7 -> if (e.count == 1L) u8(b, 0) else b
            3, 8 -> nums((0 until e.count.toInt()).map { val v = t.u16of(b, it * 2); if (e.type == 8 && v > 32767) v - 65536 else v })
            4, 9 -> nums((0 until e.count.toInt()).map { val v = t.u32of(b, it * 4); if (e.type == 9) v.toInt().toLong() else v })
            5, 10 -> nums((0 until e.count.toInt()).map {
                var n = t.u32of(b, it * 8); var d = t.u32of(b, it * 8 + 4)
                if (e.type == 10) { n = n.toInt().toLong(); d = d.toInt().toLong() }
                if (d == 0L) 0.0 else n.toDouble() / d
            })
            else -> null
        }
    }

    private fun nums(l: List<Number>): Any = if (l.size == 1) l[0] else l.joinToString(" ") { fmtNum(it) }

    private fun fmtNum(n: Number): String = when (n) {
        is Double -> if (n == Math.floor(n) && Math.abs(n) < 1e15) n.toLong().toString() else n.toString()
        else -> n.toString()
    }

    private val IFD0_TAGS = mapOf(0x010E to "ImageDescription", 0x010F to "Make", 0x0110 to "Model", 0x0112 to "Orientation",
        0x0132 to "ModifyDate", 0x013B to "Artist", 0x8298 to "Copyright", 0x4746 to "Rating", 0x4749 to "RatingPercent")
    private val XP_TAGS = mapOf(0x9C9B to "XPTitle", 0x9C9C to "XPComment", 0x9C9D to "XPAuthor", 0x9C9E to "XPKeywords")
    private val EXIF_TAGS = mapOf(0x9003 to "DateTimeOriginal", 0x9004 to "CreateDate", 0x9010 to "OffsetTime",
        0x9011 to "OffsetTimeOriginal", 0x9012 to "OffsetTimeDigitized")

    /** IFD0, Exif and GPS directories; for a TIFF or DNG file (whole = true), also its XMP and IPTC tags. */
    private fun tiffAll(src: Src, base: Long, out: MutableMap<String, Any?>, whole: Boolean) {
        val t = Tiff(src, base)
        out["IFD0:_seen"] = true
        val ifd0 = ifd(t, t.u32(4))
        var exifOff = 0L; var gpsOff = 0L
        for (e in ifd0) {
            IFD0_TAGS[e.tag]?.let { name -> value(t, e)?.let { v -> if (v !is ByteArray) put(out, "IFD0:$name", v) } }
            XP_TAGS[e.tag]?.let { name ->
                val b = raw(t, e)
                if (b.isNotEmpty()) { val s = String(b, Charsets.UTF_16LE).trimEnd('\u0000').trim(); if (s.isNotEmpty()) put(out, "IFD0:$name", s) }
            }
            when (e.tag) {
                0x8769 -> exifOff = (value(t, e) as? Number)?.toLong() ?: 0
                0x8825 -> gpsOff = (value(t, e) as? Number)?.toLong() ?: 0
                0x02BC -> if (whole) { val b = raw(t, e); if (b.isNotEmpty()) Xmp.parse(String(trimNul(b), Charsets.UTF_8), out) }
                0x83BB -> if (whole) { val b = raw(t, e); if (b.isNotEmpty()) iptc(b, 0, b.size, out) }
            }
        }
        for (e in ifd(t, exifOff)) {
            EXIF_TAGS[e.tag]?.let { name -> value(t, e)?.let { v -> if (v !is ByteArray) put(out, "ExifIFD:$name", v) } }
            if (e.tag == 0x9286) userComment(raw(t, e), t.le)?.let { put(out, "ExifIFD:UserComment", it) }
        }
        val gps = ifd(t, gpsOff)
        for (e in gps) {
            val v = value(t, e) ?: continue
            when (e.tag) {
                1 -> put(out, "GPS:GPSLatitudeRef", v)
                3 -> put(out, "GPS:GPSLongitudeRef", v)
                2 -> dms(v)?.let { put(out, "GPS:GPSLatitude", it) } ?: put(out, "GPS:GPSLatitude", "")
                4 -> dms(v)?.let { put(out, "GPS:GPSLongitude", it) } ?: put(out, "GPS:GPSLongitude", "")
                5 -> put(out, "GPS:GPSAltitudeRef", v)
                6 -> if (v is Number) put(out, "GPS:GPSAltitude", v)
            }
        }
        // GPS tags present with no value (what Android leaves when it hides the position): blank, like ExifTool
        if (gps.any { it.tag == 2 } && !out.containsKey("GPS:GPSLatitude")) out["GPS:GPSLatitude"] = ""
    }

    private fun dms(v: Any): Double? {
        val p = when (v) { is Number -> listOf(v.toDouble()); is String -> v.split(' ').mapNotNull { it.toDoubleOrNull() }; else -> return null }
        if (p.isEmpty()) return null
        val d = p[0] + (p.getOrNull(1) ?: 0.0) / 60 + (p.getOrNull(2) ?: 0.0) / 3600
        return round(d, 10)
    }

    private fun userComment(b: ByteArray, le: Boolean): String? {
        if (b.size <= 8) return null
        val head = String(b, 0, 8, Charsets.ISO_8859_1)
        val body = b.copyOfRange(8, b.size)
        val s = when {
            head.startsWith("UNICODE") -> String(body, if (le) Charsets.UTF_16LE else Charsets.UTF_16BE)
            else -> decodeText(body)
        }
        return s.trimEnd('\u0000', ' ').takeIf { it.isNotEmpty() }
    }

    // --- ISO base media files: HEIC/HEIF/AVIF images, MP4/MOV/3GP videos

    private fun isobmff(src: Src, out: MutableMap<String, Any?>, brand: String) {
        val image = brand in setOf("heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1", "avif", "avis")
        if (image) out["File:FileType"] = if (brand.startsWith("avi")) "AVIF" else "HEIC"
        else out["File:FileType"] = when { brand == "qt  " -> "MOV"; brand.startsWith("3g") -> "3GP"; brand == "M4V " -> "M4V"; else -> "MP4" }
        for (b in boxes(src, 0, src.size)) {
            when (b.type) {
                "meta" -> if (image) heifMeta(src, b, out)
                "moov" -> if (!image) moov(src, b, out)
                "uuid" -> {
                    val id = src.read(b.data, 16)
                    if (id.contentEquals(XMP_UUID) && b.end - b.data - 16 in 1..MAX_BLOCK) {
                        val x = src.read(b.data + 16, (b.end - b.data - 16).toInt())
                        Xmp.parse(String(x, Charsets.UTF_8), out)
                    }
                }
                "mpvd" -> if (image) out["Samsung:EmbeddedVideoType"] = "MotionPhoto_Data"
            }
        }
    }

    private val XMP_UUID = byteArrayOf(0xBE.toByte(), 0x7A, 0xCF.toByte(), 0xCB.toByte(), 0x97.toByte(), 0xA9.toByte(), 0x42,
        0xE8.toByte(), 0x9C.toByte(), 0x71, 0x99.toByte(), 0x94.toByte(), 0x91.toByte(), 0xE3.toByte(), 0xAF.toByte(), 0xAC.toByte())

    private class Box(val type: String, val start: Long, val data: Long, val end: Long)

    private fun boxes(src: Src, from: Long, to: Long): List<Box> {
        val out = mutableListOf<Box>()
        var p = from
        while (p + 8 <= to && out.size < 10000) {
            val h = src.read(p, 16)
            if (h.size < 8) break
            var size = u32be(h, 0); val type = fourcc(h, 4)
            var data = p + 8
            if (size == 1L) { if (h.size < 16) break; size = u64be(h, 8); data = p + 16 }
            else if (size == 0L) size = to - p
            if (size < 8 || p + size > to + 0) { if (size < 8) break; size = to - p }
            out.add(Box(type, p, data, p + size))
            p += size
        }
        return out
    }

    private fun heifMeta(src: Src, meta: Box, out: MutableMap<String, Any?>) {
        val kids = boxes(src, meta.data + 4, meta.end) // full box
        val types = HashMap<Long, String>(); val mimes = HashMap<Long, String>()
        var idat: Box? = null
        class Ext(val off: Long, val len: Long)
        class Loc(val method: Int, val base: Long, val ext: List<Ext>)
        val locs = HashMap<Long, Loc>()
        for (k in kids) when (k.type) {
            "iinf" -> {
                val h = src.read(k.data, 8); val v = u8(h, 0)
                val first = k.data + 4 + if (v == 0) 2 else 4
                for (e in boxes(src, first, k.end)) if (e.type == "infe") {
                    val b = src.read(e.data, minOf(512L, e.end - e.data).toInt())
                    val ver = u8(b, 0)
                    if (ver < 2) continue
                    var q = 4
                    val id = if (ver == 2) u16be(b, q).toLong().also { q += 2 } else u32be(b, q).also { q += 4 }
                    q += 2 // protection index
                    val type = fourcc(b, q); q += 4
                    types[id] = type
                    if (type == "mime") {
                        val nameEnd = indexOf(b, byteArrayOf(0), q); if (nameEnd < 0) continue
                        val ctEnd = indexOf(b, byteArrayOf(0), nameEnd + 1)
                        mimes[id] = String(b, nameEnd + 1, (if (ctEnd < 0) b.size else ctEnd) - nameEnd - 1, Charsets.US_ASCII)
                    }
                }
            }
            "idat" -> idat = k
            "iloc" -> {
                val len = minOf(k.end - k.data, 1L shl 20).toInt()
                val b = src.read(k.data, len)
                val ver = u8(b, 0); var q = 4
                val offSize = u8(b, q) shr 4; val lenSize = u8(b, q) and 15
                val baseSize = u8(b, q + 1) shr 4; val idxSize = if (ver == 1 || ver == 2) u8(b, q + 1) and 15 else 0
                q += 2
                fun n(sz: Int): Long { var v = 0L; for (i in 0 until sz) v = (v shl 8) or u8(b, q + i).toLong(); q += sz; return v }
                val count = if (ver < 2) n(2) else n(4)
                for (i in 0 until count) {
                    if (q >= b.size) break
                    val id = if (ver < 2) n(2) else n(4)
                    val method = if (ver == 1 || ver == 2) (n(2) and 15).toInt() else 0
                    n(2) // data reference index
                    val base = n(baseSize)
                    val extents = n(2)
                    val list = mutableListOf<Ext>()
                    for (j in 0 until extents) { if (idxSize > 0) n(idxSize); list.add(Ext(n(offSize), n(lenSize))) }
                    locs[id] = Loc(method, base, list)
                }
            }
        }
        fun itemBytes(id: Long): ByteArray? {
            val l = locs[id] ?: return null
            val bo = ByteArrayOutputStream()
            for (e in l.ext) {
                if (e.len <= 0 || e.len > MAX_BLOCK) return null
                val at = l.base + e.off + if (l.method == 1) (idat?.data ?: return null) else 0
                if (l.method > 1) return null
                bo.write(src.read(at, e.len.toInt()))
            }
            return bo.toByteArray()
        }
        for ((id, type) in types) {
            if (type == "Exif") {
                val b = itemBytes(id) ?: continue
                if (b.size < 8) continue
                val skip = u32be(b, 0).toInt()
                val start = 4 + skip
                if (start in 0 until b.size) tiffAll(ByteSrc(b, start), 0, out, false)
            } else if (type == "mime" && (mimes[id] ?: "").contains("rdf+xml")) {
                val b = itemBytes(id) ?: continue
                Xmp.parse(String(b, Charsets.UTF_8), out)
            }
        }
        out.remove("IFD0:_seen")
    }

    private fun moov(src: Src, moov: Box, out: MutableMap<String, Any?>) {
        for (b in boxes(src, moov.data, moov.end)) when (b.type) {
            "mvhd" -> {
                val h = src.read(b.data, 32); val v = u8(h, 0)
                val created: Long; val scale: Long; val dur: Long
                if (v == 1) { created = u64be(h, 4); scale = u32be(h, 20); dur = u64be(h, 24) }
                else { created = u32be(h, 4); scale = u32be(h, 12); dur = u32be(h, 16) }
                if (created > 0) out["QuickTime:CreateDate"] = utcDate(created - EPOCH_1904)
                if (scale > 0) out["QuickTime:Duration"] = round(dur.toDouble() / scale, 3)
            }
            "udta" -> udta(src, b, out)
            "meta" -> metaBox(src, b, out)
        }
    }

    private const val EPOCH_1904 = 2082844800L

    private fun udta(src: Src, udta: Box, out: MutableMap<String, Any?>) {
        for (b in boxes(src, udta.data, udta.end)) {
            when (b.type) {
                "XMP_" -> if (b.end - b.data in 1..MAX_BLOCK) Xmp.parse(String(src.read(b.data, (b.end - b.data).toInt()), Charsets.UTF_8), out)
                "\u00A9xyz" -> qtString(src, b)?.let { iso6709(it)?.let { v -> out["UserData:GPSCoordinates"] = v } }
                "\u00A9nam" -> qtString(src, b)?.let { out["UserData:Title"] = it }
                "meta" -> metaBox(src, b, out)
            }
        }
    }

    private fun qtString(src: Src, b: Box): String? {
        val d = src.read(b.data, minOf(4096L, b.end - b.data).toInt())
        if (d.size < 4) return null
        val n = u16be(d, 0)
        if (n in 1..(d.size - 4)) return String(d, 4, n, Charsets.UTF_8).trim()
        return null
    }

    private val ILST = mapOf("\u00A9nam" to "Title", "\u00A9cmt" to "Comment", "desc" to "Description", "\u00A9ART" to "Artist",
        "cprt" to "Copyright", "\u00A9xyz" to "GPSCoordinates")

    private fun itemList(src: Src, ilst: Box, out: MutableMap<String, Any?>) {
        for (item in boxes(src, ilst.data, ilst.end)) {
            val name = ILST[item.type] ?: continue
            for (d in boxes(src, item.data, item.end)) if (d.type == "data" && d.end - d.data in 9..65536) {
                val b = src.read(d.data, (d.end - d.data).toInt())
                var s = String(b, 8, b.size - 8, Charsets.UTF_8).trim()
                if (name == "GPSCoordinates") s = iso6709(s) ?: continue
                out.putIfAbsent("ItemList:$name", s)
            }
        }
    }

    /** A meta box (full box or not, depending on the writer): Apple QuickTime keys (keys + ilst: creation date with its
     *  offset, location, make, model) or an iTunes-style item list. */
    private fun metaBox(src: Src, meta: Box, out: MutableMap<String, Any?>) {
        val h = src.read(meta.data, 8)
        val kids = boxes(src, if (fourcc(h, 4) == "hdlr") meta.data else meta.data + 4, meta.end)
        for (k in kids) if (k.type == "ilst") itemList(src, k, out)
        val keysBox = kids.firstOrNull { it.type == "keys" } ?: return
        val keys = mutableListOf<String>()
        keysBox.let { k ->
            val b = src.read(k.data, minOf(65536L, k.end - k.data).toInt())
            val n = u32be(b, 4).toInt(); var q = 8
            for (i in 0 until n) {
                if (q + 8 > b.size) break
                val sz = u32be(b, q).toInt()
                if (sz < 8 || q + sz > b.size) break
                keys.add(String(b, q + 8, sz - 8, Charsets.UTF_8)); q += sz
            }
        }
        val ilst = kids.firstOrNull { it.type == "ilst" } ?: return
        for (item in boxes(src, ilst.data, ilst.end)) {
            val idx = u32be(src.read(item.start + 4, 4), 0).toInt() - 1
            val key = keys.getOrNull(idx) ?: continue
            val d = boxes(src, item.data, item.end).firstOrNull { it.type == "data" } ?: continue
            if (d.end - d.data !in 9..65536) continue
            val b = src.read(d.data, (d.end - d.data).toInt())
            val s = String(b, 8, b.size - 8, Charsets.UTF_8).trim()
            when (key) {
                "com.apple.quicktime.creationdate" -> out.putIfAbsent("Keys:CreationDate", isoDate(s))
                "com.apple.quicktime.location.ISO6709" -> iso6709(s)?.let { out.putIfAbsent("Keys:GPSCoordinates", it) }
                "com.apple.quicktime.make" -> out.putIfAbsent("Keys:Make", s)
                "com.apple.quicktime.model" -> out.putIfAbsent("Keys:Model", s)
            }
        }
    }

    private val ISO_DATE = Regex("^(\\d{4})-(\\d{2})-(\\d{2})(?:[T ](\\d{2}):(\\d{2})(?::(\\d{2}))?(\\.\\d+)?)?\\s*(Z|[+-]\\d{2}:?\\d{2})?$")

    /** ISO 8601 date (XMP, QuickTime keys) → "YYYY:MM:DD hh:mm:ss+hh:mm", as ExifTool gives it. */
    fun isoDate(s: String): String {
        val m = ISO_DATE.find(s.trim()) ?: return s
        val g = m.groupValues
        var r = "${g[1]}:${g[2]}:${g[3]}"
        if (g[4].isNotEmpty()) r += " ${g[4]}:${g[5]}" + (if (g[6].isNotEmpty()) ":${g[6]}" else "") + g[7]
        var z = g[8]
        if (z == "Z") z = "Z" else if (z.length == 5) z = z.substring(0, 3) + ":" + z.substring(3)
        return r + z
    }

    /** "+48.8566+002.3522+035.000/" → "48.8566 2.3522 35" (ExifTool -n). */
    fun iso6709(s: String): String? {
        val m = Regex("([+-]\\d+(?:\\.\\d+)?)([+-]\\d+(?:\\.\\d+)?)([+-]\\d+(?:\\.\\d+)?)?").find(s) ?: return null
        return m.groupValues.drop(1).filter { it.isNotEmpty() }.map { fmtNum(it.toDouble()) }.joinToString(" ")
    }

    // --- PNG and WebP

    private fun png(src: Src, out: MutableMap<String, Any?>) {
        var p = 8L
        while (p + 12 <= src.size) {
            val h = src.read(p, 8)
            if (h.size < 8) break
            val len = u32be(h, 0); val type = fourcc(h, 4)
            if (len < 0 || len > Int.MAX_VALUE) break
            if (type == "eXIf" && len in 8..MAX_BLOCK) tiffAll(ByteSrc(src.read(p + 8, len.toInt())), 0, out, false)
            if (type == "iTXt" && len in 20..MAX_BLOCK) {
                val b = src.read(p + 8, len.toInt())
                val kEnd = indexOf(b, byteArrayOf(0))
                if (kEnd > 0 && String(b, 0, kEnd, Charsets.ISO_8859_1) == "XML:com.adobe.xmp" && u8(b, kEnd + 1) == 0) {
                    var q = kEnd + 3
                    q = indexOf(b, byteArrayOf(0), q) + 1; if (q <= 0) continue // language
                    q = indexOf(b, byteArrayOf(0), q) + 1; if (q <= 0) continue // translated keyword
                    Xmp.parse(String(b, q, b.size - q, Charsets.UTF_8), out)
                }
            }
            if (type == "IEND") break
            p += 12 + len
        }
        out.remove("IFD0:_seen")
    }

    private fun webp(src: Src, out: MutableMap<String, Any?>) {
        var p = 12L
        while (p + 8 <= src.size) {
            val h = src.read(p, 8)
            if (h.size < 8) break
            val type = fourcc(h, 0); val len = u32le(h, 4)
            if (type == "EXIF" && len in 8..MAX_BLOCK) {
                val b = src.read(p + 8, len.toInt())
                tiffAll(ByteSrc(b, if (startsWith(b, "Exif\u0000")) 6 else 0), 0, out, false)
            }
            if (type == "XMP " && len in 1..MAX_BLOCK) Xmp.parse(String(src.read(p + 8, len.toInt()), Charsets.UTF_8), out)
            p += 8 + len + (len and 1)
        }
        out.remove("IFD0:_seen")
    }

    // --- Helpers

    private fun put(out: MutableMap<String, Any?>, k: String, v: Any) { if (!out.containsKey(k)) out[k] = v }

    @Suppress("UNCHECKED_CAST")
    internal fun addToList(out: MutableMap<String, Any?>, k: String, v: Any) {
        when (val cur = out[k]) {
            null -> out[k] = v
            is MutableList<*> -> (cur as MutableList<Any>).add(v)
            else -> out[k] = mutableListOf(cur, v)
        }
    }

    fun utcDate(sec: Long): String {
        val c = Calendar.getInstance(TimeZone.getTimeZone("UTC")); c.timeInMillis = sec * 1000
        return String.format("%04d:%02d:%02d %02d:%02d:%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1,
            c.get(Calendar.DAY_OF_MONTH), c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE), c.get(Calendar.SECOND))
    }

    /** UTF-8 when the bytes are valid UTF-8, otherwise Latin-1 (old cameras and programs). */
    fun decodeText(b: ByteArray): String = try {
        Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(b)).toString()
    } catch (e: CharacterCodingException) { oldText.set(true); String(b, Charsets.ISO_8859_1) }

    private fun trimNul(b: ByteArray): ByteArray { var n = b.size; while (n > 0 && b[n - 1] == 0.toByte()) n--; return if (n == b.size) b else b.copyOf(n) }
    fun round(d: Double, places: Int): Double { val f = Math.pow(10.0, places.toDouble()); return Math.round(d * f) / f }
    private fun u8(b: ByteArray, o: Int) = if (o in b.indices) b[o].toInt() and 0xFF else 0
    private fun u16be(b: ByteArray, o: Int) = (u8(b, o) shl 8) or u8(b, o + 1)
    private fun u32be(b: ByteArray, o: Int) = (u8(b, o).toLong() shl 24) or (u8(b, o + 1).toLong() shl 16) or (u8(b, o + 2).toLong() shl 8) or u8(b, o + 3).toLong()
    private fun u32le(b: ByteArray, o: Int) = (u8(b, o + 3).toLong() shl 24) or (u8(b, o + 2).toLong() shl 16) or (u8(b, o + 1).toLong() shl 8) or u8(b, o).toLong()
    private fun u64be(b: ByteArray, o: Int) = (u32be(b, o) shl 32) or u32be(b, o + 4)
    private fun fourcc(b: ByteArray, o: Int) = if (o + 4 <= b.size) String(b, o, 4, Charsets.ISO_8859_1) else ""
    private fun startsWith(b: ByteArray, s: String): Boolean {
        if (b.size < s.length) return false
        for (i in s.indices) if (b[i] != s[i].code.toByte()) return false
        return true
    }
    private fun indexOf(b: ByteArray, needle: ByteArray, from: Int = 0): Int {
        outer@ for (i in maxOf(0, from)..b.size - needle.size) {
            for (j in needle.indices) if (b[i + j] != needle[j]) continue@outer
            return i
        }
        return -1
    }
}
