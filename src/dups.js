// Likeness of pictures (Doublons window): fingerprint of a small upright picture, score of two fingerprints, groups.
// No DOM here (tests/dups.test.mjs).

// A fingerprint, one Uint8Array of FP_LEN bytes: 16×16 luminance, 4×4 Cb and Cr, then a 64-bit hash (DCT signs).
export const FP_SIDE = 64, FP_LEN = 256 + 32 + 8;
const N = 32, COS = Array.from({ length: 9 }, (_, u) => Float32Array.from({ length: N }, (_, x) => Math.cos((2 * x + 1) * u * Math.PI / (2 * N))));

// rgba: FP_SIDE × FP_SIDE pixels (the whole picture squeezed in a square)
export function fingerprint(rgba) {
  const y32 = new Float32Array(N * N), g = new Float32Array(256), cb = new Float32Array(16), cr = new Float32Array(16);
  for (let y = 0; y < FP_SIDE; y++) for (let x = 0; x < FP_SIDE; x++) {
    const p = (y * FP_SIDE + x) * 4, r = rgba[p], gg = rgba[p + 1], b = rgba[p + 2], l = 0.299 * r + 0.587 * gg + 0.114 * b;
    y32[(y >> 1) * N + (x >> 1)] += l / 4; g[(y >> 2) * 16 + (x >> 2)] += l / 16;
    const c = (y >> 4) * 4 + (x >> 4); cb[c] += (128 + 0.564 * (b - l)) / 256; cr[c] += (128 + 0.713 * (r - l)) / 256;
  }
  const d = new Uint8Array(FP_LEN);
  for (let i = 0; i < 256; i++) d[i] = Math.round(g[i]);
  for (let i = 0; i < 16; i++) { d[256 + i] = Math.round(cb[i]); d[272 + i] = Math.round(cr[i]); }
  // Low frequencies 0…8 × 0…8 but the mean: 64 kept, one bit each = above the median
  const rows = new Float32Array(9 * N), co = [];
  for (let u = 0; u < 9; u++) for (let y = 0; y < N; y++) { let s = 0; for (let x = 0; x < N; x++) s += y32[y * N + x] * COS[u][x]; rows[u * N + y] = s; }
  for (let u = 0; u < 9; u++) for (let v = 0; v < 9; v++) if (u + v && u + v < 11) { let s = 0; for (let y = 0; y < N; y++) s += rows[u * N + y] * COS[v][y]; co.push(s); }
  const k = co.slice(0, 64), med = [...k].sort((a, b) => a - b)[32];
  k.forEach((c, i) => { if (c > med) d[288 + (i >> 3)] |= 1 << (i & 7); });
  return d;
}
const bits = (n) => { n -= (n >>> 1) & 0x55555555; n = (n & 0x33333333) + ((n >>> 2) & 0x33333333); return Math.imul((n + (n >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };
const word = (d, o) => d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24;
export const hashDist = (a, b) => bits(word(a, 288) ^ word(b, 288)) + bits(word(a, 292) ^ word(b, 292));

// Likeness 0…1: shapes (what the two luminances share), less the differences of colour and brightness.
export function likeness(a, b) {
  let sa = 0, sb = 0; for (let i = 0; i < 256; i++) { sa += a[i]; sb += b[i]; }
  const ma = sa / 256, mb = sb / 256; let va = 0, vb = 0, e = 0, c = 0;
  for (let i = 0; i < 256; i++) { const x = a[i] - ma, y = b[i] - mb; va += x * x; vb += y * y; e += (x - y) * (x - y); }
  for (let i = 256; i < 288; i++) c += Math.abs(a[i] - b[i]);
  return Math.max(0, 1 - e / (va + vb + 256 * 40) - 2 * c / 32 / 255 - 0.4 * Math.abs(ma - mb) / 255);
}

// Every pair alike enough: [i, j, score]. fps: fingerprints (null = none); same(i, j) = may be compared; min = lowest score.
// Works by slices of time: pause() between them (false = stop), told(part done).
const HASH_MAX = 20;
export async function alikePairs(fps, { same = () => true, min = 0.8, pause = async () => true, told = () => {} } = {}) {
  const n = fps.length, h1 = new Int32Array(n), h2 = new Int32Array(n), at = [], out = [];
  fps.forEach((d, i) => { if (d) { h1[at.length] = word(d, 288); h2[at.length] = word(d, 292); at.push(i); } });
  let t = Date.now();
  for (let a = 1; a < at.length; a++) {
    const x = h1[a], y = h2[a], i = at[a];
    for (let b = 0; b < a; b++) {
      if (bits(x ^ h1[b]) + bits(y ^ h2[b]) > HASH_MAX) continue;
      const j = at[b]; if (!same(i, j)) continue;
      const s = likeness(fps[i], fps[j]); if (s >= min) out.push([j, i, s]);
    }
    if (!(a & 63) && Date.now() - t > 40) { told((a / at.length) ** 2); if (!await pause()) return null; t = Date.now(); }
  }
  return out;
}

// Groups: the best photo left (order = indices, best first) takes every photo left that looks like it.
// ok(i, j, s) = this pair counts. → [[best, [photo, score], …]]
export function groupPairs(pairs, order, ok) {
  const near = new Map(), add = (a, b, s) => { const l = near.get(a); if (l) l.push([b, s]); else near.set(a, [[b, s]]); };
  for (const [i, j, s] of pairs) if (ok(i, j, s)) { add(i, j, s); add(j, i, s); }
  const used = new Set(), out = [];
  for (const i of order) {
    if (used.has(i) || !near.has(i)) continue;
    const l = near.get(i).filter(([j]) => !used.has(j)); if (!l.length) continue;
    used.add(i); for (const [j] of l) used.add(j);
    out.push([i, ...l.sort((a, b) => b[1] - a[1])]);
  }
  return out;
}

// The picture itself in a JPEG, its metadata left out: [from, to], null when not found.
export function jpegPicture(u8) {
  if (u8[0] !== 0xff || u8[1] !== 0xd8) return null;
  for (let p = 2; p + 4 <= u8.length && u8[p] === 0xff;) {
    const m = u8[p + 1]; if (m === 0xff) { p++; continue; }
    if (m === 0xda) {
      for (let q = p; (q = u8.indexOf(0xff, q)) >= 0 && q + 1 < u8.length; q++) if (u8[q + 1] === 0xd9) return [p, q + 2];
      return [p, u8.length];
    }
    p += 2 + (u8[p + 2] << 8 | u8[p + 3]);
  }
  return null;
}
// The pictures and sound of an MP4 / MOV (largest 'mdat' box): [from, to]; read(position, length) → Uint8Array
export async function mdatRange(size, read) {
  let best = null;
  for (let p = 0; p + 8 <= size;) {
    const u8 = await read(p, 16), v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let n = v.getUint32(0), head = 8;
    if (n === 1 && u8.length >= 16) { n = Number(v.getBigUint64(8)); head = 16; } else if (n === 0) n = size - p;
    if (n < head) break;
    if (String.fromCharCode(...u8.subarray(4, 8)) === 'mdat' && (!best || n > best[1] - best[0])) best = [p + head, Math.min(size, p + n)];
    p += n;
  }
  return best;
}
