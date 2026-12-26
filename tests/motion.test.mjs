// Motion photos: the embedded video is removed (src/motion.js) and ExifTool removes the XMP flags,
// as the page does when « Supprimer le mouvement » is saved.
// Synthetic files are built in memory; the fixtures of tests/e2e/make_fixtures.py are also used when present.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { init, run } from '../src/etcore.mjs';
import { motionVideo, stripMotionJpeg, stripMotionHeicSef, jpegEnd, movedVideo, repointVideo } from '../src/motion.js';
import { checkFiles } from '../src/check.js';

const JPEG = new Uint8Array(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDz+iiigD//2Q==', 'base64'));

const enc = (s) => new TextEncoder().encode(s);
const cat = (...parts) => { const n = parts.reduce((a, p) => a + p.length, 0); const o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };
const be32 = (v) => new Uint8Array([v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
const le32 = (v) => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24]);
const le16 = (v) => new Uint8Array([v & 255, v >>> 8]);
const box = (type, body) => cat(be32(body.length + 8), enc(type), body);
const has = (b, s) => Buffer.from(b).includes(Buffer.from(s));
// A minimal MP4: ftyp + mdat
const MP4 = cat(box('ftyp', cat(enc('isom'), be32(512), enc('isommp42'))), box('mdat', new Uint8Array(3000).fill(7)));

function sef(blocks) {
  const raw = blocks.map(([t, name, data]) => cat(le16(0), le16(t), le32(name.length), enc(name), data));
  const body = cat(...raw);
  let pos = 0; const entries = [];
  raw.forEach((r, i) => { entries.push(cat(le16(0), le16(blocks[i][0]), le32(body.length - pos), le32(r.length))); pos += r.length; });
  const idx = cat(enc('SEFH'), le32(106), le32(blocks.length), ...entries);
  return cat(body, idx, le32(idx.length), enc('SEFT'));
}
const UTC = [0x0a01, 'Image_UTC_Data', enc('1764600030000')];

// --- Pure byte-level checks (no ExifTool)
{
  assert.equal(jpegEnd(JPEG), JPEG.length);
  assert.equal(stripMotionJpeg(JPEG), null, 'a plain JPEG has no motion');
  // Google: video appended
  const g = stripMotionJpeg(cat(JPEG, MP4));
  assert.deepEqual(g, JPEG);
  // Samsung: video inside the MotionPhoto_Data block, another block kept
  const s = stripMotionJpeg(cat(JPEG, sef([[0x0a30, 'MotionPhoto_Data', MP4], UTC])));
  assert.ok(!has(s, 'ftyp') && !has(s, 'MotionPhoto_Data') && has(s, 'Image_UTC_Data') && has(s, 'SEFT'));
  assert.deepEqual(s.subarray(0, JPEG.length), JPEG);
  assert.deepEqual(s.subarray(JPEG.length), sef([UTC]), 'the Samsung index is rebuilt for the remaining block');
  // Samsung "mpv2": the block points at a video appended before the trailer
  const start = JPEG.length;
  const s2 = stripMotionJpeg(cat(JPEG, MP4, sef([UTC, [0x0a30, 'MotionPhoto_Data', cat(enc('mpv2'), be32(start), be32(MP4.length))]])));
  assert.deepEqual(s2, cat(JPEG, sef([UTC])));
  // Samsung trailer with nothing else: removed entirely
  assert.deepEqual(stripMotionJpeg(cat(JPEG, sef([[0x0a30, 'MotionPhoto_Data', MP4]]))), JPEG);
  // HEIC 'sefd' box at the end
  const head = cat(box('ftyp', enc('heicmif1')), box('mdat', new Uint8Array(100)));
  const h = stripMotionHeicSef(cat(head, box('sefd', sef([[0x0a30, 'MotionPhoto_Data', cat(enc('mpv2'), be32(9), be32(9))], UTC]))));
  assert.deepEqual(h, cat(head, box('sefd', sef([UTC]))));
  // Samsung MotionPhoto_Version and MotionPhoto_AutoPlay (second, short video) go with the motion
  const AUTO = [0x0a33, 'MotionPhoto_AutoPlay', MP4], VER = [0x0a31, 'MotionPhoto_Version', enc('mpv3')];
  assert.deepEqual(stripMotionJpeg(cat(JPEG, sef([[0x0a30, 'MotionPhoto_Data', MP4], VER, AUTO, UTC]))), cat(JPEG, sef([UTC])));
  assert.deepEqual(stripMotionHeicSef(cat(head, box('sefd', sef([[0x0a30, 'MotionPhoto_Data', cat(enc('mpv2'), be32(9), be32(9))], VER, AUTO, UTC])))),
    cat(head, box('sefd', sef([UTC]))));
  // A HEIC whose video was already removed but still holds the AutoPlay clip
  assert.deepEqual(stripMotionHeicSef(cat(head, box('sefd', sef([UTC, VER, AUTO])))), cat(head, box('sefd', sef([UTC]))));
  // Video already removed by another program: what is left of the Samsung block goes, the image stays
  const full = sef([[0x0a30, 'MotionPhoto_Data', MP4], UTC]), at = 24, idx = full.subarray(full.length - 44);
  assert.deepEqual(stripMotionJpeg(cat(JPEG, full.subarray(0, at))), JPEG, 'block name alone');
  assert.deepEqual(stripMotionJpeg(cat(JPEG, full.subarray(0, at), full.subarray(at + MP4.length))), JPEG, 'video cut, stale index');
  assert.equal(stripMotionJpeg(cat(JPEG, idx)), null, 'index alone: nothing to cut');
  assert.deepEqual(stripMotionJpeg(cat(JPEG, sef([VER, UTC]))), cat(JPEG, sef([UTC])), 'other motion block alone');
  assert.equal(stripMotionJpeg(cat(JPEG, sef([UTC]))), null);
  for (const f of ['MOTION_0006.jpg', 'PXL_0007.MP.jpg', 'MOTION_0008.heic']) if (existsSync('tests/fixtures/' + f)) {
    const v = motionVideo(new Uint8Array(readFileSync('tests/fixtures/' + f))); assert.ok(v && String.fromCharCode(...v.slice(4, 8)) === 'ftyp' && v.length > 1000, 'video of ' + f);
  }
  assert.equal(motionVideo(JPEG), null);
  console.log('motion: byte-level checks ok');
}

// --- ExifTool round trip, as the page saves « Supprimer le mouvement »
await init(undefined, gunzipSync(readFileSync('.cache/exiftool_lib.gz')));

// Removing the motion keeps the GPS position (and the rest of the EXIF)
{
  const w = await run(['-m', '-GPS:GPSLatitude=38.911391', '-GPS:GPSLatitudeRef=N', '-GPS:GPSLongitude=77.073946', '-GPS:GPSLongitudeRef=W',
    '-o', '/g.jpg', '/j.jpg'], [{ path: '/j.jpg', data: JPEG }], ['/g.jpg']);
  const still = stripMotionJpeg(cat(new Uint8Array(w.outputs['/g.jpg']), sef([[0x0a30, 'MotionPhoto_Data', MP4], UTC])));
  const r = await run(['-m', '-XMP-GCamera:MotionPhoto=', '-o', '/s.jpg', '/m.jpg'], [{ path: '/m.jpg', data: still }], ['/s.jpg']);
  const m = JSON.parse((await run(['-json', '-n', '-G1', '-GPS:all', '/c.jpg'], [{ path: '/c.jpg', data: new Uint8Array(r.outputs['/s.jpg']) }])).stdout)[0];
  assert.ok(Math.abs(m['GPS:GPSLatitude'] - 38.911391) < 1e-6 && m['GPS:GPSLongitudeRef'] === 'W', 'GPS kept after removing the motion');
  console.log('motion: GPS kept');
}
const MOTION_ARGS = ['MotionPhoto', 'MotionPhotoVersion', 'MotionPhotoPresentationTimestampUs', 'MicroVideo', 'MicroVideoVersion',
  'MicroVideoOffset', 'MicroVideoPresentationTimestampUs'].map(t => `-XMP-GCamera:${t}=`).concat('-XMP-GContainer:ContainerDirectory=');
const READ = ['-XMP-GCamera:all', '-XMP-GContainer:all', '-Samsung:all', '-Google:all', '-QuickTime:MotionPhotoVideo',
  '-EXIF:DateTimeOriginal', '-File:ImageWidth', '-Warning', '-Error'];

async function saveStill(name, bytes) {
  const heic = name.endsWith('.heic');
  const data = heic ? stripMotionHeicSef(bytes) : stripMotionJpeg(bytes);
  const args = [...MOTION_ARGS, ...(heic ? ['-QuickTime:MotionPhotoVideo='] : [])];
  const r = await run(['-m', ...args, '-o', '/o_' + name, '/' + name], [{ path: '/' + name, data }], ['/o_' + name]);
  const out = new Uint8Array(r.outputs['/o_' + name]);
  assert.ok(out.byteLength, r.stderr);
  const rr = await run(['-json', '-G1', '-n', '-struct', ...READ, '/c_' + name], [{ path: '/c_' + name, data: out }]);
  return { out, m: JSON.parse(rr.stdout)[0] };
}

// Saving other fields moves the video of a Samsung HEIC: its address follows (worker-et.js), nothing else changes
if (existsSync('tests/fixtures/MOTION_0008.heic')) {
  const src = new Uint8Array(readFileSync('tests/fixtures/MOTION_0008.heic')), video = motionVideo(src);
  assert.equal(movedVideo(src), null);
  const r = await run(['-m', '-XMP-dc:Description=' + 'x'.repeat(3000), '-o', '/o.heic', '/i.heic'], [{ path: '/i.heic', data: src }], ['/o.heic']);
  const out = new Uint8Array(r.outputs['/o.heic']), was = out.slice(), m = movedVideo(out);
  assert.ok(m, 'address wrong after ExifTool');
  const chk = async (d) => (await checkFiles(run, [{ key: 1, file: new Blob([d]), ext: 'heic' }]))[0].r;
  const c = await chk(was); assert.ok(c.warn.video && c.fix.video, 'seen by the check');
  assert.equal(repointVideo(out), true);
  assert.equal(String.fromCharCode(...out.slice(m.off + 4, m.off + 8)), 'ftyp');
  assert.ok([...out].every((x, i) => x === was[i] || (i >= m.at && i < m.at + 4)), 'only the address');
  assert.deepEqual(motionVideo(out), video); assert.equal(repointVideo(out), false); assert.equal((await chk(out)).warn.video, undefined);
  console.log('motion: address of the video put right');
}

const fixtures = ['MOTION_0006.jpg', 'PXL_0007.MP.jpg', 'MOTION_0008.heic'].map(f => 'tests/fixtures/' + f).filter(existsSync);
for (const f of fixtures) {
  const name = f.split('/').pop();
  const src = new Uint8Array(readFileSync(f));
  const { out, m } = await saveStill(name, src);
  for (const k of ['XMP-GCamera:MotionPhoto', 'XMP-GContainer:ContainerDirectory', 'Samsung:EmbeddedVideoType',
    'Samsung:EmbeddedVideoFile', 'Google:MotionPhotoVideo', 'QuickTime:MotionPhotoVideo']) assert.equal(m[k], undefined, `${name}: ${k} left`);
  assert.ok(!has(out, 'ftyp') || name.endsWith('.heic'), `${name}: video bytes left`);
  assert.ok(out.length < src.length - 8000, `${name}: not smaller (${src.length} → ${out.length})`);
  assert.equal(m['File:ImageWidth'], 640);
  assert.ok(m['ExifIFD:DateTimeOriginal'], `${name}: date lost`);
  if (/MOTION/.test(name)) assert.ok(m['Samsung:TimeStamp'], `${name}: other Samsung data lost`);
  assert.equal(m['ExifTool:Warning'], undefined, `${name}: ${m['ExifTool:Warning']}`);
  console.log(`motion: ${name} ${src.length} → ${out.length} bytes ok`);
}
if (!fixtures.length) console.log('motion: fixtures not found (run tests/e2e/make_fixtures.py), ExifTool round trip skipped');
