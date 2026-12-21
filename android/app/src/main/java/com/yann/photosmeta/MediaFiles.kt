package com.yann.photosmeta

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Log
import android.util.Size
import android.webkit.WebResourceResponse
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.FileNotFoundException
import java.io.InputStream

/**
 * The phone's files as the page reads them: the original (GPS kept), Android's thumbnails, document entries.
 * Shared by the app's WebView (MainActivity) and the off-screen one of the night analysis (NightFaces).
 */
class MediaFiles(private val ctx: Context) {
    private val cr get() = ctx.contentResolver

    private fun granted(p: String) = ctx.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED

    fun hasOriginal(): Boolean {
        val media = if (Build.VERSION.SDK_INT >= 33) granted(Manifest.permission.READ_MEDIA_IMAGES)
        else granted(Manifest.permission.READ_EXTERNAL_STORAGE)
        return media && granted(Manifest.permission.ACCESS_MEDIA_LOCATION)
    }

    /** GET /fs/read and /fs/thumb of the page; null for any other address. */
    fun intercept(u: Uri): WebResourceResponse? {
        if (u.host != MainActivity.HOST) return null
        return when (u.path) {
            "/fs/read" -> serve(u.getQueryParameter("u"))
            "/fs/thumb" -> thumb(u.getQueryParameter("u"), u.getQueryParameter("s")?.toIntOrNull() ?: 320)
            else -> null
        }
    }

    fun entryJson(u: Uri, name: String, mime: String?, size: Long, mtime: Long): JSONObject = JSONObject()
        .put("uri", u.toString()).put("name", name).put("dir", mime == Document.MIME_TYPE_DIR)
        .put("mime", if (mime == null || mime == Document.MIME_TYPE_DIR || mime == "application/octet-stream") "" else mime)
        .put("size", size).put("mtime", mtime)

    /** Name, type, size and date of a document or of a shared file (MediaStore or another app's provider). */
    fun entry(u: Uri): JSONObject {
        if (DocumentsContract.isDocumentUri(ctx, u)) {
            cr.query(u, COLS, null, null, null)?.use { c ->
                if (c.moveToFirst()) return entryJson(u, c.getString(1) ?: "", c.getString(2),
                    if (c.isNull(3)) 0 else c.getLong(3), if (c.isNull(4)) 0 else c.getLong(4))
            }
            throw FileNotFoundException(u.toString())
        }
        var name = u.lastPathSegment ?: "photo"
        var size = 0L
        var mtime = 0L
        cr.query(u, null, null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                c.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 && !c.isNull(it) }?.let { name = c.getString(it) }
                c.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 && !c.isNull(it) }?.let { size = c.getLong(it) }
                c.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED).takeIf { it >= 0 && !c.isNull(it) }?.let { mtime = c.getLong(it) * 1000 }
            }
        }
        return entryJson(u, name, cr.getType(u), size, mtime)
    }

    /** The original file, with its GPS position when the app may read it. */
    fun openOriginal(u: Uri): InputStream {
        if (hasOriginal()) {
            val media = try {
                when {
                    u.authority == MediaStore.AUTHORITY -> u
                    DocumentsContract.isDocumentUri(ctx, u) -> MediaStore.getMediaUri(ctx, u)
                    else -> null
                }
            } catch (e: Exception) { Log.w(TAG, "media uri", e); null }
            if (media != null) {
                try { cr.openInputStream(MediaStore.setRequireOriginal(media))?.let { return it } }
                catch (e: Exception) { Log.w(TAG, "original", e) }
            }
        }
        return cr.openInputStream(u) ?: throw FileNotFoundException(u.toString())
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
            val bmp = cr.loadThumbnail(Uri.parse(param), Size(size, size), null)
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

    companion object {
        const val TAG = "PhotosMeta"
        val COLS = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE,
            Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED)
    }
}
