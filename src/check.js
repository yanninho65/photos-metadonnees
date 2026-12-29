// Checks of the file itself (window « Vérifier »): incomplete file, damaged EXIF structure and its repair.
// Shared by the ExifTool worker and the Node tests.
import { jpegScan, movedVideo } from './motion.js';

// ExifTool arguments: validation warnings of one file, in order.
export const CHECK_ARGS = ['-json', '-a', '-G4', '-m', '-validate', '-warning', '-error'];
// A block of the metadata written again from what is readable in it (ExifTool FAQ 20 for EXIF); the image, the other
// blocks and the data appended to the file (motion video) are not touched.
export const REPAIRS = {
  exif: ['-exif:all=', '-tagsfromfile', '@', '-exif:all', '-unsafe', '-thumbnailimage<ifd0:otherimage', '-thumbnailimage', '-F'],
  xmp: ['-xmp:all=', '-tagsfromfile', '@', '-xmp:all'],
  iptc: ['-iptc:all=', '-tagsfromfile', '@', '-iptc:all', '-IPTC:CodedCharacterSet=UTF8', '-Photoshop:IPTCDigest=new'],
  digest: ['-Photoshop:IPTCDigest=new'],
};
// Not for ExifTool: address of the video of a Samsung HEIC motion photo put right (worker-et.js, motion.js)
export const VIDEO_FIX = '-pm-video-address';
// Videos: time zone key written without « com. », not read by the Samsung Gallery (put right by any write of the key)
export const ZONE_FIX = ['-tagsfromfile', '@', '-Keys:AndroidTimeZone'];
// Not for ExifTool: EXIF header repeated by another program (mendExif()), put right in every file written
export const HEAD_FIX = '-pm-exif-head';
const VIDEO = /^(mp4|mov|m4v)$/i;
const HEIF = /^hei[cf]$|^hif$/i;
export const REPAIR_EXTS = ['jpg', 'jpeg', 'heic', 'heif', 'hif', 'png', 'webp'];
// Tags compared before / after a repair: what is readable and would be lost.
const COMPARE = {
  exif: ['-json', '-a', '-G1', '-n', '-m', '-IFD0:all', '-ExifIFD:all', '-GPS:all', '-MakerNotes:all'],
  xmp: ['-json', '-a', '-G1', '-n', '-m', '-struct', '-XMP:all'],
  iptc: ['-json', '-a', '-G1', '-n', '-m', '-IPTC:all'],
};
export const REPAIR_ARGS = REPAIRS.exif, REPAIR_COMPARE = COMPARE.exif;

