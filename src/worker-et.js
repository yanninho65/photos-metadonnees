// Web Worker running ExifTool (Perl compiled to WebAssembly).
// zeroperl-ts picks its browser code path only when `window` and `document` exist,
// so give the worker scope those two names before anything runs.
self.window = self;
self.document = self.document || {};

import { init, run } from './etcore.mjs';
import { stripMotionJpeg, stripMotionHeicSef } from './motion.js';
import { RAW_ARGS, rawRows } from './raw.js';

// A 1x1 JPEG used as a carrier file for place lookups.
const TINY_JPEG_B64 =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDz+iiigD//2Q==';

let ready = null;

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const gunzip = (gz) => new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();

async function ensure(gz, libGz) {
  if (!ready) {
    ready = (async () => {
      const [wasm, lib] = await Promise.all([gunzip(gz), gunzip(libGz)]);
      await init(async () => new Response(wasm.slice(0), { headers: { 'Content-Type': 'application/wasm' } }), new Uint8Array(lib));
    })();
  }
  return ready;
}

export const READ_TAGS = [
  '-File:FileType', '-File:ImageWidth', '-File:ImageHeight', '-EXIF:Orientation', '-EXIF:Make', '-EXIF:Model',
  '-EXIF:DateTimeOriginal', '-EXIF:CreateDate', '-EXIF:ModifyDate',
  '-EXIF:OffsetTimeOriginal', '-EXIF:OffsetTime', '-EXIF:OffsetTimeDigitized',
  '-XMP-exif:DateTimeOriginal', '-XMP-photoshop:DateCreated', '-XMP-xmp:CreateDate',
  '-IPTC:DateCreated', '-IPTC:TimeCreated',
  '-XMP-digiKam:TagsList', '-XMP-lr:HierarchicalSubject', '-XMP-microsoft:LastKeywordXMP', '-XMP-dc:Subject',
  '-IPTC:Keywords', '-EXIF:XPKeywords',
  '-XMP-dc:Title', '-IPTC:ObjectName', '-EXIF:XPTitle', '-XMP-acdsee:Caption',
  '-XMP-dc:Description', '-EXIF:ImageDescription', '-IPTC:Caption-Abstract',
  '-EXIF:UserComment', '-EXIF:XPComment', '-XMP-exif:UserComment', '-XMP-tiff:ImageDescription', '-XMP-acdsee:Notes',
  '-XMP-xmp:Rating', '-XMP-microsoft:RatingPercent', '-EXIF:Rating', '-EXIF:RatingPercent',
  '-XMP-dc:Creator', '-EXIF:Artist', '-IPTC:By-line', '-XMP-tiff:Artist', '-EXIF:XPAuthor',
  '-XMP-dc:Rights', '-EXIF:Copyright', '-IPTC:CopyrightNotice',
  '-GPS:GPSLatitude', '-GPS:GPSLatitudeRef', '-GPS:GPSLongitude', '-GPS:GPSLongitudeRef',
  '-GPS:GPSAltitude', '-GPS:GPSAltitudeRef',
  '-XMP-exif:GPSLatitude', '-XMP-exif:GPSLongitude', '-XMP-exif:GPSAltitude', '-XMP-exif:GPSAltitudeRef',
  '-XMP-photoshop:City', '-XMP-photoshop:State', '-XMP-photoshop:Country',
  '-XMP-iptcCore:Location', '-XMP-iptcCore:CountryCode',
  '-IPTC:City', '-IPTC:Sub-location', '-IPTC:Province-State',
  '-IPTC:Country-PrimaryLocationName', '-IPTC:Country-PrimaryLocationCode',
  '-XMP-mwg-rs:RegionInfo', '-XMP-MP:RegionInfoMP',
  // Motion photos (Samsung, Google): flags and the Google container items; Samsung trailer block name
  '-XMP-GCamera:MotionPhoto', '-XMP-GCamera:MicroVideo', '-XMP-GContainer:ContainerDirectory', '-Samsung:EmbeddedVideoType',
  '-IFD1:ThumbnailImage',
  // Videos (MP4/MOV): QuickTime header (UTC), Apple Keys, Android/QuickTime user data, iTunes-style item list
  '-QuickTime:CreateDate', '-QuickTime:Duration', '-QuickTime:ImageWidth', '-QuickTime:ImageHeight',
  '-Keys:CreationDate', '-Keys:GPSCoordinates', '-Keys:Make', '-Keys:Model',
  '-UserData:GPSCoordinates', '-UserData:Title', '-ItemList:GPSCoordinates',
  '-ItemList:Title', '-ItemList:Comment', '-ItemList:Description', '-ItemList:Artist', '-ItemList:Copyright',
];

async function readBatch(files) {
  const inputs = files.map((f, i) => ({ path: `/in${i}.${f.ext}`, data: f.file }));
  const args = ['-json', '-G1', '-n', '-b', '-m', '-struct', ...READ_TAGS, ...inputs.map(f => f.path)];
  const r = await run(args, inputs);
  let parsed = [];
  try { parsed = JSON.parse(r.stdout || '[]'); } catch (e) { parsed = []; }
  const byPath = new Map(parsed.map(o => [o.SourceFile, o]));
  return files.map((f, i) => ({ key: f.key, meta: byPath.get(inputs[i].path) || null }));
}

