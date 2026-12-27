// Web Worker running ExifTool (Perl compiled to WebAssembly).
// zeroperl-ts picks its browser code path only when `window` and `document` exist,
// so give the worker scope those two names before anything runs.
self.window = self;
self.document = self.document || {};

import { init, run } from './etcore.mjs';
import { stripMotionJpeg, stripMotionHeicSef, repointVideo } from './motion.js';
import { RAW_ARGS, rawRows } from './raw.js';
import { READ_TAGS } from './readtags.js';
import { checkFiles, mendExif, writeError, HEAD_FIX, VIDEO_FIX } from './check.js';
import { MTS_EXTS, mtsMeta } from './mts.js';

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
      // A phone's browser gives a worker less memory: recreate the interpreter sooner there.
      const phone = /Android|iPhone|iPad|Mobile/i.test(self.navigator && self.navigator.userAgent || '');
      await init(async () => new Response(wasm.slice(0), { headers: { 'Content-Type': 'application/wasm' } }), new Uint8Array(lib),
        (phone ? 384 : 768) * 1024 * 1024);
    })();
  }
  return ready;
}


// The file with its EXIF header put right when another program repeated it (check.js), else itself
const mended = async (file, ext) => (/^jpe?g$/i.test(ext) && await mendExif(file)) || file;

async function readBatch(all) {
  const files = all.filter(f => !MTS_EXTS.includes(f.ext)), mts = all.filter(f => MTS_EXTS.includes(f.ext)); // camcorder videos: mts.js
  const cams = await Promise.all(mts.map(async f => ({ key: f.key, meta: await mtsMeta(f.file) })));
  if (!files.length) return cams;
  const inputs = await Promise.all(files.map(async (f, i) => ({ path: `/in${i}.${f.ext}`, data: await mended(f.file, f.ext) })));
  const args = ['-json', '-G1', '-n', '-b', '-m', '-struct', ...READ_TAGS, ...inputs.map(f => f.path)];
  const r = await run(args, inputs);
  let parsed = [];
  try { parsed = JSON.parse(r.stdout || '[]'); } catch (e) { parsed = []; }
  const byPath = new Map(parsed.map(o => [o.SourceFile, o]));
  return files.map((f, i) => ({ key: f.key, meta: byPath.get(inputs[i].path) || null })).concat(cams);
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
// Every file written: the address of the video of a Samsung motion photo and a repeated EXIF header are put right (VIDEO_FIX, HEAD_FIX
// alone: nothing else changes).
async function write(file, ext, args, stripMotion) {
  file = await mended(file, ext);
  if (args.includes(HEAD_FIX)) { args = args.filter(a => a !== HEAD_FIX); if (!args.length && !stripMotion) return { buf: await file.arrayBuffer(), warnings: '' }; }
  if (args.includes(VIDEO_FIX)) {
    args = args.filter(a => a !== VIDEO_FIX);
    if (!args.length) { const buf = await file.arrayBuffer(); repointVideo(new Uint8Array(buf)); return { buf, warnings: '' }; }
  }
  if (stripMotion) {
    const b = new Uint8Array(await file.arrayBuffer());
    // No video left (removed by another program): the file is kept as is, only its flags go
    file = /^jpe?g$/i.test(ext) ? stripMotionJpeg(b) || b : stripMotionHeicSef(b);
  }
  const inPath = `/src.${ext}`;
  const outPath = `/dst.${ext}`;
  const r = await run(['-m', ...args, '-o', outPath, inPath], [{ path: inPath, data: file }], [outPath]);
  const failed = writeError(r); if (failed) throw new Error(failed); // its output is not the file asked for
  const buf = r.outputs[outPath];
  if (!buf || !buf.byteLength) {
    throw new Error((r.stderr || r.stdout || 'ExifTool n\'a pas produit de fichier').trim());
  }
  repointVideo(new Uint8Array(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength));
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
    if (!best || !best.timeZone) return null;
    // A district listed as a city (Intendente in Lisbon): the large city around it, in the same region
    for (const r of db) {
      if (r.population < 100000 || r.population < best.population * 20 || r.countryCode !== best.countryCode || r.region !== best.region) continue;
      const max = (r.population > 1e6 ? 5 : r.population > 3e5 ? 4 : 3) / 111.2, dy = r.lat - lat, dx = (r.lon - lon) * c;
      if (dx * dx + dy * dy < max * max) { bd = dx * dx + dy * dy; best = r; }
    }
    return { zone: best.timeZone, city: best.city, region: best.region, country: best.country, cc: best.countryCode, km: Math.round(Math.sqrt(bd) * 1112) / 10 };
  });
}

