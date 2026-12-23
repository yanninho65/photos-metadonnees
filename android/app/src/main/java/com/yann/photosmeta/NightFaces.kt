package com.yann.photosmeta

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * Analysis without the app on screen (IndexWorker, AnalysisService): faces, the check of the files (« Vérifier »), then the duplicates made ready (« Doublons »). The page (assets/index.html?nuit=1&fin=<ms>) in a WebView that is never shown, with only
 * what it needs of the bridge (index rows, original files). It takes the photos not done yet, newest first,
 * keeps the results in its own storage (shared with the app's WebView) and answers op 'night' when done.
 */
object NightFaces {
    private const val TAG = "PhotosMetaNight"

    /**
     * Blocking (worker thread): true when the page made progress and has work left. add: counts added to those of the
     * night's earlier sessions. stop: ends at once (phone unplugged or picked up); every batch done is already kept.
     * what: "faces|checks|dups", or "" for the night settings of the page; night: counted in the settings; paused: the page is
     * waiting (heat), otherwise 10 minutes without a word from it end the session.
     */
    @SuppressLint("SetJavaScriptEnabled")
    fun run(ctx: Context, budgetMs: Long, add: Boolean, stop: () -> Boolean, what: String = "", night: Boolean = true, paused: () -> Boolean = { false }): Boolean {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return false
        val app = ctx.applicationContext
        val main = Handler(Looper.getMainLooper())
        val io = Executors.newSingleThreadExecutor()
        val done = CountDownLatch(1)
        val answered = AtomicBoolean(false)
        val more = AtomicBoolean(false)
        val alive = AtomicLong(System.currentTimeMillis())
        val index = PhotoIndex.get(app)
        val files = MediaFiles(app)
        val assets = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(app)).build()
        var web: WebView? = null
        val end = System.currentTimeMillis() + budgetMs - 15_000L

        fun reply(proxy: JavaScriptReplyProxy, text: String) = main.post { try { proxy.postMessage(text) } catch (e: Exception) { Log.w(TAG, "reply", e) } }

        fun handle(j: JSONObject, proxy: JavaScriptReplyProxy) {
            val id = j.optInt("id")
            val op = j.optString("op")
            alive.set(System.currentTimeMillis())
            try {
                val r: Any? = when (op) {
                    "hello" -> JSONObject().put("original", files.hasOriginal()).put("arrayBuffer", false)
                        .put("version", BuildConfig.VERSION_NAME).put("native", MediaFiles.native()).put("inPlace", false).put("index", true).put("night", true).put("job", AnalysisService.running)
                    "shared" -> JSONArray()
                    "idxStatus" -> index.status()
                    "idxFolders" -> index.folders()
                    "idxRows" -> MainActivity.RawJson(index.rows(j.optLong("after"), j.optInt("limit", 1000).coerceIn(1, 5000)))
                    "job" -> { AnalysisService.report(app, j, true); true }
                    "night" -> {
                        val n = j.optInt("n", 0)
                        val c = j.optInt("c", 0)
                        val d = j.optInt("d", 0)
                        Log.i(TAG, "done: $n photos, $c files checked, $d ready for the duplicates, ${j.optString("why")}")
                        if (night || n > 0) index.noteFaces(n, add)
                        if (c > 0) index.noteChecks(c, add)
                        if (d > 0) index.noteDups(d, add)
                        more.set(j.optBoolean("more") && n + c + d > 0); answered.set(true); done.countDown()
                        true
                    }
                    else -> throw IllegalStateException("Opération indisponible la nuit : $op")
                }
                if (r is MainActivity.RawJson) reply(proxy, "{\"id\":$id,\"ok\":true,\"result\":${r.text}}")
                else reply(proxy, JSONObject().put("id", id).put("ok", true).put("result", r ?: JSONObject.NULL).toString())
            } catch (e: Exception) {
                reply(proxy, JSONObject().put("id", id).put("ok", false).put("error", e.message ?: e.toString()).put("errName", "NotSupportedError").toString())
            }
        }

        main.post {
            try {
                val w = WebView(app)
                web = w
                AnalysisService.hiddenPage = { js -> main.post { try { web?.evaluateJavascript(js, null) } catch (e: Exception) { Log.w(TAG, "command", e) } } }
                w.settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    allowFileAccess = false
                    allowContentAccess = false
                    userAgentString = "$userAgentString PhotosMetaApk/${BuildConfig.VERSION_NAME}"
                }
                WebViewCompat.addWebMessageListener(w, "PhotosMetaNative", setOf(MainActivity.ORIGIN)) { _, message, _, _, proxy ->
                    val j = try { JSONObject(message.data ?: return@addWebMessageListener) } catch (e: Exception) { return@addWebMessageListener }
                    io.execute { handle(j, proxy) }
                }
                w.webViewClient = object : WebViewClient() {
                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                        files.intercept(request.url) ?: assets.shouldInterceptRequest(request.url)
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.url.host != MainActivity.HOST
                    // Out of memory: a new session goes on (without this, Android closes the app)
                    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                        Log.w(TAG, "renderer gone"); more.set(true); done.countDown(); return true
                    }
                }
                // An off-screen WebView still needs a size for the page's layout
                w.layout(0, 0, 1080, 1920)
                w.loadUrl("${MainActivity.ORIGIN}/assets/index.html?nuit=1&fin=$end${if (what.isEmpty()) "" else "&quoi=" + android.net.Uri.encode(what)}")
            } catch (e: Exception) {
                Log.w(TAG, "start", e); done.countDown()
            }
        }
        val limit = System.currentTimeMillis() + budgetMs
        try { while (!done.await(2, TimeUnit.SECONDS)) {
            val now = System.currentTimeMillis()
            if (paused()) alive.set(now)
            if (stop() || now > limit) break
            if (now - alive.get() > 10 * 60_000L) { Log.w(TAG, "no answer"); more.set(true); break }
        } } catch (e: InterruptedException) { Thread.currentThread().interrupt() }
        val closed = CountDownLatch(1)
        AnalysisService.hiddenPage = null
        main.post {
            try { web?.let { it.stopLoading(); it.loadUrl("about:blank"); it.destroy() } } catch (e: Exception) { Log.w(TAG, "destroy", e) }
            closed.countDown()
        }
        try { closed.await(5, TimeUnit.SECONDS) } catch (_: InterruptedException) {}
        io.shutdown()
        if (!answered.get() && night) index.noteFaces(0, add)
        return more.get()
    }
}
