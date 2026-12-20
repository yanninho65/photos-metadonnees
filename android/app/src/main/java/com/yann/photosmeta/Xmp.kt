package com.yann.photosmeta

// Pure Kotlin (no Android classes): also compiled and tested on a plain JVM (tests/kotlin).
//
// XMP packet → the ExifTool names the page reads (XMP-<group>:<Tag>, structures as nested maps with
// capitalized field names, lists as lists, language alternatives as their x-default text), like
// `exiftool -json -G1 -n -struct`. A small tolerant XML parser: no DTD, no external entities.

object Xmp {
    private const val RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#"
    private const val XML = "http://www.w3.org/XML/1998/namespace"

    /** Namespace → ExifTool family 1 group. Other namespaces are skipped. */
    private val GROUPS = mapOf(
        "http://purl.org/dc/elements/1.1/" to "XMP-dc",
        "http://ns.adobe.com/xap/1.0/" to "XMP-xmp",
        "http://ns.adobe.com/exif/1.0/" to "XMP-exif",
        "http://ns.adobe.com/tiff/1.0/" to "XMP-tiff",
        "http://ns.adobe.com/photoshop/1.0/" to "XMP-photoshop",
        "http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/" to "XMP-iptcCore",
        "http://www.digikam.org/ns/1.0/" to "XMP-digiKam",
        "http://ns.adobe.com/lightroom/1.0/" to "XMP-lr",
        "http://ns.microsoft.com/photo/1.0" to "XMP-microsoft",
        "http://ns.microsoft.com/photo/1.0/" to "XMP-microsoft",
        "http://ns.microsoft.com/photo/1.2/" to "XMP-MP",
        "http://www.metadataworkinggroup.com/schemas/regions/" to "XMP-mwg-rs",
        "http://ns.google.com/photos/1.0/camera/" to "XMP-GCamera",
        "http://ns.google.com/photos/1.0/container/" to "XMP-GContainer",
        "http://ns.acdsee.com/iptc/1.0/" to "XMP-acdsee",
    )
    /** Tags whose ExifTool name is not the property name. */
    private val RENAMED = mapOf("XMP-mwg-rs:Regions" to "XMP-mwg-rs:RegionInfo", "XMP-MP:RegionInfo" to "XMP-MP:RegionInfoMP",
        "XMP-GContainer:Directory" to "XMP-GContainer:ContainerDirectory", "XMP-microsoft:Rating" to "XMP-microsoft:RatingPercent")
    private val NUMERIC = setOf("XMP-xmp:Rating", "XMP-microsoft:RatingPercent", "XMP-GCamera:MotionPhoto",
        "XMP-GCamera:MicroVideo", "XMP-exif:GPSAltitudeRef", "XMP-GCamera:MotionPhotoVersion")

    class Node(val ns: String, val local: String, val attrs: List<Attr>) {
        val kids = ArrayList<Node>(2)
        val text = StringBuilder()
        fun attr(ns: String, local: String) = attrs.firstOrNull { it.ns == ns && it.local == local }?.value
    }
    class Attr(val ns: String, val local: String, val value: String)

    /** Adds the packet's properties to out (properties already in out are kept: the first block read wins). */
    fun parse(xml: String, out: MutableMap<String, Any?>) {
        val root = try { xmlTree(xml) } catch (e: Exception) { return }
        val descs = ArrayList<Node>()
        fun findDescs(n: Node, inRdf: Boolean) {
            for (k in n.kids) {
                if (inRdf && k.ns == RDF && k.local == "Description") descs.add(k)
                else findDescs(k, inRdf || (k.ns == RDF && k.local == "RDF"))
            }
        }
        findDescs(root, false)
        for (d in descs) {
            for (a in d.attrs) {
                if (a.ns == RDF || a.ns == XML || a.ns.isEmpty()) continue
                prop(a.ns, a.local, a.value, out)
            }
            for (k in d.kids) prop(k.ns, k.local, value(k), out)
        }
    }

    private fun prop(ns: String, local: String, v: Any?, out: MutableMap<String, Any?>) {
        val group = GROUPS[ns] ?: return
        if (v == null) return
        var key = "$group:${cap(local)}"
        key = RENAMED[key] ?: key
        if (out.containsKey(key)) return
        out[key] = when {
            key == "XMP-exif:GPSLatitude" || key == "XMP-exif:GPSLongitude" -> (v as? String)?.let { gpsCoord(it) } ?: return
            key == "XMP-exif:GPSAltitude" -> (v as? String)?.let { rational(it) } ?: return
            key.contains("Date") && v is String -> MetaReader.isoDate(v)
            key in NUMERIC -> (v as? String)?.trim()?.toDoubleOrNull()?.let { if (it == Math.floor(it)) it.toLong() else it } ?: v
            else -> v
        }
    }

