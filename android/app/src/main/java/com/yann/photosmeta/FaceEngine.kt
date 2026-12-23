package com.yann.photosmeta

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import android.util.Log
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * The three networks of FaceMath on the phone's processor (ONNX Runtime; files made by scripts/face-onnx.py), several
 * photos at the same time (LANES, one thread each). Freed a minute after the last photo.
 */
object FaceEngine {
    private const val TAG = "PhotosMetaFaces"
    /** Half of the cores: the phone stays usable and warms up less. */
    val LANES = (Runtime.getRuntime().availableProcessors() / 2).coerceIn(1, 4)
    private val busy = AtomicInteger()
    private val idle = Executors.newSingleThreadScheduledExecutor { Thread(it, "faces-idle").apply { isDaemon = true } }
    private val free = ArrayDeque<Net>() // ready to use
    private var xnn: Boolean? = null // XNNPACK is the faster one on this phone (measured at the first use)
    private var shared: Net? = null // without XNNPACK one set of networks serves every lane
    @Volatile private var last = 0L

    fun find(ctx: Context, p: FaceMath.Pic): List<FaceMath.Hit> {
        busy.incrementAndGet()
        try {
            val n = take(ctx.applicationContext)
            try { return FaceMath.find(p, n) } finally { give(n) }
        } finally {
            last = System.currentTimeMillis()
            if (busy.decrementAndGet() == 0) idle.schedule({ release() }, 61, TimeUnit.SECONDS)
        }
    }

    @Synchronized private fun take(ctx: Context): Net {
        shared?.let { return it }
        free.removeLastOrNull()?.let { return it }
        if (xnn == null) {
            val cpu = Net(ctx, false)
            val x = try { Net(ctx, true) } catch (e: Exception) { Log.w(TAG, "xnnpack", e); null }
            val a = cpu.speed(); val b = x?.speed() ?: Long.MAX_VALUE
            Log.i(TAG, "one detection: processor $a ms, XNNPACK $b ms, $LANES lanes")
            xnn = b < a
            if (b < a) { cpu.close(); return x!! }
            x?.close(); shared = cpu; return cpu
        }
        return if (xnn == true) Net(ctx, true) else Net(ctx, false).also { shared = it }
    }
    @Synchronized private fun give(n: Net) { if (n !== shared) free.addLast(n) }
    @Synchronized private fun release() {
        if (busy.get() > 0 || System.currentTimeMillis() - last < 60_000L) return
        free.forEach { it.close() }; free.clear(); shared?.close(); shared = null
    }

    private class Net(ctx: Context, fast: Boolean) : FaceMath.Nets {
        private val env = OrtEnvironment.getEnvironment()
        private val opts = OrtSession.SessionOptions().apply {
            setIntraOpNumThreads(1); setInterOpNumThreads(1)
            setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
            if (fast) addXnnpack(mapOf("intra_op_num_threads" to "1"))
        }
        private val det = open(ctx, "det"); private val lmk = open(ctx, "lmk"); private val rec = open(ctx, "rec")
        private fun open(ctx: Context, n: String) = env.createSession(ctx.assets.open("faces/$n.onnx").use { it.readBytes() }, opts)

        private fun <T> run(s: OrtSession, x: FloatArray, size: Long, take: (OrtSession.Result) -> T): T {
            val b = ByteBuffer.allocateDirect(x.size * 4).order(ByteOrder.nativeOrder()).asFloatBuffer(); b.put(x); b.rewind()
            OnnxTensor.createTensor(env, b, longArrayOf(1, 3, size, size)).use { t -> s.run(mapOf("x" to t)).use { return take(it) } }
        }
        private fun floats(r: OrtSession.Result, i: Int): FloatArray { val b: FloatBuffer = (r.get(i) as OnnxTensor).floatBuffer; return FloatArray(b.remaining()).also { b.get(it) } }
        override fun detect(x: FloatArray) = run(det, x, 512) { floats(it, 0) to floats(it, 1) }
        override fun landmarks(x: FloatArray) = run(lmk, x, 112) { floats(it, 0) }
        override fun descriptor(x: FloatArray) = run(rec, x, 150) { floats(it, 0) }
        /** ms of a detection, the first one (preparation) left out. */
        fun speed(): Long {
            val x = FloatArray(3 * 512 * 512) { (it % 251).toFloat() }; detect(x)
            return (1..2).minOf { val t = System.nanoTime(); detect(x); (System.nanoTime() - t) / 1_000_000 }
        }
        fun close() { try { det.close(); lmk.close(); rec.close(); opts.close() } catch (e: Exception) { Log.w(TAG, "close", e) } }
    }
}
