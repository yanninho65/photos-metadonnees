package com.yann.photosmeta

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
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
import java.util.concurrent.atomic.AtomicInteger

/**
 * Night analysis of faces: the page (assets/index.html?nuit=1&fin=<ms>) in a WebView that is never shown, with only
 * what it needs of the bridge (index rows, original files). It analyses the photos not analysed yet, newest first,
 * keeps the results in its own storage (shared with the app's WebView) and answers op 'night' when done.
 */
object NightFaces {
    private const val TAG = "PhotosMetaNight"

    /** Blocking (worker thread): returns the number of photos analysed, or -1 when the page did not answer in time. */
    @SuppressLint("SetJavaScriptEnabled")
    fun run(ctx: Context, budgetMs: Long): Int {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return -1
        val app = ctx.applicationContext
        val main = Handler(Looper.getMainLooper())
        val io = Executors.newSingleThreadExecutor()
        val done = CountDownLatch(1)
        val result = AtomicInteger(-1)
        val index = PhotoIndex.get(app)
        val files = MediaFiles(app)
        val assets = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(app)).build()
        var web: WebView? = null
        val end = System.currentTimeMillis() + budgetMs - 15_000L

        fun reply(proxy: JavaScriptReplyProxy, text: String) = main.post { try { proxy.postMessage(text) } catch (e: Exception) { Log.w(TAG, "reply", e) } }

        fun handle(j: JSONObject, proxy: JavaScriptReplyProxy) {
            val id = j.optInt("id")
            val op = j.optString("op")
            try {
                val r: Any? = when (op) {
                    "hello" -> JSONObject().put("original", files.hasOriginal()).put("arrayBuffer", false)
                        .put("version", BuildConfig.VERSION_NAME).put("inPlace", false).put("index", true).put("night", true)
                    "shared" -> JSONArray()
                    "idxStatus" -> index.status()
                    "idxFolders" -> index.folders()
                    "idxRows" -> MainActivity.RawJson(index.rows(j.optLong("after"), j.optInt("limit", 1000).coerceIn(1, 5000)))
                    "night" -> {
                        val n = j.optInt("n", 0)
                        Log.i(TAG, "done: $n photos, ${j.optString("why")}")
                        index.noteFaces(n)
                        result.set(n); done.countDown()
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
                }
                // An off-screen WebView still needs a size for the page's layout
                w.layout(0, 0, 1080, 1920)
                w.loadUrl("${MainActivity.ORIGIN}/assets/index.html?nuit=1&fin=$end")
            } catch (e: Exception) {
                Log.w(TAG, "start", e); done.countDown()
            }
        }
        try { done.await(budgetMs, TimeUnit.MILLISECONDS) } catch (e: InterruptedException) { Thread.currentThread().interrupt() }
        val stop = CountDownLatch(1)
        main.post {
            try { web?.let { it.stopLoading(); it.loadUrl("about:blank"); it.destroy() } } catch (e: Exception) { Log.w(TAG, "destroy", e) }
            stop.countDown()
        }
        try { stop.await(5, TimeUnit.SECONDS) } catch (_: InterruptedException) {}
        io.shutdown()
        if (result.get() < 0) index.noteFaces(0)
        return result.get()
    }
}
