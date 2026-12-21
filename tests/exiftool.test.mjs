// Round-trip test of the ExifTool runner: writes each field group the app writes, for a HEIC
// and a JPEG, then reads everything back and checks the values.
// Run: npm test   (fixtures are generated in memory; no files needed)
import assert from 'node:assert/strict';
import { init, run, memoryBytes } from '../src/etcore.mjs';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

// Minimal valid JPEG (1x1). Set HEIC_FIXTURE=path/to/file.heic to also test a HEIC file.
const JPEG_B64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDz+iiigD//2Q==';

const HEIC_PATH = process.env.HEIC_FIXTURE; // optional: path to a real HEIC to also test

function b64(s) { return new Uint8Array(Buffer.from(s, 'base64')); }

await init(undefined, gunzipSync(readFileSync('.cache/exiftool_lib.gz')));
{ const v = await run(['-ver']); console.log('ExifTool ' + v.stdout.trim()); }

async function writeRead(name, data, args, readTags) {
  const r = await run(['-m', ...args, '-o', '/out_' + name, '/' + name], [{ path: '/' + name, data }], ['/out_' + name]);
  const out = r.outputs['/out_' + name];
  assert.ok(out && out.byteLength, `no output for ${name}: ${r.stderr}`);
  const rr = await run(['-json', '-G1', '-n', '-struct', ...readTags, '/check_' + name],
    [{ path: '/check_' + name, data: new Uint8Array(out) }]);
  return JSON.parse(rr.stdout)[0];
}

const esc = (v) => String(v).replace(/([,=\[\]{}|])/g, '|$1');

const ARGS = [
  '-EXIF:DateTimeOriginal=2026:07:14 21:30:00', '-EXIF:OffsetTimeOriginal=+02:00',
  '-XMP-exif:DateTimeOriginal=2026:07:14 21:30:00+02:00',
  '-XMP-digiKam:TagsList=Lieux/France/Paris', '-XMP-digiKam:TagsList=Personnes/Jean Dupont',
  '-XMP-lr:HierarchicalSubject=Lieux|France|Paris', '-XMP-dc:Subject=Paris', '-XMP-dc:Subject=Jean Dupont',
  '-XMP-microsoft:LastKeywordXMP=', '-XMP-acdsee:Caption=', '-XMP-acdsee:Categories=', '-XMP-mediapro:CatalogSets=',
  '-XMP-xmp:Rating=4', '-XMP-microsoft:RatingPercent=75', '-EXIF:Rating=4', '-EXIF:RatingPercent=75', '-EXIF:XPTitle=',
  '-XMP-dc:Title=Réunion, été', '-XMP-dc:Description=Ligne 1\nLigne 2', '-EXIF:ImageDescription=Ligne 1\nLigne 2',
  '-GPS:GPSLatitude=48.8535', '-GPS:GPSLatitudeRef=N', '-GPS:GPSLongitude=2.3487', '-GPS:GPSLongitudeRef=E',
  '-XMP-photoshop:City=Paris',
  '-XMP-dc:Creator=Yann Blanché', '-XMP-dc:Creator=Marine', '-EXIF:Artist=Yann Blanché; Marine',
  '-EXIF:XPAuthor=Yann Blanché; Marine', '-XMP-tiff:Artist=Yann Blanché; Marine',
  '-XMP-dc:Rights=© 2026 Yann Blanché', '-EXIF:Copyright=© 2026 Yann Blanché',
  `-XMP-mwg-rs:RegionInfo={AppliedToDimensions={W=1,H=1,Unit=pixel},RegionList=[{Area={X=0.5,Y=0.5,W=0.2,H=0.3,Unit=normalized},Name=${esc('Jean Dupont')},Type=Face}]}`,
];
// The app writes multi-line values as #[CSTR] argfile lines; emulate that here.
const argfile = ARGS.map(a => (/[\n\\]/.test(a) ? '#[CSTR]' + a.replace(/\\/g, '\\\\').replace(/\n/g, '\\n') : a));
const READ = ['-EXIF:DateTimeOriginal', '-EXIF:OffsetTimeOriginal', '-XMP-exif:DateTimeOriginal', '-XMP-digiKam:TagsList',
  '-XMP-xmp:Rating', '-XMP-microsoft:RatingPercent', '-EXIF:Rating', '-EXIF:RatingPercent', '-IPTC:ObjectName', '-IPTC:Caption-Abstract',
  '-XMP-lr:HierarchicalSubject', '-XMP-dc:Subject', '-XMP-dc:Title', '-XMP-dc:Description', '-EXIF:ImageDescription', '-GPS:GPSLatitude',
  '-XMP-photoshop:City', '-XMP-mwg-rs:RegionInfo', '-IPTC:Keywords',
  '-XMP-dc:Creator', '-EXIF:Artist', '-EXIF:XPAuthor', '-XMP-tiff:Artist', '-XMP-dc:Rights', '-EXIF:Copyright',
  '-IPTC:By-line', '-IPTC:CopyrightNotice'];