    /** The value of a property element: text, list, language alternative (x-default) or structure. */
    private fun value(n: Node): Any? {
        n.attr(RDF, "resource")?.let { return it }
        val elems = n.kids
        val container = elems.firstOrNull { it.ns == RDF && (it.local == "Bag" || it.local == "Seq" || it.local == "Alt") }
        if (container != null) {
            val lis = container.kids.filter { it.ns == RDF && it.local == "li" }
            if (container.local == "Alt") {
                val pick = lis.firstOrNull { it.attr(XML, "lang") == "x-default" } ?: lis.firstOrNull() ?: return ""
                return value(pick)
            }
            return lis.mapNotNull { value(it) }
        }
        if (n.attr(RDF, "parseType") == "Resource") return struct(n)
        elems.firstOrNull { it.ns == RDF && it.local == "Description" }?.let { return struct(it) }
        if (elems.isNotEmpty() || n.attrs.any { it.ns != RDF && it.ns != XML && it.ns.isNotEmpty() }) return struct(n)
        return n.text.toString()
    }

    private fun struct(n: Node): Map<String, Any?> {
        val m = LinkedHashMap<String, Any?>()
        for (a in n.attrs) if (a.ns != RDF && a.ns != XML && a.ns.isNotEmpty()) m.putIfAbsent(cap(a.local), a.value)
        for (k in n.kids) if (k.ns != RDF) m.putIfAbsent(cap(k.local), value(k))
        return m
    }

    private fun cap(s: String) = if (s.isEmpty()) s else s.substring(0, 1).uppercase() + s.substring(1)

    /** "48,51.21N" or "48,51,12.6N" → signed decimal degrees. */
    fun gpsCoord(s: String): Double? {
        val t = s.trim()
        if (t.isEmpty()) return null
        val ref = t.last().uppercaseChar()
        val body = if (ref in "NSEW") t.dropLast(1) else t
        val p = body.split(',').map { it.trim().toDoubleOrNull() ?: return null }
        if (p.isEmpty()) return null
        var d = p[0] + (p.getOrNull(1) ?: 0.0) / 60 + (p.getOrNull(2) ?: 0.0) / 3600
        if (ref == 'S' || ref == 'W') d = -d
        return MetaReader.round(d, 10)
    }

    private fun rational(s: String): Double? {
        val p = s.trim().split('/')
        val n = p[0].toDoubleOrNull() ?: return null
        val d = if (p.size > 1) p[1].toDoubleOrNull() ?: return null else 1.0
        return if (d == 0.0) null else n / d
    }

    // --- XML

    private class Raw(val qname: String, val attrs: List<Pair<String, String>>) {
        val kids = ArrayList<Raw>(2)
        val text = StringBuilder()
    }

    fun xmlTree(s: String): Node {
        val root = Raw("", emptyList())
        val stack = ArrayDeque<Raw>(); stack.addLast(root)
        var i = 0
        val n = s.length
        while (i < n) {
            val c = s[i]
            if (c != '<') {
                val j = s.indexOf('<', i).let { if (it < 0) n else it }
                stack.last().text.append(unescape(s, i, j)); i = j; continue
            }
            when {
                s.startsWith("<?", i) -> { i = s.indexOf("?>", i).let { if (it < 0) n else it + 2 } }
                s.startsWith("<!--", i) -> { i = s.indexOf("-->", i).let { if (it < 0) n else it + 3 } }
                s.startsWith("<![CDATA[", i) -> {
                    val j = s.indexOf("]]>", i).let { if (it < 0) n else it }
                    stack.last().text.append(s, i + 9, j); i = minOf(n, j + 3)
                }
                s.startsWith("<!", i) -> { i = s.indexOf('>', i).let { if (it < 0) n else it + 1 } }
                s.startsWith("</", i) -> {
                    val j = s.indexOf('>', i).let { if (it < 0) n else it }
                    val name = s.substring(i + 2, j).trim()
                    // pop up to the matching element (tolerates unclosed elements)
                    val idx = stack.indexOfLast { it.qname == name }
                    if (idx > 0) while (stack.size > idx) stack.removeLast()
                    i = minOf(n, j + 1)
                }
                else -> {
                    var j = i + 1
                    while (j < n && !s[j].isWhitespace() && s[j] != '>' && s[j] != '/') j++
                    val name = s.substring(i + 1, j)
                    val attrs = ArrayList<Pair<String, String>>()
                    var selfClose = false
                    while (j < n) {
                        while (j < n && s[j].isWhitespace()) j++
                        if (j >= n) break
                        if (s[j] == '>') { j++; break }
                        if (s[j] == '/' ) { selfClose = true; j++; continue }
                        val a0 = j
                        while (j < n && s[j] != '=' && !s[j].isWhitespace() && s[j] != '>' && s[j] != '/') j++
                        val an = s.substring(a0, j)
                        while (j < n && s[j].isWhitespace()) j++
                        if (j < n && s[j] == '=') {
                            j++
                            while (j < n && s[j].isWhitespace()) j++
                            if (j < n && (s[j] == '"' || s[j] == '\'')) {
                                val q = s[j]; val e = s.indexOf(q, j + 1).let { if (it < 0) n else it }
                                attrs.add(an to unescape(s, j + 1, e)); j = minOf(n, e + 1)
                            }
                        } else if (an.isEmpty()) j++
                    }
                    val node = Raw(name, attrs)
                    stack.last().kids.add(node)
                    if (!selfClose) stack.addLast(node)
                    i = j
                }
            }
        }
        return resolve(root, mapOf("xml" to XML))
    }

