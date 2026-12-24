import com.yann.photosmeta.DirMerge
import java.io.File

// Two folders made one, on real files: names taken, sub-folders, hidden files, a folder into the one it is in
fun main() {
    val root = File("/tmp/dirmerge").apply { deleteRecursively(); mkdirs() }
    fun put(p: String, t: String = p) = File(root, p).run { parentFile.mkdirs(); writeText(t) }
    fun all() = root.walk().filter { it.isFile }.associate { it.relativeTo(root).path to it.readText() }
    fun check(ok: Boolean, what: String) { if (!ok) { println("FAILED $what\n${all()}"); System.exit(1) } }
    put("a/1.jpg", "a1"); put("a/2.jpg", "a2"); put("a/s/x.jpg", "ax"); put("a/s/y.jpg", "ay"); put("a/only/z.txt", "az")
    put("b/1.jpg", "b1"); put("b/1_1.jpg", "b11"); put("b/s/x.jpg", "bx")
    var r = DirMerge.merge(File(root, "a"), File(root, "b"))
    check(r.errors.isEmpty() && !File(root, "a").exists(), "source gone ${r.errors}")
    check(all() == mapOf("b/1.jpg" to "b1", "b/1_1.jpg" to "b11", "b/1_2.jpg" to "a1", "b/2.jpg" to "a2", "b/s/x.jpg" to "bx", "b/s/x_1.jpg" to "ax", "b/s/y.jpg" to "ay", "b/only/z.txt" to "az"), "contents")
    put("h/.nomedia", ""); put("h/3.jpg"); r = DirMerge.merge(File(root, "h"), File(root, "b"))
    check(File(root, "h/.nomedia").exists() && !File(root, "b/.nomedia").exists() && File(root, "b/3.jpg").exists(), "hidden files stay")
    put("p/p/4.jpg"); put("p/5.jpg"); put("p/p/p/6.jpg"); r = DirMerge.merge(File(root, "p/p"), File(root, "p"))
    check(File(root, "p/4.jpg").exists() && File(root, "p/5.jpg").exists() && File(root, "p/p/6.jpg").exists() && r.errors.isEmpty(), "up into its parent")
    put("f/n"); put("g/n/7.jpg"); r = DirMerge.merge(File(root, "g"), File(root, "f"))
    check(r.errors.size == 1 && File(root, "g/n/7.jpg").exists() && File(root, "f/n").isFile, "a file has the name of the folder")
    println("OK merge")
}