// Names written on photos, against their positions. list: [{ lat, lon, city: [spellings], state: [spellings] }] →
// [{ cc: countries around, city, state }], city / state: 'here' (city within 30 km, region within 20 km), 'sub' (name of a
// department around), 'away' (known elsewhere; a city only when large: many villages share a name), '' (not known).
const PLACE_KM = { city: 30, area: 20 }, CITY_KNOWN = 20000;
let geoNames = null;
const sameName = (a, b) => a === b || (a.length > 3 && b.length > 3 && (a.startsWith(b) ? /[\s,(]/.test(a[b.length]) : b.startsWith(a) && /[\s,(]/.test(b[a.length])));
async function placesAround(list) {
  const db = await loadGeoDB();
  if (!geoNames) {
    geoNames = { big: new Set(), area: new Set() };
    for (const r of db) { r.rk = norm(r.region); r.sk = norm(r.subregion); if (r.population >= CITY_KNOWN) geoNames.big.add(r.key); geoNames.area.add(r.rk); geoNames.area.add(r.sk); }
  }
  return list.map(({ lat, lon, city, state }) => {
    const c = Math.cos(lat * Math.PI / 180), max = PLACE_KM.city / 111.2, cc = new Set(), cs = city.map(norm).filter(Boolean), ss = state.map(norm).filter(Boolean);
    let town = '', area = '';
    for (const r of db) {
      const dy = r.lat - lat; if (dy > max || dy < -max) continue;
      let dx = Math.abs(r.lon - lon); if (dx > 180) dx = 360 - dx; dx *= c; if (dx > max) continue;
      const km = Math.sqrt(dx * dx + dy * dy) * 111.2; if (km > PLACE_KM.city) continue;
      if (cs.some(x => sameName(x, r.key))) town = 'here';
      if (km > PLACE_KM.area) continue;
      cc.add(r.countryCode);
      if (ss.some(x => sameName(x, r.rk))) area = 'here'; else if (!area && ss.some(x => x === r.sk)) area = 'sub';
    }
    return { cc: [...cc], city: town || (cs.some(x => geoNames.big.has(x)) ? 'away' : ''), state: area || (ss.some(x => geoNames.area.has(x)) ? 'away' : '') };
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
const HANDLERS = {
  read: (m) => readBatch(m.files),
  readRaw: (m) => readRaw(m.file, m.ext, m.name, m.modified),
  write: (m) => write(m.file, m.ext, m.args, m.stripMotion),
  check: (m) => checkFiles(run, m.files),
  geoReverse: (m) => geoReverse(m.lat, m.lon),
  geoZones: (m) => geoZones(m.points),
  placesAround: (m) => placesAround(m.list),
  geoSearch: (m) => geoSearch(m.query),
};
let chain = Promise.resolve();
self.onmessage = (ev) => {
  const msg = ev.data;
  chain = chain.then(async () => {
    try {
      if (msg.type === 'init') { await ensure(msg.gz, msg.lib); self.postMessage({ id: msg.id, ok: true }); return; }
      await ready;
      const fn = HANDLERS[msg.type]; if (!fn) return;
      const result = await fn(msg);
      // A written file is handed over without a copy.
      self.postMessage({ id: msg.id, ok: true, result }, msg.type === 'write' ? [result.buf] : []);
    } catch (e) {
      let error = String(e && e.message || e);
      if (/allocation failed|out of memory|invalid (typed )?array length/i.test(error))
        error = 'fichier trop volumineux pour la mémoire du navigateur';
      self.postMessage({ id: msg.id, ok: false, error });
    }
  });
};
