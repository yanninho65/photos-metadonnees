// Likeness of pictures (Doublons window): fingerprint of a small upright picture, score of two fingerprints, groups.
// A pair goes through filters, cheapest first: hash → shapes at the same place → edges8() → framing() (shift, crop) → fit() (score).
// No DOM here (tests/dups.test.mjs).

// A fingerprint, one Uint8Array of FP_LEN bytes: 16×16 luminance, 4×4 Cb and Cr, a 64-bit hash (DCT signs), then
// 32×32 luminance with its contrast stretched (dark and pale photos keep their shapes).
export const FP_SIDE = 64, FP_LEN = 256 + 32 + 8 + 1024;
const DET = 296, N = 32, COS = Array.from({ length: 9 }, (_, u) => Float32Array.from({ length: N }, (_, x) => Math.cos((2 * x + 1) * u * Math.PI / (2 * N))));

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
  let lo = 255, hi = 0; for (const v of y32) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let i = 0, k = 255 / Math.max(8, hi - lo); i < 1024; i++) d[DET + i] = Math.round((y32[i] - lo) * k);
  return d;
}
const bits = (n) => { n -= (n >>> 1) & 0x55555555; n = (n & 0x33333333) + ((n >>> 2) & 0x33333333); return Math.imul((n + (n >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };
const word = (d, o) => d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24;
export const hashDist = (a, b) => bits(word(a, 288) ^ word(b, 288)) + bits(word(a, 292) ^ word(b, 292));

// Differences of colour and of brightness, 0…1 each
function tint(a, b) { let c = 0; for (let i = 256; i < 288; i++) c += Math.abs(a[i] - b[i]); return c / 32 / 255; }
function glow(a, b) { let s = 0; for (let i = 0; i < 256; i++) s += a[i] - b[i]; return Math.abs(s) / 256 / 255; }
// Likeness 0…1 of two pictures as they are, point by point: shapes (what the two luminances share), less those differences.
export function likeness(a, b) {
  let sa = 0, sb = 0; for (let i = 0; i < 256; i++) { sa += a[i]; sb += b[i]; }
  const ma = sa / 256, mb = sb / 256; let va = 0, vb = 0, e = 0;
  for (let i = 0; i < 256; i++) { const x = a[i] - ma, y = b[i] - mb; va += x * x; vb += y * y; e += (x - y) * (x - y); }
  return Math.max(0, 1 - e / (va + vb + 256 * 40) - 2 * tint(a, b) - 0.4 * Math.abs(ma - mb) / 255);
}

// What the comparison needs of a fingerprint, kept for the photos met last (d → { l, g: 16×16 and its slopes, L, G: 32×32, c: reduced })
const S = 16, F = 32, VIEWS = 3000;
let views = new Map();
function slopes(s, w, h) {
  const x = new Float32Array(w * h), y = new Float32Array(w * h), n = new Float64Array((w + 1) * (h + 1)); // n: sums of the squares
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const p = j * w + i; x[p] = s[p + 1] - s[p - 1]; y[p] = s[p + w] - s[p - w]; }
  for (let j = 0; j < h; j++) for (let i = 0, r = 0; i < w; i++) { const p = j * w + i; r += x[p] * x[p] + y[p] * y[p]; n[(j + 1) * (w + 1) + i + 1] = n[j * (w + 1) + i + 1] + r; }
  return { x, y, n, w, h };
}
function viewOf(d) {
  let v = views.get(d); if (v) return v;
  if (views.size >= VIEWS) views = new Map();
  const L = Float32Array.from(d.subarray(DET, DET + F * F)), l = new Float32Array(S * S);
  for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) l[(y >> 1) * S + (x >> 1)] += L[y * F + x] / 4;
  views.set(d, v = { l, g: slopes(l, S, S), L, G: null, c: new Map() }); return v;
}
function reduced(v, w, h) {
  if (w === S && h === S) return v.g;
  let g = v.c.get(w * 32 + h); if (g) return g;
  const o = new Float32Array(w * h), at = (i, n) => Math.max(0, Math.min(S - 1.001, (i + 0.5) * S / n - 0.5));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = at(x, w), fy = at(y, h), x0 = fx | 0, y0 = fy | 0, a = fx - x0, b = fy - y0, p = y0 * S + x0;
    o[y * w + x] = (v.l[p] * (1 - a) + v.l[p + 1] * a) * (1 - b) + (v.l[p + S] * (1 - a) + v.l[p + S + 1] * a) * b;
  }
  v.c.set(w * 32 + h, g = slopes(o, w, h)); return g;
}
// Slopes of Q put at (dx, dy) in P: −1…1
function at(P, Q, dx, dy) {
  const x0 = Math.max(1, dx + 1), x1 = Math.min(P.w - 1, dx + Q.w - 1), y0 = Math.max(1, dy + 1), y1 = Math.min(P.h - 1, dy + Q.h - 1);
  const px = P.x, py = P.y, qx = Q.x, qy = Q.y; let s = 0;
  for (let y = y0; y < y1; y++) for (let p = y * P.w + x0, q = (y - dy) * Q.w + x0 - dx, e = y * P.w + x1; p < e; p++, q++) s += px[p] * qx[q] + py[p] * qy[q];
  const sq = (G, a, b, c, d) => { const w = G.w + 1; return G.n[d * w + c] - G.n[b * w + c] - G.n[d * w + a] + G.n[b * w + a]; };
  return s / Math.sqrt(sq(P, x0, y0, x1, y1) * sq(Q, x0 - dx, y0 - dy, x1 - dx, y1 - dy) + 1);
}
// Where one picture stands in the other: { s: likeness there, swap: b holds a, w, h, x, y: part of the larger one }. r: width / height of each.
const ZOOMS = [1, 0.9, 0.8];
function framing(A, B, ra, rb) {
  const best = { s: 0, swap: false, w: 1, h: 1, x: 0, y: 0 }, same = Math.abs(ra / rb - 1) < 0.03;
  for (const z of ZOOMS) for (let k = z === 1 && same ? 1 : 0; k < 2; k++) {
    if (z < 1 && (best.s < 0.25 || best.s > 0.97)) return best;
    const swap = k === 0, P = swap ? B : A, Q = swap ? A : B, r = swap ? ra / rb : rb / ra;
    const w = Math.max(6, Math.round(S * z * (same ? 1 : Math.min(1, r)))), h = Math.max(6, Math.round(S * z * (same ? 1 : Math.min(1, 1 / r)))), g = reduced(Q, w, h);
    const mx = w === S ? 2 : 0, my = h === S ? 2 : 0;
    for (let y = -my; y <= S - h + my; y++) for (let x = -mx; x <= S - w + mx; x++) {
      const s = at(P.g, g, x, y); if (s > best.s) { best.s = s; best.swap = swap; best.w = w / S; best.h = h / S; best.x = x / S; best.y = y / S; }
    }
  }
  return best;
}
// The framing made exact (shift, zoom, slight turn: least squares), then the slopes compared block by block: the best
// 7 blocks out of 10 count, so that a person who moved does not hide the same scene. → { s: −1…1, part: shared part of the pictures }
const warp = new Float32Array(F * F), sums = new Float64Array(64);
function fit(A, B, f, steps, low = -1) { // low: given up when the pictures share less than that after two steps
  const P = (f.swap ? B : A).L, q = f.swap ? A : B, Q = q.L, G = q.G || (q.G = slopes(Q, F, F));
  let tx = f.x + f.w / 2, ty = f.y + f.h / 2, c = 1, r = 0; const m = new Float64Array(14);
  for (let step = 0; ; step++) {
    let n = 0, mi = 0, mq = 0, ii = 0, qq = 0, iq = 0;
    for (let y = 0, k = 0; y < F; y++) for (let x = 0; x < F; x++, k++) {
      const u = ((x + 0.5) / F - 0.5) * f.w, v = ((y + 0.5) / F - 0.5) * f.h;
      let X = (tx + u * c - v * r) * F - 0.5, Y = (ty + u * r + v * c) * F - 0.5;
      if (X < -0.5 || Y < -0.5 || X > F - 0.5 || Y > F - 0.5) { warp[k] = NaN; continue; }
      X = X < 0 ? 0 : X > F - 1.001 ? F - 1.001 : X; Y = Y < 0 ? 0 : Y > F - 1.001 ? F - 1.001 : Y;
      const x0 = X | 0, y0 = Y | 0, a = X - x0, b = Y - y0, p = y0 * F + x0, w = (P[p] * (1 - a) + P[p + 1] * a) * (1 - b) + (P[p + F] * (1 - a) + P[p + F + 1] * a) * b;
      warp[k] = w; n++; mi += w; mq += Q[k]; ii += w * w; qq += Q[k] * Q[k]; iq += w * Q[k];
    }
    if (n < 450) return { s: 0, part: 0 };
    if (step >= steps) break;
    mi /= n; mq /= n; const vi = Math.max(1, ii / n - mi * mi), vq = Math.max(1, qq / n - mq * mq), gain = Math.sqrt(vi / vq);
    if (step === 2 && iq / n - mi * mq < low * Math.sqrt(vi * vq)) return { s: 0, part: 0 };
    m.fill(0);
    for (let y = 1; y < F - 1; y++) for (let x = 1; x < F - 1; x++) {
      const k = y * F + x, gx = (warp[k + 1] - warp[k - 1]) * F / 2, gy = (warp[k + F] - warp[k - F]) * F / 2, e = (Q[k] - mq) * gain - (warp[k] - mi); if (!(gx + gy + e < 1e9)) continue;
      // slopes of the warped picture → along the axes of the larger one
      const X = gx / f.w, Y = gy / f.h, u = ((x + 0.5) / F - 0.5) * f.w, v = ((y + 0.5) / F - 0.5) * f.h, z = X * u + Y * v, t = Y * u - X * v;
      m[0] += X * X; m[1] += X * Y; m[2] += X * z; m[3] += X * t; m[4] += Y * Y; m[5] += Y * z; m[6] += Y * t; m[7] += z * z; m[8] += z * t; m[9] += t * t;
      m[10] += X * e; m[11] += Y * e; m[12] += z * e; m[13] += t * e;
    }
    const d = solve4(m); if (!d) break;
    const cap = (v, l) => Math.max(-l, Math.min(l, v)); tx += cap(d[0], 0.06); ty += cap(d[1], 0.06); c += cap(d[2], 0.06); r += cap(d[3], 0.04);
    if (!(c > 0.75 && c < 1.3 && Math.abs(r) < 0.15)) return { s: 0, part: 0 };
    if (Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]) + Math.abs(d[3]) < 0.004) steps = step + 1;
  }
  sums.fill(0); let all = 0;
  for (let y = 1; y < F - 1; y++) for (let x = 1; x < F - 1; x++) {
    const p = y * F + x, gx = warp[p + 1] - warp[p - 1], gy = warp[p + F] - warp[p - F]; if (!(gx + gy < 1e9)) continue;
    const k = ((y >> 3) * 4 + (x >> 3)) * 4, hx = G.x[p], hy = G.y[p];
    sums[k] += gx * hx + gy * hy; sums[k + 1] += gx * gx + gy * gy; sums[k + 2] += hx * hx + hy * hy; sums[k + 3]++; all++;
  }
  const l = []; let pq = 0, pp = 0, qq = 0;
  for (let k = 0; k < 64; k += 4) { const n = sums[k + 3]; pq += sums[k]; pp += sums[k + 1]; qq += sums[k + 2]; if (n > 20) l.push(sums[k] / Math.sqrt((sums[k + 1] + n * 40) * (sums[k + 2] + n * 40))); }
  l.sort((x, y) => y - x); const n = Math.ceil(l.length * 0.7); let s = 0; for (let i = 0; i < n; i++) s += l[i] / n;
  return { s: Math.max(s, pq / Math.sqrt((pp + 9000) * (qq + 9000)) - 0.08), part: Math.min(1, f.w * f.h * c * c) * all / 900 };
}
// Symmetric 4×4 system, upper half then right side in m; null = no answer
function solve4(m) {
  const a = [[m[0], m[1], m[2], m[3], m[10]], [m[1], m[4], m[5], m[6], m[11]], [m[2], m[5], m[7], m[8], m[12]], [m[3], m[6], m[8], m[9], m[13]]];
  for (let i = 0; i < 4; i++) {
    if (!(a[i][i] > 1e-6)) return null;
    for (let j = i + 1; j < 4; j++) { const k = a[j][i] / a[i][i]; for (let c = i; c < 5; c++) a[j][c] -= k * a[i][c]; }
  }
  const x = [0, 0, 0, 0]; for (let i = 3; i >= 0; i--) { let v = a[i][4]; for (let c = i + 1; c < 4; c++) v -= a[i][c] * x[c]; x[i] = v / a[i][i]; }
  return x;
}

