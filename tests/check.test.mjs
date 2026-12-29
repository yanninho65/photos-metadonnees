// « Vérifier »: incomplete files, damaged EXIF found and repaired (src/check.js), the rest of the file untouched.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { init, run } from '../src/etcore.mjs';
import { CHECK_ARGS, REPAIR_ARGS, REPAIR_COMPARE, damageOf, lostTags, isCut, zoneKey, ZONE_FIX, checkFiles, mendExif, headUnknown, warningsOf, splitVersion, withoutUsual, versionArgs, writeError } from '../src/check.js';

await init(undefined, gunzipSync(readFileSync('.cache/exiftool_lib.gz')));
const json = (r) => JSON.parse(r.stdout || '[]')[0] || {};
const read = async (args, data) => json(await run([...args, '/c.jpg'], [{ path: '/c.jpg', data }]));
// The value of an IFD0 tag put far outside the file
function damage(src, tag) {
  const b = Buffer.from(src), i = b.indexOf('Exif\0\0') + 6, le = b[i] === 0x49;
  const r16 = (p) => le ? b.readUInt16LE(p) : b.readUInt16BE(p), r32 = (p) => le ? b.readUInt32LE(p) : b.readUInt32BE(p);
  const f = i + r32(i + 4);
  for (let k = 0; k < r16(f); k++) { const e = f + 2 + 12 * k; if (r16(e) === tag) { le ? b.writeUInt32LE(9e6, e + 8) : b.writeUInt32BE(9e6, e + 8); return new Uint8Array(b); } }
  throw new Error('tag not found');
}
const files = ['Canon', 'Nikon', 'Panasonic', 'Sony'].map(n => [`.cache/exiftool-${JSON.parse(readFileSync('package.json')).config.exiftool}/t/images/` + n + '.jpg', n])
  .concat([['tests/fixtures/PHOTO_0003.jpg', 'fixture'], ['tests/fixtures/MOTION_0006.jpg', 'motion']]).filter(f => existsSync(f[0]));
