// Camcorder videos (AVCHD: .mts, .m2ts): what they tell (date, zone, camera, position) and their conversion to MP4 without
// encoding again: every picture and every sound frame is copied as it is, only the container changes. Read and written by
// pieces (no large file in memory). Shared by the page, its ExifTool worker and the Node tests. MtsReader.kt = mtsMeta().
export const MTS_EXTS = ['mts', 'm2ts'];

const MAKES = { 0x0103: 'Panasonic', 0x0108: 'Sony', 0x1011: 'Canon', 0x1104: 'JVC' };
const VIDEO_TYPE = 0x1b;
const SOUND = { 0x81: 'ac3', 0x0f: 'aac' };
const OTHER = { 0x24: 'image HEVC', 0x02: 'image MPEG-2', 0xea: 'image VC-1', 0x80: 'son LPCM', 0x82: 'son DTS', 0x83: 'son TrueHD', 0x84: 'son E-AC-3', 0x85: 'son DTS-HD', 0x86: 'son DTS-HD', 0x03: 'son MPEG', 0x04: 'son MPEG', 0x11: 'son AAC (LATM)' };
const EXTRA = { 0x90: 'sous-titres', 0x91: 'menus', 0x92: 'sous-titres' };

const join = (l) => { if (l.length === 1) return l[0]; const o = new Uint8Array(l.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of l) { o.set(x, p); p += x.length; } return o; };
// Bytes of a Blob, by pieces
export async function* pieces(blob, size = 4 * 1048576) { for (let p = 0; p < blob.size; p += size) yield new Uint8Array(await blob.slice(p, p + size).arrayBuffer()); }

// ---- Transport stream → packets of each stream (PES)
class Demux {
  constructor(on) { this.on = on; this.rest = new Uint8Array(0); this.unit = 0; this.pmt = -1; this.streams = new Map(); this.cc = new Map(); this.lost = 0; this.extra = new Set(); }
  sniff(b) { // 192 bytes (4 of time stamp first) or 188
    for (const [n, at] of [[192, 4], [188, 0]]) for (let p = 0; p < n; p++) {
      let k = 0; while (k < 5 && p + k * n + at < b.length && b[p + k * n + at] === 0x47) k++;
      if (k >= 5 || (k >= 2 && p + k * n + at >= b.length)) { this.unit = n; this.at = at; return p; }
    }
    return -1;
  }
  push(chunk) {
    let b = this.rest.length ? join([this.rest, chunk]) : chunk, p = 0;
    if (!this.unit) { p = this.sniff(b); if (p < 0) { if (b.length > 65536) throw new Error('ce n\'est pas une vidéo de caméscope (AVCHD)'); this.rest = b; return; } }
    const n = this.unit, at = this.at;
    while (p + n <= b.length) {
      if (b[p + at] !== 0x47) { // damaged: the next place where packets follow each other
        this.lost++; let q = p + 1;
        while (q + 2 * n + at < b.length && !(b[q + at] === 0x47 && b[q + n + at] === 0x47 && b[q + 2 * n + at] === 0x47)) q++;
        if (q + 2 * n + at >= b.length) { p = q; break; }
        p = q; continue;
      }
      this.packet(b, p + at); p += n;
    }
    this.rest = b.slice(p);
  }
  packet(b, p) {
    const start = b[p + 1] & 0x40, pid = ((b[p + 1] & 0x1f) << 8) | b[p + 2], ctl = b[p + 3] >> 4 & 3, bad = b[p + 1] & 0x80;
    if (!(ctl & 1) || pid === 0x1fff) return;
    let q = p + 4; if (ctl & 2) q += 1 + b[q];
    const end = p + 188; if (q >= end) return;
    if (pid === 0 || pid === this.pmt) { if (start) this.table(b.subarray(q + 1 + b[q], end), pid); return; }
    const s = this.streams.get(pid); if (!s) return;
    const cc = b[p + 3] & 15, was = this.cc.get(pid);
    if (cc === was) return; // sent twice
    if (bad || (was != null && cc !== ((was + 1) & 15))) this.lost++;
    this.cc.set(pid, cc);
    if (start) { this.end(s); s.parts = []; }
    if (s.parts) s.parts.push(b.slice(q, end));
  }
  table(t, pid) {
    if (t.length < 12) return;
    const end = Math.min(t.length, 3 + (((t[1] & 15) << 8) | t[2]) - 4);
    if (pid === 0) { if (t[0] === 0) for (let i = 8; i + 4 <= end; i += 4) if ((t[i] << 8) | t[i + 1]) { this.pmt = ((t[i + 2] & 0x1f) << 8) | t[i + 3]; break; } return; }
    if (t[0] !== 2 || this.streams.size) return;
    for (let i = 12 + (((t[10] & 15) << 8) | t[11]); i + 5 <= end;) {
      const type = t[i], id = ((t[i + 1] & 0x1f) << 8) | t[i + 2]; i += 5 + (((t[i + 3] & 15) << 8) | t[i + 4]);
      const kind = type === VIDEO_TYPE ? 'h264' : SOUND[type];
      if (!kind && OTHER[type]) this.refused = OTHER[type];
      if (!kind && !OTHER[type]) this.extra.add(EXTRA[type] || 'données');
      if (kind && !(kind === 'h264' && [...this.streams.values()].some(s => s.kind === kind))) this.streams.set(id, { kind, id, parts: null });
    }
  }
  end(s) {
    if (!s.parts || !s.parts.length) return;
    const b = join(s.parts); s.parts = null;
    if (b.length < 9 || b[0] || b[1] || b[2] !== 1) { this.lost++; return; }
    const ts = (p) => (b[p] >> 1 & 7) * 1073741824 + (((b[p + 1] << 8 | b[p + 2]) >> 1) * 32768) + ((b[p + 3] << 8 | b[p + 4]) >> 1);
    const f = b[7] >> 6, pts = f & 2 ? ts(9) : null, dts = f === 3 ? ts(14) : pts;
    this.on(s, b.subarray(9 + b[8]), pts, dts);
  }
  flush() { for (const s of this.streams.values()) this.end(s); }
}