// Score 0…1 of a pair, the framing found first. o: { ra, rb: width / height, gap: seconds between the two photos }; 0 = not alike.
// 1 = the same picture; < 0.94 a part, a retouch or a movement; < 0.7 does not count.
const HOLDS = 0.58, GAP = 15, STAIRS = [[0.5, 0.5], [0.62, 0.7], [0.75, 0.85], [0.9, 0.95], [1, 1]];
export function score(a, b, { ra = 1, rb = 1, gap = Infinity } = {}) {
  if ((word(a, 288) - word(b, 288) || word(a, 292) - word(b, 292)) > 0) { [a, b] = [b, a]; [ra, rb] = [rb, ra]; } // the same answer both ways
  const raw = likeness(a, b); if (raw === 1) return 1;
  const A = viewOf(a), B = viewOf(b), close = gap <= GAP, same = Math.abs(ra / rb - 1) < 0.03;
  let r = null;
  if (raw > 0.85 && same) r = fit(A, B, { swap: false, w: 1, h: 1, x: 0, y: 0 }, 0); // in place already
  if (!r || r.s < 0.85) { const f = framing(A, B, ra, rb); if (f.s >= (close ? 0.3 : HOLDS)) { const q = fit(A, B, f, 6, close ? -1 : 0.65); if (!r || q.s > r.s) r = q; } }
  if (!r) return 0;
  const s = Math.min(1, r.s + (close && r.s > 0.45 && r.s < 0.85 ? Math.min(0.85 - r.s, 0.1 * (1 - gap / GAP / 2)) : 0)); // taken at the same moment
  let i = 1; while (i < STAIRS.length - 1 && s > STAIRS[i][0]) i++;
  const [x0, y0] = STAIRS[i - 1], [x1, y1] = STAIRS[i], p = s < x0 ? s : y0 + (y1 - y0) * (s - x0) / (x1 - x0);
  const far = p - Math.min(0.1, 1.5 * tint(a, b) + 0.3 * glow(a, b)) - 0.15 * (1 - r.part);
  return Math.max(0, s >= 0.75 ? Math.max(far, raw) : far);
}

