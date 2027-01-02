package com.yann.photosmeta

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.content.ClipData
import android.content.ComponentName
import android.content.ContentResolver
import android.content.ContentUris
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.database.ContentObserver
import android.graphics.Bitmap
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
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
import android.webkit.RenderProcessGoneDetail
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
import java.io.InputStream
import java.util.concurrent.Executors

/**
 * The photo metadata page (assets/index.html, the same page as the online version) in a WebView, plus what a
 * browser cannot do on Android: read the original files with their GPS position (ACCESS_MEDIA_LOCATION +
 * MediaStore.setRequireOriginal) and write them back. android/shim.js is the page side of the bridge.
 */
class MainActivity : Activity() {

    private lateinit var web: PageView
    private lateinit var hdr: HdrView
    private var reply: JavaScriptReplyProxy? = null
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private var pickId = 0
    private val opened = SystemClock.elapsedRealtime()
    private var writeAccessId = 0
    private var writeLeft: List<List<Uri>> = emptyList() // asked one after the other, Android takes a limited number at a time
    private var allFilesId = 0
    private val shared = mutableListOf<Uri>()
    @Volatile private var go = "" // shortcut of the icon, until the page takes it

    private val index by lazy { PhotoIndex.get(this) }
    private val files by lazy { MediaFiles(this) }
    private val writer by lazy { MediaWriter(this, files) }
    private val onIndex: (JSONObject) -> Unit = { o -> event(o) }
    // Photos added, changed or deleted while the app is open (camera, gallery, another app): the index follows.
    private val mediaObserver by lazy {
        object : ContentObserver(main) {
            override fun onChange(selfChange: Boolean) {
                main.removeCallbacks(syncSoon); main.postDelayed(syncSoon, 3000)
            }
        }
    }
    private val toPage: (String) -> Unit = { js -> main.post { try { web.evaluateJavascript(js, null) } catch (e: Exception) { Log.w(TAG, "command", e) } } }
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
        web = PageView(this)
        hdr = HdrView(this)
        root.addView(hdr, FrameLayout.LayoutParams(-1, -1))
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
                return files.intercept(u) ?: assets.shouldInterceptRequest(u)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == HOST) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, request.url)) } catch (e: Exception) { Log.w(TAG, "open", e) }
                return true
            }

            // The page's process was ended (memory): without this, Android closes the whole app, analysis included.
            // onDestroy() hands the analysis over (AnalysisService.pageGone); on screen, the page opens again (not twice within a minute).
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                Log.w(TAG, "renderer gone, crash: ${detail.didCrash()}")
                if (visible && SystemClock.elapsedRealtime() - opened > 60_000L) recreate() else finish()
                return true
            }
        }
        web.webChromeClient = WebChromeClient() // alert / confirm / prompt dialogs
        web.setBackgroundColor(getColor(R.color.bg))

        handleIntent(intent)
        askPermissions()
        index.addListener(onIndex)
        AnalysisService.appPage = toPage
        AnalysisService.appFree = { web.release() }
        try { index.scheduleBackground() } catch (e: Exception) { Log.w(TAG, "background", e) }
        web.loadUrl("$ORIGIN/assets/index.html")
    }

    override fun onStart() {
        super.onStart()
        visible = true
        contentResolver.registerContentObserver(MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL), true, mediaObserver)
        if (index.canRead()) index.requestSync()
    }

    override fun onStop() {
        visible = false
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
        AnalysisService.pageGone(toPage)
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
        if (requestCode == REQ_NOTIF) {
            if (grantResults.isEmpty()) notifAsked = false // another question was on screen: asked again next time
            else if (canNotify()) AnalysisService.refresh()
            else event(JSONObject().put("event", "notif"))
            return
        }
        if (!hasOriginal()) Toast.makeText(this,
            "Sans l'accès à toutes les photos et à leur position, Android retire la position GPS des fichiers.",
            Toast.LENGTH_LONG).show()
        event(JSONObject().put("event", "perm").put("original", hasOriginal()))
        if (index.canRead()) index.requestSync()
    }

    private fun hasOriginal() = files.hasOriginal()

    private fun canNotify() = AnalysisService.canNotify(this)
    private var notifAsked = false
    // At the first long analysis or save; blocked in Android's settings: the page tells it (event 'notif')
    private fun askNotifications() {
        if (notifAsked || canNotify() || !visible) return
        notifAsked = true
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIF)
        else event(JSONObject().put("event", "notif"))
    }
    private fun open(i: Intent) { try { startActivity(i) } catch (e: Exception) { Log.w(TAG, "open", e) } }

    // --- Share menu / Open with

    private fun handleIntent(i: Intent?) {
        if (i == null) return
        // Shortcut of the icon (res/xml/shortcuts.xml): given once, not again when the activity is made again or comes from the recent apps
        val to = when (i.action) { "com.yann.photosmeta.SEARCH" -> "search"; "com.yann.photosmeta.TODAY" -> "today"; else -> "" }
        if (to.isNotEmpty()) {
            i.action = Intent.ACTION_MAIN
            if (i.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) { go = to; event(JSONObject().put("event", "go")) }
            return
        }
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

    private val made = mutableSetOf<String>() // videos converted since the app was opened

    private fun onMessage(message: WebMessageCompat) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)
            && message.type == WebMessageCompat.TYPE_ARRAY_BUFFER) {
            val bytes = message.arrayBuffer
            io.execute { writer.chunk(bytes) }
            return
        }
        val j = try { JSONObject(message.data ?: return) } catch (e: Exception) { return }
        val op = j.optString("op")
        if (op == "chunk") {
            val bytes = Base64.decode(j.getString("b64"), Base64.DEFAULT)
            io.execute { writer.chunk(bytes) }
            return
        }
        val id = j.optInt("id")
        if (op == "hdrLoad") {
            web.setBackgroundColor(android.graphics.Color.TRANSPARENT) // the page itself is opaque but where it leaves the photo's place
            val keep = j.getJSONArray("keep")
            hdr.load(Uri.parse(j.getString("uri")), j.getInt("key"), (0 until keep.length()).map { keep.getInt(it) }.toSet(), j.optBoolean("full")) { r -> send(id, r) }
            return
        }
        if (op == "hdrPlace") { hdr.place(j); return }
        if (op == "hdrHide") { hdr.hide(); return }
        if (op == "pickDir") { pickDir(id); return }
        if (op == "writeAccess") { writeAccess(id, uriList(j)); return }
        if (op == "trash") { trash(id, uriList(j), true); return }
        if (op == "untrash") { trash(id, uriList(j), false); return }
        if (op == "askAllFiles") { askAllFiles(id); return }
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
                .put("version", BuildConfig.VERSION_NAME).put("native", MediaFiles.native())
                .put("inPlace", Build.VERSION.SDK_INT >= 30)
                .put("index", true)
                .put("job", true).put("nightSave", Build.VERSION.SDK_INT >= 30)
            "list" -> JSONArray(children(uri!!))
            "child" -> findChild(uri!!, j.getString("name")) ?: throw FsError(j.getString("name") + " introuvable", "NotFoundError")
            "create" -> entry(DocumentsContract.createDocument(contentResolver, uri!!, "application/octet-stream", j.getString("name"))
                ?: throw FsError("Impossible de créer " + j.getString("name"), "NotAllowedError"))
            "mkdir" -> entry(DocumentsContract.createDocument(contentResolver, uri!!, Document.MIME_TYPE_DIR, j.getString("name"))
                ?: throw FsError("Impossible de créer le dossier " + j.getString("name"), "NotAllowedError"))
            "remove" -> { if (!DocumentsContract.deleteDocument(contentResolver, uri!!)) throw FsError("Suppression impossible", "NotAllowedError"); true }
            "rename" -> entry(DocumentsContract.renameDocument(contentResolver, uri!!, j.getString("name")) ?: uri)
            "writeBegin" -> writer.begin(uri!!)
            "writeEnd" -> writer.end(uri!!)
            "newBegin" -> writer.beginNew(uri!!)
            "newSync" -> writer.sync()
            "newEnd" -> { val e = writer.endNew(uri!!, j.getString("name"), Base64.decode(j.getString("head"), Base64.DEFAULT)); made.add(e.getString("uri")); index.requestSync(); e }
            "newCancel" -> { writer.close(); true }
            "newDrop" -> { if (!made.remove(uri!!.toString())) throw FsError("Fichier inconnu", "NotAllowedError"); val r = writer.dropNew(uri); index.requestSync(); r }
            "shared" -> {
                val list = synchronized(shared) { val l = shared.toList(); shared.clear(); l }
                JSONArray(list.mapNotNull { u ->
                    try { entry(u).also { e -> mediaUriOf(u)?.let { e.put("media", it.toString()) } } }
                    catch (e: Exception) { Log.w(TAG, "shared", e); null }
                })
            }
            "go" -> { val x = go; go = ""; x }
            // The page has put the cursor in a field without a touch: the keyboard does not come by itself
            "keys" -> { main.post { web.requestFocus(); getSystemService(android.view.inputmethod.InputMethodManager::class.java)?.showSoftInput(web, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT) }; true }
            "renameMedia" -> writer.rename(uri!!, j.getString("name"))
            // Files of the phone: share menu, another app, move, folder name
            "share" -> { val l = uriList(j); main.post { share(l) }; true }
            "openWith" -> { main.post { openWith(uri!!) }; true }
            "trashed" -> trashed()
            "originals" -> originals()
            "allFiles" -> allFiles()
            "moveMedia" -> writer.move(uriList(j), j.getString("rel"))
            "renameDir" -> renameDir(j.getString("rel"), j.getString("name"))
            "moveDir" -> moveDir(j.getString("rel"), j.getString("to"))
            "mergeDir" -> mergeDir(j.getString("rel"), j.getString("to"), j.optJSONArray("skip"))
            "mergePlan" -> mergePlan(j.getString("rel"), j.getString("to"))
            "backupMedia" -> writer.backup(uri!!, j.optString("dir", "_originaux"))
            // Phone index (PhotoIndex): state, changes since a sequence number, folders, exclusions, settings
            "askPerm" -> { main.post { askPermissions() }; true }
            "appSettings" -> {
                main.post { open(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) }
                true
            }
            "idxStatus" -> index.status().put("battery", AnalysisService.unrestricted(this)).put("notif", canNotify())
            // Long analyses of the page: notification (AnalysisService)
            "job" -> {
                if (j.optString("state") != "end") main.post { askNotifications() }
                AnalysisService.report(this, j, false); true
            }
            "jobResume" -> JSONArray(AnalysisService.takeResume())
            "askBattery" -> { main.post { open(Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))) }; true }
            "askNotif" -> { main.post { open(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName)) }; true }
            "idxSync" -> { index.requestSync(); true }
            "idxRowsOf" -> RawJson(index.rowsOf(uriList(j)))
            "idxRows" -> RawJson(index.rows(j.optLong("after"), j.optInt("limit", 1000).coerceIn(1, 5000)))
            "idxFolders" -> index.folders()
            "idxExclude" -> { index.setExcluded(j.getString("rel"), j.optBoolean("on", true)); true }
            "idxBackground" -> { index.setBackground(j.optBoolean("on", true)); true }
            "idxLevel" -> { index.setLevel(j.getInt("level")); true }
            "autoAt" -> { val l = j.getJSONArray("at"); AutoClock.set(applicationContext, (0 until l.length()).map { l.getString(it) }); true }
            "idxReset" -> { index.reset(); true }
            "idxReindex" -> index.reindex(uriList(j))
            "idxFind" -> RawJson(index.find(j))
            // The page keeps photos to save at the next charge (0: none any more)
            "nightSaves" -> { index.setSaves(j.optLong("at")); index.scheduleSaves(); true }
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
        if (requestCode == REQ_WRITE) {
            if (resultCode == RESULT_OK && writeLeft.isNotEmpty()) askWrite(writeAccessId) else { writeLeft = emptyList(); send(writeAccessId, resultCode == RESULT_OK) }
            return
        }
        if (requestCode == REQ_ALL_FILES) { send(allFilesId, allFiles()); return }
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

    private fun children(dir: Uri): List<JSONObject> {
        val kids = DocumentsContract.buildChildDocumentsUriUsingTree(dir, DocumentsContract.getDocumentId(dir))
        val out = mutableListOf<JSONObject>()
        contentResolver.query(kids, MediaFiles.COLS, null, null, null)?.use { c ->
            while (c.moveToNext()) {
                val u = DocumentsContract.buildDocumentUriUsingTree(dir, c.getString(0))
                out.add(files.entryJson(u, c.getString(1) ?: "", c.getString(2), if (c.isNull(3)) 0 else c.getLong(3), if (c.isNull(4)) 0 else c.getLong(4)))
            }
        }
        return out
    }

    private fun findChild(dir: Uri, name: String): JSONObject? {
        val all = children(dir)
        return all.firstOrNull { it.getString("name") == name } ?: all.firstOrNull { it.getString("name").equals(name, ignoreCase = true) }
    }

    /** Name, type, size and date of a document or of a shared file (MediaStore or another app's provider). */
    private fun entry(u: Uri) = files.entry(u)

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

    /** Write access to the originals: nothing to ask with « Accès à tous les fichiers », else one system confirmation per WRITE_MAX photos that do not have it yet. */
    private fun writeAccess(id: Int, uris: List<Uri>) {
        if (allFiles()) { send(id, true); return }
        val missing = uris.filter {
            checkUriPermission(it, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_WRITE_URI_PERMISSION) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) { send(id, true); return }
        if (Build.VERSION.SDK_INT < 30) { send(id, false); return }
        writeLeft = missing.chunked(WRITE_MAX)
        askWrite(id)
    }

    private fun askWrite(id: Int) {
        if (Build.VERSION.SDK_INT < 30) return
        val lot = writeLeft.first(); writeLeft = writeLeft.drop(1)
        confirmBySystem(id) { MediaStore.createWriteRequest(contentResolver, lot) }
    }

    /** Moves photos to the phone's trash (MediaStore, emptied by Android after 30 days) or out of it, after the system confirmation. */
    private fun trash(id: Int, uris: List<Uri>, on: Boolean) {
        if (Build.VERSION.SDK_INT < 30) { sendError(id, "La corbeille demande Android 11 ou plus récent", "NotSupportedError"); return }
        writeLeft = emptyList()
        confirmBySystem(id) { MediaStore.createTrashRequest(contentResolver, uris, on) }
    }

    /** Copies made by the app before a save (MediaWriter.backup). */
    private fun originals(): JSONArray {
        val out = JSONArray()
        val cols = arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.RELATIVE_PATH, MediaStore.MediaColumns.MIME_TYPE,
            MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_MODIFIED, MediaStore.MediaColumns.VOLUME_NAME)
        for (video in listOf(false, true)) {
            val all = if (video) MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL) else MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL)
            contentResolver.query(all, cols, "${MediaStore.MediaColumns.RELATIVE_PATH} LIKE ?", arrayOf("%/_originaux/"), null)?.use { c ->
                while (c.moveToNext()) {
                    val rel = c.getString(2) ?: continue
                    if (!rel.endsWith("/_originaux/")) continue // « _ » stands for any character in LIKE
                    val vol = c.getString(6) ?: MediaStore.VOLUME_EXTERNAL
                    val coll = if (video) MediaStore.Video.Media.getContentUri(vol) else MediaStore.Images.Media.getContentUri(vol)
                    out.put(JSONObject().put("uri", ContentUris.withAppendedId(coll, c.getLong(0)).toString()).put("name", c.getString(1) ?: "").put("rel", rel)
                        .put("mime", c.getString(3) ?: "").put("size", c.getLong(4)).put("mtime", c.getLong(5) * 1000))
                }
            }
        }
        return out
    }

    /** Photos and videos of the phone's trash, the last ones put there first. */
    private fun trashed(): JSONArray {
        if (Build.VERSION.SDK_INT < 30) throw FsError("La corbeille demande Android 11 ou plus récent", "NotSupportedError")
        val type = MediaStore.Files.FileColumns.MEDIA_TYPE
        val video = MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO
        val q = Bundle().apply {
            putInt(MediaStore.QUERY_ARG_MATCH_TRASHED, MediaStore.MATCH_ONLY)
            putString(ContentResolver.QUERY_ARG_SQL_SELECTION, "$type IN (${MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE}, $video)")
            putString(ContentResolver.QUERY_ARG_SQL_SORT_ORDER, "${MediaStore.MediaColumns.DATE_EXPIRES} DESC")
        }
        val cols = arrayOf(MediaStore.Files.FileColumns._ID, type, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.RELATIVE_PATH,
            MediaStore.MediaColumns.MIME_TYPE, MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_EXPIRES, MediaStore.MediaColumns.VOLUME_NAME)
        val out = JSONArray()
        contentResolver.query(MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL), cols, q, null)?.use { c ->
            while (c.moveToNext()) {
                val vol = c.getString(7) ?: MediaStore.VOLUME_EXTERNAL
                val coll = if (c.getInt(1) == video) MediaStore.Video.Media.getContentUri(vol) else MediaStore.Images.Media.getContentUri(vol)
                out.put(JSONObject().put("uri", ContentUris.withAppendedId(coll, c.getLong(0)).toString())
                    .put("name", (c.getString(2) ?: "").replace(Regex("^\\.trashed-\\d+-"), "")).put("rel", c.getString(3) ?: "")
                    .put("mime", c.getString(4) ?: "").put("size", c.getLong(5)).put("expires", if (c.isNull(6)) 0 else c.getLong(6)))
            }
        }
        return out
    }

    /** Android's own confirmation; the page gets true when the user accepted. */
    private fun confirmBySystem(id: Int, request: () -> PendingIntent) {
        writeAccessId = id
        try {
            @Suppress("DEPRECATION")
            startIntentSenderForResult(request().intentSender, REQ_WRITE, null, 0, 0, 0)
        } catch (e: Exception) { Log.w(TAG, "system request", e); sendError(id, e.toString(), "NotAllowedError") }
    }

    private fun uriList(j: JSONObject): List<Uri> {
        val l = j.optJSONArray("uris") ?: return emptyList()
        return (0 until l.length()).map { Uri.parse(l.getString(it)) }
    }

    // --- Share, open with another app

    private fun chooser(i: Intent, uris: List<Uri>) {
        i.clipData = ClipData.newRawUri(null, uris[0]).also { c -> uris.drop(1).forEach { c.addItem(ClipData.Item(it)) } }
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val c = Intent.createChooser(i, null)
            .putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(ComponentName(this, MainActivity::class.java)))
        try { startActivity(c) } catch (e: Exception) {
            Log.w(TAG, "chooser", e); Toast.makeText(this, "Partage impossible : ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    private fun share(uris: List<Uri>) {
        if (uris.isEmpty()) return
        val kinds = uris.map { contentResolver.getType(it) ?: "image/*" }.distinct()
        val tops = kinds.map { it.substringBefore('/') }.distinct()
        val type = kinds.singleOrNull() ?: tops.singleOrNull()?.let { "$it/*" } ?: "*/*"
        val i = if (uris.size == 1) Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris[0])
        else Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
        chooser(i.setType(type), uris)
    }

    private fun openWith(u: Uri) = chooser(Intent(Intent.ACTION_VIEW).setDataAndType(u, contentResolver.getType(u) ?: "image/*"), listOf(u))

    // --- Move, rename a folder: direct file access, for which Android wants « Accès à tous les fichiers »

    private fun allFiles() = writer.allFiles()

    /** Android's settings screen; the page gets the state when the user comes back. */
    private fun askAllFiles(id: Int) {
        if (Build.VERSION.SDK_INT < 30) { sendError(id, "Demande Android 11 ou plus récent", "NotSupportedError"); return }
        allFilesId = id
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(Intent(android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName")), REQ_ALL_FILES)
        } catch (e: Exception) { sendError(id, "Réglage introuvable : ${e.message}", "NotSupportedError") }
    }

    private fun needAllFiles() = writer.needAllFiles()

    private fun cleanRel(rel: String) = writer.cleanRel(rel)

    /** Renames a folder in place; the index follows at once. Result: the new path. */
    private fun renameDir(from: String, name: String): String {
        needAllFiles()
        val rel = cleanRel(from)
        if (name.isBlank() || name.contains('/') || name.startsWith(".")) throw FsError("Nom non autorisé : $name", "NotAllowedError")
        return relocateDir(rel, cleanRel((rel.substringBeforeLast('/', "") + "/" + name).trim('/')))
    }

    /** Moves a folder, with all it holds, into another one (made if needed). Result: the new path. */
    private fun moveDir(from: String, into: String): String {
        needAllFiles()
        val rel = cleanRel(from)
        val parent = if (into.isBlank()) "" else cleanRel(into)
        if ((parent + "/").startsWith("$rel/", ignoreCase = true)) throw FsError("Un dossier ne peut pas aller dans lui-même", "NotAllowedError")
        return relocateDir(rel, (parent + "/" + rel.substringAfterLast('/')).trim('/'))
    }

    /** The two folders of a merge, checked; to = the second one as it is written on the disk (case). */
    private fun mergePair(from: String, into: String): Pair<File, File> {
        needAllFiles()
        val rel = cleanRel(from)
        val to = cleanRel(into)
        if ("$to/".startsWith("$rel/", ignoreCase = true)) throw FsError("Un dossier ne peut pas aller dans lui-même", "NotAllowedError")
        @Suppress("DEPRECATION")
        val root = Environment.getExternalStorageDirectory()
        val src = File(root, rel)
        val dst = File(root, to)
        for (d in listOf(src, dst)) if (!d.isDirectory) throw FsError("Dossier introuvable : ${d.name}", "NotFoundError")
        val real = dst.parentFile?.list()?.let { l -> l.find { it == dst.name } ?: l.find { it.equals(dst.name, ignoreCase = true) } } ?: dst.name
        return src to File(dst.parentFile, real)
    }

    private fun relOf(f: File): String {
        @Suppress("DEPRECATION")
        return f.path.substring(Environment.getExternalStorageDirectory().path.length + 1)
    }

    /** What mergeDir() would do: { to, files, taken, hidden, same: [[path, files, hidden]] }; null when « to » does not exist. */
    private fun mergePlan(from: String, into: String): Any {
        needAllFiles()
        @Suppress("DEPRECATION")
        if (!File(Environment.getExternalStorageDirectory(), cleanRel(into)).exists()) return JSONObject.NULL
        val (src, dst) = mergePair(from, into)
        val p = DirMerge.plan(src, dst)
        return JSONObject().put("to", relOf(dst)).put("files", p.files).put("taken", p.taken).put("hidden", p.hidden)
            .put("same", JSONArray(p.same.map { JSONArray().put(it.path).put(it.files).put(it.hidden) }))
    }

    /** All that a folder holds goes into another one that exists (DirMerge), but the sub-folders of skip. Result: { moved, errors: [text], dirs: [[from, to]] }. */
    private fun mergeDir(from: String, into: String, skip: JSONArray?): JSONObject {
        val (src, dst) = mergePair(from, into)
        val r = DirMerge.merge(src, dst, (0 until (skip?.length() ?: 0)).map { skip!!.getString(it) }.toSet())
        MediaScannerConnection.scanFile(this, arrayOf(src.path, dst.path), null, null)
        val dirs = r.dirs.map { (a, b) -> relOf(a) to relOf(b) }
        for ((a, b) in dirs) index.folderRenamed(a, b) // the rest: told by the sync
        index.requestSync()
        return JSONObject().put("moved", r.moved).put("errors", JSONArray(r.errors)).put("dirs", JSONArray(dirs.map { (a, b) -> JSONArray().put(a).put(b) }))
    }

    private fun relocateDir(rel: String, to: String): String {
        @Suppress("DEPRECATION")
        val root = Environment.getExternalStorageDirectory()
        val src = File(root, rel)
        val dst = File(root, to)
        if (!src.isDirectory) throw FsError("Dossier introuvable : $rel", "NotFoundError")
        if (dst.exists() && !to.equals(rel, ignoreCase = true)) throw FsError("Un dossier « ${dst.name} » existe déjà", "InvalidModificationError")
        val up = dst.parentFile
        if (up != null && !up.isDirectory && !up.mkdirs()) throw FsError("Impossible de créer ${to.substringBeforeLast('/')}", "NotAllowedError")
        if (!src.renameTo(dst)) throw FsError("Android a refusé pour « ${src.name} »", "NotAllowedError")
        MediaScannerConnection.scanFile(this, arrayOf(src.path, dst.path), null, null)
        index.folderRenamed(rel, to)
        index.requestSync()
        return to
    }

    companion object {
        /** On screen: the night analysis of faces leaves the photos to the open page. */
        @Volatile var visible = false
        const val TAG = "PhotosMeta"
        const val HOST = "appassets.androidplatform.net"
        const val ORIGIN = "https://$HOST"
        const val EXTERNAL = "com.android.externalstorage.documents"
        const val REQ_DIR = 1
        const val REQ_PERM = 2
        const val REQ_WRITE = 3
        const val REQ_NOTIF = 4
        const val REQ_ALL_FILES = 5
        const val WRITE_MAX = 2000
        const val NEED_ALL = "NeedAllFilesError"
        const val LOCAL_PICKER = "com.android.providers.media.photopicker"
    }
}