// ---- H.264
// Start of each unit after its start code, and its end: [[from, to], …]
function nals(b) {
  const out = []; let from = -1;
  for (let i = 2; i < b.length;) {
    if (b[i] > 1) { i += 3; continue; }
    if (b[i] === 1 && !b[i - 1] && !b[i - 2]) { if (from >= 0) out.push([from, i - 2]); from = i + 1; i += 3; } else i++;
  }
  if (from >= 0) out.push([from, b.length]);
  for (const n of out) while (n[1] > n[0] && !b[n[1] - 1]) n[1]--; // zeros between two units
  return out.filter(n => n[1] > n[0]);
}
function plain(b) { // without the 03 put after two zeros
  const o = new Uint8Array(b.length); let n = 0, z = 0;
  for (const x of b) { if (z >= 2 && x === 3) { z = 0; continue; } o[n++] = x; z = x ? 0 : z + 1; }
  return o.subarray(0, n);
}
// Messages of an SEI unit: [type, data]
function* messages(nal) {
  const b = plain(nal);
  for (let p = 1; p + 2 < b.length;) {
    let t = 0, n = 0; while (b[p] === 255) { t += 255; p++; } t += b[p++]; while (b[p] === 255) { n += 255; p++; } n += b[p++];
    yield [t, b.subarray(p, p + n)]; p += n;
  }
}
export function spsOf(nal) {
  const b = plain(nal); let p = 32;
  const u = (n) => { let v = 0; while (n--) { v = v * 2 + (b[p >> 3] >> (7 - (p & 7)) & 1); p++; } return v; };
  const ue = () => { let z = 0; while (!u(1)) if (++z > 32) throw new Error('SPS'); return 2 ** z - 1 + (z ? u(z) : 0); };
  const se = () => { const v = ue(); return v & 1 ? (v + 1) / 2 : -v / 2; };
  const o = { profile: b[1], compat: b[2], level: b[3], chroma: 1, luma8: 0, chroma8: 0, sar: [1, 1], colour: null };
  ue();
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128].includes(o.profile)) {
    o.chroma = ue(); if (o.chroma === 3) u(1); o.luma8 = ue(); o.chroma8 = ue(); u(1);
    if (u(1)) for (let i = 0; i < (o.chroma === 3 ? 12 : 8); i++) if (u(1)) { let last = 8, next = 8; for (let j = 0; j < (i < 6 ? 16 : 64); j++) { if (next) next = (last + se() + 256) % 256; last = next || last; } }
  }
  ue(); const poc = ue(); if (poc === 0) ue(); else if (poc === 1) { u(1); se(); se(); for (let n = ue(); n--;) se(); }
  ue(); u(1);
  const w = ue() + 1, hh = ue() + 1, frames = u(1); if (!frames) u(1); u(1);
  let l = 0, r = 0, t = 0, d = 0; if (u(1)) { l = ue(); r = ue(); t = ue(); d = ue(); }
  const cx = o.chroma === 1 || o.chroma === 2 ? 2 : 1, cy = (o.chroma === 1 ? 2 : 1) * (2 - frames);
  o.w = w * 16 - (l + r) * cx; o.h = hh * 16 * (2 - frames) - (t + d) * cy;
  if (u(1)) {
    if (u(1)) { const k = u(8); o.sar = k === 255 ? [u(16), u(16)] : [[1, 1], [1, 1], [12, 11], [10, 11], [16, 11], [40, 33], [24, 11], [20, 11], [32, 11], [80, 33], [18, 11], [15, 11], [64, 33], [160, 99], [4, 3], [3, 2], [2, 1]][k] || [1, 1]; }
    if (u(1)) u(1);
    if (u(1)) { u(3); const full = u(1); if (u(1)) o.colour = [u(8), u(8), u(8), full]; }
  }
  if (!o.sar[0] || !o.sar[1]) o.sar = [1, 1];
  return o;
}