const files = [['a.jpg', b64(JPEG_B64)]];
if (HEIC_PATH) files.push(['b.heic', new Uint8Array((await import('node:fs')).readFileSync(HEIC_PATH))]);

for (const [name, data] of files) {
  const iptc = name.endsWith('.jpg') ? ['-IPTC:Keywords=Paris', '-IPTC:Keywords=Jean Dupont',
    '-IPTC:ObjectName=Réunion, été', '-IPTC:Caption-Abstract=Légende', '-IPTC:By-line=Yann Blanché', '-IPTC:By-line=Marine',
    '-IPTC:CopyrightNotice=© 2026 Yann Blanché', '-IPTC:CodedCharacterSet=UTF8'] : [];
  const m = await writeRead(name, data, [...argfile, ...iptc], READ);
  assert.equal(m['ExifIFD:DateTimeOriginal'], '2026:07:14 21:30:00');
  assert.equal(m['ExifIFD:OffsetTimeOriginal'], '+02:00');
  assert.equal(m['XMP-exif:DateTimeOriginal'], '2026:07:14 21:30:00+02:00');
  assert.deepEqual(m['XMP-digiKam:TagsList'], ['Lieux/France/Paris', 'Personnes/Jean Dupont']);
  assert.deepEqual(m['XMP-dc:Subject'], ['Paris', 'Jean Dupont']);
  assert.equal(m['XMP-xmp:Rating'], 4); assert.equal(m['XMP-microsoft:RatingPercent'], 75);
  assert.equal(m['IFD0:Rating'], 4); assert.equal(m['IFD0:RatingPercent'], 75);
  assert.deepEqual([m['XMP-lr:HierarchicalSubject']].flat(), ['Lieux|France|Paris']);
  assert.equal(m['XMP-dc:Title'], 'Réunion, été');
  assert.equal(m['XMP-dc:Description'], 'Ligne 1\nLigne 2');
  assert.equal(m['IFD0:ImageDescription'], 'Ligne 1\nLigne 2');
  assert.ok(Math.abs(m['GPS:GPSLatitude'] - 48.8535) < 1e-6);
  assert.equal(m['XMP-photoshop:City'], 'Paris');
  assert.equal(m['XMP-mwg-rs:RegionInfo'].RegionList[0].Name, 'Jean Dupont');
  assert.equal(m['XMP-mwg-rs:RegionInfo'].RegionList[0].Area.W, 0.2);
  assert.deepEqual(m['XMP-dc:Creator'], ['Yann Blanché', 'Marine']);
  assert.equal(m['IFD0:Artist'], 'Yann Blanché; Marine');
  assert.equal(m['IFD0:XPAuthor'], 'Yann Blanché; Marine');
  assert.equal(m['XMP-tiff:Artist'], 'Yann Blanché; Marine');
  assert.equal(m['XMP-dc:Rights'], '© 2026 Yann Blanché');
  assert.equal(m['IFD0:Copyright'], '© 2026 Yann Blanché');
  if (iptc.length) {
    assert.deepEqual(m['IPTC:Keywords'], ['Paris', 'Jean Dupont']);
    assert.equal(m['IPTC:ObjectName'], 'Réunion, été'); assert.equal(m['IPTC:Caption-Abstract'], 'Légende');
    assert.deepEqual(m['IPTC:By-line'], ['Yann Blanché', 'Marine']);
    assert.equal(m['IPTC:CopyrightNotice'], '© 2026 Yann Blanché');
  }
  console.log(`ok  ${name}`);
}

