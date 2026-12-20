package com.yann.photosmeta

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ContentUris
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.database.ContentObserver
import android.graphics.Bitmap
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import android.util.Log
import android.util.Size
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
import java.io.ByteArrayOutputStream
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
    private var writeAccessId = 0
    private val shared = mutableListOf<Uri>()
    private var writeTmp: File? = null
    private var writeOut: FileOutputStream? = null
    private var writeUri: Uri? = null

    private val index by lazy { PhotoIndex.get(this) }
    private val onIndex: (JSONObject) -> Unit = { o -> event(o) }
    // Photos added, changed or deleted while the app is open (camera, gallery, another app): the index follows.
    private val mediaObserver by lazy {
        object : ContentObserver(main) {
            override fun onChange(selfChange: Boolean) {
                main.removeCallbacks(syncSoon); main.postDelayed(syncSoon, 3000)
            }
        }
    }
    private val syncSoon = Runnable { if (index.canRead()) index.requestSync() }

    /** A result already in JSON text (index rows: thousands of them, the metadata inlined as is). */
    class RawJson(val text: String)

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
                if (u.host == HOST && u.path == "/fs/thumb") return thumb(u.getQueryParameter("u"), u.getQueryParameter("s")?.toIntOrNull() ?: 320)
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
        index.addListener(onIndex)
        try { index.scheduleBackground() } catch (e: Exception) { Log.w(TAG, "background", e) }
        web.loadUrl("$ORIGIN/assets/index.html")
    }

    override fun onStart() {
        super.onStart()
        contentResolver.registerContentObserver(MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL), true, mediaObserver)
        if (index.canRead()) index.requestSync()
    }

    override fun onStop() {
        contentResolver.unregisterContentObserver(mediaObserver)
        main.removeCallbacks(syncSoon)
        super.onStop()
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
        index.removeListener(onIndex)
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
        if (index.canRead()) index.requestSync()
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
        if (op == "writeAccess") { writeAccess(id, j.optJSONArray("uris") ?: JSONArray()); return }
        io.execute {
            try { handle(op, j).let { r -> if (r is RawJson) sendRaw(id, r.text) else send(id, r) } }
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
                .put("inPlace", Build.VERSION.SDK_INT >= 30)
                .put("index", true)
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
                JSONArray(list.mapNotNull { u ->
                    try { entry(u).also { e -> mediaUriOf(u)?.let { e.put("media", it.toString()) } } }
                    catch (e: Exception) { Log.w(TAG, "shared", e); null }
                })
            }
            "renameMedia" -> renameMedia(uri!!, j.getString("name"))
            "backupMedia" -> backupMedia(uri!!, j.optString("dir", "_originaux"))
            // Phone index (PhotoIndex): state, changes since a sequence number, folders, exclusions, settings
            "askPerm" -> { main.post { askPermissions() }; true }
            "appSettings" -> {
                main.post { try { startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) } catch (e: Exception) { Log.w(TAG, "settings", e) } }
                true
            }
            "idxStatus" -> index.status()
            "idxSync" -> { index.requestSync(); true }
            "idxRows" -> RawJson(index.rows(j.optLong("after"), j.optInt("limit", 1000).coerceIn(1, 5000)))
            "idxFolders" -> index.folders()
            "idxExclude" -> { index.setExcluded(j.getString("rel"), j.optBoolean("on", true)); true }
            "idxBackground" -> { index.setBackground(j.optBoolean("on", true)); true }
            "idxReset" -> { index.reset(); true }
            "idxReindex" -> {
                val list = j.optJSONArray("uris") ?: JSONArray()
                index.reindex((0 until list.length()).map { Uri.parse(list.getString(it)) })
            }
            else -> throw FsError("Opération inconnue : $op", "NotSupportedError")
        }
    }

    private fun sendRaw(id: Int, json: String) {
        val s = "{\"id\":$id,\"ok\":true,\"result\":$json}"
        main.post { reply?.postMessage(s) }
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

    @Deprecated("Folder picker and write permission results")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_WRITE) { send(writeAccessId, resultCode == RESULT_OK); return }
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

    /** Android's own thumbnail of a photo or video (cached by the system), as JPEG; the URL carries the file's date. */
    private fun thumb(param: String?, size: Int): WebResourceResponse {
        if (param == null) return error(400, "Paramètre manquant")
        return try {
            val bmp = contentResolver.loadThumbnail(Uri.parse(param), Size(size, size), null)
            val bo = ByteArrayOutputStream(32768)
            bmp.compress(Bitmap.CompressFormat.JPEG, 82, bo)
            bmp.recycle()
            WebResourceResponse("image/jpeg", null, 200, "OK", mapOf("Cache-Control" to "max-age=31536000, immutable"),
                ByteArrayInputStream(bo.toByteArray()))
        } catch (x: FileNotFoundException) { error(404, x.message ?: "Introuvable") }
        catch (x: Exception) { Log.w(TAG, "thumb", x); error(500, x.toString()) }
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
        if (u.authority == MediaStore.AUTHORITY) rescan(u)
        return entry(u)
    }

    // --- Saving a shared photo over the original (Gallery Share menu / Open with)

    /** The MediaStore address (images or videos collection) of a shared file, or null when it is not a file of this phone. */
    private fun mediaUriOf(u: Uri): Uri? = try {
        val raw = when {
            u.authority == MediaStore.AUTHORITY -> pickerToMedia(u) ?: u
            DocumentsContract.isDocumentUri(this, u) -> MediaStore.getMediaUri(this, u)
            else -> embeddedMedia(u) ?: byNameAndSize(u)
        }
        raw?.let { normalizeMedia(it) }
    } catch (e: Exception) { Log.w(TAG, "media of $u", e); null }

    /** Photo picker address of a photo of the phone (not a cloud one): content://media/picker/0/<local provider>/media/<id>. */
    private fun pickerToMedia(u: Uri): Uri? {
        val s = u.pathSegments
        if (s.isEmpty() || !s[0].startsWith("picker") || !s.contains(LOCAL_PICKER)) return null
        val id = s.last().toLongOrNull() ?: return null
        return MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL, id)
    }

    /** Some apps (Google Photos…) share their own address with the MediaStore one inside. */
    private fun embeddedMedia(u: Uri): Uri? {
        var t = u.toString()
        repeat(3) { t = Uri.decode(t) }
        val m = Regex("content://media/[^/]+/(?:(?:images|video)/media|file)/\\d+").find(t) ?: return null
        return Uri.parse(m.value)
    }

    /** Another app's copy of a file of the phone: the one photo or video with the same name and size, if there is exactly one. */
    private fun byNameAndSize(u: Uri): Uri? {
        var name: String? = null
        var size = -1L
        contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) { name = c.getString(0); if (!c.isNull(1)) size = c.getLong(1) }
        }
        if (name.isNullOrEmpty() || size <= 0) return null
        val found = mutableListOf<Uri>()
        for (coll in listOf(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, MediaStore.Video.Media.EXTERNAL_CONTENT_URI)) {
            contentResolver.query(coll, arrayOf(MediaStore.MediaColumns._ID),
                "${MediaStore.MediaColumns.DISPLAY_NAME} = ? AND ${MediaStore.MediaColumns.SIZE} = ?", arrayOf(name, size.toString()), null)?.use { c ->
                while (c.moveToNext()) found.add(ContentUris.withAppendedId(coll, c.getLong(0)))
            }
        }
        return found.singleOrNull()
    }

    /** content://media/<volume>/images/media/<id> or …/video/media/<id> (the form MediaStore.createWriteRequest accepts). */
    private fun normalizeMedia(u: Uri): Uri? {
        if (u.authority != MediaStore.AUTHORITY) return null
        val id = try { ContentUris.parseId(u) } catch (e: Exception) { -1L }
        if (id < 0) return null
        val vol = try { MediaStore.getVolumeName(u) } catch (e: Exception) { MediaStore.VOLUME_EXTERNAL }
        val mime = contentResolver.query(MediaStore.Files.getContentUri(vol, id), arrayOf(MediaStore.MediaColumns.MIME_TYPE), null, null, null)
            ?.use { c -> if (c.moveToFirst()) c.getString(0) else null } ?: return null
        return when {
            mime.startsWith("image/") -> ContentUris.withAppendedId(MediaStore.Images.Media.getContentUri(vol), id)
            mime.startsWith("video/") -> ContentUris.withAppendedId(MediaStore.Video.Media.getContentUri(vol), id)
            else -> null
        }
    }

    /** Write access to the originals: one system confirmation for all the photos that do not have it yet. */
    private fun writeAccess(id: Int, list: JSONArray) {
        val uris = (0 until list.length()).map { Uri.parse(list.getString(it)) }
        val missing = uris.filter {
            checkUriPermission(it, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_WRITE_URI_PERMISSION) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) { send(id, true); return }
        if (Build.VERSION.SDK_INT < 30) { send(id, false); return }
        writeAccessId = id
        try {
            val pi = MediaStore.createWriteRequest(contentResolver, missing)
            @Suppress("DEPRECATION")
            startIntentSenderForResult(pi.intentSender, REQ_WRITE, null, 0, 0, 0)
        } catch (e: Exception) { Log.w(TAG, "write request", e); sendError(id, e.toString(), "NotAllowedError") }
    }

    private class MediaInfo(val name: String, val mime: String, val rel: String?, val data: String?)

    private fun mediaInfo(u: Uri): MediaInfo? = contentResolver.query(u, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME,
        MediaStore.MediaColumns.MIME_TYPE, MediaStore.MediaColumns.RELATIVE_PATH, MediaStore.MediaColumns.DATA), null, null, null)
        ?.use { c -> if (c.moveToFirst()) MediaInfo(c.getString(0) ?: "", c.getString(1) ?: "", c.getString(2), c.getString(3)) else null }

    /** Lets the Gallery see the new contents (date, place…) at once. */
    private fun rescan(u: Uri) {
        try { mediaInfo(u)?.data?.let { MediaScannerConnection.scanFile(this, arrayOf(it), null, null) } }
        catch (e: Exception) { Log.w(TAG, "scan", e) }
    }

    /** Renames a photo of the phone in its folder; a name already taken there gets _1, _2… */
    private fun renameMedia(u: Uri, wanted: String): JSONObject {
        val info = mediaInfo(u) ?: throw FsError("Photo introuvable", "NotFoundError")
        if (wanted.equals(info.name, ignoreCase = true)) return entry(u)
        val taken = mutableSetOf<String>()
        if (info.rel != null) {
            val vol = MediaStore.getVolumeName(u)
            contentResolver.query(MediaStore.Files.getContentUri(vol), arrayOf(MediaStore.MediaColumns.DISPLAY_NAME),
                "${MediaStore.MediaColumns.RELATIVE_PATH} = ?", arrayOf(info.rel), null)?.use { c ->
                while (c.moveToNext()) c.getString(0)?.let { taken.add(it.lowercase()) }
            }
        }
        val dot = wanted.lastIndexOf('.')
        val base = if (dot > 0) wanted.substring(0, dot) else wanted
        val ext = if (dot > 0) wanted.substring(dot) else ""
        var name = wanted
        var n = 1
        while (name.lowercase() in taken && !name.equals(info.name, ignoreCase = true)) name = "${base}_${n++}$ext"
        val cv = ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, name) }
        if (contentResolver.update(u, cv, null, null) < 1) throw FsError("Impossible de renommer ${info.name}", "NotAllowedError")
        rescan(u)
        return entry(u)
    }

    /** Copy of the original (GPS included) into the _originaux subfolder of its folder, before it is replaced. */
    private fun backupMedia(u: Uri, dir: String): JSONObject {
        val info = mediaInfo(u) ?: throw FsError("Photo introuvable", "NotFoundError")
        val rel = info.rel ?: throw FsError("Dossier de ${info.name} inconnu", "NotFoundError")
        val vol = MediaStore.getVolumeName(u)
        val coll = if (info.mime.startsWith("video/")) MediaStore.Video.Media.getContentUri(vol) else MediaStore.Images.Media.getContentUri(vol)
        val cv = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, info.name)
            put(MediaStore.MediaColumns.MIME_TYPE, info.mime)
            put(MediaStore.MediaColumns.RELATIVE_PATH, rel.trimEnd('/') + "/" + dir + "/")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val dst = contentResolver.insert(coll, cv) ?: throw FsError("Copie de ${info.name} impossible", "NotAllowedError")
        try {
            openOriginal(u).use { inp ->
                (contentResolver.openOutputStream(dst, "w") ?: throw FsError("Copie de ${info.name} impossible", "NotAllowedError"))
                    .use { inp.copyTo(it, 1 shl 20) }
            }
            contentResolver.update(dst, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
        } catch (e: Exception) {
            try { contentResolver.delete(dst, null, null) } catch (_: Exception) {}
            throw e
        }
        return entry(dst)
    }

    companion object {
        const val TAG = "PhotosMeta"
        const val HOST = "appassets.androidplatform.net"
        const val ORIGIN = "https://$HOST"
        const val EXTERNAL = "com.android.externalstorage.documents"
        const val REQ_DIR = 1
        const val REQ_PERM = 2
        const val REQ_WRITE = 3
        const val LOCAL_PICKER = "com.android.providers.media.photopicker"
    }
}
