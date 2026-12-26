// Motion photos: removes the video embedded in a JPEG or HEIC "motion photo" (Samsung Motion Photo,
// Google Pixel Motion Photo / Micro Video), keeping the still image and the rest of the file intact.
// Used by the ExifTool worker before ExifTool rewrites the metadata; the XMP flags (GCamera:MotionPhoto,
// GContainer:Directory) are removed by the ExifTool arguments built in app.js.
//
// JPEG: the video follows the image (after its EOI marker), either appended as is (Google) or inside a
// "MotionPhoto_Data" block of the Samsung trailer (SEF: data blocks, then an SEFH index, its length and
// "SEFT"), or appended with the Samsung block only pointing at it ("mpv2" + offset + size). The video
// bytes and the Samsung block are cut, and the Samsung index is rebuilt for the blocks that remain
// (other Samsung data such as Image_UTC_Data is kept).
// HEIC: the video is a top-level 'mpvd' box, deleted by ExifTool (-QuickTime:MotionPhotoVideo=); this
// file only removes the MotionPhoto_* entries from the Samsung 'sefd' box when that box ends the file.

const SEF_VIDEO = 0x0a30; // Samsung trailer block "MotionPhoto_Data"
// Every Samsung block of the motion part: MotionPhoto_Data (video), MotionPhoto_Version, MotionPhoto_AutoPlay
// (a second, short video). Removing the motion removes them all; other blocks (Image_UTC_Data…) stay.
const isMotionBlock = (e) => e.type === SEF_VIDEO || /^MotionPhoto_/.test(e.name);

const u32le = (b, p) => (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;
const u32be = (b, p) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
const ascii = (b, p, n) => String.fromCharCode(...b.subarray(p, p + n));
const le32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];

// Primary JPEG image: { from, to } = its picture data (to: place of its EOI), or null without an end. fill: the room of
// that data counts for what follows (another picture found by its address), else the file reads the same without it.
// Same in the app: JpegScan.kt.
export function jpegScan(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let p = 2, sos = -1, mpf = false;
  while (p + 2 <= b.length) {
    if (b[p] !== 0xff) return null;
    const m = b[p + 1];
    if (m === 0xff) { p++; continue; }
    if (m === 0xd9) return { from: sos < 0 ? p : sos, to: p, fill: mpf || !(p + 2 === b.length || ascii(b, b.length - 4, 4) === 'SEFT') };
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
    if (p + 4 > b.length) return null;
    const len = (b[p + 2] << 8) | b[p + 3];
    if (m === 0xe2 && p + 8 <= b.length && ascii(b, p + 4, 4) === 'MPF\0') mpf = true;
    p += 2 + len;
    if (m === 0xda) {
      if (sos < 0) sos = p;
      // Entropy-coded data: the next marker other than a stuffed 0x00 or a restart marker
      for (;;) {
        p = b.indexOf(0xff, p);
        if (p < 0 || p + 1 >= b.length) return null;
        if (b[p + 1] !== 0 && !(b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7)) break;
        p++;
      }
    }
  }
  return null;
}
// End of the primary JPEG image (offset just after its EOI), or -1.
export const jpegEnd = (b) => { const s = jpegScan(b); return s ? s.to + 2 : -1; };

const BOX_TYPE = /^[A-Za-z0-9 ©_-]{4}$/;
// An MP4 that starts at `start`: [start, end) following its top-level boxes, or null.
function mp4At(b, start, limit) {
  if (start < 0 || start + 16 > limit || ascii(b, start + 4, 4) !== 'ftyp') return null;
  let p = start;
  while (p + 8 <= limit) {
    let size = u32be(b, p);
    const type = ascii(b, p + 4, 4);
    if (!BOX_TYPE.test(type)) break;
    if (size === 1) {
      if (p + 16 > limit) break;
      size = u32be(b, p + 8) * 2 ** 32 + u32be(b, p + 12);
    } else if (size === 0) size = limit - p;
    if (size < 8 || p + size > limit) break;
    p += size;
  }
  return p > start + 8 ? [start, p] : null;
}

// First MP4 found at or after `from` (Google motion photos: right after the JPEG, sometimes after padding).
function findMp4(b, from, limit) {
  for (let p = Math.max(from, 0); p + 8 <= limit; p++) {
    if (b[p + 4] === 0x66 && b[p + 5] === 0x74 && b[p + 6] === 0x79 && b[p + 7] === 0x70) { // "ftyp"
      const r = mp4At(b, p, limit);
      if (r) return r;
    }
  }
  return null;
}

