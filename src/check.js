// Checks of the file itself (window « Vérifier »): incomplete file, damaged EXIF structure and its repair.
// Shared by the ExifTool worker and the Node tests.
import { jpegEnd } from './motion.js';

// ExifTool arguments: validation warnings of one file, in order.
export const CHECK_ARGS = ['-json', '-a', '-G4', '-m', '-validate', '-warning', '-error'];
// A block of the metadata written again from what is readable in it (ExifTool FAQ 20 for EXIF); the image, the other
// blocks and the data appended to the file (motion video) are not touched.
export const REPAIRS = {
  exif: ['-exif:all=', '-tagsfromfile', '@', '-exif:all', '-unsafe', '-thumbnailimage', '-F'],
  xmp: ['-xmp:all=', '-tagsfromfile', '@', '-xmp:all'],
  iptc: ['-iptc:all=', '-tagsfromfile', '@', '-iptc:all', '-IPTC:CodedCharacterSet=UTF8', '-Photoshop:IPTCDigest=new'],
  digest: ['-Photoshop:IPTCDigest=new'],
};
export const REPAIR_EXTS = ['jpg', 'jpeg', 'heic', 'heif', 'hif', 'png', 'webp'];
// Tags compared before / after a repair: what is readable and would be lost.
const COMPARE = {
  exif: ['-json', '-a', '-G1', '-n', '-m', '-IFD0:all', '-ExifIFD:all', '-GPS:all', '-MakerNotes:all'],
  xmp: ['-json', '-a', '-G1', '-n', '-m', '-struct', '-XMP:all'],
  iptc: ['-json', '-a', '-G1', '-n', '-m', '-IPTC:all'],
};
export const REPAIR_ARGS = REPAIRS.exif, REPAIR_COMPARE = COMPARE.exif;

const NOISE = /^\d+ Warning|^OK$|wrong extension|Validation incomplete/i;
const DAMAGE = /^(Invalid (offset|size)|Bad (offset|format|value|\S+ directory|\S+ (SubDirectory|OffsetPt))|Illegal \S+ directory|Short directory size|Suspicious \S+ offset|First entry for|Duplicate EXIF|Ignored bad IFD|Error reading|Truncated \S+ (directory|IFD)|.*directory .*(corrupt|bad)|Malformed (APP1 )?EXIF|Too many warnings)/i;
// Kind of a warning: the repair to try, and the explanation shown (CK_TECH in app.js)
export function warningKind(w) {
  const t = w.replace(/^\[minor\] /i, '');
  if (/IPTCDigest/.test(t)) return 'digest';
  if (/MakerNote|PreviewI(FD|mage)|GainMap/i.test(t)) return 'maker';
  if (/XMP|xpacket/i.test(t)) return 'xmp';
  if (/IPTC/.test(t)) return 'iptc';
  if (/^Missing required|requires ExifVersion/.test(t)) return 'required';
  if (/(Unknown|Undefined|Invalid) value for/.test(t)) return 'value';
  if (DAMAGE.test(t)) return 'exif';
  if (/out of order|out of sequence|Odd offset|Non-standard|overlaps|Wrong (IFD|format|number)|Duplicate|not allowed|is zero|missing the corresponding|past end|is invalid|Unknown \S+ tag|excessive count/i.test(t)) return 'order';
  return 'other';
}
const all = (o) => [...new Set([o && o.Warning, o && o.Error, ...Object.entries(o || {}).filter(([k]) => /^(\S*:)?(Warning|Error)( \(\d+\))?$/.test(k)).map(([, v]) => v)].flat().filter(Boolean).map(x => String(x).replace(/ \[x\d+\]$/, '')))];
// o: ExifTool's JSON object for CHECK_ARGS → { kind: [warnings] }
export function warningsOf(o) {
  const out = {};
  for (const w of all(o)) if (!NOISE.test(w)) (out[warningKind(w)] || (out[warningKind(w)] = [])).push(w);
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
  const names = new Set(warnings.map(w => /requires ExifVersion/.test(w) ? 'ExifVersion' : w.trim().split(' ').pop()));
  return [...names].flatMap(n => REQUIRED[n] || []);
}