// Videos (MP4/MOV): the fields the page writes in videos (XMP, QuickTime UTC dates, Keys, ItemList, GPS).
// Uses the fixtures made by tests/e2e/make_fixtures.py when they exist (needs ffmpeg).
{
  const fsx = await import('node:fs');
  const VIDEO_ARGS = [
    ...['CreateDate', 'ModifyDate', 'TrackCreateDate', 'TrackModifyDate', 'MediaCreateDate', 'MediaModifyDate']
      .map(t => `-QuickTime:${t}=2026:12:01 15:20:30`),
    '-Keys:CreationDate=2026:12:01 10:20:30-05:00', '-Keys:AndroidTimeZone=-0500', '-XMP-exif:DateTimeOriginal=2026:12:01 10:20:30-05:00',
    '-XMP-xmp:CreateDate=2026:12:01 10:20:30-05:00',
    '-XMP-digiKam:TagsList=Lieux/États-Unis/Washington', '-XMP-xmp:Rating=5', '-XMP-microsoft:RatingPercent=99', '-XMP-lr:HierarchicalSubject=Lieux|États-Unis|Washington',
    '-XMP-dc:Subject=Washington',
    '-XMP-dc:Title=Réunion, été', '-ItemList:Title=Réunion, été',
    '-XMP-dc:Creator=Yann Blanché', '-XMP-tiff:Artist=Yann Blanché', '-ItemList:Artist=Yann Blanché',
    '-UserData:GPSCoordinates=38.8951, -77.0364', '-Keys:GPSCoordinates=38.8951, -77.0364',
    '-XMP-exif:GPSLatitude=38.8951', '-XMP-exif:GPSLongitude=-77.0364',
  ];
  const VREAD = ['-a', '-QuickTime:CreateDate', '-Track1:TrackCreateDate', '-Track2:MediaCreateDate', '-Keys:CreationDate', '-Keys:AndroidTimeZone',
    '-XMP-exif:DateTimeOriginal', '-XMP-digiKam:TagsList', '-XMP-dc:Title', '-ItemList:Title', '-XMP-dc:Creator',
    '-XMP-xmp:Rating', '-ItemList:Artist', '-UserData:GPSCoordinates', '-Keys:GPSCoordinates', '-XMP-exif:GPSLatitude', '-QuickTime:Duration'];
  for (const name of ['VID_0001.mp4', 'IMG_0005.mov']) {
    const path = new URL(`./fixtures/${name}`, import.meta.url);
    if (!fsx.existsSync(path)) { console.log(`skip ${name} (run tests/e2e/make_fixtures.py with ffmpeg)`); continue; }
    const m = await writeRead(name, new Uint8Array(fsx.readFileSync(path)), VIDEO_ARGS, VREAD);
    assert.equal(m['QuickTime:CreateDate'], '2026:12:01 15:20:30');
    assert.equal(m['Track1:TrackCreateDate'], '2026:12:01 15:20:30');
    assert.equal(m['Track2:MediaCreateDate'], '2026:12:01 15:20:30');
    assert.equal(m['Keys:CreationDate'], '2026:12:01 10:20:30-05:00');
    assert.equal(String(m['Keys:AndroidTimeZone']), '-0500');
    assert.equal(m['XMP-exif:DateTimeOriginal'], '2026:12:01 10:20:30-05:00');
    assert.deepEqual([m['XMP-digiKam:TagsList']].flat(), ['Lieux/États-Unis/Washington']);
    assert.equal(m['XMP-xmp:Rating'], 5);
    assert.equal(m['XMP-dc:Title'], 'Réunion, été');
    assert.equal(m['ItemList:Title'], 'Réunion, été');
    assert.deepEqual([m['XMP-dc:Creator']].flat(), ['Yann Blanché']);
    assert.equal(m['ItemList:Artist'], 'Yann Blanché');
    assert.equal(m['UserData:GPSCoordinates'], '38.8951 -77.0364');
    assert.ok(Math.abs(m['XMP-exif:GPSLatitude'] - 38.8951) < 1e-6);
    assert.ok(m['QuickTime:Duration'] > 2.9);
    console.log(`ok  ${name}`);
  }
}

