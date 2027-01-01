package com.yann.photosmeta

import java.io.File

/**
 * Two folders made one (pure Kotlin, JVM-tested: tests/kotlin/merge.sh). Everything is moved by renaming, nothing is ever
 * overwritten nor deleted: a name already taken becomes « name_1 » (its originals kept in _originaux follow it). Folders of
 * the same name are merged in turn, but those of `skip`, which stay whole. Hidden files stay (.nomedia would hide the other
 * folder; Android's trash follows its own files), and so does the folder that holds them. Files counted before and after.
 */
object DirMerge {
    const val ORIGINALS = "_originaux"

    /** moved: files and whole folders; dirs: folders whose path is now another one, for those that follow paths. */
    class Result { var moved = 0; val errors = ArrayList<String>(); val dirs = ArrayList<Pair<File, File>>() }

    /** Same: a folder that both hold, its path from the top; files in it (sub-folders left out); hidden: the other one is not shown (.nomedia). */
    class Same(val path: String, val files: Int, val hidden: Boolean)
    class Plan { var files = 0; var taken = 0; var hidden = false; val same = ArrayList<Same>() }

    /** Free name in a folder: "a.jpg", "a_1.jpg"… */
    fun freeFile(dir: File, wanted: String, also: File? = null): File {
        val (base, ext) = cut(wanted)
        var f = File(dir, wanted)
        var n = 1
        while (f.exists() || (also != null && File(also, f.name).exists())) f = File(dir, "${base}_${n++}$ext")
        return f
    }

    private fun cut(name: String): Pair<String, String> {
        val dot = name.lastIndexOf('.')
        return if (dot > 0) name.substring(0, dot) to name.substring(dot) else name to ""
    }

    /** What a merge would do; nothing is touched. */
    fun plan(src: File, dst: File, path: String = "", out: Plan = Plan()): Plan {
        val hidden = File(dst, ".nomedia").exists()
        if (path.isEmpty()) out.hidden = hidden
        for (f in (src.listFiles() ?: return out).sortedBy { it.name }) {
            if (f.path == dst.path) continue
            val same = File(dst, f.name)
            if (!f.isDirectory) { if (!f.name.startsWith(".")) { out.files++; if (same.exists()) out.taken++ } }
            else if (same.isDirectory && same.path != src.path) {
                val p = if (path.isEmpty()) f.name else "$path/${f.name}"
                if (f.name != ORIGINALS) out.same.add(Same(p, f.listFiles()?.count { it.isFile && !it.name.startsWith(".") } ?: 0, File(same, ".nomedia").exists()))
                plan(f, same, p, out)
            } else out.files += f.walk().count { it.isFile }
        }
        return out
    }

    /** Files under these folders and their bytes (one inside another: counted once). */
    private fun census(vararg dirs: File): Pair<Long, Long> {
        var n = 0L
        var size = 0L
        for (d in dirs) if (dirs.none { it != d && d.path.startsWith(it.path + "/") }) for (f in d.walk()) if (f.isFile) { n++; size += f.length() }
        return n to size
    }

    fun merge(src: File, dst: File, skip: Set<String> = emptySet()): Result {
        val res = Result()
        val before = census(src, dst)
        if (into(src, dst, "", skip, res)) { res.dirs.clear(); res.dirs.add(src to dst) }
        val after = census(src, dst)
        if (after.first < before.first || after.second < before.second) res.errors.add("Contrôle : ${before.first} fichiers avant, ${after.first} après")
        return res
    }

    /** → true when all of it went, but hidden files. */
    private fun into(src: File, dst: File, path: String, skip: Set<String>, res: Result): Boolean {
        val kids = src.listFiles()
        if (kids == null) { res.errors.add("${src.name} : illisible"); return false }
        var all = true
        val (dirs, files) = kids.sortedBy { it.name }.partition { it.isDirectory }
        for (f in files) if (!f.name.startsWith(".") && !file(f, src, dst, res)) all = false
        for (f in dirs) {
            if (f.path == dst.path) continue
            val p = if (path.isEmpty()) f.name else "$path/${f.name}"
            if (p in skip) { all = false; continue }
            val same = File(dst, f.name)
            // The folder that goes up into its parent: « Paris/Paris/Paris » is src itself
            if (same.path == src.path) { if (!into(f, src, p, skip, res)) all = false; continue }
            if (same.isDirectory) { if (into(f, same, p, skip, res)) res.dirs.add(f to same) else all = false; continue }
            if (same.exists() || !f.renameTo(same)) { res.errors.add("${f.name} : déplacement refusé"); all = false } else { res.moved++; res.dirs.add(f to same) }
        }
        src.delete() // only when nothing is left in it
        return all
    }

    private fun file(f: File, src: File, dst: File, res: Result): Boolean {
        val size = f.length()
        // Nor the name of an original kept there: it would be taken for the one of this photo
        val to = freeFile(dst, f.name, if (src.name == ORIGINALS) null else File(dst, ORIGINALS))
        if (!f.renameTo(to) || to.length() != size) { res.errors.add("${f.name} : déplacement refusé"); return false }
        res.moved++
        if (to.name != f.name && src.name != ORIGINALS) originals(f.name, src, File(dst, ORIGINALS), to.name, res)
        return true
    }

    /** The originals of a photo that changes its name: « a.jpg », « a_1.jpg » (unless there is a photo of that name). */
    private fun originals(name: String, src: File, dir: File, now: String, res: Result) {
        val (base, ext) = cut(name)
        val own = Regex(Regex.escape(base) + "_\\d+" + Regex.escape(ext), RegexOption.IGNORE_CASE)
        val l = File(src, ORIGINALS).listFiles()?.filter { it.isFile && (it.name.equals(name, true) || (own.matches(it.name) && !File(src, it.name).exists())) } ?: return
        if (l.isEmpty() || (!dir.isDirectory && !dir.mkdirs())) return // merged with the others
        for (o in l.sortedBy { it.name.length }) if (o.renameTo(freeFile(dir, now))) res.moved++ else res.errors.add("${o.name} : déplacement refusé")
    }
}
