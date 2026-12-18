package com.yann.photosmeta

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import android.util.Log
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileNotFoundException
import java.io.FileOutputStream
import java.io.InputStream
import java.util.concurrent.Executors

/**
 * The photo metadata page (assets/index.html, the same page as the online version) in a WebView, plus what a
 * browser cannot do on Android: read the original files with their GPS position (ACCESS_MEDIA_LOCATION +
 * MediaStore.setRequireOriginal) and write them back. android/shim.js is the page side of the bridge.
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private var reply: JavaScriptReplyProxy? = null
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private var pickId = 0
    private val shared = mutableListOf<Uri>()
    private var writeTmp: File? = null
    private var writeOut: FileOutputStream? = null
    private var writeUri: Uri? = null

    private val assets by lazy {
        WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
    }

    class FsError(message: String, val domName: String) : Exception(message)

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = FrameLayout(this)
        web = WebView(this)
        root.addView(web, FrameLayout.LayoutParams(-1, -1))
        setContentView(root)
        // Edge to edge (target SDK 35): keep the page clear of the status, navigation and keyboard areas.
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener { v, insets ->
                val b = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime() or WindowInsets.Type.displayCutout())
                v.setPadding(b.left, b.top, b.right, b.bottom)
                WindowInsets.CONSUMED
            }
            val night = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
            val flags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (night) 0 else flags, flags)
        }

        WebView.setWebContentsDebuggingEnabled(true)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            userAgentString = "$userAgentString PhotosMetaApk/${BuildConfig.VERSION_NAME}"
        }
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            Toast.makeText(this, "Mettez à jour « Android System WebView » : il est trop ancien pour cette application.", Toast.LENGTH_LONG).show()
        } else {
            WebViewCompat.addWebMessageListener(web, "PhotosMetaNative", setOf(ORIGIN)) { _, message, _, _, proxy ->
                reply = proxy
                onMessage(message)
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val u = request.url
                if (u.host == HOST && u.path == "/fs/read") return serve(u.getQueryParameter("u"))
                return assets.shouldInterceptRequest(u)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == HOST) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, request.url)) } catch (e: Exception) { Log.w(TAG, "open", e) }
                return true
            }
        }
        web.webChromeClient = WebChromeClient() // alert / confirm / prompt dialogs
        web.setBackgroundColor(getColor(R.color.bg))

        handleIntent(intent)
        askPermissions()
        web.loadUrl("$ORIGIN/assets/index.html")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    @Deprecated("Back key of the phone")
    override fun onBackPressed() {
        web.evaluateJavascript("window.__photoMetaBack ? window.__photoMetaBack() : false") { r ->
            if (r != "true") moveTaskToBack(true)
        }
    }

    override fun onDestroy() {
        io.shutdown()
        web.destroy()
        super.onDestroy()
    }

    // --- Permissions: photos and videos, and their location

    private fun askPermissions() {
        val want = if (Build.VERSION.SDK_INT >= 33)
            arrayOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO, Manifest.permission.ACCESS_MEDIA_LOCATION)
        else arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.ACCESS_MEDIA_LOCATION)
        val missing = want.filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        if (missing.isNotEmpty()) requestPermissions(missing.toTypedArray(), REQ_PERM)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (!hasOriginal()) Toast.makeText(this,
            "Sans l'accès à toutes les photos et à leur position, Android retire la position GPS des fichiers.",
            Toast.LENGTH_LONG).show()
        event(JSONObject().put("event", "perm").put("original", hasOriginal()))
    }

    private fun granted(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED

    private fun hasOriginal(): Boolean {
        val media = if (Build.VERSION.SDK_INT >= 33) granted(Manifest.permission.READ_MEDIA_IMAGES)
        else granted(Manifest.permission.READ_EXTERNAL_STORAGE)
        return media && granted(Manifest.permission.ACCESS_MEDIA_LOCATION)
    }

    // --- Share menu / Open with

    private fun handleIntent(i: Intent?) {
        if (i == null) return
        val uris = mutableListOf<Uri>()
        @Suppress("DEPRECATION")
        when (i.action) {
            Intent.ACTION_SEND -> (i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))?.let { uris.add(it) }
            Intent.ACTION_SEND_MULTIPLE -> i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.let { uris.addAll(it) }
            Intent.ACTION_VIEW, Intent.ACTION_EDIT -> i.data?.let { uris.add(it) }
        }
        if (uris.isEmpty()) return
        synchronized(shared) { shared.clear(); shared.addAll(uris) }
        event(JSONObject().put("event", "shared"))
    }

    // --- Messages from the page (android/shim.js)

    private fun onMessage(message: WebMessageCompat) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)
            && message.type == WebMessageCompat.TYPE_ARRAY_BUFFER) {
            val bytes = message.arrayBuffer
            io.execute { writeChunk(bytes) }
            return
        }
        val j = try { JSONObject(message.data ?: return) } catch (e: Exception) { return }
        val op = j.optString("op")
        if (op == "chunk") {
            val bytes = Base64.decode(j.getString("b64"), Base64.DEFAULT)
            io.execute { writeChunk(bytes) }
            return
        }
        val id = j.optInt("id")
        if (op == "pickDir") { pickDir(id); return }
        io.execute {
            try { send(id, handle(op, j)) }
            catch (e: FsError) { sendError(id, e.message ?: "Erreur", e.domName) }
            catch (e: FileNotFoundException) { sendError(id, e.message ?: "Introuvable", "NotFoundError") }
            catch (e: SecurityException) { sendError(id, "Accès refusé : ${e.message}", "NotAllowedError") }
            catch (e: Exception) { Log.w(TAG, op, e); sendError(id, e.toString(), "NotReadableError") }
        }
    }

    private fun handle(op: String, j: JSONObject): Any? {
        val uri = j.optString("uri").takeIf { it.isNotEmpty() }?.let { Uri.parse(it) }
        return when (op) {
            "hello" -> JSONObject().put("original", hasOriginal())
                .put("arrayBuffer", WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER))
                .put("version", BuildConfig.VERSION_NAME)
            "list" -> JSONArray(children(uri!!))
            "child" -> findChild(uri!!, j.getString("name")) ?: throw FsError(j.getString("name") + " introuvable", "NotFoundError")
            "create" -> entry(DocumentsContract.createDocument(contentResolver, uri!!, "application/octet-stream", j.getString("name"))
                ?: throw FsError("Impossible de créer " + j.getString("name"), "NotAllowedError"))
            "mkdir" -> entry(DocumentsContract.createDocument(contentResolver, uri!!, Document.MIME_TYPE_DIR, j.getString("name"))
                ?: throw FsError("Impossible de créer le dossier " + j.getString("name"), "NotAllowedError"))
            "remove" -> { if (!DocumentsContract.deleteDocument(contentResolver, uri!!)) throw FsError("Suppression impossible", "NotAllowedError"); true }
            "rename" -> entry(DocumentsContract.renameDocument(contentResolver, uri!!, j.getString("name")) ?: uri)
            "writeBegin" -> {
                closeWrite()
                val f = File.createTempFile("write", ".tmp", cacheDir)
                writeTmp = f; writeOut = FileOutputStream(f); writeUri = uri
                true
            }
            "writeEnd" -> finishWrite(uri!!)
            "shared" -> {
                val list = synchronized(shared) { val l = shared.toList(); shared.clear(); l }
                JSONArray(list.mapNotNull { u -> try { entry(u) } catch (e: Exception) { Log.w(TAG, "shared", e); null } })
            }
            else -> throw FsError("Opération inconnue : $op", "NotSupportedError")
        }
    }

    private fun send(id: Int, result: Any?) =
        post(JSONObject().put("id", id).put("ok", true).put("result", result ?: JSONObject.NULL))

    private fun sendError(id: Int, message: String, name: String) =
        post(JSONObject().put("id", id).put("ok", false).put("error", message).put("errName", name))

    private fun event(o: JSONObject) = post(o)

    private fun post(o: JSONObject) {
        val s = o.toString()
        main.post { reply?.postMessage(s) }
    }

    // --- Folders (Storage Access Framework, "document tree" chosen by the user)

    private fun pickDir(id: Int) {
        pickId = id
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(EXTERNAL, "primary:DCIM"))
        try { startActivityForResult(i, REQ_DIR) }
        catch (e: Exception) { sendError(id, "Sélecteur de dossier indisponible", "NotSupportedError") }
    }

    @Deprecated("Folder picker result")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQ_DIR) return
        val tree = data?.data
        val id = pickId
        if (resultCode != RESULT_OK || tree == null) { sendError(id, "Aucun dossier choisi", "AbortError"); return }
        try {
            contentResolver.takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        } catch (e: Exception) { Log.w(TAG, "persist", e) }
        val rootDoc = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
        io.execute {
            try { send(id, entry(rootDoc)) } catch (e: Exception) { sendError(id, e.toString(), "NotReadableError") }
        }
    }

    private val cols = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE,
        Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED)

    private fun children(dir: Uri): List<JSONObject> {
        val kids = DocumentsContract.buildChildDocumentsUriUsingTree(dir, DocumentsContract.getDocumentId(dir))
        val out = mutableListOf<JSONObject>()
        contentResolver.query(kids, cols, null, null, null)?.use { c ->
            while (c.moveToNext()) {
                val u = DocumentsContract.buildDocumentUriUsingTree(dir, c.getString(0))
                out.add(entryJson(u, c.getString(1) ?: "", c.getString(2), if (c.isNull(3)) 0 else c.getLong(3), if (c.isNull(4)) 0 else c.getLong(4)))
            }
        }
        return out
    }

    private fun findChild(dir: Uri, name: String): JSONObject? {
        val all = children(dir)
        return all.firstOrNull { it.getString("name") == name } ?: all.firstOrNull { it.getString("name").equals(name, ignoreCase = true) }
    }

    private fun entryJson(u: Uri, name: String, mime: String?, size: Long, mtime: Long) = JSONObject()
        .put("uri", u.toString()).put("name", name).put("dir", mime == Document.MIME_TYPE_DIR)
        .put("mime", if (mime == null || mime == Document.MIME_TYPE_DIR || mime == "application/octet-stream") "" else mime)
        .put("size", size).put("mtime", mtime)

    /** Name, type, size and date of a document or of a shared file (MediaStore or another app's provider). */
    private fun entry(u: Uri): JSONObject {
        if (DocumentsContract.isDocumentUri(this, u)) {
            contentResolver.query(u, cols, null, null, null)?.use { c ->
                if (c.moveToFirst()) return entryJson(u, c.getString(1) ?: "", c.getString(2),
                    if (c.isNull(3)) 0 else c.getLong(3), if (c.isNull(4)) 0 else c.getLong(4))
            }
            throw FileNotFoundException(u.toString())
        }
        var name = u.lastPathSegment ?: "photo"
        var size = 0L
        var mtime = 0L
        contentResolver.query(u, null, null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                c.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 && !c.isNull(it) }?.let { name = c.getString(it) }
                c.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 && !c.isNull(it) }?.let { size = c.getLong(it) }
                c.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED).takeIf { it >= 0 && !c.isNull(it) }?.let { mtime = c.getLong(it) * 1000 }
            }
        }
        return entryJson(u, name, contentResolver.getType(u), size, mtime)
    }

    // --- Reading: the original file, with its GPS position

    private fun openOriginal(u: Uri): InputStream {
        if (hasOriginal()) {
            val media = try {
                when {
                    u.authority == MediaStore.AUTHORITY -> u
                    DocumentsContract.isDocumentUri(this, u) -> MediaStore.getMediaUri(this, u)
                    else -> null
                }
            } catch (e: Exception) { Log.w(TAG, "media uri", e); null }
            if (media != null) {
                try { contentResolver.openInputStream(MediaStore.setRequireOriginal(media))?.let { return it } }
                catch (e: Exception) { Log.w(TAG, "original", e) }
            }
        }
        return contentResolver.openInputStream(u) ?: throw FileNotFoundException(u.toString())
    }

    private fun serve(param: String?): WebResourceResponse {
        if (param == null) return error(400, "Paramètre manquant")
        return try {
            val u = Uri.parse(param)
            val e = try { entry(u) } catch (x: Exception) { null }
            val headers = mutableMapOf("Cache-Control" to "no-store")
            if (e != null && e.optLong("mtime") > 0) headers["x-modified"] = e.optLong("mtime").toString()
            val mime = e?.optString("mime")?.takeIf { it.isNotEmpty() } ?: "application/octet-stream"
            WebResourceResponse(mime, null, 200, "OK", headers, openOriginal(u))
        } catch (x: FileNotFoundException) { error(404, x.message ?: "Introuvable") }
        catch (x: Exception) { Log.w(TAG, "read", x); error(500, x.toString()) }
    }

    private fun error(code: Int, msg: String) = WebResourceResponse("text/plain", "utf-8", code,
        if (code == 404) "Not Found" else "Error", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(msg.toByteArray()))

    // --- Writing: chunks into a temporary file, then copied over the document

    private fun writeChunk(bytes: ByteArray) {
        try { writeOut?.write(bytes) } catch (e: Exception) { Log.w(TAG, "chunk", e); closeWrite() }
    }

    private fun closeWrite() {
        try { writeOut?.close() } catch (_: Exception) {}
        writeTmp?.delete()
        writeOut = null; writeTmp = null; writeUri = null
    }

    private fun finishWrite(u: Uri): JSONObject {
        val tmp = writeTmp
        val out = writeOut
        if (tmp == null || out == null || writeUri != u) { closeWrite(); throw FsError("Écriture interrompue", "InvalidStateError") }
        try {
            out.close()
            contentResolver.openOutputStream(u, "wt")?.use { dst -> tmp.inputStream().use { it.copyTo(dst, 1 shl 20) } }
                ?: throw FsError("Écriture impossible", "NotAllowedError")
        } finally {
            tmp.delete(); writeOut = null; writeTmp = null; writeUri = null
        }
        return entry(u)
    }

    companion object {
        const val TAG = "PhotosMeta"
        const val HOST = "appassets.androidplatform.net"
        const val ORIGIN = "https://$HOST"
        const val EXTERNAL = "com.android.externalstorage.documents"
        const val REQ_DIR = 1
        const val REQ_PERM = 2
    }
}
