// Checks of the file itself (window « Vérifier »): incomplete file, damaged EXIF structure and its repair.
// Shared by the ExifTool worker and the Node tests.
import { jpegEnd } from './motion.js';

// ExifTool arguments: validation warnings of one file, in order.
export const CHECK_ARGS = ['-json', '-a', '-m', '-validate', '-warning', '-error'];
// Rebuilds the EXIF block alone from what is readable (ExifTool FAQ 20); image, XMP, IPTC and the data appended to
// the file (motion video) are not touched.
export const REPAIR_ARGS = ['-exif:all=', '-tagsfromfile', '@', '-exif:all', '-unsafe', '-thumbnailimage', '-F'];
export const REPAIR_EXTS = ['jpg', 'jpeg', 'heic', 'heif', 'hif', 'png', 'webp'];
// Tags compared before / after a repair: nothing readable may be lost.
export const REPAIR_COMPARE = ['-json', '-a', '-G1', '-n', '-m', '-IFD0:all', '-ExifIFD:all', '-GPS:all', '-MakerNotes:all'];

const HARMLESS = /^\[minor\]|MakerNote|^Missing required|^Non-standard|^Unknown|^\d+ Warning|^OK$|wrong extension|IPTCDigest/i;
const DAMAGE = /^(Invalid (offset|size)|Bad (offset|format|value|\S+ directory|\S+ (SubDirectory|OffsetPt))|Illegal \S+ directory|Short directory size|Suspicious \S+ offset|Value for .* overlaps|First entry for|Duplicate EXIF|Ignored bad IFD|Error reading|Truncated \S+ (directory|IFD)|.*directory .*(corrupt|bad)|Malformed (APP1 )?EXIF|Too many warnings)/i;

// o: ExifTool's JSON object for CHECK_ARGS → the warnings that mean a damaged EXIF structure
export function damageOf(o) {
  const w = [o && o.Warning, ...Object.entries(o || {}).filter(([k]) => /^(Warning|Error) \(\d+\)$/.test(k)).map(([, v]) => v)].flat().filter(Boolean).map(String);
  return [...new Set(w.filter(x => !HARMLESS.test(x) && DAMAGE.test(x)))];
}
// Readable tags of `before` that are missing in `after` (offsets and sizes move with the block)
export function lostTags(before, after) {
  return Object.keys(before || {}).filter(k => k !== 'SourceFile' && !(k in (after || {})) && !/(Offset|Offsets|Length|ByteCounts|Start|Padding|Warning)( \(\d+\))?$/.test(k));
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
