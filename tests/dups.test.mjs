// Doublons: fingerprints, likeness, pairs, groups, picture bytes (src/dups.js)
import assert from 'node:assert/strict';
import { FP_SIDE, FP_LEN, fingerprint, likeness, score, hashDist, matcher, alikePairs, groupPairs, jpegPicture, mdatRange } from '../src/dups.js';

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
// Framing: a shift, a crop or a dark picture stay alike, other photos do not, dark ones neither
const detail = (id, o = {}) => { // many small spots, seen through a window of the scene: o.x, o.y, o.z (size), o.dark
  seed = id * 104729 + 3; const spots = Array.from({ length: 60 }, () => [rnd() * 64, rnd() * 64, 2 + rnd() * 7, rnd() * 255]), z = o.z || 1, d = new Uint8ClampedArray(FP_SIDE * FP_SIDE * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    let c = 110; const X = (o.x || 0) + x * z, Y = (o.y || 0) + y * z; for (const [sx, sy, r, v] of spots) c += (v - c) * Math.exp(-((X - sx) ** 2 + (Y - sy) ** 2) / (r * r));
    d.fill(Math.round(c * (o.dark || 1)), (y * 64 + x) * 4, (y * 64 + x) * 4 + 3); d[(y * 64 + x) * 4 + 3] = 255;
  }
  return fingerprint(d);
};
for (let id = 1; id < 12; id++) {
  const p = detail(id), q = detail(id + 20), d = detail(id, { dark: 0.15 }), e = detail(id + 20, { dark: 0.15 });
  assert.ok(score(p, detail(id, { x: 3 })) >= 0.85, 'shift'); assert.ok(score(p, detail(id, { x: 6, y: 6, z: 0.8 })) >= 0.75, 'crop'); assert.ok(score(p, detail(id, { x: 6, y: 6, z: 0.8 })) < 0.94, 'a crop is not a copy');
  assert.ok(score(d, detail(id, { x: 3, dark: 0.15 })) >= 0.85, 'dark, shift'); assert.ok(score(p, q) < 0.6, 'others'); assert.equal(score(p, detail(id, { x: 3 })), score(detail(id, { x: 3 }), p), 'both ways'); assert.ok(score(d, e) < 0.6, 'dark, others'); assert.ok(score(p, q, { gap: 1 }) < 0.7, 'others, same moment');
}
const flat = fingerprint(new Uint8ClampedArray(64 * 64 * 4).fill(255)), dark = fingerprint(new Uint8ClampedArray(64 * 64 * 4));
assert.ok(likeness(flat, dark) < 0.7, 'white is not black');

const fps = [a, picture(2), null, picture(1, { noise: 12 }), picture(3), picture(2, { noise: 8 }), a];
const pairs = await alikePairs(fps, { min: 0.9 });
assert.deepEqual(pairs.map(p => p.slice(0, 2).join('-')).sort(), ['0-3', '0-6', '1-5', '3-6']);
assert.deepEqual((await alikePairs(fps, { min: 0.9, dur: [5, , , 9, , , 9] })).length, 2, 'videos of the same length only, apart from the photos');
// The same by pieces in engines, only the last ones, those that look the same whatever the lowest score
const split = await alikePairs(fps, { min: 0.9, engines: async (set) => [matcher(structuredClone(set)), matcher(structuredClone(set))] }); assert.deepEqual(split, pairs);
assert.deepEqual((await alikePairs(fps, { min: 0.9, last: 1 })).map(p => p.slice(0, 2).join('-')), ['0-6', '3-6']);
assert.deepEqual((await alikePairs(fps, { min: 1.1, look: 0.985 })).filter(p => p[3] === 1).map(p => p.slice(0, 2).join('-')), ['0-6']);
assert.equal(await alikePairs(fps, { pause: async () => false, engines: async (set) => [matcher(set)] }), null, 'stopped');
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
