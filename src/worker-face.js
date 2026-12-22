// Web Worker finding the faces of photos (face-api, whose script comes before this one in the worker, on WebAssembly).
// { type: 'init', wasm: Blob, models: Map name → ArrayBuffer | text } then { type: 'faces', blob, max }.
import { loadNets, useWasm, facesOf, faceThumb } from './facecore.js';

let fa = null;
async function init({ wasm, models }) {
  fa = self.faceapi;
  // Model files come from the page: face-api asks its own fetch for some, TensorFlow.js the worker's for the others
  const net = self.fetch.bind(self), model = (u) => models.get(String(u && u.url || u).split('/').pop());
  self.fetch = async (u, o) => { const m = model(u); return m == null ? net(u, o) : new Response(m); };
  class None {} // no DOM here
  fa.env.setEnv({ Canvas: OffscreenCanvas, CanvasRenderingContext2D: OffscreenCanvasRenderingContext2D, Image: None, Video: None, ImageData,
    createCanvasElement: () => new OffscreenCanvas(1, 1), createImageElement: () => new None(), createVideoElement: () => new None(),
    fetch: self.fetch, readFile: () => { throw new Error('readFile'); } });
  if (!(await useWasm(fa, wasm))) throw new Error('WebAssembly indisponible');
  await fa.tf.ready();
  await loadNets(fa);
}
async function faces({ blob, max }) {
  const bmp = await createImageBitmap(blob);
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = new OffscreenCanvas(Math.round(bmp.width * s), Math.round(bmp.height * s));
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  bmp.close();
  const hits = await facesOf(fa, cv);
  for (const f of hits) f.thumb = await faceThumb(cv, f.box);
  return { w: cv.width, h: cv.height, hits };
}
self.onmessage = async ({ data: m }) => {
  try { self.postMessage({ id: m.id, ok: true, result: await (m.type === 'init' ? init(m) : faces(m)) }); }
  catch (e) { self.postMessage({ id: m.id, ok: false, error: String((e && e.message) || e) }); }
};
