// Doublons: fingerprints, likeness, pairs, groups, picture bytes (src/dups.js)
import assert from 'node:assert/strict';
import { FP_SIDE, FP_LEN, fingerprint, likeness, hashDist, alikePairs, groupPairs, jpegPicture, mdatRange } from '../src/dups.js';

let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// A picture made of soft spots; o: { shift, noise, light }
function picture(id, o = {}) {
  seed = id * 7919 + 1; const spots = Array.from({ length: 9 }, () => [rnd() * 64, rnd() * 64, 6 + rnd() * 14, rnd() * 255, rnd() * 255, rnd() * 255]);
  const d = new Uint8ClampedArray(FP_SIDE * FP_SIDE * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    let c = [90, 90, 90];
    for (const [sx, sy, r, ...rgb] of spots) { const w = Math.exp(-((x + (o.shift || 0) - sx) ** 2 + (y - sy) ** 2) / (r * r)); c = c.map((v, i) => v + (rgb[i] - v) * w); }
    c.forEach((v, i) => { d[(y * 64 + x) * 4 + i] = v * (o.light || 1) + (o.noise ? (rnd() - 0.5) * o.noise : 0); }); d[(y * 64 + x) * 4 + 3] = 255;
  }
  return fingerprint(d);
}
const a = picture(1);
assert.equal(a.length, FP_LEN);
assert.equal(likeness(a, picture(1)), 1); assert.equal(hashDist(a, picture(1)), 0);
assert.ok(likeness(a, picture(1, { noise: 12 })) > 0.94, 'recompressed');
assert.ok(likeness(a, picture(1, { shift: 2 })) > 0.7, 'burst');
assert.ok(likeness(a, picture(2)) < 0.7, 'another photo');
const flat = fingerprint(new Uint8ClampedArray(64 * 64 * 4).fill(255)), dark = fingerprint(new Uint8ClampedArray(64 * 64 * 4));
assert.ok(likeness(flat, dark) < 0.7, 'white is not black');

const fps = [a, picture(2), null, picture(1, { noise: 12 }), picture(3), picture(2, { noise: 8 }), a];
const pairs = await alikePairs(fps, { min: 0.9 });
assert.deepEqual(pairs.map(p => p.slice(0, 2).join('-')).sort(), ['0-3', '0-6', '1-5', '3-6']);
assert.deepEqual((await alikePairs(fps, { min: 0.9, same: (i, j) => i !== 0 && j !== 0 })).length, 2);
const groups = groupPairs(pairs, [3, 0, 6, 5, 1], () => true).map(g => [g[0], ...g.slice(1).map(x => x[0]).sort()]);
assert.deepEqual(groups, [[3, 0, 6], [5, 1]]);
assert.deepEqual(groupPairs(pairs, [3, 0, 6, 5, 1], (i, j) => !(i === 0 && j === 3)).map(g => g[0]), [3, 0 , 5].filter(x => x !== 0), 'a pair put aside');

// 20,000 photos: a few seconds at most
const many = Array.from({ length: 20000 }, (_, i) => { const d = new Uint8Array(FP_LEN); for (let k = 0; k < FP_LEN; k++) d[k] = rnd() * 256; return d; });
const t = Date.now(); await alikePairs(many, { min: 0.7 }); const ms = Date.now() - t; console.log(`20,000 photos compared in ${ms} ms`); assert.ok(ms < 15000);

const jpg = (meta) => Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 2 + meta.length, ...meta, 0xff, 0xda, 0, 2, 1, 2, 0xff, 0, 3, 0xff, 0xd9, 9, 9]);
const cut = (u) => [...u.subarray(...jpegPicture(u))].join();
assert.equal(cut(jpg([1, 2, 3])), cut(jpg([0xff, 0xda, 5, 6, 7, 8]))); assert.equal(jpegPicture(new Uint8Array(9)), null);
const box = (n, type, ...b) => [0, 0, 0, n, ...[...type].map(c => c.charCodeAt(0)), ...b], mp4 = Uint8Array.from([...box(10, 'ftyp', 1, 1), ...box(12, 'mdat', 1, 2, 3, 4), ...box(8, 'moov')]);
assert.deepEqual(await mdatRange(mp4.length, async (p, n) => mp4.slice(p, p + n)), [18, 22]);
console.log('dups OK');