const NOISE = /^\d+ Warning|^OK$|wrong extension|Validation incomplete/i;
// How Samsung phones write every photo (S26): the values are read right by all, nothing to repair. A number kept in a neighbouring
// format (same bytes, or wider), and the size of the picture repeated in IFD0 / IFD1 of a JPEG.
const USUAL = /^(\[minor\] )?(Non-standard format \((rational64u\) for ExifIFD 0x[0-9a-f]+ (ShutterSpeedValue|BrightnessValue|ExposureCompensation)|int16u\) for GPS 0x0005 GPSAltitudeRef)|IFD[01] tag 0x010[01] Image(Width|Height) is not allowed in JPEG)$/i;
const DAMAGE = /^(Invalid (offset|size)|Bad (offset|format|value|\S+ directory|\S+ (SubDirectory|OffsetPt))|Illegal \S+ directory|Short directory size|Suspicious \S+ offset|First entry for|Duplicate EXIF|Ignored bad IFD|Error reading|Truncated \S+ (directory|IFD)|.*directory .*(corrupt|bad)|Malformed (APP1 )?EXIF|Too many warnings)/i;
// A tag newer than the EXIF version the file declares
const NEWER = /requires ExifVersion (\d{4})/;
// Kind of a warning: the repair to try, and the explanation shown (CK_TECH in app.js)
export function warningKind(w) {
  const t = w.replace(/^\[minor\] /i, '');
  if (/IPTCDigest/.test(t)) return 'digest';
  if (/MakerNote|PreviewI(FD|mage)|GainMap/i.test(t)) return 'maker';
  if (/XMP|xpacket/i.test(t)) return 'xmp';
  if (/IPTC/.test(t)) return 'iptc';
  if (NEWER.test(t)) return 'version';
  if (/^Missing required/.test(t)) return 'required';
  if (/(Unknown|Undefined|Invalid) value for/.test(t)) return 'value';
  if (DAMAGE.test(t)) return 'exif';
  if (/out of order|out of sequence|Odd offset|Non-standard|overlaps|Wrong (IFD|format|number)|Duplicate|not allowed|is zero|missing the corresponding|past end|is invalid|Unknown \S+ tag|excessive count/i.test(t)) return 'order';
  return 'other';
}
const all = (o) => [...new Set([o && o.Warning, o && o.Error, ...Object.entries(o || {}).filter(([k]) => /^(\S*:)?(Warning|Error)( \(\d+\))?$/.test(k)).map(([, v]) => v)].flat().filter(Boolean).map(x => String(x).replace(/ \[x\d+\]$/, '')))];
// o: ExifTool's JSON object for CHECK_ARGS → { kind: [warnings] }
export function warningsOf(o) {
  const out = {};
  for (const w of all(o)) if (!NOISE.test(w) && !USUAL.test(w)) (out[warningKind(w)] || (out[warningKind(w)] = [])).push(w);
  return out;
}
export const damageOf = (o) => warningsOf(o).exif || [];
// Readable tags of `before` that are missing (values: or different) in `after`; offsets and sizes move with the block
export function lostTags(before, after, values = false) {
  return Object.keys(before || {}).filter(k => k !== 'SourceFile' && !/(Offset|Offsets|Length|ByteCounts|Start|Padding|Warning|XMPToolkit|CodedCharacterSet)( \(\d+\))?$/.test(k)
    && (!(k in (after || {})) || (values && JSON.stringify(before[k]) !== JSON.stringify(after[k])))).map(k => k.replace(/ \(\d+\)$/, ''));
}
// EXIF tags the standard requires, with neutral values
const REQUIRED = { ExifVersion: ['-EXIF:ExifVersion=0232'], ComponentsConfiguration: ['-EXIF:ComponentsConfiguration#=1 2 3 0'], ColorSpace: ['-EXIF:ColorSpace#=65535'],
  FlashpixVersion: ['-EXIF:FlashpixVersion=0100'], YCbCrPositioning: ['-IFD0:YCbCrPositioning#=1'], XResolution: ['-IFD0:XResolution=72'], YResolution: ['-IFD0:YResolution=72'],
  ResolutionUnit: ['-IFD0:ResolutionUnit#=2'], GPSVersionID: ['-GPS:GPSVersionID#=2 3 0 0'],
  ExifImageWidth: ['-tagsfromfile', '@', '-ExifIFD:ExifImageWidth<File:ImageWidth'], ExifImageHeight: ['-tagsfromfile', '@', '-ExifIFD:ExifImageHeight<File:ImageHeight'] };
export function requiredArgs(warnings) {
  return [...new Set(warnings.map(w => w.trim().split(' ').pop()))].flatMap(n => REQUIRED[n] || []);
}
// The declared version alone, raised to what the tags present ask for
export const versionArgs = (warnings) => ['-EXIF:ExifVersion=' + warnings.map(w => (NEWER.exec(w) || [])[1] || '').reduce((a, b) => b > a ? b : a, '0232')];
const versionFix = () => ({ left: {}, lost: [] });
// A result kept from before mendExif() looked at every segment (h < 2): the repair told then would have lost the EXIF
export const headUnknown = (r) => (r.h || 0) < 2 && (r.warn.exif || []).some(w => /^Malformed APP1/.test(w));
// A result kept from before USUAL was left out: the same without these warnings
export function withoutUsual(r) {
  if (!Object.values(r.warn).some(l => l.some(w => USUAL.test(w)))) return r;
  return { ...r, warn: Object.fromEntries(Object.entries(r.warn).map(([k, l]) => [k, l.filter(w => !USUAL.test(w))]).filter(([, l]) => l.length)) };
}
// A result kept from before 'version' was a kind of its own (its warnings were among 'required')
export function splitVersion(r) {
  const l = r.warn.required || [], v = l.filter(w => NEWER.test(w)); if (!v.length) return r;
  const warn = { ...r.warn, version: v }, fix = { ...r.fix }, rest = l.filter(w => !NEWER.test(w));
  if (rest.length) warn.required = rest; else { delete warn.required; delete fix.required; }
  if (fix.required || r.fix.required) fix.version = versionFix();
  return { ...r, warn, fix };
}