// ---- What the camera wrote beside the pictures (« MDPM »: date, zone, brand, position), as ExifTool's H264 tags
const MDPM = [0x17, 0xee, 0x8c, 0x60, 0xf8, 0x4d, 0x11, 0xd9, 0x8c, 0xd6, 0x08, 0x00, 0x20, 0x0c, 0x9a, 0x66, 0x4d, 0x44, 0x50, 0x4d];
export function mdpmOf(d) {
  if (d.length < 21 || MDPM.some((x, i) => d[i] !== x)) return null;
  const t = new Map(); for (let i = 0, p = 21; i < d[20] && p + 5 <= d.length; i++, p += 5) t.set(d[p], d.subarray(p + 1, p + 5));
  const o = {}, a = t.get(0x18), b = t.get(0x19), x = (v) => v.toString(16).padStart(2, '0'), text = (...k) => String.fromCharCode(...k.flatMap(n => [...(t.get(n) || [])]).filter(c => c)).trim();
  if (a && b) {
    const day = `${x(a[1])}${x(a[2])}:${x(a[3])}:${x(b[0])}`, at = `${day} ${x(b[1])}:${x(b[2])}:${x(b[3])}`;
    if (/^(19|20)\d\d:(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(at)) {
      // Zone in half hours, summer time apart; all zero = not set on many cameras: no zone rather than a wrong one
      const z = a[0], half = (z >> 1 & 15) * 2 + (z & 1), m = (z & 0x20 ? -30 : 30) * half + (z & 0x40 ? 60 : 0), n = Math.abs(m);
      const zone = !(z & 0x7f) || (z & 0x80) || m < -720 || m > 840 ? '' : `${m < 0 ? '-' : '+'}${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
      o['Keys:CreationDate'] = at + zone;
    }
  }
  const e0 = t.get(0xe0), make = e0 && MAKES[e0[0] << 8 | e0[1]];
  if (make) { o['Keys:Make'] = make; const model = make === 'Sony' && text(0xe4, 0xe5, 0xe6); if (model && /^[\x20-\x7e]+$/.test(model)) o['Keys:Model'] = model; }
  const deg = (k) => { let v = 0; for (let i = 0; i < 3; i++) { const r = t.get(k + i); if (!r) return NaN; const q = r[2] << 8 | r[3]; if (!q) return i ? v : NaN; v += (r[0] << 8 | r[1]) / q / 60 ** i; } return v; };
  const la = deg(0xb2), lo = deg(0xb6), ns = text(0xb1), ew = text(0xb5);
  if (la <= 90 && lo <= 180 && (la || lo) && /^[NS]$/.test(ns) && /^[EW]$/.test(ew)) Object.assign(o, { 'GPS:GPSLatitude': la, 'GPS:GPSLatitudeRef': ns, 'GPS:GPSLongitude': lo, 'GPS:GPSLongitudeRef': ew });
  return o;
}

// Metadata of a camcorder video under the names of READ_TAGS, from its start (and its end: duration)
const HEAD = 4 * 1048576, TAIL = 2 * 1048576;
export async function mtsMeta(file) {
  const o = { 'File:FileType': 'M2TS' }; let first = null, last = null, sps = null, found = false;
  const see = (s, b, pts) => {
    if (s.kind !== 'h264') return;
    if (pts != null) { first = first == null ? pts : first; last = pts; }
    if (found && sps) return;
    for (const [f, t] of nals(b)) {
      const k = b[f] & 31;
      if (k === 7 && !sps) try { sps = spsOf(b.subarray(f, t)); } catch { /* the next one */ }
      if (k === 6 && !found) for (const [type, d] of messages(b.subarray(f, t))) if (type === 5) { const m = mdpmOf(d); if (m) { Object.assign(o, m); found = !!m['Keys:CreationDate']; } }
    }
  };
  try {
    const x = new Demux(see);
    for await (const c of pieces(file.slice(0, HEAD), 262144)) { x.push(c); if (found && sps) break; }
    x.flush(); const from = first;
    if (file.size && x.streams.size) { // the last picture; the stream list is known
      const y = new Demux(see); y.streams = new Map([...x.streams].map(([k, s]) => [k, { ...s, parts: null }])); y.pmt = -1; last = null;
      for await (const c of pieces(file.slice(Math.max(0, file.size - TAIL)))) y.push(c);
      y.flush();
      if (from != null && last != null) { let d = last - from; if (d < 0) d += 2 ** 33; if (d > 0 && d / 90000 < 86400) o['QuickTime:Duration'] = Math.round(d / 900) / 100; }
    }
  } catch (e) { o._error = String(e && e.message || e); }
  if (sps) { o['File:ImageWidth'] = sps.w; o['File:ImageHeight'] = sps.h; }
  return o;
}

// ---- Sound frames
const AC3_KB = [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 448, 512, 576, 640];
function ac3Frame(b, p) {
  if (b[p] !== 0x0b || b[p + 1] !== 0x77) return null;
  const fs = b[p + 4] >> 6, code = b[p + 4] & 63, bsid = b[p + 5] >> 3; if (fs === 3 || code > 37 || bsid > 10) return null;
  const kb = AC3_KB[code >> 1], size = fs === 0 ? kb * 4 : fs === 2 ? kb * 6 : 2 * (Math.floor(kb * 320 / 147) + (code & 1));
  const acmod = b[p + 6] >> 5; let bit = 3; if ((acmod & 1) && acmod !== 1) bit += 2; if (acmod & 4) bit += 2; if (acmod === 2) bit += 2;
  const lfe = (b[p + 6] << 8 | b[p + 7]) >> (15 - bit) & 1;
  return { size, head: 0, rate: [48000, 44100, 32000][fs], n: 1536, ch: [2, 1, 2, 3, 3, 4, 4, 5][acmod] + lfe, conf: (fs << 22) | (bsid << 17) | ((b[p + 5] & 7) << 14) | (acmod << 11) | (lfe << 10) | ((code >> 1) << 5) };
}
function aacFrame(b, p) {
  if (b[p] !== 0xff || (b[p + 1] & 0xf6) !== 0xf0) return null;
  const f = b[p + 2] >> 2 & 15, rate = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350][f]; if (!rate || b[p + 6] & 3) return null;
  const ch = (b[p + 2] & 1) << 2 | b[p + 3] >> 6, size = (b[p + 3] & 3) << 11 | b[p + 4] << 3 | b[p + 5] >> 5;
  return { size, head: b[p + 1] & 1 ? 7 : 9, rate, n: 1024, ch: ch === 7 ? 8 : ch, conf: ((b[p + 2] >> 6) + 1) << 11 | f << 7 | ch << 3 };
}

// ---- MP4 boxes
const be = (n, v) => { const o = new Uint8Array(n); for (let i = n - 1; i >= 0; i--) { o[i] = v % 256; v = Math.floor(v / 256); } return o; };
const u16 = (v) => be(2, v), u32 = (v) => be(4, v < 0 ? v + 4294967296 : v), u64 = (v) => be(8, v), str = (s) => Uint8Array.from(s, c => c.charCodeAt(0)), zero = (n) => new Uint8Array(n);
const box = (type, ...l) => { const d = join(l.length ? l : [zero(0)]); return join([u32(d.length + 8), str(type), d]); };
const full = (type, ver, flags, ...l) => box(type, u32(ver * 16777216 + flags), ...l);
const table = (l, bytes, put) => { const o = new Uint8Array(l.length * bytes), v = new DataView(o.buffer); l.forEach((x, i) => put(v, i * bytes, x)); return o; };
const runs = (l) => { const o = []; for (const x of l) { const z = o[o.length - 1]; if (z && z[1] === x) z[0]++; else o.push([1, x]); } return o; };
const pairs = (l) => table(l, 8, (v, p, [a, b]) => { v.setUint32(p, a); v.setUint32(p + 4, b); });
const MATRIX = join([u32(65536), zero(12), u32(65536), zero(12), u32(1073741824)]);
const FTYP = box('ftyp', str('mp42'), u32(0), str('isommp42avc1'));
const MAC = 2082844800; // seconds from 1904 to 1970
export const HEAD_BYTES = FTYP.length + 16; // before the pictures: rewritten at the end (length of the data)

function moov(tracks, { utc = 0, boxes = [] }) {
  const t = u32(utc ? utc + MAC : 0), T = 90000;
  const lead = Math.min(...tracks.map(x => x.first)), dur = (x) => Math.round(x.dur * T / x.scale) + Math.max(0, x.first - lead);
  const traks = tracks.map((x, i) => {
    const s = x.s, chunks = x.chunks, video = x.kind === 'h264', late = x.first - lead;
    const stsc = []; chunks.forEach((c, k) => { if (!k || chunks[k - 1][1] !== c[1]) stsc.push([k + 1, c[1]]); });
    const stbl = box('stbl', full('stsd', 0, 0, u32(1), x.entry), (() => { const r = runs(s.map(y => y.dur)); return full('stts', 0, 0, u32(r.length), pairs(r)); })(),
      ...(video ? [(() => { const r = runs(s.map(y => y.pts - y.dts)); return full('ctts', r.some(y => y[1] < 0) ? 1 : 0, 0, u32(r.length), pairs(r)); })(),
        (() => { const k = []; s.forEach((y, n) => { if (y.key) k.push(n + 1); }); return full('stss', 0, 0, u32(k.length), table(k, 4, (v, p, y) => v.setUint32(p, y))); })()] : []),
      full('stsc', 0, 0, u32(stsc.length), table(stsc, 12, (v, p, [a, n]) => { v.setUint32(p, a); v.setUint32(p + 4, n); v.setUint32(p + 8, 1); })),
      full('stsz', 0, 0, u32(0), u32(s.length), table(s, 4, (v, p, y) => v.setUint32(p, y.size))),
      full('co64', 0, 0, u32(chunks.length), table(chunks, 8, (v, p, c) => { v.setUint32(p, Math.floor(c[0] / 4294967296)); v.setUint32(p + 4, c[0] % 4294967296); })));
    const media = video ? x.first - s[0].dts : 0, len = Math.round(x.dur * T / x.scale);
    const edits = [...(late > 0 ? [join([u32(late), u32(4294967295), u32(65536)])] : []), join([u32(len), u32(media), u32(65536)])];
    return box('trak', full('tkhd', 0, i < 1 || !tracks.slice(0, i).some(y => y.kind !== 'h264') ? 7 : 6, t, t, u32(i + 1), zero(4), u32(len + Math.max(0, late)), zero(8), u16(0), u16(video ? 0 : 1), u16(video ? 0 : 256), u16(0), MATRIX,
      u32((video ? Math.round(x.w * x.sar[0] / x.sar[1]) : 0) * 65536), u32((video ? x.h : 0) * 65536)),
    box('edts', full('elst', 0, 0, u32(edits.length), ...edits)),
    box('mdia', full('mdhd', 0, 0, t, t, u32(x.scale), u32(x.dur), u16(0x55c4), u16(0)), full('hdlr', 0, 0, zero(4), str(video ? 'vide' : 'soun'), zero(12), str((video ? 'Video' : 'Sound') + '\0')),
      box('minf', video ? full('vmhd', 0, 1, zero(8)) : full('smhd', 0, 0, zero(4)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), stbl)));
  });
  return box('moov', full('mvhd', 0, 0, t, t, u32(T), u32(Math.max(...tracks.map(dur))), u32(65536), u16(256), zero(10), MATRIX, zero(24), u32(tracks.length + 1)), ...traks, ...boxes);
}
function videoEntry(x) {
  const s = x.sps, sets = (l) => l.flatMap(b => [u16(b.length), b]), S = [...x.setsS.values()], P = [...x.setsP.values()];
  const hi = [100, 110, 122, 244].includes(s.profile) ? [Uint8Array.of(0xfc | s.chroma, 0xf8 | s.luma8, 0xf8 | s.chroma8, 0)] : [];
  return box('avc1', zero(6), u16(1), zero(16), u16(s.w), u16(s.h), u32(72 * 65536), u32(72 * 65536), u32(0), u16(1), zero(32), u16(24), u16(65535),
    box('avcC', Uint8Array.of(1, s.profile, s.compat, s.level, 0xff, 0xe0 | S.length), ...sets(S), Uint8Array.of(P.length), ...sets(P), ...hi),
    ...(s.sar[0] !== s.sar[1] ? [box('pasp', u32(s.sar[0]), u32(s.sar[1]))] : []), ...(s.colour ? [box('colr', str('nclx'), u16(s.colour[0]), u16(s.colour[1]), u16(s.colour[2]), Uint8Array.of(s.colour[3] ? 128 : 0))] : []));
}
function soundEntry(x) {
  const f = x.f, head = [zero(6), u16(1), zero(8), u16(f.ch), u16(16), zero(4), u32(f.rate * 65536)];
  if (x.kind === 'ac3') return box('ac-3', ...head, box('dac3', be(3, f.conf)));
  const d = (tag, ...l) => { const b = join(l); return join([Uint8Array.of(tag, b.length), b]); };
  return box('mp4a', ...head, full('esds', 0, 0, d(3, u16(0), Uint8Array.of(0), d(4, Uint8Array.of(0x40, 0x15), zero(11), d(5, u16(f.conf))), d(6, Uint8Array.of(2)))));
}

// Conversion. src: pieces of the file (async iterable), write(bytes) one after the other from the byte HEAD_BYTES on; end:
// { utc (s), boxes: [moov boxes], tail: [top-level boxes] } (or a function → it). read(bytes) = progress. → { head (to be put at
// the start of the file), size, frames, sounds, seconds, lost (damaged places), dropped, extra (streams left out: subtitles…) }
export async function mtsToMp4(src, write, end = {}, read = null) {
  const tracks = new Map(); let pos = HEAD_BYTES, base = null, dropped = 0;
  const queue = []; // [track, bytes, sample]: frames in the order they come
  const near = (t) => { if (t == null) return null; if (base == null) base = t; while (t < base - 2 ** 32) t += 2 ** 33; while (t > base + 2 ** 32) t -= 2 ** 33; base = t; return t; };
  const trackOf = (s) => { let x = tracks.get(s.id); if (!x) tracks.set(s.id, x = { kind: s.kind, s: [], chunks: [], hold: [], held: 0, setsS: new Map(), setsP: new Map(), au: null, rest: zero(0), marks: [] }); return x; };
  const add = (x, bytes, smp) => { x.s.push(smp); x.hold.push(bytes); x.held += bytes.length; if (x.held > 1048576 || (x.kind !== 'h264' && x.hold.length >= 24)) queue.push([x, x.hold]), x.hold = [], x.held = 0; };
  const drain = async () => { while (queue.length) { const [x, l] = queue.shift(), b = join(l); x.chunks.push([pos, l.length]); pos += b.length; await write(b); } };

  const closeAu = (x) => {
    const au = x.au; x.au = null; if (!au) return;
    const b = join(au.parts), l = nals(b); let key = false, size = 0, picture = false;
    for (const [f, t] of l) {
      const k = b[f] & 31; size += 4 + t - f;
      if (k === 5) key = true; if (k === 1 || k === 5) picture = true;
      if (k === 6 && !key) for (const [type] of messages(b.subarray(f, Math.min(t, f + 4096)))) if (type === 6) key = true; // recovery point: the pictures can start here
      if (k === 7 || k === 8) {
        const set = b.slice(f, t), id = String.fromCharCode(...set), m = k === 7 ? x.setsS : x.setsP;
        if (!m.has(id)) { m.set(id, set); if (k === 7) { const s = spsOf(set); if (!x.sps) x.sps = s; else if (s.w !== x.sps.w || s.h !== x.sps.h) throw new Error('la taille de l\'image change en cours de vidéo'); } }
      }
    }
    if (!picture) return;
    if (!x.s.length && !(key && x.sps)) { dropped++; return; } // the pictures before the first whole one cannot be shown
    const o = new Uint8Array(size), v = new DataView(o.buffer); let p = 0;
    for (const [f, t] of l) { v.setUint32(p, t - f); o.set(b.subarray(f, t), p + 4); p += 4 + t - f; }
    add(x, o, { size, key, pts: au.pts, dts: au.dts });
  };
  const video = (x, b, pts, dts) => {
    const cuts = []; // each picture (or field) starts with a delimiter
    for (let i = 3; i < b.length;) { if (b[i - 1] > 1) { i += 3; continue; } if (b[i - 1] === 1 && !b[i - 2] && !b[i - 3]) { if ((b[i] & 31) === 9) cuts.push(i > 3 && !b[i - 4] ? i - 4 : i - 3); i += 3; } else i++; }
    if (cuts.length) x.aud = true;
    if (!x.aud) { closeAu(x); x.au = { parts: [b], pts, dts }; return; }
    const first = cuts.length ? cuts[0] : b.length;
    if (first && x.au) x.au.parts.push(b.subarray(0, first));
    cuts.forEach((c, i) => { closeAu(x); x.au = { parts: [b.subarray(c, cuts[i + 1])], pts: i ? null : pts, dts: i ? null : dts }; });
  };
  const sound = (x, b, pts) => {
    const read = x.kind === 'ac3' ? ac3Frame : aacFrame;
    if (pts != null) x.marks.push([x.rest.length, pts]);
    const d = x.rest.length ? join([x.rest, b]) : b; let p = 0;
    while (p + 10 <= d.length) {
      const f = read(d, p); if (!f || f.size <= f.head) { p++; x.junk = (x.junk || 0) + 1; continue; }
      if (p + f.size > d.length) break;
      if (!x.f) x.f = f; else if (f.rate !== x.f.rate || f.ch !== x.f.ch) throw new Error('le son change de format en cours de vidéo');
      let at = null; while (x.marks.length && x.marks[0][0] <= p) at = x.marks.shift()[1];
      add(x, d.slice(p + f.head, p + f.size), { size: f.size - f.head, pts: at }); p += f.size;
    }
    x.rest = d.slice(p); for (const m of x.marks) m[0] = Math.max(0, m[0] - p);
  };
  const dx = new Demux((s, b, pts, dts) => { const x = trackOf(s), d = near(dts), t = pts == null ? null : near(pts); if (s.kind === 'h264') video(x, b, t, d); else sound(x, b, t); });
  let done = 0;
  for await (const c of src) { dx.push(c); if (dx.refused) throw new Error(`${dx.refused} non pris en charge`); done += c.length; await drain(); if (read) await read(done); }
  dx.flush(); for (const x of tracks.values()) { if (x.kind === 'h264') closeAu(x); if (x.hold.length) queue.push([x, x.hold]); }
  await drain();
  if (!dx.streams.size) throw new Error('aucune image reconnue dans ce fichier');

  const list = [...tracks.values()].filter(x => x.s.length).sort((a, b) => (b.kind === 'h264') - (a.kind === 'h264'));
  if (!list.length || list[0].kind !== 'h264') throw new Error('aucune image reconnue dans ce fichier');
  if ([...dx.streams.values()].some(s => s.kind !== 'h264' && !(tracks.get(s.id) || { s: [] }).s.length)) throw new Error('le son n\'a pas pu être lu');
  for (const x of list) {
    const s = x.s;
    if (x.kind === 'h264') {
      // Fields without a time of their own: between their neighbours
      if (s[0].dts == null) { s[0].dts = 0; s[0].pts = 0; }
      const steps = []; for (let i = 1, a = 0; i < s.length; i++) if (s[i].dts != null) { steps.push((s[i].dts - s[a].dts) / (i - a)); a = i; if (steps.length > 200) break; }
      const step = Math.max(1, Math.round(steps.sort((a, b) => a - b)[steps.length >> 1] || 3600));
      for (let i = 1, a = 0; i <= s.length; i++) if (i === s.length || s[i].dts != null) {
        const gap = i < s.length ? Math.min(step, (s[i].dts - s[a].dts) / (i - a)) : step;
        for (let k = a + 1; k < i; k++) { s[k].dts = s[a].dts + Math.round(gap * (k - a)); s[k].pts = s[a].pts + Math.round(gap * (k - a)); }
        a = i;
      }
      for (let i = 1; i < s.length; i++) if (s[i].dts <= s[i - 1].dts) s[i].dts = s[i - 1].dts + 1;
      s.forEach((y, i) => { y.dur = i + 1 < s.length ? s[i + 1].dts - y.dts : step; });
      let first = Infinity, last = 0; for (const y of s) { first = Math.min(first, y.pts); last = Math.max(last, y.pts); }
      Object.assign(x, { first, scale: 90000, w: x.sps.w, h: x.sps.h, sar: x.sps.sar, entry: videoEntry(x), len: last + step - first });
      if (x.setsS.size > 31 || x.setsP.size > 255) throw new Error('trop de réglages d\'image différents');
    } else {
      const { rate, n } = x.f; let t = null;
      s.forEach((y, i) => { // a hole in the sound: the frame before it lasts longer, so that sound and picture stay together
        if (t == null) t = y.pts == null ? 0 : (x.first = y.pts);
        else if (y.pts != null && y.pts - t > 1.5 * n * 90000 / rate) { s[i - 1].dur += Math.round((y.pts - t) * rate / 90000); t = y.pts; }
        y.dur = n; t += n * 90000 / rate;
      });
      if (x.first == null) x.first = list[0].first;
      Object.assign(x, { scale: rate, entry: soundEntry(x) });
    }
    x.dur = s.reduce((a, y) => a + y.dur, 0);
  }
  // Pictures shown first: the sound recorded just before them starts with them
  const e = typeof end === 'function' ? await end() : end, m = join([moov(list, e), ...(e.tail || [])]);
  const head = join([FTYP, u32(1), str('mdat'), u64(pos - HEAD_BYTES + 16)]);
  await write(m);
  return { head, size: pos + m.length, frames: list[0].s.length, sounds: list.slice(1).map(x => x.kind), seconds: list[0].len / 90000, lost: dx.lost, dropped, extra: [...dx.extra] };
}

// Boxes that hold the metadata in a small MP4 written by ExifTool: { boxes: in moov, tail: beside it }
export function metaBoxes(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), walk = (p, end) => { const l = []; while (p + 8 <= end) { const n = v.getUint32(p); if (n < 8 || p + n > end) break; l.push([String.fromCharCode(...b.subarray(p + 4, p + 8)), p, p + n]); p += n; } return l; };
  const top = walk(0, b.length), m = top.find(x => x[0] === 'moov'), pick = (l) => l.map(([, a, z]) => b.slice(a, z));
  return { boxes: m ? pick(walk(m[1] + 8, m[2]).filter(x => ['udta', 'meta', 'uuid'].includes(x[0]))) : [], tail: pick(top.filter(x => x[0] === 'uuid')) };
}
// The small MP4 given to ExifTool for that (no track, no picture)
export const emptyMp4 = () => join([FTYP, box('mdat', zero(8)), box('moov', full('mvhd', 0, 0, zero(8), u32(90000), u32(0), u32(65536), u16(256), zero(10), MATRIX, zero(24), u32(1)))]);

// CRC of what is written, to compare with what is read again
const CRC = (() => { const t = Array.from({ length: 4 }, () => new Uint32Array(256)); for (let i = 0; i < 256; i++) { let c = i; for (let k = 8; k--;) c = c & 1 ? c >>> 1 ^ 0xedb88320 : c >>> 1; t[0][i] = c; } for (let i = 0; i < 256; i++) for (let k = 1; k < 4; k++) t[k][i] = t[k - 1][i] >>> 8 ^ t[0][t[k - 1][i] & 255]; return t; })();
export function crc(c, b) {
  const [a0, a1, a2, a3] = CRC; let p = 0; c = ~c;
  for (; p + 4 <= b.length; p += 4) { c ^= b[p] | b[p + 1] << 8 | b[p + 2] << 16 | b[p + 3] << 24; c = a3[c & 255] ^ a2[c >>> 8 & 255] ^ a1[c >>> 16 & 255] ^ a0[c >>> 24]; }
  for (; p < b.length; p++) c = c >>> 8 ^ a0[(c ^ b[p]) & 255];
  return ~c >>> 0;
}