// Samsung SEF data ending at `end` (exclusive, just after "SEFT"): its index and blocks, or null.
export function parseSef(b, end) {
  if (end < 16 || ascii(b, end - 4, 4) !== 'SEFT') return null;
  const len = u32le(b, end - 8);
  const dir = end - 8 - len;
  if (len < 12 || dir < 0 || ascii(b, dir, 4) !== 'SEFH') return null;
  const version = u32le(b, dir + 4), count = u32le(b, dir + 8);
  if (12 + 12 * count > len) return null;
  const entries = [];
  let start = dir;
  for (let i = 0; i < count; i++) {
    const e = dir + 12 + 12 * i;
    const type = b[e + 2] | (b[e + 3] << 8), noff = u32le(b, e + 4), size = u32le(b, e + 8);
    if (noff > dir || size > noff) return null;
    const pos = dir - noff;
    const nameLen = u32le(b, pos + 4);
    entries.push({ raw: b.subarray(e, e + 12), type, pos, size,
      name: nameLen < 256 ? ascii(b, pos + 8, nameLen) : '', dataPos: pos + 8 + nameLen });
    start = Math.min(start, pos);
  }
  return { start, dir, end, version, entries, tail: b.subarray(dir + 12 + 12 * count, end - 8) };
}

// Copies `b` without the byte ranges in `cut` ([from, to) pairs), returns the new bytes and a function
// mapping an old offset to the new one.
function cutRanges(b, cut, extra = []) {
  cut = cut.filter(([s, e]) => e > s).sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const r of cut) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else merged.push([...r]);
  }
  const map = (p) => { let d = 0; for (const [s, e] of merged) { if (e <= p) d += e - s; else if (s < p) d += p - s; } return p - d; };
  const parts = []; let at = 0;
  for (const [s, e] of merged) { parts.push(b.subarray(at, s)); at = e; }
  parts.push(b.subarray(at));
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0) + extra.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of [...parts, ...extra]) { out.set(x, o); o += x.length; }
  return { out, map };
}

// Rebuilt SEF index (SEFH ... SEFT) for the entries kept, given where the blocks end up.
function sefIndex(sef, kept, newPos, newDir) {
  const body = [...new TextEncoder().encode('SEFH'), ...le32(sef.version), ...le32(kept.length)];
  for (const e of kept) {
    const r = [...e.raw];
    r.splice(4, 4, ...le32(newDir - newPos(e.pos)));
    body.push(...r);
  }
  body.push(...sef.tail);
  return new Uint8Array([...body, ...le32(body.length), ...new TextEncoder().encode('SEFT')]);
}

// What another program left of a Samsung motion block after removing the video or breaking the index: from the
// block's start to the end of the file. (The phone's reader takes that name for a motion photo.)
function orphanMotion(b, eoi) {
  const name = new TextEncoder().encode('MotionPhoto_');
  for (let p = eoi; p + name.length <= b.length; p++)
    if (b[p] === name[0] && name.every((c, i) => b[p + i] === c)) return Math.max(eoi, p - 8);
  return -1;
}

// Video of a Samsung block: [start, end), away: kept elsewhere in the file (newer files: the block holds its offset and size)
function sefVideo(b, e) {
  const r = mp4At(b, e.dataPos, e.pos + e.size);
  if (r) return { range: r, away: false };
  if (ascii(b, e.dataPos, 4) !== 'mpv2') return null;
  const off = u32be(b, e.dataPos + 4), size = u32be(b, e.dataPos + 8);
  return mp4At(b, off, Math.min(off + size, b.length)) ? { range: [off, off + size], away: true } : null;
}

// Bytes of the video of a motion photo (JPEG or HEIC), to play it; null without one.
export function motionVideo(b) {
  const sef = parseSef(b, b.length), e = sef && sef.entries.find(x => x.type === SEF_VIDEO), s = e && sefVideo(b, e);
  let r = s && s.range;
  if (!r && b[0] === 0xff && b[1] === 0xd8) { const eoi = jpegEnd(b); r = eoi > 0 ? findMp4(b, eoi, b.length) : null; }
  if (!r) { const x = b[0] === 0xff ? null : topBoxes(b).find(x => x.type === 'mpvd'); r = x ? findMp4(b, x.pos + 8, x.pos + x.size) : null; }
  return r ? b.slice(r[0], r[1]) : null;
}