// What the check needs of a file: a JPEG goes without its picture data (much less to read, copy and write again).
// known: already told by the app (file prepared by JpegScan.kt). → { cut, data, head: EXIF header repeated }
async function prepared(f) {
  const whole = await mendExif(f.file);
  return { ...await preparedOf(whole ? { ...f, file: whole } : f), head: !!whole };
}
async function preparedOf({ file, known }) {
  if (known) return { cut: !!known.cut, data: file };
  const h = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (h[0] !== 0xff || h[1] !== 0xd8 || file.size < 16) return { cut: await isCut(file), data: file };
  const b = new Uint8Array(await file.arrayBuffer()), s = jpegScan(b);
  return { cut: !s, data: s && !s.fill ? new Blob([b.subarray(0, s.from), b.subarray(s.to)]) : b };
}
// JPEG whose EXIF block starts with « Exif\0\0 » several times: nobody finds the TIFF data behind (no date in the Gallery) and
// ExifTool adds one more header at each write. → the file with one header and without the address of a thumbnail in IFD0 that
// lies past the block (ExifTool would refuse to write it), every other byte kept; null: nothing to put right. file: Blob or bytes
export async function mendExif(file) {
  const raw = file instanceof Uint8Array, size = raw ? file.length : file.size;
  const part = async (a, n) => raw ? file.slice(a, a + n) : new Uint8Array(await file.slice(a, a + n).arrayBuffer());
  const isHead = (b, p) => txt(b, p, 6) === 'Exif\0\0', top = await part(0, Math.min(size, 65536)); // the segments are nearly always in there
  if (top[0] !== 0xff || top[1] !== 0xd8) return null;
  // The first EXIF block, wherever it is among the segments before the picture (JFIF, XMP, ICC… may come first)
  let p = 2, h = null;
  for (let k = 0; k < 64 && p + 16 <= size; k++) {
    const s = p + 16 <= top.length ? top.subarray(p, p + 16) : await part(p, 16); if (s[0] !== 0xff || s[1] === 0xda || s[1] === 0xd9) return null;
    if (s[1] === 0xe1 && isHead(s, 4)) { h = s; break; }
    p += 2 + ((s[2] << 8) | s[3]);
  }
  if (!h || !isHead(h, 10)) return null;
  const end = p + 2 + ((h[2] << 8) | h[3]); if (end > size) return null;
  let t = await part(p + 10, end - p - 10); while (isHead(t, 0)) t = t.subarray(6);
  const le = t[0] === 0x49; if (!/^(II\*\0|MM\0\*)$/.test(txt(t, 0, 4))) return null;
  const v = new DataView(t.buffer, t.byteOffset, t.length), ifd = v.getUint32(4, le), n = ifd + 2 <= t.length ? v.getUint16(ifd, le) : 0, last = ifd + 2 + 12 * n;
  if (n && last + 4 <= t.length) {
    const at = (tag) => { for (let e = ifd + 2; e < last; e += 12) if (v.getUint16(e, le) === tag) return e; return 0; }, a = at(0x201), l = at(0x202);
    if (a && l && v.getUint32(a + 8, le) + v.getUint32(l + 8, le) > t.length) {
      let to = last + 4;
      for (const e of [a, l].sort((x, y) => y - x)) { t.copyWithin(e, e + 12, to); to -= 12; }
      v.setUint16(ifd, n - 2, le);
    }
  }
  const len = t.length + 8, seg = [Uint8Array.of(0xff, 0xe1, len >> 8, len & 255), new TextEncoder().encode('Exif\0\0'), t];
  return new Blob(raw ? [file.subarray(0, p), ...seg, file.subarray(end)] : [file.slice(0, p), ...seg, file.slice(end)]);
}