// Every tag of one file, for the raw metadata view (src/raw.js).
async function readRaw(file, ext, name, modified) {
  const p = `/raw.${ext}`;
  const r = await run([...RAW_ARGS, p], [{ path: p, data: file }]);
  let o = null;
  try { o = JSON.parse(r.stdout || '[]')[0] || null; } catch (e) { o = null; }
  if (!o) throw new Error((r.stderr || 'ExifTool n\'a rien renvoyé').trim());
  return { rows: rawRows(o, { name, modified }), warnings: (r.stderr || '').trim() };
}

// stripMotion: remove the video of a motion photo first (see motion.js); ExifTool then removes the XMP flags.
async function write(file, ext, args, stripMotion) {
  if (stripMotion) {
    const b = new Uint8Array(await file.arrayBuffer());
    if (/^jpe?g$/i.test(ext)) {
      const s = stripMotionJpeg(b);
      if (!s) throw new Error('vidéo de la photo animée introuvable dans le fichier');
      file = s;
    } else file = stripMotionHeicSef(b);
  }
  const inPath = `/src.${ext}`;
  const outPath = `/dst.${ext}`;
  const r = await run(['-m', ...args, '-o', outPath, inPath], [{ path: inPath, data: file }], [outPath]);
  const buf = r.outputs[outPath];
  if (!buf || !buf.byteLength) {
    throw new Error((r.stderr || r.stdout || 'ExifTool n\'a pas produit de fichier').trim());
  }
  return { buf, warnings: (r.stderr || '').trim() };
}

async function geoReverse(lat, lon) {
  const p = '/geo.jpg';
  const r = await run(['-json', '-n', '-api', `geolocation=${lat},${lon}`, '-Geolocation*', p],
    [{ path: p, data: b64ToBytes(TINY_JPEG_B64) }]);
  try { return JSON.parse(r.stdout)[0] || null; } catch { return null; }
}

// Time zone of the nearest city of ExifTool's database for each [lat, lon] (one ExifTool run in all,
// then plain JavaScript), so the zones of a whole selection are found at once.
async function geoZones(points) {
  const db = await loadGeoDB();
  return points.map(([lat, lon]) => {
    const c = Math.cos(lat * Math.PI / 180);
    let best = null, bd = Infinity;
    for (const r of db) {
      const dy = r.lat - lat;
      let dx = Math.abs(r.lon - lon); if (dx > 180) dx = 360 - dx;
      dx *= c;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = r; }
    }
    return best && best.timeZone ? { zone: best.timeZone, city: best.city, country: best.country } : null;
  });
}

let geoDB = null;
function norm(s) { return (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-'’]/g, ' ').replace(/\s+/g, ' ').trim(); }

async function loadGeoDB() {
  if (geoDB) return geoDB;
  const r = await run(['-listgeo']);
  const rows = [];
  for (const line of (r.stdout || '').split(/\r?\n/)) {
    if (!line || line.startsWith('Geolocation database') || line.startsWith('City,')) continue;
    const c = parseCsvLine(line);
    if (c.length < 10) continue;
    rows.push({ city: c[0], region: c[1], subregion: c[2], countryCode: c[3], country: c[4], timeZone: c[5],
      population: Number(c[7]) || 0, lat: Number(c[8]), lon: Number(c[9]), key: norm(c[0]),
      area: norm([c[1], c[2], c[3], c[4]].join(' ')) });
  }
  geoDB = rows;
  return rows;
}

async function geoSearch(query) {
  const db = await loadGeoDB();
  const [namePart, ...rest] = query.split(',');
  const q = norm(namePart), filt = rest.map(norm).filter(Boolean);
  if (!q) return [];
  const hits = [];
  for (const r of db) {
    if (!r.key.startsWith(q)) continue;
    if (filt.length && !filt.every(f => r.area.includes(f) || norm(r.countryCode) === f)) continue;
    hits.push(r);
  }
  hits.sort((a, b) => (b.key === q) - (a.key === q) || b.population - a.population);
  return hits.slice(0, 25).map(({ key, area, ...o }) => o);
}

function parseCsvLine(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

// Calls are serialised: the Perl interpreter handles one command at a time.
let chain = Promise.resolve();
self.onmessage = (ev) => {
  const msg = ev.data;
  chain = chain.then(async () => {
    try {
      if (msg.type === 'init') { await ensure(msg.gz, msg.lib); self.postMessage({ id: msg.id, ok: true }); return; }
      await ready;
      if (msg.type === 'read') {
        const res = await readBatch(msg.files);
        self.postMessage({ id: msg.id, ok: true, result: res });
      } else if (msg.type === 'readRaw') {
        self.postMessage({ id: msg.id, ok: true, result: await readRaw(msg.file, msg.ext, msg.name, msg.modified) });
      } else if (msg.type === 'write') {
        const res = await write(msg.file, msg.ext, msg.args, msg.stripMotion);
        self.postMessage({ id: msg.id, ok: true, result: res }, [res.buf]);
      } else if (msg.type === 'geoReverse') {
        self.postMessage({ id: msg.id, ok: true, result: await geoReverse(msg.lat, msg.lon) });
      } else if (msg.type === 'geoZones') {
        self.postMessage({ id: msg.id, ok: true, result: await geoZones(msg.points) });
      } else if (msg.type === 'geoSearch') {
        self.postMessage({ id: msg.id, ok: true, result: await geoSearch(msg.query) });
      }
    } catch (e) {
      let error = String(e && e.message || e);
      if (/allocation failed|out of memory|invalid (typed )?array length/i.test(error))
        error = 'fichier trop volumineux pour la mémoire du navigateur';
      self.postMessage({ id: msg.id, ok: false, error });
    }
  });
};
