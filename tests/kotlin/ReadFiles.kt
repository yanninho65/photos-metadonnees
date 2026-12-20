// JVM test driver for the phone index reader (android/…/MetaReader.kt, Xmp.kt): prints one JSON line
// {"file": path, "meta": {...}} per file given. Used by tests/kotlin/compare.mjs.
import com.yann.photosmeta.ChannelSrc
import com.yann.photosmeta.Json
import com.yann.photosmeta.MetaReader
import java.io.RandomAccessFile

fun main(args: Array<String>) {
    for (path in args) {
        RandomAccessFile(path, "r").use { f ->
            val t0 = System.nanoTime()
            val m = MetaReader.read(ChannelSrc(f.channel))
            val ms = (System.nanoTime() - t0) / 1e6
            println(Json.write(mapOf("file" to path, "ms" to ms, "meta" to m)))
        }
    }
}
