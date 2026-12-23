// JVM test driver of FaceMath.kt and JpegScan.kt. faces.py runs the networks (ONNX Runtime) through stdin / stdout.
// Faces <picture>… → one JSON line per picture; Faces scan <jpeg>… → from,to,fill or null.
import com.yann.photosmeta.FaceMath
import com.yann.photosmeta.JpegScan
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import javax.imageio.ImageIO

fun main(args: Array<String>) {
    if (args[0] == "scan") {
        for (f in args.drop(1)) println(JpegScan.scan(File(f).readBytes())?.let { "${it.from},${it.to},${it.fill}" } ?: "null")
        return
    }
    val out = DataOutputStream(System.out.buffered(1 shl 20)); val inp = DataInputStream(System.`in`.buffered(1 shl 20))
    fun ask(kind: Int, x: FloatArray): FloatArray {
        val b = ByteBuffer.allocate(x.size * 4).order(ByteOrder.LITTLE_ENDIAN); b.asFloatBuffer().put(x)
        out.writeInt(kind); out.writeInt(x.size * 4); out.write(b.array()); out.flush()
        val r = ByteArray(inp.readInt()); inp.readFully(r)
        return FloatArray(r.size / 4).also { ByteBuffer.wrap(r).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(it) }
    }
    val nets = object : FaceMath.Nets {
        override fun detect(x: FloatArray): Pair<FloatArray, FloatArray> { val r = ask(0, x); val n = r.size / 5; return r.copyOf(n * 4) to r.copyOfRange(n * 4, n * 5) }
        override fun landmarks(x: FloatArray) = ask(1, x)
        override fun descriptor(x: FloatArray) = ask(2, x)
    }
    for (f in args) {
        val im = ImageIO.read(File(f))
        val hits = FaceMath.find(FaceMath.Pic(im.width, im.height, im.getRGB(0, 0, im.width, im.height, null, 0, im.width)), nets)
        val s = hits.joinToString(",", "[", "]") { "{\"box\":[${it.x},${it.y},${it.w},${it.h}],\"desc\":[${it.desc.joinToString(",")}]}" }.toByteArray()
        out.writeInt(9); out.writeInt(s.size); out.write(s); out.flush()
    }
    out.writeInt(-1); out.flush()
}