    private fun resolve(r: Raw, parentNs: Map<String, String>): Node {
        var ns = parentNs
        val decl = r.attrs.filter { it.first == "xmlns" || it.first.startsWith("xmlns:") }
        if (decl.isNotEmpty()) {
            ns = HashMap(parentNs)
            for ((k, v) in decl) ns[if (k == "xmlns") "" else k.substring(6)] = v
        }
        fun split(q: String, isAttr: Boolean): Pair<String, String> {
            val c = q.indexOf(':')
            return if (c < 0) (if (isAttr) "" else ns[""] ?: "") to q else (ns[q.substring(0, c)] ?: "") to q.substring(c + 1)
        }
        val (ens, el) = split(r.qname, false)
        val attrs = r.attrs.filter { !(it.first == "xmlns" || it.first.startsWith("xmlns:")) }
            .map { val (a, l) = split(it.first, true); Attr(a, l, it.second) }
        val node = Node(ens, el, attrs)
        node.text.append(r.text)
        for (k in r.kids) node.kids.add(resolve(k, ns))
        return node
    }

    private fun unescape(s: String, from: Int, to: Int): String {
        val amp = s.indexOf('&', from)
        if (amp < 0 || amp >= to) return s.substring(from, to)
        val b = StringBuilder(to - from)
        var i = from
        while (i < to) {
            val c = s[i]
            if (c == '&') {
                val e = s.indexOf(';', i)
                if (e in (i + 1) until to && e - i <= 10) {
                    val ent = s.substring(i + 1, e)
                    val rep = when {
                        ent == "amp" -> "&"; ent == "lt" -> "<"; ent == "gt" -> ">"; ent == "quot" -> "\""; ent == "apos" -> "'"
                        ent.startsWith("#x") || ent.startsWith("#X") -> ent.substring(2).toIntOrNull(16)?.let { String(Character.toChars(it)) }
                        ent.startsWith("#") -> ent.substring(1).toIntOrNull()?.let { String(Character.toChars(it)) }
                        else -> null
                    }
                    if (rep != null) { b.append(rep); i = e + 1; continue }
                }
            }
            b.append(c); i++
        }
        return b.toString()
    }
}

/** Minimal JSON writer for the reader's maps (strings, numbers, booleans, lists, maps). */
object Json {
    fun write(v: Any?): String = StringBuilder().also { w(it, v) }.toString()
    private fun w(b: StringBuilder, v: Any?) {
        when (v) {
            null -> b.append("null")
            is String -> str(b, v)
            is Boolean -> b.append(v)
            is Double -> if (v.isFinite()) b.append(if (v == Math.floor(v) && Math.abs(v) < 1e15) v.toLong().toString() else v.toString()) else b.append("null")
            is Float -> w(b, v.toDouble())
            is Number -> b.append(v.toString())
            is Map<*, *> -> { b.append('{'); var f = true; for ((k, x) in v) { if (!f) b.append(','); f = false; str(b, k.toString()); b.append(':'); w(b, x) }; b.append('}') }
            is Iterable<*> -> { b.append('['); var f = true; for (x in v) { if (!f) b.append(','); f = false; w(b, x) }; b.append(']') }
            is ByteArray -> b.append("null")
            else -> str(b, v.toString())
        }
    }
    private fun str(b: StringBuilder, s: String) {
        b.append('"')
        for (c in s) when {
            c == '"' -> b.append("\\\""); c == '\\' -> b.append("\\\\")
            c == '\n' -> b.append("\\n"); c == '\r' -> b.append("\\r"); c == '\t' -> b.append("\\t")
            c < ' ' || c == '\u2028' || c == '\u2029' -> b.append(String.format("\\u%04x", c.code))
            else -> b.append(c)
        }
        b.append('"')
    }
}