const HASH_MAX = 20, HASH_COPY = 4, SHAPE_MIN = 0.55, EDGE_MIN = 0.5, NEXT = 30;
// Slopes of two 8×8 pictures (128 numbers each, from a and b in e): alike enough, one cell of shift allowed?
const SHIFTS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
function edges8(e, a, b) {
  for (const [dx, dy] of SHIFTS) {
    let s = 0, p2 = 1, q2 = 1;
    for (let y = Math.max(0, dy), y1 = Math.min(8, 8 + dy); y < y1; y++) for (let x = Math.max(0, dx), x1 = Math.min(8, 8 + dx), p = a + y * 8 + x, q = b + (y - dy) * 8 + x - dx; x < x1; x++, p++, q++) {
      const u = e[p], v = e[q], U = e[p + 64], V = e[q + 64]; s += u * v + U * V; p2 += u * u + U * U; q2 += v * v + V * V;
    }
    if (s > 0 && s * s >= EDGE_MIN * EDGE_MIN * p2 * q2) return true;
  }
  return false;
}

// Comparison of M photos, done by pieces, here or in workers (src/worker-dups.js). set (plain data): { fps: fingerprints one
// after the other, ratio, time, dur (see alikePairs; NaN = unknown, dur: NaN = a photo), min, look, last } → run([kind, from, to]) → pairs
export function matcher({ fps, ratio, time, dur, min, look, last }) {
  const M = fps.length / FP_LEN, of = Array.from({ length: M }, (_, k) => fps.subarray(k * FP_LEN, (k + 1) * FP_LEN));
  const h1 = Int32Array.from(of, d => word(d, 288)), h2 = Int32Array.from(of, d => word(d, 292));
  // Shapes: 8×8 luminance less its mean, largest 127 → product of two = their correlation; edge: its slopes
  const shape = new Int8Array(M * 64), unit = new Float32Array(M), edge = new Int16Array(M * 128), v = new Float32Array(64);
  for (let k = 0; k < M; k++) {
    const d = of[k]; let m = 0, q = 0, hi = 1; v.fill(0);
    for (let p = 0; p < 1024; p++) v[(p >> 7) * 8 + ((p & 31) >> 2)] += d[DET + p] / 16;
    for (let p = 0; p < 64; p++) { m += v[p] / 64; if ((p & 7) < 7) edge[k * 128 + p] = v[p + 1] - v[p]; if (p < 56) edge[k * 128 + 64 + p] = v[p + 8] - v[p]; }
    for (let p = 0; p < 64; p++) { v[p] -= m; hi = Math.max(hi, Math.abs(v[p])); }
    for (let p = 0; p < 64; p++) { const x = Math.round(v[p] * 127 / hi); shape[k * 64 + p] = x; q += x * x; }
    unit[k] = 1 / Math.sqrt(q || 1);
  }
  // Photos of the same moment: within GAP seconds and NEXT photos
  const by = Array.from(of.keys()).filter(k => time[k] >= 0).sort((a, b) => time[a] - time[b]), rank = new Int32Array(M); by.forEach((k, r) => { rank[k] = r; });
  const gap = (a, b) => Math.abs(time[a] - time[b]), near = (a, b) => gap(a, b) <= GAP && Math.abs(rank[a] - rank[b]) <= NEXT;
  const first = M - Math.min(last, M), vid = (k) => dur[k] >= 0;
  const same = (a, b) => vid(a) === vid(b) && (!vid(a) || Math.abs(dur[a] - dur[b]) <= Math.max(1, 0.03 * Math.max(dur[a], dur[b])));
  const put = (out, a, b) => { // a > b
    if (!same(a, b)) return;
    const raw = likeness(of[a], of[b]), s = raw === 1 ? 1 : score(of[a], of[b], { ra: ratio[a] || 1, rb: ratio[b] || 1, gap: near(a, b) ? gap(a, b) : Infinity });
    if (s >= min || raw >= look) out.push([b, a, s, raw]);
  };
  return ([kind, from, to]) => {
    const out = [];
    if (kind === 'near') for (let p = from; p < to; p++) for (let q = p + 1; q < M && q <= p + NEXT && q < by.length && gap(by[p], by[q]) <= GAP; q++) {
      const a = Math.max(by[p], by[q]); if (a >= first) put(out, a, Math.min(by[p], by[q]));
    } else for (let a = Math.max(from, first); a < to; a++) {
      const x = h1[a], y = h2[a], A = a * 64, need = SHAPE_MIN / unit[a];
      for (let b = 0; b < a; b++) {
        const h = bits(x ^ h1[b]) + bits(y ^ h2[b]); if (h > HASH_MAX) continue;
        if (h > HASH_COPY) {
          let c = 0; for (let p = 0, B = b * 64; p < 64; p++) c += shape[A + p] * shape[B + p];
          if (c * unit[b] < need || !edges8(edge, a * 128, b * 128)) continue;
        }
        if (!near(a, b)) put(out, a, b);
      }
    }
    return out;
  };
}

