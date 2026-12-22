// Face detection shared by the page and its workers (src/worker-face.js). fa: face-api with its models loaded.
export async function loadNets(fa) {
  for (const n of ['ssdMobilenetv1', 'faceLandmark68Net', 'faceRecognitionNet']) await fa.nets[n].loadFromUri('models');
}
// TensorFlow.js on WebAssembly (one thread per worker): the page embeds the SIMD build only, which every browser the
// page supports runs. Returns false when it cannot start.
export async function useWasm(fa, blob) {
  const u = URL.createObjectURL(blob);
  fa.tf.env().set('WASM_HAS_MULTITHREAD_SUPPORT', false);
  fa.tf.setWasmPaths({ 'tfjs-backend-wasm.wasm': u, 'tfjs-backend-wasm-simd.wasm': u, 'tfjs-backend-wasm-threaded-simd.wasm': u });
  return fa.tf.setBackend('wasm').catch(() => false);
}
// Every face of a canvas: [{ box (canvas pixels), desc }]
export async function facesOf(fa, cv) {
  const res = await fa.detectAllFaces(cv, new fa.SsdMobilenetv1Options({ minConfidence: 0.5, maxResults: 60 }))
    .withFaceLandmarks().withFaceDescriptors();
  return res.map(r => {
    const { x, y, width, height } = r.detection.box;
    return { box: { x, y, width, height }, desc: Array.from(r.descriptor, v => Math.round(v * 1e4) / 1e4) };
  });
}
// Small picture of a face with some margin (JPEG data URL, 80 × 80)
export async function faceThumb(cv, b) {
  const mx = b.width * 0.25, my = b.height * 0.25;
  const sx = Math.max(0, b.x - mx), sy = Math.max(0, b.y - my);
  const sw = Math.min(cv.width - sx, b.width + 2 * mx), sh = Math.min(cv.height - sy, b.height + 2 * my), s = Math.max(sw, sh);
  const t = new OffscreenCanvas(80, 80);
  t.getContext('2d').drawImage(cv, sx + (sw - s) / 2, sy + (sh - s) / 2, s, s, 0, 0, 80, 80);
  const u8 = new Uint8Array(await (await t.convertToBlob({ type: 'image/jpeg', quality: 0.78 })).arrayBuffer());
  return 'data:image/jpeg;base64,' + btoa(String.fromCharCode.apply(null, u8));
}
