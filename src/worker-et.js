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

// A district listed as a city (Glover Park in Washington, Intendente in Lisbon, Paris 15 Vaugirard) → its city, else null
const PARIS_PART = /^Paris \d/;
// Outlines of the 20 arrondissements, in order (lat, lon from 48.8, 2.2 in 1/10000 of a degree)
const PARIS_LINES = '630,1208 689,1252 694,1251 699,1280 683,1303 634,1509 571,1474 570,1469 554,1460 540,1445 552,1424 568,1405 585,1372 597,1315|720,1400 707,1479 693,1543 634,1510 683,1303 697,1282 699,1281|679,1624 664,1648 632,1667 558,1685 564,1643 573,1616 588,1586 601,1568 612,1534 620,1502 693,1542|460,1646 486,1609 508,1547 520,1501 533,1469 540,1446 554,1460 570,1470 571,1473 620,1502 612,1533 602,1568 587,1586 573,1617 564,1643 559,1684 528,1692 470,1663|368,1518 376,1455 396,1365 503,1426 538,1442 540,1445 533,1469 520,1502 508,1548 486,1610 450,1660 444,1649 400,1618|469,1165 479,1190 503,1241 516,1270 520,1287 563,1316 592,1339 585,1375 568,1406 552,1425 540,1445 538,1442 503,1426 396,1365 451,1200|458,1095 472,1073 582,899 619,948 635,1002 638,1183 597,1315 592,1338 563,1316 544,1304 527,1293 518,1285 516,1271 478,1193 459,1137 452,1114|646,1016 651,999 687,988 712,973 733,955 732,946 737,940 743,944 743,954 778,978 780,976 785,980 783,988 805,1090 813,1166 835,1272 759,1268 754,1266 738,1270 733,1269 726,1263 725,1265 695,1258 694,1252 690,1253 631,1208 638,1183 635,1017|820,1396 838,1495 807,1499 789,1492 772,1490 757,1481 739,1479 707,1479 720,1400 696,1258 725,1265 726,1263 733,1269 738,1270 754,1266 760,1268 834,1272 836,1279 847,1295 823,1374|841,1688 833,1691 826,1702 786,1703 781,1708 776,1706 721,1770 706,1729 678,1642 672,1635 679,1624 693,1543 707,1479 739,1478 758,1482 773,1490 792,1493 807,1499 838,1495 845,1592 844,1648|671,1832 661,1838 628,1875 584,1897 576,1922 565,1943 513,1984 487,1992 481,1991 484,1959 502,1843 505,1800 525,1715 532,1703 531,1692 632,1667 664,1647 673,1635 678,1642 721,1769|468,2145 365,2125 343,2096 337,2141 359,2221 406,2202 421,2193 436,2200 445,2218 418,2245 406,2384 445,2392 444,2408 460,2408 459,2466 449,2463 441,2555 422,2633 365,2698 341,2691 315,2652 276,2643 273,2660 230,2648 195,2626 172,2589 170,2539 182,2486 184,2375 196,2373 226,2319 242,2276 242,2220 241,2197 246,2173 250,2111 270,2067 293,2035 297,2011 280,1956 272,1907 265,1886 461,1645 470,1664 531,1692 531,1704 524,1715 504,1802 501,1845 483,1960|383,1420 376,1454 371,1489 367,1519 400,1619 444,1649 450,1660 265,1886 253,1853 215,1788 161,1633 164,1568 175,1544 180,1517 164,1468 164,1440 176,1441 194,1446 203,1439 215,1424 237,1415 264,1416 314,1413 319,1411|254,1015 415,1210 410,1215 437,1246 397,1364 383,1421 320,1411 288,1415 256,1416 233,1415 213,1425 201,1440 194,1446 176,1442 165,1441 168,1357 185,1329|275,924 338,770 304,743 298,750 290,728 281,706 282,678 311,673 336,706 353,692 347,662 352,641 490,782 557,876 583,900 459,1093 453,1113 468,1165 452,1200 436,1246 410,1216 416,1209 255,1015|783,801 739,949 712,974 684,990 653,999 646,1016 634,1018 617,941 576,889 543,860 480,774 351,640 357,579 393,539 454,548 455,503 483,417 486,273 555,259 665,316 705,393 763,467 742,551 805,582|784,800 828,832 884,918 896,977 951,1062 982,1141 1006,1219 1008,1301 876,1256 835,1272 813,1169 804,1087 782,981 739,950|1007,1704 967,1704 954,1718 945,1703 876,1671 866,1666 844,1647 844,1588 837,1495 819,1397 823,1373 844,1295 835,1279 834,1272 876,1256 1008,1302 1013,1532|779,2087 760,2023 753,1953 755,1902 745,1877 746,1865 739,1847 722,1768 781,1704 828,1702 833,1689 841,1687 844,1647 867,1668 902,1683 945,1703 955,1717 966,1703 1008,1704 1003,1769 1007,1885 998,1920 982,1938 859,1972 818,2019 801,2066|653,2133 591,2141 538,2140 526,2147 510,2153 468,2144 481,1990 488,1993 513,1984 565,1944 585,1896 630,1874 662,1835 671,1832 722,1768 740,1850 747,1865 745,1879 755,1904 752,1953 760,2022 779,2086 743,2110 711,2134'.split('|').map(l => l.split(' ').map(x => x.split(',').map(v => v / 1e4)));
function parisPart(lat, lon) { // → 1 to 20, 0 = not in Paris
  const y = lat - 48.8, x = lon - 2.2; if (y < 0 || y > 0.12 || x < 0 || x > 0.3) return 0;
  return 1 + PARIS_LINES.findIndex(l => { let hit = false; for (let i = 0, k = l.length - 1; i < l.length; k = i++) { const [a, b] = l[i], [c, d] = l[k]; if ((a > y) !== (c > y) && x < (d - b) * (y - a) / (c - a) + b) hit = !hit; } return hit; });
}
function cityAround(db, p, lat, lon, c) {
  if (p.countryCode === 'FR' && PARIS_PART.test(p.city)) return db.find(r => r.city === 'Paris' && r.countryCode === 'FR');
  if (p.countryCode === 'US' && p.region === 'District of Columbia') return p.city === 'Washington' ? null : db.find(r => r.city === 'Washington' && r.region === p.region) || null;
  let best = null, pull = 0;
  for (const r of db) {
    if (r.lat > lat + 0.14 || r.lat < lat - 0.14 || r.part || r.population < 20000 || r.countryCode !== p.countryCode || r.region !== p.region || r.population <= p.population || PARIS_PART.test(r.city)) continue;
    const big = r.population > 1e6 ? 2 : r.population > 3e5 ? 1 : 0, sure = p.part && r.subregion === p.subregion; // sure = known as a district: looked for farther
    if (!sure && (r.population < 100000 || r.population < p.population * 20)) continue;
    const max = (sure ? [6, 10, 15] : [3, 4, 5])[big] / 111.2, dy = r.lat - lat, dx = (r.lon - lon) * c, d = dx * dx + dy * dy;
    if (d < max * max && r.population / (d + 1e-5) > pull) { pull = r.population / (d + 1e-5); best = r; }
  }
  return best;
}

