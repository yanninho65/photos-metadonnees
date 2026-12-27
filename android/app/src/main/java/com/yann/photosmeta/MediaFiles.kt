package com.yann.photosmeta

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.ColorSpace
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Log
import android.util.Size
import android.webkit.WebResourceResponse
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.io.SequenceInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Collections
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.Future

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

    /**
     * GET /fs/… of the page; null for any other address. The WebView asks here for one address at a time: what takes
     * long (thumb, picture, faces, check, crop) is done by the threads of each kind, the answer being read when it is ready.
     */
    fun intercept(u: Uri): WebResourceResponse? {
        if (u.host != MainActivity.HOST) return null
        return when (u.path) {
            "/fs/read" -> serve(u.getQueryParameter("u"))
            "/fs/thumb" -> thumb(u.getQueryParameter("u"), u.getQueryParameter("s")?.toIntOrNull() ?: 320)
            "/fs/picture" -> later(PICTURES, "image/jpeg", u) { jpeg(decode(it, size(u, 2560)), 90) }
            "/fs/faces" -> later(FACES, "application/json", u) { faces(it, size(u, 1280)).toByteArray().inputStream() }
            "/fs/check" -> later(CHECKS, "application/octet-stream", u) { forCheck(it) }
            "/fs/crop" -> later(PICTURES, "image/jpeg", u) { crop(it, u) }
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
        return answer("image/jpeg", "max-age=31536000, immutable", THUMBS) { jpeg(cr.loadThumbnail(Uri.parse(param), Size(size, size), null), 82) }
    }

    private fun size(u: Uri, default: Int) = (u.getQueryParameter("s")?.toIntOrNull() ?: default).coerceIn(64, 16384)
    private fun later(pool: ExecutorService, mime: String, u: Uri, make: (Uri) -> InputStream): WebResourceResponse {
        val param = u.getQueryParameter("u") ?: return error(400, "Paramètre manquant")
        return answer(mime, "no-store", pool) { make(Uri.parse(param)) }
    }
    private fun answer(mime: String, cache: String, pool: ExecutorService, make: () -> InputStream): WebResourceResponse {
        val f = pool.submit<InputStream> { try { make() } catch (e: OutOfMemoryError) { throw IOException("mémoire", e) } }
        return WebResourceResponse(mime, null, 200, "OK", mapOf("Cache-Control" to cache), LaterStream(f))
    }

    /** An answer being prepared; a failure ends the request (the page sees a network error). */
    private class LaterStream(private val f: Future<InputStream>) : InputStream() {
        private val s: InputStream by lazy { try { f.get() } catch (e: Exception) { Log.w(TAG, "answer", e.cause ?: e); throw IOException(e.cause ?: e) } }
        override fun read() = s.read()
        override fun read(b: ByteArray, off: Int, len: Int) = s.read(b, off, len)
        override fun available() = s.available()
        override fun close() { if (!f.cancel(false)) s.close() } // no longer wanted (scrolled away): not made if not begun
    }

    private fun jpeg(bmp: Bitmap, quality: Int): InputStream {
        val bo = ByteArrayOutputStream(65536)
        bmp.compress(Bitmap.CompressFormat.JPEG, quality, bo)
        bmp.recycle()
        return ByteArrayInputStream(bo.toByteArray())
    }

    /** The picture upright, at most max pixels wide or high, by Android's own decoders (HEIC by the processor's video part). */
    private fun decode(u: Uri, max: Int): Bitmap = decode(u, max) { w, h -> max.toDouble() / maxOf(w, h) }
    /** The same, reduced by scale(width, height) when below 1; thumb: size of Android's thumbnail when it cannot be decoded (0: fails). */
    private fun decode(u: Uri, thumb: Int, scale: (Int, Int) -> Double): Bitmap {
        val bmp = try {
            ImageDecoder.decodeBitmap(ImageDecoder.createSource(cr, u)) { d, info, _ ->
                val k = scale(info.size.width, info.size.height)
                if (k < 1) d.setTargetSize(maxOf(1, Math.round(info.size.width * k).toInt()), maxOf(1, Math.round(info.size.height * k).toInt()))
                d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                d.setTargetColorSpace(ColorSpace.get(ColorSpace.Named.SRGB))
                d.setOnPartialImageListener { true } // a file cut short: what there is of it
            }
        } catch (e: Exception) {
            Log.w(TAG, "decode $u", e)
            if (thumb <= 0) throw IOException(e.message ?: e.toString(), e)
            try { cr.loadThumbnail(u, Size(thumb, thumb), null) } catch (x: Exception) { throw IOException(e.message ?: e.toString(), e) }
        }
        if (cr.getType(u)?.contains("dng") != true) return bmp
        // Raw pictures come as the sensor saw them
        val o = try { cr.openInputStream(u)?.use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) } ?: 1 } catch (e: Exception) { 1 }
        val deg = when (o) { 3 -> 180f; 6 -> 90f; 8 -> 270f; else -> 0f }
        if (deg == 0f || (deg != 180f && bmp.height > bmp.width)) return bmp
        return Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, Matrix().apply { postRotate(deg) }, true)
    }

    /**
     * Picture of a named face (Personnes ▸ Identifiées), as cropNext() of the page draws it: square of 1.5 × the face around its
     * centre, s × s pixels, grey where it leaves the picture. r = face on the picture shown upright (x, y, w, h: parts of its
     * width and height). Only what the square needs is decoded (never more than CROP_MAX pixels on the long side).
     */
    private fun crop(uri: Uri, u: Uri): InputStream {
        val r = (u.getQueryParameter("r") ?: "").split(',').mapNotNull { it.toDoubleOrNull() }
        if (r.size != 4 || r[2] <= 0 || r[3] <= 0) throw IOException("cadre")
        val s = size(u, 128)
        // Side of the square at least 1.5 × the larger part of the shorter side: the crop never comes out smaller than s
        val bmp = decode(uri, 0) { w, h -> minOf(s / (1.5 * maxOf(r[2], r[3]) * minOf(w, h)), CROP_MAX.toDouble() / maxOf(w, h)) }
        val bw = bmp.width.toDouble(); val bh = bmp.height.toDouble()
        val side = maxOf(r[2] * bw, r[3] * bh) * 1.5; val k = (s / side).toFloat()
        val x = ((r[0] + r[2] / 2) * bw - side / 2).toFloat(); val y = ((r[1] + r[3] / 2) * bh - side / 2).toFloat()
        val t = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888)
        Canvas(t).apply { drawColor(0xFF777777.toInt()); drawBitmap(bmp, null, RectF(-x * k, -y * k, (bw.toFloat() - x) * k, (bh.toFloat() - y) * k), Paint(Paint.FILTER_BITMAP_FLAG)) }
        bmp.recycle()
        return jpeg(t, 80)
    }

    /** { w, h, hits: [{ box, desc, thumb }] } as src/worker-face.js; { error, engine } when the photo cannot be read or the networks do not start. */
    private fun faces(u: Uri, max: Int): String {
        val b0 = try { decode(u, max) } catch (e: Exception) { return JSONObject().put("error", e.message ?: e.toString()).toString() }
        val bmp = if (b0.config == Bitmap.Config.ARGB_8888) b0 else b0.copy(Bitmap.Config.ARGB_8888, false)
        val px = IntArray(bmp.width * bmp.height); bmp.getPixels(px, 0, bmp.width, 0, 0, bmp.width, bmp.height)
        val hits = try { FaceEngine.find(ctx, FaceMath.Pic(bmp.width, bmp.height, px)) }
        catch (e: Throwable) { Log.w(TAG, "faces", e); return JSONObject().put("error", e.message ?: e.toString()).put("engine", true).toString() }
        val l = JSONArray()
        for (f in hits) {
            val desc = JSONArray(); for (v in f.desc) desc.put(Math.round(v * 1e4) / 1e4)
            l.put(JSONObject().put("box", JSONObject().put("x", f.x).put("y", f.y).put("width", f.w).put("height", f.h)).put("desc", desc).put("thumb", faceThumb(bmp, f)))
        }
        return JSONObject().put("w", bmp.width).put("h", bmp.height).put("hits", l).toString().also { bmp.recycle() }
    }

    // As faceThumb() of src/facecore.js
    private fun faceThumb(bmp: Bitmap, f: FaceMath.Hit): String {
        val sx = maxOf(0.0, f.x - f.w * 0.25); val sy = maxOf(0.0, f.y - f.h * 0.25)
        val sw = minOf(bmp.width - sx, f.w * 1.5); val sh = minOf(bmp.height - sy, f.h * 1.5); val s = maxOf(sw, sh)
        val k = (80 / s).toFloat()
        val t = Bitmap.createBitmap(80, 80, Bitmap.Config.ARGB_8888)
        val x = -(sx + (sw - s) / 2).toFloat() * k; val y = -(sy + (sh - s) / 2).toFloat() * k
        Canvas(t).drawBitmap(bmp, null, RectF(x, y, x + bmp.width * k, y + bmp.height * k), Paint(Paint.FILTER_BITMAP_FLAG))
        return "data:image/jpeg;base64," + Base64.encodeToString(jpeg(t, 78).readBytes(), Base64.NO_WRAP)
    }

    /**
     * A photo for the file check: length of the JSON (4 bytes, little end first), JSON { cut?, old, gap? }, bytes. A JPEG
     * comes without its picture data: gap = [where it was, its length when its room counts, else 0]. old: some text is not UTF-8.
     */
    private fun forCheck(u: Uri): InputStream {
        val b = openOriginal(u).use { it.readBytes() }
        val meta = MetaReader.read(ByteSrc(b))
        val j = JSONObject().put("old", MetaReader.oldText.get() == true || Json.write(meta).contains('\uFFFD'))
        val s = JpegScan.scan(b)
        if (JpegScan.isJpeg(b)) j.put("cut", s == null)
        if (s != null) j.put("gap", JSONArray().put(s.from).put(if (s.fill) s.to - s.from else 0))
        val head = j.toString().toByteArray()
        val parts = mutableListOf<InputStream>(ByteBuffer.allocate(4 + head.size).order(ByteOrder.LITTLE_ENDIAN).putInt(head.size).put(head).array().inputStream())
        if (s == null) parts.add(b.inputStream()) else { parts.add(ByteArrayInputStream(b, 0, s.from)); parts.add(ByteArrayInputStream(b, s.to, b.size - s.to)) }
        return SequenceInputStream(Collections.enumeration(parts))
    }

    private fun error(code: Int, msg: String) = WebResourceResponse("text/plain", "utf-8", code,
        if (code == 404) "Not Found" else "Error", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(msg.toByteArray()))

    companion object {
        const val TAG = "PhotosMeta"
        private fun pool(n: Int, name: String) = Executors.newFixedThreadPool(n) { Thread(it, name).apply { isDaemon = true } }
        private val THUMBS = pool(4, "thumbs")
        private val PICTURES = pool(2, "pictures")
        private val FACES = pool(FaceEngine.LANES, "faces")
        private val CHECKS = pool(3, "checks")
        private const val CROP_MAX = 4096
        /** What the page may ask of the phone itself (op 'hello'): faces = photos at the same time. */
        fun native(): JSONObject = JSONObject().put("faces", FaceEngine.LANES).put("picture", true).put("check", true).put("hdr", true).put("crop", true)
        val COLS = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE,
            Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED)
    }
}
