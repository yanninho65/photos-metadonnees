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
    // Plan: nothing touched; a sub-folder left out stays whole; paths that changed
    put("m/1.jpg", "m1"); put("m/s/2.jpg", "m2"); put("m/s/t/3.jpg", "m3"); put("m/u/4.jpg", "m4"); put("m/v/5.jpg", "m5"); put("n/1.jpg", "n1"); put("n/s/2.jpg", "n2"); put("n/s/t/3.jpg", "n3"); put("n/u/.nomedia", "")
    val was = all(); val p = DirMerge.plan(File(root, "m"), File(root, "n"))
    check(was == all() && p.files == 5 && p.taken == 3 && !p.hidden && p.same.map { Triple(it.path, it.files, it.hidden) } == listOf(Triple("s", 1, false), Triple("s/t", 1, false), Triple("u", 1, true)), "plan ${p.files} ${p.taken}")
    r = DirMerge.merge(File(root, "m"), File(root, "n"), setOf("s/t", "u"))
    fun rel(f: File) = f.relativeTo(root).path
    check(r.errors.isEmpty() && r.dirs.map { rel(it.first) to rel(it.second) } == listOf("m/v" to "n/v"), "paths ${r.dirs}")
    check(all().filterKeys { it[0] in "mn" } == mapOf("m/s/t/3.jpg" to "m3", "m/u/4.jpg" to "m4", "n/1.jpg" to "n1", "n/1_1.jpg" to "m1", "n/s/2.jpg" to "n2", "n/s/2_1.jpg" to "m2", "n/s/t/3.jpg" to "n3", "n/u/.nomedia" to "", "n/v/5.jpg" to "m5"), "left out")
    // Originals: each one keeps the name of its photo
    put("o/a.jpg", "oa"); put("o/_originaux/a.jpg", "Oa"); put("o/_originaux/a_1.jpg", "Oa'"); put("o/b.jpg", "ob"); put("o/c.jpg", "oc"); put("o/_originaux/c.jpg", "Oc"); put("q/a.jpg", "qa"); put("q/_originaux/a.jpg", "Qa"); put("q/_originaux/b.jpg", "Qb")
    r = DirMerge.merge(File(root, "o"), File(root, "q"))
    check(r.errors.isEmpty() && all().filterKeys { it[0] in "oq" } == mapOf("q/a.jpg" to "qa", "q/_originaux/a.jpg" to "Qa", "q/a_1.jpg" to "oa", "q/_originaux/a_1.jpg" to "Oa", "q/_originaux/a_1_1.jpg" to "Oa'", "q/b_1.jpg" to "ob", "q/_originaux/b.jpg" to "Qb", "q/c.jpg" to "oc", "q/_originaux/c.jpg" to "Oc"), "originals")
    // Random trees: every file is still there, once, with its contents
    val rnd = java.util.Random(7)
    for (t in 0 until 400) {
        File(root, "r").deleteRecursively(); var k = 0
        for (side in listOf("x", "y")) { File(root, "r/$side").mkdirs(); repeat(25) { val d = (0 until rnd.nextInt(4)).joinToString("") { listOf("a/", "b/", "_originaux/")[rnd.nextInt(3)] }
            val f = File(root, "r/$side/$d" + listOf("1.jpg", "1_1.jpg", "1_2.jpg", "2.jpg", "2", ".h")[rnd.nextInt(6)]); if (!f.exists()) { f.parentFile.mkdirs(); f.writeText("c" + k++) } } }
        val skip = DirMerge.plan(File(root, "r/x"), File(root, "r/y")).same.map { it.path }.filter { rnd.nextInt(3) == 0 }.toSet()
        fun side(s: String) = File(root, "r/$s").walk().filter { it.isFile }.associate { it.path to it.readText() }
        val y = side("y"); val kept = side("x").filterKeys { f -> skip.any { f.startsWith(File(root, "r/x/$it").path + "/") } }
        r = DirMerge.merge(File(root, "r/x"), File(root, "r/y"), skip)
        val now = side("x") + side("y")
        check(r.errors.isEmpty() && now.values.sorted() == (0 until k).map { "c$it" }.sorted() && y.all { now[it.key] == it.value } && kept.all { now[it.key] == it.value }, "random $t ${r.errors}")
    }
    println("OK merge")
}