let n = 0;
for (const [path, name] of files) {
  const src = new Uint8Array(readFileSync(path));
  const was = damageOf(await read(CHECK_ARGS, src));
  assert.deepEqual(was, [], name + ' healthy: ' + was);
  const bad = damage(src, 0x0110);
  assert.ok(damageOf(await read(CHECK_ARGS, bad)).some(w => /Model/.test(w)), name + ' damage seen');
  const r = await run(['-m', ...REPAIR_ARGS, '-o', '/f.jpg', '/c.jpg'], [{ path: '/c.jpg', data: bad }], ['/f.jpg']);
  const fix = new Uint8Array(r.outputs['/f.jpg']);
  assert.deepEqual(damageOf(await read(CHECK_ARGS, fix)), [], name + ' repaired');
  assert.deepEqual(lostTags(await read(REPAIR_COMPARE, bad), await read(REPAIR_COMPARE, fix)), [], name + ' nothing lost');
  if (name === 'motion') assert.ok(Buffer.from(fix).includes('ftyp'), 'motion video kept');
  n++;
}
assert.ok(n, 'no sample file');
for (const f of ['PHOTO_0003.jpg', 'MOTION_0006.jpg', 'PXL_0007.MP.jpg', 'IMG_0001.heic', 'MOTION_0008.heic', 'VID_0001.mp4', 'IMG_0005.mov']) {
  if (!existsSync('tests/fixtures/' + f)) continue;
  const b = readFileSync('tests/fixtures/' + f);
  assert.equal(await isCut(new Blob([b])), false, f + ' complete');
  if (!/MOTION|PXL/.test(f)) assert.equal(await isCut(new Blob([b.subarray(0, Math.floor(b.length * 0.7))])), true, f + ' cut');
}
// A thumbnail put in IFD0 by mistake: moved to its place by the repair
{
  const base = Buffer.from((await run(['-m', '-all=', '-o', '/o.jpg', '/i.jpg'], [{ path: '/i.jpg', data: new Uint8Array(readFileSync(files[0][0])) }], ['/o.jpg'])).outputs['/o.jpg']);
  const le = (v, n) => { const b = Buffer.alloc(n); b.writeUIntLE(v, 0, n); return b; }, ent = (t, f, c, v) => Buffer.concat([le(t, 2), le(f, 2), le(c, 4), le(v, 4)]);
  const thumb = Buffer.from('FFD8FFE000104A46494600010100000100010000FFD9', 'hex');
  const tiff = Buffer.concat([Buffer.from('II*\0'), le(8, 4), le(3, 2), ent(0x103, 3, 1, 6), ent(0x201, 4, 1, 50), ent(0x202, 4, 1, thumb.length), le(0, 4), thumb]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, tiff.length + 8]), Buffer.from('Exif\0\0'), tiff]);
  const src = new Uint8Array(Buffer.concat([base.subarray(0, 2), app1, base.subarray(2)]));
  const r = await run(['-m', ...REPAIR_ARGS, '-o', '/f.jpg', '/c.jpg'], [{ path: '/c.jpg', data: src }], ['/f.jpg']);
  const t = async (tag, d) => (await read(['-json', '-b', '-G1', tag], d));
  assert.equal((await t('-IFD1:ThumbnailImage', new Uint8Array(r.outputs['/f.jpg'])))['IFD1:ThumbnailImage'], (await t('-IFD0:OtherImage', src))['IFD0:OtherImage'], 'thumbnail kept');
}
// EXIF header repeated by another program, thumbnail announced past the block: read, put right, nothing else changed
{
  const base = new Uint8Array(readFileSync(files[0][0])), dates = ['-EXIF:DateTimeOriginal=2023:12:25 16:15:17', '-EXIF:Model=S23'];
  const good = Buffer.from((await run(['-m', '-all=', ...dates, '-o', '/o.jpg', '/i.jpg'], [{ path: '/i.jpg', data: base }], ['/o.jpg'])).outputs['/o.jpg']);
  const i = good.indexOf('Exif\0\0'), seg = good.readUInt16BE(i - 2), le = good[i + 6] === 0x49, o = i + 6 + (le ? good.readUInt32LE(i + 10) : good.readUInt32BE(i + 10));
  const u = (v, n) => { const b = Buffer.alloc(n); le ? b.writeUIntLE(v, 0, n) : b.writeUIntBE(v, 0, n); return b; };
  // IFD0 copied at the end of the block with the two entries of a thumbnail that is not there
  const tiff = Buffer.from(good.subarray(i + 6, i - 2 + seg)), n = le ? good.readUInt16LE(o) : good.readUInt16BE(o), old = good.subarray(o + 2, o + 2 + 12 * n);
  const ent = (t, v) => Buffer.concat([u(t, 2), u(4, 2), u(1, 4), u(v, 4)]), pad = Buffer.alloc(tiff.length % 2);
  u(tiff.length + pad.length, 4).copy(tiff, 4);
  const body = Buffer.concat([tiff, pad, u(n + 2, 2), ent(0x201, 5146), ent(0x202, 33471), old, u(0, 4)]);
  const make = (times) => { const head = Buffer.from('Exif\0\0'.repeat(times)), len = Buffer.alloc(2); len.writeUInt16BE(head.length + body.length + 2); return new Uint8Array(Buffer.concat([good.subarray(0, i - 2), len, head, body, good.subarray(i - 2 + seg)])); };
  assert.equal(await mendExif(make(1)), null, 'one header: left alone');
  assert.equal(await mendExif(new Blob([base])), null, 'healthy file left alone');
  for (const times of [2, 3]) for (const src of [make(times), new Blob([make(times)])]) {
    const fix = new Uint8Array(await (await mendExif(src)).arrayBuffer()), t = await read(['-json', '-G1', '-EXIF:all'], fix);
    assert.equal(t['ExifIFD:DateTimeOriginal'], '2023:12:25 16:15:17'); assert.equal(t['IFD0:Model'], 'S23'); assert.ok(!('IFD0:OtherImageStart' in t), 'no thumbnail announced');
    { const rest = good.subarray(i - 2 + seg); assert.deepEqual(Buffer.from(fix.subarray(-rest.length)), rest, 'image kept'); }
    const w = await run(['-m', '-EXIF:DateTimeOriginal=2024:01:02 03:04:05', '-o', '/w.jpg', '/c.jpg'], [{ path: '/c.jpg', data: fix }], ['/w.jpg']);
    assert.equal(await mendExif(new Uint8Array(w.outputs['/w.jpg'])), null, 'one header after a write');
    const [{ r }] = await checkFiles(run, [{ key: 1, file: new Blob([make(times)]), ext: 'jpg' }]);
    assert.ok(r.warn.head && r.fix.head && !(r.warn.exif), 'told by the check');
  }
  // Another segment first (XMP of a Samsung motion photo, ICC profile): found there too
  const xmp = Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"></x:xmpmeta>'), icc = Buffer.concat([Buffer.from('ICC_PROFILE\0\x01\x01'), Buffer.alloc(40)]);
  const app = (m, b) => { const l = Buffer.alloc(4); l[0] = 0xff; l[1] = m; l.writeUInt16BE(b.length + 2, 2); return Buffer.concat([l, b]); };
  for (const first of [app(0xe1, xmp), app(0xe2, icc), Buffer.concat([app(0xe2, icc), app(0xe1, xmp)])]) {
    const m = make(2), src = new Uint8Array(Buffer.concat([m.subarray(0, 2), first, m.subarray(2)]));
    assert.ok(/Malformed APP1/.test(JSON.stringify(await read(CHECK_ARGS, src))), 'not read by ExifTool as it is');
    const fix = new Uint8Array(await (await mendExif(new Blob([src]))).arrayBuffer()), t = await read(['-json', '-G1', '-EXIF:all'], fix);
    assert.equal(t['ExifIFD:DateTimeOriginal'], '2023:12:25 16:15:17', 'read once put right');
    assert.deepEqual(Buffer.from(fix.subarray(0, 2 + first.length)), Buffer.from(src.subarray(0, 2 + first.length)), 'segment before kept');
    const [{ r }] = await checkFiles(run, [{ key: 1, file: new Blob([src]), ext: 'jpg' }]);
    assert.ok(r.warn.head && r.fix.head && !(r.warn.exif), 'told by the check, segment before');
  }
  assert.ok(headUnknown({ warn: { exif: ['Malformed APP1 EXIF segment'] } }) && headUnknown({ h: 1, warn: { exif: ['Malformed APP1 EXIF segment'] } }) && !headUnknown({ h: 2, warn: { exif: ['Malformed APP1 EXIF segment'] } }) && !headUnknown({ h: 1, warn: {} }));
}
// ExifTool stopped by an error (thumbnail announced past the end of the file): what it leaves is the file with one more EXIF header
// (« Exif Exif », date lost for the Gallery), never to be written; the repair of Vérifier writes it
for (const [path, name] of files.filter(f => /fixture|motion/.test(f[1]))) {
  const t = new Uint8Array(readFileSync('tests/fixtures/PHOTO_0003.jpg'));
  const b = Buffer.from((await run(['-m', '-ThumbnailImage<=/t.jpg', '-o', '/o.jpg', '/i.jpg'], [{ path: '/i.jpg', data: new Uint8Array(readFileSync(path)) }, { path: '/t.jpg', data: t }], ['/o.jpg'])).outputs['/o.jpg']);
  const i = b.indexOf('Exif\0\0') + 6, le = b[i] === 0x49;
  const r16 = (p) => le ? b.readUInt16LE(p) : b.readUInt16BE(p), r32 = (p) => le ? b.readUInt32LE(p) : b.readUInt32BE(p);
  const f0 = i + r32(i + 4), f1 = i + r32(f0 + 2 + 12 * r16(f0)); let hit = false;
  for (let k = 0; k < r16(f1); k++) { const e = f1 + 2 + 12 * k; if (r16(e) === 0x201) { le ? b.writeUInt32LE(9e6, e + 8) : b.writeUInt32BE(9e6, e + 8); hit = true; } }
  assert.ok(hit, name + ' thumbnail');
  const src = new Uint8Array(b), w = await run(['-m', '-EXIF:DateTimeOriginal=2024:01:02 03:04:05', '-o', '/w.jpg', '/c.jpg'], [{ path: '/c.jpg', data: src }], ['/w.jpg']);
  assert.ok(/ExifTool n'a pas pu/.test(writeError(w)), name + ' error told: ' + w.stdout);
  if (w.outputs['/w.jpg']) assert.ok(Buffer.from(w.outputs['/w.jpg']).includes('Exif\0\0Exif\0\0'), name + ' what is left');
  const ok = await run(['-m', '-EXIF:DateTimeOriginal=2024:01:02 03:04:05', '-o', '/w.jpg', '/c.jpg'], [{ path: '/c.jpg', data: new Uint8Array(readFileSync(path)) }], ['/w.jpg']);
  assert.equal(writeError(ok), '', name + ' written');
  const [{ r }] = await checkFiles(run, [{ key: 1, file: new Blob([src]), ext: 'jpg' }]);
  assert.ok(r.fix.exif && !(r.fix.exif.left.exif), name + ' repaired by Vérifier: ' + JSON.stringify(r));
}
// Tags newer than the declared EXIF version: that number alone is changed
{
  const old = async (...a) => new Uint8Array((await run(['-m', '-EXIF:ExifVersion=0220', ...a, '-o', '/f.jpg', '/c.jpg'], [{ path: '/c.jpg', data: new Uint8Array(readFileSync(files[0][0])) }], ['/f.jpg'])).outputs['/f.jpg']);
  for (const [args, want] of [[['-EXIF:LensModel=X', '-EXIF:LensMake=Y'], '0232'], [['-EXIF:LensModel=X', '-EXIF:ImageTitle=T'], '0300']]) {
    const src = await old(...args), [{ r }] = await checkFiles(run, [{ key: 1, file: new Blob([src]), ext: 'jpg' }]);
    assert.ok(r.warn.version.some(w => /LensModel/.test(w)) && r.fix.version, 'version seen');
    const fixed = new Uint8Array((await run(['-m', ...versionArgs(r.warn.version), '-o', '/f.jpg', '/c.jpg'], [{ path: '/c.jpg', data: src }], ['/f.jpg'])).outputs['/f.jpg']);
    assert.equal(warningsOf(await read(CHECK_ARGS, fixed)).version, undefined, 'version cured');
    const a = await read(REPAIR_COMPARE, src), b = await read(REPAIR_COMPARE, fixed);
    assert.equal(String(b['ExifIFD:ExifVersion']).padStart(4, '0'), want);
    assert.deepEqual(lostTags(a, b, true), ['ExifIFD:ExifVersion'], 'nothing else changed');
    const kept = { warn: { required: [...r.warn.version, 'Missing required JPEG IFD0 tag 0x0213 YCbCrPositioning'] }, fix: { required: { left: { required: 0 }, lost: [] } } }, s = splitVersion(kept);
    assert.deepEqual([s.warn.version, s.warn.required.length, !!s.fix.version, !!s.fix.required], [r.warn.version, 1, true, true], 'kept result split');
  }
}
console.log(`check: ${n} damaged files repaired, incomplete files found`);

// Time zone key of a video for the Samsung Gallery: full name written, over the phone's own key; short name found and put right
for (const name of ['VID_0001.mp4', 'IMG_0005.mov']) {
  const path = 'tests/fixtures/' + name; if (!existsSync(path)) { console.log('skip ' + name); continue; }
  const ext = name.split('.').pop(), src = '/v.' + ext, out = '/w.' + ext, FULL = 'mdtacom.samsung.android.utc_offset', SHORT = 'mdtasamsung.android.utc_offset';
  const write = async (args, data) => new Uint8Array((await run(['-m', ...args, '-o', out, src], [{ path: src, data }], [out])).outputs[out]);
  const zone = async (data) => JSON.parse((await run(['-json', '-a', '-G1', '-Keys:AndroidTimeZone', '-Keys:CreationDate', src], [{ path: src, data }])).stdout)[0];
  const count = (d, t) => Buffer.from(d).toString('latin1').split(t).length - 1;
  const video = (d) => { const b = Buffer.from(d), i = b.indexOf('mdat'); return b.subarray(i, i + b.readUInt32BE(i - 4) - 4); };
  const a = await write(['-Keys:CreationDate=2022:12:17 11:16:52+00:00', '-Keys:AndroidTimeZone=+0000'], new Uint8Array(readFileSync(path)));
  assert.equal(await zoneKey(new Blob([readFileSync(path)])), 'vnozone', name + ' no zone key');
  const nk = count(a, FULL); // one per « keys » box (the MOV has two)
  assert.ok(nk >= 1); assert.equal(count(a, SHORT), 0, name + ' full name');
  assert.equal(await zoneKey(new Blob([a])), 'ok');
  const b = await write(['-Keys:AndroidTimeZone=+0100'], a); // the phone's own key: replaced, not doubled
  assert.deepEqual([count(b, FULL), count(b, SHORT)], [nk, 0]); assert.equal(String((await zone(b))['Keys:AndroidTimeZone']), '+0100');
  if (nk > 1) { console.log('ok  zone key of ' + name); continue; }
  // Short name, as older versions of the page wrote it
  const old = Buffer.from(a), k = old.indexOf(FULL), len = old.readUInt32BE(k - 4), keys = old.lastIndexOf('keys', k), end = keys - 4 + old.readUInt32BE(keys - 4);
  assert.equal(k - 4 + len, end, 'last key');
  const ilst = old.indexOf('ilst', end) - 4;
  const bad = Buffer.concat([old.subarray(0, k - 4), Buffer.from([0, 0, 0, len - 4]), Buffer.from(SHORT), old.subarray(end)]);
  bad.writeUInt32BE(bad.readUInt32BE(keys - 4) - 4, keys - 4);
  for (const box of ['meta', 'moov']) { const p = bad.lastIndexOf(box, keys); bad.writeUInt32BE(bad.readUInt32BE(p - 4) - 4, p - 4); }
  assert.ok(ilst > 0); assert.equal(await zoneKey(new Blob([bad])), 'vzone', name + ' short name found');
  const [{ r }] = await checkFiles(run, [{ key: 1, file: new Blob([bad]), ext }]);
  assert.ok(r.warn.vzone && r.fix.vzone);
  for (const args of [ZONE_FIX, ['-Keys:AndroidTimeZone=+0000']]) {
    const fix = await write(args, new Uint8Array(bad));
    assert.deepEqual([count(fix, FULL), count(fix, SHORT)], [1, 0], name + ' put right');
    const z = await zone(fix); assert.equal(String(z['Keys:AndroidTimeZone']), '+0000'); assert.equal(z['Keys:CreationDate'], '2022:12:17 11:16:52+00:00');
    assert.ok(video(fix).equals(video(a)), 'picture and sound untouched');
  }
  console.log('ok  zone key of ' + name);
}

// What a Samsung phone writes in every photo is not told, also in a result kept from before; the rest is
{
  const usual = ['Non-standard format (rational64u) for ExifIFD 0x9201 ShutterSpeedValue', 'Non-standard format (int16u) for GPS 0x0005 GPSAltitudeRef', '[minor] IFD0 tag 0x0100 ImageWidth is not allowed in JPEG'];
  const real = 'Non-standard format (string) for GPS 0x0005 GPSAltitudeRef';
  assert.deepEqual(warningsOf({ Warning: usual }), {});
  assert.deepEqual(warningsOf({ Warning: [...usual, real] }), { order: [real] });
  assert.deepEqual(withoutUsual({ warn: { order: usual, xmp: ['x'] }, fix: {} }).warn, { xmp: ['x'] });
  assert.deepEqual(withoutUsual({ warn: { order: [usual[0], real] }, fix: {} }).warn, { order: [real] });
  console.log('ok  usual warnings of Samsung photos left out');
}
