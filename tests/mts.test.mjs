// Camcorder videos (src/mts.js): date, zone, camera, position; MP4 with every picture and sound as they were, metadata readable by ExifTool.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { init, run } from '../src/etcore.mjs';
import { HEAD_BYTES, crc, emptyMp4, metaBoxes, mtsMeta, mtsToMp4, pieces } from '../src/mts.js';

assert.equal(crc(crc(0, Buffer.from('1234')), Buffer.from('56789')), 0xcbf43926);
const canon = `.cache/exiftool-${JSON.parse(readFileSync('package.json')).config.exiftool}/t/images/M2TS.mts`;
const c = await mtsMeta(new Blob([readFileSync(canon)])); // as ExifTool reads this file of a real camera
assert.deepEqual([c['Keys:CreationDate'], c['Keys:Make'], c['File:ImageWidth'], c['File:ImageHeight']], ['2008:12:31 23:16:24+01:00', 'Canon', 1920, 1080]);
const path = 'tests/fixtures/CAM_0009.MTS';
if (!existsSync(path)) { console.log('skip CAM_0009.MTS (run tests/e2e/make_fixtures.py with ffmpeg)'); process.exit(0); }
await init(undefined, gunzipSync(readFileSync('.cache/exiftool_lib.gz')));
const file = new Blob([readFileSync(path)]), m = await mtsMeta(file);
assert.deepEqual([m['Keys:CreationDate'], m['Keys:Make'], m['Keys:Model'], m['QuickTime:Duration']], ['2022:12:17 11:16:52+01:00', 'Sony', 'HDR-CX115E', 3.96]);
assert.ok(Math.abs(m['GPS:GPSLatitude'] - 0.213056) < 1e-5 && Math.abs(m['GPS:GPSLongitude'] - 6.726111) < 1e-5);

const et = async (args, data) => (await run(['-m', ...args, '-o', '/b.mp4', '/a.mp4'], [{ path: '/a.mp4', data }], ['/b.mp4'])).outputs['/b.mp4'];
const small = new Uint8Array(await et(['-Keys:CreationDate=2022:12:17 11:16:52+01:00', '-Keys:AndroidTimeZone=+0100', '-Keys:GPSCoordinates=0.213, 6.726', '-UserData:GPSCoordinates=0.213, 6.726', '-XMP-exif:DateTimeOriginal=2022:12:17 11:16:52+01:00', '-XMP-dc:Title=Été'], emptyMp4()));
async function convert(src, size) {
  const out = []; let sum = 0;
  const r = await mtsToMp4(pieces(src, size), async (b) => { sum = crc(sum, b); out.push(b); }, { utc: Date.UTC(2022, 11, 17, 10, 16, 52) / 1000, ...metaBoxes(small) });
  const all = Buffer.concat([r.head, ...out]); assert.equal(all.length, r.size); assert.equal(r.head.length, HEAD_BYTES);
  return { r, all, sum };
}
const a = await convert(file, 1 << 20), b = await convert(file, 777); // whatever the size of the pieces
assert.equal(a.sum, b.sum); assert.deepEqual([a.r.frames, a.r.sounds, a.r.lost, a.r.dropped], [100, ['ac3'], 0, 0]); assert.ok(a.all.length < file.size);
const j = JSON.parse((await run(['-json', '-a', '-G1', '-n', '-QuickTime:CreateDate', '-Track1:all', '-Keys:all', '-XMP:all', '-validate', '-warning', '/a.mp4'], [{ path: '/a.mp4', data: new Uint8Array(a.all) }])).stdout)[0];
assert.equal(j['QuickTime:CreateDate'], '2022:12:17 10:16:52'); assert.equal(j['Keys:CreationDate'], '2022:12:17 11:16:52+01:00'); assert.equal(j['XMP-dc:Title'], 'Été'); assert.equal(j['Track1:ImageWidth'], 1920);
assert.ok(!Object.keys(j).some(k => /Warning/.test(k)), JSON.stringify(j));
let ff = true; try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { ff = false; }
if (ff) {
  writeFileSync('/tmp/mts-test.mp4', a.all);
  const md5 = (f, ...o) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, ...o, '-']).toString().split('\n').filter(l => /^0/.test(l)).map(l => l.split(',').pop().trim());
  for (const s of ['0:v', '0:a']) { const x = md5(path, '-map', s, '-f', 'framemd5'), y = md5('/tmp/mts-test.mp4', '-map', s, '-f', 'framemd5'); assert.ok(x.length >= 100); assert.deepEqual(y, x, s + ' not the same'); }
}
// A damaged place is told; a file that is something else is refused; sound that cannot be kept stops everything
const d = new Uint8Array(readFileSync(path)); d.fill(0, 600000, 600900);
assert.ok((await convert(new Blob([d]), 1 << 20)).r.lost > 0);
await assert.rejects(convert(new Blob([new Uint8Array(200000)]), 1 << 20), /pas une vidéo/);
const lpcm = new Uint8Array(readFileSync(path)); let n = 0;
for (let p = 4; p + 188 <= lpcm.length; p += 192) if (((lpcm[p + 1] & 31) << 8 | lpcm[p + 2]) === 0x100) for (let i = p + 17; i < p + 60; i++) if (lpcm[i] === 0x81 && lpcm[i + 1] >> 4 === 0xf) { lpcm[i] = 0x80; n++; break; }
assert.ok(n > 0); await assert.rejects(convert(new Blob([lpcm]), 1 << 20), /LPCM/);
console.log('camcorder videos OK');