// Every pair alike enough: [i, j, score, likeness as they are], i < j. fps: fingerprints (null = none); min = lowest score;
// ratio[i] = width / height, time[i] = seconds (photos taken within GAP seconds skip the filters), dur[i] = seconds of a video
// (compared with videos as long only); look: pairs at least that alike as they are come too;
// last: only the pairs of the last ones. engines(set) → [run, …] = workers (none: done here).
// Works by pieces: pause() between them (false = stop), told(part done).
export async function alikePairs(fps, { min = 0.8, look = 2, ratio = [], time = [], dur = [], last = Infinity, engines = null, pause = async () => true, told = () => {} } = {}) {
  const at = []; fps.forEach((d, i) => { if (d) at.push(i); });
  const M = at.length, all = new Uint8Array(M * FP_LEN); at.forEach((i, k) => all.set(fps[i], k * FP_LEN));
  const num = (l) => Float64Array.from(at, i => l[i] == null ? NaN : l[i]), set = { fps: all, ratio: num(ratio), time: num(time), dur: num(dur), min, look, last: Math.min(last, M) };
  const own = engines && await engines(set), runs = own && own.length ? own : [matcher(set)], big = own && own.length ? 4e6 : 4e5;
  const tasks = [], first = M - set.last; let sum = 0, done = 0, t = Date.now(), go = true;
  const add = (task, cost) => { tasks.push([task, cost]); sum += cost; };
  if (set.time.some(x => x >= 0)) for (let a = 0, n = own && own.length ? 400 : 8; a < M; a += n) add(['near', a, Math.min(M, a + n)], n * 2000);
  for (let a = Math.max(1, first); a < M;) { const b = Math.min(M, Math.ceil(Math.sqrt(a * a + 2 * big))); add(['all', a, b], (b * b - a * a) / 2); a = b; }
  const out = [], lane = async (run) => {
    while (go && tasks.length) {
      const [task, cost] = tasks.shift(); for (const [b, a, s, raw] of await run(task)) out.push([at[b], at[a], s, raw]);
      done += cost; if (own || Date.now() - t > 40) { told(done / sum); if (!await pause()) go = false; t = Date.now(); }
    }
  };
  try { await Promise.all(runs.map(lane)); } finally { views = new Map(); }
  return !go ? null : out.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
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
