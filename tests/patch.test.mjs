// What changed in a file kept for « Annuler » (src/patch.js)
import assert from 'node:assert/strict';
import { makePatch, applyPatch, patchBytes } from '../src/patch.js';
let seed = 7; const rnd = (n) => Uint8Array.from({ length: n }, () => (seed = Math.imul(seed, 1103515245) + 12345 >>> 0) >>> 16);
const cat = (...l) => new Uint8Array(Buffer.concat(l));
const pic = rnd(5 << 20), thumb = rnd(20000), video = rnd(3 << 20), h1 = rnd(3000), h2 = rnd(9000), z = new Uint8Array(200000);
const cases = {
  same: [pic, pic, 0], header: [cat(h1, pic), cat(h2, pic), 3100], thumbnail: [cat(h1, thumb, h1, pic), cat(h2, thumb, h2, pic), 6500],
  end: [cat(pic, h1), cat(pic, h2), 3000], both: [cat(h1, pic, h1), cat(h2, pic, h2), 6500], motion: [cat(h1, pic, video), cat(h2, pic), 3200000],
  zeros: [cat(h1, z, h2, z), cat(h2, z, h1), 230000], other: [h1, h2, 3000], empty: [new Uint8Array(0), h1, 0], gone: [h1, new Uint8Array(0), 3000], repeat: [cat(pic, pic), pic, 5 << 20],
};
for (const [k, [old, neu, most]] of Object.entries(cases)) {
  const t = performance.now(), p = await makePatch(new Blob([old]), neu), n = patchBytes(p);
  const back = new Uint8Array(await applyPatch(new Blob([neu]), p).arrayBuffer());
  assert.ok(Buffer.compare(back, old) === 0, k); assert.ok(n <= most, `${k}: ${n}`);
  console.log(k, old.length, '→', n, Math.round(performance.now() - t) + ' ms');
}
console.log('patch OK');