// IPTC digest and IPTC time zone (what buildArgs adds whenever it writes IPTC): a file whose IPTC says
// +00:00 and whose digest is stale gets the photo's zone and a current digest.
{
  const stale = await run(['-m', '-IPTC:DateCreated=2016:01:07', '-IPTC:TimeCreated=13:30:17+00:00', '-IPTC:Keywords=Ancien',
    '-Photoshop:IPTCDigest=new', '-o', '/d1.jpg', '/d0.jpg'], [{ path: '/d0.jpg', data: b64(JPEG_B64) }], ['/d1.jpg']);
  const edit = await run(['-m', '-IPTC:Keywords=Cergy', '-IPTC:DateCreated=2016:01:07', '-IPTC:TimeCreated=13:30:17+01:00',
    '-IPTC:DigitalCreationDate=2016:01:07', '-IPTC:DigitalCreationTime=13:30:17+01:00', '-IPTC:CodedCharacterSet=UTF8',
    '-Photoshop:IPTCDigest=new', '-o', '/d2.jpg', '/d1.jpg'],
    [{ path: '/d1.jpg', data: new Uint8Array(stale.outputs['/d1.jpg']) }], ['/d2.jpg']);
  const r = await run(['-json', '-G1', '-IPTC:TimeCreated', '-IPTC:DigitalCreationTime', '-Photoshop:IPTCDigest',
    '-File:CurrentIPTCDigest', '/d.jpg'], [{ path: '/d.jpg', data: new Uint8Array(edit.outputs['/d2.jpg']) }]);
  const m = JSON.parse(r.stdout)[0];
  assert.equal(m['IPTC:TimeCreated'], '13:30:17+01:00');
  assert.equal(m['IPTC:DigitalCreationTime'], '13:30:17+01:00');
  assert.ok(m['Photoshop:IPTCDigest'] && m['Photoshop:IPTCDigest'] === m['File:CurrentIPTCDigest'], JSON.stringify(m));
  console.log('ok  IPTC digest and time zone');
}

// Offline geolocation database
const geo = await run(['-json', '-n', '-api', 'geolocation=38.9,-77.03', '-Geolocation*', '/g.jpg'], [{ path: '/g.jpg', data: b64(JPEG_B64) }]);
const g = JSON.parse(geo.stdout)[0];
assert.equal(g.GeolocationCity, 'Washington');
assert.equal(g.GeolocationTimeZone, 'America/New_York');
console.log('ok  geolocation');