// Samsung block that gives the address of the video ("mpv2" + offset + size) when that address is wrong: ExifTool moves the
// video when the metadata before it change size, not the address. → { at: place of the address, off: right one }, else null.
export function movedVideo(b) {
  const sef = parseSef(b, b.length), e = sef && sef.entries.find(x => x.type === SEF_VIDEO);
  if (!e || e.dataPos + 12 > b.length || ascii(b, e.dataPos, 4) !== 'mpv2') return null;
  const at = e.dataPos + 4, was = u32be(b, at), size = u32be(b, at + 4);
  if (was + 8 <= b.length && ascii(b, was + 4, 4) === 'ftyp') return null;
  let off = -1;
  if (b[0] === 0xff) { const eoi = jpegEnd(b), r = eoi > 0 ? findMp4(b, eoi, sef.start) : null; if (r) off = r[0]; }
  else {
    const x = topBoxes(b).find(x => x.type === 'mpvd'), head = x && u32be(b, x.pos) === 1 ? 16 : 8;
    if (x && x.size - head === size && ascii(b, x.pos + head + 4, 4) === 'ftyp') off = x.pos + head;
  }
  return off > 0 && off + size <= sef.start ? { at, off } : null;
}
// Puts that address right, in place. → true when it was wrong
export function repointVideo(b) {
  const m = movedVideo(b); if (!m) return false;
  b.set([m.off >>> 24, (m.off >>> 16) & 255, (m.off >>> 8) & 255, m.off & 255], m.at);
  return true;
}

// JPEG motion photo → still JPEG. Returns null when the file holds nothing to cut (no video, no Samsung motion
// block): only the XMP flags, removed by ExifTool, may still announce a motion.
export function stripMotionJpeg(b) {
  const eoi = jpegEnd(b);
  if (eoi < 0) throw new Error('JPEG illisible');
  if (ascii(b, b.length - 6, 6) === 'QDIOBS') throw new Error('photo « Son et image » Samsung non prise en charge');
  const sef = parseSef(b, b.length);
  const cut = [];
  let video = null;
  const samsung = sef ? sef.entries.filter(isMotionBlock) : [];
  for (const e of samsung) {
    cut.push([e.pos, e.pos + e.size]);
    if (e.type !== SEF_VIDEO) continue;
    const v = sefVideo(b, e);
    if (v) { video = v.range; if (v.away) cut.push(video); }
  }
  if (!video) {
    video = findMp4(b, eoi, sef ? sef.start : b.length);
    if (video) cut.push(video);
  }
  if (!video && !samsung.length) {
    const p = sef ? -1 : orphanMotion(b, eoi);
    return p < 0 ? null : b.slice(0, p);
  }
  if (!sef || !samsung.length) return cutRanges(b, cut).out;
  // Samsung: keep the other blocks, rewrite the index (which is rebuilt at the end of the file)
  const kept = sef.entries.filter(e => !isMotionBlock(e));
  const { out, map } = cutRanges(b, [...cut, [sef.dir, sef.end]]);
  if (!kept.length) {
    // Nothing else in the Samsung trailer: drop what is left of it
    return out;
  }
  const idx = sefIndex(sef, kept, map, map(sef.dir));
  const res = new Uint8Array(out.length + idx.length);
  res.set(out); res.set(idx, out.length);
  return res;
}

// Top-level boxes of an ISO-BMFF file (HEIC): [{type, pos, size}]
function topBoxes(b) {
  const boxes = []; let p = 0;
  while (p + 8 <= b.length) {
    let size = u32be(b, p); const type = ascii(b, p + 4, 4);
    if (size === 1) size = u32be(b, p + 8) * 2 ** 32 + u32be(b, p + 12);
    else if (size === 0) size = b.length - p;
    if (size < 8 || p + size > b.length) break;
    boxes.push({ type, pos: p, size }); p += size;
  }
  return boxes;
}

// HEIC: removes the MotionPhoto_Data entry of a Samsung 'sefd' box that ends the file (the 'mpvd'
// video box itself is deleted by ExifTool). Returns the bytes unchanged when there is nothing to do.
export function stripMotionHeicSef(b) {
  const boxes = topBoxes(b);
  const last = boxes[boxes.length - 1];
  if (!last || last.type !== 'sefd' || last.pos + last.size !== b.length) return b;
  const sef = parseSef(b, b.length);
  if (!sef || sef.start < last.pos + 8 || !sef.entries.some(isMotionBlock)) return b;
  const kept = sef.entries.filter(e => !isMotionBlock(e));
  const cut = sef.entries.filter(isMotionBlock).map(e => [e.pos, e.pos + e.size]);
  if (!kept.length) return cutRanges(b, [[last.pos, b.length]]).out;
  const { out, map } = cutRanges(b, [...cut, [sef.dir, sef.end]]);
  const idx = sefIndex(sef, kept, map, map(sef.dir));
  const res = new Uint8Array(out.length + idx.length);
  res.set(out); res.set(idx, out.length);
  const size = res.length - last.pos;
  res[last.pos] = size >>> 24; res[last.pos + 1] = (size >>> 16) & 255; res[last.pos + 2] = (size >>> 8) & 255; res[last.pos + 3] = size & 255;
  return res;
}
