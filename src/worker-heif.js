// Web Worker decoding HEIC/HEIF pictures (libheif compiled to WebAssembly)
// and returning small JPEG previews, since Edge and Chrome cannot display HEIC.
import libheif from 'libheif-js/wasm-bundle';

let decoder = null;

async function lib() {
  const l = typeof libheif === 'function' ? await libheif() : libheif;
  return l.default || l;
}

async function preview(file, maxSize) {
  const L = await lib();
  if (!decoder) decoder = new L.HeifDecoder();
  const buf = new Uint8Array(await file.arrayBuffer());
  const images = decoder.decode(buf);
  if (!images || !images.length) throw new Error('Image HEIC illisible');
  const img = images[0];
  const w = img.get_width(), h = img.get_height();
  const rgba = await new Promise((resolve, reject) => {
    img.display({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }, (d) => d ? resolve(d) : reject(new Error('Décodage HEIC impossible')));
  });
  for (const im of images) { try { im.free && im.free(); } catch {} }
  const scale = Math.min(1, maxSize / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * scale)), th = Math.max(1, Math.round(h * scale));
  const bmp = await createImageBitmap(new ImageData(rgba.data, w, h), { resizeWidth: tw, resizeHeight: th, resizeQuality: 'medium' });
  const canvas = new OffscreenCanvas(tw, th);
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close();
  return await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}

let chain = Promise.resolve();
self.onmessage = (ev) => {
  const msg = ev.data;
  chain = chain.then(async () => {
    try {
      const blob = await preview(msg.file, msg.maxSize || 320);
      self.postMessage({ id: msg.id, ok: true, result: blob });
    } catch (e) {
      self.postMessage({ id: msg.id, ok: false, error: String(e && e.message || e) });
    }
  });
};