// Where the city itself is the nearest: the district closest to the position, if one is near
function partNear(db, city, lat, lon, c) {
  if (city.population < 100000) return null; let best = null, bd = (2 / 111.2) ** 2;
  for (const r of db) if (r.part && r.countryCode === city.countryCode && r.region === city.region && r.population < city.population) { const dy = r.lat - lat, dx = (r.lon - lon) * c, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = r; } }
  return best;
}
// Districts of the city of a position, the nearest first → names (Paris: the one it is in)
async function geoParts(lat, lon) {
  const [z] = await geoZones([[lat, lon]]); if (!z) return []; if (z.city === 'Paris' && z.cc === 'FR') return z.part ? [z.part] : [];
  const db = geoDB, c = Math.cos(lat * Math.PI / 180), far = (r) => Math.hypot(r.lat - lat, (r.lon - lon) * c) * 111.2;
  return db.filter(r => r.countryCode === z.cc && r.region === z.region && r.city !== z.city && far(r) < 6).sort((a, b) => far(a) - far(b)).slice(0, 25)
    .filter(r => { const t = cityAround(db, r, r.lat, r.lon, c); return t && t.city === z.city; }).slice(0, 10).map(r => r.city);
}

// Time zone of the nearest city of ExifTool's database for each [lat, lon] (one ExifTool run in all,
// then plain JavaScript), so the zones of a whole selection are found at once.
async function geoZones(points) {
  const db = await loadGeoDB();
  return points.map(([lat, lon]) => {
    const c = Math.cos(lat * Math.PI / 180);
    let best = null, bd = Infinity;
    const part = parisPart(lat, lon), start = `Paris ${String(part).padStart(2, '0')} `;
    for (const r of db) {
      if (r.countryCode === 'FR' && r.subregion === 'Paris' && !(part && r.city.startsWith(start))) continue; // Paris: by its outlines
      if (part && r.subregion !== 'Paris') continue;
      const dy = r.lat - lat;
      let dx = Math.abs(r.lon - lon); if (dx > 180) dx = 360 - dx;
      dx *= c;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = r; }
    }
    if (!best || !best.timeZone) return null;
    const near = best, city = cityAround(db, best, lat, lon, c), quarter = city ? near : partNear(db, best, lat, lon, c); if (city) { best = city; bd = ((city.lon - lon) * c) ** 2 + (city.lat - lat) ** 2; }
    return { zone: best.timeZone, city: best.city, region: best.region, country: best.country, cc: best.countryCode, ...(quarter ? { part: quarter.city } : {}), km: Math.round(Math.sqrt(bd) * 1112) / 10 };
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
    rows.push({ city: c[0], region: c[1], subregion: c[2], countryCode: c[3], country: c[4], timeZone: c[5], part: c[6] === 'PPLX',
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
  geoParts: (m) => geoParts(m.lat, m.lon),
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
