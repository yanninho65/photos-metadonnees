// « Vérifier »: incomplete files, damaged EXIF found and repaired (src/check.js), the rest of the file untouched.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { init, run } from '../src/etcore.mjs';
import { CHECK_ARGS, REPAIR_ARGS, REPAIR_COMPARE, damageOf, lostTags, isCut, checkFiles, warningsOf, splitVersion, versionArgs } from '../src/check.js';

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
