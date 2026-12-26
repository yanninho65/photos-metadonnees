// Checks the phone index reader (Kotlin, android/…/MetaReader.kt + Xmp.kt) against ExifTool: writes rich metadata
// into the test fixtures (and PNG/WebP/TIFF copies), reads them with ExifTool (src/readtags.js) and
// with the Kotlin reader, and compares every tag the page reads.
// Run: tests/kotlin/run.sh   (needs tests/fixtures from tests/e2e/make_fixtures.py and .cache/exiftool_lib.gz)
import { init, run } from '../../src/etcore.mjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { mtsMeta } from '../../src/mts.js';
import { execFileSync } from 'node:child_process';

const JAR = process.argv[2] || '/tmp/readfiles.jar';
const OUT = '/tmp/kt-fixtures';
mkdirSync(OUT, { recursive: true });

import { READ_TAGS as TAGS } from '../../src/readtags.js';
const READ_TAGS = TAGS.map(t => t.slice(1));
// Not read by the index (thumbnails come from Android, sizes from MediaStore)
const SKIP = new Set(['IFD1:ThumbnailImage', 'File:ImageWidth', 'File:ImageHeight', 'QuickTime:ImageWidth', 'QuickTime:ImageHeight']);
const KEYS = READ_TAGS.map(t => t.replace(/^EXIF:(DateTimeOriginal|CreateDate|OffsetTime\w*|UserComment)$/, 'ExifIFD:$1').replace(/^EXIF:/, 'IFD0:'))
  .filter(k => !SKIP.has(k));

await init(undefined, gunzipSync(readFileSync('.cache/exiftool_lib.gz')));

const esc = (v) => String(v).replace(/([,=\[\]{}|])/g, '|$1');
const PHOTO = [
  '-EXIF:DateTimeOriginal=2026:07:14 21:30:00', '-EXIF:CreateDate=2026:07:14 21:30:01', '-EXIF:ModifyDate=2026:07:15 08:00:00',
  '-EXIF:OffsetTimeOriginal=+02:00', '-EXIF:OffsetTime=+02:00', '-EXIF:OffsetTimeDigitized=+02:00',
  '-XMP-exif:DateTimeOriginal=2026:07:14 21:30:00+02:00', '-XMP-exif:DateTimeDigitized=2026:07:14 21:30:00+02:00',
  '-XMP-photoshop:DateCreated=2026:07:14 21:30:00+02:00', '-XMP-xmp:CreateDate=2026:07:14 21:30:00+02:00',
  '-XMP-digiKam:TagsList=Lieux/France/Paris', '-XMP-digiKam:TagsList=Personnes/Jean Dupont', '-XMP-digiKam:TagsList=Événements/Été & <fête>',
  '-XMP-lr:HierarchicalSubject=Lieux|France|Paris', '-XMP-lr:HierarchicalSubject=Personnes|Jean Dupont',
  '-XMP-dc:Subject=Paris', '-XMP-dc:Subject=Jean Dupont', '-XMP-microsoft:LastKeywordXMP=Lieux/France/Paris',
  '-XMP-xmp:Rating=4', '-XMP-microsoft:RatingPercent=75', '-EXIF:Rating=4', '-EXIF:RatingPercent=75',
  '-EXIF:XPTitle=Titre XP', '-EXIF:XPComment=Commentaire XP', '-EXIF:XPAuthor=Yann; Marine', '-EXIF:XPKeywords=Paris;Été',
  '-XMP-dc:Title=Réunion, été « 2026 »', '-XMP-dc:Description=Ligne 1\nLigne 2', '-EXIF:ImageDescription=Ligne 1\nLigne 2',
  '-EXIF:UserComment=Ligne 1\nLigne 2', '-XMP-exif:UserComment=Ligne 1\nLigne 2', '-XMP-tiff:ImageDescription=Ligne 1\nLigne 2',
  '-XMP-acdsee:Caption=Vieille légende', '-XMP-acdsee:Notes=Notes',
  '-GPS:GPSLatitude=48.8535', '-GPS:GPSLatitudeRef=S', '-GPS:GPSLongitude=2.3487', '-GPS:GPSLongitudeRef=W',
  '-GPS:GPSAltitude=35.2', '-GPS:GPSAltitudeRef=1',
  '-XMP-exif:GPSLatitude=48.8535', '-XMP-exif:GPSLongitude=-2.3487', '-XMP-exif:GPSAltitude=35.2', '-XMP-exif:GPSAltitudeRef=0',
  '-XMP-photoshop:City=Paris', '-XMP-photoshop:State=Île-de-France', '-XMP-photoshop:Country=France',
  '-XMP-iptcCore:Location=Tour Eiffel', '-XMP-iptcCore:CountryCode=FR',
  '-XMP-dc:Creator=Yann Blanché', '-XMP-dc:Creator=Marine', '-EXIF:Artist=Yann Blanché; Marine', '-XMP-tiff:Artist=Yann Blanché; Marine',
  '-XMP-dc:Rights=© 2026 Yann Blanché', '-EXIF:Copyright=© 2026 Yann Blanché',
  '-EXIF:Make=samsung', '-EXIF:Model=SM-S946B', '-EXIF:Orientation#=6',
  `-XMP-mwg-rs:RegionInfo={AppliedToDimensions={W=4000,H=3000,Unit=pixel},RegionList=[{Area={X=0.5,Y=0.5,W=0.2,H=0.3,Unit=normalized},Name=${esc('Jean Dupont')},Type=Face},{Area={X=0.25,Y=0.4,W=0.1,H=0.1,Unit=normalized},Name=Marine,Type=Face}]}`,
  '-XMP-MP:RegionInfoMP={Regions=[{Rectangle=0.1|, 0.2|, 0.3|, 0.4,PersonDisplayName=Ancien Nom}]}',
  '-XMP-GCamera:MotionPhoto=1',
];
const IPTC = ['-IPTC:Keywords=Paris', '-IPTC:Keywords=Jean Dupont', '-IPTC:ObjectName=Réunion, été', '-IPTC:Caption-Abstract=Légende',
  '-IPTC:By-line=Yann Blanché', '-IPTC:By-line=Marine', '-IPTC:CopyrightNotice=© 2026 Yann Blanché', '-IPTC:CodedCharacterSet=UTF8',
  '-IPTC:City=Paris', '-IPTC:Sub-location=Tour Eiffel', '-IPTC:Province-State=IDF', '-IPTC:Country-PrimaryLocationName=France',
  '-IPTC:Country-PrimaryLocationCode=FRA', '-IPTC:DateCreated=2026:07:14', '-IPTC:TimeCreated=21:30:00+02:00'];