// ExifTool stopped on an error: what it leaves (the engine cannot take it away) is only what it had written, the file as it was
// with one more EXIF header, never to be kept. r: etcore's run() → French reason, '' when the file was written
const ERROR_OF = /^Error: (.*?)(?: - (\/\S+))?$/gm;
export function writeError(r) {
  if (r.exitCode === 0 && !/weren't updated due to errors/.test(r.stdout || '')) return '';
  const e = [...(r.stderr || '').matchAll(ERROR_OF)][0];
  return `fichier laissé tel quel, ExifTool n'a pas pu l'écrire (${e ? e[1] : 'erreur'})`;
}
// Files of a run of several that ExifTool could not write (their output is not to be used)
const failedFiles = (r) => new Set([...(r.stderr || '').matchAll(ERROR_OF)].map(m => m[2]).filter(Boolean));

const FIX_BYTES = 48 * 1048576; // files written again in memory at the same time

const jsonAll = (r) => { try { return JSON.parse(r.stdout || '[]'); } catch (e) { return []; } };
const bySource = async (run, args, files) => new Map(jsonAll(await run([...args, ...files.map(f => f.path)], files)).map(o => [o.SourceFile, o]));
// Problems of files [{ key, file, ext, known? }] → [{ key, r }] (or { key, error }), validated together in one ExifTool run, then
// one series of runs per kind of repair (Perl's start-up is most of the cost of a run).
// r: { cut, warn: { kind: [warnings] }, fix: { repair: { left, lost } }, req }. run(args, files, outputs): etcore's.
export async function checkFiles(run, files) {
  const all = await Promise.all(files.map(async (f, i) => {
    const x = { key: f.key, ext: f.ext, src: { path: `/chk${i}.${f.ext}`, data: null } };
    try { const { cut, data, head } = await prepared(f); x.src.data = data; x.head = head; x.r = { cut, warn: {}, fix: {}, req: [], h: 2 }; } catch (e) { fail(x, e); }
    return x;
  }));
  const ok = all.filter(x => x.r && !x.r.cut), moved = new Set(), zoned = new Map();
  for (const x of ok) if (VIDEO.test(x.ext)) { const k = await zoneKey(x.src.data); if (k !== 'ok') zoned.set(x, k); }
  for (const x of ok) if (HEIF.test(x.ext)) {
    const d = x.src.data; if (movedVideo(d instanceof Uint8Array ? d : new Uint8Array(await d.arrayBuffer()))) moved.add(x);
  }
  if (ok.length) {
    const by = await bySource(run, CHECK_ARGS, ok.map(x => x.src));
    for (const x of ok) { const o = by.get(x.src.path); if (o) x.r.warn = warningsOf(o); else fail(x, new Error('ExifTool n\'a rien renvoyé')); }
    for (const x of ok) if (x.r && x.head) { x.r.warn.head = ['En-tête EXIF répété (« Exif Exif »)']; x.r.fix.head = { left: {}, lost: [] }; }
    for (const x of moved) if (x.r) { x.r.warn.video = ['MotionPhoto_Data : adresse de la vidéo périmée']; x.r.fix.video = { left: {}, lost: [] }; }
    for (const [x, k] of zoned) if (x.r) { x.r.warn[k] = [k === 'vzone' ? 'samsung.android.utc_offset au lieu de com.samsung.android.utc_offset' : 'com.samsung.android.utc_offset absent']; x.r.fix.vzone = { left: {}, lost: [] }; }
    const fixable = ok.filter(x => x.r && REPAIR_EXTS.includes(x.ext));
    for (const x of fixable) {
      const w = x.r.warn; x.r.req = requiredArgs(w.required || []);
      if (w.version) x.r.fix.version = versionFix();
      // Missing tags are only added: nothing to try (the most common warning)
      if (x.r.req.length) x.r.fix.required = { left: { required: w.required.filter(t => !requiredArgs([t]).length).length }, lost: [] };
    }
    for (const [k, kinds] of [['exif', ['exif', 'order', 'maker']], ['xmp', ['xmp']], ['iptc', ['iptc']], ['digest', ['digest']]])
      for (let l = fixable.filter(x => x.r && kinds.some(n => x.r.warn[n])); l.length;) {
        let n = 0, bytes = 0; while (n < l.length && (!n || bytes + sizeOf(l[n]) < FIX_BYTES)) bytes += sizeOf(l[n++]);
        await tryRepair(run, k, l.slice(0, n)); l = l.slice(n);
      }
  }
  return all.map(({ key, r, error }) => r ? { key, r } : { key, error });
}
const sizeOf = (x) => x.src.data.size ?? x.src.data.byteLength;
function fail(x, e) { delete x.r; x.error = String(e && e.message || e); }
// A repair tried in memory on every file that may need it: left = warnings it does not cure, lost = readable tags it would lose.
async function tryRepair(run, k, list) {
  if (!list.length) return;
  try {
    const src = list.map(x => x.src), fixed = (x) => '/fix_' + x.src.path.slice(1);
    const r = await run(['-m', ...REPAIRS[k], '-o', '/fix_%f.%e', ...src.map(f => f.path)], src, list.map(fixed)), { outputs } = r, failed = failedFiles(r);
    const got = list.filter(x => !failed.has(x.src.path) && outputs[fixed(x)] && outputs[fixed(x)].byteLength); if (!got.length) return;
    const done = got.map(x => ({ path: fixed(x), data: new Uint8Array(outputs[fixed(x)]) }));
    const after = await bySource(run, CHECK_ARGS, done), tags = COMPARE[k] ? await bySource(run, COMPARE[k], [...got.map(x => x.src), ...done]) : null;
    for (const x of got) {
      const left = {}; for (const [n, l] of Object.entries(warningsOf(after.get(fixed(x)) || {}))) left[n] = l.length;
      x.r.fix[k] = { left, lost: tags ? [...new Set(lostTags(tags.get(x.src.path) || {}, tags.get(fixed(x)) || {}, k !== 'exif'))] : [] };
    }
  } catch (e) { // one file can stop the run: each on its own
    if (list.length === 1) fail(list[0], e); else for (const x of list) await tryRepair(run, k, [x]);
  }
}

const u32 = (b, p) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
const txt = (b, p, n) => String.fromCharCode(...b.subarray(p, p + n));
const BOXES = new Set(['ftyp', 'meta', 'mdat', 'moov', 'free', 'skip', 'wide', 'uuid', 'moof', 'mfra', 'mpvd', 'sefd', 'pdin', 'styp', 'sidx']);

// Samsung's time zone in the keys of a video: 'ok', 'vzone' = under its short name, 'vnozone' = absent (kinds of warning).
// file: Blob (only the box headers, « meta » and « udta » read)
export async function zoneKey(file) {
  const part = async (a, n) => new Uint8Array(await file.slice(a, a + n).arrayBuffer());
  const find = async (from, to, want) => {
    for (let p = from; p + 8 <= to;) {
      const b = await part(p, 16); let n = u32(b, 0), head = 8;
      if (n === 1 && b.length === 16) { n = u32(b, 8) * 4294967296 + u32(b, 12); head = 16; } else if (n === 0) n = to - p;
      if (n < 8) return null;
      if (txt(b, 4, 4) === want) return [p + head, Math.min(p + n, to)];
      p += n;
    }
    return null;
  };
  const moov = await find(0, file.size, 'moov'); if (!moov) return 'ok';
  let full = false;
  for (const box of ['meta', 'udta']) { // some programs put « meta » in « udta »
    const b = await find(...moov, box); if (!b || b[1] - b[0] > 4194304) continue;
    const t = new TextDecoder('latin1').decode(await part(b[0], b[1] - b[0]));
    if (t.includes('mdtasamsung.android.utc_offset')) return 'vzone';
    if (t.includes('mdtacom.samsung.android.utc_offset')) full = true;
  }
  return full ? 'ok' : 'vnozone';
}

// true when the file stops before its end. file: Blob (read by parts: videos can be large).
export async function isCut(file) {
  const part = async (a, n) => new Uint8Array(await file.slice(a, a + n).arrayBuffer());
  const h = await part(0, 16), size = file.size;
  if (h.length < 16) return true;
  if (h[0] === 0xff && h[1] === 0xd8) return !jpegScan(new Uint8Array(await file.arrayBuffer()));
  if (txt(h, 1, 3) === 'PNG') {
    for (let p = 8; p + 12 <= size;) {
      const c = await part(p, 8);
      if (txt(c, 4, 4) === 'IEND') return false;
      p += 12 + u32(c, 0);
    }
    return true;
  }
  if (txt(h, 0, 4) === 'RIFF') return ((h[4] | (h[5] << 8) | (h[6] << 16) | (h[7] << 24)) >>> 0) + 8 > size;
  if (txt(h, 4, 4) === 'ftyp') {
    const seen = new Set();
    for (let p = 0; p + 8 <= size;) {
      const b = await part(p, 16), type = txt(b, 4, 4);
      if (!BOXES.has(type)) break; // data appended by a phone
      seen.add(type);
      let n = u32(b, 0);
      if (n === 1) n = b.length < 16 ? 0 : u32(b, 8) * 4294967296 + u32(b, 12); else if (n === 0) n = size - p;
      if (n < 8) break;
      p += n;
      if (p > size) return true;
    }
    return !(seen.has('moov') || seen.has('meta') || seen.has('moof'));
  }
  return false; // other formats (TIFF, DNG): not checked
}
