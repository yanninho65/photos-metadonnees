package com.yann.photosmeta

import java.io.File

/**
 * Two folders made one (pure Kotlin, JVM-tested: tests/kotlin/merge.sh). Everything is moved by renaming, nothing is ever
 * overwritten: a name already taken becomes « name_1 ». Folders of the same name are merged in turn. Hidden files stay
 * (.nomedia would hide the other folder; Android's trash follows its own files), and so does the folder that holds them.
 */
object DirMerge {
    class Result { var moved = 0; val errors = ArrayList<String>() }

    /** Free name in a folder: "a.jpg", "a_1.jpg"… */
    fun freeFile(dir: File, wanted: String): File {
        val dot = wanted.lastIndexOf('.')
        val base = if (dot > 0) wanted.substring(0, dot) else wanted
        val ext = if (dot > 0) wanted.substring(dot) else ""
        var f = File(dir, wanted)
        var n = 1
        while (f.exists()) f = File(dir, "${base}_${n++}$ext")
        return f
    }

    fun merge(src: File, dst: File, res: Result = Result()): Result {
        val kids = src.listFiles()
        if (kids == null) { res.errors.add("${src.name} : illisible"); return res }
        for (f in kids.sortedBy { it.name }) {
            if (f.path == dst.path) continue
            if (f.isDirectory) {
                val same = File(dst, f.name)
                // The folder that goes up into its parent: « Paris/Paris/Paris » is src itself
                if (same.path == src.path) { merge(f, src, res); continue }
                if (same.isDirectory) { merge(f, same, res); continue }
                if (same.exists() || !f.renameTo(same)) res.errors.add("${f.name} : déplacement refusé") else res.moved++
            } else if (!f.name.startsWith(".")) {
                if (f.renameTo(freeFile(dst, f.name))) res.moved++ else res.errors.add("${f.name} : déplacement refusé")
            }
        }
        src.delete() // only when nothing is left in it
        return res
    }
}
