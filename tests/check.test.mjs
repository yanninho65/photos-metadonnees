// « Vérifier »: incomplete files, damaged EXIF found and repaired (src/check.js), the rest of the file untouched.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { init, run } from '../src/etcore.mjs';
import { CHECK_ARGS, REPAIR_ARGS, REPAIR_COMPARE, damageOf, lostTags, isCut } from '../src/check.js';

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
console.log(`check: ${n} damaged files repaired, incomplete files found`);