// Raw metadata view (src/raw.js): every tag of a written file, grouped in tabs
{
  const { RAW_ARGS, rawRows, rawTabs } = await import('../src/raw.js');
  const w = await run(['-m', ...argfile, '-o', '/raw_out.jpg', '/raw_in.jpg'], [{ path: '/raw_in.jpg', data: b64(JPEG_B64) }], ['/raw_out.jpg']);
  const r = await run([...RAW_ARGS, '/raw.jpg'], [{ path: '/raw.jpg', data: new Uint8Array(w.outputs['/raw_out.jpg']) }]);
  const rows = rawRows(JSON.parse(r.stdout)[0], { name: 'Été 2026.jpg', modified: Date.UTC(2026, 6, 14, 12) });
  const tabs = rawTabs(rows);
  // Only the groups the file holds (no IPTC written here: no IPTC tab), EXIF and XMP first
  assert.deepEqual(tabs.slice(0, 2).map(t => t.g0), ['EXIF', 'XMP']);
  assert.ok(!tabs.some(t => t.g0 === 'IPTC'));
  assert.equal(tabs[tabs.length - 1].g0, 'ExifTool');
  const find = (g1, tag) => rows.find(x => x.g1 === g1 && x.tag === tag);
  assert.equal(find('ExifIFD', 'DateTimeOriginal').val, '2026:07:14 21:30:00');
  assert.equal(find('XMP-digiKam', 'TagsList').val, 'Lieux/France/Paris, Personnes/Jean Dupont');
  assert.equal(find('XMP-dc', 'Title').desc, 'Title');
  assert.equal(find('System', 'FileName').val, 'Été 2026.jpg');
  assert.ok(!find('System', 'Directory') && !find('System', 'FilePermissions'));
  assert.match(find('System', 'FileModifyDate').val, /^2026:07:14 /);
  const lat = find('GPS', 'GPSLatitude');
  assert.ok(lat.val.includes('deg') && Number(lat.num) > 48.8, JSON.stringify(lat));
  console.log(`ok  raw view (${rows.length} tags, tabs ${tabs.map(t => t.g0).join(' ')})`);
}

// Memory over a long session: without a full clean-up between runs, each run left about 13 MB behind,
// and past 2 GB every run failed ("offset is out of bounds"). 40 writes must stay well below that.
{
  const before = memoryBytes();
  for (let i = 0; i < 40; i++)
    await run(['-m', '-XMP-dc:Subject=x' + i, '-IPTC:Keywords=x', '-Photoshop:IPTCDigest=new', '-o', '/mem_out.jpg', '/mem_in.jpg'],
      [{ path: '/mem_in.jpg', data: b64(JPEG_B64) }], ['/mem_out.jpg']);
  const mb = memoryBytes() / 1048576, grown = mb - before / 1048576;
  assert.ok(grown >= 0 && grown < 40 && mb < 160, `WebAssembly memory ${mb.toFixed(0)} MB (${grown.toFixed(0)} MB more) after 40 runs`);
  console.log(`ok  memory over 40 runs (${mb.toFixed(0)} MB, +${grown.toFixed(0)} MB)`);
}

// A WebAssembly trap ("memory access out of bounds", as on a phone short of memory) breaks the interpreter:
// run() recreates it and tries once more, so the next files still save.
{
  const core = await import('../src/etcore.mjs');
  const jpeg = b64(JPEG_B64);
  core.breakForTest();
  const r = await run(['-m', '-XMP-dc:Title=Après panne', '-o', '/out_trap.jpg', '/trap.jpg'], [{ path: '/trap.jpg', data: jpeg }], ['/out_trap.jpg']);
  assert.ok(r.outputs['/out_trap.jpg'] && r.outputs['/out_trap.jpg'].byteLength, 'no output after a trap');
  assert.equal(core.trapRecoveries, 1);
  const rr = await run(['-json', '-XMP-dc:Title', '/c.jpg'], [{ path: '/c.jpg', data: new Uint8Array(r.outputs['/out_trap.jpg']) }]);
  assert.equal(JSON.parse(rr.stdout)[0].Title, 'Après panne');
  assert.ok(core.isTrap(new WebAssembly.RuntimeError('memory access out of bounds')) && !core.isTrap(new Error('File not found')));
  console.log('trap: interpreter recreated, file written');
}