const jsonAll = (r) => { try { return JSON.parse(r.stdout || '[]'); } catch (e) { return []; } };
const jsonOf = (r) => jsonAll(r)[0] || {};
// Problems of files [{ key, file, ext }] → [{ key, r }] (or { key, error }), all validated in one ExifTool run.
// r: { cut, warn: { kind: [warnings] }, fix: { repair: { left, lost } }, req }. run(args, files, outputs): etcore's.
export async function checkFiles(run, files) {
  const out = [], ok = [];
  for (const [i, f] of files.entries()) {
    try {
      const r = { cut: await isCut(f.file), warn: {}, fix: {}, req: [] };
      out.push({ key: f.key, r }); if (!r.cut) ok.push({ ...f, r, path: `/chk${i}.${f.ext}` });
    } catch (e) { out.push({ key: f.key, error: String(e && e.message || e) }); }
  }
  if (!ok.length) return out;
  const by = new Map(jsonAll(await run([...CHECK_ARGS, ...ok.map(f => f.path)], ok.map(f => ({ path: f.path, data: f.file })))).map(o => [o.SourceFile, o]));
  for (const f of ok) {
    const o = by.get(f.path);
    try { if (!o) throw new Error('ExifTool n\'a rien renvoyé'); f.r.warn = warningsOf(o); if (REPAIR_EXTS.includes(f.ext)) await tryRepairs(run, f); }
    catch (e) { const x = out.find(y => y.key === f.key); delete x.r; x.error = String(e && e.message || e); }
  }
  return out;
}
export const checkFile = async (run, file, ext) => (await checkFiles(run, [{ key: 0, file, ext }]))[0].r;
// Each repair is tried in memory: left = warnings it does not cure, lost = readable tags it would lose.
async function tryRepairs(run, { file, ext, r: out }) {
  const w = out.warn, inp = `/chk.${ext}`, fixed = `/chkfix.${ext}`, src = [{ path: inp, data: file }], tries = [];
  out.req = requiredArgs(w.required || []);
  // Missing tags are only added: nothing to try (the most common warning)
  if (out.req.length) out.fix.required = { left: { required: w.required.filter(x => !requiredArgs([x]).length).length }, lost: [] };
  if (w.exif || w.order || w.maker) tries.push(['exif', REPAIRS.exif]);
  if (w.xmp) tries.push(['xmp', REPAIRS.xmp]);
  if (w.iptc) tries.push(['iptc', REPAIRS.iptc]);
  if (w.digest) tries.push(['digest', REPAIRS.digest]);
  for (const [k, args] of tries) {
    const r = await run(['-m', ...args, '-o', fixed, inp], src, [fixed]), buf = r.outputs[fixed];
    if (!buf || !buf.byteLength) continue;
    const done = [{ path: fixed, data: new Uint8Array(buf) }], left = {};
    for (const [n, l] of Object.entries(warningsOf(jsonOf(await run([...CHECK_ARGS, fixed], done))))) left[n] = l.length;
    out.fix[k] = { left, lost: COMPARE[k] ? [...new Set(lostTags(jsonOf(await run([...COMPARE[k], inp], src)), jsonOf(await run([...COMPARE[k], fixed], done)), k !== 'exif'))] : [] };
  }
}

const u32 = (b, p) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
const txt = (b, p, n) => String.fromCharCode(...b.subarray(p, p + n));
const BOXES = new Set(['ftyp', 'meta', 'mdat', 'moov', 'free', 'skip', 'wide', 'uuid', 'moof', 'mfra', 'mpvd', 'sefd', 'pdin', 'styp', 'sidx']);

// true when the file stops before its end. file: Blob (read by parts: videos can be large).
export async function isCut(file) {
  const part = async (a, n) => new Uint8Array(await file.slice(a, a + n).arrayBuffer());
  const h = await part(0, 16), size = file.size;
  if (h.length < 16) return true;
  if (h[0] === 0xff && h[1] === 0xd8) return jpegEnd(new Uint8Array(await file.arrayBuffer())) < 0;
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