const VIDEO = [
  '-XMP-exif:DateTimeOriginal=2026:07:14 21:30:00+02:00', '-XMP-xmp:CreateDate=2026:07:14 21:30:00+02:00',
  '-XMP-digiKam:TagsList=Lieux/France/Paris', '-XMP-dc:Subject=Paris', '-XMP-dc:Title=Vidéo', '-XMP-dc:Description=Desc',
  '-XMP-xmp:Rating=3', '-XMP-dc:Creator=Yann Blanché', '-XMP-dc:Rights=© 2026', '-XMP-exif:GPSLatitude=48.8535', '-XMP-exif:GPSLongitude=2.3487',
  '-XMP-photoshop:City=Paris',
  '-Keys:CreationDate=2026:07:14 21:30:00+02:00', '-Keys:GPSCoordinates=48.8535, 2.3487, 35', '-UserData:GPSCoordinates=48.8535, 2.3487',
  '-ItemList:Title=Titre IL', '-ItemList:Comment=Commentaire IL', '-ItemList:Artist=Yann', '-ItemList:Copyright=© IL',
];

async function write(name, data, args) {
  const argfile = args.map(a => (/[\n\\]/.test(a) ? '#[CSTR]' + a.replace(/\\/g, '\\\\').replace(/\n/g, '\\n') : a));
  // run() passes its arguments through an argfile: #[CSTR] lines carry the newlines
  const r = await run(['-m', ...argfile, '-o', '/out_' + name, '/' + name], [{ path: '/' + name, data }], ['/out_' + name]);
  const out = r.outputs['/out_' + name];
  if (!out || !out.byteLength) throw new Error(`no output for ${name}: ${r.stderr}`);
  return new Uint8Array(out);
}

// Base images in the other formats the page opens
if (!existsSync(`${OUT}/base.png`)) execFileSync('python3', ['-c', `
from PIL import Image
im = Image.new('RGB', (64, 48), (90, 120, 200))
im.save('${OUT}/base.png'); im.save('${OUT}/base.webp'); im.save('${OUT}/base.tif')`]);

const files = [];
const fx = (n) => new Uint8Array(readFileSync('tests/fixtures/' + n));
const plan = [
  ['rich.jpg', fx('PHOTO_0003.jpg'), [...PHOTO, ...IPTC]],
  ['rich.heic', fx('IMG_0001.heic'), PHOTO],
  ['rich.png', new Uint8Array(readFileSync(`${OUT}/base.png`)), PHOTO],
  ['rich.webp', new Uint8Array(readFileSync(`${OUT}/base.webp`)), PHOTO],
  ['rich.tif', new Uint8Array(readFileSync(`${OUT}/base.tif`)), [...PHOTO, ...IPTC]],
  ['rich.mp4', fx('VID_0001.mp4'), VIDEO],
  ['rich.mov', fx('IMG_0005.mov'), VIDEO],
];
for (const [name, data, args] of plan) {
  try { writeFileSync(`${OUT}/${name}`, await write(name, data, args)); files.push(`${OUT}/${name}`); }
  catch (e) { console.log(`SKIP ${name}: ${e.message.split('\n')[0]}`); }
}
for (const n of ['20261120_184512.heic', 'IMG_0001.heic', 'IMG_0002.heic', 'IMG_0005.mov', 'MOTION_0006.jpg', 'MOTION_0008.heic',
  'PHOTO_0003.jpg', 'PXL_0007.MP.jpg', 'VID_0001.mp4', 'CAM_0009.MTS']) files.push('tests/fixtures/' + n);
files.push(`.cache/exiftool-${JSON.parse(readFileSync('package.json')).config.exiftool}/t/images/M2TS.mts`); // a Canon

const native = new Map(execFileSync('java', ['-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-jar', JAR, ...files], { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] })
  .trim().split('\n').map(l => JSON.parse(l)).map(o => [o.file, o]));

const norm = (v) => {
  if (Array.isArray(v)) return v.length === 1 ? norm(v[0]) : v.map(norm);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).sort().map(([k, x]) => [k, norm(x)]));
  if (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v)) && !/^\+/.test(v.trim())) return Math.round(Number(v) * 1e6) / 1e6;
  if (typeof v === 'number') return Math.round(v * 1e6) / 1e6;
  return typeof v === 'string' ? v.trim() : v;
};
let fails = 0, checked = 0;
for (const f of files) {
  const data = new Uint8Array(readFileSync(f));
  const p = '/f.' + f.split('.').pop();
  const r = /\.mts$/i.test(f) ? null : await run(['-json', '-G1', '-n', '-m', '-struct', ...READ_TAGS.map(t => '-' + t), p], [{ path: p, data }]);
  const et = r ? JSON.parse(r.stdout)[0] : await mtsMeta(new Blob([data])); // camcorder videos: src/mts.js
  const n = native.get(f);
  const kt = n.meta;
  if (kt._error) { console.log(`ERROR ${f}: ${kt._error}`); fails++; }
  const diffs = [];
  for (const k of KEYS) {
    if (k === 'File:FileType') continue;
    const a = norm(et[k]), b = norm(kt[k]);
    if (a === undefined && b === undefined) continue;
    checked++;
    if (JSON.stringify(a) !== JSON.stringify(b)) diffs.push(`  ${k}\n    exiftool: ${JSON.stringify(a)}\n    kotlin:   ${JSON.stringify(b)}`);
  }
  // ExifTool's file type, as the page tests it (photo or video)
  const vid = (t) => /^(MP4|MOV|M4V|3GP|3G2|M2TS)$/i.test(String(t || ''));
  if (vid(et['File:FileType']) !== vid(kt['File:FileType'])) diffs.push(`  File:FileType ${et['File:FileType']} / ${kt['File:FileType']}`);
  console.log(`${diffs.length ? 'FAIL' : 'ok  '} ${f} (${n.ms.toFixed(1)} ms)`);
  if (diffs.length) { fails++; console.log(diffs.join('\n')); }
}
console.log(`${checked} values compared, ${fails} file(s) with differences`);
process.exit(fails ? 1 : 0);
