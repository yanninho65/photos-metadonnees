/* Photo metadata editor: digiKam-compatible fields, written by ExifTool (WebAssembly).
   Runs entirely in the browser; files are read and saved in place through the
   File System Access API. */
'use strict';
import { LIB_KINDS, libEmpty, libNormalize, libMerge, libKeys, mergeDescriptors, descDist, descKey, FACE_X_MAX } from './library.js';
import { rawTabs } from './raw.js';
import { READ_TAGS } from './readtags.js';
import { motionVideo } from './motion.js';
import { MTS_EXTS, HEAD_BYTES, mtsToMp4, pieces, emptyMp4, metaBoxes, crc } from './mts.js';
import { REPAIRS, VIDEO_FIX, ZONE_FIX, splitVersion, versionArgs } from './check.js';
import { FP_SIDE, fingerprint, likeness, alikePairs, groupPairs, jpegPicture, mdatRange } from './dups.js';
import { loadNets, useWasm, facesOf, faceThumb } from './facecore.js';

// ---------------------------------------------------------------------------
// Workers
// ---------------------------------------------------------------------------
function makeWorker(...ids) { // scripts of the page, one after the other
  const u = URL.createObjectURL(new Blob(ids.map(id => document.getElementById(id).textContent + '\n'), { type: 'text/javascript' }));
  const w = new Worker(u); setTimeout(() => URL.revokeObjectURL(u), 60000);
  return w;
}

class WorkerClient {
  constructor(worker) {
    this.w = worker; this.seq = 0; this.pending = new Map();
    worker.onmessage = (ev) => {
      const { id, ok, result, error } = ev.data;
      const p = this.pending.get(id); if (!p) return;
      this.pending.delete(id);
      ok ? p.resolve(result) : p.reject(new Error(error));
    };
    worker.onerror = (ev) => {
      for (const p of this.pending.values()) p.reject(new Error(ev.message || 'Erreur du module'));
      this.pending.clear();
    };
  }
  call(msg, transfer = []) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.w.postMessage({ ...msg, id }, transfer);
    });
  }
}

let et = null, etReady = null;

function b64ToBytes(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// A large binary of the page: inside it (base64), or in the app a file beside it (scripts/apk-assets.mjs)
const partBytes = async (el) => el.dataset.src ? new Uint8Array(await (await fetch(el.dataset.src)).arrayBuffer()) : b64ToBytes(el.textContent);
// What the phone does itself in the Android app (android/shim.js), {} in a browser; address of a photo for it, or null
const nat = () => (window.PhotosMetaApk && window.PhotosMetaApk.native) || {};
const natUri = (it) => (it.src && it.src.media) || null;

function startEngines() {
  if (etReady) return etReady;
  heifDecoder();
  return startEt();
}
async function initEt(w) {
  const [gz, lib] = await Promise.all(['wasm-perl', 'exiftool-lib'].map(id => partBytes(document.getElementById(id))));
  await w.call({ type: 'init', gz, lib }, [gz.buffer, lib.buffer]);
  return w;
}
const newEt = () => new WorkerClient(makeWorker('worker-et'));
function startEt() {
  et = newEt();
  return etReady = initEt(et);
}
// The ExifTool engine out of memory (WebAssembly trap) after the worker's own retry: a new worker, with all its memory free.
const ENGINE_BROKEN = /memory access out of bounds|out of bounds|unreachable|RuntimeError|Erreur du module|trop volumineux pour la mémoire/i;
async function restartEt() {
  const old = et;
  try { old.w.terminate(); } catch {}
  for (const p of old.pending.values()) p.reject(new Error('moteur ExifTool redémarré'));
  old.pending.clear();
  rawCache.clear();
  await startEt();
}
// An ExifTool call (read, write); a broken engine is restarted and the call tried once more.
async function etCall(msg) {
  await startEngines();
  try { return await et.call(msg); }
  catch (e) {
    if (!ENGINE_BROKEN.test(e && e.message || '')) throw e;
    await restartEt();
    return et.call(msg);
  }
}
const etGeo = async (msg) => { await startEngines(); return et.call(msg); };
const etWrite = (msg) => etCall({ type: 'write', ...msg });

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const VIDEO_EXTS = ['mp4', 'mov', 'm4v', '3gp', ...MTS_EXTS];
const isMts = (it) => MTS_EXTS.includes(it.ext); // camcorder video: shown, renamed, converted; nothing can be written in it
const EXTS = ['heic', 'heif', 'hif', 'jpg', 'jpeg', 'png', 'tif', 'tiff', 'webp', 'dng', ...VIDEO_EXTS];
const isVideo = (it) => VIDEO_EXTS.includes(it.ext);
// Time zone of this computer: the local time shown for a video that only holds UTC dates.
const LOCAL_ZONE = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
const IPTC_EXTS = ['jpg', 'jpeg', 'tif', 'tiff'];
const HEIF_EXTS = ['heic', 'heif', 'hif'];
const BROWSER_IMG = ['jpg', 'jpeg', 'png', 'webp'];
const BACKUP_DIR = '_originaux';
// ISO 3166 alpha-2 -> alpha-3 (IPTC country codes have 3 letters)
const ISO3 = {"AW":"ABW","AF":"AFG","AO":"AGO","AI":"AIA","AX":"ALA","AL":"ALB","AD":"AND","AE":"ARE","AR":"ARG","AM":"ARM","AS":"ASM","AQ":"ATA","TF":"ATF","AG":"ATG","AU":"AUS","AT":"AUT","AZ":"AZE","BI":"BDI","BE":"BEL","BJ":"BEN","BQ":"BES","BF":"BFA","BD":"BGD","BG":"BGR","BH":"BHR","BS":"BHS","BA":"BIH","BL":"BLM","BY":"BLR","BZ":"BLZ","BM":"BMU","BO":"BOL","BR":"BRA","BB":"BRB","BN":"BRN","BT":"BTN","BV":"BVT","BW":"BWA","CF":"CAF","CA":"CAN","CC":"CCK","CH":"CHE","CL":"CHL","CN":"CHN","CI":"CIV","CM":"CMR","CD":"COD","CG":"COG","CK":"COK","CO":"COL","KM":"COM","CV":"CPV","CR":"CRI","CU":"CUB","CW":"CUW","CX":"CXR","KY":"CYM","CY":"CYP","CZ":"CZE","DE":"DEU","DJ":"DJI","DM":"DMA","DK":"DNK","DO":"DOM","DZ":"DZA","EC":"ECU","EG":"EGY","ER":"ERI","EH":"ESH","ES":"ESP","EE":"EST","ET":"ETH","FI":"FIN","FJ":"FJI","FK":"FLK","FR":"FRA","FO":"FRO","FM":"FSM","GA":"GAB","GB":"GBR","GE":"GEO","GG":"GGY","GH":"GHA","GI":"GIB","GN":"GIN","GP":"GLP","GM":"GMB","GW":"GNB","GQ":"GNQ","GR":"GRC","GD":"GRD","GL":"GRL","GT":"GTM","GF":"GUF","GU":"GUM","GY":"GUY","HK":"HKG","HM":"HMD","HN":"HND","HR":"HRV","HT":"HTI","HU":"HUN","ID":"IDN","IM":"IMN","IN":"IND","IO":"IOT","IE":"IRL","IR":"IRN","IQ":"IRQ","IS":"ISL","IL":"ISR","IT":"ITA","JM":"JAM","JE":"JEY","JO":"JOR","JP":"JPN","KZ":"KAZ","KE":"KEN","KG":"KGZ","KH":"KHM","KI":"KIR","KN":"KNA","KR":"KOR","KW":"KWT","LA":"LAO","LB":"LBN","LR":"LBR","LY":"LBY","LC":"LCA","LI":"LIE","LK":"LKA","LS":"LSO","LT":"LTU","LU":"LUX","LV":"LVA","MO":"MAC","MF":"MAF","MA":"MAR","MC":"MCO","MD":"MDA","MG":"MDG","MV":"MDV","MX":"MEX","MH":"MHL","MK":"MKD","ML":"MLI","MT":"MLT","MM":"MMR","ME":"MNE","MN":"MNG","MP":"MNP","MZ":"MOZ","MR":"MRT","MS":"MSR","MQ":"MTQ","MU":"MUS","MW":"MWI","MY":"MYS","YT":"MYT","NA":"NAM","NC":"NCL","NE":"NER","NF":"NFK","NG":"NGA","NI":"NIC","NU":"NIU","NL":"NLD","NO":"NOR","NP":"NPL","NR":"NRU","NZ":"NZL","OM":"OMN","PK":"PAK","PA":"PAN","PN":"PCN","PE":"PER","PH":"PHL","PW":"PLW","PG":"PNG","PL":"POL","PR":"PRI","KP":"PRK","PT":"PRT","PY":"PRY","PS":"PSE","PF":"PYF","QA":"QAT","RE":"REU","RO":"ROU","RU":"RUS","RW":"RWA","SA":"SAU","SD":"SDN","SN":"SEN","SG":"SGP","GS":"SGS","SH":"SHN","SJ":"SJM","SB":"SLB","SL":"SLE","SV":"SLV","SM":"SMR","SO":"SOM","PM":"SPM","RS":"SRB","SS":"SSD","ST":"STP","SR":"SUR","SK":"SVK","SI":"SVN","SE":"SWE","SZ":"SWZ","SX":"SXM","SC":"SYC","SY":"SYR","TC":"TCA","TD":"TCD","TG":"TGO","TH":"THA","TJ":"TJK","TK":"TKL","TM":"TKM","TL":"TLS","TO":"TON","TT":"TTO","TN":"TUN","TR":"TUR","TV":"TUV","TW":"TWN","TZ":"TZA","UG":"UGA","UA":"UKR","UM":"UMI","UY":"URY","US":"USA","UZ":"UZB","VA":"VAT","VC":"VCT","VE":"VEN","VG":"VGB","VI":"VIR","VN":"VNM","VU":"VUT","WF":"WLF","WS":"WSM","YE":"YEM","ZA":"ZAF","ZM":"ZMB","ZW":"ZWE"};
const FAVORITE_ZONES = ['Europe/Paris', 'America/New_York', 'America/Martinique', 'America/Guadeloupe',
  'America/Cayenne', 'America/Port-au-Prince', 'America/Santiago', 'America/Mexico_City', 'America/Bogota',
  'America/Sao_Paulo', 'Indian/Reunion', 'Pacific/Tahiti', 'Pacific/Noumea', 'Europe/London', 'UTC'];
const RENAME_PRESETS = [
  ['[AAAA][MM][JJ]_[hh][mm][ss]', '20261201_102030'],
  ['[AAAA]-[MM]-[JJ]_[hh]-[mm]-[ss]', '2026-12-01_10-20-30'],
  ['[AAAA]-[MM]-[JJ]_[nom]', '2026-12-01_IMG_1234'],
  ['[AAAA]-[MM]-[JJ] Réunion [n]', '2026-12-01 Réunion 1, 2, 3…'],
  ['[AAAA][MM][JJ]_[hh][mm][ss]_[titre]', '20261201_102030_Titre'],
];
const RENAME_TOKENS = [
  ['[AAAA]', 'Année'], ['[AA]', 'An'], ['[MM]', 'Mois'], ['[JJ]', 'Jour'],
  ['[hh]', 'Heure'], ['[mm]', 'Min'], ['[ss]', 'Sec'], ['[n]', 'N°'],
  ['[nom]', 'Nom'], ['[titre]', 'Titre'], ['[auteur]', 'Auteur'], ['[appareil]', 'Appareil'],
];
const TOKEN_TIPS = { '[AAAA]': 'Année sur 4 chiffres', '[AA]': 'Année sur 2 chiffres', '[mm]': 'Minutes', '[ss]': 'Secondes', '[n]': 'Compteur', '[nom]': 'Nom d\'origine', '[auteur]': 'Initiales de l\'auteur', '[appareil]': 'Appareil abrégé' };
const TOKEN_RE = /\[(AAAA|YYYY|AA|YY|MM|JJ|DD|hh|HH|mm|ss|SS|nom|titre|auteur|appareil|n)\]/g;
const DATE_TOKEN_RE = /\[(AAAA|YYYY|AA|YY|MM|JJ|DD|hh|HH|mm|ss|SS)\]/;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const state = {
  root: null, items: [], byId: new Map(), selected: new Set(), anchor: null,
  knownTags: new Set(), knownAuthors: new Set(), sort: 'name', filter: '', loading: false, saving: false,
  pick: null,    // { label, ids }: only these photos are shown (library ▸ Voir les photos)
  view: 'grid', // 'grid' (thumbnails) or 'big' (one large photo in place of the thumbnails)
  rulesSkipped: new Set(), // saved keyword changes the user chose not to apply in this folder ("Pas maintenant")
  shared: false, // true when the photos came from the phone's Share menu (copies, no folder handles)
  phone: false,  // Android app: the photos of the whole phone, from the app's index (see Phone index)
  dest: null,    // shared mode: folder where the edited copies are written (FileSystemDirectoryHandle)
};
let nextId = 1;

const FIELDS = ['date', 'offset', 'title', 'desc', 'rating', 'author', 'rights', 'tags', 'gps', 'place', 'faces', 'motion', 'fix'];
function cur(item, f) { return Object.prototype.hasOwnProperty.call(item.edits, f) ? item.edits[f] : (item.meta ? item.meta[f] : undefined); }
function hasEdits(item) { return Object.keys(item.edits).length > 0 || item.rename != null; }
// Changes still to be validated: those waiting for the night (item.nq, see « Cette nuit ») are not
function isDirty(item) { return hasEdits(item) && !(item.nq && nqSame(item)); }
function dirtyCount() { return state.items.filter(isDirty).length; }
// The selected photos, in the order of state.items (ids grow with it): from the ids when they are few
function sel() {
  if (state.selected.size > 1000) return state.items.filter(i => state.selected.has(i.id));
  return [...state.selected].sort((a, b) => a - b).map(id => state.byId.get(id)).filter(Boolean);
}

function setEdit(item, field, value) {
  if (isMts(item)) return;
  const orig = item.meta ? item.meta[field] : undefined;
  withAutoTags(item, field, () => { if (same(orig, value)) delete item.edits[field]; else item.edits[field] = value; });
  touch(item);
}
// Version of the photos' data, bumped by every change (edit, metadata read, photo added or removed; it.v per photo).
// The lists drawn from all the photos (filtered, sorted, grouped: viewMemo()) are kept until it or the view changes.
let dataVer = 0;
function touch(it) { dataVer++; if (it) it.v = (it.v || 0) + 1; }
function same(a, b) { return JSON.stringify(a ?? null) === JSON.stringify(b ?? null); }

// ---------------------------------------------------------------------------
// Metadata parsing (ExifTool JSON, -G1 -n)
// ---------------------------------------------------------------------------
function str(v) { if (v == null) return ''; if (Array.isArray(v)) return v.map(str).join(', '); return String(v).trim(); }
function arr(v) { if (v == null || v === '') return []; return (Array.isArray(v) ? v : [v]).map(x => String(x).trim()).filter(Boolean); }
function first(o, keys) { for (const k of keys) { const s = str(o[k]); if (s) return s; } return ''; }

const DATE_RE = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?/;
function parseDateStr(s) {
  const m = DATE_RE.exec(s || ''); if (!m) return null;
  if (m[1] === '0000') return null;
  let off = m[7] || '';
  if (off === 'Z') off = '+00:00';
  else if (off && !off.includes(':')) off = off.slice(0, 3) + ':' + off.slice(3);
  return { date: `${m[1]}:${m[2]}:${m[3]} ${m[4]}:${m[5]}:${m[6] || '00'}`, offset: off };
}
function normOffset(s) {
  const m = /^([+-])(\d{1,2}):?(\d{2})$/.exec((s || '').trim());
  return m ? `${m[1]}${pad(m[2])}:${m[3]}` : '';
}

// Tag lists read by parseMeta (kept out of it: it runs for every photo of the phone)
const PM_VIDEO_DATES = ['XMP-exif:DateTimeOriginal', 'XMP-xmp:CreateDate', 'XMP-photoshop:DateCreated', 'Keys:CreationDate'];
const PM_ZONE_DATES = ['XMP-exif:DateTimeOriginal', 'XMP-photoshop:DateCreated', 'XMP-xmp:CreateDate', 'XMP-exif:DateTimeDigitized'];
const PM_OFFSETS = ['ExifIFD:OffsetTimeOriginal', 'ExifIFD:OffsetTime', 'ExifIFD:OffsetTimeDigitized'];
const PM_TITLE = ['XMP-dc:Title', 'IPTC:ObjectName', 'IFD0:XPTitle', 'XMP-acdsee:Caption', 'ItemList:Title', 'UserData:Title'];
const PM_DESC = ['XMP-dc:Description', 'IFD0:ImageDescription', 'IPTC:Caption-Abstract', 'ItemList:Comment', 'ItemList:Description'];
const PM_DESC_COPIES = ['ExifIFD:UserComment', 'IFD0:XPComment', 'XMP-exif:UserComment', 'XMP-tiff:ImageDescription', 'XMP-acdsee:Notes'];
const PM_RIGHTS = ['XMP-dc:Rights', 'IFD0:Copyright', 'IPTC:CopyrightNotice', 'ItemList:Copyright'];
const PM_VIDEO_GPS = ['Keys:GPSCoordinates', 'UserData:GPSCoordinates', 'ItemList:GPSCoordinates'];
const PM_SUBLOC = ['XMP-iptcCore:Location', 'IPTC:Sub-location'];
const PM_CITY = ['XMP-photoshop:City', 'IPTC:City'];
const PM_STATE = ['XMP-photoshop:State', 'IPTC:Province-State'];
const PM_COUNTRY = ['XMP-photoshop:Country', 'IPTC:Country-PrimaryLocationName'];
const PM_COUNTRY_CODE = ['XMP-iptcCore:CountryCode', 'IPTC:Country-PrimaryLocationCode'];
// Text that is not valid UTF-8 comes from ExifTool as "base64:…": bytes of the old Windows encoding (or a UTF-8 text cut
// in the middle of a letter) → { o: readable values, keys: those written in the old encoding }
const LAT_FIELD = { 'IFD0:ImageDescription': 'desc', 'IPTC:Caption-Abstract': 'desc', 'XMP-dc:Description': 'desc', 'XMP-dc:Title': 'title', 'IPTC:ObjectName': 'title', 'IFD0:Artist': 'author', 'IPTC:By-line': 'author', 'XMP-dc:Creator': 'author',
  'IFD0:Copyright': 'rights', 'IPTC:CopyrightNotice': 'rights', 'XMP-dc:Rights': 'rights', 'IPTC:Keywords': 'tags', 'XMP-dc:Subject': 'tags', 'XMP-digiKam:TagsList': 'tags', 'XMP-lr:HierarchicalSubject': 'tags',
  'IPTC:City': 'place', 'IPTC:Sub-location': 'place', 'IPTC:Province-State': 'place', 'IPTC:Country-PrimaryLocationName': 'place', 'XMP-photoshop:City': 'place', 'XMP-photoshop:State': 'place', 'XMP-photoshop:Country': 'place', 'XMP-iptcCore:Location': 'place' };
function readable(o) {
  let out = null; const keys = [];
  const one = (v, k) => {
    if (typeof v !== 'string' || !v.startsWith('base64:')) return v;
    try {
      const b = Uint8Array.from(atob(v.slice(7).replace(/\s/g, '')), c => c.charCodeAt(0));
      for (let cut = 1; cut < 4 && cut < b.length; cut++) if (b[b.length - cut] >= 0xc2 && b.length > 24) try { return new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, b.length - cut)); } catch { /* not a cut text */ }
      keys.push(k); return new TextDecoder('windows-1252').decode(b).replace(/\0+$/, '');
    } catch { return v; }
  };
  for (const [k, v] of Object.entries(o)) {
    if (k === 'IFD1:ThumbnailImage' || !(typeof v === 'string' ? v.startsWith('base64:') : Array.isArray(v) && v.some(x => typeof x === 'string' && x.startsWith('base64:')))) continue;
    out = out || { ...o }; out[k] = Array.isArray(v) ? v.map(x => one(x, k)) : one(v, k);
  }
  return { o: out || o, keys };
}
function parseMeta(raw) {
  const { o, keys } = readable(raw || {});
  const m = {};
  const video = /^(MP4|MOV|M4V|3GP|3G2|M2TS)$/i.test(str(o['File:FileType']));
  m.video = video;
  // Date: same reading order as digiKam (EXIF first, then XMP, then IPTC)
  let d = null;
  // Videos: XMP dates (written by this page or digiKam), then Apple's Keys:CreationDate (local time and
  // offset), then the QuickTime header, which holds UTC: it is shown in this computer's time zone.
  if (video) {
    for (const k of PM_VIDEO_DATES) {
      d = parseDateStr(str(o[k])); if (d) break;
    }
    if (!d) {
      const u = parseDateStr(str(o['QuickTime:CreateDate']));
      if (u) {
        const ms = dtMs(u.date);
        d = { date: msToDt(ms + zoneOffsetAtInstant(LOCAL_ZONE, ms) * 60000), offset: '' };
        m.utcOnly = true;
      }
    }
  }
  for (const k of video ? [] : ['ExifIFD:DateTimeOriginal', 'ExifIFD:CreateDate', 'XMP-exif:DateTimeOriginal',
    'XMP-photoshop:DateCreated', 'XMP-xmp:CreateDate']) {
    d = parseDateStr(str(o[k])); if (d) break;
  }
  if (!d && !video && o['IPTC:DateCreated']) d = parseDateStr(`${str(o['IPTC:DateCreated'])} ${str(o['IPTC:TimeCreated']) || '00:00:00'}`);
  if (!d && !video) d = parseDateStr(str(o['IFD0:ModifyDate']));
  // Time zone from the XMP dates when EXIF has none. DateTimeDigitized is last: older programs
  // (Microsoft Pro Photo Tools) wrote the zone there only.
  let xmpOff = '';
  for (const k of PM_ZONE_DATES) {
    const p = parseDateStr(str(o[k])); if (p && p.offset) { xmpOff = p.offset; break; }
  }
  m.date = d ? d.date : null;
  m.offset = normOffset(first(o, PM_OFFSETS))
    || (d && d.offset) || (video && m.utcOnly ? '' : xmpOff) || '';

  const splitNames = (v) => arr(v).flatMap(s => s.split(';')).map(s => s.trim()).filter(Boolean);
  // Keywords, title, caption, rating: Metadata Working Group guidelines (the fields every program reads),
  // plus digiKam's TagsList and Lightroom's hierarchicalSubject for the hierarchy. Full paths first.
  let tags = arr(o['XMP-digiKam:TagsList']);
  if (!tags.length) tags = arr(o['XMP-lr:HierarchicalSubject']).map(t => t.split('|').join('/'));
  if (!tags.length) tags = arr(o['XMP-microsoft:LastKeywordXMP']);
  if (!tags.length) tags = arr(o['XMP-dc:Subject']);
  if (!tags.length) tags = arr(o['IPTC:Keywords']);
  if (!tags.length) tags = splitNames(o['IFD0:XPKeywords']);
  m.tags = [...new Set(tags)];

  m.title = first(o, PM_TITLE);
  m.desc = first(o, PM_DESC);
  // Older copies of the caption (written by earlier versions of this page or by other programs) are
  // cleared when the caption changes, but only when they hold that same text.
  m.descCopies = PM_DESC_COPIES
    .filter(k => m.desc && str(o[k]) === m.desc);

  // Rating 0-5 (0: none). MicrosoftPhoto and EXIF RatingPercent use 1/25/50/75/99.
  const pct = (v) => { const n = Number(v); return n > 0 ? Math.min(5, Math.max(1, Math.round(n / 25) + 1)) : 0; };
  const r = [o['XMP-xmp:Rating'], o['IFD0:Rating']].map(Number).find(n => Number.isFinite(n) && n !== 0);
  m.rating = r != null ? Math.max(0, Math.min(5, Math.round(r)))
    : pct(o['XMP-microsoft:RatingPercent'] ?? o['IFD0:RatingPercent']);

  // Author(s) and copyright (digiKam: dc:creator / Exif Artist / IPTC By-line; dc:rights / Exif Copyright / IPTC CopyrightNotice)
  let authors = arr(o['XMP-dc:Creator']);
  if (!authors.length) authors = splitNames(o['IFD0:Artist']);
  if (!authors.length) authors = arr(o['IPTC:By-line']);
  if (!authors.length) authors = splitNames(o['XMP-tiff:Artist']);
  if (!authors.length) authors = splitNames(o['IFD0:XPAuthor']);
  if (!authors.length) authors = splitNames(o['ItemList:Artist']);
  m.author = [...new Set(authors)];
  m.rights = first(o, PM_RIGHTS);

  // GPS
  // Samsung phones (and some apps) leave empty placeholder GPS tags: ExifTool gives "" (Number("") is 0) or 0/0.
  // An empty value or the 0,0 point is "no position", so the next source (XMP, video atoms) is tried.
  const gnum = (v) => (v == null || str(v) === '' ? NaN : Number(v));
  const gok = (la, lo) => isFinite(la) && isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && !(la === 0 && lo === 0);
  let gps = null;
  const glat = gnum(o['GPS:GPSLatitude']), glon = gnum(o['GPS:GPSLongitude']);
  const xlat = gnum(o['XMP-exif:GPSLatitude']), xlon = gnum(o['XMP-exif:GPSLongitude']);
  if (gok(glat, glon)) {
    gps = { lat: glat * (/^S/i.test(str(o['GPS:GPSLatitudeRef'])) ? -1 : 1),
            lon: glon * (/^W/i.test(str(o['GPS:GPSLongitudeRef'])) ? -1 : 1), alt: null };
    const ga = gnum(o['GPS:GPSAltitude']);
    if (isFinite(ga)) gps.alt = ga * (Number(o['GPS:GPSAltitudeRef']) === 1 ? -1 : 1);
  } else if (gok(xlat, xlon)) {
    gps = { lat: xlat, lon: xlon, alt: null };
    const xa = gnum(o['XMP-exif:GPSAltitude']);
    if (isFinite(xa)) gps.alt = xa * (Number(o['XMP-exif:GPSAltitudeRef']) === 1 ? -1 : 1);
  } else {
    // Videos: "lat lon [alt]" (Apple: Keys, Android: UserData ©xyz)
    for (const k of PM_VIDEO_GPS) {
      const v = str(o[k]).split(/[\s,]+/).filter(Boolean).map(Number);
      if (v.length >= 2 && gok(v[0], v[1])) { gps = { lat: v[0], lon: v[1], alt: v.length > 2 && isFinite(v[2]) ? v[2] : null }; break; }
    }
  }
  // GPS tags present but blank: what Android leaves when it hides a photo's position from an app (the browser)
  // that received the file from the Gallery; the Gallery may still show the place, the file given to the page has none.
  m.gpsBlank = !gps && 'GPS:GPSLatitude' in o && str(o['GPS:GPSLatitude']) === '';
  if (gps) { gps.lat = round6(gps.lat); gps.lon = round6(gps.lon); if (gps.alt != null) gps.alt = Math.round(gps.alt * 10) / 10; }
  m.gps = gps;

  m.place = {
    sublocation: first(o, PM_SUBLOC),
    city: first(o, PM_CITY),
    state: first(o, PM_STATE),
    country: first(o, PM_COUNTRY),
    countryCode: first(o, PM_COUNTRY_CODE),
  };
  m.orientation = Number(o['IFD0:Orientation']) || 1;
  m.camera = [str(o['IFD0:Make']) || str(o['Keys:Make']), str(o['IFD0:Model']) || str(o['Keys:Model'])].filter(Boolean).join(' ');
  m.width = Number(o['File:ImageWidth']) || null;
  m.height = Number(o['File:ImageHeight']) || null;
  if (video) {
    const tk = Object.keys(o).find(k => /:ImageWidth$/.test(k) && Number(o[k]));
    if (tk) { m.width = Number(o[tk]); m.height = Number(o[tk.replace('Width', 'Height')]) || null; }
    m.duration = Number(o['QuickTime:Duration']) || null;
  }
  const th = str(o['IFD1:ThumbnailImage']);
  m.thumb = th.startsWith('base64:') ? th.slice(7) : null;
  m.faces = parseFaces(o);
  // Motion photo: a still image with a short video inside (Samsung Motion Photo, Google Motion Photo / Micro Video)
  const dir = o['XMP-GContainer:ContainerDirectory'];
  m.motionDir = dir ? (Array.isArray(dir) ? dir : [dir]).map(d => (d && d.Item) || d || {}) : [];
  m.motion = !video && (Number(o['XMP-GCamera:MotionPhoto']) === 1 || Number(o['XMP-GCamera:MicroVideo']) === 1
    || /MotionPhoto/i.test(str(o['Samsung:EmbeddedVideoType'])) || m.motionDir.some(i => i.Semantic === 'MotionPhoto'));
  m.alt = conflictsOf(o, m);
  if (keys.length) { const f = [...new Set(keys.map(k => LAT_FIELD[k]).filter(Boolean))]; if (f.length) m.lat = f; }
  return m;
}
function round6(x) { return Math.round(x * 1e6) / 1e6; }

// Face regions. Kept as top-left normalized rectangles in the stored (unrotated) image,
// which is how MWG regions are defined.
function faceObj(name, x, y, w, h, extra = {}) {
  return { name: String(name || '').trim(), x: round6(x), y: round6(y), w: round6(w), h: round6(h), ...extra };
}
function parseFaces(o) {
  const faces = [];
  const ri = o['XMP-mwg-rs:RegionInfo'];
  const list = ri && ri.RegionList ? (Array.isArray(ri.RegionList) ? ri.RegionList : [ri.RegionList]) : [];
  for (const r of list) {
    if (!r || (r.Type && r.Type !== 'Face')) continue;
    const A = r.Area || {};
    if (A.Unit && A.Unit !== 'normalized') continue;
    const w = Number(A.W), hh = Number(A.H), x = Number(A.X) - w / 2, y = Number(A.Y) - hh / 2;
    if ([w, hh, x, y].every(Number.isFinite)) faces.push(faceObj(r.Name, x, y, w, hh));
  }
  if (!faces.length) {
    // Microsoft (Windows Photo Gallery / Photos) regions are relative to the image as shown (after Orientation)
    const orient = Number(o['IFD0:Orientation']) || 1;
    const mp = o['XMP-MP:RegionInfoMP'];
    const regs = mp && mp.Regions ? (Array.isArray(mp.Regions) ? mp.Regions : [mp.Regions]) : [];
    for (const r of regs) {
      const v = String(r.Rectangle || '').split(',').map(Number);
      if (v.length !== 4 || !v.every(Number.isFinite)) continue;
      const s = mapRect(dispToStored, orient, { x: v[0], y: v[1], w: v[2], h: v[3] });
      faces.push(faceObj(r.PersonDisplayName, s.x, s.y, s.w, s.h));
    }
  }
  return faces;
}

// ---------------------------------------------------------------------------
// Writing: the same fields digiKam writes with the agreed settings
// ---------------------------------------------------------------------------
function iptcDate(set, dt, off) {
  const [d, t] = dt.split(' ');
  for (const [day, time] of [['DateCreated', 'TimeCreated'], ['DigitalCreationDate', 'DigitalCreationTime']]) { set('IPTC:' + day, d); set('IPTC:' + time, t + off); }
}
const XMP_DATES = ['XMP-exif:DateTimeOriginal', 'XMP-exif:DateTimeDigitized', 'XMP-photoshop:DateCreated',
  'XMP-tiff:DateTime', 'XMP-xmp:CreateDate', 'XMP-xmp:ModifyDate', 'XMP-xmp:MetadataDate'];
// A value inside an ExifTool structure ({Key=value,…}): its special characters are escaped with '|'.
const structEsc = (v) => String(v).replace(/([,=\[\]{}|])/g, '|$1');
function buildArgs(item) {
  // edits.fix (« Vérifier »): fields written again everywhere with their value; the EXIF block rebuilt first
  const e = { ...item.edits }, a = [...Object.entries(REPAIRS).flatMap(([k, l]) => hasFix(item, k) ? l : []), ...(hasFix(item, 'required') && item.fchk ? item.fchk.req : []),
    ...(hasFix(item, 'version') && item.fchk ? versionArgs(item.fchk.warn.version || []) : []), ...(hasFix(item, 'video') ? [VIDEO_FIX] : []), ...(hasFix(item, 'vzone') ? (cur(item, 'offset') ? ['-Keys:AndroidTimeZone=' + cur(item, 'offset').replace(':', '')] : ZONE_FIX) : [])];
  for (const f of e.fix || []) if (!(f in FIX_LABELS) && !(f in e)) e[f] = cur(item, f);
  const iptc = IPTC_EXTS.includes(etExt(item));
  // Videos (MP4/MOV) have no EXIF or IPTC: XMP (what digiKam reads and writes in videos) plus the
  // QuickTime fields read by phones, Windows and Google Photos.
  const video = isVideo(item);
  const set = (tag, v) => a.push(`-${tag}=${v ?? ''}`);
  // Altitude and its reference (0 above, 1 below sea level), or both cleared
  const setAlt = (grp, alt) => {
    if (alt != null && isFinite(alt)) { set(grp + ':GPSAltitude', Math.abs(alt)); a.push(`-${grp}:GPSAltitudeRef#=${alt < 0 ? 1 : 0}`); }
    else { set(grp + ':GPSAltitude', ''); set(grp + ':GPSAltitudeRef', ''); }
  };

  if (video && ('date' in e || 'offset' in e)) {
    const dt = cur(item, 'date'), off = cur(item, 'offset') || '';
    const p = dtParts(dt);
    if (p) {
      // QuickTime header dates are UTC; without a recorded offset, the local time is this computer's.
      const local = partsToMs(p);
      const offMin = off ? offsetToMin(off) : zoneOffsetForLocal(LOCAL_ZONE, local);
      const utc = msToDt(local - offMin * 60000);
      for (const t of ['CreateDate', 'ModifyDate', 'TrackCreateDate', 'TrackModifyDate', 'MediaCreateDate', 'MediaModifyDate'])
        set('QuickTime:' + t, utc);
      set('Keys:CreationDate', dt + off);
      // Samsung's com.samsung.android.utc_offset ("+0100"): the zone the Samsung Gallery shows for a video.
      set('Keys:AndroidTimeZone', off.replace(':', ''));
      for (const t of XMP_DATES) set(t, dt + off);
    }
  } else if ('date' in e || 'offset' in e) {
    const dt = cur(item, 'date'), off = cur(item, 'offset') || '';
    if (dt) {
      // EXIF (Exif.Photo.DateTimeOriginal / DateTimeDigitized, Exif.Image.DateTime)
      for (const t of ['EXIF:DateTimeOriginal', 'EXIF:CreateDate', 'EXIF:ModifyDate']) set(t, dt);
      if (off) for (const t of ['EXIF:OffsetTimeOriginal', 'EXIF:OffsetTimeDigitized', 'EXIF:OffsetTime']) set(t, off);
      // XMP dates written by digiKam, with the time zone appended
      for (const t of XMP_DATES) set(t, dt + off);
      if (iptc) iptcDate(set, dt, off);
    }
  }

  if ('tags' in e) {
    const tags = cur(item, 'tags') || [];
    // Hierarchy: digiKam TagsList ("/") and Lightroom hierarchicalSubject ("|"). Flat keywords (MWG):
    // the last level of each keyword in dc:subject and IPTC Keywords, read by every other program.
    const leaves = [...new Set(tags.map(t => t.split('/').pop()))];
    const lists = {
      'XMP-digiKam:TagsList': tags,
      'XMP-lr:HierarchicalSubject': tags.map(t => t.split('/').join('|')),
      'XMP-dc:Subject': leaves,
    };
    if (iptc) lists['IPTC:Keywords'] = [...new Set(leaves.map(t => t.slice(0, 64)))];
    // Older keyword fields (Windows Live Photo Gallery, Windows Explorer, ACDSee, MediaPro) are emptied,
    // so that no program shows a keyword that was removed.
    for (const t of ['XMP-microsoft:LastKeywordXMP', 'XMP-microsoft:LastKeywordIPTC', 'XMP-acdsee:Categories', 'XMP-mediapro:CatalogSets'])
      lists[t] = [];
    if (!video) lists['EXIF:XPKeywords'] = [];
    for (const [tag, vals] of Object.entries(lists)) {
      if (!vals.length) set(tag, ''); else vals.forEach(v => set(tag, v));
    }
  }

  if ('title' in e) {
    const v = cur(item, 'title') || '';
    set('XMP-dc:Title', v);
    if (iptc) set('IPTC:ObjectName', v.slice(0, 64));
    if (video) set('ItemList:Title', v);
    // Windows Explorer reads XPTitle before dc:title; ACDSee's caption was written by earlier versions.
    else set('EXIF:XPTitle', '');
    set('XMP-acdsee:Caption', '');
  }

  if ('desc' in e) {
    const v = cur(item, 'desc') || '';
    set('XMP-dc:Description', v);
    if (video) set('ItemList:Comment', v); else set('EXIF:ImageDescription', v);
    if (iptc) set('IPTC:Caption-Abstract', v.slice(0, 2000));
    const tagOf = { 'ExifIFD:UserComment': 'EXIF:UserComment', 'IFD0:XPComment': 'EXIF:XPComment' };
    for (const k of item.meta?.descCopies || []) if (!(video && tagOf[k])) set(tagOf[k] || k, '');
  }

  if ('rating' in e) {
    const n = cur(item, 'rating') || 0;
    const pc = n ? [0, 1, 25, 50, 75, 99][n] : '';
    set('XMP-xmp:Rating', n || ''); set('XMP-microsoft:RatingPercent', pc);
    if (!video) { set('EXIF:Rating', n || ''); set('EXIF:RatingPercent', pc); }
  }

  if ('author' in e) {
    const names = cur(item, 'author') || [];
    const joined = names.join('; ');
    if (!names.length) set('XMP-dc:Creator', ''); else names.forEach(n => set('XMP-dc:Creator', n));
    set('XMP-tiff:Artist', joined);
    if (video) set('ItemList:Artist', joined);
    else { set('EXIF:Artist', joined); set('EXIF:XPAuthor', joined); }
    if (iptc) { if (!names.length) set('IPTC:By-line', ''); else names.forEach(n => set('IPTC:By-line', n.slice(0, 32))); }
  }

  if ('rights' in e) {
    const v = cur(item, 'rights') || '';
    set('XMP-dc:Rights', v);
    if (video) set('ItemList:Copyright', v); else set('EXIF:Copyright', v);
    if (iptc) set('IPTC:CopyrightNotice', v.slice(0, 128));
  }

  if ('gps' in e) {
    const g = cur(item, 'gps');
    if (video) {
      const xyz = g ? [g.lat, g.lon, ...(g.alt != null && isFinite(g.alt) ? [g.alt] : [])].join(', ') : '';
      set('UserData:GPSCoordinates', xyz); set('Keys:GPSCoordinates', xyz);
      if (!g) set('ItemList:GPSCoordinates', '');
      set('XMP-exif:GPSLatitude', g ? g.lat : ''); set('XMP-exif:GPSLongitude', g ? g.lon : '');
      setAlt('XMP-exif', g && g.alt);
      if (g) set('XMP-exif:GPSMapDatum', 'WGS-84');
    } else if (!g) {
      a.push('-GPS:all=');
      for (const t of ['GPSLatitude', 'GPSLongitude', 'GPSAltitude', 'GPSAltitudeRef', 'GPSMapDatum', 'GPSVersionID'])
        set('XMP-exif:' + t, '');
    } else {
      set('GPS:GPSLatitude', Math.abs(g.lat)); set('GPS:GPSLatitudeRef', g.lat < 0 ? 'S' : 'N');
      set('GPS:GPSLongitude', Math.abs(g.lon)); set('GPS:GPSLongitudeRef', g.lon < 0 ? 'W' : 'E');
      set('GPS:GPSMapDatum', 'WGS-84');
      set('XMP-exif:GPSLatitude', g.lat); set('XMP-exif:GPSLongitude', g.lon);
      setAlt('GPS', g.alt); setAlt('XMP-exif', g.alt);
    }
  }

  // Motion photo → still photo: the video bytes are cut by the worker (stripMotion, see motion.js);
  // here the flags that announce a video, and the video's entry in the Google container directory.
  if (e.motion === false) {
    for (const t of ['MotionPhoto', 'MotionPhotoVersion', 'MotionPhotoPresentationTimestampUs',
      'MicroVideo', 'MicroVideoVersion', 'MicroVideoOffset', 'MicroVideoPresentationTimestampUs']) set('XMP-GCamera:' + t, '');
    const rest = (item.meta?.motionDir || []).filter(i => i.Semantic !== 'MotionPhoto' && !/^video\//i.test(i.Mime || ''));
    set('XMP-GContainer:ContainerDirectory', '');
    // Other items (e.g. an HDR gain map) stay: rewrite the directory without the video
    if (rest.length > 1) for (const i of rest) {
      const f = Object.entries(i).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${structEsc(v)}`);
      set('XMP-GContainer:ContainerDirectory', `{Item={${f.join(',')}}}`);
    }
    if (HEIF_EXTS.includes(etExt(item))) set('QuickTime:MotionPhotoVideo', ''); // HEIC: the 'mpvd' box
  }

  if ('place' in e) {
    const p = cur(item, 'place') || {};
    set('XMP-iptcCore:Location', p.sublocation); set('XMP-photoshop:City', p.city);
    set('XMP-photoshop:State', p.state); set('XMP-photoshop:Country', p.country);
    set('XMP-iptcCore:CountryCode', p.countryCode);
    if (iptc) {
      set('IPTC:Sub-location', p.sublocation); set('IPTC:City', p.city); set('IPTC:Province-State', p.state);
      set('IPTC:Country-PrimaryLocationName', p.country);
      const cc = (p.countryCode || '').toUpperCase();
      set('IPTC:Country-PrimaryLocationCode', ISO3[cc] || cc);
    }
  }

  if ('faces' in e && !video) {
    // Same structures as digiKam: MWG regions (centre-based) and Microsoft Photo regions (top-left).
    const named = (cur(item, 'faces') || []).filter(f => f.name);
    const num = (v) => String(round6(v));
    if (!named.length) { set('XMP-mwg-rs:RegionInfo', ''); set('XMP-MP:RegionInfoMP', ''); }
    else {
      const W = item.meta && item.meta.width, H = item.meta && item.meta.height;
      const dims = W && H ? `AppliedToDimensions={W=${W},H=${H},Unit=pixel},` : '';
      const mwg = named.map(f => `{Area={X=${num(f.x + f.w / 2)},Y=${num(f.y + f.h / 2)},W=${num(f.w)},H=${num(f.h)},Unit=normalized},Name=${structEsc(f.name)},Type=Face}`);
      a.push(`-XMP-mwg-rs:RegionInfo={${dims}RegionList=[${mwg.join(',')}]}`);
      // Microsoft regions: relative to the image as shown (after Orientation), as Windows reads them
      const o = (item.meta && item.meta.orientation) || 1;
      const mp = named.map(f => { const r = clampRect(mapRect(storedToDisp, o, f));
        return `{Rectangle=${structEsc(`${num(r.x)}, ${num(r.y)}, ${num(r.w)}, ${num(r.h)}`)},PersonDisplayName=${structEsc(f.name)}}`; });
      a.push(`-XMP-MP:RegionInfoMP={Regions=[${mp.join(',')}]}`);
    }
  }

  if (iptc && a.some(x => x.startsWith('-IPTC:'))) {
    // Whenever IPTC is rewritten, its date and time follow the photo's date and time zone (MWG: the same
    // value everywhere), so that a zone left by an older program (e.g. +00:00) does not contradict EXIF and XMP.
    if (!('date' in e || 'offset' in e)) {
      const dt = cur(item, 'date'), off = cur(item, 'offset') || '';
      if (dt && off) iptcDate(set, dt, off);
    }
    // IPTC text in UTF-8 (accents), as digiKam does
    a.push('-IPTC:CodedCharacterSet=UTF8');
    // Digest of the IPTC block (Photoshop): kept current, otherwise Adobe programs and MWG readers take
    // the IPTC as edited by a program unaware of XMP and prefer it to XMP. Created when missing.
    a.push('-Photoshop:IPTCDigest=new');
  }

  // ExifTool argfile: one argument per line; C-style escapes for line breaks
  return a.map(x => (/[\r\n\\]/.test(x) ? '#[CSTR]' + x.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/\r/g, '') : x));
}

// ---------------------------------------------------------------------------
// Dates and time zones
// ---------------------------------------------------------------------------
// By hand rather than with a regular expression: asked several times per photo, for tens of thousands of photos
function dtParts(s) {
  if (typeof s !== 'string' || s.length !== 19) return null;
  const out = [0, 0, 0, 0, 0, 0];
  for (let i = 0, k = 0; i < 19; i++) {
    const c = s.charCodeAt(i);
    if (i === 4 || i === 7 || i === 10 || i === 13 || i === 16) { if (c !== (i === 10 ? 32 : 58)) return null; k++; } else { if (c < 48 || c > 57) return null; out[k] = out[k] * 10 + c - 48; }
  }
  return out;
}
const dtMs = (dt) => { const p = dtParts(dt); return p ? partsToMs(p) : null; };
function partsToMs(p) { return Date.UTC(p[0], p[1] - 1, p[2], p[3], p[4], p[5]); }
function msToDt(ms) {
  const d = new Date(ms);
  return `${pad(d.getUTCFullYear(), 4)}:${pad(d.getUTCMonth() + 1)}:${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}
function offsetToMin(off) { const m = /^([+-])(\d{2}):(\d{2})$/.exec(off || ''); return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : null; }
function minToOffset(min) { const s = min < 0 ? '-' : '+'; min = Math.abs(min); return `${s}${pad(Math.floor(min / 60))}:${pad(min % 60)}`; }

const dtfCache = new Map(), zoneDays = new Map();
// Offset of `zone` at an instant. Intl is slow (40,000 phone photos at start): the offset is kept per UTC day
// when it is the same at both ends of the day (no summer/winter change that day).
function zoneOffsetAtInstant(zone, ms) {
  if (zone.startsWith('fixed:')) return offsetToMin(zone.slice(6));
  const day = Math.floor(ms / 864e5);
  let days = zoneDays.get(zone);
  if (!days) zoneDays.set(zone, days = new Map());
  let o = days.get(day);
  if (o === undefined) {
    const a = zoneOffsetIntl(zone, day * 864e5), b = zoneOffsetIntl(zone, day * 864e5 + 864e5 - 1000);
    days.set(day, o = a === b ? a : null);
  }
  return o ?? zoneOffsetIntl(zone, ms);
}
function zoneOffsetIntl(zone, ms) {
  let f = dtfCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    dtfCache.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return Math.round((wall - Math.floor(ms / 1000) * 1000) / 60000);
}
// Offset of `zone` for a local wall-clock time (handles summer/winter time)
function zoneOffsetForLocal(zone, localMs) {
  const o1 = zoneOffsetAtInstant(zone, localMs);
  const o2 = zoneOffsetAtInstant(zone, localMs - o1 * 60000);
  return o1 === o2 ? o1 : zoneOffsetAtInstant(zone, localMs - o2 * 60000);
}

// ---------------------------------------------------------------------------
// Renaming
// ---------------------------------------------------------------------------
function sanitizeName(s) { return s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, ''); }
function baseName(name) { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(0, i) : name; }
function extOf(name) { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i + 1) : ''; }

// Short names used in file names (no separator is ever added: it is in the user's pattern): [auteur] (initials) and [appareil]. Those chosen by the user (a camera
// has no other) are in the library (autotags « abr|author|name », « abr|camera|name » = { v }); an author's may be « [appareil] ».
const ABBR_RE = /\[(auteur|appareil)\]/;
const abbrOf = (kind, name) => { const e = lib().autotags[`abr|${kind}|${fold(name)}`]; return e && !e.del ? e.v : null; };
const initialsOf = (name) => name.split(/[\s\-'’.]+/).filter(Boolean).map(w => w[0].toUpperCase()).join('');
const cameraShort = (c) => (c && abbrOf('camera', c)) || ''; // chosen by the user only, never guessed
const authorShort = (it) => (cur(it, 'author') || []).map(a => (abbrOf('author', a) ?? initialsOf(a)).replace('[appareil]', cameraShort(camOf(it)))).join('');
// Cameras of these photos that the pattern needs and that have no short name yet
const camerasToName = (pattern, items) => !ABBR_RE.test(pattern) ? [] : [...new Set(items.filter(it => camOf(it) && !cameraShort(camOf(it))
  && (/\[appareil\]/.test(pattern) || (cur(it, 'author') || []).some(a => (abbrOf('author', a) || '').includes('[appareil]')))).map(camOf))];
function putAbbr(kind, name, v, auto) {
  const k = `abr|${kind}|${fold(name)}`; v = sanitizeName(v);
  if (v === auto) libDel('autotags', k); else libPut('autotags', k, { v, n: name, s: kind === 'author' ? 'Auteur abrégé' : 'Appareil abrégé', p: `${name} → ${v || '(rien)'}` });
}
function openAbbr(done) {
  const d = openSheet({ calm: true, id: 'abbrdlg', onClose: () => { if (done) done(); } });
  const kept = (kind) => Object.entries(lib().autotags).filter(([k, e]) => !e.del && k.startsWith(`abr|${kind}|`)).map(([, e]) => e.n);
  const uses = (get) => { const m = new Map(); for (const it of state.items) if (it.meta) for (const v of get(it)) if (v) tally(m, v); return m; };
  const list = (kind, names, m) => [...new Map([...names, ...m.keys()].map(n => [fold(n), n])).values()].sort((a, b) => (m.get(b) || 0) - (m.get(a) || 0) || byFr(a, b));
  const draw = () => {
    const y = d.scrollTop, A = uses(it => cur(it, 'author') || []), C = uses(it => [camOf(it)]);
    const row = (kind, n, auto) => {
      const v = abbrOf(kind, n) ?? auto, cam = v === '[appareil]', inp = h('input', { type: 'text', value: cam ? '' : v, disabled: cam || null, placeholder: cam ? 'Appareil' : '', 'aria-label': n });
      inp.addEventListener('change', () => { putAbbr(kind, n, inp.value, auto); draw(); });
      return h('div', { class: 'orderrow abbrow', 'data-n': n }, h('span', { class: 'grow' }, n), inp,
        kind === 'author' ? h('button', { class: cam ? 'io' : 'ghost io', title: 'L\'appareil à la place des initiales', 'aria-label': 'L\'appareil à la place des initiales', 'aria-pressed': String(cam), 'data-k': 'cam', onclick: () => { putAbbr(kind, n, cam ? auto : '[appareil]', auto); draw(); } }, icon('camera')) : null);
    };
    const au = list('author', [...libKeys(lib(), 'authors'), ...kept('author')], A), ca = list('camera', kept('camera'), C);
    d.replaceChildren(...[sheetHead('Abréviations', 'Dans les noms de fichiers'),
      au.length ? cls(sheetSec('Auteurs', ...au.map(n => row('author', n, initialsOf(n)))), 'orderlist') : null,
      ca.length ? cls(sheetSec('Appareils', ...ca.map(n => row('camera', n, ''))), 'orderlist') : null,
      au.length || ca.length ? null : emptyBox(icon('camera', 'hero'), 'Aucun auteur ni appareil'), closeRow(d)].filter(Boolean));
    foldableSections(d, 'pm.abbrFold', draw); d.scrollTop = y;
  };
  draw(); d.showModal();
}
function renderPattern(pattern, item, counter = item.renameN) {
  const needsDate = DATE_TOKEN_RE.test(pattern);
  const p = dtParts(cur(item, 'date'));
  if (needsDate && !p) return null;
  const map = { nom: baseName(item.origName), titre: (cur(item, 'title') || '').slice(0, 60),
    n: counter == null ? '' : String(counter), auteur: ABBR_RE.test(pattern) ? authorShort(item) : '', appareil: ABBR_RE.test(pattern) ? cameraShort(camOf(item)) : '' };
  if (p) Object.assign(map, { AAAA: pad(p[0], 4), YYYY: pad(p[0], 4), AA: pad(p[0] % 100), YY: pad(p[0] % 100),
    MM: pad(p[1]), JJ: pad(p[2]), DD: pad(p[2]), hh: pad(p[3]), HH: pad(p[3]), mm: pad(p[4]), ss: pad(p[5]), SS: pad(p[5]) });
  const out = sanitizeName(pattern.replace(TOKEN_RE, (_, k) => map[k] ?? ''))
    .replace(/[_\- ]+$/, '');
  return out || null;
}

// Order used for the counter: shooting date, then file name
function renameOrder(items) {
  const key = new Map(items.map(it => [it, cur(it, 'date') || '9999']));
  return [...items].sort((a, b) => PLAIN_ORDER.compare(key.get(a), key.get(b)) || NAME_ORDER.compare(a.name, b.name));
}

// Proposed new names for every item that has a rename pattern, without collisions
function plannedNames() {
  const plan = new Map();
  if (!state.items.some(i => i.rename != null)) return plan;
  const byDir = new Map();
  for (const it of state.items) {
    addTo(byDir, it.dirKey, it);
  }
  for (const items of byDir.values()) {
    const taken = new Set(items.filter(i => i.rename == null).map(i => i.name.toLowerCase()));
    const renamed = items.filter(i => i.rename != null)
      .sort((a, b) => PLAIN_ORDER.compare(cur(a, 'date') || '', cur(b, 'date') || '') || PLAIN_ORDER.compare(a.name, b.name));
    for (const it of renamed) {
      const base = renderPattern(it.rename, it);
      if (!base) { plan.set(it.id, it.name); taken.add(it.name.toLowerCase()); continue; }
      const ext = (it.meta && it.meta.realExt) || extOf(it.name); // a wrong extension is corrected
      let cand = `${base}.${ext}`, n = 1;
      while (taken.has(cand.toLowerCase())) cand = `${base}_${n++}.${ext}`;
      taken.add(cand.toLowerCase());
      plan.set(it.id, cand);
    }
  }
  return plan;
}

// Names of a photo: the file's, and the one it will take when a renaming waits (kept while nothing changes)
let newNames = null;
function newNameOf(it) {
  if (it.rename == null) return it.name;
  if (!newNames || newNames.v !== dataVer || newNames.rev !== libRev || newNames.items !== state.items) newNames = { v: dataVer, rev: libRev, items: state.items, plan: plannedNames() };
  return newNames.plan.get(it.id) || it.name;
}
const bothNames = (it) => { const n = newNameOf(it); return n === it.name ? [n] : [it.name, n]; };

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'list' && tag === 'input') { el.dataset.suggest = v; attachSuggest(el); }
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) el.append(k.nodeType ? k : document.createTextNode(k));
  return el;
}
// Suggestions for a text field with a datalist (h(): `list`), instead of the browser's list, which on a phone covers
// the keyboard with every value: only once something is typed, a few matches (start of the value, then of a word,
// then anywhere; accents and case ignored) as chips under the field's row. Completes the text after the last « ; ».
// vals (several photos with different values, fileValues()): offered as soon as the empty field is touched, with their
// number of photos; one of them for all, or another text.
const SUGG_MAX = 8;
// Touch screen: something chosen by a tap must not bring the keyboard back. refocus(): the field again, for a computer, or on a
// touch screen only while it is still being typed in (`typing`: it had the focus).
const touchMq = matchMedia('(hover: none), (pointer: coarse)');
const leaveField = () => { const a = document.activeElement; if (touchMq.matches && a && a.matches('input, textarea')) a.blur(); };
const refocus = (el, typing = document.activeElement === el) => { if (el && (typing || !touchMq.matches)) el.focus(); };
function attachSuggest(inp, vals = null) {
  if (inp.setSuggest) { inp.setSuggest(vals); return; }
  inp.setSuggest = (v) => { vals = v; };
  let box = null, hits = [], at = -1, all = false;
  const part = () => { if (!inp.dataset.suggest) return { head: '', q: inp.value.trim() }; const v = inp.value, i = v.lastIndexOf(';'); return { head: i < 0 ? '' : v.slice(0, i + 1) + ' ', q: v.slice(i + 1).trim() }; };
  const hide = () => { if (box) box.remove(); box = null; hits = []; at = -1; all = false; };
  const pick = (x) => {
    if (x.run) { hide(); if (touchMq.matches) inp.blur(); x.run(); return; }
    inp.value = x.n ? x.v : part().head + x.v; hide();
    if (x.n && !x.v) inp.placeholder = x.text;
    inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
    if (touchMq.matches) inp.blur(); // chosen: the keyboard goes
  };
  const draw = () => {
    const keep = (e) => e.preventDefault(); // the field keeps the focus
    const items = hits.map((x, i) => h('button', { type: 'button', class: 'suggitem' + (i === at ? ' on' : '') + (x.n && !x.v ? ' none' : ''), role: 'option', title: x.text,
      onpointerdown: keep, onclick: () => pick(x) }, h('span', {}, x.text), x.n ? h('span', { class: 'cnt' }, String(x.n)) : null));
    if (hits.more) items.push(h('button', { type: 'button', class: 'suggitem more', onpointerdown: keep, onclick: () => { all = true; update(); } }, `+ ${hits.more}`));
    if (!box) {
      box = h('div', { class: 'sugglist', role: 'listbox' });
      let anchor = inp.closest('.row, .inline, label') || inp;
      while (anchor.parentElement && /flex/.test(getComputedStyle(anchor.parentElement).display)
        && !getComputedStyle(anchor.parentElement).flexDirection.startsWith('column')) anchor = anchor.parentElement;
      // Fields in a grid: under the whole line of the field
      if (anchor.parentElement && getComputedStyle(anchor.parentElement).display === 'grid') {
        const y = anchor.offsetTop; while (anchor.nextElementSibling && Math.abs(anchor.nextElementSibling.offsetTop - y) < 4) anchor = anchor.nextElementSibling;
      }
      anchor.after(box);
    }
    box.replaceChildren(...items);
  };
  const update = () => {
    const dl = document.getElementById(inp.dataset.suggest), q = fold(part().q);
    if (document.activeElement !== inp) return hide();
    const whole = inp.value.trim();
    if (vals && (!whole || vals.some(x => x.v === whole))) {
      hits = all ? [...vals] : vals.slice(0, SUGG_MAX); hits.more = vals.length - hits.length;
      at = -1; draw(); return;
    }
    if ((!dl && !vals && !inp.more) || !q) return hide();
    const found = [], seen = new Set();
    const add = (v, x) => {
      const f = fold(v), i = f.indexOf(q);
      if (!v || i < 0 || seen.has(x.text)) return;
      seen.add(x.text); found.push([i === 0 ? 0 : /[\s/\-'’(.,]/.test(f[i - 1]) ? 1 : 2, x]);
    };
    if (!part().head) for (const x of vals || []) if (!x.run) add(x.v, x);
    for (const x of inp.more ? inp.more() : []) add(x.v, x); // o.more(): [{ v, text, run }]
    if (dl) for (const o of dl.options) add(o.value, { v: o.value, text: o.value.split('/').join(' › ') });
    found.sort((a, b) => a[0] - b[0] || byFr(a[1].text, b[1].text));
    hits = found.slice(0, SUGG_MAX).map(x => x[1]);
    if (!hits.length || (hits.length === 1 && fold(hits[0].v) === q && !hits[0].run)) return hide();
    at = -1; draw();
  };
  inp.setAttribute('autocomplete', 'off');
  inp.addEventListener('input', (e) => { if (e.isTrusted) update(); });
  inp.addEventListener('focus', update);
  inp.addEventListener('click', () => { if (vals && !box) update(); });
  inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp) hide(); }, 150));
  inp.addEventListener('keydown', (e) => {
    if (!box) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length + 1) % (hits.length + 1); if (at === hits.length) at = -1; draw(); }
    else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); e.stopImmediatePropagation(); pick(hits[at]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); hide(); }
  });
}
// Bottom sheet dialog (class "sheet" + cls), removed from the page when closed. A click on the backdrop
// closes it (unless backdrop is false). The caller fills it, then calls d.showModal().
// calm: no field takes the focus when it opens (no keyboard before one is touched); always so on a touch screen, where the field
// left for the window does not get the focus back either when it closes
function openSheet({ cls = '', id = null, onClose = null, backdrop = true, calm = false } = {}) {
  calm = calm || touchMq.matches;
  const d = h('dialog', { class: 'sheet' + (cls ? ' ' + cls : ''), id, tabindex: calm ? '-1' : null });
  // calm: opened without its first field taking the focus (the phone's keyboard would come up); the window itself has it
  if (calm) d.showModal = () => { leaveField(); d.inert = true; HTMLDialogElement.prototype.showModal.call(d); d.inert = false; d.focus({ preventScroll: true }); };
  d.addEventListener('close', () => { if (onClose) onClose(d); d.remove(); });
  if (backdrop) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  document.body.append(d);
  return d;
}
function sheetHead(title, sub) { return h('div', { class: 'sheethead' }, title, sub ? h('small', {}, sub) : null); }
// A choice chip of the sheets and bars (on: checked; o: { n: count, title, k: data-k })
function fchip(on, label, onclick, o = {}) {
  return h('button', { class: 'fchip' + (on ? ' on' : ''), 'aria-pressed': String(on), title: o.title || null, 'data-k': o.k ?? null, onclick },
    on ? icon('check') : null, h('span', {}, label), o.n != null ? h('span', { class: 'cnt' }, String(o.n)) : null);
}
// Chips of a long list of values: the CHIPS_MAX most frequent and those chosen, then « Plus (n)… » opening the whole
// list. opts: [[value, label, n]]; sel: chosen values; onPick(values); o: { id, all: chip for « no choice », title, one (single choice) }
const CHIPS_MAX = 6;
function moreChips(opts, sel, onPick, o) {
  const by = [...opts].sort((a, b) => b[2] - a[2]), top = by.filter((x, i) => i < CHIPS_MAX || sel.includes(x[0]));
  const flip = (v) => onPick(o.one ? (sel.includes(v) ? [] : [v]) : flipped(sel, v));
  return h('div', { class: 'fchips', id: o.id || null }, fchip(!sel.length, o.all, () => onPick([]), { k: '' }),
    ...top.map(([v, l, n]) => fchip(sel.includes(v), l, () => flip(v), { n, k: v })),
    opts.length > top.length ? h('button', { class: 'fchip plus', onclick: () => pickValues(opts, sel, onPick, o) }, icon('plus'), h('span', {}, `Plus (${opts.length - top.length})…`)) : null);
}
// Last row of a window with nothing to apply
const tagList = (id) => h('datalist', { id }, allKnownTags().map(t => h('option', { value: t }))); // keywords proposed in a field (list: id)
// Round button that puts one proposal aside
const ignoreBtn = (run) => h('button', { class: 'ghost io', title: 'Ignorer', 'aria-label': 'Ignorer', 'data-k': 'no', onclick: run }, icon('close'));
const closeRow = (d) => h('div', { class: 'frow' }, h('button', { onclick: () => d.close() }, icon('check'), 'Fermer'));
// Empty list: icon, one sentence, more
const emptyBox = (ic, text, ...more) => h('div', { class: 'empty' }, ic, h('div', { class: 'big' }, text), ...more);
// Search field with its icon; line of a picker: search and fold button
const searchBox = (input) => h('label', { class: 'searchbox' }, icon('search'), input);
const pickTools = (search, ...more) => h('div', { class: 'picktools' }, searchBox(search), ...more);
// Foot of a window that shows a tree (.picktree): « Chercher », « Ajouter », fold button, then the buttons; the field comes above
// them once asked. Preview (.picksum) under the title. What is added goes under the element chosen in the tree.
// o: { find: label, search(): redraw with .q, fold, buttons, add: { label, at(): parent chosen, root(): none chosen any more,
// clean(text) → path, make(path) → false when refused, any(): the search found something, preview(path), one: a single name } }
function pickFoot(d, o) {
  let mode = '';
  const A = o.add, input = h('input', { type: 'search' }), box = searchBox(input), at = h('button', { class: 'fchip pickat', 'data-k': 'at', title: 'Mettre à la racine', onclick: () => { A.root(); refocus(input); } });
  const ok = h('button', { class: 'io', title: 'Créer', 'aria-label': 'Créer', 'data-k': 'make', onclick: () => F.make() }, icon('check'));
  const line = h('div', { class: 'findline hidden' }, at, box, ok);
  const btn = (m, ic, label) => h('button', { class: 'ghost io findbtn', 'data-k': m, title: label, 'aria-label': label, onclick: () => F.set(mode === m ? '' : m) }, icon(ic));
  const bs = [btn('find', 'search', o.find), A ? btn('add', 'plus', A.label) : null].filter(Boolean);
  const F = {
    el: h('div', { class: 'frow pickfoot' }, line, ...bs, o.fold || null, ...o.buttons), sum: h('div', { class: 'picksum' }),
    get q() { return mode === 'find' ? input.value : ''; },
    get adding() { return mode === 'add'; },
    // Paths typed: under the element chosen, unless the whole path was typed
    get paths() { return mode !== 'add' ? [] : (A.one ? [input.value] : input.value.split(';')).map(A.clean).filter(Boolean).map(t => { const p = A.at(); return !p || under(t, p) ? t : `${p}/${t}`; }); },
    // Mode '' | 'find' | 'add'; a name searched and not found is the one to add
    set(m, text = m === 'add' && mode === 'find' && !A.any() ? input.value : '') {
      mode = m; input.value = text; input.placeholder = m === 'add' ? A.label : o.find; input.setAttribute('aria-label', input.placeholder);
      line.classList.toggle('hidden', !m); box.firstElementChild.replaceWith(icon(m === 'add' ? 'plus' : 'search')); ok.classList.toggle('hidden', m !== 'add');
      for (const b of bs) { b.classList.toggle('on', b.dataset.k === m); b.setAttribute('aria-expanded', String(b.dataset.k === m)); }
      o.search(); if (m) input.focus();
    },
    // Tells where the name typed would go (after each redraw of the tree)
    refresh() {
      const p = mode === 'add' ? A.at() : ''; at.classList.toggle('hidden', !p); if (p) at.replaceChildren(h('span', {}, `dans « ${leafOf(p)} »`), icon('close'));
      const l = F.paths; ok.disabled = !l.length; if (l.length) F.sum.textContent = l.map(A.preview || String).join(' ; ');
    },
    // → false when a name typed was refused
    make() {
      const l = F.paths; if (!l.length) return true;
      for (const p of l) if (A.make(p) === false) return false;
      F.set(''); const el = $('.fresh', d) || $('.picktree input:checked', d); if (el) el.scrollIntoView({ block: 'nearest' });
      return true;
    },
  };
  input.addEventListener('input', () => o.search(true));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); F.set(''); }
    else if (e.key === 'Enter') { e.preventDefault(); if (mode === 'add') F.make(); else if (A && input.value.trim() && !A.any()) F.set('add'); else input.blur(); }
  });
  d.goBack = () => !!mode && (F.set(''), true); // Back key: the field first
  return F;
}
// The path known already under another case, else the path itself
const knownPath = (paths, p) => { for (const x of paths) if (x.toLocaleLowerCase('fr') === p.toLocaleLowerCase('fr')) return x; return p; };
// The whole list, by name, with a search: several values (Appliquer) or one (at once)
function pickValues(opts, sel, onPick, o) {
  const want = new Set(sel), d = openSheet({ cls: 'tagpick', id: 'valuesdlg' });
  const box = h('div', { class: 'picktree' });
  const list = [...opts].sort((a, b) => NAME_ORDER.compare(a[1], b[1]));
  const done = (v) => { d.close(); onPick(v); };
  const render = () => {
    const q = fold(foot.q.trim()), hit = list.filter(x => fold(x[1]).includes(q));
    box.replaceChildren(hit.length ? h('ul', { class: 'tree' }, hit.map(([v, l, n]) => h('li', {}, h('div', { class: 'node' }, h('label', { class: 'lbl', title: l },
      h('input', { type: o.one ? 'radio' : 'checkbox', name: 'pickvalue', checked: want.has(v) || null, onchange: (e) => { if (o.one) return done([v]); e.target.checked ? want.add(v) : want.delete(v); count(); } }),
      h('span', { class: 'nm' }, l), h('span', { class: 'cnt' }, String(n))))))) : h('p', { class: 'intro' }, 'Aucun résultat.'));
  };
  const count = () => { foot.sum.textContent = want.size ? plural(want.size, 'choix') : ''; };
  const foot = pickFoot(d, { find: 'Rechercher', search: () => { box.scrollTop = 0; render(); },
    buttons: [h('button', { class: 'ghost', onclick: () => d.close() }, 'Annuler'), o.one ? null : h('button', { onclick: () => done([...want].sort()) }, 'Appliquer')] });
  d.append(sheetHead(o.title), foot.sum, box, foot.el);
  render(); count(); d.showModal(); if (!isMobile()) foot.set('find');
}
// A sheet section: title (.flabel) and content
const sheetSec = (label, ...kids) => h('div', { class: 'sheetsec fsec' }, h('div', { class: 'flabel' }, label), ...kids);
// Segmented buttons (every .seg of the page): [[value, label, title?, disabled?]], current value, onPick(value);
// o: { id, attr (data-<attr> = value), style }
const segBtns = (opts, cur, onPick, o = {}) => h('div', { class: 'seg', id: o.id || null, style: o.style || null },
  ...opts.map(([v, l, t, dis]) => h('button', { class: cur === v ? 'on' : '', [o.attr ? 'data-' + o.attr : 'data-v']: v, title: t || null, disabled: dis || null, onclick: () => onPick(v) }, l)));
const pad = (n, l = 2) => String(n).padStart(l, '0');
// "1 photo", "3 photos"
const plural = (n, w) => `${n >= 10000 ? n.toLocaleString('fr-FR') : n} ${w}${n > 1 && !/[sx]$/.test(w) ? 's' : ''}`;
const byFr = new Intl.Collator('fr').compare; // same order as localeCompare(…, 'fr'), much faster
const fmtStamp = (t) => new Date(t).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
// Maps and sets: add to the list kept under a key, count a key, put in or take out
const addTo = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
// Entries of a Map key → number, highest first
const byCount = (m) => [...m].sort((a, b) => b[1] - a[1]);
const tally = (m, k) => m.set(k, (m.get(k) || 0) + 1);
const flipIn = (set, v) => { if (!set.delete(v)) set.add(v); };
const flipped = (list, v) => list.includes(v) ? list.filter(x => x !== v) : [...list, v];
// 'A/B/C' → ['A', 'A/B', 'A/B/C']; own = false: without the path itself
function levels(path, own = true) {
  const out = [];
  for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) out.push(path.slice(0, i));
  if (own) out.push(path);
  return out;
}
const addLevels = (set, path, own) => { for (const p of levels(path, own)) set.add(p); };
// act: { label, run } = a button in the message (shown longer)
function toast(msg, kind = '', act = null) {
  const t = h('div', { class: 'toast ' + kind }, h('span', {}, msg), act ? h('button', { class: 'tact', onclick: () => { t.remove(); act.run(); } }, act.label) : null);
  const box = $('#toasts'); box.append(t);
  if (box.showPopover) { try { box.hidePopover(); } catch { /* not shown */ } box.showPopover(); } // over the open window
  const ms = kind === 'error' ? 9000 : act ? 8000 : 4000;
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 600);
}
function fmtDate(dt, off) {
  const p = dtParts(dt); if (!p) return '—';
  return `${pad(p[2])}/${pad(p[1])}/${p[0]} ${pad(p[3])}:${pad(p[4])}:${pad(p[5])}${off ? ' ' + off : ''}`;
}

// Under the photos: 25/12/26 11:30 (the time zone is a caption of its own)
function fmtShort(dt) {
  const p = dtParts(dt); if (!p) return '—';
  return `${pad(p[2])}/${pad(p[1])}/${pad(p[0] % 100)} ${pad(p[3])}:${pad(p[4])}`;
}

// ---------------------------------------------------------------------------
// Opening a folder
// ---------------------------------------------------------------------------
async function openFolder() {
  if (!window.showDirectoryPicker) {
    toast('Ce navigateur ne permet pas d\'ouvrir un dossier. Utilisez Microsoft Edge ou Google Chrome.', 'error');
    return;
  }
  if (dirtyCount() && !await askLose('Ouvrir un autre dossier')) return;
  let dir;
  try { dir = await window.showDirectoryPicker({ mode: 'readwrite', id: 'photos' }); }
  catch (e) { if (e.name !== 'AbortError') toast('Impossible d\'ouvrir le dossier : ' + e.message, 'error'); return; }
  await loadFolder(dir);
}

// A new set of photos (folder or shared photos): forget the previous one.
let loadGen = 0;
function resetItems(root, shared) {
  loadGen++;
  if (root || shared) startEngines(); // phone: once the index is shown (boot), or at the first need
  state.shared = shared; document.body.classList.toggle('shared', shared);
  state.phone = false; document.body.classList.remove('phone');
  state.root = root; state.pick = null; state.rulesSkipped.clear(); clearKeep(); facet.folded.clear();
  state.items = []; state.byId.clear(); state.selected.clear(); state.knownTags.clear(); state.knownAuthors.clear();
  touch();
}
function addItem(props) {
  const it = { id: nextId++, origName: props.name, rel: '', dirKey: '.', fileHandle: null, dirHandle: null,
    meta: null, edits: {}, rename: null, thumbUrl: null, thumbState: 0, ...props };
  state.items.push(it); state.byId.set(it.id, it); touch();
  return it;
}

async function loadFolder(dir) {
  resetItems(dir, false);
  $('#folder-name').textContent = dir.name;
  const recursive = state.recursive;
  const found = [];
  async function scan(d, rel) {
    for await (const [name, handle] of d.entries()) {
      if (handle.kind === 'directory') {
        if (recursive && name !== BACKUP_DIR && !name.startsWith('.')) await scan(handle, rel ? `${rel}/${name}` : name);
      } else {
        const ext = extOf(name).toLowerCase();
        if (EXTS.includes(ext)) found.push({ name, ext, handle, dir: d, rel });
      }
    }
  }
  setStatus('Lecture du dossier…');
  await scan(dir, '');
  for (const f of found) addItem({ name: f.name, ext: f.ext, fileHandle: f.handle, dirHandle: f.dir, rel: f.rel, dirKey: f.rel || '.' });
  renderGrid(); renderPanel(); updateSaveButton();
  if (!state.items.length) { setStatus('Aucune photo ni vidéo dans ce dossier.'); return; }
  await readAllMeta(state.items);
  ignTake(); cutOffer();
}

// The file of an item: a folder item reads its handle, a shared item holds a File.
function fileOf(it) { return it.file ? Promise.resolve(it.file) : it.fileHandle.getFile(); }

// A File is a snapshot: reading it fails ("state had changed", NotReadableError) if the file changed on disk
// after getFile(), e.g. a photo the phone's camera or gallery is still finishing (Samsung motion photos).
// Before saving, the contents are read into memory (files up to SNAP_MAX), retrying with a fresh snapshot.
const SNAP_MAX = 200 * 1024 * 1024;
const isStale = (e) => /NotReadable|InvalidState|NotFound/.test(e && e.name) || /state had changed|could not be read/i.test(e && e.message);
async function snapshotOf(it) {
  for (let i = 0; ; i++) {
    try {
      const f = await fileOf(it);
      if (f.size > SNAP_MAX) return f;
      return new File([await f.arrayBuffer()], f.name, { type: f.type, lastModified: f.lastModified });
    } catch (e) {
      if (!isStale(e) || it.file || i >= 3) {
        if (isStale(e)) throw new Error('le fichier a été modifié par une autre application pendant la lecture (photo en cours de traitement par l\'appareil ?) : réessayez dans quelques secondes');
        throw e;
      }
      await sleep(700 * (i + 1));
    }
  }
}

// ---------------------------------------------------------------------------
// Photos shared from another app (Android Share menu → Web Share Target)
// ---------------------------------------------------------------------------
// The service worker (web/sw.js) receives the POST from the Share menu, stores the files in
// the SHARE_CACHE cache and redirects to ./?partage. The page takes them from there.
const SHARE_CACHE = 'photos-meta-shared';
const TYPE_EXT = { 'image/jpeg': 'jpg', 'image/heic': 'heic', 'image/heif': 'heif', 'image/png': 'png', 'image/webp': 'webp', 'image/tiff': 'tif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/x-m4v': 'm4v', 'video/3gpp': '3gp', 'video/mp2t': 'mts', 'video/m2ts': 'mts', 'video/avchd-stream': 'mts' };

async function takeSharedFiles() {
  if (!('caches' in window)) return [];
  const cache = await caches.open(SHARE_CACHE);
  const files = [];
  for (const req of await cache.keys()) {
    const res = await cache.match(req);
    if (res) {
      // Copied into memory: the cache entry is deleted just below
      const blob = new Blob([await (await res.blob()).arrayBuffer()], { type: (res.headers.get('content-type') || '') });
      files.push(new File([blob], decodeURIComponent(res.headers.get('x-name') || ''), { type: blob.type, lastModified: Number(res.headers.get('x-modified')) || Date.now() }));
    }
    await cache.delete(req);
  }
  return files;
}

function loadShared(files) {
  resetItems(null, true);
  const used = new Set();
  for (const f of files) {
    let name = sanitizeName(f.name || '') || 'photo';
    let ext = extOf(name).toLowerCase();
    if (!EXTS.includes(ext) && TYPE_EXT[f.type]) { ext = TYPE_EXT[f.type]; name = `${name}.${ext}`; }
    if (!EXTS.includes(ext)) continue;
    let n = 1; const base = baseName(name);
    while (used.has(name.toLowerCase())) name = `${base}_${n++}.${ext}`;
    used.add(name.toLowerCase());
    addItem({ name, ext, file: f, src: f.__src || null });
  }
  $('#folder-name').textContent = `Photos partagées (${state.items.length})`;
  updateDest();
  // With a single photo, select it straight away.
  if (state.items.length === 1) state.selected.add(state.items[0].id);
  // The panel is drawn before the metadata are read (a single photo is selected): a drawing error must not stop the reading.
  try { renderGrid(); renderPanel(); updateSaveButton(); } catch (e) { console.error(e); }
  if (!state.items.length) { setStatus('Aucune photo prise en charge parmi les fichiers partagés.'); return; }
  readAllMeta(state.items).then(nqLoad);
}

async function receiveShare() {
  if (!new URLSearchParams(location.search).has('partage')) return;
  history.replaceState(null, '', location.pathname);
  let files = [];
  try { files = await takeSharedFiles(); } catch (e) { toast('Photos partagées illisibles : ' + e.message, 'error'); }
  if (!files.length) { toast('Aucune photo reçue du partage.', 'error'); return; }
  loadShared(files);
}

// A database of this device (IndexedDB) with its stores, opened once, again if that failed or it was closed.
// Returns (mode, stores = the first one) → transaction.
function deviceDb(name, version, ...stores) {
  let db = null;
  return (mode, which = stores[0]) => {
    if (!db) {
      db = new Promise((res, rej) => {
        const rq = indexedDB.open(name, version);
        rq.onupgradeneeded = () => { for (const n of stores) if (!rq.result.objectStoreNames.contains(n)) rq.result.createObjectStore(n); };
        rq.onsuccess = () => { rq.result.onclose = () => { db = null; }; res(rq.result); };
        rq.onerror = () => rej(rq.error);
      });
      db.catch(() => { db = null; });
    }
    return db.then(d => d.transaction(which, mode));
  };
}
const idbReq = (q) => new Promise((res, rej) => { q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
// Everything in a store: Map key → value
async function idbAll(store) {
  const [k, v] = await Promise.all([idbReq(store.getAllKeys()), idbReq(store.getAll())]);
  return new Map(k.map((x, i) => [x, v[i]]));
}

// Shared mode: the destination folder of the edited copies is remembered (IndexedDB) between sessions.
const kvDb = deviceDb('photos-meta', 1, 'kv');
async function idb(mode, fn) {
  const tx = await kvDb(mode);
  return new Promise((resolve, reject) => {
    tx.onerror = tx.onabort = () => reject(tx.error);
    const r = fn(tx.objectStore('kv')); tx.oncomplete = () => resolve(r && r.result);
  });
}
const idbGet = (k) => idb('readonly', s => s.get(k)).catch(() => null);
const idbSet = (k, v) => idb('readwrite', s => s.put(v, k)).catch(() => {});

// Android app: a photo shared from the Gallery (or opened with the app) is saved over its original.
const inPlaceOf = (it) => !!(window.PhotosMetaApk && window.PhotosMetaApk.inPlace && it.src && it.src.media);
function updateDest() {
  const b = $('#btn-dest');
  b.textContent = state.dest ? `Copies dans : ${state.dest.name}` : 'Dossier des copies…';
  // No copies folder to choose when every shared photo goes back to its original.
  b.classList.toggle('inplace', state.items.length > 0 && state.items.every(inPlaceOf));
}
async function chooseDest() {
  if (!window.showDirectoryPicker) return null;
  try {
    state.dest = await window.showDirectoryPicker({ mode: 'readwrite', id: 'photos-copies', startIn: 'pictures' });
    idbSet('dest', state.dest); updateDest(); return state.dest;
  } catch (e) { if (e.name !== 'AbortError') toast('Impossible d\'ouvrir le dossier : ' + e.message, 'error'); return null; }
}
// Must run first in a click handler: requestPermission and the folder picker need the user's gesture.
async function ensureDest() {
  if (!window.showDirectoryPicker) return 'download';
  if (!state.dest) {
    state.dest = await idbGet('dest');
    if (state.dest && window.PhotosMetaApk && window.PhotosMetaApk.revive) state.dest = window.PhotosMetaApk.revive(state.dest);
    updateDest();
  }
  if (state.dest) {
    try {
      if (await state.dest.queryPermission({ mode: 'readwrite' }) === 'granted' ||
          await state.dest.requestPermission({ mode: 'readwrite' }) === 'granted') return state.dest;
    } catch (e) { /* folder gone: ask again */ }
  }
  return chooseDest();
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// All that has to be asked before a save, so that nothing waits for an answer once it runs (the app may be left).
// → null (nothing saved), or where shared photos go: over the originals in the Android app (photos of the phone),
// otherwise new files in the copies folder (the originals in the gallery are not touched).
async function askSave(items, sure = false) { // sure: already confirmed here
  if (osHidesPosition()) {
    const lost = items.filter(it => it.meta && it.meta.gpsBlank && !cur(it, 'gps') && Object.keys(it.edits).length);
    if (lost.length && !await askSheet('Enregistrer sans position ?', `${plural(lost.length, 'photo')} sans position : Android la retire des fichiers transmis au navigateur. Si l'original en avait une, elle sera perdue.`,
      { label: 'Enregistrer quand même', danger: true })) return null;
  }
  if (!state.shared && !state.phone) return {};
  const here = items.filter(inPlaceOf), copies = items.filter(it => !inPlaceOf(it));
  // Web: ensureDest() first (the folder picker needs the click). App: Android asks once to modify the originals.
  const dest = copies.length ? await ensureDest() : null;
  if (copies.length && !dest) { toast('Choisissez le dossier où enregistrer les photos modifiées.', 'error'); return null; }
  if (here.length) {
    let allowed = false;
    try {
      if (!sure && !await confirmHere('Enregistrer les modifications ?', here, { label: 'Enregistrer', icon: 'check' })) return null;
      allowed = await askWrite(here.map(it => it.src.media));
    } catch (e) { toast('Autorisation impossible : ' + e.message, 'error'); return null; }
    if (!allowed) { toast('Android n\'a pas autorisé la modification des photos : rien n\'a été enregistré.', 'error'); return null; }
  }
  // A file of the same name in the destination (e.g. the original in DCIM/Camera): replace it or keep both.
  let replace = false;
  if (dest && dest !== 'download') {
    const clash = [], plan = plannedNames();
    for (const it of copies) {
      const t = it.rename != null ? (plan.get(it.id) || it.name) : it.name;
      try { await dest.getFileHandle(t); clash.push(t); } catch (e) { /* free */ }
    }
    if (clash.length) replace = await askSheet(clash.length > 1 ? `${clash.length} fichiers existent déjà` : 'Ce fichier existe déjà', `Dans « ${dest.name} » : ${clash.slice(0, 3).join(', ')}${clash.length > 3 ? '…' : ''}`,
      { label: clash.length > 1 ? 'Les remplacer par les versions modifiées' : 'Le remplacer par la version modifiée' }, 'Garder les deux (nom suivi de _1)');
  }
  return { here, copies, dest, replace };
}
async function saveShared(items, { here, copies, dest, replace }) {
  // Index photos are read in full (ExifTool) before being written: by lots on the way, or all of them first when names depend on it
  if (state.phone && items.some(it => it.rename != null)) {
    await hydrate(items, { told: (n, all) => jobTell('saves', n, all, 'run', { step: 'Lecture' }) });
    if (state.saveStop) return;
  }
  undoBegin();
  const plan = plannedNames();
  const backup = $('#opt-backup').checked;
  let ok = 0; const errors = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (state.phone && it.meta && it.meta.light && !state.saveStop) await hydrate(items.slice(i, i + READ_MAX), { quiet: true });
    if (state.saveStop) break;
    saveStatus(items, i);
    if (inPlaceOf(it)) {
      try { if (await saveInPlace(it, plan, backup)) ok++; } catch (e) { errors.push(`${it.name} : ${e.message}`); }
      continue;
    }
    try {
      const file = await snapshotOf(it);
      const w = written(it), metaArgs = Object.keys(it.edits).length ? buildArgs(it) : [];
      let target = it.rename != null ? (planOf(plan, it).get(it.id) || it.name) : it.name;
      let data = file;
      if (metaArgs.length) data = (await etWrite({ file, ext: etExt(it), args: metaArgs, stripMotion: w.edits.motion === false })).buf;
      const out = new File([data], target, { type: file.type, lastModified: Date.now() });
      if (dest === 'download') download(out, target);
      else {
        if (!replace) target = await uniqueIn(dest, target);
        await writeFile(await dest.getFileHandle(target, { create: true }), out);
      }
      it.file = new File([out], target, { type: out.type });
      setName(it, target); savedItem(it, w); ok++;
    } catch (e) {
      errors.push(`${it.name} : ${e.message}`);
    }
  }
  if (state.phone) await phoneAfterSave(here.filter(it => saveRun.wrote.has(it)));
  const where = !copies.length ? (backup ? ` (originaux copiés dans « ${BACKUP_DIR} »)` : ' sur les originaux')
    : dest === 'download' ? ' (copies téléchargées)' : ` dans « ${dest.name} »`;
  await endSave(items, ok, errors, `${ok} ${savedWord(items)}${where}.`);
}

// One shared photo of the phone, written over its original (MediaStore), renamed in its folder if asked.
async function saveInPlace(it, plan, backup) {
  const apk = window.PhotosMetaApk, media = it.src.media, cur = it.src.name || it.name;
  const w = written(it), metaArgs = Object.keys(it.edits).length ? buildArgs(it) : [];
  let target = it.rename != null ? (planOf(plan, it).get(it.id) || cur) : cur;
  if (target.toLowerCase() === cur.toLowerCase()) target = cur;
  if (!metaArgs.length && target === cur) { it.rename = null; return false; }
  const file = await snapshotOf(it);
  if (backup || keepsOriginal(it)) { await apk.backupMedia(media, BACKUP_DIR); origDrop(); }
  let data = null;
  if (metaArgs.length) {
    data = (await etWrite({ file, ext: etExt(it), args: metaArgs, stripMotion: w.edits.motion === false })).buf;
  }
  const kept = await undoSave(it, data ? file : null), sum = data && await sha(data);
  if (data) await cutNow(it, kept, file, sum);
  if (data) await apk.writeMedia(media, new Blob([data]));
  if (target !== cur) { const e = await apk.renameMedia(media, target); it.src.name = (e && e.name) || target; }
  writtenHere(it, it.src.name || cur, data && new Blob([data]));
  await undoKeep(it, kept, sum);
  savedItem(it, w);
  return true;
}
const setName = (it, name) => { ignFollow(it.name, name); it.name = it.origName = name; it.ext = extOf(name).toLowerCase(); };
// A photo of the phone after a write (data null: only renamed); one of the index is read from the phone each time (not kept in memory)
function writtenHere(it, name, data) {
  it.src.name = name;
  if (it.mid == null) it.file = new File([data || it.file], name, { type: it.file.type, lastModified: Date.now() });
  else it.fileHandle = window.PhotosMetaApk.mediaHandle({ ...it.fileHandle._e, name, ...(data ? { size: data.size } : {}), mtime: Date.now() });
  setName(it, name);
}

// Counts beside the title; what is going on (« … · lecture 3 / 10 ») apart, so that the counts stay readable
let readBusy = '';
function setStatus(s) {
  const m = /^(.*(?:photo|vidéo)s?) · ((?:lecture|accès).*)$/.exec(s || '');
  $('#status').textContent = m ? m[1] : s || '';
  readBusy = m ? m[2].charAt(0).toUpperCase() + m[2].slice(1) : ''; drawRuns();
}
function countText() {
  const v = state.items.filter(isVideo).length, p = state.items.length - v;
  return v ? (p ? `${plural(p, 'photo')} · ${plural(v, 'vidéo')}` : plural(v, 'vidéo')) : plural(p, 'photo');
}

// Metadata already read, kept per file in IndexedDB ('photos-meta-cache'): a folder opened again is read with ExifTool
// only for the files added or changed since (same path in the folder, size and date). Folders only (not the phone
// index, which has its own, nor shared photos). The key of every entry changes with READ_TAGS.
const META_CACHE_V = (() => { let x = 7; for (const c of READ_TAGS.join(',')) x = (Math.imul(x, 31) + c.charCodeAt(0)) | 0; return 'm3.' + (x >>> 0).toString(36); })();
const metaDb = deviceDb('photos-meta-cache', 1, 'meta');
const metaStore = async (mode) => (await metaDb(mode)).objectStore('meta');
const cacheKeyOf = (it) => `${state.root.name}/${it.rel ? it.rel + '/' : ''}${it.name}`;
async function cacheGetAll(keys) {
  const st = await metaStore('readonly');
  return Promise.all(keys.map(k => idbReq(st.get(k)).catch(() => null)));
}
async function cachePut(list) {
  try { const st = await metaStore('readwrite'); for (const [k, v] of list) st.put(v, k); } catch (e) { /* cache only */ }
}
// Size and date of a file without reading it (Android app folders: from the folder listing).
async function statOf(it) {
  const e = it.fileHandle && it.fileHandle._e;
  if (e && e.size != null && e.mtime) return { size: e.size, mtime: e.mtime };
  const f = await fileOf(it); return { size: f.size, mtime: f.lastModified };
}
// Thumbnails kept only where the page cannot draw one from the file itself
const cacheMeta = (it, m) => {
  if (!m || !m['IFD1:ThumbnailImage'] || !BROWSER_IMG.includes(it.ext)) return m;
  const { ['IFD1:ThumbnailImage']: _, ...rest } = m; return rest;
};
// Entries not written for 180 days are dropped, once a week.
async function pruneMetaCache() {
  if (Date.now() - Number(lsGet('pm.cachePrune', '0')) < 7 * 864e5) return;
  lsSet('pm.cachePrune', String(Date.now()));
  try {
    const st = await metaStore('readwrite'); const old = Date.now() - 180 * 864e5;
    const q = st.openCursor();
    q.onsuccess = () => { const c = q.result; if (!c) return; if (!c.value || c.value.v !== META_CACHE_V || c.value.t < old) c.delete(); c.continue(); };
  } catch (e) { /* cache only */ }
}

function takeMeta(it, raw) {
  it.meta = parseMeta(raw); it.meta.realExt = realExtOf(it, raw); touch(it);
  it.meta.tags.forEach(t => { if (!ruleFor(t)) addKnownTag(t, false); });
  it.meta.author.forEach(a => addKnownAuthor(a, false)); learnPlaces([it]);
  updateCard(it);
}

// Several files per ExifTool run (Perl's start-up is most of the cost of a small file), but at most
// READ_BYTES in all, so that a phone's memory holds the batch: large files (videos) still go one or a few at a time.
const READ_MAX = 24, READ_BYTES = 64 * 1048576;
async function readAllMeta(items, { propose = true } = {}) {
  const gen = loadGen;
  const all = items;
  state.loading = true;
  // Unchanged files of a folder: from the cache
  const useCache = !!(state.root && !state.shared && !state.phone && window.indexedDB);
  const stats = new Map();
  if (useCache) {
    setStatus('Lecture du dossier…');
    try {
      await eachOf(items, 16, async (it) => { try { stats.set(it.id, await statOf(it)); } catch (e) { /* file vanished */ } });
      const hits = await cacheGetAll(items.map(cacheKeyOf));
      if (gen !== loadGen) return;
      const miss = [];
      items.forEach((it, i) => {
        const c = hits[i], st = stats.get(it.id);
        if (st) { it.stat = st; it.size = st.size; }
        if (c && st && c.v === META_CACHE_V && c.size === st.size && c.mtime === st.mtime && c.meta) takeMeta(it, c.meta);
        else miss.push(it);
      });
      items = miss;
    } catch (e) { console.warn('cache', e); }
  }
  setStatus('Chargement du moteur ExifTool…');
  try { if (items.length) await startEngines(); }
  catch (e) { toast('Le moteur ExifTool n\'a pas pu démarrer : ' + e.message, 'error'); state.loading = false; return; }
  for (let i = 0; i < items.length;) {
    const chunk = [], files = [];
    let bytes = 0;
    while (i < items.length && chunk.length < READ_MAX && bytes < READ_BYTES) {
      const it = items[i++]; chunk.push(it);
      try { const file = await fileOf(it); files.push({ key: it.id, ext: it.ext, file }); it.size = file.size; bytes += file.size || 0; } catch (e) { /* file vanished */ }
    }
    setStatus(`Lecture des métadonnées ${i} / ${items.length}…`);
    let res = [];
    try { res = await etCall({ type: 'read', files }); }
    catch (e) { toast('Erreur de lecture : ' + e.message, 'error'); }
    if (gen !== loadGen) return; // another folder (or the same one, with or without sub-folders) is being read
    const put = [];
    for (const r of res) {
      const it = state.byId.get(r.key); if (!it) continue;
      takeMeta(it, r.meta);
      const st = stats.get(it.id);
      if (useCache && st && r.meta) put.push([cacheKeyOf(it), { v: META_CACHE_V, size: st.size, mtime: st.mtime, t: Date.now(), meta: cacheMeta(it, r.meta) }]);
    }
    if (put.length) cachePut(put);
    if (chunk.some(it => state.selected.has(it.id))) renderPanel();
  }
  state.loading = false;
  setStatus(countText());
  if (!byName() || facetActive()) renderGrid();
  renderPanel();
  if (propose) proposeTagRules(all);
  if (useCache) faceAutoSoon();
}

// explicit = typed or chosen by the user (brings back a keyword deleted from the library);
// otherwise only found in a folder (a keyword deleted from the library stays deleted).
function addKnownTag(t, explicit = true) {
  if (explicit) levels(t, false).forEach(forgetTagRule);
  addLevels(state.knownTags, t);
  libPut('tags', t, {}, explicit);
}
function addKnownAuthor(a, explicit = true) { state.knownAuthors.add(a); libPut('authors', a, {}, explicit); }
// Keywords offered by autocomplete: the folder's and the library's (with every parent level).
function allKnownTags() {
  const set = new Set(state.knownTags);
  for (const t of libKeys(lib(), 'tags')) addLevels(set, t);
  return [...set].sort(byFr);
}

// ---------------------------------------------------------------------------
// Thumbnails
// ---------------------------------------------------------------------------
const thumbQueue = []; let thumbBusy = 0;
const io = new IntersectionObserver((entries) => {
  for (const en of entries) {
    if (!en.isIntersecting) continue;
    const it = state.byId.get(Number(en.target.dataset.id));
    if (it && !it.thumbState) { it.thumbState = 1; thumbQueue.push(it); }
  }
  pumpThumbs();
}, { rootMargin: '400px' });

function pumpThumbs() {
  while (thumbBusy < 2 && thumbQueue.length) {
    const it = thumbQueue.shift();
    thumbBusy++;
    makeThumb(it).catch(() => { it.thumbState = 3; }).finally(() => { thumbBusy--; updateCard(it); pumpThumbs(); });
  }
}

async function waitMeta(it) { while (!it.meta && state.loading) await sleep(200); }

async function makeThumb(it) {
  if (isMts(it)) { it.thumbUrl = await videoFrame(await mtsPreview(it, 12 * 1048576), 320); it.thumbState = 2; return; }
  const file = await fileOf(it);
  if (isVideo(it)) { it.thumbUrl = await videoFrame(file, 320); it.thumbState = 2; return; }
  if (BROWSER_IMG.includes(it.ext)) {
    const bmp = await createImageBitmap(file, { resizeWidth: 320, resizeQuality: 'medium' });
    it.thumbUrl = await bitmapToUrl(bmp); it.thumbState = 2; return;
  }
  await waitMeta(it);
  if (it.meta && it.meta.thumb) {
    try {
      const blob = new Blob([b64ToBytes(it.meta.thumb)], { type: 'image/jpeg' });
      const bmp = await createImageBitmap(blob, { imageOrientation: 'none' });
      it.thumbUrl = await bitmapToUrl(bmp, it.meta.orientation); it.thumbState = 2; return;
    } catch (e) { /* fall through to full decode */ }
  }
  if (HEIF_EXTS.includes(it.ext)) {
    const blob = await heifDecoder().call({ file, maxSize: 320 });
    it.thumbUrl = URL.createObjectURL(blob); it.thumbState = 2; return;
  }
  it.thumbState = 3;
}

// A frame of a video (about a third of the way in, at most 1 s), as a JPEG object URL. Fails when the
// browser cannot decode the video (e.g. HEVC on a computer without the decoder): no thumbnail then.
async function videoFrame(file, max) {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  const wait = (ev, ms) => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('délai dépassé')), ms);
    v.addEventListener(ev, () => { clearTimeout(t); res(); }, { once: true });
    v.addEventListener('error', () => { clearTimeout(t); rej(new Error('vidéo illisible')); }, { once: true });
  });
  try {
    v.src = url;
    await wait('loadeddata', 20000);
    const at = Math.min(1, (v.duration || 0) / 3);
    if (at > 0.05) { v.currentTime = at; await wait('seeked', 10000).catch(() => {}); }
    if (!v.videoWidth) throw new Error('vidéo illisible');
    const s = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(v.videoWidth * s)); c.height = Math.max(1, Math.round(v.videoHeight * s));
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
    if (!blob) throw new Error('vidéo illisible');
    return URL.createObjectURL(blob);
  } finally {
    v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url);
  }
}
function fmtDuration(sec) {
  if (!sec) return '';
  sec = Math.round(sec);
  return sec >= 3600 ? `${Math.floor(sec / 3600)}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}` : `${Math.floor(sec / 60)}:${pad(sec % 60)}`;
}

async function bitmapToUrl(bmp, orientation = 1) {
  const rot = orientation === 6 || orientation === 8 || orientation === 5 || orientation === 7;
  const c = document.createElement('canvas');
  c.width = rot ? bmp.height : bmp.width; c.height = rot ? bmp.width : bmp.height;
  const g = c.getContext('2d');
  switch (orientation) {
    case 2: g.transform(-1, 0, 0, 1, bmp.width, 0); break;
    case 3: g.transform(-1, 0, 0, -1, bmp.width, bmp.height); break;
    case 4: g.transform(1, 0, 0, -1, 0, bmp.height); break;
    case 5: g.transform(0, 1, 1, 0, 0, 0); break;
    case 6: g.transform(0, 1, -1, 0, bmp.height, 0); break;
    case 7: g.transform(0, -1, -1, 0, bmp.height, bmp.width); break;
    case 8: g.transform(0, -1, 1, 0, 0, bmp.width); break;
  }
  g.drawImage(bmp, 0, 0); bmp.close();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  return URL.createObjectURL(blob);
}

// ---------------------------------------------------------------------------
// Icons (24×24 line drawings, stroke = currentColor) and theme
// ---------------------------------------------------------------------------
const ICONS = {
  film: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M8 5v14M16 5v14M3 9.7h5M3 14.3h5M16 9.7h5M16 14.3h5"/>',
  raw: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/>',
  open: '<path d="M13.5 4H20v6.5M20 4l-9 9"/><path d="M10 5H6.5A2.5 2.5 0 0 0 4 7.5v10A2.5 2.5 0 0 0 6.5 20h10a2.5 2.5 0 0 0 2.5-2.5V14"/>',
  share: '<circle cx="18" cy="5" r="2.7"/><circle cx="6" cy="12" r="2.7"/><circle cx="18" cy="19" r="2.7"/><path d="M8.4 10.7l7.2-4.3M8.4 13.3l7.2 4.3"/>',
  photos: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="1.8"/><path d="M21 15.5l-4.5-4.5L6 21"/>',
  edit: '<path d="M4 20h4.5L19.3 9.2a2.1 2.1 0 0 0 0-3l-1.5-1.5a2.1 2.1 0 0 0-3 0L4 15.5z"/><path d="M13.5 6l4.5 4.5"/>',
  library: '<path d="M12.6 3.4L20.6 11.4a2 2 0 0 1 0 2.8l-6.4 6.4a2 2 0 0 1-2.8 0L3.4 12.6A2 2 0 0 1 3 11.4V5a2 2 0 0 1 2-2h6.4a2 2 0 0 1 1.2.4z"/><circle cx="8" cy="8" r="1.6"/>',
  tag: '<path d="M12.6 3.4L20.6 11.4a2 2 0 0 1 0 2.8l-6.4 6.4a2 2 0 0 1-2.8 0L3.4 12.6A2 2 0 0 1 3 11.4V5a2 2 0 0 1 2-2h6.4a2 2 0 0 1 1.2.4z"/><circle cx="8" cy="8" r="1.6"/>',
  more: '<circle class="f" cx="12" cy="5" r="1.9"/><circle class="f" cx="12" cy="12" r="1.9"/><circle class="f" cx="12" cy="19" r="1.9"/>',
  check: '<path d="M4.5 12.5l5 5L20 7"/>',
  undo: '<path d="M9 14.5L4 9.5l5-5"/><path d="M4 9.5h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  selectall: '<rect x="3" y="3" width="14" height="14" rx="3.5"/><path d="M7 10l2.5 2.5L14 8"/><path d="M21 7.5V17a4 4 0 0 1-4 4H7.5"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  filter: '<path d="M4 5.5h16l-6.2 7.3v5.4l-3.6 1.8v-7.2z"/>',
  group: '<rect x="3.5" y="3.5" width="17" height="6" rx="2"/><path d="M5 14h14M5 17.5h14M5 21h9"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  star: '<path d="M12 3.8l2.5 5.1 5.6.8-4 3.9 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4-3.9 5.6-.8z"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle class="f" cx="4.5" cy="6" r="1.4"/><circle class="f" cx="4.5" cy="12" r="1.4"/><circle class="f" cx="4.5" cy="18" r="1.4"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  grip: '<path d="M4.5 9.5h15M4.5 14.5h15"/>',
  chevron: '<path d="M9 5.5l6.5 6.5L9 18.5"/>',
  chevdown: '<path d="M5.5 9l6.5 6.5L18.5 9"/>',
  foldall: '<path d="M7 3.5l5 5 5-5M7 20.5l5-5 5 5M4 12h16"/>',
  unfoldall: '<path d="M7 8l5-5 5 5M7 16l5 5 5-5M4 12h16"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
  author: '<path d="M12 20h8.5"/><path d="M16.2 3.8a2.3 2.3 0 0 1 3.2 3.2L7.5 18.9 3.5 20l1.1-4z"/>',
  rename: '<path d="M4 7V5h16v2M12 5v14M8.5 19h7"/>',
  place: '<path d="M12 21s-7-6.1-7-11.2a7 7 0 0 1 14 0C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.4"/>',
  cloud: '<path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.6 3.8 3.8 0 0 1-.4 7.4z"/>',
  target: '<circle cx="12" cy="12" r="6.5"/><circle class="f" cx="12" cy="12" r="2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12.5a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5L18 7M9 7V4.5h6V7"/>',
  move: '<path d="M4 12h11M11 8l4 4-4 4"/><path d="M19 4v16"/>',
  ungroup: '<path d="M21 6H11M21 12H11M21 18H3"/><path d="M7 8l-4 4 4 4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.6v.1"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  install: '<path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5M5 20.5h14"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.3L20 15.5"/><path d="M20 20v-4.5h-4.5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/>',
  apply: '<path d="M4.5 12.5l5 5L20 7"/>',
  logout: '<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
  camera: '<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.4-2h4.6l1.4 2h1.8A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.5"/>',
  map: '<path d="M9 4.5L3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 6.5z"/><path d="M9 4.5v13M15 6.5v13"/>',
  paste: '<rect x="5" y="4.5" width="14" height="16.5" rx="2.5"/><path d="M9 4.5V3h6v1.5"/><path d="M9 11h6M9 15h4"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7.5 14h9"/>',
  zone: '<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.6-2-3.4-2.4.9a7.5 7.5 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.4A7.5 7.5 0 0 0 7 6.4l-2.4-.9-2 3.4 2 1.6a7.6 7.6 0 0 0 0 3l-2 1.6 2 3.4 2.4-.9a7.5 7.5 0 0 0 2.6 1.5l.4 2.4h4l.4-2.4a7.5 7.5 0 0 0 2.6-1.5l2.4.9 2-3.4z"/>',
  noface: '<circle cx="12" cy="12" r="8.5"/><path d="M9 10h.01M15 10h.01M6 18L18 6"/>',
  face: '<circle cx="12" cy="12" r="8.5"/><path d="M9 10h.01M15 10h.01M8.5 14.5a4.5 4.5 0 0 0 7 0"/>',
};
function icon(name, cls = '') {
  const s = document.createElement('span');
  s.className = 'ic' + (cls ? ' ' + cls : '');
  s.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  return s;
}
function fillIcons(root = document) {
  for (const el of root.querySelectorAll('i[data-ic]')) el.replaceWith(icon(el.dataset.ic));
}
// Theme: 'auto' follows the system; 'light' / 'dark' force it.
function applyTheme(t = lsGet('pm.theme', 'auto')) {
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  const dark = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  const meta = $('meta[name=theme-color]');
  if (meta) meta.content = dark ? '#000000' : '#f3f3f5';
  for (const b of $$('#theme-seg button')) b.classList.toggle('on', b.dataset.theme === t);
  if (hdr.paper) { hdrTone(); hdrPlace(); }
}

// ---------------------------------------------------------------------------
// Grid
// ---------------------------------------------------------------------------
// Search box, library pick and "Filtres" (missing values), then the sort: one entry per photo.
const NAME_ORDER = new Intl.Collator('fr', { numeric: true });
const dateKey = (it) => cur(it, 'date') || it.fileDate || '';
// Fields searched by the search box (chips above it, several at once; none = all), remembered in pm.searchIn.
const SEARCH_IN = {
  name: { label: 'Nom', of: bothNames },
  title: { label: 'Titre et légende', of: it => [cur(it, 'title'), cur(it, 'desc')] },
  tags: { label: 'Mots-clés', of: it => keywordsOf(it) },
  people: { label: 'Personnes', of: it => peopleOf(it) },
  author: { label: 'Auteur', of: it => cur(it, 'author') || [] },
  place: { label: 'Lieu', of: it => Object.values(cur(it, 'place') || {}) },
  date: { label: 'Date', of: it => [dayWords(dateKey(it).slice(0, 10))] },
  folder: { label: 'Dossier', of: it => [it.rel] },
};
// Everything a day can be searched by: « 25/12/2026 25/12/26 vendredi 25 décembre 2026 »
const dayWordsMemo = new Map();
function dayWords(day) {
  let w = dayWordsMemo.get(day);
  if (w == null) { const p = dtParts(day + ' 00:00:00'); w = p ? `${pad(p[2])}/${pad(p[1])}/${p[0]} ${pad(p[2])}/${pad(p[1])}/${pad(p[0] % 100)} ${dayLabel(p[0], p[1], p[2])}` : ''; dayWordsMemo.set(day, w); }
  return w;
}
let searchIn = new Set(); // read in boot()
// Folded search text of a photo, kept until the photo or the searched fields change.
function searchFolded(it, scope) {
  const k = (it.v || 0) + '|' + scope + (it.rename == null ? '' : '|' + newNameOf(it));
  if (!it.sf || it.sf[0] !== k) it.sf = [k, fold(searchText(it))];
  return it.sf[1];
}
function searchText(it) {
  // « Tout »: every field of the chips; the keywords with their whole path, people included
  if (!searchIn.size) return [...Object.entries(SEARCH_IN).flatMap(([k, x]) => k === 'tags' || k === 'people' ? [] : x.of(it)), ...(cur(it, 'tags') || [])].join(' ');
  return [...searchIn].flatMap(k => SEARCH_IN[k].of(it)).join(' ');
}
// Lists drawn from all the photos for the current view, kept while nothing changes (a tap on a phone with tens of
// thousands of photos would otherwise filter, sort and group them several times). Key: the view; dropped when dataVer moves.
const viewMemos = new Map(); let viewMemosVer = -1;
// Which photos of the phone are shown (view, album, folder, checked folders, sub-folders); 0 for a folder
const scopeSig = () => state.phone ? [phone.view, phone.album, phone.path, [...phone.checked], state.recursive] : 0;
function viewMemo() {
  if (viewMemosVer !== dataVer) { viewMemos.clear(); viewMemosVer = dataVer; }
  const sig = JSON.stringify([state.phone, state.filter, [...searchIn], state.sort, facet.group, fullPath(facet.group), groupRootsSig(), [...facet.missing], facet.any, facet.has, facet.rules,
    facet.keepVer, scopeSig(), peopleRoot()]);
  let m = viewMemos.get(sig);
  if (!m || m.items !== state.items || m.pick !== state.pick) {
    m = { items: state.items, pick: state.pick };
    viewMemos.delete(sig); viewMemos.set(sig, m);
    if (viewMemos.size > 6) viewMemos.delete(viewMemos.keys().next().value);
  }
  return m;
}
// Same order as String.prototype.localeCompare() without arguments, much faster.
const PLAIN_ORDER = new Intl.Collator();
const byText = (a, b) => a < b ? -1 : a > b ? 1 : 0; // texts of one shape (dates)
const SORT_DATE_RE = /^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/;
function filteredItems() {
  const m = viewMemo();
  return m.list || (m.list = computeFiltered());
}
const searchTest = (f) => { const scope = [...searchIn].join() + '|' + peopleRoot(); return (it) => searchFolded(it, scope).includes(f); };
// Shown by the search box, and no longer found since it was edited
function searchStale(items) {
  const f = fold(state.filter.trim()); if (!f || review()) return false;
  const lost = items.filter(it => !searchTest(f)(it)); if (!lost.length) return false;
  const shown = new Set(gridList.order); return lost.some(it => shown.has(it));
}
function computeFiltered() {
  const f = fold(state.filter.trim());
  let list = sortedScope();
  if (review()) return list; // a proposal: all its photos
  if (f) list = list.filter(searchTest(f));
  if (facetFiltering()) list = list.filter(it => {
    if (facetMatch(it)) { facet.keep.add(it.id); return true; }
    return facet.keep.has(it.id); // changed since (not by an edit): stays shown until "Actualiser"
  });
  return list;
}
// The photos of the current place (folder, phone view, picked), sorted; kept while only the search or the filters
// change (filtering keeps the order), so that typing a letter does not sort tens of thousands of photos again.
const sortedMemos = new Map(); // of the last places shown
function sortedScope() {
  const k = state.sort + '|' + JSON.stringify(scopeSig());
  let m = sortedMemos.get(k);
  if (m && m.ver === dataVer && m.items === state.items && m.pick === state.pick) return m.list;
  const list = state.pick ? state.items.filter(it => state.pick.ids.has(it.id)) : state.phone ? phoneScope() : state.items;
  // After a change, the old order is kept when the same photos have the same sort keys (most edits)
  const by = sortField(state.sort);
  const keys = list.map(it => (by === 'date' ? dateKey(it) : by === 'size' ? it.size || 0 : '') + '\u0000' + it.rel + '/' + newNameOf(it));
  if (!(m && m.items === state.items && m.pick === state.pick && m.raw.length === list.length
    && list.every((it, i) => it === m.raw[i] && keys[i] === m.keys[i]))) {
    m = { items: state.items, pick: state.pick, raw: list === state.items ? [...list] : list, keys, list: sortList(list) };
    sortedMemos.delete(k); sortedMemos.set(k, m);
    if (sortedMemos.size > 6) sortedMemos.delete(sortedMemos.keys().next().value);
  }
  m.ver = dataVer;
  return m.list;
}
function sortList(list) {
  const C = PLAIN_ORDER.compare;
  if (state.sort === 'date' || state.sort === 'recent') {
    // Dates "YYYY:MM:DD hh:mm:ss" (or '9999' / '') compare like the collator by plain string order (much faster)
    const recent = state.sort === 'recent';
    const rows = list.map(it => { const k = dateKey(it) || (recent ? '' : '9999'); return { it, k, plain: k === '' || k === '9999' || SORT_DATE_RE.test(k) }; });
    const cmp = (x, y) => x.plain && y.plain ? (x.k < y.k ? -1 : x.k > y.k ? 1 : 0) : C(x.k, y.k);
    rows.sort(recent ? (a, b) => cmp(b, a) || C(newNameOf(b.it), newNameOf(a.it)) : (a, b) => cmp(a, b) || C(newNameOf(a.it), newNameOf(b.it)));
    return rows.map(r => r.it);
  }
  list = [...list];
  if (sortField(state.sort) === 'size') { const k = sortIsDesc(state.sort) ? -1 : 1; list.sort((a, b) => k * ((a.size || 0) - (b.size || 0)) || NAME_ORDER.compare(newNameOf(a), newNameOf(b))); return list; }
  {
    const key = new Map(list.map(it => [it, it.rel + '/' + newNameOf(it)]));
    const k = state.sort === 'namez' ? -1 : 1;
    list.sort((a, b) => k * NAME_ORDER.compare(key.get(a), key.get(b)));
  }
  return list;
}
// Grid sort (pm.sort): 'name' / 'namez' (Z → A), 'date' (oldest first) / 'recent' (newest first), 'size' (smallest first) / 'sizez'.
const SORTS = ['name', 'namez', 'date', 'recent', 'size', 'sizez'];
const byName = () => sortIsName(state.sort);
const sortDesc = () => sortIsDesc(state.sort);
// Photos in display order (grouped: order of first appearance in the groups), each once.
function visibleItems() {
  const list = filteredItems();
  if (!facet.group || review()) return list;
  const m = viewMemo();
  if (m.visible) return m.visible;
  const seen = new Set(), out = [];
  for (const g of gridGroups(list)) for (const it of g.items) if (!seen.has(it.id)) { seen.add(it.id); out.push(it); }
  return (m.visible = out);
}

// ---------------------------------------------------------------------------
// Lists of cards: one engine for the photo grid (#grid) and the Personnes window. A list (makeList) is drawn as it is
// scrolled: cards and group headers are queued in order and built GRID_CHUNK at a time when the end of what is drawn
// comes near (thousands of photos would otherwise take seconds). L.order = the cards' items in display order (an item
// may have several cards when grouped); card positions (data-pos) index it (Shift ranges). L.rows = every queued element,
// headers included ({ it, g }: its item, its group), indexed by data-row (fast scroll).
// ---------------------------------------------------------------------------
const GRID_CHUNK = 240, GRID_FIRST = 60;
// o: { fast: fast scroll box, bar: () => floating bar (the fast scroll stops above it), label: (item) => bubble text,
//      on: () => whether the fast scroll may show }
function makeList(host, o = {}) {
  return { host, queue: [], at: 0, end: null, more: null, order: [], rows: [], fsDrag: false, fsTimer: 0, ...o };
}
function listReset(L) {
  L.host.textContent = '';
  L.queue = []; L.at = 0; L.end = null; L.order = []; L.rows = [];
  if (!L.more) L.more = new IntersectionObserver((en) => { if (en.some(e => e.isIntersecting)) listDrain(L); }, { root: L.host, rootMargin: '1500px 0px' });
  L.more.disconnect();
}
const listRow = (L, make, g = null, it = null) => { L.rows.push({ it, g }); L.queue.push(make); };
function listCard(L, it, make, g = null) { const pos = L.order.length; L.order.push(it); listRow(L, () => make(it, pos), g, it); }
function listDrain(L, n = GRID_CHUNK) {
  const frag = document.createDocumentFragment();
  while (n-- > 0 && L.at < L.queue.length) { const el = L.queue[L.at](); el.dataset.row = L.at++; frag.append(el); }
  L.host.insertBefore(frag, L.end);
  if (L.at >= L.queue.length && L.end) { L.more.unobserve(L.end); L.end.remove(); L.end = null; }
}
// First what fills the screen, then down to where the list was scrolled (keepY), the rest as it comes near.
function listFinish(L, keepY = 0) {
  L.end = h('div', { class: 'gridend' });
  L.host.append(L.end);
  listDrain(L, GRID_FIRST);
  while (L.end && L.host.scrollHeight < keepY + L.host.clientHeight * 2) listDrain(L, GRID_FIRST);
  if (L.end) L.more.observe(L.end);
}
// An element of the list, drawing the list down to it if needed.
function listFind(L, sel) {
  let c = $(sel, L.host);
  while (!c && L.at < L.queue.length) { listDrain(L); c = $(sel, L.host); }
  return c;
}
// Header of a group: fold (click), title, count, select the group. o: { folded, none, icon, allSel, onFold, onSelect, menu }
function groupHead(g, o) {
  return withMenu(h('div', { class: 'ghead' + (o.folded ? ' folded' : '') + (g.none ? ' none' : ''), tabindex: 0, role: 'button', 'aria-expanded': String(!o.folded),
    title: (o.folded ? 'Déplier ce groupe' : 'Replier ce groupe') + (o.menu ? ' (clic droit : renommer…)' : ''), onclick: o.onFold,
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } } },
    h('span', { class: 'gchev' }, icon('chevdown')),
    h('span', { class: 'gt', title: g.full || g.label }, o.icon ? icon(o.icon) : null, h('span', {}, g.label)),
    h('span', { class: 'gn' }, String(g.n ?? g.items.length)),
    !o.onSelect ? null : h('button', { class: 'gsel ghost' + (o.allSel ? ' on' : ''), 'aria-label': 'Sélectionner ce groupe', 'aria-pressed': String(!!o.allSel), title: o.selTitle || 'Sélectionner ce groupe (Ctrl+clic : l\'ajouter à la sélection)',
      onclick: (e) => { e.stopPropagation(); o.onSelect(e); } }, ...gselContent(o.allSel))), o.menu);
}
const gselContent = (all) => [icon(all ? 'check' : 'selectall')];
function setGroupHeadSel(head, all) {
  const b = $('.gsel', head); if (!b) return;
  b.classList.toggle('on', all); b.setAttribute('aria-pressed', String(!!all)); b.replaceChildren(...gselContent(all));
}
// Grouped list: o: { folded: Set, fkey(g), icon, isSel(item), onSelect(g, e), menu(g) → function or null, redraw(), card(item, pos), selTitle }
function listGroups(L, groups, o) {
  for (const g of groups) {
    const fkey = o.fkey(g), folded = o.folded.has(fkey);
    listRow(L, () => groupHead(g, { folded, icon: o.icon, allSel: g.items.every(o.isSel), selTitle: o.selTitle, menu: o.menu && o.menu(g),
      onFold: () => { folded ? o.folded.delete(fkey) : o.folded.add(fkey); const y = L.host.scrollTop; o.redraw(); L.host.scrollTop = y; },
      onSelect: o.onSelect && ((e) => o.onSelect(g, e)) }), g);
    if (!folded) for (const it of g.items) listCard(L, it, o.card, g);
  }
}
// Click on a card: Shift = range from the anchor (a = { id, pos }), Ctrl/Cmd or the check box (.chk) = add/remove,
// else 'plain' (the caller decides). picking (selection mode): the whole card adds / removes. Returns the kind of click.
function cardClick(e, list, it, pos, sel, a, picking = false, idOf = (x) => x.id) {
  if (pos == null || list[pos] !== it) pos = list.indexOf(it);
  const toggle = picking || e.ctrlKey || e.metaKey || !!(e.target && e.target.closest && e.target.closest('.chk'));
  const id = idOf(it);
  if (e.shiftKey && a.id != null) {
    let p = a.pos;
    if (p == null || !list[p] || idOf(list[p]) !== a.id) p = list.findIndex(x => idOf(x) === a.id);
    if (p < 0) p = pos;
    if (!(e.ctrlKey || e.metaKey)) sel.clear();
    for (let i = Math.min(p, pos); i <= Math.max(p, pos); i++) sel.add(idOf(list[i]));
    return 'range';
  }
  a.id = id; a.pos = pos;
  if (toggle) { sel.has(id) ? sel.delete(id) : sel.add(id); return 'toggle'; }
  return 'plain';
}
// Menu of an element of a list (group, album, folder): long press, or right click / menu key. menuHost(host) once.
const withMenu = (el, run) => { if (run) { el.classList.add('hasmenu'); el.openMenu = run; } return el; };
function menuHost(host) {
  onLongPress(host, (c) => c.openMenu(), '.hasmenu');
  host.addEventListener('contextmenu', (e) => {
    const c = e.pointerType !== 'touch' && e.target.closest('.hasmenu');
    if (c) { e.preventDefault(); c.openMenu(); }
  });
}
// Long press on a card (or sel) of a list (touch): run(card). The click that follows is dropped, wherever it lands.
function onLongPress(host, run, sel = '.card') {
  let t = 0, x = 0, y = 0, done = false;
  const stop = () => { clearTimeout(t); t = 0; };
  host.addEventListener('pointerdown', (e) => {
    stop(); done = false;
    const c = e.pointerType === 'touch' && e.isPrimary && !e.target.closest('.gsel, .fchk, button.icon') && e.target.closest(sel); if (!c) return;
    x = e.clientX; y = e.clientY;
    t = setTimeout(() => {
      t = 0; done = true; if (navigator.vibrate) navigator.vibrate(15);
      const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); }, end = () => setTimeout(() => document.removeEventListener('click', eat, true), 60);
      document.addEventListener('click', eat, true); // a window opened under the finger
      for (const k of ['pointerup', 'pointercancel']) document.addEventListener(k, end, { once: true, capture: true });
      run(c);
    }, 420);
  }, { passive: true });
  host.addEventListener('pointermove', (e) => { if (t && Math.hypot(e.clientX - x, e.clientY - y) > 10) stop(); }, { passive: true });
  for (const k of ['pointerup', 'pointercancel', 'scroll']) host.addEventListener(k, stop, { passive: true });
  host.addEventListener('contextmenu', (e) => { if (done || t) e.preventDefault(); });
  host.addEventListener('click', (e) => { if (done) { done = false; e.stopPropagation(); e.preventDefault(); } }, true);
}
// Drag a picture sideways (finger or mouse): step(1) to the left, step(-1) to the right. The picture (.fwrap) follows;
// has(d) = there is a photo on that side.
function onSwipe(host, step, has) {
  let id = null, x = 0, y = 0, moved = false;
  const pic = () => $('.fwrap', host);
  const stop = () => { id = null; const p = pic(); if (p) p.style.transform = ''; };
  host.addEventListener('dragstart', (e) => e.preventDefault());
  host.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return stop(); // pinch
    moved = false;
    if (e.button !== 0 || faceUi.draw || host.classList.contains('zoomed') || e.target.closest('button, input')) return; // zoomed: zoomPic() moves it
    const v = e.target.closest('video'); // its own controls
    if (v && (e.pointerType === 'mouse' || e.clientY > v.getBoundingClientRect().bottom - 70)) return;
    id = e.pointerId; x = e.clientX; y = e.clientY;
  });
  host.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - x, dy = e.clientY - y;
    if (!moved) {
      if (Math.hypot(dx, dy) < 8) return;
      if (Math.abs(dx) < Math.abs(dy)) return stop();
      moved = true;
      try { host.setPointerCapture(id); } catch { /* gone */ }
    }
    const p = pic(); if (p) p.style.transform = `translateX(${has(dx < 0 ? 1 : -1) ? dx : dx / 5}px)`;
  });
  host.addEventListener('pointerup', (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - x, d = dx < 0 ? 1 : -1;
    stop();
    if (moved && Math.abs(dx) > 50 && has(d)) step(d);
  });
  host.addEventListener('pointercancel', stop);
  host.addEventListener('click', (e) => { if (moved) { moved = false; e.stopPropagation(); e.preventDefault(); } }, true);
}
// Selection mode of the photo grid: a click anywhere on a photo adds / removes it. Long press on a phone (ends with the
// last photo removed), button « Sélectionner » on a computer.
function setPicking(on) {
  state.picking = !!on;
  $('#grid').classList.toggle('picking', state.picking);
  const b = $('#btn-pick'); if (b) { b.classList.toggle('on', state.picking); b.setAttribute('aria-pressed', String(state.picking)); }
}
function endPicking() { setPicking(false); state.selected.clear(); syncSelection(); }
// The anchor of Shift ranges in the photo grid (state.anchor / state.anchorPos)
const gridAnchor = { get id() { return state.anchor; }, set id(v) { state.anchor = v; }, get pos() { return state.anchorPos; }, set pos(v) { state.anchorPos = v; } };
let gridList = null; // makeList(#grid), made in boot()
// The card of a photo in the grid, drawing the grid down to it if needed.
const cardOf = (id) => listFind(gridList, `.card[data-id="${id}"]`);

function renderGrid() {
  const grid = $('#grid');
  const keepY = grid.scrollTop;
  io.disconnect();
  listReset(gridList);
  renderPickbar();
  if (albumList()) { drawAlbums(grid, keepY); updateFloatbar(); renderFacetbar(); return; }
  if (state.phone && !state.pick) phoneGridTop(grid);
  if (!state.items.length) {
    grid.append(state.phone ? phoneEmpty() : emptyBox(icon('photos', 'hero'), state.root ? 'Aucune photo ni vidéo prise en charge dans ce dossier.' : 'Ouvrez un dossier de photos pour commencer.',
      h('div', {}, 'Les fichiers restent sur votre appareil : rien n\'est envoyé sur Internet.'),
      state.shared ? null : h('button', { onclick: openFolder }, icon('folder'), 'Ouvrir un dossier')));
    updateFloatbar();
    return;
  }
  grid.classList.toggle('has-sel', state.selected.size > 0);
  const plan = plannedNames();
  const makeCard = (it, pos) => {
    const card = h('div', { class: 'card', 'data-id': it.id, 'data-pos': pos, tabindex: 0, onclick: (e) => onCardClick(e, it, Number(card.dataset.pos)),
      ondblclick: (e) => { if (!state.picking && !e.target.closest('.chk')) setView('big'); } });
    fillCard(card, it, plan);
    io.observe(card);
    return card;
  };
  const addCard = (it) => listCard(gridList, it, makeCard);
  const finish = () => { listFinish(gridList, keepY); renderFacetbar(); };
  const list = filteredItems();
  if (!list.length) {
    if (!(state.phone && phoneQuietEmpty())) grid.append(emptyBox(icon('search', 'hero'), 'Aucune photo ne correspond aux filtres.'));
    else if (!phoneScope().length) grid.append(phoneEmptyFolder());
    renderFacetbar();
    return;
  }
  if (!facet.group || review()) { facet.sig.clear(); facet.sigMemo = null; for (const it of list) addCard(it); finish(); return; }
  const def = GROUPS[facet.group];
  // Group keys of each photo as drawn (to tell later when a photo changed groups); kept while the list is the same
  const memo = viewMemo();
  if (facet.sigMemo !== memo) {
    facet.sig = new Map(); facet.sigV = new Map(); facet.sigMemo = memo;
    withGroupCtx(() => { for (const it of list) { facet.sig.set(it.id, groupSig(it)); facet.sigV.set(it.id, it.v || 0); } });
  }
  listGroups(gridList, gridGroups(list), { folded: facet.folded, fkey: (g) => facet.group + '\u0001' + g.key, icon: def.icon,
    isSel: (it) => state.selected.has(it.id), card: makeCard, redraw: renderGrid, menu: (g) => groupMenu(facet.group, g),
    selTitle: 'Sélectionner les photos de ce groupe (Ctrl+clic : les ajouter à la sélection)',
    onSelect: (g, e) => selectGroup(g.items, e.ctrlKey || e.metaKey) });
  finish();
}

// ---------------------------------------------------------------------------
// Filters ("Filtres"): photos missing a value, and grouping of the grid
// ---------------------------------------------------------------------------
// missing: keys of MISSING (photos lacking ALL of them, or at least one when `any`).
// keep: ids that matched once; a photo changed outside an edit (re-read after saving, phone index) stays shown until
// "Actualiser". Edits refresh the grid at once (afterEdit).
// sig: group keys of each photo when the grid was drawn (to tell when a grouped grid is out of date).
const facet = { missing: new Set(), any: false, group: '', tagRoots: [], keep: new Set(), keepVer: 0, folded: new Set(), sig: new Map(), sigV: new Map(), sigMemo: null };
function clearKeep() { facet.keep.clear(); facet.keepVer++; }
const placeOf = (it, k) => String((cur(it, 'place') || {})[k] || '').trim();
const keywordsOf = (it) => (cur(it, 'tags') || []).filter(t => !under(t, peopleRoot()));
function peopleOf(it) {
  const root = peopleRoot() + '/', n = new Set();
  for (const f of cur(it, 'faces') || []) if (f.name) n.add(f.name);
  for (const t of cur(it, 'tags') || []) if (t.startsWith(root) && t.length > root.length) n.add(t.slice(root.length));
  return [...n];
}
// Each entry: the value that is missing. Groups of chips in the dialog follow `sec`.
const MISSING = [
  { k: 'people', sec: 'Personnes et mots-clés', label: 'Personnes', test: it => !peopleOf(it).length },
  { k: 'tags', sec: 'Personnes et mots-clés', label: 'Mots-clés', test: it => !keywordsOf(it).length },
  { k: 'sublocation', sec: 'Lieu', label: 'Lieu', test: it => !placeOf(it, 'sublocation') },
  { k: 'city', sec: 'Lieu', label: 'Ville', test: it => !placeOf(it, 'city') },
  { k: 'state', sec: 'Lieu', label: 'Région', test: it => !placeOf(it, 'state') },
  { k: 'country', sec: 'Lieu', label: 'Pays', test: it => !placeOf(it, 'country') },
  { k: 'gps', sec: 'Lieu', label: 'GPS', test: it => !cur(it, 'gps') },
  { k: 'date', sec: 'Date', label: 'Date', test: it => !cur(it, 'date') },
  { k: 'offset', sec: 'Date', label: 'Fuseau horaire', test: it => !cur(it, 'offset') },
  { k: 'title', sec: 'Texte', label: 'Titre', test: it => !cur(it, 'title') },
  { k: 'desc', sec: 'Texte', label: 'Légende', test: it => !cur(it, 'desc') },
  { k: 'author', sec: 'Texte', label: 'Auteur', test: it => !(cur(it, 'author') || []).length },
  { k: 'rating', sec: 'Texte', label: 'Note', test: it => !cur(it, 'rating') },
];
const MISSING_BY = Object.fromEntries(MISSING.map(m => [m.k, m]));
function matchesMissing(it) {
  if (!facet.missing.size) return true;
  if (!it.meta) return false;
  const tests = [...facet.missing].map(k => MISSING_BY[k].test(it));
  return facet.any ? tests.some(Boolean) : tests.every(Boolean);
}

const MONTH_FMT = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const MONTHS_FR = Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat('fr-FR', { month: 'long' }).format(new Date(2020, i, 1)));
// « Le 15 janvier », « En janvier 2019 », « Le 15 du mois »
function dayText({ day, month, year }) {
  const m = month ? MONTHS_FR[month - 1] : '', y = year ? String(year) : '';
  return day ? `Le ${day === 1 ? '1er' : day} ${m ? [m, y].filter(Boolean).join(' ') : 'du mois' + (y ? ` en ${y}` : '')}` : 'En ' + [m, y].filter(Boolean).join(' ');
}
const DAY_FMT = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dayLabels = new Map();
function dayLabel(y, mo, d) {
  const k = y * 10000 + mo * 100 + d; let l = dayLabels.get(k);
  if (!l) { l = DAY_FMT.format(new Date(y, mo - 1, d)); l = l.charAt(0).toUpperCase() + l.slice(1); dayLabels.set(k, l); }
  return l;
}
const monthLabels = new Map();
function monthLabel(y, mo) {
  const k = y * 100 + mo; let l = monthLabels.get(k);
  if (!l) { l = MONTH_FMT.format(new Date(y, mo - 1, 1)); l = l.charAt(0).toUpperCase() + l.slice(1); monthLabels.set(k, l); }
  return l;
}
const placeGroup = (k, withCountry) => (it) => {
  const v = placeOf(it, k); if (!v) return [];
  const c = withCountry ? placeOf(it, 'country') : '';
  return [{ key: v.toLowerCase() + '\u0001' + c.toLowerCase(), label: c && c !== v ? `${v}, ${c}` : v }];
};
// Name of the open folder (or of the shared photos), for the photos at its top level.
const rootName = () => state.root ? state.root.name : state.shared ? 'Photos partagées' : 'Dossier';
// Paths of folders / keywords shown whole or by their last name (switch of the Vue sheet, whole by default).
const FULL_PATHS = { folder: 'Chemin complet des dossiers', tag: 'Chemin complet des mots-clés' };
const fullPath = (kind) => lsGet('pm.fullPath.' + kind, '1') === '1';
const dirText = (rel) => rel && !fullPath('folder') ? leafOf(rel) : rel || '';
// Groups named by a path, by last name when asked: as many parents as needed to tell two groups of the same name apart
// (g.full = whole path, g.sort = the name shown).
function shortPaths(kind, groups) {
  if (!FULL_PATHS[kind] || fullPath(kind)) return groups;
  const sep = kind === 'tag' ? ' › ' : '/', rows = groups.map(g => ({ g, p: kind === 'folder' && !g.key ? [g.label] : g.label.split(sep), n: 1 }));
  for (let same = rows; same.length;) {
    const by = new Map(); for (const x of rows) addTo(by, fold(x.p.slice(-x.n).join(sep)), x);
    same = [...by.values()].filter(l => l.length > 1).flat().filter(x => x.n < x.p.length);
    for (const x of same) x.n++;
  }
  for (const { g, p, n } of rows) { g.full = g.label; g.label = g.sort = p.slice(-n).join(sep); }
  return groups;
}
const pathSwitch = (kind, redraw) => h('div', { class: 'sheetsec' }, h('label', { class: 'switch' }, h('span', { class: 't' }, FULL_PATHS[kind]),
  h('input', { type: 'checkbox', 'data-path': kind, checked: fullPath(kind) || null, onchange: (e) => { lsSet('pm.fullPath.' + kind, e.target.checked ? '1' : '0'); redraw(); } })));
// Grouping: keys(it) gives the groups of a photo ({ key, label, sort? }); a photo can be in several.
const GROUPS = {
  tag: { label: 'Mot-clé', icon: 'tag', none: () => facet.tagRoots.length ? 'Sans mot-clé dans ' + facet.tagRoots.map(r => r.split('/').join(' › ')).join(', ') : 'Sans mot-clé',
    keys: it => tagGroupKeys(keywordsOf(it)) },
  person: { label: 'Personne', icon: 'person', none: 'Sans personne', keys: it => peopleOf(it).map(n => ({ key: n, label: n })) },
  sublocation: { label: 'Lieu', icon: 'place', none: 'Sans lieu', keys: it => {
    const v = placeOf(it, 'sublocation'); if (!v) return [];
    const c = placeOf(it, 'city') || placeOf(it, 'country');
    return [{ key: v.toLowerCase() + '\u0001' + c.toLowerCase(), label: c ? `${v} — ${c}` : v }]; } },
  city: { label: 'Ville', icon: 'place', none: 'Sans ville', keys: placeGroup('city', true) },
  state: { label: 'Région', icon: 'place', none: 'Sans région', keys: placeGroup('state', true) },
  country: { label: 'Pays', icon: 'place', none: 'Sans pays', keys: placeGroup('country', false) },
  offset: { label: 'Fuseau', icon: 'clock', none: 'Sans fuseau horaire', keys: it => {
    const o = cur(it, 'offset'); if (!o) return [];
    const min = offsetToMin(normOffset(o));
    return [{ key: o, label: min != null ? fmtOff(min) : o, sort: min ?? 0 }]; } },
  author: { label: 'Auteur', icon: 'author', none: 'Sans auteur', keys: it => (cur(it, 'author') || []).map(a => ({ key: a, label: a })) },
  rating: { label: 'Note', icon: 'star', none: 'Sans note', keys: it => { const r = Number(cur(it, 'rating')) || 0;
    return r ? [{ key: String(r), label: '★'.repeat(r) + '☆'.repeat(5 - r), sort: -r }] : []; } },
  day: { label: 'Jour', icon: 'calendar', none: 'Sans date', keys: it => { const p = dtParts(cur(it, 'date')); if (!p) return [];
    const k = `${p[0]}-${pad(p[1])}-${pad(p[2])}`;
    return [{ key: k, label: dayLabel(p[0], p[1], p[2]), sort: k }]; } },
  month: { label: 'Mois', icon: 'calendar', none: 'Sans date', keys: it => { const p = dtParts(cur(it, 'date')); if (!p) return [];
    const k = `${p[0]}-${pad(p[1])}`;
    return [{ key: k, label: monthLabel(p[0], p[1]), sort: k }]; } },
  year: { label: 'Année', icon: 'calendar', none: 'Sans date', keys: it => { const p = dtParts(cur(it, 'date'));
    return p ? [{ key: String(p[0]), label: String(p[0]), sort: String(p[0]) }] : []; } },
  camera: { label: 'Appareil', icon: 'camera', none: 'Appareil inconnu', keys: it => camOf(it) ? [{ key: camOf(it), label: camOf(it) }] : [] },
  brand: { label: 'Marque', icon: 'camera', none: 'Marque inconnue', keys: it => brandOf(it) ? [{ key: brandOf(it), label: brandOf(it) }] : [] },
  type: { label: 'Type', icon: 'photos', none: 'Sans type', keys: it => { const t = typeOf(it); return [{ key: t, label: t, sort: RULE_FIELDS.type.values.indexOf(t) }]; } },
  format: { label: 'Format', icon: 'raw', none: 'Sans format', keys: it => [{ key: formatOf(it), label: formatOf(it) }] },
  folder: { label: 'Dossier', icon: 'folder', none: '', keys: it => [{ key: it.rel || '', label: it.rel || rootName(), sort: it.rel || '' }] },
};

// "Afficher seulement": photos WITH a value (minimum rating, period, day / month / year each optional (0 = any), keyword
// or person, brands and cameras (null = any, else a list), around a place).
const HAS_EMPTY = () => ({ minRating: 0, from: '', to: '', day: 0, month: 0, year: 0, today: 0, tags: [], words: [], brand: null, camera: null, near: null, type: '', folder: null });
facet.has = HAS_EMPTY();
function hasCount() {
  const x = facet.has;
  return (x.minRating ? 1 : 0) + (x.from || x.to ? 1 : 0) + x.tags.length + (x.words || []).length + (x.day || x.month || x.year ? 1 : 0) + (x.brand ? 1 : 0) + (x.camera ? 1 : 0) + (x.near ? 1 : 0) + (x.type ? 1 : 0) + (x.folder ? 1 : 0);
}
function kmBetween(a, b) {
  const R = 6371, rad = Math.PI / 180, dLa = (b.lat - a.lat) * rad, dLo = (b.lon - a.lon) * rad;
  const s = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
function hasTag(it, t) {
  const root = peopleRoot() + '/';
  if (t.startsWith(root) && peopleOf(it).includes(t.slice(root.length))) return true;
  const tags = cur(it, 'tags') || [];
  if (tags.some(x => x === t || x.startsWith(t + '/'))) return true;
  // A bare word: any level of a keyword, or a person
  if (!t.includes('/')) { const l = t.toLowerCase(); return peopleOf(it).some(n => n.toLowerCase() === l) || tags.some(x => x.toLowerCase().split('/').includes(l)); }
  return false;
}
// A keyword (any level, people included) containing the text, case and accents ignored.
const fold = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function hasWord(it, q) {
  const w = fold(q);
  return (cur(it, 'tags') || []).some(t => fold(t).includes(w)) || peopleOf(it).some(n => fold(n).includes(w));
}
// Chosen folders: « A/B » = that folder alone, « A/B/* » = with its sub-folders
const inFolders = (list, rel) => list.some(f => f.endsWith('/*') ? under(rel, f.slice(0, -2)) : f === rel);
function matchesHas(it) {
  if (!hasCount()) return true;
  if (!it.meta) return false;
  const x = facet.has;
  if (x.minRating && (Number(cur(it, 'rating')) || 0) < x.minRating) return false;
  if (x.from || x.to) {
    const d = (cur(it, 'date') || '').slice(0, 10).replace(/:/g, '-');
    if (!d || (x.from && d < x.from) || (x.to && d > x.to)) return false;
  }
  if (x.day || x.month || x.year) {
    const p = dtParts(cur(it, 'date'));
    if (!p || (x.day && p[2] !== x.day) || (x.month && p[1] !== x.month) || (x.year && p[0] !== x.year)) return false;
  }
  for (const t of x.tags) if (!hasTag(it, t)) return false;
  for (const w of x.words || []) if (hasWord(it, w.q) === !!w.not) return false;
  if (x.brand && !x.brand.includes(brandOf(it))) return false;
  if (x.camera && !x.camera.includes(camOf(it))) return false;
  if (x.type && typeOf(it) !== x.type) return false;
  if (x.folder && !inFolders(x.folder, it.rel || '')) return false;
  if (x.near) { const g = cur(it, 'gps'); if (!g || kmBetween(g, x.near) > x.near.km) return false; }
  return true;
}
const facetMatch = (it) => matchesMissing(it) && matchesHas(it) && matchesRules(it);
const facetFiltering = () => facet.missing.size > 0 || hasCount() > 0 || ruleCount() > 0;
const clearFacet = () => setFacet({ missing: [], any: false, has: null, rules: null, group: '', tagRoots: [] }); // a saved filter taken off
const clearFilters = () => setFacet({ missing: [], any: false, has: null, rules: null });

// Rules: field + condition + value, all of them or at least one (facet.rules = { any, list: [{ f, op, v }] }).
// Text is compared without case or accents. A rule whose condition needs a value and has none is ignored.
const RULE_KINDS = {
  text: [['has', 'contient'], ['not', 'ne contient pas'], ['is', 'est'], ['isnot', 'n\'est pas'], ['empty', 'est vide'], ['filled', 'n\'est pas vide']],
  list: [['has', 'contient'], ['not', 'ne contient pas'], ['is', 'a'], ['isnot', 'n\'a pas'], ['empty', 'aucun'], ['filled', 'au moins un']],
  date: [['after', 'après le'], ['before', 'avant le'], ['on', 'le'], ['empty', 'absente'], ['filled', 'présente']],
  num: [['gte', 'au moins'], ['lte', 'au plus'], ['eq', 'égale à'], ['empty', 'aucune'], ['filled', 'présente']],
  mo: [['gte', 'au moins (Mo)'], ['lte', 'au plus (Mo)']],
  enum: [['is', 'est'], ['isnot', 'n\'est pas']],
  bool: [['filled', 'présente'], ['empty', 'absente']],
};
const RULE_NOVALUE = new Set(['empty', 'filled']);
const RULE_FIELDS = {
  camera: { label: 'Appareil', kind: 'text', get: it => camOf(it) },
  brand: { label: 'Marque', kind: 'text', get: it => brandOf(it) },
  tags: { label: 'Mots-clés', kind: 'list', get: it => keywordsOf(it) },
  people: { label: 'Personnes', kind: 'list', get: it => peopleOf(it) },
  author: { label: 'Auteur', kind: 'list', get: it => cur(it, 'author') || [] },
  title: { label: 'Titre', kind: 'text', get: it => cur(it, 'title') || '' },
  desc: { label: 'Légende', kind: 'text', get: it => cur(it, 'desc') || '' },
  rights: { label: 'Copyright', kind: 'text', get: it => cur(it, 'rights') || '' },
  sublocation: { label: 'Lieu', kind: 'text', get: it => placeOf(it, 'sublocation') },
  city: { label: 'Ville', kind: 'text', get: it => placeOf(it, 'city') },
  state: { label: 'Région', kind: 'text', get: it => placeOf(it, 'state') },
  country: { label: 'Pays', kind: 'text', get: it => placeOf(it, 'country') },
  gps: { label: 'Position GPS', kind: 'bool', get: it => cur(it, 'gps') ? 'oui' : '' },
  date: { label: 'Date', kind: 'date', get: it => (cur(it, 'date') || '').slice(0, 10).replace(/:/g, '-') },
  offset: { label: 'Fuseau horaire', kind: 'text', get: it => { const o = cur(it, 'offset'); const m = o ? offsetToMin(normOffset(o)) : null; return m != null ? fmtOff(m) : (o || ''); } },
  rating: { label: 'Note', kind: 'num', get: it => Number(cur(it, 'rating')) || 0 },
  type: { label: 'Type', kind: 'enum', values: ['Photo', 'Photo animée', 'Vidéo'], get: it => isVideo(it) ? 'Vidéo' : it.meta && it.meta.motion && cur(it, 'motion') !== false ? 'Photo animée' : 'Photo' },
  format: { label: 'Format', kind: 'text', get: it => formatOf(it) },
  size: { label: 'Taille', kind: 'mo', get: it => (it.size || 0) / 1048576 },
  name: { label: 'Nom du fichier', kind: 'text', get: newNameOf, all: bothNames },
  folder: { label: 'Dossier', kind: 'text', get: it => it.rel || rootName() },
};
const RULES_EMPTY = () => ({ any: false, list: [] });
facet.rules = RULES_EMPTY();
const ruleActive = (r) => !!(RULE_FIELDS[r.f] && (RULE_NOVALUE.has(r.op) || String(r.v ?? '').trim() !== ''));
const ruleCount = () => facet.rules.list.filter(ruleActive).length;
function ruleTest(it, r) {
  const F = RULE_FIELDS[r.f], l = F.all ? F.all(it) : [F.get(it)], hit = (x) => ruleHit(F, x, r);
  return r.op === 'not' || r.op === 'isnot' ? l.every(hit) : l.some(hit); // several values: found by any of them
}
function ruleHit(F, raw, r) {
  const v = fold(String(r.v ?? '').trim());
  if (F.kind === 'list') {
    const list = raw.map(fold);
    switch (r.op) {
      case 'empty': return !list.length;
      case 'filled': return list.length > 0;
      case 'has': return list.some(x => x.includes(v));
      case 'not': return !list.some(x => x.includes(v));
      // "a" / "n'a pas": the value itself, one of its children, or (a bare word) any level of a keyword
      case 'is': case 'isnot': {
        const hit = list.some(x => x === v || x.startsWith(v + '/') || (!v.includes('/') && x.split('/').includes(v)));
        return r.op === 'is' ? hit : !hit;
      }
    }
    return true;
  }
  if (F.kind === 'num' || F.kind === 'mo') {
    const n = Number(raw) || 0, w = Number(String(r.v ?? '').replace(',', '.'));
    return r.op === 'empty' ? !n : r.op === 'filled' ? n > 0 : r.op === 'gte' ? n >= w : r.op === 'lte' ? n <= w : n === w;
  }
  const t = fold(String(raw || ''));
  switch (r.op) {
    case 'empty': return !t;
    case 'filled': return !!t;
    case 'has': return t.includes(v);
    case 'not': return !t.includes(v);
    case 'is': return t === v;
    case 'isnot': return t !== v;
    case 'after': return !!t && t >= v;
    case 'before': return !!t && t <= v;
    case 'on': return t === v;
  }
  return true;
}
function matchesRules(it) {
  const list = facet.rules.list.filter(ruleActive);
  if (!list.length) return true;
  if (!it.meta) return false;
  return facet.rules.any ? list.some(r => ruleTest(it, r)) : list.every(r => ruleTest(it, r));
}
function filterRuleText(r) {
  const F = RULE_FIELDS[r.f]; if (!F) return '';
  const op = (RULE_KINDS[F.kind].find(o => o[0] === r.op) || ['', ''])[1];
  if (RULE_NOVALUE.has(r.op)) return `${F.label} : ${op}`;
  const v = F.kind === 'date' ? String(r.v).split('-').reverse().join('/') : F.kind === 'num' && r.f === 'rating' ? '★'.repeat(Number(r.v) || 0) : `« ${r.v} »`;
  return `${F.label} ${op} ${v}`;
}
// Values met in the folder, proposed when typing a rule's value.
function ruleSuggestions(f) {
  const F = RULE_FIELDS[f], out = new Set();
  if (F.values) return F.values;
  for (const it of state.items) { if (!it.meta) continue; const x = F.get(it); for (const y of Array.isArray(x) ? x : [x]) if (y) out.add(String(y)); }
  if (f === 'tags') for (const t of allKnownTags()) out.add(t);
  return [...out].sort(byFr);
}
// Keyword groups of a photo. facet.tagRoots (chosen branches of the keyword tree, any level): only keywords in those
// branches make groups, labelled from the branch down (with the branch name when several are chosen); a keyword that
// is only the parent of a more precise one of the same photo is left out, and so is a chosen branch's own keyword
// (a chosen keyword without sub-keywords is a group of its own).
let branchMemo = null;
function tagBranches() { // keywords that have sub-keywords (open photos and library)
  if (branchMemo && branchMemo.v === dataVer && branchMemo.items === state.items) return branchMemo.set;
  const set = new Set();
  for (const it of state.items) for (const t of cur(it, 'tags') || []) addLevels(set, t, false);
  for (const t of allKnownTags()) addLevels(set, t, false);
  branchMemo = { v: dataVer, items: state.items, set };
  return set;
}
function tagGroupKeys(tags) {
  const R = facet.tagRoots, B = R.length ? tagBranches() : null;
  if (!R.length) return tags.map(t => ({ key: t, label: t.split('/').join(' › ') }));
  const hit = [];
  for (const t of tags) {
    let best = null;
    for (const r of R) if (under(t, r) && !(t === r && B.has(r)) && (!best || r.length > best.length)) best = r;
    if (best) hit.push([t, best]);
  }
  return hit.filter(([t]) => !hit.some(([x]) => x.startsWith(t + '/'))).map(([t, r]) => {
    const base = R.length > 1 || t === r ? r.slice(0, r.lastIndexOf('/') + 1) : r + '/';
    return { key: t, label: t.slice(base.length).split('/').join(' › ') };
  });
}
const groupRootsSig = () => facet.group === 'tag' && facet.tagRoots.length ? facet.tagRoots.map(r => (tagBranches().has(r) ? '+' : '') + r).join('\u0002') : '';
// Kept per photo until it or the grouping changes.
// Grouping context (grouping, keyword branches, people root, folder name) as a small number, worked out once
// for a loop over the photos by withGroupCtx() instead of for every photo.
const gkIds = new Map(); let gkCtx = null;
function groupCtxId() {
  const s = facet.group + '|' + groupRootsSig() + '|' + peopleRoot() + '|' + rootName();
  let i = gkIds.get(s); if (i == null) gkIds.set(s, i = gkIds.size + 1);
  return i;
}
function withGroupCtx(fn) { const prev = gkCtx; gkCtx = groupCtxId(); try { return fn(); } finally { gkCtx = prev; } }
// it.gk = [context, keys, signature, it.v]
function groupKeysOf(it) {
  const def = GROUPS[facet.group];
  if (!def || !it.meta && facet.group !== 'folder') return [];
  const c = gkCtx ?? groupCtxId(), v = it.v || 0;
  if (it.gk && it.gk[0] === c && it.gk[3] === v) return it.gk[1];
  const seen = new Set();
  const keys = def.keys(it).filter(g => !seen.has(g.key) && seen.add(g.key));
  it.gk = [c, keys, null, v];
  return keys;
}
function groupSig(it) {
  const keys = groupKeysOf(it);
  if (it.gk && it.gk[1] === keys) return it.gk[2] ?? (it.gk[2] = keys.map(g => g.key).sort().join('\u0002'));
  return keys.map(g => g.key).sort().join('\u0002');
}
// [{ key, label, items, none }] in order; photos without a value last ("Sans …").
const GROUP_ORDER = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
function gridGroups(list) {
  const m = viewMemo();
  if (list === m.list) return m.groups || (m.groups = computeGroups(list));
  return computeGroups(list);
}
function computeGroups(list) {
  const map = new Map(), none = [];
  withGroupCtx(() => {
    for (const it of list) {
      const ks = groupKeysOf(it);
      if (!ks.length) { none.push(it); continue; }
      for (const g of ks) {
        let grp = map.get(g.key);
        if (!grp) map.set(g.key, grp = { key: g.key, label: g.label, sort: g.sort ?? g.label, items: [] });
        grp.items.push(it);
      }
    }
  });
  const out = shortPaths(facet.group, [...map.values()]).sort((a, b) => typeof a.sort === 'number' ? a.sort - b.sort
    : GROUP_ORDER.compare(String(a.sort), String(b.sort)));
  if (facet.group === 'folder' && sortField(state.sort) === 'date') { for (const g of out) g.last = lastDate(g.items); out.sort((a, b) => byLast(a.last, b.last)); }
  if (sortDesc() && ['day', 'month', 'year'].includes(facet.group)) out.reverse();
  if (none.length) out.push({ key: '\u0000none', label: noneLabel(GROUPS[facet.group]), items: none, none: true });
  return out;
}
// Date of a folder = its latest photo. Order follows the sort chosen; without a date: last both ways.
const lastDate = (items) => items.reduce((m, it) => { const d = dateKey(it); return d > m ? d : m; }, '');
const byLast = (a, b) => !a || !b ? (a ? -1 : b ? 1 : 0) : a === b ? 0 : (a < b ? -1 : 1) * (sortDesc() ? -1 : 1);
function noneLabel(def) { return (typeof def.none === 'function' ? def.none() : def.none) || 'Autres'; }
function facetActive() { return facetFiltering() || !!facet.group; }
// Photos shown although they no longer match (edited since), and photos whose groups changed.
let staleMemo = null;
function facetStale() {
  const k = dataVer + '|' + facet.keepVer + '|' + facet.group + '|' + groupRootsSig();
  if (staleMemo && staleMemo.k === k && staleMemo.sig === facet.sigMemo) return staleMemo.n;
  staleMemo = { k, sig: facet.sigMemo, n: countStale() };
  return staleMemo.n;
}
function countStale() {
  let n = 0;
  if (facetFiltering()) for (const id of facet.keep) { const it = state.byId.get(id); if (it && it.meta && !facetMatch(it)) n++; }
  // Groups: only photos changed since the grid was drawn
  if (facet.group && facet.sigMemo !== viewMemo()) withGroupCtx(() => { for (const [id, sig] of facet.sig) { const it = state.byId.get(id); if (it && (it.v || 0) !== facet.sigV.get(id) && groupSig(it) !== sig) n++; } });
  return n;
}
// « Ce jour-là » (has.today): the day and month of today, any year; followed when the date changes
const dayNow = () => { const d = new Date(); return { day: d.getDate(), month: d.getMonth() + 1 }; };
function followToday() { const x = facet.has, n = dayNow(); if (x.today && (x.day !== n.day || x.month !== n.month)) setFacet({ has: { today: 1 } }); }
function setFacet(change) {
  if ('missing' in change) facet.missing = new Set(change.missing);
  if ('any' in change) facet.any = !!change.any;
  if ('has' in change) {
    facet.has = change.has ? { ...facet.has, ...change.has } : HAS_EMPTY();
    if (change.has && !change.has.today && ('day' in change.has || 'month' in change.has)) facet.has.today = 0; // another day chosen
    if (facet.has.today) Object.assign(facet.has, dayNow());
  }
  if ('rules' in change) facet.rules = change.rules ? { ...facet.rules, ...change.rules } : RULES_EMPTY();
  if ('group' in change) { facet.group = GROUPS[change.group] ? change.group : ''; lsSet('pm.group', facet.group); }
  if ('tagRoots' in change) { facet.tagRoots = [...new Set(change.tagRoots || [])].sort(); lsSet('pm.groupTags', JSON.stringify(facet.tagRoots)); }
  clearKeep();
  // Selected photos that are no longer shown leave the selection (edits never reach hidden photos by surprise).
  const shown = new Set(filteredItems().map(i => i.id));
  let dropped = false;
  for (const id of [...state.selected]) if (!shown.has(id)) { state.selected.delete(id); dropped = true; }
  renderGrid(); if (dropped) renderPanel();
  updateFilterButton();
}
function refreshFacet() { const y = $('#grid').scrollTop; clearKeep(); renderGrid(); $('#grid').scrollTop = y; }
function selectGroup(items, add) {
  const all = items.every(i => state.selected.has(i.id));
  if (!add) state.selected.clear();
  if (add && all) for (const i of items) state.selected.delete(i.id);
  else for (const i of items) state.selected.add(i.id);
  if (items[0]) { state.anchor = items[0].id; state.anchorPos = null; }
  if (isMobile() && !state.pick) setPicking(state.selected.size > 0);
  syncSelection();
}
function syncGroupHeads() {
  const groups = facet.group && !review() ? gridGroups(filteredItems()) : [];
  $$('#grid .ghead').forEach((head, i) => { const g = groups[i]; if (g) setGroupHeadSel(head, g.items.every(it => state.selected.has(it.id))); });
}
// f: the current filters, or a saved filter ({ missing: [...], any, has, group }).
function facetSummary(f = facet) {
  const parts = [], miss = new Set(f.missing || []);
  if (miss.size) {
    const names = MISSING.filter(m => miss.has(m.k)).map(m => m.label === 'GPS' ? m.label : m.label.toLowerCase());
    parts.push((miss.size > 1 && f.any ? 'Sans (au moins un) : ' : 'Sans : ') + names.join(', '));
  }
  const x = { ...HAS_EMPTY(), ...(f.has || {}) }, dfr = (d) => d.split('-').reverse().join('/');
  if (x.minRating) parts.push(`Note ≥ ${x.minRating}`);
  if (x.from && x.to) parts.push(`Du ${dfr(x.from)} au ${dfr(x.to)}`); else if (x.from) parts.push(`Depuis le ${dfr(x.from)}`); else if (x.to) parts.push(`Jusqu'au ${dfr(x.to)}`);
  if (x.today) parts.push(`Ce jour-là (${dayText({ ...x, ...dayNow() }).replace(/^Le /, '')})`); else if (x.day || x.month || x.year) parts.push(dayText(x));
  if (x.tags.length) parts.push('Avec : ' + x.tags.map(t => t.split('/').pop()).join(', '));
  for (const w of x.words) parts.push(`${w.not ? 'Sans mot-clé contenant' : 'Mot-clé contenant'} « ${w.q} »`);
  const rules = ((f.rules && f.rules.list) || []).filter(ruleActive);
  if (rules.length) parts.push(rules.map(filterRuleText).join(f.rules.any ? ' ou ' : ' et '));
  if (x.type) parts.push('Type : ' + x.type.toLowerCase());
  if (x.brand) parts.push('Marque : ' + x.brand.map(b => b || 'inconnue').join(', '));
  if (x.camera) parts.push('Appareil : ' + x.camera.map(camLabel).join(', '));
  if (x.folder) parts.push('Dossier : ' + x.folder.map(f => f.endsWith('/*') ? relName(f.slice(0, -2)) + ' et sous-dossiers' : relName(f)).join(', '));
  if (x.near) parts.push(`À moins de ${x.near.km} km de ${x.near.label}`);
  if (f.group && GROUPS[f.group]) {
    const roots = f.group === 'tag' ? (f === facet ? facet.tagRoots : f.tags || []) : [];
    parts.push('Regroupées par ' + GROUPS[f.group].label.toLowerCase() + (roots.length ? ' (' + roots.map(r => r.split('/').join(' › ')).join(', ') + ')' : ''));
  }
  return parts.join(' · ');
}
function renderFacetbar() {
  queueFolderMap();
  const bar = $('#facetbar'); if (!bar) return;
  bar.textContent = '';
  // Phone mode: not over a list of albums, nor in a folder with no photo of its own
  const stale = !albumList() && !review() && (facet.group || facetFiltering()) ? facetStale() : 0;
  const albums = albumList(), q = state.filter.trim();
  const filt = (facetFiltering() || stale > 0) && !(state.phone && !albums && !phoneScope().length);
  const on = state.items.length > 0 && (filt || !!q);
  bar.classList.toggle('hidden', !on);
  updateFilterButton();
  $('#foldslot').replaceChildren(...[albums ? albumFoldAll() : facet.group && state.items.length ? foldAllButton() : null].filter(Boolean));
  if (!on) return;
  const n = filteredItems().length;
  bar.append(...facetBarKids({ text: [q && quoted(q), filt && facetSummary(albums ? { ...facet, group: '' } : facet), albums ? plural(albumData().list.length, 'album') : plural(n, 'photo')].filter(Boolean).join(' · '),
    onOpen: filt ? openFilters : () => setSearchOpen(true),
    extra: filt && stale ? h('button', { class: 'ghost refresh', title: 'Des photos ont été modifiées depuis : remettre à jour la liste et les groupes', onclick: refreshFacet },
      icon('sync'), h('span', {}, `Actualiser (${stale})`)) : null,
    onClear: q || facetFiltering() ? () => { if (q) setSearchOpen(false); if (filt && facetFiltering()) clearFilters(); } : null }));
}
// Bar above a list when it is filtered: summary (opens the filters), extra button, clear the filters.
function facetBarKids(o) {
  return [icon('filter'), h('button', { class: 't', title: 'Modifier les filtres', onclick: o.onOpen }, o.text),
    o.extra, o.onClear ? h('button', { class: 'icon', title: 'Retirer les filtres', onclick: o.onClear }, icon('close')) : null].filter(Boolean);
}
// Grouped grid: fold or unfold every group at once.
function foldAllButton() {
  return foldAllBtn(gridGroups(filteredItems()).map(g => facet.group + '\u0001' + g.key), facet.folded, () => { $('#grid').scrollTop = 0; renderGrid(); });
}
// Fold or unfold every group of a list at once (keys: fold keys of its groups)
function foldAllBtn(keys, folded, redraw) {
  if (!keys.length) return null;
  return foldBtn(keys.some(k => folded.has(k)), (open) => { for (const k of keys) open ? folded.delete(k) : folded.add(k); redraw(); }, 'hbtn');
}
// The one fold button of every list, sheet, tree and panel: something folded (any) → unfold all, else fold all.
function foldBtn(any, run, cls = '') {
  const t = any ? 'Tout déplier' : 'Tout replier';
  return h('button', { class: 'ghost gfold' + (cls ? ' ' + cls : ''), 'data-k': 'foldall', title: t, 'aria-label': t, onclick: () => run(any) },
    icon(any ? 'unfoldall' : 'foldall'), h('span', {}, t));
}
function updateFilterButton() {
  const b = $('#btn-filter'); if (!b) return;
  const n = facet.missing.size + hasCount() + ruleCount();
  b.classList.toggle('on', n > 0);
  const c = $('.fcount', b); if (c) c.textContent = n ? String(n) : '';
  updateFloatbar();
}
// The only bar of the page (#fbar, over the thumbnails): Photos, search, Filtrer, Regrouper (with the sort), Vue (what is
// shown and how), select / deselect all (computer), Paramètres. The Personnes window has the same one. On a phone the blue button
// above it (#tab-edit) opens the edit view and comes back.
let searchOpen = false;
function updateFloatbar() {
  const bar = $('#fbar'); if (!bar) return;
  requestAnimationFrame(() => fsUpdate(gridList, false));
  // Albums (phone): search by name or date, same filters as the photos, own groups and sort; no selection. Nothing open: Vue and Paramètres.
  const albums = albumList();
  bar.classList.toggle('bare', !state.items.length); document.body.classList.toggle('noitems', !state.items.length || albums);
  bar.classList.toggle('albums', albums);
  $('#appbar h1').textContent = albums ? 'Albums' : 'Photos';
  const open = state.items.length > 0 && searchOpen;
  $('#fsearch').classList.toggle('hidden', !open);
  renderSearchIn(open && !albums);
  $('#btn-search').classList.toggle('on', !!state.filter);
  $('#tab-photos').classList.toggle('on', state.view === 'grid');
  $('#btn-view').classList.toggle('on', state.view === 'map');
  $('#btn-search').classList.toggle('hidden', open);
  const g = $('#btn-group');
  const gl = albums ? ALB_GROUPS[alb.group] : facet.group && GROUPS[facet.group] ? GROUPS[facet.group].label : '';
  g.classList.toggle('on', !!gl);
  g.title = albums ? 'Regrouper et trier les albums' : facet.group ? facetSummary({ group: facet.group, tags: facet.tagRoots }) : 'Regrouper et trier les photos';
  $('span:not(.ic)', g).replaceChildren(...(gl ? [gl] : fbLabel('Regrouper', 'Grouper')));
  drawAll($('#btn-all'), state.selected.size > 0, 'Sélectionner toutes les photos affichées (Ctrl+A)', 'Annuler la sélection');
}
// Select / deselect all: in the bar on a computer; on a phone, icon alone over the bar, left of « Modifier » (photos) or
// over what floats there (Personnes).
// any: something is selected → the button cancels the selection
function drawAll(b, any, on, off) {
  b.classList.toggle('on', any);
  b.title = any ? off : on;
  b.setAttribute('aria-label', any ? 'Annuler la sélection' : 'Tout sélectionner');
  b.replaceChildren(icon(any ? 'close' : 'selectall'), h('span', {}, ...(any ? fbLabel('Annuler la sélection', 'Annuler') : fbLabel('Tout sélectionner', 'Tout'))));
}
function placeAll() {
  const put = (b, bar, host, ref) => { if (isMobile()) host.insertBefore(b, ref); else bar.insertBefore(b, $('[data-k="settings"]', bar)); };
  put($('#btn-all'), $('#fbar .fbtns'), $('#actions'), $('#act-share'));
  const dock = facesDlg && $('.dock', facesDlg);
  if (dock) put($('[data-k="all"]', dock), $('.fbtns', dock), dock, dock.firstChild);
}
// Height of the floating bar in use (it grows with the search): the buttons over it (#actions) follow (--fbar-h).
function placeActions() {
  if (libDialog && libDialog.open) return document.documentElement.style.setProperty('--fbar-h', ($('.dock', libDialog)?.offsetHeight || 0) + 'px');
  const fb = (facesDlg && $('.fbar', facesDlg)) || $(review() ? '#reviewbar' : '#fbar');
  if (fb && fb.offsetHeight) document.documentElement.style.setProperty('--fbar-h', fb.offsetHeight + 'px');
}
const fbarRO = new ResizeObserver(placeActions);
// Floating bar over a list (photo grid, Personnes): search box (+ scope chips), then buttons.
// o: { id, cls, scopes, ids: { scopes, search, input, close }, buttons: [{ id, k, icon, lg, sh, title, count, onclick }] }
function floatBar(o) {
  const ids = o.ids || {};
  const fb = (b) => h('button', { id: b.id || null, class: 'fb' + (b.on ? ' on' : '') + (b.cls ? ' ' + b.cls : ''), 'data-k': b.k, title: b.title, onclick: b.onclick || null }, icon(b.icon),
    h('span', {}, ...(b.sh ? fbLabel(b.lg, b.sh) : [b.lg])), b.count ? h('span', { class: 'fcount' }) : null);
  return h('div', { id: o.id || null, class: 'fbar' + (o.cls ? ' ' + o.cls : '') },
    o.scopes ? h('div', { id: ids.scopes || null, class: 'fscopes fchips hidden', 'aria-label': 'Chercher dans' }) : null,
    h('div', { id: ids.search || null, class: 'fsearch hidden' },
      searchBox(h('input', { type: 'search', id: ids.input || null, placeholder: 'Rechercher', 'aria-label': 'Rechercher' })),
      h('button', { id: ids.close || null, class: 'icon', title: 'Fermer la recherche' }, icon('close'))),
    h('div', { class: 'fbtns' }, ...o.buttons.map(fb)));
}
// Buttons shared by the floating bars
const FB = {
  search: (title, x) => ({ k: 'search', icon: 'search', lg: 'Rechercher', sh: 'Chercher', title, ...x }),
  photos: (title, x) => ({ k: 'photos', icon: 'photos', lg: 'Photos', title, ...x }),
  filter: (title, x) => ({ k: 'filter', icon: 'filter', lg: 'Filtrer', title, count: true, ...x }),
  group: (title, x) => ({ k: 'group', icon: 'group', lg: 'Regrouper', sh: 'Grouper', title, ...x }),
  view: (title, x) => ({ k: 'view', icon: 'grid', lg: 'Vue', title, ...x }),
  pick: (title, x) => ({ k: 'pick', icon: 'check', lg: 'Sélectionner', title, ...x }),
  all: (title, x) => ({ k: 'all', icon: 'selectall', lg: 'Tout sélectionner', sh: 'Tout', title, ...x }),
  settings: (x) => ({ k: 'settings', icon: 'settings', lg: 'Paramètres', title: 'Paramètres et bibliothèque', onclick: openSettings, ...x }),
};
// Floating-bar label: long text, short text on a phone (CSS .lg / .sh).
function fbLabel(lg, sh) { return [h('span', { class: 'lg' }, lg), h('span', { class: 'sh' }, sh)]; }
function renderSearchIn(show) {
  const box = $('#fscopes'); if (!box) return;
  box.classList.toggle('hidden', !show);
  if (!show) return;
  const sig = [...searchIn].join();
  if (box.childElementCount && box.dataset.sig === sig) return; // same chips (redrawn only when they change)
  box.dataset.sig = sig;
  const put = (set) => { searchIn = set; lsSet('pm.searchIn', JSON.stringify([...set])); renderSearchIn(true); if (state.filter) renderGrid(); refocus($('#filter')); };
  const chip = (on, label, onclick, k) => fchip(on, label, onclick, { k });
  const x = box.scrollLeft;
  box.replaceChildren(chip(!searchIn.size, 'Tout', () => put(new Set()), 'all'),
    ...Object.entries(SEARCH_IN).map(([k, x]) => chip(searchIn.has(k), x.label, () => {
      const n = new Set(searchIn); n.has(k) ? n.delete(k) : n.add(k);
      put(n.size === Object.keys(SEARCH_IN).length ? new Set() : n);
    }, k)));
  box.scrollLeft = x;
}
function setSearchOpen(open) {
  searchOpen = open;
  if (!open && state.filter) { state.filter = ''; $('#filter').value = ''; renderGrid(); }
  updateFloatbar();
  if (open) $('#filter').focus();
}
// Search box put away, results kept (summary and × in the filter bar): Enter, a touch on the photos, Back key.
function foldSearch() {
  if (!searchOpen) return false;
  searchOpen = false; updateFloatbar();
  return true;
}
// Fold on Enter and on a touch on the list (photo grid, Personnes)
function searchFolds(input, host, fold) {
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fold(); } });
  host.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') fold(); }, { passive: true });
}
const quoted = (q) => `« ${q.trim()} »`;
function toggleSelectAll() {
  if (state.selected.size) { state.selected.clear(); syncSelection(); }
  else selectAll();
}
// Fast scroll (.fastscroll, right edge of a long list): shown while scrolling; dragging the handle jumps by row
// (card or group header, folded groups included; the list is drawn down to it), the bubble names what is at the top
// (group, then L.label: month, or first letter when sorted by name; album name for an album tile). Short lists drawn at
// once (albums, few folded groups): by scroll ratio.
const FS_MIN = 40;
const fastScrollEl = () => h('div', { class: 'fastscroll hidden' }, h('div', { class: 'fs-label' }), h('div', { class: 'fs-thumb', title: 'Défilement rapide' }));
function fsLabel(it) {
  if (!it) return '';
  if (it.album) return it.name;
  if (byName()) return (it.name || '').charAt(0).toUpperCase();
  if (sortField(state.sort) === 'size') return fmtSize(it.size);
  return monthOfKey(dateKey(it));
}
function monthOfKey(k) { const m = /^(\d{4}):(\d{2})/.exec(k || ''); return m ? monthLabel(+m[1], +m[2]) : 'Sans date'; }
const fsByRows = (L) => L.rows.length >= FS_MIN;
const fsGrouped = (L) => !!(L.rows[0] && L.rows[0].g);
// What is at the top of the list: a card or an album, else the group header there (folded groups).
function fsTopEl(L) {
  const r = L.host.getBoundingClientRect();
  let head = null;
  for (const dy of [12, 60, 120]) {
    const el = document.elementFromPoint(r.left + 40, r.top + dy), c = el && el.closest && el.closest('.card, .album, .ghead');
    if (!c || !L.host.contains(c)) continue;
    if (!c.classList.contains('ghead')) return c;
    head = head || c;
    if (c.classList.contains('folded')) break;
  }
  return head;
}
function fsRowLabel(L, row) {
  if (!row) return '';
  const g = row.g ? row.g.label : '', l = row.it ? L.label(row.it) : '';
  const has = (a, b) => a.toLowerCase().includes(b.toLowerCase());
  return !g || has(l, g) ? l : !l || has(g, l) ? g : `${g} · ${l}`;
}
function fsTopLabel(L) {
  const c = fsTopEl(L); if (!c) return null;
  if (c.classList.contains('album')) { const n = $('.an', c); return n ? n.textContent : ''; }
  return fsRowLabel(L, L.rows[Number(c.dataset.row)]);
}
// Scrolls a row to the top: a header at its own place (it may be stuck at the top), a card under its group's header.
function fsGoTo(L, el) {
  const head = el.classList.contains('ghead');
  if (head) el.style.position = 'static';
  const top = el.getBoundingClientRect().top;
  if (head) el.style.position = '';
  const over = !head && fsGrouped(L) ? $('.ghead', L.host).offsetHeight : 0;
  L.host.scrollTop += top - L.host.getBoundingClientRect().top - 4 - over;
}
function fsUpdate(L, show) {
  const box = L.fast, host = L.host; if (!box || !host.isConnected) return;
  const on = (!L.on || L.on()) && host.scrollHeight > host.clientHeight * (fsGrouped(L) ? 1.25 : 2) && (fsByRows(L) || !!$('.album, .card, .ghead', host));
  box.classList.toggle('hidden', !on);
  if (!on) return;
  // Track: the list's height, above the floating bar
  const fb = L.bar && L.bar(), gr = host.getBoundingClientRect();
  const fbTop = fb && fb.offsetParent ? fb.getBoundingClientRect().top - 8 : gr.bottom;
  const trackH = Math.max(120, Math.min(gr.bottom, fbTop) - gr.top - 4);
  box.style.top = host.offsetTop + 4 + 'px'; box.style.height = trackH + 'px';
  if (!L.fsDrag) {
    const atEnd = host.scrollTop + host.clientHeight >= host.scrollHeight - 4 && L.at >= L.queue.length;
    let r = null;
    if (!fsByRows(L)) r = host.scrollTop / Math.max(1, host.scrollHeight - host.clientHeight);
    else { const c = fsTopEl(L); if (c && c.dataset.row != null) r = Number(c.dataset.row) / Math.max(1, L.rows.length - 1); else if (host.scrollTop < 10) r = 0; }
    if (atEnd) r = 1;
    if (r != null) {
      const th = $('.fs-thumb', box);
      th.style.top = $('.fs-label', box).style.top = Math.min(1, r) * (trackH - th.offsetHeight) + 'px';
      const l = fsTopLabel(L); if (l != null) $('.fs-label', box).textContent = l;
    }
  }
  if (show) {
    box.classList.add('show');
    clearTimeout(L.fsTimer);
    if (!L.fsDrag) L.fsTimer = setTimeout(() => box.classList.remove('show'), 1500);
  }
}
function fsDragTo(L, e) {
  const box = L.fast, host = L.host, th = $('.fs-thumb', box);
  const r = box.getBoundingClientRect();
  const y = Math.min(Math.max(e.clientY - r.top - th.offsetHeight / 2, 0), r.height - th.offsetHeight);
  const ratio = y / Math.max(1, r.height - th.offsetHeight);
  th.style.top = $('.fs-label', box).style.top = y + 'px';
  if (!fsByRows(L)) {
    host.scrollTop = ratio * (host.scrollHeight - host.clientHeight);
    const l = fsTopLabel(L); if (l != null) $('.fs-label', box).textContent = l;
    return;
  }
  const row = Math.round(ratio * (L.rows.length - 1));
  const c = listFind(L, `[data-row="${row}"]`);
  if (ratio >= 1) host.scrollTop = host.scrollHeight;
  else if (c) fsGoTo(L, c);
  $('.fs-label', box).textContent = fsRowLabel(L, L.rows[row]);
}
function setupFastScroll(L) {
  const box = L.fast, th = $('.fs-thumb', box);
  L.host.addEventListener('scroll', () => fsUpdate(L, true), { passive: true });
  th.addEventListener('pointerdown', (e) => {
    e.preventDefault(); th.setPointerCapture(e.pointerId);
    L.fsDrag = true; clearTimeout(L.fsTimer); box.classList.add('show', 'drag'); document.body.classList.add('fsdrag'); fsDragTo(L, e);
  });
  th.addEventListener('pointermove', (e) => { if (L.fsDrag) fsDragTo(L, e); });
  const end = () => { if (!L.fsDrag) return; L.fsDrag = false; box.classList.remove('drag'); document.body.classList.remove('fsdrag'); fsUpdate(L, true); };
  th.addEventListener('pointerup', end); th.addEventListener('pointercancel', end);
  addEventListener('resize', () => fsUpdate(L, false));
}
// "Regrouper" sheet of a list (photo grid, Personnes): grouping, then sort by name or date and direction, then the
// order of the groups when the list has one. o: { count, groups: [[key, label]], group, onGroup(k), extra (section),
// sort (value), onSort(value), gsort: { value, options: [[key, label]], onPick(k) } | null, close() }
function groupSheetBody(o) {
  return [sheetHead('Regrouper', o.count),
    sheetSec('Regrouper par', h('div', { class: 'fchips', id: 'facet-group' },
      ...o.groups.map(([k, l]) => fchip(o.group === k, l, () => o.onGroup(k), { k })))),
    o.extra || null,
    sheetSec('Trier par',
      segBtns([['name', 'Nom'], ['date', 'Date'], ['size', 'Taille']], sortField(o.sort), (v) => o.onSort(sortOf(v, sortIsDesc(o.sort))), { id: 'sort-seg' }),
      segBtns([['asc', 'Croissant', SORT_TIP[sortField(o.sort)][0]], ['desc', 'Décroissant', SORT_TIP[sortField(o.sort)][1]]],
        sortIsDesc(o.sort) ? 'desc' : 'asc', (v) => o.onSort(sortOf(sortField(o.sort), v === 'desc')), { id: 'sortdir-seg', attr: 'dir', style: 'margin-top:8px' })),
    o.gsort ? sheetSec('Ordre des groupes', h('div', { class: 'fchips', id: 'gsort-chips' },
      ...o.gsort.options.map(([k, l]) => fchip(o.gsort.value === k, l, () => o.gsort.onPick(k), { k })))) : null,
    h('div', { class: 'frow' }, h('button', { class: 'ghost', 'data-k': 'ungroup', disabled: !o.group || null, onclick: () => o.onGroup('') }, 'Annuler le regroupement'),
      h('button', { 'data-k': 'close', onclick: o.close }, icon('check'), 'Fermer'))].filter(Boolean);
}
const SORT_TIP = { name: ['A → Z', 'Z → A'], date: ['Les plus anciennes d\'abord', 'Les plus récentes d\'abord'], size: ['Les plus légères d\'abord', 'Les plus lourdes d\'abord'] };
// Sort values shared by the lists: name / namez (Z → A), date (oldest first) / recent (newest first), size / sizez (largest first).
const SORT_OF = { name: ['name', 'namez'], date: ['date', 'recent'], size: ['size', 'sizez'] };
const sortOf = (field, desc) => SORT_OF[field][desc ? 1 : 0];
const sortField = (v) => Object.keys(SORT_OF).find(f => SORT_OF[f].includes(v)) || 'name';
const sortIsName = (v) => sortField(v) === 'name', sortIsDesc = (v) => Object.values(SORT_OF).some(x => x[1] === v);
let groupDialog = null;
function openGroups() {
  if (groupDialog && groupDialog.open) return;
  if (albumList()) return openAlbumGroups();
  groupTreeUi.q = ''; groupTreeUi.top = 0;
  const d = groupDialog = openSheet({ id: 'groupdlg', onClose: () => { if (groupDialog === d) groupDialog = null; } });
  const draw = () => d.replaceChildren(...groupSheetBody({ count: plural(filteredItems().length, 'photo'),
    groups: Object.entries(GROUPS).map(([k, g]) => [k, g.label]), group: facet.group, onGroup: (k) => { setFacet(k ? { group: k } : { group: '', tagRoots: [] }); draw(); },
    extra: facet.group === 'tag' ? groupTagSection(draw) : null,
    sort: state.sort, onSort: (v) => { state.sort = v; lsSet('pm.sort', v); renderGrid(); draw(); },
    close: () => d.close() }));
  draw();
  d.showModal();
}
// ---------------------------------------------------------------------------
// Keyword trees (Bibliothèque, Choisir des mots-clés, Regrouper par mot-clé): one builder.
// ---------------------------------------------------------------------------
// Nodes { path, kids: Map(name → node) } of hierarchical paths "A/B/C".
function pathTree(paths) {
  const root = new Map();
  for (const t of paths) {
    let node = root; const parts = t.split('/');
    parts.forEach((p, i) => { if (!node.has(p)) node.set(p, { path: parts.slice(0, i + 1).join('/'), kids: new Map() }); node = node.get(p).kids; });
  }
  return root;
}
// Paths of the nodes that have sub-nodes (for « Tout déplier »)
function treeBranches(root) { const out = []; const walk = (m) => { for (const n of m.values()) if (n.kids.size) { out.push(n.path); walk(n.kids); } }; walk(root); return out; }
// Search in a tree: a node matches when its path or one of its sub-nodes does
function treeMatcher(q) { const ql = q.trim().toLocaleLowerCase('fr'); const m = (n) => !ql || n.path.toLocaleLowerCase('fr').includes(ql) || [...n.kids.values()].some(m); return m; }
const treeKeys = (m) => [...m.keys()].sort(byFr);
// o: { matches(n), isOpen(n), onToggle(n), row(n, open, hasKids) → elements after the twisty, node(n, hasKids) → { cls, attrs, after(row) } }
function treeList(m, o) {
  return h('ul', { class: 'tree' }, treeKeys(m).map(k => m.get(k)).filter(o.matches).map(n => {
    const kids = n.kids.size > 0, open = kids && o.isOpen(n);
    const na = o.node ? o.node(n, kids) : {};
    const row = h('div', { class: 'node' + (na.cls || ''), ...(na.attrs || {}) },
      h('button', { class: 'tw' + (kids ? '' : ' none'), title: kids ? (open ? 'Replier' : 'Déplier') : '', onclick: kids ? (e) => { e.stopPropagation(); o.onToggle(n); } : null },
        kids ? icon(open ? 'chevdown' : 'chevron') : null),
      ...o.row(n, open, kids));
    if (na.after) na.after(row);
    return h('li', {}, row, open ? treeList(n.kids, o) : null);
  }));
}
// Fold button of a tree: paths() = its nodes that have sub-nodes, open = Set of the open ones; .refresh() after a change
function treeFoldBtn(paths, open, redraw) {
  const box = h('span', { class: 'tfold' });
  box.refresh = () => { const ps = paths(); box.replaceChildren(foldBtn(ps.some(p => !open.has(p)), (o) => { for (const p of ps) o ? open.add(p) : open.delete(p); redraw(); })); };
  box.refresh();
  return box;
}
// "Regrouper par mot-clé": branches of the keyword tree to group by (any level; none checked = every keyword).
let groupTreeOpen = null;
const groupTreeUi = { q: '', top: 0 };
function groupTagSection(redraw) {
  if (!groupTreeOpen) groupTreeOpen = new Set(lsJson('pm.groupTreeOpen', []));
  const saveOpen = () => lsSet('pm.groupTreeOpen', JSON.stringify([...groupTreeOpen]));
  const R = facet.tagRoots;
  const count = new Map(); // path -> photos with a keyword in it
  for (const it of filteredItems()) {
    const seen = new Set();
    for (const t of keywordsOf(it)) addLevels(seen, t);
    for (const p of seen) tally(count, p);
  }
  for (const r of R) { addLevels(groupTreeOpen, r, false); if (!count.has(r)) count.set(r, 0); }
  const root = pathTree(count.keys());
  const covered = (p) => R.some(r => p.startsWith(r + '/'));
  const toggle = (p) => {
    const on = R.includes(p);
    setFacet({ tagRoots: on ? R.filter(r => r !== p) : [...R.filter(r => !r.startsWith(p + '/')), p] });
    redraw();
  };
  let q = groupTreeUi.q;
  const treeBox = h('div', { class: 'picktree grouptree', onscroll: () => { groupTreeUi.top = treeBox.scrollTop; } });
  const foldAll = treeFoldBtn(() => treeBranches(root), groupTreeOpen, () => { saveOpen(); render(); });
  const render = () => {
    foldAll.refresh();
    const top = treeBox.scrollTop; treeBox.textContent = '';
    const matches = treeMatcher(q);
    const tree = () => treeList(root, { matches, isOpen: (n) => !!q.trim() || groupTreeOpen.has(n.path),
      onToggle: (n) => { flipIn(groupTreeOpen, n.path); saveOpen(); render(); },
      row: (n) => { const cov = covered(n.path);
        return [h('label', { class: 'lbl', title: n.path }, h('input', { type: 'checkbox', checked: R.includes(n.path) || cov || null, disabled: cov || null, onchange: () => toggle(n.path) }),
          h('span', { class: 'nm' }, leafOf(n.path)), h('span', { class: 'cnt' }, String(count.get(n.path) || 0)))]; } });
    if (root.size && [...root.values()].some(matches)) treeBox.append(tree());
    else treeBox.append(h('p', { class: 'intro' }, root.size ? 'Aucun mot-clé ne correspond.' : 'Aucun mot-clé.'));
    treeBox.scrollTop = top;
  };
  const search = h('input', { type: 'search', placeholder: 'Chercher un mot-clé', 'aria-label': 'Chercher un mot-clé', value: q });
  search.addEventListener('input', () => { q = groupTreeUi.q = search.value; treeBox.scrollTop = 0; render(); });
  render();
  requestAnimationFrame(() => { treeBox.scrollTop = groupTreeUi.top; });
  const chip = fchip(!R.length, 'Tous les mots-clés', () => { setFacet({ tagRoots: [] }); redraw(); });
  return h('div', { class: 'sheetsec fsec', id: 'facet-grouptags' },
    h('div', { class: 'flabel' }, 'Mots-clés à regrouper'),
    h('div', { class: 'fchips' }, chip),
    pickTools(search, foldAll),
    treeBox);
}
// Sub-folders switch (Vue sheet): remembered, and the open folder is read again with or without them.
async function onRecursiveChange(e) {
  const box = e.target, set = (on) => { state.recursive = box.checked = on; lsSet('pm.recursive', on ? '1' : '0'); };
  set(box.checked);
  if (state.phone) { renderGrid(); return; }
  if (!state.root || state.shared) return;
  if (dirtyCount() && !await askLose('Relire le dossier')) { set(!box.checked); return; }
  await loadFolder(state.root);
}

// Saved filters (library collection 'filters', synchronized online): { f: { missing, any, has, group }, s: summary }.
const facetSnapshot = () => ({ missing: [...facet.missing].sort(), any: !!facet.any, has: JSON.parse(JSON.stringify({ ...HAS_EMPTY(), ...facet.has, ...(facet.has.today ? { day: 0, month: 0 } : {}) })),
  rules: { any: !!facet.rules.any, list: facet.rules.list.filter(ruleActive).map(r => ({ f: r.f, op: r.op, v: RULE_NOVALUE.has(r.op) ? '' : String(r.v).trim() })) },
  group: facet.group || '', ...(facet.group === 'tag' && facet.tagRoots.length ? { tags: [...facet.tagRoots] } : {}) });
// Saved before the rules existed: "keyword containing" texts become rules.
function savedFilterOf(e) {
  const f = JSON.parse(JSON.stringify(e.f)), has = { ...HAS_EMPTY(), ...(f.has || {}) };
  const rules = f.rules && Array.isArray(f.rules.list) ? f.rules : RULES_EMPTY();
  for (const w of has.words || []) rules.list.push({ f: 'tags', op: w.not ? 'not' : 'has', v: w.q });
  has.words = [];
  if (typeof has.camera === 'string') has.camera = [has.camera]; // saved when only one camera could be chosen
  return { missing: f.missing || [], any: !!f.any, has, rules, group: f.group || '', ...(f.group === 'tag' && Array.isArray(f.tags) && f.tags.length ? { tags: [...f.tags] } : {}) };
}
const sameFilter = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function applySavedFilter(name) {
  const e = lib().filters[name]; if (!e || e.del || !e.f) return;
  const f = savedFilterOf(e);
  setFacet({ missing: f.missing, any: f.any, has: f.has, rules: { any: !!f.rules.any, list: f.rules.list.map(r => ({ ...r })) }, group: f.group, tagRoots: f.tags || [] });
  if (filterDialog) renderFilters();
}
async function saveFilter(name) {
  name = String(name || '').trim(); if (!name) return;
  if (libKeys(lib(), 'filters').includes(name) && !await askReplace(`le filtre « ${name} »`)) return;
  libPut('filters', name, { f: facetSnapshot(), s: facetSummary() });
  toast(`Filtre « ${name} » enregistré.`, 'ok');
}
// One condition: field, condition, value, number of photos (Filtres, automatic rules). upd(changes), drop()
function ruleRow(r, { id, loaded, upd, drop }) {
  const F = RULE_FIELDS[r.f], ops = RULE_KINDS[F.kind];
  const field = h('select', { 'aria-label': 'Champ', onchange: (e) => {
    const nf = e.target.value, nk = RULE_FIELDS[nf].kind;
    upd({ f: nf, op: RULE_KINDS[nk].some(o => o[0] === r.op) ? r.op : RULE_KINDS[nk][0][0], v: nk === F.kind ? r.v : '' });
  } }, Object.entries(RULE_FIELDS).map(([k, x]) => h('option', { value: k, selected: k === r.f || null }, x.label)));
  const op = h('select', { 'aria-label': 'Condition', onchange: (e) => upd({ op: e.target.value }) },
    ops.map(([k, l]) => h('option', { value: k, selected: k === r.op || null }, l)));
  let val = null;
  if (!RULE_NOVALUE.has(r.op)) {
    if (F.kind === 'enum') val = h('select', { 'aria-label': 'Valeur', onchange: (e) => upd({ v: e.target.value }) },
      h('option', { value: '' }, '…'), F.values.map(x => h('option', { value: x, selected: x === r.v || null }, x)));
    else if (F.kind === 'num') val = h('select', { 'aria-label': 'Valeur', onchange: (e) => upd({ v: e.target.value }) },
      h('option', { value: '' }, '…'), [1, 2, 3, 4, 5].map(n => h('option', { value: String(n), selected: String(n) === String(r.v) || null }, '★'.repeat(n))));
    else {
      const dl = id;
      const inp = h('input', { type: F.kind === 'date' ? 'date' : F.kind === 'mo' ? 'number' : 'text', min: F.kind === 'mo' ? 0 : null, step: F.kind === 'mo' ? 'any' : null, value: r.v || '', placeholder: 'Valeur', class: 'grow', list: F.kind === 'date' || F.kind === 'mo' ? null : dl, 'aria-label': 'Valeur' });
      inp.addEventListener('change', () => upd({ v: inp.value }));
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); upd({ v: inp.value }); } });
      val = F.kind === 'date' || F.kind === 'mo' ? inp : h('span', { class: 'grow rval' }, inp, h('datalist', { id: dl }, ruleSuggestions(r.f).slice(0, 400).map(x => h('option', { value: x }))));
    }
  }
  const n = ruleActive(r) ? loaded.filter(it => ruleTest(it, r)).length : null;
  return h('div', { class: 'rule' }, field, op, val, n != null ? h('span', { class: 'cnt', title: 'Photos du dossier qui remplissent cette règle' }, String(n)) : null,
    h('button', { class: 'icon', title: 'Retirer la règle', onclick: drop }, icon('close')));
}
// Rules editor of the Filtres sheet: one row per rule (field, condition, value), applied at each change.
function rulesSection() {
  const R = facet.rules;
  const put = (list, any = R.any) => { setFacet({ rules: { any, list } }); renderFilters(); };
  const loaded = state.items.filter(it => it.meta);
  const row = (r, i) => ruleRow(r, { id: 'dl-rule-' + i, loaded, upd: (ch) => put(R.list.map((x, j) => j === i ? { ...x, ...ch } : x)), drop: () => put(R.list.filter((x, j) => j !== i)) });
  return h('div', { class: 'sheetsec fsec', id: 'facet-rules' },
    h('div', { class: 'flabel' }, 'Règles'),
    ...R.list.map(row),
    R.list.length > 1 ? segBtns([['all', 'Toutes les règles'], ['any', 'Au moins une']], R.any ? 'any' : 'all', (v) => put(R.list, v === 'any')) : null,
    h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => put([...R.list, { f: 'tags', op: 'has', v: '' }]) }, icon('plus'), 'Ajouter une règle')));
}
function savedFiltersSection(chip) {
  const names = libKeys(lib(), 'filters'), now = facetSnapshot();
  const nameIn = h('input', { type: 'text', placeholder: 'Nom du filtre', class: 'grow' });
  const go = async () => { await saveFilter(nameIn.value); renderFilters(); };
  nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  if (!names.length && !facetActive()) return null;
  return h('div', { class: 'sheetsec fsec', id: 'facet-saved' },
    h('div', { class: 'flabel' }, 'Mes filtres'),
    names.length ? h('div', { class: 'fchips' }, ...names.map(n => {
      const e = lib().filters[n], on = !!e.f && sameFilter(savedFilterOf(e), now);
      return chip(on, n, null, () => { if (on) clearFacet(); else applySavedFilter(n); renderFilters(); }, e.s || null);
    })) : null,
    facetActive() ? h('div', { class: 'row' }, nameIn, h('button', { class: 'ghost', onclick: go }, icon('check'), 'Enregistrer ce filtre')) : null);
}

// The "Filtres" sheet: chips for the missing values (with their count in the folder), how to combine
// them, and the grouping. Every change applies at once.
let filterDialog = null;
function openFilters() {
  if (filterDialog && filterDialog.open) return;
  const d = filterDialog = openSheet({ id: 'filterdlg', onClose: () => { if (filterDialog === d) filterDialog = null; } });
  renderFilters();
  d.showModal();
}
// Numbers shown in the filter window, for every open photo: one pass over them, kept until a photo changes.
let statsMemo = null;
function filterStats() {
  const k = dataVer + '|' + peopleRoot();
  if (statsMemo && statsMemo.k === k && statsMemo.items === state.items) return statsMemo;
  const o = statsMemo = { k, items: state.items, missing: new Map(MISSING.map(m => [m, 0])), rating: [0, 0, 0, 0, 0, 0], type: new Map(), brands: new Map(), cams: new Map(), camBrand: new Map(), folders: new Map(), years: new Set(), tags: new Set() };
  for (const it of state.items) {
    tally(o.folders, it.rel || '');
    if (!it.meta) continue;
    for (const m of MISSING) if (m.test(it)) o.missing.set(m, o.missing.get(m) + 1);
    for (let r = Math.min(5, Number(cur(it, 'rating')) || 0); r >= 1; r--) o.rating[Math.floor(r)]++;
    tally(o.type, typeOf(it));
    const b = brandOf(it), c = camOf(it); tally(o.brands, b); tally(o.cams, c); o.camBrand.set(c, b);
    const y = (dtParts(cur(it, 'date')) || [])[0]; if (y) o.years.add(y);
    for (const t of cur(it, 'tags') || []) o.tags.add(t);
  }
  return o;
}
function renderFilters() {
  const d = filterDialog; if (!d) return;
  const y = d.scrollTop;
  const count = (m) => filterStats().missing.get(m);
  const chip = (on, label, n, onclick, title) => fchip(on, label, onclick, { n, title });
  const toggleMissing = (k) => { const s = new Set(facet.missing); s.has(k) ? s.delete(k) : s.add(k); setFacet({ missing: s }); renderFilters(); };
  const secs = [...new Set(MISSING.map(m => m.sec))];
  const al = albumList() ? albumData() : null, n = al ? al.photos : filteredItems().length;
  d.replaceChildren(
    sheetHead('Filtres', `${plural(n, 'photo')} affichée${n > 1 ? 's' : ''} sur ${state.items.length}`),
    ...[savedFiltersSection(chip)].filter(Boolean),
    rulesSection(),
    h('div', { class: 'sheetsec fsec' },
      h('div', { class: 'flabel' }, 'Afficher les photos sans…'),
      ...secs.map(sec => h('div', { class: 'fgroup' }, h('div', { class: 'fsub' }, sec),
        h('div', { class: 'fchips' }, ...MISSING.filter(m => m.sec === sec).map(m =>
          chip(facet.missing.has(m.k), m.label, count(m), () => toggleMissing(m.k), `Photos sans ${m.label.toLowerCase()} dans le dossier : ${count(m)}`))))),
      segBtns([['all', 'Tous ces critères', null, facet.missing.size < 2], ['any', 'Au moins un', null, facet.missing.size < 2]], facet.any ? 'any' : 'all',
        (v) => { setFacet({ any: v === 'any' }); renderFilters(); }, { id: 'facet-any' })),
    hasFilterSection(chip),
    h('div', { class: 'frow' },
      h('button', { class: 'ghost', title: 'Tout effacer', disabled: !facetFiltering() || null, onclick: () => { clearFilters(); renderFilters(); } }, icon('undo'), 'Effacer'),
      h('button', { onclick: () => d.close() }, icon('check'), `Voir ${al ? plural(al.list.length, 'album') : plural(n, 'photo')}`)));
  foldableSections(d, 'pm.filterFold', renderFilters);
  d.scrollTop = y;
}
// Sheet sections (.fsec whose first child is a .flabel title) folded by a click on the title, remembered by title
// in localStorage[key]; a "Tout replier / Tout déplier" button is put in the last row (footTools()).
function foldableSections(d, key, redraw) {
  const secs = [...d.querySelectorAll(':scope > .fsec')].filter(x => x.firstElementChild && x.firstElementChild.classList.contains('flabel'));
  if (!secs.length) return;
  const folded = new Set(lsJson(key, []));
  const save = () => { lsSet(key, JSON.stringify([...folded])); redraw(); };
  const titles = secs.map(x => x.firstElementChild.textContent);
  secs.forEach((x, i) => {
    const lab = x.firstElementChild, t = titles[i], closed = folded.has(t);
    x.classList.add('foldable'); x.classList.toggle('closed', closed);
    lab.prepend(icon('chevdown'));
    Object.assign(lab, { tabIndex: 0, title: closed ? 'Déplier' : 'Replier', onclick: () => { closed ? folded.delete(t) : folded.add(t); save(); },
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); lab.click(); } } });
    lab.setAttribute('role', 'button'); lab.setAttribute('aria-expanded', String(!closed));
  });
  footTools(d, null, foldBtn(titles.some(t => folded.has(t)), (open) => { for (const t of titles) open ? folded.delete(t) : folded.add(t); save(); }));
}
// Last row of a window, always in sight: its pages (segBtns) on a line of their own, fold button beside them (without
// pages: at the left of the buttons).
function footTools(d, pages, fold) {
  const foot = d.lastElementChild;
  if (pages) foot.prepend(h('div', { class: 'pages' }, pages));
  if (fold) { const line = $('.pages', foot); line ? line.append(fold) : foot.prepend(fold); }
}
// Search of a window redrawn whole by draw(), in its last row: round button beside the fold button, field on a line of its
// own above the buttons. show(head, sections, row, key) puts everything in the window: while searching, only the
// sections with a result are given, all unfolded (key: their folds otherwise). start: search kept from the last time.
function sheetFind(d, label, start, draw) {
  let q = start, open = !!q;
  const input = h('input', { type: 'search', placeholder: label, 'aria-label': label, value: q, oninput: () => { q = input.value; draw(); d.scrollTop = 0; },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); set(false); } } });
  const line = h('div', { class: 'findline' }, searchBox(input)), foot = h('div', { class: 'frow' }, line);
  const set = (on) => { open = on; if (!on) q = input.value = ''; draw(); if (on) input.focus(); };
  d.goBack = () => open && (set(false), true); // Back key: the search first
  return {
    get q() { return q; },
    get on() { return !!q.trim(); },
    hit: (...l) => { const k = fold(q.trim()); return !k || l.some(p => p && fold(p).includes(k)); },
    show(head, secs, row, key) {
      // The field is never taken out of the window: it keeps the keyboard
      if (foot.parentNode !== d) d.replaceChildren(foot); else while (foot.previousSibling) foot.previousSibling.remove();
      for (const x of [...foot.children]) if (x !== line) x.remove();
      line.classList.toggle('hidden', !open); d.classList.toggle('finding', open);
      foot.before(head, ...(secs.length ? secs : [emptyBox(icon('search', 'hero'), 'Aucun résultat')]));
      const t = open ? 'Fermer la recherche' : label;
      foot.append(h('button', { class: 'ghost io findbtn' + (open ? ' on' : ''), 'data-k': 'find', title: t, 'aria-label': t, 'aria-expanded': String(open), onclick: () => set(!open) }, icon('search')), ...row.childNodes);
      if (!q.trim()) foldableSections(d, key, draw);
    },
  };
}
// "Remonter" arrow: shown at the bottom right of any list scrolled down by more than its height (grid, sheets,
// library, panel…); goes back to the top. Inside an open dialog it is put in the dialog (top layer).
let placeToTop = () => {};
function setupToTop() {
  const btn = h('button', { id: 'totop', class: 'hidden', title: 'Remonter en haut', 'aria-label': 'Remonter en haut' }, icon('chevdown'));
  document.body.append(btn);
  let target = null, watch = 0;
  const hide = () => { btn.classList.add('hidden'); clearInterval(watch); watch = 0; };
  btn.onclick = () => { if (target) target.scrollTo({ top: 0, behavior: 'smooth' }); hide(); };
  const place = (el) => {
    const host = el.closest('dialog[open]') || document.body, body = document.body.classList;
    // Buttons of the photos shown (files of the phone): first of their line
    if (host === document.body && body.contains('files') && !body.contains('over')) { if (btn.parentNode !== $('#actions')) $('#actions').prepend(btn); return; }
    // First in a window: its last row must stay the last child (sticky)
    if (btn.parentNode !== host) host === document.body ? host.append(btn) : host.prepend(btn);
    const r = el.getBoundingClientRect();
    // In the middle, over whatever floats there: bar, selection, Enregistrer, Modifier, last row of a window
    const x = r.left + r.width / 2 - 23;
    let bottom = r.bottom;
    const over = [(el.matches('.plist') || el.closest('.libwrap')) && $('.dock, .fbar', el.closest('.libwrap') || el.parentElement), ...$$('#actions > *'), ...$$('.frow:last-child, .sheetbtn.cancel:last-child', host)];
    for (const o of over) {
      if (!o || !o.getClientRects().length || (host !== document.body && !host.contains(o) && host.matches(':modal'))) continue;
      const q = o.getBoundingClientRect();
      if (q.left < x + 50 && q.right > x - 4 && q.top > r.top + r.height / 2) bottom = Math.min(bottom, q.top);
    }
    btn.style.left = x + 'px';
    btn.style.top = (bottom - 54) + 'px';
  };
  document.addEventListener('scroll', (e) => {
    const el = e.target;
    if (!(el instanceof Element) || el.matches('textarea, input, #fscopes') || el.scrollHeight < el.clientHeight * 1.5) return;
    if (el.scrollTop > el.clientHeight * 0.8) {
      target = el; place(el); btn.classList.remove('hidden');
      if (!watch) watch = setInterval(() => { if (!target || !target.isConnected || !target.offsetParent && target.tagName !== 'DIALOG' || !btn.isConnected) hide(); }, 400);
    } else if (target === el) hide();
  }, true);
  addEventListener('resize', hide);
  placeToTop = () => { if (target && !btn.classList.contains('hidden')) place(target); };
}

// "Afficher seulement les photos…": minimum rating, period, keywords / people, camera, around a place.
let nearResults = null; // place search results shown in the sheet
const relName = (rel) => rel ? leafOf(rel) : state.phone ? folderLabel('') : rootName();
// Tree of the folders holding photos (own: Map path → number). A touch: the folder and its sub-folders, then the folder
// alone, then off (without sub-folder: on, off).
const folderTree = { open: null, q: '', top: 0 };
function folderSection(own, chosen, onPick) {
  const count = new Map(), first = !folderTree.open, open = folderTree.open || (folderTree.open = new Set());
  for (const [p, n] of own) for (const k of p ? levels(p) : ['']) count.set(k, (count.get(k) || 0) + n);
  for (const f of chosen) { const p = f.replace(/\/\*$/, ''); if (p) addLevels(open, p, false); if (!count.has(p)) count.set(p, 0); }
  const root = pathTree([...count.keys()].filter(Boolean));
  if (first) for (let m = root; m.size === 1;) { const n = [...m.values()][0]; open.add(n.path); m = n.kids; }
  const covered = (p) => chosen.some(f => f.endsWith('/*') && p.startsWith(f.slice(0, -1)));
  const next = (p, kids) => {
    const all = p + '/*', rest = chosen.filter(f => f !== p && f !== all);
    if (chosen.includes(all)) onPick(kids ? [...rest, p] : rest);
    else if (chosen.includes(p)) onPick(rest);
    else onPick(kids ? [...rest.filter(f => !f.startsWith(p + '/')), all] : [...rest, p]);
  };
  const line = (p, name, kids) => {
    const cov = covered(p), all = chosen.includes(p + '/*'), alone = chosen.includes(p), cb = h('input', { type: 'checkbox', checked: all || cov || (alone && !kids) || null, disabled: cov || null, onchange: () => next(p, kids) });
    cb.indeterminate = alone && kids;
    return h('label', { class: 'lbl', title: p || name, 'data-p': p }, cb, h('span', { class: 'nm' }, name,
      kids && (all || alone) ? h('small', { class: 'muted' }, all ? '+ sous-dossiers' : 'dossier seul') : null), h('span', { class: 'cnt' }, String(alone && kids ? own.get(p) || 0 : count.get(p) || 0)));
  };
  const box = h('div', { class: 'picktree grouptree', onscroll: () => { folderTree.top = box.scrollTop; } });
  const foldAll = treeFoldBtn(() => treeBranches(root), open, () => render());
  const render = () => {
    foldAll.refresh();
    const top = box.scrollTop, matches = treeMatcher(folderTree.q), hit = [...root.values()].some(matches);
    box.replaceChildren(...[count.has('') && !folderTree.q.trim() ? h('ul', { class: 'tree' }, h('li', {}, h('div', { class: 'node' }, h('button', { class: 'tw none' }), line('', relName(''), false)))) : null,
      hit ? treeList(root, { matches, isOpen: (n) => !!folderTree.q.trim() || open.has(n.path), onToggle: (n) => { flipIn(open, n.path); render(); }, row: (n, o, kids) => [line(n.path, leafOf(n.path), kids)] })
        : root.size ? h('p', { class: 'intro' }, 'Aucun dossier.') : null].filter(Boolean));
    box.scrollTop = top;
  };
  const search = h('input', { type: 'search', placeholder: 'Chercher un dossier', 'aria-label': 'Chercher un dossier', value: folderTree.q });
  search.addEventListener('input', () => { folderTree.q = search.value; box.scrollTop = 0; render(); });
  render();
  requestAnimationFrame(() => { box.scrollTop = folderTree.top; });
  return h('div', { id: 'facet-folder' }, h('div', { class: 'fchips' }, fchip(!chosen.length, 'Tous les dossiers', () => onPick([]))), pickTools(search, foldAll), box);
}
function hasFilterSection(chip) {
  const x = facet.has, stats = filterStats();
  const set = (c) => { setFacet({ has: c }); renderFilters(); };
  // Period
  const from = h('input', { type: 'date', value: x.from, 'aria-label': 'Du' }), to = h('input', { type: 'date', value: x.to, 'aria-label': 'Au' });
  from.onchange = () => set({ from: from.value }); to.onchange = () => set({ to: to.value });
  // Keyword or person
  const tagOpts = [...new Set([...allKnownTags(), ...knownPeople().map(personTag), ...stats.tags])].sort(byFr);
  const tagIn = h('input', { type: 'text', list: 'dl-ftags', placeholder: 'Mot-clé ou personne', class: 'grow' });
  const addTag = () => {
    let v = tagIn.value.split('/').map(s => s.trim()).filter(Boolean).join('/'); if (!v) return;
    // A bare name matching a person or the last level of a keyword
    if (!tagOpts.includes(v)) v = tagOpts.find(t => t.split('/').pop().toLowerCase() === v.toLowerCase()) || v;
    if (!x.tags.includes(v)) set({ tags: [...x.tags, v] });
  };
  tagIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } });
  tagIn.addEventListener('change', () => { if (tagOpts.includes(tagIn.value.trim())) addTag(); });
  // Brand, camera (of the chosen brands only)
  const { brands, camBrand } = stats, cams = new Map([...stats.cams].filter(([c]) => !x.brand || x.brand.includes(camBrand.get(c))));
  for (const c of x.camera || []) if (!cams.has(c)) cams.set(c, 0);
  const orNull = (l) => l.length ? [...l].sort() : null;
  const setBrand = (l) => set({ brand: orNull(l), camera: l.length && x.camera ? orNull(x.camera.filter(c => l.includes(camBrand.get(c)))) : x.camera });
  // Day, month and year, each optional: « tous les 15 janvier », « janvier », « 2019 »…
  const years = [...new Set([...stats.years, ...(x.year ? [x.year] : [])])].sort((a, b) => b - a);
  const partSel = (k, label, opts) => h('select', { 'aria-label': label, 'data-k': k, onchange: (e) => set({ [k]: Number(e.target.value) }) },
    h('option', { value: '0' }, label), opts.map(([v, l]) => h('option', { value: String(v), selected: x[k] === v || null }, l)));
  // Around a place
  const q = h('input', { type: 'search', placeholder: 'Ville, adresse ou lieu', class: 'grow' });
  const results = h('div', { class: 'results' });
  const showResults = () => {
    results.textContent = '';
    if (!nearResults) return;
    if (nearResults === 'busy') { results.append(h('div', { class: 'small' }, 'Recherche…')); return; }
    if (!nearResults.length) { results.append(h('div', { class: 'small' }, 'Aucun résultat.')); return; }
    for (const r of nearResults) results.append(h('button', { class: 'res', onclick: () => { nearResults = null; set({ near: { lat: r.lat, lon: r.lon, label: r.label, km: x.near ? x.near.km : 5 } }); } },
      h('b', {}, r.label), r.sub ? ` — ${r.sub}` : ''));
  };
  const search = async () => {
    const query = q.value.trim(); if (!query) return;
    nearResults = 'busy'; showResults();
    const { online: on, offline: off } = await searchPlaces(query);
    nearResults = [...on.map(r => ({ lat: r.lat, lon: r.lon, label: r.title, sub: r.sub })),
      ...off.map(cityResult)].slice(0, 8);
    showResults();
  };
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
  showResults();
  const anchor = sel().find(it => cur(it, 'gps'));
  return h('div', { class: 'sheetsec fsec fhas' },
    h('div', { class: 'flabel' }, 'Afficher seulement les photos…'),
    h('div', { class: 'fsub' }, 'Avec une note d\'au moins'),
    h('div', { class: 'fchips', id: 'facet-rating' }, chip(!x.minRating, 'Toutes', null, () => set({ minRating: 0 })),
      ...[1, 2, 3, 4, 5].map(r => chip(x.minRating === r, r + '★', stats.rating[r] || null, () => set({ minRating: x.minRating === r ? 0 : r }), `Note de ${r} étoile${r > 1 ? 's' : ''} ou plus`))),
    h('div', { class: 'fsub' }, 'De type'),
    h('div', { class: 'fchips', id: 'facet-type' }, chip(!x.type, 'Tous', null, () => set({ type: '' })),
      ...RULE_FIELDS.type.values.map(t => chip(x.type === t, t === 'Photo animée' ? 'Animée' : t, stats.type.get(t) || 0, () => set({ type: x.type === t ? '' : t })))),
    h('div', { class: 'fsub' }, 'Prises entre'),
    h('div', { class: 'row wrap', id: 'facet-dates' }, from, h('span', { class: 'small muted' }, 'et'), to,
      x.from || x.to ? h('button', { class: 'icon', title: 'Toutes les dates', onclick: () => set({ from: '', to: '' }) }, icon('close')) : null),
    h('div', { class: 'fsub' }, 'Prises le'),
    h('div', { class: 'row wrap', id: 'facet-day' }, chip(!!x.today, `Ce jour-là (${dayText({ ...dayNow(), year: 0 }).replace(/^Le /, '')})`, null, () => set(x.today ? { today: 0, day: 0, month: 0 } : { today: 1, year: 0 }), 'Aujourd\'hui, toutes les années'), partSel('day', 'Jour', Array.from({ length: 31 }, (_, i) => [i + 1, i ? String(i + 1) : '1er'])),
      partSel('month', 'Mois', MONTHS_FR.map((m, i) => [i + 1, m])), partSel('year', 'Année', years.map(y => [y, String(y)])),
      x.day || x.month || x.year ? h('button', { class: 'icon', title: 'Toutes les dates', onclick: () => set({ day: 0, month: 0, year: 0 }) }, icon('close')) : null),
    ...(stats.folders.size > 1 || x.folder ? [h('div', { class: 'fsub' }, 'Dans le dossier'), folderSection(stats.folders, x.folder || [], (l) => set({ folder: orNull(l) }))] : []),
    h('div', { class: 'fsub' }, 'Avec le mot-clé ou la personne'),
    x.tags.length ? h('div', { class: 'chips' }, ...x.tags.map(t => h('span', { class: 'chip' },
      t.includes('/') ? h('span', { class: 'par' }, t.slice(0, t.lastIndexOf('/') + 1)) : null, t.split('/').pop(),
      h('button', { class: 'x', title: 'Retirer', onclick: () => set({ tags: x.tags.filter(y => y !== t) }) }, '×')))) : null,
    h('div', { class: 'row', id: 'facet-tags' }, tagIn, h('button', { class: 'ghost', onclick: addTag }, 'Ajouter')),
    h('datalist', { id: 'dl-ftags' }, tagOpts.map(t => h('option', { value: t }))),
    ...(brands.size > 1 || x.brand ? [h('div', { class: 'fsub' }, 'De la marque'), moreChips([...brands].map(([b, n]) => [b, b || 'Marque inconnue', n]), x.brand || [], setBrand,
      { id: 'facet-brand', all: 'Toutes les marques', title: 'Marques' })] : []),
    ...(cams.size > 1 || x.camera ? [h('div', { class: 'fsub' }, 'Prises avec'), moreChips([...cams].map(([c, n]) => [c, c || 'Appareil inconnu', n]), x.camera || [], (l) => set({ camera: orNull(l) }),
      { id: 'facet-camera', all: 'Tous les appareils', title: 'Appareils' })] : []),
    h('div', { class: 'fsub' }, 'Autour d\'un lieu'),
    x.near ? h('div', { class: 'row wrap', id: 'facet-near' }, h('span', { class: 'chip' }, x.near.label, h('button', { class: 'x', title: 'Retirer', onclick: () => set({ near: null }) }, '×')),
      segBtns([1, 5, 25, 100].map(k => [k, `${k} km`]), x.near.km, (k) => set({ near: { ...x.near, km: k } }))) : null,
    h('div', { class: 'row' }, q, h('button', { class: 'ghost', onclick: search }, 'Chercher')), results,
    anchor && !x.near ? h('div', { class: 'row' }, h('button', { class: 'text', onclick: () => { const g = cur(anchor, 'gps'); set({ near: { lat: g.lat, lon: g.lon, label: anchor.name, km: 1 } }); } },
      icon('place'), 'Autour de la photo sélectionnée')) : null);
}

// Photos picked from the library ("Voir les photos"): only they are shown until the filter is cleared.
// o.back = { label, run }: the window they come from (arrow, Back key). o.review: the photos of a proposal, ticked or not
// apart from the selection, so that a photo can be opened and left without losing them: { off(it) → left out,
// flip(it, on), apply() | null }. The library and Personnes, open under it, are found again without o.back.
// One photo alone: showOne().
function showPhotos(items, label, o = {}) {
  if (!items.length) return toast('Aucune photo du dossier ouvert.');
  const back = o.back || (facesDlg ? facesBack() : libDialog && libDialog.open ? libBack() : null);
  state.pick = { label, ids: new Set(items.map(i => i.id)), back, kept: null, one: false, review: o.review ? makeReview(items, o.review) : null };
  setPicking(false);
  state.selected.clear(); if (!o.review) for (const it of items) state.selected.add(it.id);
  state.anchor = items[0].id; state.anchorPos = null;
  if (libDialog && libDialog.open) libDialog.close();
  if (facesDlg) facesDlg.close();
  if (state.view !== 'grid') setView('grid');
  if (isMobile()) setMobileTab(false);
  renderGrid(); renderPanel();
  $('#grid').scrollTop = 0;
}
// Back to a window (id), scrolled where it was: { label, run }
function backTo(d, label, open) { const y = d.scrollTop, id = '#' + d.id; return { label, run: async () => { await open(); const n = $(id); if (n) n.scrollTop = y; } }; }
function libBack() { const tab = libTab, y = libScroll(); return { label: 'Bibliothèque', run: () => { openLibrary(tab); libScrollTo(y); } }; }
function facesBack() {
  const { mode, who, q, searchOpen, picking } = fui, was = { who, q, searchOpen, picking, sel: new Set(fui.sel), folded: new Set(fui.folded), y: facesList ? facesList.host.scrollTop : 0 };
  return { label: 'Personnes', run: () => openPeople(mode, was) };
}
const review = () => state.pick && state.pick.review;
const isTicked = (id) => { const r = review(); return r ? r.on.has(id) : state.selected.has(id); };
function makeReview(items, o) {
  const on = new Set(items.filter(it => !o.off(it)).map(it => it.id));
  const set = (id, v) => { if (on.has(id) === v) return; v ? on.add(id) : on.delete(id); const it = state.byId.get(id); if (it) o.flip(it, v); };
  // ticks: seen as a Set by cardClick(); a Shift range adds to the ticks
  return { on, set, apply: o.apply, ticks: { has: (id) => on.has(id), add: (id) => set(id, true), delete: (id) => set(id, false), clear() {} },
    all: () => { const v = on.size < items.length; for (const it of items) set(it.id, v); syncSelection(); } };
}
// back: to the window the photos come from; else all the photos
function leavePick(back) {
  const p = state.pick; if (!p) return;
  state.pick = null; if (p.review || back) state.selected.clear();
  if (state.view !== 'grid') setView('grid');
  if (isMobile()) setMobileTab(false);
  renderGrid(); syncSelection();
  if (back && p.back) return p.back.run();
}
function renderPickbar() {
  const bar = $('#pickbar'); if (!bar) return;
  bar.textContent = '';
  if (state.pick && !state.items.length) state.pick = null;
  bar.classList.toggle('hidden', !state.pick);
  drawReview();
  const p = state.pick; if (!p) return;
  bar.append(p.back ? h('button', { class: 'icon', 'data-k': 'back', title: `Revenir à « ${p.back.label} »`, onclick: () => leavePick(true) }, icon('back')) : icon('eye'),
    h('span', { class: 't' }, p.review ? p.label : `${p.label} · ${plural(p.ids.size, 'photo')}`),
    h('button', { class: 'icon', 'data-k': 'all', title: 'Afficher toutes les photos', onclick: () => leavePick(false) }, icon('close')));
}
// Bar of a proposal (#reviewbar), in place of the others, over the list and over the photo opened
function drawReview() {
  const bar = $('#reviewbar'), r = review(), p = state.pick;
  document.body.classList.toggle('review', !!r); document.body.classList.toggle('picked', !!p); bar.classList.toggle('hidden', !r);
  if (!r) { bar.replaceChildren(); return; }
  const looking = state.view === 'big' || (editOpen() && !isWide()), it = looking && (state.view === 'big' ? viewerItem() : sel()[0]), on = it && r.on.has(it.id), n = r.on.size;
  bar.replaceChildren(h('div', { class: 'frow' },
    looking ? h('button', { class: 'ghost', 'data-k': 'list', title: 'Revenir à la liste', onclick: () => { if (state.view === 'big') setView('grid'); setMobileTab(false); } }, icon('back'), 'Liste')
      : h('button', { class: 'ghost', 'data-k': 'back', title: `Revenir à « ${p.back.label} »`, onclick: () => leavePick(true) }, icon('back'), p.back.label),
    it ? h('button', { class: 'ghost tick' + (on ? ' on' : ''), 'data-k': 'tick', 'aria-pressed': String(!!on), title: on ? 'Ne pas appliquer à cette photo' : 'Appliquer à cette photo', onclick: () => { r.set(it.id, !on); syncTicks(); } }, icon(on ? 'check' : 'plus'), on ? 'Cochée' : 'Cocher')
      : h('button', { class: 'ghost', 'data-k': 'all', title: n < p.ids.size ? 'Tout cocher' : 'Tout décocher', onclick: r.all }, icon(n < p.ids.size ? 'selectall' : 'close'), n < p.ids.size ? 'Tout' : 'Aucune'),
    r.apply ? h('button', { 'data-k': 'ok', title: 'Appliquer aux photos cochées', disabled: !n || null, onclick: r.apply }, icon('check'), `Accepter (${n})`) : h('span', { class: 'note' }, `${n} / ${p.ids.size}`)));
  placeActions();
}
// Ticks changed from the photo opened: the panel stays as it is
function syncTicks() { for (const c of $$('#grid .card')) { const on = isTicked(Number(c.dataset.id)); c.classList.toggle('sel', on); const k = $('.chk', c); if (k) k.textContent = on ? '✓' : ''; } drawReview(); }

// What is written under the photos (Vue ▸ Infos sous les photos, pm.caps), in this order; an empty value takes no line.
const CAPTIONS = {
  name: { label: 'Nom' }, date: { label: 'Date' },
  zone: { label: 'Fuseau', get: it => { const o = cur(it, 'offset'), m = o ? offsetToMin(normOffset(o)) : null; return m != null ? fmtOff(m) : o || ''; } },
  title: { label: 'Titre', get: it => cur(it, 'title') || '' },
  tags: { label: 'Mots-clés', get: it => keywordsOf(it).map(leafOf).join(' · ') },
  people: { label: 'Personnes', get: it => peopleOf(it).join(' · ') },
  sublocation: { label: 'Lieu', get: it => placeOf(it, 'sublocation') },
  city: { label: 'Ville', get: it => placeOf(it, 'city') },
  country: { label: 'Pays', get: it => placeOf(it, 'country') },
  size: { label: 'Taille', get: it => fmtSize(it.size) },
  type: { label: 'Type', get: it => `${typeOf(it)} · ${formatOf(it)}` },
  brand: { label: 'Marque', get: it => brandOf(it) }, camera: { label: 'Appareil', get: it => camOf(it) },
  author: { label: 'Auteur', get: it => (cur(it, 'author') || []).join(' ; ') },
  rating: { label: 'Note', get: it => '★'.repeat(Number(cur(it, 'rating')) || 0) },
  folder: { label: 'Dossier', get: it => dirText(it.rel) || rootName(), full: it => it.rel },
};
const CAPTIONS_DEFAULT = ['name', 'date', 'title', 'tags', 'people'];
let capMemo = null;
function captions() {
  if (!capMemo) { const v = lsJson('pm.caps', null), on = new Set(Array.isArray(v) ? v : CAPTIONS_DEFAULT); capMemo = Object.keys(CAPTIONS).filter(k => on.has(k)); }
  return capMemo;
}
// Most lines of text under a photo (pm.capLines: 1-6; 0 = auto, one line per value, two for the name). Values beyond are
// left out; spare lines go to the longest texts. rows: [element, text]
const CAP_LINES = 6;
const capLines = () => { const n = Number(lsGet('pm.capLines', '0')); return n >= 1 && n <= CAP_LINES ? Math.floor(n) : 0; };
function limitLines(rows, max) {
  rows = rows.slice(0, max);
  const n = rows.map(() => 1), len = (i) => rows[i][1].length / n[i];
  for (let left = rows.length ? max - rows.length : 0; left > 0; left--) n[rows.reduce((b, _, i) => len(i) > len(b) ? i : b, 0)]++;
  rows.forEach(([el], i) => el.style.setProperty('--n', n[i]));
  return rows;
}
// Chips of what is written under the cards of a list: all = [[key, label]], on = chosen keys, put(keys)
const capChips = (title, id, all, on, put) => sheetSec(title, h('div', { class: 'fchips', id }, ...all.map(([k, l]) => fchip(on.includes(k), l, () => put(flipped(on, k)), { k }))));
function captionSecs(redraw) {
  const on = captions();
  return [capChips('Infos sous les photos', 'caps-chips', Object.entries(CAPTIONS).map(([k, c]) => [k, c.label]), on, (l) => {
    lsSet('pm.caps', JSON.stringify(l)); capMemo = null; renderGrid(); redraw(); }),
  sheetSec('Lignes sous les photos', segBtns([['0', 'Auto'], ...Array.from({ length: CAP_LINES }, (_, i) => [String(i + 1), String(i + 1)])], String(capLines()),
    (v) => { lsSet('pm.capLines', v); renderGrid(); redraw(); }, { id: 'caplines-seg', attr: 'n' }))];
}
// plan: plannedNames(), computed here only when the photo is being renamed (and not given).
// Thumbnail of a photo; one the phone cannot make is made by the page
const thumbImg = (it) => h('img', { src: it.thumbUrl, alt: '', onerror: () => {
  if (it.mid == null || !String(it.thumbUrl).startsWith('/fs/thumb')) return;
  it.thumbUrl = null; it.thumbState = 1; thumbQueue.push(it); pumpThumbs(); } });
function fillCard(card, it, plan) {
  card.textContent = '';
  card.classList.toggle('sel', isTicked(it.id));
  card.classList.toggle('dirty', hasEdits(it));
  // Phone index: Android's thumbnail; if the app cannot give one, the page makes it from the file
  const img = it.thumbUrl ? thumbImg(it)
    : h('div', { class: 'ph' }, it.thumbState === 3 ? (isVideo(it) ? 'Vidéo (aperçu indisponible)' : 'Aperçu indisponible') : '…');
  const max = capLines();
  const newName = it.rename != null ? (plan || plannedNames()).get(it.id) : null;
  card.append(
    h('div', { class: 'thumb' }, img,
      h('span', { class: 'chk', title: 'Ajouter à la sélection / retirer de la sélection' }, isTicked(it.id) ? '✓' : ''),
      isDirty(it) ? h('span', { class: 'badge', title: 'Modifications non enregistrées' }, '●')
        : hasEdits(it) ? h('span', { class: 'badge', title: 'À enregistrer cette nuit' }, icon('moon')) : null,
      cur(it, 'gps') ? h('span', { class: 'pin', title: 'Coordonnées GPS' }, '⌖') : null,
      it.meta && it.meta.motion ? h('span', { class: 'vid motion' + (cur(it, 'motion') === false ? ' off' : ''),
        title: cur(it, 'motion') === false ? 'Photo animée : le mouvement sera supprimé à l\'enregistrement' : 'Photo animée' }, '◉ Animée') : null,
      isVideo(it) ? h('span', { class: 'vid', title: 'Vidéo' }, '▶' + (it.meta && it.meta.duration ? ' ' + fmtDuration(it.meta.duration) : '')) : null),
    h('div', { class: 'cap' + (max ? ' lim' : '') }, ...(max ? (rows) => limitLines(rows, max) : (rows) => rows)(captions().flatMap(k => {
      if (k === 'name') return [[h('div', { class: 'nm', title: it.rel ? it.rel + '/' + it.name : it.name }, newName && newName !== it.name ? h('s', {}, it.name) : it.name), it.name]];
      if (k === 'date') { const v = it.meta ? fmtShort(cur(it, 'date')) : 'lecture…'; return [[h('div', { class: 'dt' }, v), v]]; }
      const v = CAPTIONS[k].get(it);
      return v ? [[h('div', { class: k === 'title' ? 'tt' : 'tg', 'data-k': k, title: CAPTIONS[k].full?.(it) || v }, v), v]] : [];
    })).map(x => x[0]), newName && newName !== it.name ? h('div', { class: 'nn' }, '→ ' + newName) : null));
}

// A photo can have several cards (grouped by keyword, person, author…).
function updateCard(it) {
  for (const el of $$(`#viewer .vstrip [data-id="${it.id}"]`)) stripThumb(el, it);
  for (const card of $$(`#grid .card[data-id="${it.id}"]`)) fillCard(card, it);
  if (checkDlg) for (const el of $$(`.ckthumb[data-id="${it.id}"]`, checkDlg)) ckThumb(el, it);
  if (dup.dlg && it.thumbState >= 2) for (const el of $$(`.card[data-id="${it.id}"] .ph`, dup.dlg)) it.thumbUrl ? el.replaceWith(dupImg(it)) : el.replaceChildren('Aperçu indisponible');
}
// One pass over the cards (a selection of the whole folder would otherwise search the page once per photo).
function refreshCards(items) {
  const plan = plannedNames(), ids = new Set(items.map(i => i.id));
  for (const c of $$('#grid .card')) { const id = Number(c.dataset.id); if (ids.has(id)) fillCard(c, state.byId.get(id), plan); }
}

function onCardClick(e, it, pos) {
  // Cards in display order (same photo possibly twice when grouped); pos = index of the clicked card.
  const list = gridList.order.length ? gridList.order : visibleItems();
  const rv = review(), kind = cardClick(e, list, it, pos, rv ? rv.ticks : state.selected, gridAnchor, state.picking);
  if (rv && kind !== 'plain') { syncSelection(); return; } // a proposal: the circle ticks, the picture opens the photo
  if (kind === 'plain' && state.pick && isMobile()) state.pick.kept = new Set(state.selected); // found again when the photo is left
  if (kind === 'plain') { state.selected.clear(); state.selected.add(it.id); }
  syncSelection();
  // On a phone, tapping a photo (not its check box) opens the edit view.
  if (isMobile() && kind === 'plain') setMobileTab(true);
}

function toggleSel(id) { if (state.selected.has(id)) state.selected.delete(id); else state.selected.add(id); }
function selectAll() {
  if (review()) return review().all();
  if (isMobile() && !state.pick) setPicking(true);
  for (const it of visibleItems()) state.selected.add(it.id);
  syncSelection();
}
function syncSelection() {
  if (isMobile() && state.picking && !state.selected.size) setPicking(false);
  $('#grid').classList.toggle('has-sel', state.selected.size > 0);
  const rv = review();
  $$('#grid .card').forEach(c => {
    const id = Number(c.dataset.id), on = isTicked(id);
    c.classList.toggle('look', !!rv && state.selected.has(id));
    c.classList.toggle('sel', on);
    const k = $('.chk', c); if (k) k.textContent = on ? '✓' : '';
  });
  if (facet.group) syncGroupHeads();
  updateFloatbar(); drawReview();
  renderPanel();
  queueFolderMap();
  hydrateSelection();
}

// ---------------------------------------------------------------------------
// Edit panel
// ---------------------------------------------------------------------------
function common(items, f) {
  const vals = items.map(it => JSON.stringify(cur(it, f) ?? null));
  return vals.every(v => v === vals[0]) ? { same: true, value: cur(items[0], f) } : { same: false };
}

// Different values of a field in the selection: [{ v, text, n (photos) }], most frequent first, without value last.
function fileValues(items, get, text = (v) => v) {
  const m = new Map();
  for (const it of items) tally(m, String(get(it) ?? ''));
  return [...m].map(([v, n]) => ({ v, text: v ? text(v) : 'vide', n })).sort((a, b) => !a.v - !b.v || b.n - a.n || byFr(a.text, b.text));
}
// Fills a text field for the selection: the common value, or « n valeurs » and the values of the files when touched.
function fillField(el, name, vals) {
  if (vals.length === 1) { el.value = vals[0].v; el.placeholder = name; return el; }
  el.placeholder = `${vals.length} valeurs`; attachSuggest(el, vals);
  return el;
}

let previewToken = 0, panelStale = false;
// Phone, photos shown (not the edit view): the panel is hidden, it is drawn when the edit view opens.
const panelHidden = () => isMobile() && !editOpen();
// A drop-down list open on the screen closes when the page redraws it: what redraws the panel by itself (photo read
// again, time zone of the GPS position…) waits until it is closed.
const HAS_OPEN = CSS.supports('selector(select:open)');
const listOpen = () => HAS_OPEN && !!$('select:open');
const afterList = new Set();
let listTimer = 0;
function whenListClosed(run) {
  if (!listOpen()) return run();
  afterList.add(run);
  if (!listTimer) listTimer = setInterval(() => {
    if (listOpen()) return;
    clearInterval(listTimer); listTimer = 0;
    const todo = [...afterList]; afterList.clear();
    for (const f of todo) f();
  }, 100);
}
let stepped = false; // previous / next photo asked (stepTo())
function renderPanel() {
  if (listOpen()) { whenListClosed(renderPanel); return; }
  // The edit window of the simple view is open: refresh it; the panel is rebuilt when it closes.
  if (editUi.dlg) { renderRowEdit(); return; }
  if (panelHidden()) { panelStale = true; queueViewer(); updateTabs(); return; }
  panelStale = false;
  const panel = $('#panel');
  const items = sel();
  dropMap();
  const keepScroll = panel.scrollTop, sameSel = panel.dataset.sel === items.map(i => i.id).join(',');
  // From one photo to the next, or same photo drawn again: the picture and the line under it never take less room, so
  // that nothing moves below
  const wasPic = $('.preview .pimg', panel), wasInfo = $('.preview .pactions', panel), hold = items.length === 1 && (sameSel || stepped) && panel.dataset.w === String(panel.clientWidth);
  panel.dataset.w = panel.clientWidth;
  const floor = hold && wasPic ? wasPic.offsetHeight : 0, floorInfo = hold && wasInfo ? wasInfo.offsetHeight : 0;
  panel.textContent = '';
  queueViewer(); updateTabs();
  if (!items.length) {
    panel.append(h('div', { class: 'hint' },
      h('p', {}, 'Sélectionnez une ou plusieurs photos.'),
      h('p', { class: 'small' }, 'Clic : une photo · Ctrl+clic : ajouter · Maj+clic : plage · Ctrl+A : tout.'),
      h('p', { class: 'small' }, 'Les modifications restent en attente jusqu\'au bouton « Enregistrer ».')));
    return;
  }
  const multi = items.length > 1;
  const notLoaded = items.some(i => !i.meta);

  // Preview / info
  const pv = h('div', { class: 'preview' });
  if (!multi) {
    const it = items[0];
    pv.append(picFrame(it, wasPic));
    if (floor) pv.firstChild.style.minHeight = floor + 'px';
    onSwipe(pv.firstChild, photoStep, (d) => { const l = visibleItems(); return !!l[l.indexOf(it) + d]; });
    const info = [it.rel ? it.rel + '/' + it.name : it.name];
    if (it.meta && it.meta.camera) info.push(it.meta.camera);
    if (it.size) info.push(fmtSize(it.size));
    if (it.meta && it.meta.width) info.push(`${it.meta.width} × ${it.meta.height}`);
    if (it.meta && it.meta.duration) info.push(fmtDuration(it.meta.duration));
    const beside = !isMobile() || isWide(), bigOn = state.view === 'big' && beside;
    pv.append(h('div', { class: 'pactions' }, h('div', { class: 'pinfo' }, info.join(' · ')),
      h('button', { class: 'ghost', title: isVideo(it) ? 'Afficher la vidéo en grand à gauche, à la place des vignettes' : 'Afficher la photo en grand à gauche, à la place des vignettes',
        onclick: () => { if (beside) setView(bigOn ? 'grid' : 'big'); else { setView('big'); setMobileTab(false); } } },
        bigOn ? 'Vignettes' : 'Agrandir')));
    if (floorInfo) pv.lastChild.style.minHeight = floorInfo + 'px';
    if (!it.bigSrc) loadBigPreview(it, pv);
    if (stepped) nextThumbs(it);
  } else {
    const nv = items.filter(isVideo).length;
    pv.append(h('div', { class: 'pinfo strong' }, nv === items.length ? `${items.length} vidéos sélectionnées`
      : nv ? `${items.length} fichiers sélectionnés (${items.length - nv} photo${items.length - nv > 1 ? 's' : ''}, ${nv} vidéo${nv > 1 ? 's' : ''})` : `${items.length} photos sélectionnées`),
      h('div', { class: 'small muted' }, 'Modification groupée : les valeurs différentes ne changent que si vous les modifiez.'));
  }
  panel.append(pv, sectionTools());
  if (notLoaded) panel.append(h('div', { class: 'warn' }, 'Lecture des métadonnées en cours…'));

  if (items.some(isMts)) panel.append(sectionMts(items.filter(isMts)));
  for (const t of userOrder('panel')) { const s = buildSection(t, items); if (s) panel.append(s); }
  updateSectionTools();
  panel.dataset.sel = items.map(i => i.id).join(',');

  if (items.some(hasEdits)) {
    panel.append(h('div', { class: 'row one end' },
      h('button', { class: 'ghost', title: multi ? 'Annuler les modifications de la sélection' : 'Annuler les modifications de cette photo',
        onclick: () => { const l = items.some(isDirty) ? items.filter(isDirty) : items; l.forEach(dropEdits); afterEdit(l); } }, 'Annuler les modifications'),
      h('button', { class: 'ghost', onclick: openPending, title: 'Liste de toutes les modifications en attente, pour en annuler certaines' }, 'Détail')));
  }
  panel.scrollTop = sameSel || stepped ? keepScroll : 0;
}

// Large preview (cached per photo): the browser shows JPEG/PNG/WebP itself; HEIC is decoded by the phone (app), else by libheif.
// Proportions of the picture as shown (0 = not known yet: a video before it is read)
const shownRatio = (it) => { const m = it.meta; return it.ratio || (m && m.width && m.height && !isVideo(it) ? (dispOrient(it) >= 5 ? m.height / m.width : m.width / m.height) : 0); };
// Picture of a photo with its face frames, in its final size before it is loaded. old: the frame it replaces, whose
// picture is kept for the same photo (no blink)
function picFrame(it, old) {
  const src = it.bigSrc || it.thumbUrl, r = shownRatio(it), m = it.meta, was = old && Number(old.dataset.id) === it.id && $('img, video', old);
  const pic = was && was.getAttribute('src') === src ? was : it.bigSrc ? mediaEl(it, it.bigSrc) : src ? h('img', { src, alt: '' }) : h('div', { class: 'ph' }, '…');
  const wrap = h('div', { class: 'fwrap' }, pic, faceLayer(it));
  if (r) { wrap.classList.add('fit'); wrap.style.setProperty('--r', r); if (m && m.width && m.height && !isVideo(it)) wrap.style.maxWidth = (dispOrient(it) >= 5 ? m.height : m.width) + 'px'; }
  return h('div', { class: 'pimg', 'data-id': it.id }, wrap, faceBtnOf(it));
}
const PHONE_PIC = 2560;
async function pictureOf(it) {
  if (isMts(it)) return mtsPreview(it);
  if (nat().picture && natUri(it) && !isVideo(it) && !BROWSER_IMG.includes(it.ext)) {
    try { return await window.PhotosMetaApk.picture(natUri(it), PHONE_PIC); } catch (e) { console.warn('phone picture', it.name, e); }
  }
  const file = await fileOf(it);
  if (BROWSER_IMG.includes(it.ext) || isVideo(it)) return file;
  if (HEIF_EXTS.includes(it.ext)) return heifDecoder().call({ file, maxSize: 1600 });
  throw new Error('Aperçu indisponible');
}
// HEIC decoders: one, and more while many photos are analysed (heifMore); the least busy one is used.
const heifs = []; let heifMore = 0;
function heifDecoder() {
  while (heifs.length < 1 + heifMore) heifs.push(new WorkerClient(makeWorker('worker-heif')));
  return heifs.slice(0, 1 + heifMore).sort((a, b) => a.pending.size - b.pending.size)[0];
}
function setHeifMore(n) {
  heifMore = n;
  while (heifs.length > 1 + n) { // ended once what it was asked is done
    const w = heifs.pop(), end = () => w.pending.size ? setTimeout(end, 500) : w.w.terminate(); end();
  }
}
// The full picture of a photo is no longer needed
function dropBig(it) {
  const u = it.bigUrl; if (!u) return;
  it.bigUrl = null; it.bigSrc = null; u.then(x => URL.revokeObjectURL(x)).catch(() => {});
}
function bigPreviewUrl(it) {
  if (!it.bigUrl) {
    it.bigUrl = (async () => {
      return URL.createObjectURL(await pictureOf(it));
    })();
    it.bigUrl.catch(() => { it.bigUrl = null; });
  }
  return it.bigUrl;
}

// Thumbnails of the photos on both sides, ready for the next step
function nextThumbs(it) {
  const l = visibleItems(), i = l.indexOf(it);
  for (const x of [l[i - 1], l[i + 1]]) if (x && x.thumbUrl) new Image().src = x.thumbUrl;
}
async function loadBigPreview(it, pv) {
  const token = ++previewToken;
  try {
    const url = await bigPreviewUrl(it);
    it.bigSrc = url;
    if (state.view === 'big') queueViewer();
    if (token !== previewToken) return;
    const wrap = $('.fwrap', pv); if (!wrap) return;
    const old = $('img, video, .ph', wrap);
    const img = mediaEl(it, url);
    if (img.decode) { try { await img.decode(); } catch { /* shown as it can be */ } if (token !== previewToken || !wrap.isConnected) return; } // no blank between the two
    if (img.naturalWidth && img.naturalHeight) {
      const r = img.naturalWidth / img.naturalHeight;
      if (Math.abs(Math.log(r / (shownRatio(it) || r))) > 0.02) it.ratio = r; // not the proportions read in the file
      if (it.ratio && wrap.classList.contains('fit')) wrap.style.setProperty('--r', it.ratio);
    } else if (isVideo(it)) img.addEventListener('loadedmetadata', () => { if (img.videoWidth) it.ratio = img.videoWidth / img.videoHeight; });
    if (old) old.replaceWith(img); else wrap.prepend(img);
  } catch (e) { /* keep the thumbnail */ }
}

// The large picture of an item: an image, or a playable video (thumbnail as poster).
function mediaEl(it, src) {
  if (!isVideo(it)) return h('img', { src, alt: '' });
  const v = h('video', { src, controls: true, preload: 'metadata', playsinline: true, ...(it.thumbUrl ? { poster: it.thumbUrl } : {}) });
  v.addEventListener('error', () => { if (!v.dataset.err) { v.dataset.err = 1; v.replaceWith(h('div', { class: 'ph' }, isMts(it) ? 'Aperçu impossible pour cette vidéo.' : 'Ce navigateur ne peut pas lire cette vidéo (les métadonnées restent modifiables).')); } });
  return v;
}

// --- Motion photo: remove the short video, keep the still photo
function sectionMotion(moving, total) {
  const pending = moving.filter(it => cur(it, 'motion') === false).length;
  const set = (v) => { for (const it of moving) setEdit(it, 'motion', v); afterEdit(moving); };
  const n = moving.length, s = n > 1 ? 's' : '';
  const what = total === 1 ? 'Cette photo est une photo animée (une courte vidéo accompagne la photo).'
    : n === total ? `Les ${n} photos sélectionnées sont des photos animées.` : `${n} des ${total} fichiers sélectionnés sont des photos animées.`;
  return section('Photo animée',
    h('div', { class: 'small' }, pending === n
      ? (n > 1 ? `Le mouvement des ${n} photos sera supprimé à l'enregistrement : il ne restera que les photos fixes.`
        : 'Le mouvement sera supprimé à l\'enregistrement : il ne restera que la photo fixe.') : what),
    h('div', { class: 'row wrap' }, pending === n
      ? h('button', { class: 'ghost', onclick: () => set(true) }, 'Garder le mouvement')
      : h('button', { class: 'ghost danger', onclick: () => set(false) }, n > 1 ? `Supprimer le mouvement (${n} photo${s})` : 'Supprimer le mouvement')),
    pending === n ? null : h('div', { class: 'small muted' }, 'La vidéo intégrée est retirée ; la photo et ses métadonnées sont conservées.'));
}

// ---------------------------------------------------------------------------
// Camcorder videos (.mts, .m2ts): preview and conversion to MP4 (src/mts.js). The original is never deleted.
// ---------------------------------------------------------------------------
const phonePieces = (it) => window.PhotosMetaApk && window.PhotosMetaApk.pieces && natUri(it) ? window.PhotosMetaApk.pieces(natUri(it)) : null;
async function* mtsPieces(it) { yield* phonePieces(it) || pieces(await fileOf(it)); }
// Its start (max bytes) as an MP4 the browser can play
async function mtsPreview(it, max = isMobile() ? 60 * 1048576 : 250 * 1048576) {
  const out = [];
  const some = async function* () { let n = 0; for await (const b of mtsPieces(it)) { yield b; if ((n += b.length) >= max) return; } };
  const { head } = await mtsToMp4(some(), async (b) => { out.push(new Blob([b])); });
  return new Blob([head, ...out], { type: 'video/mp4' });
}
// MP4 of the same name and length in the same folder
function convertedOf(it) {
  const k = `${it.rel}/${baseName(it.name)}.mp4`.toLowerCase(), near = (o) => !it.meta || !o.meta || !it.meta.duration || !o.meta.duration || Math.abs(it.meta.duration - o.meta.duration) < 2;
  if (!convMemo.map || convMemo.ver !== dataVer) { convMemo.ver = dataVer; convMemo.map = new Map(state.items.filter(o => o.ext === 'mp4').map(o => [`${o.rel}/${o.name}`.toLowerCase(), o])); }
  const o = convMemo.map.get(k); return o && near(o) ? o : null;
}
const convMemo = { ver: -1, map: null };
function sectionMts(l) {
  const n = l.length, done = l.filter(convertedOf).length;
  return section('Vidéo de caméscope', h('div', { class: 'small' }, (n > 1 ? `${n} vidéos .mts` : 'Format .mts') + ' : rien ne peut y être écrit. Convertir en MP4 garde la même image et le même son.' + (done ? n > 1 ? ` ${done} déjà converties.` : ' Déjà convertie.' : '')),
    h('div', { class: 'row one' }, h('button', { class: 'ghost', id: 'btn-convert', onclick: () => convertAsk(l) }, icon('film'), n > 1 ? `Convertir en MP4 (${n})` : 'Convertir en MP4')));
}
// « Convertir » of one or of all in « Vérifier »: one question for those asked together
let convWait = null;
function convertSoon(it) {
  if (!convWait) { convWait = []; Promise.resolve().then(() => { const l = convWait; convWait = null; convertAsk(l); }); }
  convWait.push(it);
}
function convertAsk(l) {
  if (state.saving) return toast('Attendez la fin de l\'enregistrement en cours.', 'error');
  if (!l.every(it => it.dirHandle || (apkIndex() && natUri(it)))) return toast('Ouvrez le dossier de la vidéo pour la convertir.', 'error');
  const size = l.reduce((s, it) => s + (it.size || 0), 0), n = l.length, s = n > 1 ? 's' : '';
  actionSheet(n > 1 ? `Convertir ${n} vidéos en MP4 ?` : 'Convertir en MP4 ?', `${n > 1 ? '' : l[0].name + ' · '}Image et son recopiés sans perte, puis vérifiés. ${size ? `Il faut environ ${fmtSize(size)} de place. ` : ''}Aucun .mts n'est supprimé.`, [
    { icon: 'folder', label: `Et ranger ${n > 1 ? 'les' : 'le'} .mts dans « ${BACKUP_DIR} »`, run: () => convertRun(l, true) },
    { icon: 'check', label: `Et laisser ${n > 1 ? 'les .mts à leur' : 'le .mts à sa'} place`, run: () => convertRun(l, false) }]);
}
async function convertRun(l, aside) {
  const app = apkIndex() && l.every(natUri);
  if (app) try { if (!await allFilesAccess('pour créer le MP4 à côté du .mts')) return; } catch (e) { return toast(e.message, 'error'); }
  if (state.saving) return;
  await saveLocked(async () => {
    const run = { stop: false }, total = l.length, made = [], errors = [], notes = []; let moved = 0;
    state.saving = true; updateSaveButton(); jobStart('conv', total, () => { run.stop = true; }, 1);
    try {
      await startEngines();
      for (const [i, it] of l.entries()) {
        if (run.stop) break;
        jobTell('conv', i, total);
        try {
          const r = await convertOne(it, app, run, (p) => setStatus(`Conversion ${i + 1} / ${total} · ${p} %`));
          made.push(r); if (r.note) notes.push(`${it.name} : ${r.note}`);
          if (aside) try { await asideMts(it, app); moved++; } catch (e) { notes.push(`${it.name} : resté à sa place (${e.message})`); }
        } catch (e) { if (!run.stop) errors.push(`${it.name} : ${e.message}`); }
      }
    } catch (e) { errors.push(e.message); }
    finally { state.saving = false; updateSaveButton(); jobTell('conv', made.length, total, 'end'); }
    if (app) { idx('idxSync').catch(() => {}); await phonePull().catch(() => {}); }
    else { const l2 = made.map(r => r.item).filter(Boolean); if (l2.length) await readAllMeta(l2); }
    renderGrid(); renderPanel(); showCount();
    if (made.length) toast(`${plural(made.length, 'vidéo')} convertie${made.length > 1 ? 's' : ''} en MP4${moved ? ` · ${moved} .mts dans « ${BACKUP_DIR} »` : ''}.`, 'ok');
    else if (run.stop) toast('Conversion arrêtée : rien n\'a changé.');
    if (notes.length) toast(notes.slice(0, 3).join(' | '));
    if (errors.length) toast(`${plural(errors.length, 'vidéo')} non convertie${errors.length > 1 ? 's' : ''}, .mts intact${errors.length > 1 ? 's' : ''}. ${errors.slice(0, 3).join(' | ')}`, 'error');
  });
}
// Date, zone, camera and position of the .mts as the page writes them in any video
async function mtsBoxes(it) {
  const m = it.meta || {}, e = {}; for (const k of ['date', 'offset', 'gps']) if (m[k]) e[k] = m[k];
  const cam = m.camera ? m.camera.split(' ') : [], args = buildArgs({ id: -1, name: baseName(it.name) + '.mp4', ext: 'mp4', meta: { tags: [], author: [], descCopies: [] }, edits: e, rename: null });
  if (cam[0]) args.push(`-Keys:Make=${cam[0]}`, `-XMP-tiff:Make=${cam[0]}`); if (cam[1]) args.push(`-Keys:Model=${cam.slice(1).join(' ')}`, `-XMP-tiff:Model=${cam.slice(1).join(' ')}`);
  let utc = 0; const p = dtParts(m.date); if (p) { const at = partsToMs(p); utc = Math.round(at / 1000) - 60 * (m.offset ? offsetToMin(m.offset) : zoneOffsetForLocal(LOCAL_ZONE, at)); }
  if (!args.length) return { utc, boxes: [], tail: [] };
  const { buf } = await etCall({ type: 'write', file: new Blob([emptyMp4()]), ext: 'mp4', args });
  return { utc, ...metaBoxes(new Uint8Array(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength)) };
}
// One video: written by pieces, read again and compared, and only then kept
async function convertOne(it, app, run, told) {
  if (!it.meta) throw new Error('métadonnées pas encore lues');
  const end = await mtsBoxes(it), name = baseName(it.name) + '.mp4', total = it.size || (app ? 0 : (await fileOf(it)).size); let sum = 0, size = 0, out, target = name, half = 0;
  const step = async (done, k) => { if (run.stop) throw new Error('arrêté'); if (total) told(Math.min(99, Math.round(50 * (k + done / total)))); await breathe(); };
  if (app) { const w = window.PhotosMetaApk.newVideo(natUri(it)); await w.ready; out = { put: w.put, end: (head) => w.end(name, head), cancel: w.cancel }; }
  else {
    target = await uniqueIn(it.dirHandle, name); const fh = await it.dirHandle.getFileHandle(target, { create: true }), w = await fh.createWritable();
    const gone = () => it.dirHandle.removeEntry(target).catch(() => {});
    out = { put: (b) => w.write(b), end: async (head) => { await w.write({ type: 'write', position: 0, data: head }); await w.close(); return fh; }, cancel: async () => { try { await w.abort(); } catch { /* closed */ } await gone(); }, gone };
  }
  let r, got;
  try {
    await out.put(new Uint8Array(HEAD_BYTES));
    r = await mtsToMp4(mtsPieces(it), async (b) => { sum = crc(sum, b); await out.put(b); }, end, (d) => step(d, 0));
    got = await out.end(r.head);
  } catch (e) { await out.cancel(); throw e; }
  // Read again
  try {
    let c = 0; const head = [];
    for await (let b of app ? window.PhotosMetaApk.pieces(got.uri) : pieces(await got.getFile())) {
      if (size < HEAD_BYTES) { const k = Math.min(b.length, HEAD_BYTES - size); head.push(...b.subarray(0, k)); size += k; b = b.subarray(k); }
      c = crc(c, b); size += b.length; if (size - half > 8 * 1048576) { half = size; await step(size, 1); }
    }
    if (size !== r.size || c !== sum || head.some((x, i) => x !== r.head[i])) throw new Error('le MP4 relu ne correspond pas');
  } catch (e) { if (app) await window.PhotosMetaApk.dropNew(got.uri).catch(() => {}); else await out.gone(); throw e; }
  const note = [r.lost ? 'passages abîmés dans le .mts, à regarder dans le MP4' : '', !it.meta.date ? 'pas de date dans le .mts' : '', r.extra.length ? `${r.extra.join(', ')} non repris` : ''].filter(Boolean).join(', ');
  return { note, item: app ? null : addItem({ name: target, ext: 'mp4', fileHandle: got, dirHandle: it.dirHandle, rel: it.rel, dirKey: it.dirKey }) };
}
// The .mts into _originaux of its folder: moved, or copied, compared, then taken away
async function asideMts(it, app) {
  if (app) { const r = await window.PhotosMetaApk.moveMedia([natUri(it)], (it.rel ? it.rel + '/' : '') + BACKUP_DIR); if (!r.moved.length) throw new Error(r.errors[0] || 'déplacement refusé'); return; }
  const dir = await it.dirHandle.getDirectoryHandle(BACKUP_DIR, { create: true }), name = await uniqueIn(dir, it.name), src = await fileOf(it);
  if (typeof it.fileHandle.move === 'function') try { // keeps the date of the file
    await it.fileHandle.move(dir, name); if ((await (await dir.getFileHandle(name)).getFile()).size === src.size) { dropItems([it]); return; }
  } catch (e) { console.warn('move', e); if (!await it.dirHandle.getFileHandle(it.name).then(() => true, () => false)) throw e; }
  const fh = await dir.getFileHandle(name, { create: true });
  try {
    let a = 0, b = 0; const w = await fh.createWritable();
    try { for await (const x of pieces(src)) { a = crc(a, x); await w.write(x); } await w.close(); } catch (e) { try { await w.abort(); } catch { /* closed */ } throw e; }
    const f = await fh.getFile(); for await (const x of pieces(f)) b = crc(b, x);
    if (f.size !== src.size || a !== b) throw new Error('copie différente');
  } catch (e) { await dir.removeEntry(name).catch(() => {}); throw e; }
  await it.dirHandle.removeEntry(it.name); dropItems([it]);
}

// Panel sections can be collapsed (touch the title); the state is kept per section title in pm.collapsed.
// A collapsed section shows a dot when the selection has pending changes in its fields.
const SECTION_FIELDS = { 'Photo animée': ['motion'], 'Personnes': ['faces'], 'Date et heure de prise de vue': ['date'],
  'Fuseau horaire': ['offset'], 'Titre et légende': ['title', 'desc', 'rating'], 'Auteur et droits': ['author', 'rights'],
  'Mots-clés': ['tags'], 'Localisation': ['gps', 'place'], 'Renommer': ['rename'] };
// One panel section by title, for these items (null when it does not apply to them).
function buildSection(title, items) {
  if (title !== 'Renommer' && items.some(isMts)) { items = items.filter(it => !isMts(it)); if (!items.length) return null; }
  const photos = items.filter(it => !isVideo(it));
  switch (title) {
    case 'Photo animée': { const moving = photos.filter(it => it.meta && it.meta.motion); return moving.length ? sectionMotion(moving, items.length) : null; }
    case 'Personnes': return !photos.length ? null : items.length > 1 ? sectionPeopleMulti(photos) : sectionPeople(photos[0]);
    case 'Date et heure de prise de vue': return sectionDate(items);
    case 'Fuseau horaire': return sectionZone(items);
    case 'Titre et légende': return sectionText(items);
    case 'Auteur et droits': return sectionAuthor(items);
    case 'Mots-clés': return sectionTags(items);
    case 'Localisation': return sectionPlace(items);
    case 'Renommer': return sectionRename(items);
  }
  return null;
}
// Order of the panel sections and of the simple-view rows, chosen in the settings (pm.order.panel / pm.order.simple).
const ORDER_DEFAULTS = { panel: () => Object.keys(SECTION_FIELDS), simple: () => SIMPLE_ROWS };
function userOrder(kind) {
  const def = ORDER_DEFAULTS[kind]();
  let o = lsJson('pm.order.' + kind, []);
  o = (Array.isArray(o) ? o : []).filter(x => def.includes(x));
  for (const x of def) if (!o.includes(x)) o.splice(Math.min(def.indexOf(x), o.length), 0, x);
  return o;
}
function setUserOrder(kind, o) {
  const def = ORDER_DEFAULTS[kind]();
  lsSet('pm.order.' + kind, JSON.stringify(o.join('\n') === def.join('\n') ? [] : o));
  if (kind === 'panel') renderPanel(); else renderSimple();
}
// Rows put in order by dragging their handle (finger, mouse; arrow keys on the handle): every .orderrow of host gets one
// at its end; done(rows) after a drop. The neighbours move in the page, never the row held (it would lose the pointer).
function dragOrder(host, done) {
  const box = host.closest('dialog') || host, rows = () => $$(':scope > .orderrow', host);
  for (const row of rows()) {
    let off = null, y = 0, tick = 0, from = '';
    const ids = () => rows().map(r => r.dataset.t).join('\n');
    const place = () => {
      row.style.transform = '';
      for (;;) {
        const top = y - off, r = row.getBoundingClientRect(), next = row.nextElementSibling, prev = row.previousElementSibling;
        const n = next && next.getBoundingClientRect(), p = prev && prev.getBoundingClientRect();
        if (n && top + r.height > n.top + n.height / 2) row.before(next);
        else if (p && top < p.top + p.height / 2) row.after(prev);
        else { row.style.transform = `translateY(${top - r.top}px)`; return; }
      }
    };
    // Held near an edge of the window: its content follows
    const roll = () => {
      const b = box.getBoundingClientRect(), v = y < b.top + 70 ? -8 : y > b.bottom - 90 ? 8 : 0, was = box.scrollTop;
      if (v) { box.scrollTop += v; if (box.scrollTop !== was) place(); }
      tick = requestAnimationFrame(roll);
    };
    const end = () => {
      if (off == null) return;
      off = null; cancelAnimationFrame(tick); row.style.transform = ''; row.classList.remove('held');
      if (ids() !== from) done(rows());
    };
    const grip = h('button', { class: 'more grip', title: 'Glisser pour déplacer', 'aria-label': `Déplacer « ${row.dataset.t} »`,
      onpointerdown: (e) => {
        if (!e.isPrimary || e.button) return;
        grip.setPointerCapture(e.pointerId); y = e.clientY; off = y - row.getBoundingClientRect().top; from = ids();
        row.classList.add('held'); if (e.pointerType === 'touch' && navigator.vibrate) navigator.vibrate(15);
        tick = requestAnimationFrame(roll);
      },
      onpointermove: (e) => { if (off != null) { y = e.clientY; place(); } }, onpointerup: end, onpointercancel: end, onlostpointercapture: end,
      onkeydown: (e) => {
        const o = e.key === 'ArrowUp' ? row.previousElementSibling : e.key === 'ArrowDown' ? row.nextElementSibling : null; if (!o) return;
        e.preventDefault(); e.key === 'ArrowUp' ? row.after(o) : row.before(o); done(rows());
      } }, icon('grip'));
    row.append(grip);
  }
}
function openOrder(kind) {
  const d = openSheet({ id: 'orderdlg' });
  const render = () => {
    const list = h('div', { class: 'sheetsec orderlist' }, ...userOrder(kind).map(t => h('div', { class: 'orderrow', 'data-t': t }, h('span', { class: 'grow' }, t))));
    d.replaceChildren(sheetHead('Ordre des rubriques', kind === 'panel' ? 'Modifier' : 'Simple'), list,
      h('button', { class: 'sheetbtn', 'data-k': 'reset', onclick: () => { setUserOrder(kind, ORDER_DEFAULTS[kind]()); render(); } }, icon('undo'), 'Ordre par défaut'),
      closeRow(d));
    dragOrder(list, (rows) => setUserOrder(kind, rows.map(r => r.dataset.t)));
  };
  render(); d.showModal();
}
const collapsed = new Set(lsJson('pm.collapsed', []));
function saveCollapsed() { lsSet('pm.collapsed', JSON.stringify([...collapsed])); }
function sectionPending(title) {
  const f = SECTION_FIELDS[title] || [];
  return sel().filter(it => f.some(k => k === 'rename' ? it.rename != null : it.edits && k in it.edits)).length;
}
function setSectionOpen(sec, open) {
  const title = sec.dataset.title;
  if (open) collapsed.delete(title); else collapsed.add(title);
  sec.classList.toggle('closed', !open);
  $('h3', sec).setAttribute('aria-expanded', String(open));
  if (open && title === 'Localisation' && map) setTimeout(() => { if (map) { map.invalidateSize(); refreshMapMarkers(); } }, 0);
}
function section(title, ...kids) {
  const closed = collapsed.has(title);
  const n = sectionPending(title);
  const toggle = (e) => {
    const sec = e.currentTarget.parentElement;
    setSectionOpen(sec, sec.classList.contains('closed')); saveCollapsed(); updateSectionTools();
  };
  const head = h('h3', { class: 'shead', role: 'button', tabindex: '0', 'aria-expanded': String(!closed),
    title: 'Toucher pour replier ou déplier', onclick: toggle,
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(e); } } },
  title, h('span', { class: 'send' },
    n ? h('span', { class: 'sdot', title: `Modifications en attente (${n} fichier${n > 1 ? 's' : ''})` }) : null,
    icon('chevdown', 'schev')));
  return h('section', { class: closed ? 'closed' : null, 'data-title': title }, head, h('div', { class: 'sbody' }, ...kids));
}
function sectionTools() {
  const items = sel();
  return h('div', { class: 'secttools' },
    items.length === 1 ? h('button', { class: 'text', 'data-k': 'copy', onclick: () => copyMeta(items[0]), title: 'Copier toutes les données de cette photo (Ctrl+Maj+C)' }, icon('copy'), 'Copier') : null,
    clip ? h('button', { class: 'text', 'data-k': 'paste', onclick: () => pasteMeta(sel()), title: `Choisir les données de ${clip.from} à coller (Ctrl+Maj+V)` }, icon('paste'), 'Coller') : null,
    items.length ? h('button', { class: 'text', 'data-k': 'simple', onclick: () => openSimple(items[0]), title: 'Toutes les données modifiables de la photo sur un seul écran (V)' }, icon('eye'), 'Simple') : null,
    items.length === 1 ? h('button', { class: 'text', 'data-k': 'raw', onclick: () => openRaw(items[0]), title: 'Toutes les métadonnées du fichier, onglet par onglet (EXIF, IPTC, XMP…), sans les modifier (I)' }, icon('raw'), 'Détail') : null,
    h('span', { class: 'grow' }), h('span', { class: 'tfold' }));
}
function updateSectionTools() {
  const box = $('#panel .secttools .tfold'), secs = $$('#panel section[data-title]'); if (!box) return;
  box.replaceChildren(...(secs.length ? [foldBtn(secs.some(x => x.classList.contains('closed')), (open) => { secs.forEach(x => setSectionOpen(x, open)); saveCollapsed(); updateSectionTools(); })] : []));
}
function multiNote(c) { return c.same ? null : h('span', { class: 'multi' }, 'valeurs différentes'); }

function afterEdit(items) {
  learnPlaces(items.filter(it => it.edits.place));
  for (const it of items) touch(it);
  const edited = new Set(items);
  refreshCards(state.items.filter(i => i.rename != null || edited.has(i)));
  // Filtered, searched or grouped grid: an edited photo that no longer matches leaves at once (it stays selected, so the panel
  // can go on editing it); a photo whose groups changed moves.
  if ((facetActive() && facetStale()) || searchStale(items)) refreshFacet(); else if (facetActive()) renderFacetbar();
  renderPanel(); updateSaveButton(); if (map) refreshMapMarkers();
  queueFolderMap();
}

// --- Date
function sectionDate(items) {
  const c = common(items, 'date');
  const p = c.same ? dtParts(c.value) : null;
  // The date and time picker of a phone has no seconds (and puts them back to 0): they get their own field there
  const touch = touchMq.matches;
  const input = h('input', { type: 'datetime-local', step: touch ? 60 : 1,
    value: p ? `${p[0]}-${pad(p[1])}-${pad(p[2])}T${pad(p[3])}:${pad(p[4])}${touch ? '' : ':' + pad(p[5])}` : '' });
  const sec = touch ? h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 59, class: 'n', title: 'Secondes', 'aria-label': 'Secondes', value: p ? pad(p[5]) : '' }) : null;
  const sign = h('select', {}, h('option', { value: '1' }, '+'), h('option', { value: '-1' }, '−'));
  const dd = h('input', { type: 'number', min: 0, value: 0, class: 'n' });
  const hh = h('input', { type: 'number', min: 0, value: 0, class: 'n' });
  const mm = h('input', { type: 'number', min: 0, value: 0, class: 'n' });
  const ss = h('input', { type: 'number', min: 0, value: 0, class: 'n' });
  const mode = h('select', { title: 'Ce qui est appliqué aux photos' },
    h('option', { value: 'all' }, 'Date et heure'),
    h('option', { value: 'time' }, 'Heure seulement (garder le jour de chaque photo)'),
    h('option', { value: 'day' }, 'Jour seulement (garder l\'heure de chaque photo)'));
  mode.value = lastDateMode;
  mode.onchange = () => { lastDateMode = mode.value; };
  const applyDate = () => {
    const v = input.value; if (!v) return toast('Indiquez une date.', 'error');
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(v);
    const day = `${m[1]}:${m[2]}:${m[3]}`, s = sec ? Number(sec.value || 0) : Number(m[6] || 0);
    if (!(Number.isInteger(s) && s >= 0 && s < 60)) return toast('Secondes : de 0 à 59.', 'error');
    const time = `${m[4]}:${m[5]}:${pad(s)}`;
    let skipped = 0;
    for (const it of items) {
      if (mode.value === 'all') { setEdit(it, 'date', `${day} ${time}`); continue; }
      const old = cur(it, 'date'); if (!dtParts(old)) { skipped++; continue; }
      const [od, ot] = old.split(' ');
      setEdit(it, 'date', mode.value === 'time' ? `${od} ${time}` : `${day} ${ot}`);
    }
    if (skipped) toast(`${skipped} photo(s) sans date ignorée(s) : utilisez « Date et heure » pour elles.`);
    afterEdit(items);
  };
  const applyShift = () => {
    const delta = Number(sign.value) * (((+dd.value || 0) * 24 + (+hh.value || 0)) * 3600 + (+mm.value || 0) * 60 + (+ss.value || 0)) * 1000;
    if (!delta) return;
    let skipped = 0;
    for (const it of items) {
      const pp = dtParts(cur(it, 'date')); if (!pp) { skipped++; continue; }
      setEdit(it, 'date', msToDt(partsToMs(pp) + delta));
    }
    if (skipped) toast(`${skipped} photo(s) sans date n'ont pas été décalées.`);
    afterEdit(items);
  };
  return section('Date et heure de prise de vue',
    h('div', { class: sec ? 'row one shift' : 'row' }, input, ...(sec ? [sec, 's'] : []), h('button', { onclick: applyDate }, multi(items) ? 'Appliquer à toutes' : 'Appliquer'), multiNote(c)),
    h('div', { class: 'row' }, h('span', { class: 'lbl' }, 'Appliquer'), mode),
    h('div', { class: 'row one shift' }, sign, dd, 'j', hh, 'h', mm, 'min', ss, 's',
      h('button', { onclick: applyShift }, 'Décaler')),
    dateSourceBlock(items),
    cameraSyncBlock(items));
}

// Date written in a file name: IMG_20231225_143022, 20231225_143022, PXL_20231225_143022123, Screenshot_2023-12-25-14-30-22,
// 2023-12-25 14.30.22, IMG-20231225-WA0001 (WhatsApp: the day only), 1703512345678 (time stamp in milliseconds).
// → { date: 'YYYY:MM:DD hh:mm:ss', dayOnly, offset? } or null.
function dateFromName(name) {
  const b = baseName(String(name || ''));
  const ok = (y, mo, d, hh = 0, mi = 0, s = 0) => y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31
    && hh < 24 && mi < 60 && s < 60 && new Date(Date.UTC(y, mo - 1, d)).getUTCDate() === d;
  let m = /(?<!\d)((?:19|20)\d\d)([-_.]?)(\d\d)\2(\d\d)[ _T.-]{0,3}(\d\d)[-_.:h]?(\d\d)[-_.:m]?(\d\d)/.exec(b);
  if (m) {
    const [y, mo, d, hh, mi, s] = [m[1], m[3], m[4], m[5], m[6], m[7]].map(Number);
    if (ok(y, mo, d, hh, mi, s)) return { date: `${y}:${pad(mo)}:${pad(d)} ${pad(hh)}:${pad(mi)}:${pad(s)}`, dayOnly: false };
  }
  m = /(?<!\d)((?:19|20)\d\d)([-_.]?)(\d\d)\2(\d\d)(?!\d)/.exec(b);
  if (m) {
    const [y, mo, d] = [m[1], m[3], m[4]].map(Number);
    if (ok(y, mo, d)) return { date: `${y}:${pad(mo)}:${pad(d)} 12:00:00`, dayOnly: true };
  }
  m = /(?<!\d)(1[0-9]{12})(?!\d)/.exec(b);
  if (m) {
    const ms = Number(m[1]);
    if (ms >= Date.UTC(2005, 0, 1) && ms <= Date.UTC(2100, 0, 1)) {
      const off = zoneOffsetAtInstant(LOCAL_ZONE, ms);
      return { date: msToDt(ms + off * 60000), dayOnly: false, offset: minToOffset(off) };
    }
  }
  return null;
}
// Local wall-clock time ('YYYY:MM:DD hh:mm:ss') of a JavaScript time, in this computer's time zone.
function localDt(ms) { return msToDt(ms + zoneOffsetAtInstant(LOCAL_ZONE, ms) * 60000); }

// Dates from another source: the file name, or the file's "modified" date (photos received by WhatsApp,
// screenshots, downloaded images often carry no shooting date).
let lastDateSource = 'name', lastOnlyMissing = true;
function dateSourceBlock(items) {
  const named = items.filter(it => dateFromName(it.origName));
  const without = items.filter(it => !cur(it, 'date')).length;
  const src = h('select', { class: 'grow', title: 'Source de la date' },
    h('option', { value: 'name' }, 'D\'après le nom du fichier'),
    h('option', { value: 'file' }, 'D\'après la date du fichier (modification)'));
  src.value = lastDateSource;
  const only = h('input', { type: 'checkbox' }); only.checked = lastOnlyMissing;
  const note = h('div', { class: 'small muted' });
  const upd = () => {
    lastDateSource = src.value; lastOnlyMissing = only.checked;
    if (src.value === 'name') {
      const n = named.filter(it => !only.checked || !cur(it, 'date')).length;
      note.textContent = named.length
        ? `${named.length} fichier${named.length > 1 ? 's' : ''} sur ${items.length} ${named.length > 1 ? 'ont' : 'a'} une date dans le nom${only.checked ? ` ; ${n} sans date seront datés` : ''}. Nom sans heure (WhatsApp) : heure de la date du fichier si c'est le même jour, sinon 12:00.`
        : 'Aucun nom de fichier de la sélection ne contient de date.';
    } else note.textContent = 'Date de dernière modification du fichier, dans le fuseau de cet ordinateur (souvent la date de réception ou de copie, pas celle de la prise de vue).';
  };
  src.onchange = upd; only.onchange = upd; upd();
  const apply = async () => {
    const targets = items.filter(it => !only.checked || !cur(it, 'date'));
    if (!targets.length) return toast('Toutes les photos sélectionnées ont déjà une date (décochez « Seulement les photos sans date »).');
    let done = 0, none = 0;
    for (const it of targets) {
      let d = null;
      if (src.value === 'name') {
        const r = dateFromName(it.origName);
        if (!r) { none++; continue; }
        d = r.date;
        if (r.dayOnly) {
          let t = null;
          try { const fm = localDt((await fileOf(it)).lastModified); if (fm.slice(0, 10) === d.slice(0, 10)) t = fm.slice(11); } catch { /* no file date */ }
          const old = cur(it, 'date');
          if (!t && old && old.slice(0, 10) === d.slice(0, 10)) t = old.slice(11);
          if (t) d = d.slice(0, 11) + t;
        }
        if (r.offset && !cur(it, 'offset')) setEdit(it, 'offset', r.offset);
      } else {
        try { d = localDt((await fileOf(it)).lastModified); } catch { none++; continue; }
      }
      setEdit(it, 'date', d); done++;
    }
    afterEdit(items);
    toast(done ? `${plural(done, 'photo')} datée${done > 1 ? 's' : ''}${none ? ` ; ${none} sans date dans le nom` : ''}. Vérifiez puis enregistrez.` : 'Aucune date trouvée.', done ? 'ok' : '');
  };
  return h('div', { class: 'subblock' },
    h('div', { class: 'sublabel' }, 'Dater d\'après une autre source'),
    h('div', { class: 'row' }, src, h('button', { class: 'ghost', onclick: apply }, 'Appliquer')),
    without || items.length > 1 ? h('label', { class: 'row small' }, only, `Seulement les photos sans date${without ? ` (${without})` : ''}`) : null,
    note);
}

// Brand of a camera: one name whatever the maker field says ("samsung", "NIKON CORPORATION"…); else its first word.
const BRANDS = [[/samsung|^SM-|^GT-|galaxy/i, 'Samsung'], [/apple|iphone|ipad/i, 'Apple'], [/google|^pixel/i, 'Google'], [/sony ?ericsson/i, 'Sony Ericsson'], [/sony/i, 'Sony'],
  [/nikon/i, 'Nikon'], [/canon/i, 'Canon'], [/fuji/i, 'Fujifilm'], [/olympus|om digital/i, 'Olympus'], [/panasonic|lumix/i, 'Panasonic'], [/minolta/i, 'Konica Minolta'], [/kodak/i, 'Kodak'],
  [/pentax/i, 'Pentax'], [/ricoh/i, 'Ricoh'], [/leica/i, 'Leica'], [/huawei/i, 'Huawei'], [/^honor\b/i, 'Honor'], [/xiaomi|redmi|\bpoco\b/i, 'Xiaomi'], [/oneplus/i, 'OnePlus'], [/oppo/i, 'Oppo'],
  [/motorola/i, 'Motorola'], [/nokia|hmd global/i, 'Nokia'], [/^lge?\b/i, 'LG'], [/^htc\b/i, 'HTC'], [/hewlett|^hp\b/i, 'HP'], [/blackberry|research in motion/i, 'BlackBerry'], [/gopro/i, 'GoPro'],
  [/^dji\b/i, 'DJI'], [/casio/i, 'Casio'], [/epson/i, 'Epson'], [/microsoft/i, 'Microsoft'], [/asus/i, 'Asus'], [/sigma/i, 'Sigma'], [/hasselblad/i, 'Hasselblad']];
const brandMemo = new Map();
function brandOf(it) {
  const c = camOf(it); if (!c) return '';
  let b = brandMemo.get(c);
  if (b == null) {
    const k = BRANDS.find(([re]) => re.test(c)), w = c.split(/[\s,]+/)[0];
    brandMemo.set(c, b = k ? k[1] : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  }
  return b;
}
// Two photos of the same instant taken with two cameras: shift every photo of one camera so its clock matches the other.
const camOf = (it) => (it.meta && it.meta.camera) || '';
const camLabel = (c) => c || 'appareil inconnu';
function cameraSyncBlock(items) {
  if (items.length !== 2) return null;
  const [a, b] = items;
  if (!dtParts(cur(a, 'date')) || !dtParts(cur(b, 'date')) || camOf(a) === camOf(b)) return null;
  let ref = a;
  const body = h('div', {});
  const draw = () => {
    const other = ref === a ? b : a;
    const delta = dtMs(cur(ref, 'date')) - dtMs(cur(other, 'date'));
    const victims = state.items.filter(it => it.meta && camOf(it) === camOf(other) && dtParts(cur(it, 'date')));
    const refOff = cur(ref, 'offset');
    const zone = h('input', { type: 'checkbox' });
    const radio = (it) => {
      const r = h('input', { type: 'radio', name: 'camref' }); r.checked = it === ref;
      r.onchange = () => { ref = it; draw(); };
      return h('label', { class: 'radio' }, r, h('span', {}, h('b', {}, camLabel(camOf(it))), ` — ${it.name}, ${fmtDate(cur(it, 'date'))}`));
    };
    body.replaceChildren(
      h('div', { class: 'small' }, 'Ces deux photos ont été prises au même moment avec deux appareils ? L\'heure juste est celle de :'),
      radio(a), radio(b),
      delta === 0 ? h('div', { class: 'small muted' }, 'Les deux photos sont déjà à la même heure.') : h('div', {},
        h('div', { class: 'small' }, `${victims.length > 1 ? `Décaler les ${victims.length} photos du dossier prises` : 'Décaler la seule photo du dossier prise'} avec « ${camLabel(camOf(other))} » de ${fmtDelta(delta)}.`),
        refOff && refOff !== cur(other, 'offset') ? h('label', { class: 'row small' }, zone, `Leur donner aussi le fuseau horaire ${refOff}`) : null,
        h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => {
          for (const it of victims) {
            setEdit(it, 'date', msToDt(dtMs(cur(it, 'date')) + delta));
            if (zone.checked) setEdit(it, 'offset', refOff);
          }
          afterEdit(victims);
          toast(`${plural(victims.length, 'photo')} de « ${camLabel(camOf(other))} » décalée${victims.length > 1 ? 's' : ''} de ${fmtDelta(delta)}.`, 'ok');
        } }, 'Recaler cet appareil'))));
  };
  draw();
  return h('div', { class: 'subblock' }, h('div', { class: 'sublabel' }, 'Recaler l\'heure d\'un appareil'), body);
}
function fmtDelta(ms) {
  const s = Math.round(Math.abs(ms) / 1000), sign = ms < 0 ? '−' : '+';
  const d = Math.floor(s / 86400), hh = Math.floor(s / 3600) % 24, mi = Math.floor(s / 60) % 60, ss = s % 60;
  return sign + [d ? `${d} j` : '', hh ? `${hh} h` : '', mi ? `${mi} min` : '', ss ? `${ss} s` : ''].filter(Boolean).join(' ');
}
function multi(items) { return items.length > 1; }
let lastDateMode = 'all';

// --- Time zone
// Zones are shown with their place, their winter and summer offsets and their French name, so that the
// change of time is visible. An IANA zone gives each photo the offset in force on its own date.
const ZONE_NAMES = {
  'Europe/Paris': 'Paris (France)', 'America/New_York': 'New York, Washington (États-Unis, Est)',
  'America/Martinique': 'Martinique', 'America/Guadeloupe': 'Guadeloupe', 'America/Cayenne': 'Cayenne (Guyane)',
  'America/Port-au-Prince': 'Port-au-Prince (Haïti)', 'America/Santiago': 'Santiago (Chili)',
  'America/Mexico_City': 'Mexico (Mexique)', 'America/Bogota': 'Bogota (Colombie)', 'America/Sao_Paulo': 'São Paulo (Brésil)',
  'Indian/Reunion': 'La Réunion', 'Pacific/Tahiti': 'Tahiti (Polynésie française)', 'Pacific/Noumea': 'Nouméa (Nouvelle-Calédonie)',
  'Europe/London': 'Londres (Royaume-Uni)', 'UTC': 'UTC (temps universel)',
};
const ZONE_REGIONS = { Africa: 'Afrique', America: 'Amériques', Antarctica: 'Antarctique', Arctic: 'Arctique', Asia: 'Asie',
  Atlantic: 'Océan Atlantique', Australia: 'Australie', Europe: 'Europe', Indian: 'Océan Indien', Pacific: 'Océan Pacifique' };
// -300 -> "UTC−5", 330 -> "UTC+5:30"
function fmtOff(min) {
  if (min == null) return '—';
  const a = Math.abs(min), hh = Math.floor(a / 60), mm = a % 60;
  return `UTC${min < 0 ? '−' : '+'}${hh}${mm ? ':' + pad(mm) : ''}`;
}
function zoneCity(z) {
  if (ZONE_NAMES[z]) return ZONE_NAMES[z];
  if (z.startsWith('fixed:')) return 'Décalage fixe';
  const p = z.split('/'), city = p[p.length - 1].replace(/_/g, ' ');
  return p.length > 2 ? `${city} (${p[1].replace(/_/g, ' ')})` : city;
}
// { std, dst, generic }: winter (standard) and summer offsets of `zone` in `year`, French generic name.
const zoneInfoCache = new Map();
function zoneInfo(z, year = new Date().getFullYear()) {
  const k = z + '|' + year;
  let i = zoneInfoCache.get(k); if (i) return i;
  if (z.startsWith('fixed:')) { const o = offsetToMin(z.slice(6)); i = { std: o, dst: o, generic: '' }; }
  else {
    const a = zoneOffsetIntl(z, Date.UTC(year, 0, 15, 12)), b = zoneOffsetIntl(z, Date.UTC(year, 6, 15, 12));
    let generic = '';
    try {
      generic = new Intl.DateTimeFormat('fr-FR', { timeZone: z, timeZoneName: 'longGeneric' })
        .formatToParts(new Date(Date.UTC(year, 0, 15))).find(x => x.type === 'timeZoneName')?.value || '';
    } catch { generic = ''; }
    if (/^(UTC|GMT|TU)\b/.test(generic) || /\d/.test(generic)) generic = '';
    i = { std: Math.min(a, b), dst: Math.max(a, b), generic };
  }
  zoneInfoCache.set(k, i);
  return i;
}
function zoneOffsText(z) {
  const i = zoneInfo(z);
  return i.std === i.dst ? `${fmtOff(i.std)} toute l'année` : `${fmtOff(i.std)} en hiver, ${fmtOff(i.dst)} en été`;
}
function zoneLabel(z) {
  if (z.startsWith('fixed:')) return `${fmtOff(offsetToMin(z.slice(6)))} fixe (jamais d'heure d'été)`;
  const i = zoneInfo(z);
  return `${zoneCity(z)} — ${zoneOffsText(z)}${i.generic && !ZONE_NAMES[z] ? ' · ' + i.generic : ''}`;
}
// "heure d'été" / "heure d'hiver" for an offset of `zone` in a given year ('' when the zone has no change of time).
function seasonOf(z, offMin, year) {
  const i = zoneInfo(z, year);
  if (i.std === i.dst) return '';
  return offMin === i.dst ? 'heure d\'été' : offMin === i.std ? 'heure d\'hiver' : '';
}
// Options of a time zone list: built once (about 600), then copied, since the panel is redrawn after every change.
let zoneOptsTpl = null;
const ZONE_NONE = '— Choisir un fuseau —';
function zoneOptions() {
  if (!zoneOptsTpl) {
    const opt = (z) => h('option', { value: z }, zoneLabel(z));
    let all = [];
    try { all = Intl.supportedValuesOf('timeZone'); } catch { all = []; }
    const groups = new Map();
    for (const z of all) {
      if (FAVORITE_ZONES.includes(z)) continue;
      const r = ZONE_REGIONS[z.split('/')[0]] || 'Autres';
      addTo(groups, r, [z, zoneLabel(z)]);
    }
    const fixed = [];
    for (let m = -12 * 60; m <= 14 * 60; m += 30) fixed.push(opt('fixed:' + minToOffset(m)));
    for (const m of [345, 525, 765, -570]) fixed.push(opt('fixed:' + minToOffset(m)));
    zoneOptsTpl = document.createDocumentFragment();
    zoneOptsTpl.append(h('option', { value: '' }, ZONE_NONE),
      h('optgroup', { label: 'Fréquents' }, FAVORITE_ZONES.map(opt)),
      ...[...groups].sort((a, b) => byFr(a[0], b[0]))
        .map(([r, list]) => h('optgroup', { label: r }, list.sort((a, b) => byFr(a[1], b[1])).map(([z, l]) => h('option', { value: z }, l)))),
      h('optgroup', { label: 'Décalage fixe (aucun changement d\'heure été / hiver)' }, fixed));
  }
  return zoneOptsTpl.cloneNode(true);
}
// A time zone list holding only its chosen zone until it is touched or the device is idle: the ~600 options of
// each list made the panel slow to draw at every tap on a photo.
function zoneSelect(z) {
  const select = h('select', { class: 'grow' }, h('option', { value: '' }, ZONE_NONE));
  setZone(select, z);
  let full = false;
  const fill = () => {
    if (full || !select.isConnected) return;
    full = true;
    const v = select.value, all = zoneOptions();
    all.querySelector('option[value=""]').remove();
    for (const o of [...select.children]) if (o.tagName === 'OPTION' && o.value !== '') o.remove(); // optgroups stay (GPS zones)
    select.append(all); setZone(select, v);
  };
  for (const ev of ['pointerdown', 'mousedown', 'focus', 'keydown']) select.addEventListener(ev, fill);
  setTimeout(() => (window.requestIdleCallback || setTimeout)(fill, { timeout: 1500 }), 0);
  return select;
}
let lastZone = '', lastSrcZone = '';
let zonePick = null; // { sel, z }: zone picked in the list for these photos, kept when the panel is redrawn
function setZone(select, z) {
  if (!z) { select.value = ''; return; }
  select.value = z;
  if (select.value !== z) { select.append(h('option', { value: z }, zoneLabel(z))); select.value = z; }
}

// Time zone of a photo's GPS position (nearest city of ExifTool's database), cached by position (~1 km).
const gpsZoneCache = new Map();
const gpsKeys = new WeakMap(); // position → its key (a position is replaced, never changed)
const gpsKey = (g) => { let k = gpsKeys.get(g); if (!k) gpsKeys.set(g, k = `${g.lat.toFixed(2)},${g.lon.toFixed(2)}`); return k; };
function gpsZoneOf(it) { const g = cur(it, 'gps'); return g ? gpsZoneCache.get(gpsKey(g)) : undefined; }
// (kv geoCells: the offline search of tens of thousands of positions is done once, at night on the phone)
let geoP = null;
const geoLoad = () => geoP || (geoP = idbGet('geoCells').then(o => { for (const [k, v] of Object.entries(o || {})) if (!gpsZoneCache.has(k)) gpsZoneCache.set(k, v); }));
async function loadGpsZones(items) {
  await geoLoad();
  const need = [...new Set(items.map(it => cur(it, 'gps')).filter(Boolean).map(gpsKey))].filter(k => !gpsZoneCache.has(k));
  if (!need.length) return;
  await startEngines();
  const res = await et.call({ type: 'geoZones', points: need.map(k => k.split(',').map(Number)) });
  need.forEach((k, i) => gpsZoneCache.set(k, (res && res[i]) || null));
  idbSet('geoCells', Object.fromEntries(gpsZoneCache));
}

// What applying zone `z` would give a photo: { date, offset } (null without a date or source zone).
function zoneResult(it, z, convert, srcZone) {
  const pp = dtParts(cur(it, 'date')); if (!pp) return null;
  const local = partsToMs(pp);
  if (!convert) return { date: cur(it, 'date'), offset: minToOffset(zoneOffsetForLocal(z, local)) };
  let fromMin = offsetToMin(cur(it, 'offset'));
  if (fromMin == null) { if (!srcZone) return null; fromMin = zoneOffsetForLocal(srcZone, local); }
  const instant = local - fromMin * 60000;
  const toMin = zoneOffsetAtInstant(z, instant);
  return { date: msToDt(instant + toMin * 60000), offset: minToOffset(toMin) };
}
const yearOf = (dt) => (dtParts(dt) || [new Date().getFullYear()])[0];
// "UTC+2 (heure d'été)" for a zone and a result
function offSeason(z, off, dt) { const m = offsetToMin(off), s = seasonOf(z, m, yearOf(dt)); return fmtOff(m) + (s ? ` (${s})` : ''); }
// "3 photos en UTC+2 (heure d'été), 2 en UTC+1 (heure d'hiver)"
function offCounts(z, results) {
  const m = new Map();
  for (const r of results) tally(m, offSeason(z, r.offset, r.date));
  const parts = [...m].map(([k, n], i) => i === 0 ? `${plural(n, 'photo')} en ${k}` : `${n} en ${k}`);
  return parts.join(', ');
}

function sectionZone(items) {
  const c = common(items, 'offset');
  const utcOnly = items.filter(it => it.meta && it.meta.utcOnly && !('date' in it.edits) && !cur(it, 'offset')).length;
  // Current offset, with the frequent zones that use it on the photo's date
  let curTxt = c.same ? (c.value ? fmtOff(offsetToMin(c.value)) : 'aucun fuseau enregistré') : 'différents selon les photos';
  let curHint = '';
  if (c.same && c.value) {
    const it = items.find(i => dtParts(cur(i, 'date')));
    if (it) {
      const local = dtMs(cur(it, 'date')), off = offsetToMin(c.value);
      const m = FAVORITE_ZONES.filter(z => z !== 'UTC' && zoneOffsetForLocal(z, local) === off).slice(0, 3)
        .map(z => { const s = seasonOf(z, off, yearOf(cur(it, 'date'))); return zoneCity(z).replace(/ \(.*\)$/, '') + (s ? ` en ${s}` : ''); });
      if (m.length) curHint = ` — comme ${m.join(', ')}`;
    }
  }
  const zone = zoneSelect(lastZone), src = zoneSelect(lastSrcZone || LOCAL_ZONE);
  const keep = h('input', { type: 'radio', name: 'tzmode', value: 'keep', checked: true });
  const conv = h('input', { type: 'radio', name: 'tzmode', value: 'conv' });
  const srcRow = h('div', { class: 'row sub hidden' }, h('span', { class: 'lbl' }, 'Si une photo n\'a pas de fuseau, heure d\'origine en'), src);
  const prev = h('div', { class: 'small tzprev' });
  const updPrev = () => {
    srcRow.classList.toggle('hidden', !conv.checked);
    const z = zone.value; prev.textContent = '';
    if (!z) return;
    const rs = items.map(it => [it, zoneResult(it, z, conv.checked, src.value)]).filter(x => x[1]);
    if (!rs.length) { prev.textContent = 'Aucune photo datée : renseignez d\'abord la date.'; return; }
    if (rs.length === 1 && items.length === 1) {
      const [it, r] = rs[0];
      prev.append('Résultat : ', h('b', {}, `${fmtDate(r.date)} ${offSeason(z, r.offset, r.date)}`),
        conv.checked ? ` (avant : ${fmtDate(cur(it, 'date'))} ${cur(it, 'offset') ? fmtOff(offsetToMin(cur(it, 'offset'))) : 'sans fuseau'})` : ' — heure inchangée');
    } else {
      prev.append('Résultat : ', h('b', {}, offCounts(z, rs.map(x => x[1]))), conv.checked ? ' — heures recalculées' : ' — heures inchangées');
      if (rs.length < items.length) prev.append(` ; ${items.length - rs.length} sans date ignorée(s)`);
    }
  };
  const selKey = items.map(it => it.id).join(',');
  zone.onchange = () => { lastZone = zone.value; zonePick = { sel: selKey, z: zone.value }; updPrev(); };
  src.addEventListener('change', () => { lastSrcZone = src.value; });
  src.onchange = updPrev; keep.onchange = conv.onchange = updPrev;
  const apply = () => {
    const z = zone.value; if (!z) return toast('Choisissez un fuseau.', 'error');
    lastZone = z; lastSrcZone = src.value;
    let skipped = 0;
    for (const it of items) {
      const r = zoneResult(it, z, conv.checked, src.value);
      if (!r) { skipped++; continue; }
      if (conv.checked) setEdit(it, 'date', r.date);
      setEdit(it, 'offset', r.offset);
    }
    if (skipped) toast(`${skipped} photo(s) sans date ignorée(s) : renseignez d'abord la date.`);
    afterEdit(items);
  };

  // Proposal from the GPS position and the shooting date, at the top of the section
  const sugg = h('div', { class: 'tzsugg hidden' });
  const withGps = items.filter(it => cur(it, 'gps'));
  const fillSugg = () => {
    sugg.textContent = '';
    const groups = new Map(); let noZone = 0;
    for (const it of withGps) {
      const g = gpsZoneOf(it);
      if (!g) { noZone++; continue; }
      if (!groups.has(g.zone)) groups.set(g.zone, { g, items: [] });
      groups.get(g.zone).items.push(it);
    }
    if (!groups.size) { sugg.classList.add('hidden'); return; }
    sugg.classList.remove('hidden');
    let todo = 0;
    const lines = [...groups.values()].map(({ g, items: its }) => {
      const rs = its.map(it => zoneResult(it, g.zone, false)).filter(Boolean);
      const done = its.filter((it, i) => { const r = zoneResult(it, g.zone, false); return r && cur(it, 'offset') === r.offset; }).length;
      todo += rs.length - done;
      const place = [g.city, g.country].filter(Boolean).join(', ');
      return h('div', { class: 'tzline' },
        h('b', {}, place || zoneCity(g.zone)), ' ', h('span', { class: 'muted' }, `(${g.zone.replace(/_/g, ' ')})`), h('br'),
        rs.length ? (its.length === 1 && items.length === 1 ? offSeason(g.zone, rs[0].offset, rs[0].date) + ' à la date de la photo' : offCounts(g.zone, rs))
          : 'photo(s) sans date', done && done === rs.length ? h('span', { class: 'ok' }, ' ✓ déjà enregistré') : null);
    });
    const use = () => {
      let n = 0;
      for (const it of withGps) {
        const g = gpsZoneOf(it); const r = g && zoneResult(it, g.zone, false);
        if (r) { setEdit(it, 'offset', r.offset); n++; }
      }
      if (groups.size === 1) lastZone = [...groups.keys()][0];
      if (!n) toast('Aucune photo datée : renseignez d\'abord la date.', 'error');
      afterEdit(items);
    };
    const without = items.length - withGps.length + noZone;
    sugg.append(...[h('div', { class: 'tzhead' }, 'Proposé d\'après le GPS et la date de prise de vue'), ...lines,
      todo ? h('div', { class: 'row wrap' }, h('button', { onclick: use, title: 'Enregistre le décalage du lieu de chaque photo, à sa date (heure d\'été ou d\'hiver) ; l\'heure affichée ne change pas' },
        groups.size > 1 ? 'Utiliser le fuseau du lieu de chaque photo' : (items.length > 1 ? 'Utiliser ce fuseau pour ces photos' : 'Utiliser ce fuseau'))) : null,
      without ? h('div', { class: 'small muted' }, `${plural(without, 'photo')} sans position GPS : choisissez le fuseau ci-dessous.`) : null].filter(Boolean));
    // Also offered first in the list, and chosen when the selection has a single place zone
    const gz = [...groups.keys()];
    zone.prepend(h('optgroup', { label: 'D\'après le GPS des photos' }, gz.map(z => h('option', { value: z }, zoneLabel(z)))));
    zone.prepend(zone.querySelector('option[value=""]'));
    if (zonePick && zonePick.sel === selKey) setZone(zone, zonePick.z);
    else if (gz.length === 1) { zone.value = gz[0]; lastZone = gz[0]; } else setZone(zone, lastZone);
    updPrev();
  };
  if (withGps.length) {
    if (withGps.every(it => gpsZoneCache.has(gpsKey(cur(it, 'gps'))))) fillSugg();
    else {
      sugg.classList.remove('hidden'); sugg.textContent = 'Recherche du fuseau d\'après le GPS…';
      loadGpsZones(withGps).then(() => whenListClosed(() => { if (sugg.isConnected) fillSugg(); }))
        .catch(() => { if (sugg.isConnected) sugg.classList.add('hidden'); });
    }
  }
  updPrev();
  return section('Fuseau horaire',
    sugg,
    h('div', { class: 'small' }, 'Actuel : ', h('b', {}, curTxt), curHint),
    h('div', { class: 'row' }, zone),
    h('label', { class: 'radio' }, keep, ' L\'heure affichée est la bonne heure locale : enregistrer seulement le fuseau'),
    h('label', { class: 'radio' }, conv, ' Garder le même instant et recalculer l\'heure locale dans ce fuseau'),
    srcRow, prev,
    h('div', { class: 'row' }, h('button', { onclick: apply }, 'Appliquer le fuseau')),
    utcOnly ? h('div', { class: 'small multi' }, `${utcOnly > 1 ? `${utcOnly} vidéos n'ont` : 'Cette vidéo n\'a'} pas de fuseau : l'heure affichée est l'heure UTC du fichier convertie dans le fuseau de cet ordinateur (${LOCAL_ZONE.replace(/_/g, ' ')}). Si la vidéo a été tournée ailleurs, choisissez le fuseau du lieu avec « Garder le même instant ».`) : null,
    h('div', { class: 'small muted' }, 'Heure d\'été automatique avec un lieu de la liste.'));
}

// --- Title & caption
function sectionText(items) {
  const title = fillField(h('input', { type: 'text' }), 'Titre', fileValues(items, it => cur(it, 'title')));
  const desc = fillField(h('textarea', { rows: 3 }), 'Légende / description', fileValues(items, it => cur(it, 'desc')));
  title.addEventListener('change', () => { for (const it of items) setEdit(it, 'title', title.value.trim()); afterEdit(items); });
  desc.addEventListener('change', () => { for (const it of items) setEdit(it, 'desc', desc.value.trim()); afterEdit(items); });
  return section('Titre et légende', h('label', { class: 'fl' }, 'Titre', title), h('label', { class: 'fl' }, 'Légende', desc),
    ratingRow(items));
}

// Rating: 1 to 5 stars; touching the current rating again removes it.
function ratingRow(items) {
  const c = common(items, 'rating'), n = c.same ? (c.value || 0) : 0;
  const pick = (k) => { const v = c.same && n === k ? 0 : k; for (const it of items) setEdit(it, 'rating', v); afterEdit(items); };
  const stars = [1, 2, 3, 4, 5].map(k => h('button', { type: 'button', class: 'star' + (k <= n ? ' on' : ''),
    title: k + (k > 1 ? ' étoiles' : ' étoile'), 'aria-label': k + (k > 1 ? ' étoiles' : ' étoile'), onclick: () => pick(k) }, k <= n ? '★' : '☆'));
  const clear = n || !c.same ? h('button', { type: 'button', class: 'text', onclick: () => { for (const it of items) setEdit(it, 'rating', 0); afterEdit(items); } }, 'Effacer') : null;
  return h('div', { class: 'fl' }, 'Note', h('div', { class: 'stars' }, ...stars, clear, multiNote(c)));
}

// --- Author & copyright
const splitAuthors = (s) => [...new Set(String(s || '').split(';').map(x => x.trim()).filter(Boolean))];
function sectionAuthor(items) {
  const author = fillField(h('input', { type: 'text', list: 'dl-authors' }), 'Auteur', fileValues(items, it => (cur(it, 'author') || []).join('; ')));
  const rights = fillField(h('input', { type: 'text' }), 'Copyright', fileValues(items, it => cur(it, 'rights')));
  const known = new Set([...state.knownAuthors, ...libKeys(lib(), 'authors')]); const last = lsGet('pm.lastAuthor', ''); if (last) known.add(last);
  const dl = h('datalist', { id: 'dl-authors' }, [...known].sort(byFr).map(a => h('option', { value: a })));
  const setAuthor = (v) => {
    const names = splitAuthors(v);
    for (const it of items) setEdit(it, 'author', names);
    names.forEach(n => addKnownAuthor(n)); if (names.length) lsSet('pm.lastAuthor', names.join('; '));
    afterEdit(items);
  };
  const setRights = (v) => { for (const it of items) setEdit(it, 'rights', v.trim()); afterEdit(items); };
  author.addEventListener('change', () => setAuthor(author.value));
  rights.addEventListener('change', () => setRights(rights.value));
  const autoRights = () => {
    for (const it of items) {
      const names = cur(it, 'author') || [];
      if (names.length) setEdit(it, 'rights', `© ${yearOf(cur(it, 'date'))} ${names.join(', ')}`);
    }
    afterEdit(items);
  };
  const anyAuthor = items.some(it => (cur(it, 'author') || []).length), anyRights = items.some(it => cur(it, 'rights'));
  return section('Auteur et droits',
    h('label', { class: 'fl' }, 'Auteur', author), dl,
    h('label', { class: 'fl' }, 'Droits d\'auteur (copyright)', rights),
    h('div', { class: 'row wrap' },
      anyAuthor ? h('button', { class: 'ghost', onclick: autoRights, title: 'Pour chaque photo : © année de prise de vue + auteur' }, '© année + auteur') : null,
      anyAuthor ? h('button', { class: 'ghost danger', onclick: () => setAuthor('') }, 'Effacer l\'auteur') : null,
      anyRights ? h('button', { class: 'ghost danger', onclick: () => setRights('') }, 'Effacer le copyright') : null),
    h('div', { class: 'small muted' }, 'Plusieurs auteurs : séparer par « ; ».'));
}

// --- Keywords
function sectionTags(items) {
  const counts = new Map();
  for (const it of items) for (const t of (cur(it, 'tags') || [])) tally(counts, t);
  const chips = h('div', { class: 'chips' });
  const sorted = [...counts.entries()].sort((a, b) => byFr(a[0], b[0]));
  for (const [t, n] of sorted) {
    const partial = n < items.length;
    chips.append(h('span', { class: 'chip' + (partial ? ' partial' : ''), title: partial ? `Présent sur ${n} photo(s) sur ${items.length} — cliquer pour l'ajouter à toutes` : t,
      onclick: partial ? () => addTags(items, [t]) : null },
      t.includes('/') ? h('span', { class: 'par' }, t.slice(0, t.lastIndexOf('/') + 1)) : null, t.split('/').pop(),
      partial ? h('span', { class: 'cnt' }, ` ${n}/${items.length}`) : null,
      h('button', { class: 'x', title: 'Retirer', onclick: (e) => { e.stopPropagation(); removeTag(items, t); } }, '×')));
  }
  if (!sorted.length) chips.append(h('span', { class: 'muted small' }, 'Aucun mot-clé'));
  const dl = tagList('dl-tags');
  const input = h('input', { type: 'text', list: 'dl-tags', placeholder: 'Mot-clé', class: 'grow' });
  const add = () => {
    const tags = input.value.split(';').map(s => s.split('/').map(x => x.trim()).filter(Boolean).join('/')).filter(Boolean);
    if (!tags.length) return;
    const typing = document.activeElement === input; addTags(items, tags); input.value = '';
    setTimeout(() => refocus($('section.tags input', editHost()), typing), 0);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  const sec = section('Mots-clés', chips, h('div', { class: 'row one' }, input, h('button', { onclick: add }, 'Ajouter'),
      h('button', { class: 'ghost pickbtn', title: 'Choisir dans la liste des mots-clés (touche L)', 'aria-label': 'Choisir dans la liste', onclick: () => openTagPicker(items, input.value.trim()) }, icon('list'))), dl, tagProposals(items),
    h('div', { class: 'small muted' }, 'Hiérarchie : « / ». Plusieurs mots-clés : « ; ».'));
  sec.classList.add('tags');
  return sec;
}
// Proposal: keywords of the other photos taken at the same place or on the same day as the selected ones; a tap adds one to
// the photos concerned. Never applied alone. Each keyword has the reach of what it names: a country, a region, a city
// (the value of that field on the photo that carries it, or the keyword linked to it) goes to the photos of that country,
// region, city; everything else (restaurant, home, « Chat »…) to those of the same precise place: same name, the radius
// of the known place, else TAG_NEAR. → [{ t, f: PLACE_F | 'day', n, items }], precise first, most frequent first
const TAG_PROPS = 6, TAG_WIDE = 3, TAG_NEAR = 0.2; // keywords shown per line (country, region, city: fewer); km
const TAG_SCALES = { sublocation: 'Lieu précis', city: 'Ville', state: 'Région', country: 'Pays', day: 'Même jour' };
let tagPropMemo = null;
function proposedTags(items) {
  const k = [dataVer, libRev, gpsZoneCache.size, state.items.length, items.map(i => i.id).join()].join('|');
  if (tagPropMemo && tagPropMemo.k === k) return tagPropMemo.list;
  const own = new Set(items.map(i => i.id)), days = new Map(), spots = [], at = Object.fromEntries(PLACE_F.map(f => [f, new Map()])), habits = new Map(), where = new Map(), sigs = new Map();
  // Names of the place of a photo, those of its position when the fields are empty; one object per place
  const placeSig = (it) => {
    const pl = cur(it, 'place') || {}, z = pl.city && pl.state && pl.country ? null : gpsZoneOf(it), key = [pl.sublocation, pl.city, pl.state, pl.country, z ? gpsKey(cur(it, 'gps')) : ''].join('\n');
    let s = sigs.get(key);
    if (!s) {
      const n = (z && namesOf(z)) || {}, v = { sublocation: pl.sublocation, country: pl.country || n.country, city: pl.city || n.city, state: pl.state || (!pl.city || !n.city || fold(pl.city) === fold(n.city) ? n.state : '') };
      const land = fold(v.country || ''), id = { country: land, state: v.state ? fold(v.state) + '|' + land : '', city: v.city ? fold(v.city) + '|' + land : '', sublocation: v.sublocation ? fold(v.sublocation) + '|' + fold(v.city || '') : '' };
      sigs.set(key, s = { v, id, of: new Map() });
    }
    return s;
  };
  // What a keyword names on a photo of that place: a field, or '' (not a place)
  const names = (s, t) => {
    let f = s.of.get(t);
    if (f === undefined) {
      const w = nameWords(leafOf(t)).join(' ');
      f = ['country', 'state', 'city', 'sublocation'].find(x => s.v[x] && ((linkOf(x, s.v[x]) || {}).tag === t || nameWords(s.v[x]).join(' ') === w)) || ''; s.of.set(t, f);
    }
    return f;
  };
  for (const it of items) {
    const d = (cur(it, 'date') || '').slice(0, 10), s = placeSig(it), g = cur(it, 'gps'), p = g && habitOf(g);
    where.set(it, s); if (d) addTo(days, d, it); if (p) addTo(habits, p, it);
    for (const f of PLACE_F) if (s.id[f]) addTo(at[f], s.id[f], it);
    if (g && spots.length < 60) spots.push([g, it]);
  }
  const by = new Map(), none = [];
  for (const ref of state.items) {
    if (own.has(ref.id) || !ref.meta || !(cur(ref, 'tags') || []).length) continue;
    const day = days.get((cur(ref, 'date') || '').slice(0, 10)) || none, g = spots.length ? cur(ref, 'gps') : null, s = placeSig(ref);
    const near = new Set(at.sublocation.get(s.id.sublocation) || none), p = g && habits.size && habitOf(g);
    if (p) for (const it of habits.get(p) || none) near.add(it);
    if (g) for (const [q, it] of spots) if (Math.abs(q.lat - g.lat) < 0.01 && kmBetween(q, g) <= TAG_NEAR) near.add(it);
    if (!day.length && !near.size && !(s.id.country && at.country.has(s.id.country))) continue;
    for (const t of keywordsOf(ref)) {
      const f = names(s, t), wide = f && f !== 'sublocation';
      const l = wide ? at[f].get(s.id[f]) || none : near;
      // The day does not carry the name of a place to photos known to be elsewhere
      const that = f ? day.filter(it => !where.get(it).id[f] || where.get(it).id[f] === s.id[f]) : day;
      const n = l.length ?? l.size; if (!n && !that.length) continue;
      let e = by.get(t); if (!e) by.set(t, e = { t, f: '', n: 0, items: new Set() });
      e.n++; if (n && (!e.f || !wide)) e.f = wide ? f : 'sublocation';
      for (const it of l) e.items.add(it); for (const it of that) e.items.add(it);
    }
  }
  const all = [...by.values()].map(e => ({ ...e, f: e.f || 'day', items: [...e.items].filter(it => !(cur(it, 'tags') || []).includes(e.t)) }))
    .filter(e => e.items.length).sort((a, b) => b.n - a.n || NAME_ORDER.compare(a.t, b.t));
  const list = Object.keys(TAG_SCALES).flatMap(f => all.filter(e => e.f === f).slice(0, ['city', 'state', 'country'].includes(f) ? TAG_WIDE : TAG_PROPS));
  tagPropMemo = { k, list };
  return list;
}
const TAG_WHY = { sublocation: 'au même endroit', city: 'dans la même ville', state: 'dans la même région', country: 'dans le même pays', day: 'le même jour' };
function tagProposals(items) {
  const box = h('div', { class: 'tagprops' }), draw = () => box.replaceChildren(...tagPropRows(items)), known = gpsZoneCache.size; draw();
  // Names of the positions (city, region, country), read once
  const need = items.filter(it => cur(it, 'gps') && !gpsZoneOf(it)); if (need.length) loadGpsZones(need).then(() => { if (box.isConnected && gpsZoneCache.size !== known) draw(); }).catch(e => console.warn('zones', e));
  return box;
}
function tagPropRows(items) {
  const list = proposedTags(items.filter(it => it.meta)); if (!list.length) return [];
  return [ h('div', { class: 'small muted' }, 'Proposés'),
    ...Object.entries(TAG_SCALES).map(([f, label]) => { const l = list.filter(e => e.f === f); return !l.length ? null : h('div', { class: 'tagscale', 'data-f': f }, h('span', { class: 'small muted' }, label), h('div', { class: 'fchips' }, ...l.map(e => h('button', { class: 'fchip', 'data-k': e.t, title: `${e.t} — ${plural(e.n, 'photo')} ${TAG_WHY[f]}`,
      onclick: () => addTags(e.items, [e.t]) }, icon('plus'), h('span', {}, leafOf(e.t)), items.length > 1 ? h('span', { class: 'cnt' }, String(e.items.length)) : null)))); })].filter(Boolean);
}
function addTags(items, tags) {
  for (const it of items) {
    const list = [...(cur(it, 'tags') || [])];
    for (const t of tags) if (!list.includes(t)) list.push(t);
    setEdit(it, 'tags', list);
  }
  tags.forEach(t => addKnownTag(t));
  lastTags = [...tags];
  afterEdit(items);
}
function removeTag(items, t) {
  for (const it of items) setEdit(it, 'tags', (cur(it, 'tags') || []).filter(x => x !== t));
  afterEdit(items);
}

// --- Keyword picker (#tagpickdlg): every known keyword (library, folder, selection) as a collapsible tree with
// check boxes. A box is ticked when every selected photo has the keyword, mixed when some have it. Ticks are
// staged in `want` and applied together by « Appliquer » (pending edits, like typed keywords). Folded state: pm.pickOpen.
let pickOpen = null;
const mots = (n) => n === 1 ? '1 mot-clé' : `${n} mots-clés`;
// text: name typed in the panel, to be put in the tree
function openTagPicker(items = sel(), text = '') {
  if (!items.length) return toast('Sélectionnez d\'abord des photos.');
  if (!pickOpen) pickOpen = new Set(lsJson('pm.pickOpen', []));
  const savePickOpen = () => lsSet('pm.pickOpen', JSON.stringify([...pickOpen]));
  const N = items.length, has = new Map(); // keyword -> number of selected photos carrying it
  for (const it of items) for (const t of cur(it, 'tags') || []) tally(has, t);
  const paths = new Set(allKnownTags());
  const addPath = (t) => addLevels(paths, t), openTo = (t) => addLevels(pickOpen, t, false);
  for (const t of has.keys()) { addPath(t); openTo(t); } // the selection's keywords are visible at once
  const want = new Map(); // keyword -> true (add to every photo) | false (remove from every photo)
  let at = '', before = null, fresh = '', done = false; // at: keyword touched last, parent of the one added; before: its tick before that touch
  const look = (t) => want.has(t) ? (want.get(t) ? 'on' : 'off') : (has.get(t) || 0) === N ? 'on' : has.get(t) ? 'mixed' : 'off';
  // all: on → off → on · none: off → on → off · some: mixed → on → off → mixed
  const cycle = (t) => {
    const n = has.get(t) || 0, w = want.get(t);
    if (w === undefined) want.set(t, n !== N);
    else if (w === true && n > 0 && n < N) want.set(t, false);
    else want.delete(t);
  };
  const apply = () => {
    done = true;
    const adds = [...want].filter(([, v]) => v).map(([t]) => t), dels = new Set([...want].filter(([, v]) => !v).map(([t]) => t));
    if (!adds.length && !dels.size) return;
    for (const it of items) {
      const list = (cur(it, 'tags') || []).filter(t => !dels.has(t));
      for (const t of adds) if (!list.includes(t)) list.push(t);
      setEdit(it, 'tags', list);
    }
    adds.forEach(t => addKnownTag(t)); if (adds.length) lastTags = adds;
    afterEdit(items);
    toast([adds.length ? `${mots(adds.length)} ajouté${adds.length > 1 ? 's' : ''}` : '', dels.size ? `${mots(dels.size)} retiré${dels.size > 1 ? 's' : ''}` : '']
      .filter(Boolean).join(', ') + ` (${plural(N, 'photo')})`);
  };
  const d = openSheet({ calm: true, cls: 'tagpick', id: 'tagpickdlg', onClose: () => {
    if (!done && want.size) askSheet('Appliquer les changements cochés ?', mots(want.size), { label: 'Appliquer' }, 'Ne pas appliquer').then(ok => { if (ok) apply(); });
  } });
  const treeBox = h('div', { class: 'picktree' });
  const okBtn = h('button', { onclick: () => { foot.make(); apply(); d.close(); } }, 'Appliquer');
  const boxes = new Map(); // keyword -> its check box, updated in place when ticked
  const show = (t) => {
    const st = look(t), b = boxes.get(t); if (!b) return;
    b.checked = st === 'on'; b.indeterminate = st === 'mixed';
    b.parentNode.classList.toggle('add', want.get(t) === true); b.parentNode.classList.toggle('del', want.get(t) === false);
  };
  const updateSum = () => {
    const l = (on) => [...want].filter(([, v]) => v === on).map(([t]) => t), a = l(true), r = l(false);
    foot.sum.textContent = want.size ? [a.length ? `${a.length} à ajouter : ${a.join(', ')}` : '', r.length ? `${r.length} à retirer : ${r.join(', ')}` : ''].filter(Boolean).join(' · ') : 'Aucun changement';
    foot.refresh(); okBtn.disabled = !want.size && !foot.paths.length;
  };
  const create = (p) => {
    const t = knownPath(paths, p);
    // The parent was touched to say where: its tick is as before
    if (at && t !== at && under(t, at) && before) { if (before.w === undefined) want.delete(at); else want.set(at, before.w); }
    before = null; fresh = t; addPath(t); openTo(t); savePickOpen();
    if ((has.get(t) || 0) === N) want.delete(t); else want.set(t, true);
  };
  const foldAll = treeFoldBtn(() => treeBranches(pathTree(paths)), pickOpen, () => { savePickOpen(); render(); });
  const render = () => {
    foldAll.refresh();
    const top = treeBox.scrollTop, q = foot.q;
    boxes.clear(); treeBox.textContent = '';
    const root = pathTree(paths), matches = treeMatcher(q);
    const draw = (m) => treeList(m, { matches, isOpen: (n) => !!q.trim() || pickOpen.has(n.path),
      onToggle: (n) => { flipIn(pickOpen, n.path); savePickOpen(); render(); },
      row: (n) => {
        const box = h('input', { type: 'checkbox', onchange: () => {
          if (at !== n.path || !before) before = { w: want.get(n.path) };
          at = n.path; cycle(at); show(at); for (const [p, b] of boxes) b.parentNode.classList.toggle('at', p === at); updateSum();
        } });
        boxes.set(n.path, box);
        const k = has.get(n.path) || 0;
        return [h('label', { class: 'lbl' + (n.path === at ? ' at' : '') + (n.path === fresh ? ' fresh' : ''), title: n.path }, box, h('span', { class: 'nm' }, leafOf(n.path)), k && k < N ? h('span', { class: 'cnt' }, `${k}/${N}`) : null)];
      } });
    found = root.size > 0 && [...root.values()].some(matches);
    if (found) treeBox.append(draw(root)); else treeBox.append(h('p', { class: 'intro' }, paths.size ? 'Aucun mot-clé ne correspond.' : 'Aucun mot-clé connu pour l\'instant.'));
    for (const p of boxes.keys()) show(p);
    treeBox.scrollTop = top;
  };
  let found = true;
  const foot = pickFoot(d, { find: 'Chercher un mot-clé', fold: foldAll, search: (typed) => { if (typed) treeBox.scrollTop = 0; if (!typed || !foot.adding) render(); updateSum(); },
    add: { label: 'Nouveau mot-clé', at: () => at, root: () => { at = ''; before = null; render(); updateSum(); }, clean: cleanPath, make: create, any: () => found },
    buttons: [h('button', { class: 'ghost', onclick: () => { done = true; d.close(); } }, 'Annuler'), okBtn] });
  d.append(sheetHead('Choisir des mots-clés', `Cochez pour ajouter, décochez pour retirer · ${plural(N, 'photo')}`), foot.sum, treeBox, foot.el);
  render(); updateSum(); savePickOpen();
  d.showModal();
  if (text) foot.set('add', text); else if (!isMobile()) foot.set('find');
  return d;
}

// --- Location
// Android hides the GPS position of photos handed to a browser. The Android app (android/, window.PhotosMetaApk)
// reads the originals when the user granted it access to photo locations (PhotosMetaApk.original).
const IS_ANDROID = /Android/i.test(navigator.userAgent);
const osHidesPosition = () => IS_ANDROID && !(window.PhotosMetaApk && window.PhotosMetaApk.original);
let map = null, mapPins = null, mapShown = '', tempMarker = null, mapTouched = false, mapRO = null;
const MAP_ZOOM = 16; // one photo: street level
function sectionPlace(items) {
  // Several photos: the name stays over each field (its text can be the values' count)
  const multi = items.length > 1;
  const NAMES = { lat: 'Latitude', lon: 'Longitude', alt: 'Altitude (m)', sublocation: 'Lieu précis', city: 'Ville', state: 'Région / État', country: 'Pays', countryCode: 'Code pays' };
  const named = (k, el) => multi ? h('label', { class: 'fl' + (k === 'sublocation' ? ' full' : '') }, NAMES[k], el) : el;
  const mk = (k, get, cls = '') => fillField(h('input', { type: 'text', class: cls }), NAMES[k], fileValues(items, get));
  const gpsOf = (k) => (it) => { const g = cur(it, 'gps'); return g ? g[k] : ''; };
  const lat = mk('lat', gpsOf('lat'), 'num'), lon = mk('lon', gpsOf('lon'), 'num'), alt = mk('alt', gpsOf('alt'), 'num');
  const fields = Object.fromEntries(Object.keys(EMPTY_PLACE).map(k => [k, mk(k, it => (cur(it, 'place') || {})[k])]));
  const gpsDirty = () => { lat.dataset.d = '1'; };
  // Different positions: latitude, longitude and altitude are taken together
  const firstAt = new Map(); // position → first photo that has it
  const spots = fileValues(items.filter(it => cur(it, 'gps')), it => { const k = JSON.stringify(cur(it, 'gps')); if (!firstAt.has(k)) firstAt.set(k, it); return k; });
  if (multi && spots.length && (spots.length > 1 || items.some(it => !cur(it, 'gps')))) {
    const offer = spots.map(x => {
      const g = JSON.parse(x.v), pl = cur(firstAt.get(x.v), 'place') || {};
      return { v: String(g.lat), n: x.n, text: [`${g.lat}, ${g.lon}`, pl.sublocation || pl.city].filter(Boolean).join(' · '),
        run: () => { lat.value = g.lat; lon.value = g.lon; alt.value = g.alt ?? ''; gpsDirty(); moveTemp(); } };
    });
    for (const el of [lat, lon]) { if (!el.value) el.placeholder = plural(spots.length, 'valeur'); attachSuggest(el, offer); }
  }
  for (const el of [lat, lon]) el.addEventListener('input', gpsDirty);
  alt.addEventListener('input', () => { alt.dataset.d = '1'; });
  for (const el of Object.values(fields)) el.addEventListener('input', () => { el.dataset.d = '1'; });
  suggestPlaces(fields, (k) => items.every(it => !(cur(it, 'place') || {})[k]), (k) => { fields[k].dataset.d = '1'; });
  lat.addEventListener('paste', (e) => {
    const t = (e.clipboardData || window.clipboardData).getData('text');
    const m = /(-?\d+(?:[.,]\d+)?)\s*[,; ]\s*(-?\d+(?:[.,]\d+)?)/.exec(t);
    if (m) { e.preventDefault(); lat.value = m[1].replace(',', '.'); lon.value = m[2].replace(',', '.'); gpsDirty(); moveTemp(); }
  });
  const readGps = () => {
    const la = parseFloat(String(lat.value).replace(',', '.')), lo = parseFloat(String(lon.value).replace(',', '.'));
    if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
    const al = String(alt.value).trim() === '' ? null : parseFloat(String(alt.value).replace(',', '.'));
    return { lat: round6(la), lon: round6(lo), alt: al != null && isFinite(al) ? al : null };
  };
  const moveTemp = () => { const gg = readGps(); if (gg && map) { setTemp(gg.lat, gg.lon); map.setView([gg.lat, gg.lon], Math.max(map.getZoom(), MAP_ZOOM), { animate: false }); } };
  lat.addEventListener('change', moveTemp); lon.addEventListener('change', moveTemp);

  const apply = () => {
    let changed = false, fresh = null;
    if (lat.dataset.d) {
      const gg = readGps();
      if (!gg) return toast('Coordonnées invalides (latitude −90 à 90, longitude −180 à 180).', 'error');
      for (const it of items) setEdit(it, 'gps', gg); changed = true;
    } else if (alt.dataset.d) { // the altitude alone: each photo keeps its position
      const t = alt.value.trim(), al = t ? parseFloat(t.replace(',', '.')) : null, on = items.filter(it => cur(it, 'gps'));
      if (!on.length) return toast('Indiquez d\'abord des coordonnées.', 'error');
      if (t && !isFinite(al)) return toast('Altitude invalide.', 'error');
      for (const it of on) setEdit(it, 'gps', { ...cur(it, 'gps'), alt: al });
      changed = true;
    }
    const dirtyKeys = Object.entries(fields).filter(([, el]) => el.dataset.d).map(([k]) => k);
    if (dirtyKeys.length) {
      for (const it of items) {
        const pl = { ...EMPTY_PLACE, ...cur(it, 'place') };
        for (const k of dirtyKeys) pl[k] = fields[k].value.trim();
        setEdit(it, 'place', pl);
      }
      changed = true; fresh = newPlaces(items); learnPlaces(items, true);
    }
    if (!changed) return toast('Rien à appliquer : modifiez d\'abord les coordonnées ou les noms de lieu.');
    afterEdit(items);
    if (dirtyKeys.length) askPlaceLinks(items, fresh);
  };
  const clearGps = () => { for (const it of items) setEdit(it, 'gps', null); afterEdit(items); };
  const reverse = async () => {
    const gg = readGps(); if (!gg) return toast('Indiquez d\'abord des coordonnées.', 'error');
    try {
      const r = await etGeo({ type: 'geoReverse', lat: gg.lat, lon: gg.lon });
      if (!r || !r.GeolocationCity) return toast('Aucune ville trouvée près de ces coordonnées.', 'error');
      const cc = r.GeolocationCountryCode;
      fillPlace({ city: geoName(cc, r.GeolocationCity), state: geoName(cc, r.GeolocationRegion), country: landName(cc, r.GeolocationCountry), countryCode: cc });
      toast(`Ville la plus proche : ${r.GeolocationCity} (${r.GeolocationDistance} km). Vérifiez puis cliquez sur « Appliquer ».`);
    } catch (e) { toast(e.message, 'error'); }
  };
  const fillPlace = (o) => { for (const [k, v] of Object.entries(o)) if (fields[k] && v != null) { fields[k].value = v; fields[k].dataset.d = '1'; } };

  // Place search: addresses and named places online (OpenStreetMap), cities offline (ExifTool geolocation
  // database, cities > 2000 inhabitants). Both run at once; the offline list still works without Internet.
  const q = h('input', { type: 'search', placeholder: 'Adresse, lieu ou ville', class: 'grow' });
  const results = h('div', { class: 'results' });
  let searchToken = 0;
  const picked = (msg) => { results.textContent = ''; results.append(h('div', { class: 'small' }, msg)); moveTemp(); };
  const search = async () => {
    const query = q.value.trim(); if (!query) return;
    const token = ++searchToken;
    results.textContent = 'Recherche…';
    const { online, offline, error } = await searchPlaces(query, true);
    if (token !== searchToken) return;
    results.textContent = '';
    if (online.length) {
      results.append(h('div', { class: 'rhead' }, 'Adresses et lieux'));
      for (const r of online) {
        results.append(h('button', { class: 'res', onclick: async () => {
          lat.value = r.lat; lon.value = r.lon; alt.value = ''; gpsDirty();
          fillPlace(r.place);
          picked(`${r.title} sélectionné. Cliquez sur « Appliquer la localisation ».`);
          if (map) map.setView([r.lat, r.lon], r.zoom, { animate: false });
          try { const [z] = await etGeo({ type: 'geoZones', points: [[r.lat, r.lon]] }); if (z && z.zone) lastZone = z.zone; } catch { /* zone is optional */ }
        } }, h('b', {}, r.title), r.sub ? ` — ${r.sub}` : ''));
      }
    }
    if (offline.length) {
      if (online.length) results.append(h('div', { class: 'rhead' }, 'Villes'));
      for (const r of offline) {
        results.append(h('button', { class: 'res', onclick: () => {
          lat.value = r.lat; lon.value = r.lon; alt.value = ''; gpsDirty();
          fillPlace({ city: r.city, state: r.region, country: r.country, countryCode: r.countryCode });
          lastZone = r.timeZone;
          picked(`${r.city} sélectionné. Fuseau du lieu : ${r.timeZone}. Cliquez sur « Appliquer la localisation ».`);
        } }, h('b', {}, r.city), ` — ${[r.region, r.country].filter(Boolean).join(', ')}`));
      }
    }
    if (!online.length && !offline.length) results.append(h('div', { class: 'small' }, 'Aucun résultat.'));
    if (error) results.append(h('div', { class: 'small muted' }, 'Recherche d\'adresses indisponible (pas d\'accès à Internet ?) : seules les villes sont proposées.'));
  };
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });

  // Place templates (library): choosing one applies it at once to the selection.
  const places = libKeys(lib(), 'places');
  const myPlaces = h('select', { class: 'my-places grow' }, h('option', { value: '' }, places.length ? 'Mes lieux…' : 'Mes lieux (aucun)'),
    places.map(n => h('option', { value: n }, n)));
  myPlaces.onchange = () => {
    const name = myPlaces.value; myPlaces.value = '';
    const e = lib().places[name]; if (!e || e.del) return;
    applyPlaceTemplate(items, e); askPlaceLinks(items);
    toast(`« ${name} » appliqué à ${items.length} photo(s)${e.gps ? ' (avec les coordonnées GPS)' : ''}.`, 'ok');
  };
  const savePlace = async () => {
    const pl = Object.fromEntries(Object.entries(fields).map(([k, el]) => [k, el.value.trim()]));
    if (!Object.values(pl).some(Boolean)) return toast('Remplissez d\'abord au moins un nom de lieu (ville, pays…).', 'error');
    const gg = readGps();
    const name = ((await askText('Nouveau modèle de lieu', { sub: gg ? 'Avec les coordonnées GPS' : '', hint: 'Nom', label: 'Enregistrer',
      value: [pl.sublocation, pl.city, pl.country].filter(Boolean).join(', ') })) || {}).v;
    if (!name) return;
    const e = lib().places[name];
    if (e && !e.del && !await askReplace(`le modèle « ${name} »`)) return;
    const data = { ...pl, ...(e && !e.del && e.r ? { r: e.r } : {}), ...(e && !e.del && e.tag ? { tag: e.tag } : {}) }; if (gg) data.gps = gg;
    libPut('places', name, data);
    if (gg) actionSheet('Reconnaître ce lieu automatiquement ?', 'Les photos prises dans ce rayon seront proposées dans « À traiter ».',
      RADII.map(r => ({ icon: 'target', label: radiusText(r), run: () => libPut('places', name, { ...data, r }) })), { cancel: 'Non' });
    toast(`Lieu « ${name} » enregistré : il suffira de le choisir dans « Mes lieux ».`, 'ok');
    renderPanel();
  };

  const mapBox = h('div', { id: 'map' });
  const blank = items.filter(it => it.meta && it.meta.gpsBlank && !cur(it, 'gps')).length;
  const sec = section('Localisation',
    blank ? h('div', { class: 'warn' }, `${blank > 1 ? `${blank} photos n'ont` : 'Cette photo n\'a'} pas de position lisible : les champs GPS du fichier sont vides. `
      + (osHidesPosition() ? 'Android retire la position des photos transmises au navigateur (la Galerie peut encore l\'afficher) ; enregistrer ici remplacerait l\'original sans sa position. Modifiez ces photos sur l\'ordinateur, ou saisissez la position avant d\'enregistrer.'
        : 'Saisissez la position si vous la connaissez.')) : null,
    gpsNeighborBlock(items),
    h('div', { class: 'row' }, myPlaces),
    h('div', { class: 'row' }, q, h('button', { onclick: search }, 'Chercher')), results,
    mapBox,
    h('div', { class: 'small muted' }, !window.L ? 'Carte indisponible (pas d\'accès à Internet) : saisissez ou collez les coordonnées.'
      : 'Cliquez sur la carte pour placer un repère, ou collez « latitude, longitude » (depuis Google Maps) dans le champ Latitude.'),
    h('div', { class: 'grid3' }, named('lat', lat), named('lon', lon), named('alt', alt)),
    h('div', { class: 'grid2' }, Object.entries(fields).map(([k, el]) => named(k, el))),
    h('div', { class: 'row one' }, h('button', { onclick: apply, title: 'Appliquer la localisation' }, 'Appliquer'),
      h('button', { class: 'ghost', title: 'Remplir les noms de lieu d\'après la position', onclick: reverse }, 'Noms du GPS'),
      h('button', { class: 'ghost', onclick: savePlace, title: 'Garder ces noms de lieu (et les coordonnées GPS si elles sont remplies) pour les réappliquer en un clic' }, icon('plus'), 'Modèle'),
      h('button', { class: 'ghost danger io', title: 'Supprimer la position', 'aria-label': 'Supprimer la position', onclick: clearGps }, icon('trash'))));
  lazyMap(mapBox, items, (la, lo) => { lat.value = la; lon.value = lo; gpsDirty(); });
  return sec;
}

// Proposal: a photo without a position takes the one of the photo of the folder taken closest in time (within a
// chosen gap). Nothing is changed until the user presses the button.
// Time of a photo: the instant when it has a time zone, else its local time (compared with local times).
function timeOf(it) {
  const p = dtParts(cur(it, 'date')); if (!p) return null;
  const local = partsToMs(p), o = offsetToMin(cur(it, 'offset'));
  return { local, utc: o == null ? null : local - o * 60000 };
}
// Photos with a position, found by time: near(t) → the closest in time { it, gap, t } (the first of the list when equal), or null.
// By the instant when both zones are known, else by the local time. Sorted once, kept until a photo changes.
let nearMemo = null;
function nearInTime() {
  if (nearMemo && nearMemo.v === dataVer) return nearMemo.near;
  const refs = state.items.filter(it => it.meta && cur(it, 'gps')).map(it => ({ it, t: timeOf(it) })).filter(r => r.t);
  const by = (k, l) => l.map((r, i) => ({ r, i: r.i ?? (r.i = i), at: r.t[k] })).sort((a, b) => a.at - b.at || a.i - b.i).filter((x, i, l) => !i || x.at !== l[i - 1].at);
  const all = by('local', refs), utc = by('utc', refs.filter(r => r.t.utc != null)), bare = by('local', refs.filter(r => r.t.utc == null));
  const look = (l, v, best) => {
    let lo = 0, hi = l.length; while (lo < hi) { const m = (lo + hi) >> 1; if (l[m].at < v) lo = m + 1; else hi = m; }
    for (const x of [l[lo - 1], l[lo]]) if (x) { const gap = Math.abs(x.at - v); if (!best || gap < best.gap || (gap === best.gap && x.i < best.i)) best = { it: x.r.it, t: x.r.t, i: x.i, gap }; }
    return best;
  };
  const near = (t) => t.utc == null ? look(all, t.local, null) : look(bare, t.local, look(utc, t.utc, null));
  nearMemo = { v: dataVer, near }; return near;
}
function gpsNeighbors(items, maxMin) {
  const near = nearInTime(), out = [];
  for (const it of items) {
    if (!it.meta || cur(it, 'gps')) continue;
    const t = timeOf(it), b = t && near(t);
    if (b && b.gap <= maxMin * 60000) out.push({ it, ref: b.it, gap: b.gap, before: (b.t.utc ?? b.t.local) < (t.utc ?? t.local) });
  }
  return out;
}
const GPS_GAPS = [[10, '10 min'], [30, '30 min'], [60, '1 h'], [180, '3 h'], [720, '12 h'], [1440, '24 h']];
function fmtGap(ms) { const m = Math.round(ms / 60000); return m < 1 ? 'moins d\'1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + pad(m % 60) : ''}`; }
function gpsNeighborBlock(items) {
  const without = items.filter(it => it.meta && !cur(it, 'gps'));
  if (!without.length || !state.items.some(it => it.meta && cur(it, 'gps'))) return null;
  const box = h('div', { class: 'tzsugg gpssugg' });
  const draw = () => {
    const gap = Number(lsGet('pm.gpsGap', '60')) || 60;
    const sel = h('select', { title: 'Écart maximal entre les deux prises de vue' }, GPS_GAPS.map(([v, l]) => h('option', { value: v }, `à moins de ${l}`)));
    sel.value = String(gap); sel.onchange = () => { lsSet('pm.gpsGap', sel.value); draw(); };
    const props = gpsNeighbors(without, gap);
    const withPlace = props.filter(p => Object.values(cur(p.ref, 'place') || {}).some(Boolean));
    const places = h('input', { type: 'checkbox' }); places.checked = true;
    const one = without.length === 1;
    const line = (p) => {
      const pl = cur(p.ref, 'place') || {};
      const where = [pl.sublocation, pl.city, pl.country].filter(Boolean).join(', ') || `${cur(p.ref, 'gps').lat}, ${cur(p.ref, 'gps').lon}`;
      return h('div', { class: 'small' }, one ? '' : h('b', {}, p.it.name + ' : '), `${where} — ${p.ref.name}, prise ${fmtGap(p.gap)} ${p.before ? 'avant' : 'après'}`);
    };
    box.replaceChildren(
      h('div', { class: 'tzhead' }, 'Position d\'après les photos voisines'),
      h('div', { class: 'row wrap' }, h('span', { class: 'small' }, 'Photo prise'), sel),
      props.length ? h('div', { class: 'tzline' },
        one ? null : h('div', { class: 'small' }, `${plural(props.length, 'photo')} sur ${without.length} sans position peuvent reprendre celle d'une voisine :`),
        ...props.slice(0, 6).map(line), props.length > 6 ? h('div', { class: 'small muted' }, `… et ${props.length - 6} autre(s)`) : null)
        : h('div', { class: 'tzline small muted' }, `Aucune photo avec position prise à moins de ${GPS_GAPS.find(g => g[0] === gap)[1]}${one ? '' : ' de ces photos'}.`),
      props.length && withPlace.length ? h('label', { class: 'row small' }, places, 'Reprendre aussi les noms de lieu (si la photo n\'en a pas)') : null,
      props.length ? h('div', { class: 'row' }, h('button', { onclick: () => {
        for (const p of props) {
          const g = cur(p.ref, 'gps'); setEdit(p.it, 'gps', { lat: g.lat, lon: g.lon, alt: g.alt ?? null });
          const pl = cur(p.ref, 'place') || {};
          if (places.checked && Object.values(pl).some(Boolean) && !Object.values(cur(p.it, 'place') || {}).some(Boolean)) setEdit(p.it, 'place', { ...pl });
        }
        afterEdit(items);
        toast(`Position reprise pour ${plural(props.length, 'photo')}. Vérifiez sur la carte puis enregistrez.`, 'ok');
      } }, icon('apply'), one ? 'Reprendre cette position' : `Appliquer ces positions (${props.length})`)) : null);
  };
  draw();
  return box;
}

// Online geocoding: Nominatim (OpenStreetMap), then Photon (komoot, also OpenStreetMap data) if Nominatim fails.
// Results are normalised to { lat, lon, title, sub, zoom, place: { sublocation, city, state, country, countryCode } }.
async function fetchJson(url, ms = 8000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
function placeResult(lat, lon, a) {
  // a: { name, number, street, district, city, state, country, cc, kind }
  const street = [a.number, a.street].filter(Boolean).join(' ');
  const area = !a.city && !street && (a.name === a.state || a.name === a.country); // a region or a country itself
  const name = a.name && !area && a.name !== a.street && a.name !== a.city && a.name !== street ? a.name : '';
  const sublocation = [name, street].filter(Boolean).join(', ') || (a.city && a.district !== a.city ? a.district || '' : '');
  const title = sublocation || a.city || a.state || a.country || `${lat}, ${lon}`;
  const sub = [a.city !== title ? a.city : '', a.state !== title ? a.state : '', a.country !== title ? a.country : ''].filter(Boolean).join(', ');
  const zoom = street || name ? 18 : a.city ? 13 : a.state ? 7 : 5;
  return { lat: round6(+lat), lon: round6(+lon), title, sub, zoom,
    place: { sublocation, city: a.city || '', state: a.state || '', country: a.country || '', countryCode: (a.cc || '').toUpperCase() } };
}
// Address of an answer of Nominatim / Photon, as placeResult() takes it
const nomiAddress = (r) => { const ad = r.address || {};
  return { id: (r.osm_type || '').charAt(0).toUpperCase() + r.osm_id, lat: r.lat, lon: r.lon, name: r.name, number: ad.house_number, street: ad.road || ad.pedestrian || ad.footway || ad.square,
    district: ad.suburb || ad.neighbourhood || ad.quarter || ad.city_district,
    city: ad.city || ad.town || ad.village || ad.municipality || ad.hamlet, state: ad.state || ad.region || ad.province,
    country: ad.country, cc: ad.country_code }; };
const photonAddress = (f) => { const p = f.properties || {}, [lon, lat] = f.geometry.coordinates;
  return { id: (p.osm_type || '') + p.osm_id, lat, lon, name: p.name, number: p.housenumber, street: p.street, district: p.district || p.locality,
    city: p.city || (p.type === 'city' ? p.name : ''), state: p.state, country: p.country, cc: p.countrycode }; };
const NOMINATIM = 'https://nominatim.openstreetmap.org/', NOMI_LANG = { fr: 'fr', en: 'en', local: 'und' }, PHOTON_LANG = { fr: 'fr', en: 'en', local: 'default' }; // und: no such translation → the name on the spot
// names: city and region in the language chosen for their country (one more request per language, 1 s apart: Nominatim's rule)
async function geocodeOnline(query, names) {
  if (navigator.onLine === false) throw new Error('hors ligne');
  const photon = async (lang) => ((await fetchJson(`https://photon.komoot.io/api/?limit=6&lang=${PHOTON_LANG[lang]}&q=` + encodeURIComponent(query))).features || []).map(photonAddress);
  let list, again;
  try {
    list = (await fetchJson(`${NOMINATIM}search?format=jsonv2&addressdetails=1&limit=6&accept-language=fr&q=` + encodeURIComponent(query))).map(nomiAddress);
    again = async (lang, l) => { await new Promise(r => setTimeout(r, 1000)); return (await fetchJson(`${NOMINATIM}lookup?format=jsonv2&addressdetails=1&accept-language=${NOMI_LANG[lang]}&osm_ids=` + l.map(a => a.id).join(','))).map(nomiAddress); };
  } catch { list = await photon('fr'); again = photon; }
  if (names) for (const lang of ['en', 'local']) {
    const l = list.filter(a => a.cc && nameLang(a.cc) === lang); if (!l.length) continue;
    try {
      const by = new Map((await again(lang, l)).map(a => [a.id, a]));
      for (const a of l) { const b = by.get(a.id); if (!b) continue;
        a.name = a.name && a.name === a.city ? b.city || a.name : a.name && a.name === a.state ? b.state || a.name : a.name;
        a.city = b.city || a.city; a.state = b.state || a.state; }
    } catch (e) { console.warn('names', e); } // left in French
  }
  return list.map(a => placeResult(a.lat, a.lon, a));
}

// Place search: addresses and named places online, cities of ExifTool's database offline, both at once.
// → { online, offline, error } (error: the online search failed; the offline list still works without Internet).
// names: the names will be written on photos (geocodeOnline()).
async function searchPlaces(query, names = false) {
  const [on, off] = await Promise.all([
    geocodeOnline(query, names).then(list => ({ list }), error => ({ list: [], error })),
    et ? et.call({ type: 'geoSearch', query }).catch(() => []) : []]);
  return { online: on.list, offline: off.map(r => ({ ...r, city: geoName(r.countryCode, r.city), region: geoName(r.countryCode, r.region), country: landName(r.countryCode, r.country) })), error: on.error };
}

function applyPlaceTemplate(items, e) {
  const pl = { sublocation: e.sublocation || '', city: e.city || '', state: e.state || '', country: e.country || '', countryCode: e.countryCode || '' };
  for (const it of items) {
    setEdit(it, 'place', pl);
    if (e.gps && isFinite(e.gps.lat) && isFinite(e.gps.lon)) setEdit(it, 'gps', { lat: e.gps.lat, lon: e.gps.lon, alt: e.gps.alt ?? null });
  }
  afterEdit(items);
}

// OpenStreetMap background (the only part of the maps that needs Internet).
function addTiles(m) { L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m); }
// Both maps: show these points (`zoom`: for a single one).
const gpsPoints = (items) => items.map(it => cur(it, 'gps')).filter(Boolean).map(g => [g.lat, g.lon]);
function fitPoints(m, pts, zoom = MAP_ZOOM) {
  if (pts.length === 1) m.setView(pts[0], zoom, { animate: false });
  else if (pts.length > 1) m.fitBounds(pts, { padding: [28, 28], maxZoom: MAP_ZOOM, animate: false });
}
// Both maps: button under the zoom, back to the photo(s) of getItems(). → refresh(): shown only if one has a position.
// Points of the photos (both maps): .draw(photos, style(photo)). One SVG element each, or a canvas when they are many
// (tens of thousands of elements freeze the page). tip(photo): text over a point.
const PINS_SVG = 500;
function pinLayer(m, tip, o) {
  const g = L.featureGroup().bindTooltip(x => tip(x.options.it), o).addTo(m); let canvas = null;
  g.draw = (items, style) => {
    g.clearLayers();
    if (items.length > PINS_SVG && !canvas) canvas = L.canvas({ padding: 0.3, tolerance: isMobile() ? 8 : 0 });
    for (const it of items) { const p = cur(it, 'gps'); g.addLayer(L.circleMarker([p.lat, p.lon], { ...style(it), it, ...(items.length > PINS_SVG ? { renderer: canvas } : {}) })); }
  };
  return g;
}
function centerBtn(m, getItems, done) {
  const a = h('a', { href: '#', role: 'button', class: 'mapcenter' }, icon('target'));
  const box = h('div', { class: 'leaflet-bar leaflet-control' }, a);
  const c = L.control({ position: 'topleft' });
  c.onAdd = () => box;
  L.DomEvent.disableClickPropagation(box);
  a.addEventListener('click', (e) => { e.preventDefault(); fitPoints(m, gpsPoints(getItems()), Math.max(m.getZoom(), MAP_ZOOM)); if (done) done(); });
  c.addTo(m);
  return () => {
    const n = gpsPoints(getItems()).length;
    box.classList.toggle('hidden', !n);
    a.title = n > 1 ? 'Recentrer sur les photos' : 'Recentrer sur la photo';
    a.setAttribute('aria-label', a.title);
  };
}
let mapItems = null, mapCenter = null, fmapCenter = null;
// The panel's map is built only once its box is shown (section unfolded, edit view open on the phone).
let mapWait = null;
function lazyMap(box, items, onPick) {
  if (mapWait) mapWait.disconnect();
  if (map) { map.remove(); map = null; }
  mapItems = items;
  if (!window.L) { box.classList.add('hidden'); return; }
  mapWait = new ResizeObserver(() => {
    if (!box.isConnected || !box.clientWidth || !box.clientHeight) return;
    mapWait.disconnect(); mapWait = null;
    initMap(box, items, onPick);
  });
  mapWait.observe(box);
}
function initMap(box, items, onPick) {
  if (!window.L) { box.classList.add('hidden'); return; }
  mapItems = items;
  if (map) { map.remove(); map = null; }
  map = L.map(box, { zoomControl: true, attributionControl: true }).setView([20, 0], 2);
  addTiles(map);
  mapShown = ''; mapPins = pinLayer(map, it => h('span', {}, it.name));
  mapCenter = centerBtn(map, () => mapItems, () => { mapTouched = false; });
  map.on('click', (e) => { const la = round6(e.latlng.lat), lo = round6(e.latlng.lng); setTemp(la, lo); onPick(la, lo); });
  tempMarker = null;
  // The map is often built while its box has no size (folded section, phone tab, panel still laying out):
  // when the box gets (or changes) a size, re-measure and zoom on the photos again, unless the map was touched.
  mapTouched = false;
  for (const ev of ['pointerdown', 'wheel']) box.addEventListener(ev, () => { mapTouched = true; }, { passive: true });
  if (mapRO) mapRO.disconnect();
  let lastSize = box.clientWidth && box.clientHeight ? box.clientWidth + 'x' + box.clientHeight : '';
  mapRO = new ResizeObserver(() => {
    if (!map || map.getContainer() !== box) return;
    const w = box.clientWidth, hh = box.clientHeight, key = w + 'x' + hh;
    if (!w || !hh || key === lastSize) return;
    lastSize = key;
    map.invalidateSize({ pan: false });
    if (!mapTouched) refreshMapMarkers(items);
  });
  mapRO.observe(box);
  refreshMapMarkers(items);
}
function setTemp(la, lo) {
  if (!map) return;
  if (tempMarker) tempMarker.setLatLng([la, lo]);
  else tempMarker = L.circleMarker([la, lo], { radius: 9, color: '#c2410c', weight: 3, fillOpacity: 0.3 }).addTo(map);
}
function refreshMapMarkers(items = (map && mapItems) || sel()) {
  if (!map) return;
  fitPoints(map, gpsPoints(items)); // before the points: drawn once
  const on = items.filter(it => cur(it, 'gps')), shown = on.map(it => { const g = cur(it, 'gps'); return `${g.lat},${g.lon},${it.name}`; }).join('\n');
  if (shown !== mapShown) { mapShown = shown; mapPins.draw(on, () => ({ radius: 6, color: '#1d4ed8', weight: 2, fillOpacity: 0.7 })); }
  mapCenter();
}

// --- Rename
let lastPattern = RENAME_PRESETS[0][0], lastStart = 1;
// Rename pattern: whole text shown (it wraps), and the buttons that insert its elements
function patternInput(value) {
  const el = h('textarea', { rows: 1, class: 'grow mono pattern', spellcheck: 'false' }); el.value = value || '';
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  el.addEventListener('input', () => { if (/\n/.test(el.value)) el.value = el.value.replace(/\s*\n\s*/g, ' '); });
  return el;
}
const renameTokens = (input, upd) => h('div', { class: 'tokens' }, RENAME_TOKENS.map(([t, label]) => h('button', { class: 'tok', title: `${TOKEN_TIPS[t] || label} ${t}`, 'data-t': t, onclick: () => {
  const st = input.selectionStart ?? input.value.length, en = input.selectionEnd ?? st;
  input.value = input.value.slice(0, st) + t + input.value.slice(en);
  refocus(input); input.setSelectionRange(st + t.length, st + t.length); upd();
} }, label)));
// Photo shown as an example: the one selected, else the latest read
const renameSample = () => sel().find(it => it.meta) || state.items.find(it => it.meta && cur(it, 'date')) || state.items.find(it => it.meta) || null;
function sectionRename(items) {
  const input = patternInput(lastPattern);
  const presets = h('select', {}, h('option', { value: '' }, 'Exemples…'),
    RENAME_PRESETS.map(([p, ex]) => h('option', { value: p }, ex)));
  const start = h('input', { type: 'number', min: 0, step: 1, value: lastStart, class: 'n' });
  const startRow = h('div', { class: 'row' }, h('span', { class: 'lbl' }, 'Le compteur [n] commence à'), start,
    h('span', { class: 'small muted' }, '(+1 par photo, sans zéro devant)'));
  const abbrNote = h('span', { class: 'small', 'data-k': 'toname' }), abbrRow = h('div', { class: 'row' }, h('button', { class: 'ghost', 'data-k': 'abbr', onclick: () => openAbbr(() => { if (input.isConnected) upd(); if (state.items.some(i => i.rename != null)) renderGrid(); }) }, icon('edit'), 'Abréviations'), abbrNote);
  const preview = h('div', { class: 'small mono prev' });
  const tokens = renameTokens(input, () => upd());
  const upd = () => {
    lastPattern = input.value; lastStart = Math.max(0, parseInt(start.value, 10) || 0);
    startRow.classList.toggle('hidden', !/\[n\]/.test(input.value)); abbrRow.classList.toggle('hidden', !ABBR_RE.test(input.value));
    const un = camerasToName(input.value, items); abbrNote.textContent = un.length ? `${plural(un.length, 'appareil')} sans abréviation` : '';
    const order = renameOrder(items).slice(0, 3);
    const lines = order.map((it, i) => {
      const r = renderPattern(input.value, it, lastStart + i);
      return r ? `${it.name} → ${r}.${extOf(it.name)}` : `${it.name} → (pas de date, non renommée)`;
    });
    if (items.length > 3) lines.push('…');
    preview.textContent = lines.join('\n');
  };
  presets.onchange = () => { if (presets.value) { input.value = presets.value; presets.value = ''; upd(); } };
  const mine = libKeys(lib(), 'renames');
  const myTemplates = h('select', { class: 'my-renames' }, h('option', { value: '' }, mine.length ? 'Mes modèles…' : 'Aucun modèle'),
    mine.map(n => h('option', { value: n }, n === lib().renames[n].p ? n : `${n} — ${lib().renames[n].p}`)));
  myTemplates.onchange = () => {
    const e = lib().renames[myTemplates.value]; myTemplates.value = '';
    if (!e || e.del) return;
    input.value = e.p || ''; if (e.n != null) start.value = e.n; upd();
  };
  const saveTemplate = async () => {
    const pat = input.value.trim(); if (!pat) return toast('Le modèle est vide.', 'error');
    const name = ((await askText('Nouveau modèle de renommage', { hint: 'Nom', value: pat, label: 'Enregistrer' })) || {}).v; if (!name) return;
    const e = lib().renames[name];
    if (e && !e.del && !await askReplace(`le modèle « ${name} »`)) return;
    libPut('renames', name, { p: pat, n: lastStart });
    toast(`Modèle « ${name} » enregistré.`, 'ok'); renderPanel();
  };
  input.addEventListener('input', upd); start.addEventListener('input', upd); upd();
  const pending = items.filter(i => i.rename != null).length;
  const apply = () => {
    const pat = input.value;
    if (!DATE_TOKEN_RE.test(pat) && !/\[n\]/.test(pat) && items.length > 1)
      return toast('Ajoutez un élément de date ou le compteur [n], sinon toutes les photos auraient le même nom.', 'error');
    if (!sanitizeName(pat.replace(TOKEN_RE, 'x'))) return toast('Le modèle est vide.', 'error');
    let noDate = 0, n = lastStart;
    for (const it of renameOrder(items)) {
      if (DATE_TOKEN_RE.test(pat) && !dtParts(cur(it, 'date'))) { noDate++; it.rename = null; continue; }
      it.rename = pat; it.renameN = n++;
    }
    if (noDate) toast(`${noDate} photo(s) sans date ne seront pas renommées.`);
    afterEdit(items);
  };
  return section('Renommer',
    h('div', { class: 'row' }, input), tokens,
    h('div', { class: 'row one' }, myTemplates, presets, h('button', { class: 'ghost', onclick: saveTemplate, title: 'Garder ce modèle (et la valeur de départ du compteur) dans la bibliothèque' }, icon('plus'), 'Modèle')),
    startRow, abbrRow, preview,
    h('div', { class: 'small muted' }, 'Votre texte et les éléments à insérer ; l\'extension est conservée.'),
    h('div', { class: 'row one' }, h('button', { onclick: apply, title: items.length > 1 ? 'Renommer la sélection' : 'Renommer cette photo' }, 'Renommer'),
      pending ? h('button', { class: 'ghost', onclick: () => { items.forEach(i => { i.rename = null; i.renameN = null; }); afterEdit(items); } }, 'Ne pas renommer') : null),
    pending ? h('div', { class: 'small' }, `${pending} photo(s) seront renommées à l'enregistrement (aperçu sous chaque vignette).`) : null);
}

// ---------------------------------------------------------------------------
// People: face regions, person keywords, detection and recognition
// ---------------------------------------------------------------------------
function lsGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } }
function lsJson(k, d) { try { return JSON.parse(lsGet(k, 'null')) ?? d; } catch { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } }
let peopleRootV = null; // read once (called for every photo when filtering)
function peopleRoot() { return peopleRootV || (peopleRootV = lsGet('pm.peopleRoot', 'Personnes') || 'Personnes'); }
function personTag(name) { return `${peopleRoot()}/${name}`; }

const faceUi = { draw: false, sel: -1, itemId: null, off: false, drawOff: null };

// Orientation of the shown picture against the stored one (MWG regions are relative to the stored image): JPEG/PNG/WebP
// are rotated by the browser according to EXIF Orientation, HEIC by libheif (its rotation box, which EXIF Orientation
// mirrors).
function dispOrient(it) { return (BROWSER_IMG.includes(it.ext) || HEIF_EXTS.includes(it.ext) || (it.ext === 'dng' && nat().picture)) && it.meta ? (it.meta.orientation || 1) : 1; }
function storedToDisp(o, x, y) {
  switch (o) { case 2: return [1 - x, y]; case 3: return [1 - x, 1 - y]; case 4: return [x, 1 - y];
    case 5: return [y, x]; case 6: return [1 - y, x]; case 7: return [1 - y, 1 - x]; case 8: return [y, 1 - x]; default: return [x, y]; }
}
function dispToStored(o, u, v) {
  switch (o) { case 2: return [1 - u, v]; case 3: return [1 - u, 1 - v]; case 4: return [u, 1 - v];
    case 5: return [v, u]; case 6: return [v, 1 - u]; case 7: return [1 - v, 1 - u]; case 8: return [1 - v, u]; default: return [u, v]; }
}
function mapRect(fn, o, r) {
  const [x1, y1] = fn(o, r.x, r.y), [x2, y2] = fn(o, r.x + r.w, r.y + r.h);
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}
const clamp01 = (v) => Math.min(1, Math.max(0, v));
function clampRect(r) { const x = clamp01(r.x), y = clamp01(r.y); return { x, y, w: clamp01(r.x + r.w) - x, h: clamp01(r.y + r.h) - y }; }
function iou(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y), x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  const i = Math.max(0, x2 - x) * Math.max(0, y2 - y);
  return i / (a.w * a.h + b.w * b.h - i || 1);
}

function knownPeople() {
  const set = new Set(Object.keys(faceLib()));
  const root = peopleRoot() + '/';
  for (const t of allKnownTags()) if (t.startsWith(root) && t.length > root.length) set.add(t.slice(root.length));
  for (const it of state.items) for (const f of (cur(it, 'faces') || [])) if (f.name) set.add(f.name);
  return [...set].sort(byFr);
}

function setFaces(it, faces) {
  const before = new Set((cur(it, 'faces') || []).filter(f => f.name).map(f => f.name));
  const clean = faces.map(f => {
    const extra = {}; if (f.desc) extra.desc = f.desc; if (f.suggest && !f.name) extra.suggest = f.suggest;
    return faceObj(f.name, f.x, f.y, f.w, f.h, extra);
  });
  const after = new Set(clean.filter(f => f.name).map(f => f.name));
  setEdit(it, 'faces', clean);
  // Like digiKam: naming a face assigns the person keyword, removing the last region removes it.
  let tags = [...(cur(it, 'tags') || [])];
  for (const n of before) if (!after.has(n)) tags = tags.filter(t => t !== personTag(n));
  for (const n of after) if (!tags.includes(personTag(n))) { tags.push(personTag(n)); addKnownTag(personTag(n)); }
  setEdit(it, 'tags', tags);
}

// Face frames shown or hidden on every photo at once (pm.faceBoxes, <html data-faceboxes>); the button sits on each
// picture that has faces. A frame being drawn is always shown.
const faceBoxesOn = () => lsGet('pm.faceBoxes', '1') !== '0';
function applyFaceBoxes() {
  const on = faceBoxesOn();
  document.documentElement.dataset.faceboxes = on ? 'on' : 'off';
  for (const b of $$('.fbtoggle')) { b.setAttribute('aria-pressed', String(on)); b.title = on ? 'Masquer les cadres des visages' : 'Afficher les cadres des visages'; }
}
// In the corner of the frame, not of the picture: it stays in place while the picture loads, changes or is dragged.
const faceBtnOf = (it) => !isVideo(it) && (cur(it, 'faces') || []).length ? faceBoxBtn() : null;
function faceBoxBtn() {
  const stop = (e) => e.stopPropagation();
  const b = h('button', { class: 'fbtoggle', 'data-k': 'faceboxes', 'aria-pressed': String(faceBoxesOn()),
    title: faceBoxesOn() ? 'Masquer les cadres des visages' : 'Afficher les cadres des visages',
    onpointerdown: stop, onpointerup: stop,
    onclick: (e) => { e.stopPropagation(); lsSet('pm.faceBoxes', faceBoxesOn() ? '0' : '1'); applyFaceBoxes(); } }, icon('face'));
  return b;
}
// Frames of the ignored faces, when their chip is on (after the photo's own frames)
function asideFrames(layer, it) {
  $$('.face.off', layer).forEach(b => b.remove());
  if (!faceUi.off) return;
  for (const f of asideFaces(it)) {
    const r = mapRect(storedToDisp, dispOrient(it), f.rect);
    layer.append(h('div', { class: 'face unnamed off', style: `left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%`, title: 'Ignoré',
      onclick: (e) => { e.stopPropagation(); const i = $(`.offrow[data-f="${f.id}"] input`, editHost()); if (i) i.focus(); } }, h('span', {}, 'Ignoré')));
  }
}
function faceLayer(it) {
  if (isVideo(it)) return null;
  const layer = h('div', { class: 'faces' + (faceUi.draw && faceUi.itemId === it.id ? ' draw' : ''), 'data-id': it.id });
  const o = dispOrient(it);
  (cur(it, 'faces') || []).forEach((f, i) => {
    const r = mapRect(storedToDisp, o, f);
    const label = f.name || (f.suggest ? `${f.suggest} ?` : '?');
    const box = h('div', { class: 'face' + (f.name ? '' : ' unnamed') + (faceUi.itemId === it.id && faceUi.sel === i ? ' sel' : ''),
      style: `left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%`,
      title: label, onclick: (e) => { e.stopPropagation(); selectFace(it, i); } }, h('span', {}, label));
    layer.append(box);
  });
  asideFrames(layer, it);
  // Drawing a new region
  let start = null, tmp = null;
  // Pointer position on the layer, 0-1 on each axis
  const at = (e) => { const rc = layer.getBoundingClientRect(); return [clamp01((e.clientX - rc.left) / rc.width), clamp01((e.clientY - rc.top) / rc.height)]; };
  layer.addEventListener('pointerdown', (e) => {
    if (!(faceUi.draw && faceUi.itemId === it.id) || e.button !== 0) return;
    start = at(e);
    tmp = h('div', { class: 'face drawing' }); layer.append(tmp);
    layer.setPointerCapture(e.pointerId); e.preventDefault();
  });
  layer.addEventListener('pointermove', (e) => {
    if (!start) return;
    const [u, v] = at(e);
    Object.assign(tmp.style, { left: Math.min(u, start[0]) * 100 + '%', top: Math.min(v, start[1]) * 100 + '%',
      width: Math.abs(u - start[0]) * 100 + '%', height: Math.abs(v - start[1]) * 100 + '%' });
  });
  layer.addEventListener('pointerup', (e) => {
    if (!start) return;
    const [u, v] = at(e);
    const d = { x: Math.min(u, start[0]), y: Math.min(v, start[1]), w: Math.abs(u - start[0]), h: Math.abs(v - start[1]) };
    start = null; tmp.remove();
    if (d.w < 0.01 || d.h < 0.01) return;
    const faces = [...(cur(it, 'faces') || [])];
    faces.push({ name: '', ...clampRect(mapRect(dispToStored, dispOrient(it), d)) });
    faceUi.draw = false; faceUi.sel = faces.length - 1; faceUi.itemId = it.id;
    setFaces(it, faces); afterEdit([it]);
    if (isMobile() && !editUi.dlg) setMobileTab(true);
    focusFaceInput();
  });
  return layer;
}

function selectFace(it, i) {
  faceUi.itemId = it.id; faceUi.sel = i;
  $$('.faces').forEach(l => $$('.face', l).forEach((b, j) => b.classList.toggle('sel', j === i)));
  $$('.facerow', editHost()).forEach((r, j) => r.classList.toggle('sel', j === i));
  focusFaceInput();
}
function focusFaceInput() {
  setTimeout(() => { const inp = $(`.facerow[data-i="${faceUi.sel}"] input`, editHost()); if (inp) { inp.focus(); inp.select(); } }, 0);
}

function setFaceName(it, i, name) {
  const faces = (cur(it, 'faces') || []).map(f => ({ ...f }));
  if (!faces[i]) return;
  name = name.trim().replace(/\//g, '-');
  const old = faces[i].name, sf = scanFaceOf(it, faces[i]);
  faces[i].name = name;
  relearnFace(old, name, faces[i].desc || (sf && sf.desc));
  setFaces(it, faces); afterEdit([it]);
}
// Face frames placed for another orientation of the picture: turned as shown (k: 6 = ↻ 90°, 3 = 180°, 8 = ↺ 90°).
function rotateFaces(items, k) {
  const done = [];
  for (const it of items) {
    const faces = cur(it, 'faces') || [];
    if (isVideo(it) || !faces.length) continue;
    const o = dispOrient(it);
    setFaces(it, faces.map(f => ({ ...f, ...clampRect(mapRect(dispToStored, o, mapRect(storedToDisp, k, mapRect(storedToDisp, o, f)))) })));
    done.push(it);
  }
  if (done.length) afterEdit(done);
}
function rotateFacesRow(items) {
  if (!items.some(it => (cur(it, 'faces') || []).length)) return null;
  const b = (k, label, title) => h('button', { class: 'ghost', title, onclick: () => rotateFaces(items, k) }, label);
  return h('div', { class: 'row one facerot' }, h('span', { class: 'small muted', title: 'Pivoter les cadres des visages' }, 'Cadres'),
    b(8, '↺ 90°', 'Tourner les cadres des visages d\'un quart de tour à gauche'), b(3, '180°', 'Retourner les cadres des visages'),
    b(6, '↻ 90°', 'Tourner les cadres des visages d\'un quart de tour à droite'));
}
function removeFace(it, i) {
  const faces = (cur(it, 'faces') || []).filter((_, j) => j !== i);
  faceUi.sel = -1; setFaces(it, faces); afterEdit([it]);
}

// Panel: chip of the ignored faces of this photo, and when shown one line each (name it, put it back, not a face)
function asideBox(it) {
  const box = h('div', { class: 'offbox' });
  const draw = () => {
    if (faceUi.drawOff !== draw) return;
    const all = asideFaces(it);
    box.replaceChildren(...(all.length ? [h('div', { class: 'chips' }, asideChip(all, draw))] : []),
      ...(faceUi.off ? all : []).map(f => {
        const inp = h('input', { type: 'text', list: 'dl-people', placeholder: 'Nom', class: 'grow' });
        inp.addEventListener('change', () => { if (inp.value.trim()) nameFaces([f], inp.value); });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
        return h('div', { class: 'row offrow', 'data-f': f.id }, faceImg(it, f.i), inp,
          faceBtn.not(() => ignoreFaces([f], 'not'), 'ghost ico'),
          faceBtn.back(() => { ignoreFaces([f], ''); toast('Visage remis dans « À identifier ».', 'ok'); }, 'ghost ico'));
      }));
    $$(`.faces[data-id="${it.id}"]`).forEach(l => asideFrames(l, it));
  };
  faceUi.drawOff = draw; draw();
  if (!it.faceScanned && canScan(it)) faceLoad([it]).then(() => { if (it.faceScan) draw(); }).catch(() => {});
  return box;
}
function sectionPeople(it) {
  const faces = cur(it, 'faces') || [];
  if (faceUi.itemId !== it.id) { faceUi.itemId = it.id; faceUi.sel = -1; faceUi.draw = false; }
  const dl = h('datalist', { id: 'dl-people' }, knownPeople().map(n => h('option', { value: n })));
  const rows = h('div', { class: 'facerows' });
  faces.forEach((f, i) => {
    const inp = h('input', { type: 'text', list: 'dl-people', value: f.name, placeholder: f.suggest ? `${f.suggest} ?` : 'Nom', class: 'grow' });
    inp.addEventListener('focus', () => selectFace(it, i));
    inp.addEventListener('change', () => setFaceName(it, i, inp.value));
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
    rows.append(h('div', { class: 'row facerow' + (faceUi.sel === i ? ' sel' : ''), 'data-i': i },
      h('span', { class: 'fnum' }, String(i + 1)), inp,
      f.suggest && !f.name ? h('button', { class: 'ghost', title: 'Confirmer la proposition', onclick: () => setFaceName(it, i, f.suggest) }, '✓ ' + f.suggest) : null,
      h('button', { class: 'ghost danger', title: 'Supprimer ce visage', onclick: () => removeFace(it, i) }, '×')));
  });
  const unnamed = faces.filter(f => !f.name).length;
  const drawBtn = h('button', { class: faceUi.draw ? '' : 'ghost', 'data-k': 'draw', title: 'Ajouter un visage : tracer un cadre sur la photo', onclick: () => {
    faceUi.draw = !faceUi.draw; faceUi.itemId = it.id;
    $$('.faces').forEach(l => l.classList.toggle('draw', faceUi.draw));
    drawBtn.className = faceUi.draw ? '' : 'ghost';
    drawBtn.textContent = faceUi.draw ? 'Tracez le cadre…' : 'Ajouter';
  } }, faceUi.draw ? 'Tracez le cadre…' : 'Ajouter');
  return section('Personnes',
    faces.length ? rows : h('div', { class: 'small muted' }, 'Aucun visage identifié sur cette photo.'), dl, asideBox(it),
    unnamed ? h('div', { class: 'small multi' }, `${unnamed} visage(s) sans nom : ils ne seront pas enregistrés tant qu'ils n'ont pas de nom.`) : null,
    rotateFacesRow([it]),
    h('div', { class: 'row one' }, drawBtn,
      h('button', { class: 'ghost', title: 'Détecter les visages', onclick: () => detectFacesFor([it]) }, 'Détecter'), peopleMore()),
    peopleSettings());
}

function sectionPeopleMulti(items) {
  const names = new Map();
  for (const it of items) for (const f of (cur(it, 'faces') || [])) if (f.name) tally(names, f.name);
  return section('Personnes',
    names.size ? h('div', { class: 'chips' }, [...names.entries()].sort((a, b) => byFr(a[0], b[0]))
      .map(([n, c]) => h('span', { class: 'chip', style: 'padding-right:10px' }, n, h('span', { class: 'cnt' }, ` ${c}`))))
      : h('div', { class: 'small muted' }, 'Aucune personne identifiée dans la sélection.'),
    h('div', { class: 'small muted' }, 'Pour nommer les visages, sélectionnez une seule photo.'),
    rotateFacesRow(items),
    h('div', { class: 'row one' },
      h('button', { class: 'ghost', title: 'Détecter les visages de la sélection', onclick: () => detectFacesFor(items) }, `Détecter (${plural(items.length, 'photo')})`), peopleMore()),
    peopleSettings());
}

// What concerns the whole folder, apart from the photo's own actions
const peopleMore = () => moreBtn('Autres actions', () => actionSheet('Personnes', state.phone ? 'Tout le téléphone' : 'Tout le dossier', [
  { label: 'Visages à identifier', icon: 'face', run: openUnknownFaces },
  { label: 'Réanalyser les visages', icon: 'sync', run: () => faceReview() },
  { label: 'Apprendre les visages déjà nommés', icon: 'person', run: learnFromFolder }]));
function peopleSettings() {
  const root = h('input', { type: 'text', value: peopleRoot(), class: 'n2' });
  root.addEventListener('change', () => { const v = root.value.trim().replace(/^\/+|\/+$/g, ''); if (v) { lsSet('pm.peopleRoot', v); peopleRootV = v; touch(); toast(`Les personnes seront rangées sous « ${v}/… » dans les mots-clés.`); } });
  const n = Object.keys(faceLib()).length;
  return h('details', { class: 'small muted' }, h('summary', {}, 'Réglages'),
    h('div', { class: 'row' }, 'Mot-clé parent des personnes :', root),
    h('div', {}, `Visages appris : ${n} personne(s). `,
      n ? h('button', { class: 'ghost danger', onclick: async () => { if (await askDelete('Effacer tous les visages appris ?', syncUrl() ? 'Ils seront aussi effacés de la sauvegarde en ligne.' : null, 'Effacer')) { for (const k of libKeys(lib(), 'faces')) libDel('faces', k); renderPanel(); } } }, 'Effacer') : null,
      ' ', h('button', { class: 'ghost', onclick: () => openLibrary('faces') }, 'Bibliothèque…')));
}

// --- Face library (128-d descriptors per person), kept in the library (see "Library" below)
function faceLib() {
  const out = {};
  for (const name of libKeys(lib(), 'faces')) out[name] = lib().faces[name].d || [];
  return out;
}
const learnFace = (name, desc) => learnFaces(name, [desc]);
function learnFaces(name, descs) {
  if (!descs.length) return;
  const e = lib().faces[name], live = e && !e.del ? e : {}, list = live.d || [];
  const add = descs.map(roundDesc), d = mergeDescriptors(list, add);
  const back = new Set(add.map(descKey)), x = (live.x || []).filter(k => !back.has(k)); // named so again
  libPut('faces', name, { d, ...(x.length ? { x } : {}) });
}
// The face is not that person after all: its descriptor goes (test: which ones), and stays out on the other devices (x).
function unlearnFace(name, test) {
  const e = lib().faces[name]; if (!e || e.del) return;
  const out = (e.d || []).filter(test); if (!out.length) return;
  const d = e.d.filter(v => !out.includes(v));
  if (!d.length) libDel('faces', name); else libPut('faces', name, { d, x: [...(e.x || []), ...out.map(descKey)].slice(-FACE_X_MAX) });
}
const SAME_FACE = 0.1; // the same face of the same picture
function relearnFace(old, name, desc) {
  if (!desc) return;
  if (old && old !== name) unlearnFace(old, d => descDist(d, desc) < SAME_FACE);
  if (name) learnFace(name, desc);
}

// --- face-api.js (TensorFlow.js), loaded on first use from the page itself
let faceApiReady = null;
function hasWebGL() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
// Contents of an embedded gzip + base64 script
const embedded = async (el) => new Response(new Blob([await partBytes(el)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
const tfWasm = async () => new Blob([await embedded($('#wasm-tf'))], { type: 'application/wasm' });
const modelData = (el) => el.id.endsWith('.json') ? el.textContent : embedded(el);
async function modelFetch(url) {
  const name = String(url).split('/').pop().split('?')[0];
  const el = document.getElementById('model-' + name);
  if (!el) throw new Error('Modèle introuvable : ' + name);
  return new Response(await modelData(el));
}
// Workers for the analysis of many photos: they leave the page free, work with the screen off and share the processor
// cores (one less on a phone: heat). null: not possible here (or another engine forced by pm.tfBackend).
async function facePool() {
  if (lsGet('pm.tfBackend', '')) return null;
  const n = Math.max(1, Math.min(apkIndex() ? 3 : 4, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
  const ws = [];
  try {
    const wasm = await tfWasm(), models = new Map();
    for (const el of $$('script[id^="model-"]')) models.set(el.id.slice(6), await modelData(el));
    for (let i = 0; i < n; i++) ws.push(new WorkerClient(makeWorker('face-api', 'worker-face')));
    await Promise.all(ws.map(w => w.call({ type: 'init', wasm, models })));
    return ws;
  } catch (e) { console.warn('face workers', e); for (const w of ws) w.w.terminate(); return null; }
}
function ensureFaceApi() {
  if (!faceApiReady) {
    faceApiReady = (async () => {
      if (!window.faceapi) {
        const s = document.createElement('script');
        s.src = URL.createObjectURL(new Blob([$('#face-api').textContent], { type: 'text/javascript' }));
        await new Promise((res, rej) => { s.onload = res; s.onerror = () => rej(new Error('module de détection')); document.head.append(s); });
      }
      console.debug('faces: module loaded');
      const fa = window.faceapi;
      // Model files are embedded in the page: answer their requests without the network.
      if (!window.__modelFetchPatched) {
        const orig = window.fetch.bind(window);
        window.fetch = (input, init) => {
          const url = typeof input === 'string' ? input : (input && input.url) || '';
          return /(^|\/)models\/[^/]+$/.test(url) ? modelFetch(url) : orig(input, init);
        };
        window.__modelFetchPatched = true;
      }
      // monkeyPatch() replaces createCanvasElement/createImageElement with `new Canvas()`, which is
      // illegal for DOM classes and silently stalls detection: pass DOM factories explicitly.
      fa.env.monkeyPatch({
        fetch: (u, i) => window.fetch(u, i),
        Canvas: HTMLCanvasElement, Image: HTMLImageElement, ImageData,
        createCanvasElement: () => document.createElement('canvas'),
        createImageElement: () => document.createElement('img'),
      });
      // WebGL (GPU) when the browser offers it, otherwise WebAssembly, otherwise plain JavaScript (about 20 times slower).
      // WebGL support is checked first: TensorFlow.js would look for its own WebAssembly files.
      const forced = lsGet('pm.tfBackend', '');
      const start = async (b) => b === 'wasm' ? useWasm(fa, await tfWasm()) : fa.tf.setBackend(b).catch(() => false);
      for (const b of [forced || (hasWebGL() && !NIGHT ? 'webgl' : 'wasm'), 'wasm', 'cpu']) if (await start(b)) break;
      await fa.tf.ready();
      console.debug('faces: backend', fa.tf.getBackend());
      await loadNets(fa);
      console.debug('faces: models loaded');
      return fa;
    })();
    faceApiReady.catch(() => { faceApiReady = null; });
  }
  return faceApiReady;
}

const faceMax = () => Number(lsGet('pm.faceMax', '')) || 1280;
async function photoCanvas(it, max = faceMax()) {
  const img = new Image();
  img.src = await bigPreviewUrl(it);
  await img.decode();
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

let faceBusy = false, faceWant = 0;
// Runs fn(faceapi) once the detection models are loaded, one analysis at a time (false: one is already running).
// The analysis of photos in the background (faceScanRun) gives way after the photo in progress.
async function withFaceApi(fn, now = true) { // now false: fn gets ensureFaceApi itself, for when it is needed
  if (faceBusy && !faceRun.on) { toast('Une analyse est déjà en cours.'); return false; }
  faceWant++;
  try { while (faceBusy) await sleep(100); } finally { faceWant--; }
  faceBusy = true;
  try {
    setStatus('Chargement de la détection de visages…');
    await fn(now ? await ensureFaceApi() : ensureFaceApi);
  } catch (e) {
    toast('La détection de visages n\'a pas pu démarrer : ' + e.message, 'error');
  } finally { faceBusy = false; setStatus(countText()); }
  return true;
}
const PHONE = { phone: true };
let phoneFacesOff = false; // its engine did not start: as in a browser
const phoneFaces = (it) => !phoneFacesOff && nat().faces && !lsGet('pm.tfBackend', '') && !!natUri(it) && !isVideo(it);
const roundDesc = (d) => Array.from(d, v => Math.round(v * 1e4) / 1e4);
// Every face the detector finds on a photo: [{ rect (normalized, stored orientation), desc, thumb }].
// eng: PHONE (the app's own engine, FaceEngine.kt), a function giving face-api (this page), or a worker of facePool(). thumbs: also a small picture of each face. pic: promise of its picture.
async function findFaces(eng, it, thumbs = false, pic = null) {
  let r;
  if (eng === PHONE) r = await window.PhotosMetaApk.faces(natUri(it), faceMax());
  else if (eng instanceof WorkerClient) r = await eng.call({ type: 'faces', blob: await (pic || pictureOf(it)), max: faceMax() });
  else {
    const cv = await photoCanvas(it), hits = await facesOf(await eng(), cv);
    if (thumbs) for (const f of hits) f.thumb = await faceThumb(cv, f.box);
    r = { w: cv.width, h: cv.height, hits };
  }
  const o = dispOrient(it);
  return r.hits.map(({ box: b, desc, thumb }) => ({ desc, thumb,
    rect: clampRect(mapRect(dispToStored, o, { x: b.x / r.w, y: b.y / r.h, w: b.width / r.w, h: b.height / r.h })) }));
}
async function detectFacesFor(items) {
  items = items.filter(it => !isVideo(it));
  if (!items.length) return;
  let found = 0, done = 0;
  const started = await withFaceApi(async (fa) => {
    for (const it of items) {
      setStatus(`Détection des visages ${++done} / ${items.length}…`);
      try {
        const hits = await (phoneFaces(it) ? findFaces(PHONE, it).catch(() => findFaces(fa, it)) : findFaces(fa, it));
        const faces = (cur(it, 'faces') || []).map(f => ({ ...f })), aside = ignoredIndex(), match = faceMatcher();
        for (const { rect, desc } of hits) {
          if (ignoredOf(aside, it, rect).off === 'not') continue;
          const same = faces.findIndex(f => iou(f, rect) > 0.3);
          if (same >= 0) {
            if (faces[same].name) learnFace(faces[same].name, desc);
            else { faces[same].desc = desc; const m = match(desc); if (m) faces[same].suggest = m.name; }
            continue;
          }
          const m = match(desc);
          faces.push({ name: '', ...rect, desc, ...(m ? { suggest: m.name } : {}) });
          found++;
        }
        setFaces(it, faces);
      } catch (e) { console.warn('detection', it.name, e); }
    }
  }, false);
  if (!started) return;
  afterEdit(items);
  if (done) toast(found ? `${found} nouveau(x) visage(s) trouvé(s). Donnez-leur un nom (ou confirmez les propositions).` : 'Aucun nouveau visage trouvé.');
}

async function learnFromFolder() {
  if (faceBusy) return toast('Une analyse est déjà en cours.');
  const items = state.items.filter(it => (cur(it, 'faces') || []).some(f => f.name));
  if (!items.length) return toast('Aucune photo du dossier n\'a de visage nommé.');
  let learned = 0, done = 0;
  await withFaceApi(async (fa) => {
    const opts = new fa.SsdMobilenetv1Options({ minConfidence: 0.3 });
    for (const it of items) {
      setStatus(`Apprentissage des visages ${++done} / ${items.length}…`);
      try {
        const cv = await photoCanvas(it);
        const o = dispOrient(it);
        for (const f of (cur(it, 'faces') || []).filter(f => f.name)) {
          const r = mapRect(storedToDisp, o, f);
          // Crop around the region with a margin so the detector sees the whole face
          const mx = r.w * 0.4, my = r.h * 0.4;
          const sx = Math.max(0, (r.x - mx) * cv.width), sy = Math.max(0, (r.y - my) * cv.height);
          const sw = Math.min(cv.width - sx, (r.w + 2 * mx) * cv.width), sh = Math.min(cv.height - sy, (r.h + 2 * my) * cv.height);
          if (sw < 20 || sh < 20) continue;
          const crop = document.createElement('canvas');
          const k = Math.max(1, 160 / Math.min(sw, sh));
          crop.width = Math.round(sw * k); crop.height = Math.round(sh * k);
          crop.getContext('2d').drawImage(cv, sx, sy, sw, sh, 0, 0, crop.width, crop.height);
          const d = await fa.detectSingleFace(crop, opts).withFaceLandmarks().withFaceDescriptor();
          if (d) { learnFace(f.name, d.descriptor); learned++; }
        }
      } catch (e) { console.warn('learn', it.name, e); }
    }
  });
  toast(`${learned} visage(s) appris sur ${items.length} photo(s). Les prochaines détections proposeront ces noms.`, 'ok');
  renderPanel();
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------
function updateSaveButton() {
  const n = dirtyCount();
  const b = $('#btn-save');
  b.disabled = !n || state.saving;
  $('span:not(.ic)', b).textContent = n ? `Enregistrer (${n})` : 'Enregistrer';
  $('#btn-revert').disabled = !n || state.saving; drawRuns();
  const pb = $('#btn-pending');
  if (pb) { const t = saveRun ? laterItems().length : n ? pendingTotal() : 0; pb.disabled = !n && !saveRun; $('span:not(.ic)', pb).textContent = (saveRun ? 'Ensuite' : 'Modifications') + (t ? ` (${t})` : ''); pb.dataset.n = t || ''; }
  if (pendDlg) renderPending();
  document.body.classList.toggle('dirty', n > 0); cutFollow(); nqFollow();
}

async function uniqueIn(dir, name, exclude) {
  const ext = extOf(name), base = baseName(name);
  let cand = name, n = 1;
  for (;;) {
    if (exclude && cand.toLowerCase() === exclude.toLowerCase()) return cand;
    try { await dir.getFileHandle(cand); } catch (e) { if (e.name === 'NotFoundError') return cand; throw e; }
    cand = `${base}_${n++}${ext ? '.' + ext : ''}`;
  }
}

async function writeFile(handle, data) {
  const w = await handle.createWritable();
  try { await w.write(data); await w.close(); }
  catch (e) { try { await w.abort(); } catch {} throw e; }
}

// " (98 Mo, vidéo)" for a large video, so a longer save is expected.
// "850 Ko", "3,4 Mo", "24 Mo", "1,2 Go"; '' when not known yet
function fmtSize(n) {
  if (!n) return '';
  const f = (x, u) => `${x < 10 ? x.toFixed(1).replace('.', ',').replace(',0', '') : Math.round(x)} ${u}`;
  return n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} Ko` : n < 1073741824 ? f(n / 1048576, 'Mo') : f(n / 1073741824, 'Go');
}
const typeOf = (it) => RULE_FIELDS.type.get(it);
const formatOf = (it) => ({ JPEG: 'JPG', HEIF: 'HEIC', HIF: 'HEIC', TIFF: 'TIF' })[it.ext.toUpperCase()] || it.ext.toUpperCase();
const sizeNote = (it) => isVideo(it) && it.size >= 20 * 1048576 ? ` (${fmtSize(it.size)}, vidéo)` : '';
const savedWord = (items) => items.some(isVideo) ? 'fichier(s) enregistré(s)' : 'photo(s) enregistrée(s)';
function saveStatus(items, i) { if (i && saveRun) saveRun.left.delete(items[i - 1]); jobTell('saves', i, items.length); pendTick(); setStatus(`Enregistrement ${i + 1} / ${items.length} : ${items[i].name}${sizeNote(items[i])}`); }
// No pending edit left; the preview URL points at the old file contents: drop it.
// w (written()): what was written; a change made meanwhile stays pending, on top of the new values.
function savedItem(it, w = null) {
  const now = it.edits, name = it.rename, n = it.renameN, old = it.meta;
  clearEdits(it); it.fchk = null; dropBig(it);
  if (!w) return;
  const { fix, ...vals } = w.edits; if (old) it.meta = { ...old, ...vals };
  for (const f of FIELDS) {
    if (f === 'fix') { const l = (now.fix || []).filter(k => !(fix || []).includes(k)); if (l.length) it.edits.fix = l; }
    else if (f in now) { if (!(f in vals) || !same(now[f], vals[f])) it.edits[f] = now[f]; }
    else if (f in vals && f !== 'motion' && old && old[f] !== undefined) it.edits[f] = old[f]; // undone while it was being written
  }
  if (name != null && name !== w.rename) { it.rename = name; it.renameN = n; }
  if (saveRun) { saveRun.wrote.add(it); saveRun.left.delete(it); }
}
// The save going on: left = photos still to write (a change made to one of them goes with it), wrote; the changes of other
// photos wait for the next save. null: none.
let saveRun = null;
const written = (it) => ({ edits: JSON.parse(JSON.stringify(it.edits)), rename: it.rename });
const laterItems = () => state.items.filter(it => isDirty(it) && !(saveRun && saveRun.left.has(it)));
// Name planned at the start, or now when it was changed since
function planOf(plan, it) {
  if (it.rename != null && saveRun && saveRun.names.get(it) !== it.rename) { saveRun.names.set(it, it.rename); plan.set(it.id, plannedNames().get(it.id)); }
  return plan;
}
// End of saveAll / saveShared: read back what was written (the display reflects the files on disk), then report.
async function endSave(items, ok, errors, okMsg) {
  await undoEnd();
  const saved = items.filter(it => !hasEdits(it) || (saveRun && saveRun.wrote.has(it))), left = items.length - saved.length;
  if (saved.length) { jobTell('saves', saved.length, items.length, 'run', { step: 'Relecture' }); await readAllMeta(saved, { propose: false }); }
  state.saving = false; saveRun = null;
  renderGrid(); renderPanel(); updateSaveButton();
  if (errors.length) {
    toast(`${ok} ${savedWord(items)}, ${errors.length} erreur(s). ${errors.slice(0, 3).join(' | ')}`, 'error');
    console.warn(errors);
  } else if (state.saveStop && left) toast(`${ok} ${savedWord(items)}, ${left} à enregistrer.`);
  else toast(okMsg, 'ok', ok && undo.last && undo.fresh ? { label: 'Annuler', run: undoLast } : null);
  undo.fresh = false;
  if (state.saveStop && left) setTimeout(() => nqRest(items.filter(isDirty)), 0);
}

// Undo of the last save: the files as they were are kept on this device (IndexedDB 'photos-meta', 'undo:<n>'; list in
// 'undo' = { t, list: [{ k (null: only renamed), was, name, media | path, sum (SHA-256 of what was written) } | { k, was, name, path, rel, gone: 1 (file deleted) }] }) until the next
// save or UNDO_DAYS. A file changed since by something else is left alone.
const UNDO_MAX = 1.5e9, UNDO_DAYS = 2;
const undo = { run: null, last: null, fresh: false };
const sha = async (data) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await new Blob([data]).arrayBuffer()))].map(x => x.toString(16).padStart(2, '0')).join('');
const undoClear = () => idb('readwrite', s => s.delete(IDBKeyRange.bound('undo', 'undo:\uffff'))).catch(() => {});
const undoPath = (it) => state.root && !state.shared && !state.phone ? cacheKeyOf(it) : null;
// List of a save cut short: its entries, kept one by one
async function undoCut() {
  const l = await idb('readonly', s => s.getAll(IDBKeyRange.bound('undo:e', 'undo:e\uffff'))).catch(() => null);
  return l && l.length ? { t: Math.max(...l.map(e => e.t)), night: l.every(e => e.night), list: l } : null;
}
async function undoLoad() {
  const u = await idbGet('undo') || await undoCut();
  undo.last = u && Date.now() - u.t < UNDO_DAYS * 864e5 ? u : null;
  if (!undo.last) undoClear();
}
// undo.more: the rest of a save cut short, undone with its beginning
function undoBegin() {
  const l = undo.more && undo.last ? undo.last.list : []; undo.more = false;
  undo.run = { t: Date.now(), n: Math.max(0, ...l.map(e => e.k ? +e.k.slice(5) + 1 : 0)), bytes: l.reduce((n, e) => n + (e.size || 0), 0), list: [...l], started: l.length > 0 };
  if (l.length) { undo.last = null; idb('readwrite', s => s.delete('undo')).catch(() => {}); }
}
// Before a file is written: file = its contents (null: only renamed). Returns the entry undoKeep() completes, or null.
async function undoSave(it, file) {
  const u = undo.run; if (!u) return null;
  if (!u.started) { u.started = true; undo.last = null; await undoClear(); }
  if (!file) return { k: null, was: it.name };
  if (u.bytes + file.size > UNDO_MAX) return null;
  const k = 'undo:' + u.n++;
  try { await idb('readwrite', s => s.put(file, k)); } catch (e) { console.warn('undo', e); return null; } // no room: saved without undo
  u.bytes += file.size;
  return { k, was: it.name, size: file.size };
}
// After it: sum = SHA-256 of what was written (null: only renamed)
async function undoKeep(it, e, sum) {
  await undoPut(e && { ...e, name: it.name, sum, media: inPlaceOf(it) ? it.src.media : null, path: undoPath(it) }, it);
}
async function undoPut(e, it) {
  const u = undo.run, x = cut.kept.get(it);
  if (e) u.list.push(e);
  if (x) cut.kept.delete(it);
  const q = it && it.nq; if (q) nqOff(it); // written: no longer for the night
  await idb('readwrite', s => { if (q) s.delete(NQ + q.e.k); if (e) s.put({ ...e, t: Date.now(), night: u.night }, `undo:e${u.t}:${u.list.length}`); if (x) s.delete(CUT + x.k); s.delete('cut:now'); }).catch(err => console.warn('undo', err));
}
async function undoEnd() {
  const u = undo.run; undo.run = null; if (!u || !u.started) return;
  undo.last = u.list.length ? { t: Date.now(), night: u.night, list: u.list } : null; undo.fresh = !!undo.last;
  if (undo.last) await idbSet('undo', undo.last);
}
const undoGone = () => undo.last.list.some(e => e.gone);
const undoText = () => `${plural(undo.last.list.length, 'fichier')}${undoGone() ? ` supprimé${undo.last.list.length > 1 ? 's' : ''}` : ''} · ${fmtStamp(undo.last.t)}`;
async function undoLast() { // → true when done
  if (state.saving) return;
  if (!undo.last) return toast('Aucun enregistrement à annuler.');
  const byKey = new Map(state.items.map(it => [inPlaceOf(it) ? it.src.media : undoPath(it), it]));
  const open = (e) => e.gone && state.root && !state.shared && !state.phone && String(e.path).startsWith(state.root.name + '/'); // deleted from this folder
  const jobs = undo.last.list.map(e => ({ e, it: e.gone ? null : byKey.get(e.media || e.path) })), here = jobs.filter(j => j.it || open(j.e)), items = here.map(j => j.it).filter(Boolean);
  if (!here.length) return toast('Ouvrez d\'abord le dossier de ces photos.');
  if (items.some(hasEdits)) return toast('Ces photos ont de nouvelles modifications : enregistrez-les ou annulez-les d\'abord.', 'error');
  if (!await askSheet(undoGone() ? 'Annuler la dernière suppression ?' : 'Annuler le dernier enregistrement ?', undoText(), { label: undoGone() ? 'Remettre les fichiers' : 'Remettre les fichiers d\'avant', icon: 'undo' })) return;
  const apk = window.PhotosMetaApk, media = here.filter(j => j.e.media).map(j => j.e.media);
  try { if (media.length && !await askWrite(media)) return toast('Android n\'a pas autorisé la modification des photos.', 'error'); }
  catch (e) { return toast('Autorisation impossible : ' + e.message, 'error'); }
  faceKeepScans(items);
  state.saving = true; saveStart(here.length); updateSaveButton();
  const left = jobs.filter(j => !here.includes(j)).map(j => j.e), errors = []; let ok = 0;
  for (const [i, { e, it }] of here.entries()) {
    if (state.saveStop) { left.push(e); continue; }
    jobTell('saves', i, here.length, 'run', { step: 'Annulation' }); setStatus(`Annulation ${i + 1} / ${here.length} : ${e.name}`);
    try {
      if (e.gone) { const f = await fileBack(e); if (e.rel.split('/').pop() === BACKUP_DIR) { dropItems([f]); origDrop(); } else items.push(f); ok++; continue; } // an original goes back to its folder, not among the photos
      let old = null;
      if (e.k) {
        old = await idbGet(e.k); if (!old) throw new Error('copie d\'avant introuvable');
        if (await sha(await snapshotOf(it)) !== e.sum) throw new Error('fichier modifié depuis, laissé tel quel');
      }
      if (old) await cutNow(it, e, old, await sha(old));
      if (e.media) {
        if (old) await apk.writeMedia(e.media, old);
        let name = it.src.name || it.name;
        if (e.was !== name) { const x = await apk.renameMedia(e.media, e.was); name = (x && x.name) || e.was; }
        writtenHere(it, name, old);
      } else await putInFolder(it, e.was, old);
      if (old) await cutOk();
      savedItem(it); ok++;
    } catch (x) { errors.push(`${e.name} : ${x.message}`); left.push(e); }
  }
  const files = undoGone();
  undo.last = left.length ? { ...undo.last, list: left } : null; undo.fresh = false;
  if (undo.last) await idbSet('undo', undo.last); else await undoClear();
  if (state.phone) await phoneAfterSave(items);
  await endSave(items, ok, errors, files ? `Suppression annulée : ${plural(ok, 'fichier')} remis en place.` : `Enregistrement annulé : ${plural(ok, 'fichier')} remis comme avant.`);
  jobTell('saves', ok, here.length, 'end'); updateSaveButton(); showCount();
  return true;
}
// A save cut short (app closed or updated, tab closed): what is left to write is kept on the device as it goes (kv 'cut:e<photo>'
// = { k: photo, t, edits, rename, n }), and which photo is being written ('cut:now' = { k, from: key of its contents before,
// sum: SHA-256 of the new ones }). Opened again: cutOffer() proposes to go on, and puts back the photo cut in the middle.
// A save stopped by the user leaves the same (cut.kept: photo → { k, v }), which follows its pending edits (cutFollow()).
const CUT = 'cut:e', CUT_DAYS = 30;
const cut = { left: new Map(), kept: new Map(), now: null, bad: null, dlg: null };
const cutKey = (it) => inPlaceOf(it) ? it.src.media : undoPath(it);
const cutOf = (it, k) => ({ k, t: Date.now(), edits: it.edits, rename: it.rename, n: it.renameN });
const cutDrop = (keys, ...more) => { for (const k of keys) cut.left.delete(k); return idb('readwrite', s => { for (const k of [...keys].map(k => CUT + k).concat(more)) s.delete(k); }).catch(() => {}); };
const cutOk = () => { cut.now = cut.bad = null; return cutDrop([], 'cut:now', 'cut:file'); };
// One save at a time among the tabs: another one's is not a save cut short
const SAVE_LOCK = 'pm-save';
const saveLocked = (run) => navigator.locks ? navigator.locks.request(SAVE_LOCK, { ifAvailable: true }, run) : run();
const saveElsewhere = async () => !!navigator.locks && (await navigator.locks.query()).held.some(l => l.name === SAVE_LOCK);
const saveOver = () => navigator.locks ? navigator.locks.request(SAVE_LOCK, { mode: 'shared' }, () => {}) : null;
async function cutStart(items) {
  const l = items.map(it => [it, cutKey(it)]).filter(x => x[1]);
  try { await idb('readwrite', s => { for (const [it, k] of l) s.put(cutOf(it, k), CUT + k); }); } catch (e) { console.warn('cut', e); return; }
  for (const [it, k] of l) { cut.kept.set(it, { k, v: it.v }); cut.left.delete(k); }
}
// Before a photo is written over: e = its undo entry, whose copy serves (none: a copy of its own)
async function cutNow(it, e, file, sum) {
  const own = !(e && e.k);
  await idb('readwrite', s => { if (own) s.put(file, 'cut:file'); s.put({ k: cutKey(it), from: own ? 'cut:file' : e.k, sum }, 'cut:now'); }).catch(x => console.warn('cut', x));
}
function cutFollow() {
  if ((state.saving && !saveRun) || !cut.kept.size) return;
  const put = [], del = [];
  for (const [it, x] of cut.kept) {
    if (state.byId.get(it.id) !== it || !isDirty(it)) { del.push(x.k); cut.kept.delete(it); }
    else if (x.v !== it.v) { x.v = it.v; put.push(cutOf(it, x.k)); }
  }
  if (del.length) cutDrop(del);
  if (put.length) idb('readwrite', s => { for (const e of put) s.put(e, CUT + e.k); }).catch(() => {});
}
// At start, before the copies of the last save are sorted out
async function cutLoad() {
  try {
    if (await saveElsewhere()) { if (NIGHT || !window.PhotosMetaApk) return; await saveOver(); } // the app opened while the night's page ends its save
    const now = await idbGet('cut:now'), old = now && await idbGet(now.from);
    if (old) { cut.now = { ...now, from: 'cut:file' }; if (now.from !== 'cut:file') await idb('readwrite', s => { s.put(old, 'cut:file'); s.put(cut.now, 'cut:now'); }); }
    const all = await idb('readonly', s => s.getAll(IDBKeyRange.bound(CUT, CUT + '\uffff'))), late = all.filter(e => Date.now() - e.t > CUT_DAYS * 864e5);
    for (const e of all) if (!late.includes(e)) cut.left.set(e.k, e);
    if (late.length) cutDrop(late.map(e => e.k));
  } catch (e) { console.warn('cut', e); }
  await undoLoad();
}
// The photo that was being written (by: photos by their key): written whole, untouched, or cut in the middle (cut.bad)
async function cutCheck(by) {
  const it = cut.now && by.get(cut.now.k); if (!it) return;
  try {
    const sum = await sha(await snapshotOf(it)), old = await idbGet('cut:file'), e = cut.left.get(cut.now.k);
    if (sum === cut.now.sum) { if (e && e.rename == null) await cutDrop([e.k]); await nqWritten(cut.now.k); await cutOk(); }
    else if (old && sum !== await sha(old)) cut.bad = { it, old };
    else await cutOk();
  } catch (e) { console.warn('cut', e); }
}
let cutReady = null;
async function cutOffer() {
  await cutReady;
  if (state.saving || cut.dlg || (!cut.left.size && !cut.now)) return;
  const by = new Map(state.items.map(it => [cutKey(it), it])); await cutCheck(by);
  const l = [...cut.left.values()].filter(e => by.has(e.k)), bad = cut.bad;
  if (state.saving || cut.dlg || (!l.length && !bad)) return;
  cut.dlg = actionSheet('Enregistrement interrompu', [l.length ? `${plural(l.length, 'photo')} à enregistrer` : '', bad ? `${bad.it.name} coupée pendant l'écriture : elle sera remise comme avant` : ''].filter(Boolean).join(' · '), [
    l.length ? { icon: 'check', label: 'Reprendre', run: () => cutResume(l, by) } : { icon: 'check', label: 'Remettre en état', run: cutRepair },
    l.length ? { icon: 'trash', label: 'Abandonner le reste', danger: true, run: async () => { if (await cutRepair()) cutDrop(l.map(e => e.k)); } } : null], { cancel: 'Plus tard' });
  cut.dlg.addEventListener('close', () => { cut.dlg = null; });
}
async function cutResume(l, by) {
  if (!await cutRepair()) return;
  const items = [];
  for (const e of l) {
    const it = by.get(e.k); if (state.byId.get(it.id) !== it) continue;
    it.edits = { ...e.edits, ...it.edits }; if (it.rename == null) { it.rename = e.rename; it.renameN = e.n; }
    touch(it); cut.kept.set(it, { k: e.k, v: it.v }); cut.left.delete(e.k); items.push(it);
  }
  afterEdit(items); undo.more = true;
  try { await saveAll(); } finally { undo.more = false; }
}
// The photo cut in the middle, as it was before → false: not allowed, or not possible
async function cutRepair() {
  if (!cut.bad) return true;
  const { it, old } = cut.bad, media = inPlaceOf(it) && it.src.media;
  try {
    if (media) {
      if (!await window.PhotosMetaApk.writeAccess([media])) { toast('Android n\'a pas autorisé la modification des photos.', 'error'); return false; }
      await window.PhotosMetaApk.writeMedia(media, old); writtenHere(it, it.src.name || it.name, old);
    } else await putInFolder(it, it.name, old);
  } catch (e) { toast(`${it.name} : ${e.message}`, 'error'); return false; }
  await cutOk(); it.fchk = null; dropBig(it);
  if (state.phone) await phoneAfterSave([it]);
  await readAllMeta([it], { propose: false }); renderGrid(); renderPanel();
  return true;
}
// A deleted file put back in its folder, and among the photos
async function fileBack(e) {
  const data = await idbGet(e.k); if (!data) throw new Error('copie d\'avant introuvable');
  let dir = state.root; for (const p of e.rel.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(p, { create: true });
  const name = await uniqueIn(dir, e.was), fh = await dir.getFileHandle(name, { create: true });
  await writeFile(fh, data);
  return addItem({ name, ext: extOf(name).toLowerCase(), fileHandle: fh, dirHandle: dir, rel: e.rel, dirKey: e.rel || '.' });
}
// Writes a file of the open folder (data null: contents unchanged) and gives it its name (target).
async function putInFolder(it, target, data) {
  if (target !== it.name) {
    target = await uniqueIn(it.dirHandle, target, it.name);
    if (!data && typeof it.fileHandle.move === 'function') await it.fileHandle.move(target);
    else {
      const nh = await it.dirHandle.getFileHandle(target, { create: true });
      await writeFile(nh, data || await snapshotOf(it));
      await it.dirHandle.removeEntry(it.name);
      it.fileHandle = nh;
    }
    setName(it, target);
  } else if (data) await writeFile(it.fileHandle, data);
}

// only: these photos of the night's list, at once
async function saveAll(only = null) {
  const items = only || state.items.filter(isDirty);
  if (!items.length || state.saving) return;
  state.saving = true; updateSaveButton();
  try {
    const when = only ? 'now' : nqCan(items) ? await nqAsk(items) : ''; // '': askSave() asks to confirm
    if (when === 'night') await nqLater(items); else if (when != null) await saveLocked(() => saveNow(items, !!when));
  } finally { state.saving = false; updateSaveButton(); }
}
async function saveNow(items, sure) {
  const to = await askSave(items, sure); if (!to || !await cutRepair()) return; // cut.bad: its copy would be replaced
  // App: a notification follows the save, which goes on when the app is left; stopped there or here, the rest stays to be saved
  saveStart(items.length); const run = saveRun = { left: new Set(items), wrote: new Set(), names: new Map(items.map(it => [it, it.rename])), total: items.length }; updateSaveButton();
  try { faceKeepScans(items); await cutStart(items); await (to.here ? saveShared(items, to) : saveFolder(items)); }
  finally { saveRun = null; jobTell('saves', items.filter(it => !hasEdits(it) || run.wrote.has(it)).length, items.length, 'end'); }
}
function saveStart(n, min = 3) { state.saveStop = false; jobStart('saves', n, () => { state.saveStop = true; }, min); }
async function saveFolder(items) {
  undoBegin();
  const backup = $('#opt-backup').checked;
  const plan = plannedNames();
  let ok = 0; const errors = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (state.saveStop) break;
    saveStatus(items, i);
    try {
      const w = written(it), metaArgs = Object.keys(it.edits).length ? buildArgs(it) : [];
      let target = it.rename != null ? (planOf(plan, it).get(it.id) || it.name) : it.name;
      if (target.toLowerCase() === it.name.toLowerCase()) target = it.name;
      if (!metaArgs.length && target === it.name) { it.rename = null; continue; }
      const file = await snapshotOf(it);

      if (backup || keepsOriginal(it)) {
        const bdir = await it.dirHandle.getDirectoryHandle(BACKUP_DIR, { create: true });
        const bname = await uniqueIn(bdir, it.name);
        await writeFile(await bdir.getFileHandle(bname, { create: true }), file); origDrop();
      }

      let data = null;
      if (metaArgs.length) {
        const res = await etWrite({ file, ext: etExt(it), args: metaArgs, stripMotion: w.edits.motion === false });
        data = res.buf;
      }

      const kept = await undoSave(it, data ? file : null), sum = data && await sha(data);
      if (data) await cutNow(it, kept, file, sum);
      await putInFolder(it, target, data);
      await undoKeep(it, kept, sum);
      savedItem(it, w); ok++;
    } catch (e) {
      errors.push(`${it.name} : ${e.message}`);
    }
  }
  await endSave(items, ok, errors, `${ok} ${savedWord(items)}${backup ? ` (originaux copiés dans « ${BACKUP_DIR} »)` : ''}.`);
  setStatus(countText());
}

function clearEdits(it) { it.edits = {}; it.rename = null; it.renameN = null; touch(it); }
// Given up: back to what waits for the night, if anything does
function dropEdits(it) { if (it.nq && isDirty(it)) nqAttach(it, it.nq.e); else clearEdits(it); }
async function revertAll() {
  if (!await askLose('Les abandonner', laterItems().length)) return;
  for (const it of laterItems()) dropEdits(it); // those being saved go on
  renderGrid(); renderPanel(); updateSaveButton();
}

// ---------------------------------------------------------------------------
// « Cette nuit »: changes validated by the user but written at night, phone charging (Android app)
// ---------------------------------------------------------------------------
// kv 'night:<MediaStore id>' = { k: id, t, due: not before (ms), edits, rename, n, base: keywords the edits started from, chk: it.fchk for
// the repairs, ver: MediaStore version (another one: the ids may have changed), uri, name, rel, size, day, err: why it failed the last time,
// gone: photo not found since (ms) }. The photo keeps the same changes in it.edits, with it.nq = { e, v, ok }: not « dirty » as long as they
// are those of the entry; changed again, it is to be validated again, and the entry waits as it was. Written by nqNight() (page of the night).
const NQ = 'night:', NQ_HOUR = 22, NQ_END = 6, NQ_KEEP = 30 * 864e5;
const nq = { items: new Set(), io: Promise.resolve(), loose: false, timer: 0 }; // loose: entries whose photo is not in the page
const nqId = (it) => it.mid != null ? it.mid : it.src && it.src.media ? Number(it.src.media.split('/').pop()) || null : null;
const nqAll = () => idb('readonly', s => s.getAll(IDBKeyRange.bound(NQ, NQ + '\uffff')));
const nqWrite = (put, del = []) => nq.io = nq.io.catch(() => {}).then(() => idb('readwrite', s => { for (const k of del) s.delete(NQ + k); for (const e of put) s.put(e, NQ + e.k); }));
// Tonight from NQ_HOUR on; validated during the night: at once
function nqDue(now = Date.now(), next = false) {
  const d = new Date(now), h = d.getHours(); if (!next && (h >= NQ_HOUR || h < NQ_END)) return now;
  if (next && h >= NQ_HOUR) d.setDate(d.getDate() + 1);
  return d.setHours(NQ_HOUR, 0, 0, 0);
}
const nqSig = (edits, rename, n) => JSON.stringify([FIELDS.filter(f => f in edits).map(f => [f, edits[f]]), rename ?? null, n ?? null]);
function nqSame(it) {
  const q = it.nq; if (q.v !== it.v) { q.v = it.v; q.ok = nqSig(it.edits, it.rename, it.renameN) === q.sig; }
  return q.ok;
}
// Changes of an entry for the photo as it is now: keywords added / removed, on those the file has today
function nqEdits(e, it) {
  const edits = JSON.parse(JSON.stringify(e.edits)), has = it.meta && it.meta.tags;
  if (edits.tags && e.base && has && !same(has, e.base)) {
    edits.tags = [...new Set([...has.filter(t => !e.base.includes(t) || edits.tags.includes(t)), ...edits.tags.filter(t => !e.base.includes(t))])];
    if (same(edits.tags, has)) delete edits.tags;
  }
  return edits;
}
function nqAttach(it, e, keep = null) { // keep: changes made since, not validated yet
  const edits = nqEdits(e, it);
  it.nq = { e, sig: nqSig(edits, e.rename, e.n) }; nq.items.add(it);
  it.edits = { ...edits, ...(keep ? keep.edits : {}) };
  if (keep && keep.rename != null) { it.rename = keep.rename; it.renameN = keep.n; } else { it.rename = e.rename; it.renameN = e.n; }
  if (e.chk && !it.fchk) it.fchk = e.chk;
  touch(it);
}
const nqOff = (it) => { it.nq = null; nq.items.delete(it); nqTell(); };
const nqWhere = (it) => ({ uri: it.src.media, name: (!state.phone && it.src.name) || it.name, rel: it.rel, size: it.size || 0, day: it.fileDate || '' });
// These photos, as they are changed now, wait for the night
async function nqPut(items) {
  const st = phone.status && phone.status.media ? phone.status : await idx('idxStatus').catch(() => ({})), t = Date.now(), put = [];
  for (const it of items) {
    const old = it.nq && it.nq.e, tags = it.edits.tags && it.meta ? { base: it.meta.tags } : {};
    const e = { k: nqId(it), t, due: nqDue(t), edits: JSON.parse(JSON.stringify(it.edits)), rename: it.rename, n: it.renameN, bak: $('#opt-backup').checked, ver: st.media, ...tags,
      ...(it.edits.fix && it.fchk ? { chk: it.fchk } : {}), ...(state.phone || !old ? nqWhere(it) : { uri: old.uri, name: old.name, rel: old.rel, size: old.size, day: old.day }) };
    it.nq = { e, sig: nqSig(e.edits, e.rename, e.n) }; nq.items.add(it); put.push(e);
  }
  await nqWrite(put); nqTell();
}
// After every change: a photo without any change left leaves the list; renamed or moved on the phone, its entry follows
function nqFollow() {
  if (NIGHT) return;
  const put = [], del = [];
  for (const it of [...nq.items]) {
    if (state.byId.get(it.id) !== it) { nq.items.delete(it); nq.loose = true; nqTell(); continue; } // deleted: found again if it comes back (trash)
    if (saveRun && saveRun.left.has(it)) continue;
    const e = it.nq.e;
    if (!hasEdits(it)) { del.push(e.k); it.nq = null; nq.items.delete(it); }
    else if (state.phone && (e.name !== it.name || e.rel !== it.rel || e.uri !== it.src.media || e.gone)) { Object.assign(e, nqWhere(it), { gone: 0 }); put.push(e); }
  }
  if (put.length || del.length) nqWrite(put, del).catch(x => console.warn('night', x));
  if (del.length || put.length) nqTell();
  const b = $('#act-night'), n = nq.items.size, t = `Enregistrement de nuit : ${plural(n, 'photo')}`;
  b.classList.toggle('hidden', !n); if (n) { $('.n', b).textContent = n; b.title = t; b.setAttribute('aria-label', t); }
}
// The app plans the night's save: not before « at » (0: nothing to do)
function nqTell() {
  clearTimeout(nq.timer); if (NIGHT || !apkIndex()) return;
  nq.timer = setTimeout(async () => {
    try {
      await nq.io; const here = new Set([...nq.items].map(it => it.nq && it.nq.e.k));
      await idx('nightSaves', { at: nqNext((await nqAll()).filter(e => !state.phone || here.has(e.k))) });
    } catch (e) { console.warn('night', e); }
  }, 300);
}
// Next time there is something to do at night, saves and analyses kept for it (0: never)
const nqNext = (l) => { const t = [...l.filter(e => !e.gone), ...Object.values(nightPlan()).filter(p => p.on)].map(e => e.due); return t.length ? t.reduce((a, b) => Math.min(a, b)) : 0; };
// Is this the photo of the entry? Same id in the same MediaStore, else the same file
const nqIs = (e, it, ver) => (e.ver && e.ver === ver) || (it.name === e.name && it.rel === e.rel && (it.fileDate === e.day || it.size === e.size));
// The list read again: at the opening, back in the app (written meanwhile by the night's page), photos added to the index
async function nqLoad() {
  if (NIGHT || !apkIndex()) return;
  await cutReady; await saveOver();
  const st = phone.status && phone.status.media ? phone.status : await idx('idxStatus').catch(() => ({}));
  await nq.io.catch(() => {});
  if (state.saving) return;
  let l; try { l = await nqAll(); } catch (e) { console.warn('night', e); return; }
  const left = new Map(l.map(e => [e.k, e])), changed = [], put = [], del = [];
  for (const it of nq.items) {
    const e = left.get(it.nq.e.k), was = it.nq.e; if (e) { it.nq.e = e; left.delete(e.k); continue; }
    for (const [f, v] of JSON.parse(it.nq.sig)[0]) if (same(it.edits[f], v)) delete it.edits[f]; // written, or given up
    if (it.rename === was.rename) { it.rename = null; it.renameN = null; }
    it.nq = null; nq.items.delete(it); touch(it); changed.push(it);
  }
  nq.loose = false;
  if (left.size) {
    const byId = state.phone ? phone.byMid : new Map(state.items.filter(inPlaceOf).map(it => [nqId(it), it])); let paths = null;
    for (const e of left.values()) {
      let it = byId.get(e.k); if (it && !(state.phone ? nqIs(e, it, st.media) : e.ver === st.media || it.name === e.name)) it = null;
      if (!it && state.phone) {
        paths = paths || new Map(state.items.map(x => [`${x.rel}/${x.name}`, x]));
        it = paths.get(`${e.rel}/${e.name}`); if (it && !nqIs({ ...e, ver: null }, it)) it = null;
      }
      if (!it || it.nq) { if (e.gone && Date.now() - e.gone > NQ_KEEP) del.push(e.k); else nq.loose = true; continue; }
      const id = nqId(it); if (id !== e.k || (e.ver !== st.media && state.phone)) { if (id !== e.k) del.push(e.k); e.k = id; e.ver = st.media; put.push(e); }
      nqAttach(it, e, hasEdits(it) ? { edits: it.edits, rename: it.rename, n: it.renameN } : null); changed.push(it);
    }
  }
  if (put.length || del.length) nqWrite(put, del).catch(x => console.warn('night', x));
  if (changed.length) afterEdit(changed); else if (pendDlg) renderPending();
  nqTell(); nqReport();
}
// What the last night did, told once
async function nqReport() {
  const r = await idbGet('nightdone'); if (!r || document.visibilityState !== 'visible') return;
  await idb('readwrite', s => s.delete('nightdone')).catch(() => {});
  if (r.access) return toast('Enregistrement de nuit impossible : « Accès à tous les fichiers » n\'est plus autorisé.', 'error', { label: 'Autoriser', run: () => allFilesAccess(NQ_WHY).catch(e => toast(e.message, 'error')) });
  if (r.ok) await undoLoad();
  const s = (n) => n > 1 ? 's' : '', t = [`${plural(r.ok, 'photo')} enregistrée${s(r.ok)}`, r.gone ? `${plural(r.gone, 'photo')} introuvable${s(r.gone)} (supprimée${s(r.gone)})` : '', r.bad ? `${r.bad} en erreur` : ''].filter(Boolean).join(' · ');
  toast(`Cette nuit : ${t}`, r.bad ? 'error' : 'ok', r.bad ? { label: 'Voir', run: openPending } : r.ok && undo.last ? { label: 'Annuler', run: undoLast } : null);
}
// Now or tonight → 'now', 'night' or null
const NQ_WHY = 'pour enregistrer vos photos la nuit, sans vous';
const nqCan = (items) => apkIndex() && !!window.PhotosMetaApk.nightSave && items.every(it => inPlaceOf(it) && nqId(it));
// Question with the night among its answers → the value chosen, null when closed. opts: [icon, label, value]
const nqChoose = (title, sub, opts) => new Promise(res => {
  let r = null;
  const d = actionSheet(title, sub, opts.map(([icon, label, v]) => ({ icon, label, run: () => { r = v; res(v); } })));
  d.classList.add('ask'); d.addEventListener('close', () => setTimeout(() => { if (!r) res(null); }, 50));
});
const TONIGHT = ['moon', 'Cette nuit, en charge', 'night'];
const nqAsk = (items) => nqChoose('Enregistrer les modifications ?', filesLabel(items), [['check', 'Enregistrer maintenant', 'now'], TONIGHT]);
// A save stopped by the user: its rest for tonight?
async function nqRest(items) {
  if (!items.length || !nqCan(items)) return;
  if (await nqChoose('Garder le reste pour cette nuit ?', filesLabel(items), [TONIGHT, ['close', 'Non, laisser en attente', 'no']]) !== 'night') return;
  const l = items.filter(it => state.byId.get(it.id) === it && isDirty(it)); if (l.length && !state.saving) await nqLater(l);
}
// An analysis stopped by the user: tonight or not, whatever the settings of the night say. pm.nightPlan = { kind: { on, due } }
const PLAN_NO = 10 * 3600e3, PLAN_YES = 3 * 864e5; // how long the answer holds
const nightPlan = () => Object.fromEntries(Object.entries(lsJson('pm.nightPlan', {})).filter(([, p]) => Date.now() < p.due + (p.on ? PLAN_YES : PLAN_NO)));
const planPut = (m) => lsSet('pm.nightPlan', JSON.stringify(m));
const nightWants = (kind, auto) => { const p = nightPlan()[kind]; return p && Date.now() >= p.due ? p.on : auto; };
let stopped = new Map();
function stopAsk(kind, r) {
  if (NIGHT || !state.phone || !window.PhotosMetaApk.nightSave || r.done >= r.total) return;
  if (!stopped.size) setTimeout(async () => {
    const l = [...stopped]; stopped = new Map();
    const v = await nqChoose('Garder le reste pour cette nuit ?', l.map(([k, x]) => `${JOBS[k]} ${x.done} / ${x.total}`).join(' · '), [TONIGHT, ['close', 'Non, arrêter seulement', 'no']]); if (!v) return;
    planPut({ ...nightPlan(), ...Object.fromEntries(l.map(([k]) => [k, { on: v === 'night', due: nqDue() }])) }); nqTell();
  }, 0);
  stopped.set(kind, { done: r.done, total: r.total });
}
async function nqLater(items) {
  try {
    if (!await allFilesAccess(NQ_WHY)) return toast('Sans cet accès, l\'enregistrement de nuit n\'est pas possible.', 'error');
    await nqPut(items);
  } catch (e) { return toast('Impossible de garder ces modifications pour la nuit : ' + e.message, 'error'); }
  afterEdit(items);
  toast(`${plural(items.length, 'photo')} à enregistrer cette nuit, en charge`, 'ok', { label: 'Voir', run: openPending });
}
// Entry of a photo written, whose name was not to change
async function nqWritten(uri) {
  const it = [...nq.items].find(x => x.src.media === uri), k = Number(String(uri).split('/').pop()), e = it ? it.nq.e : await idbGet(NQ + k);
  if (!e || e.rename != null || e.uri !== uri) return;
  await nqWrite([], [e.k]).catch(() => {}); if (it) { clearEdits(it); nqOff(it); }
}
// The night's page: writes what is due, oldest first → { s: photos written, left }. A photo deleted since is passed over, one that fails
// waits for the next night with its error.
async function nqNight(until) {
  const apk = window.PhotosMetaApk; let s = 0, all = [];
  const tell = async () => { all = await nqAll(); const at = nqNext(all); await idx('nightSaves', { at }); return { s, left: all.some(e => !e.gone && e.due <= Date.now()) }; };
  all = await nqAll(); if (!all.some(e => e.due <= Date.now())) return tell();
  await cutLoad();
  const st = await idx('idxStatus').catch(() => ({})), done = { ...(await idbGet('nightdone') || { ok: 0, gone: 0 }), t: Date.now(), access: 0 };
  await saveLocked(async (lock) => {
    if (navigator.locks && !lock) return;
    const due = all.filter(e => e.due <= Date.now()).sort((a, b) => a.t - b.t);
    if (!await apk.allFiles()) { done.access = 1; await nqWrite(due.map(e => ({ ...e, due: nqDue(Date.now(), true) }))); return; }
    const add = (r) => { const p = phoneProps(r); return state.items.find(x => x.mid === p.mid) || addItem(p); };
    const find = async (l, how) => { const out = []; for (let i = 0; i < l.length; i += 400) out.push(...(await idx('idxFind', { [how]: l.slice(i, i + 400) })).rows.map(add)); return out; };
    const cutId = cut.now ? [Number(String(cut.now.k).split('/').pop())] : [], byId = new Map((await find([...due.map(e => e.k), ...cutId], 'ids')).map(it => [it.mid, it]));
    if (cut.now) { await cutCheck(new Map(state.items.map(it => [it.src.media, it]))); if (cut.bad && !await cutRepair()) return; if (cut.now && !byId.has(cutId[0])) await cutOk(); }
    let items = [], lost = [];
    for (const e of due) { const it = byId.get(e.k); if (it && nqIs(e, it, st.media)) items.push([it, e]); else lost.push(e); }
    if (lost.length) { // the same file under another id (MediaStore made anew), else deleted
      const l = lost, at = new Map((await find(l.map(e => [e.rel, e.name]), 'paths')).map(it => [`${it.rel}/${it.name}`, it]));
      for (const e of l) { const it = at.get(`${e.rel}/${e.name}`); if (it && nqIs({ ...e, ver: null }, it)) { items.push([it, e]); lost = lost.filter(x => x !== e); } }
      done.gone += lost.filter(e => !e.gone).length;
      const old = lost.filter(e => e.gone && Date.now() - e.gone > NQ_KEEP).map(e => e.k);
      await nqWrite(lost.filter(e => !old.includes(e.k)).map(e => ({ ...e, gone: e.gone || Date.now() })), old);
    }
    // Written by another save meanwhile: no entry any more
    const still = new Set((await nqAll()).map(e => e.k)); items = items.filter(([, e]) => still.has(e.k));
    if (!items.length) return;
    const list = items.map(x => x[0]), entry = new Map(items), take = (it) => { const e = entry.get(it); nqAttach(it, e); };
    state.saving = true; saveStart(list.length, 1);
    try {
      await faceStamps(); faceKeepScans(list);
      list.forEach(take);
      if (list.some(it => it.rename != null)) { await hydrate(list, { quiet: true }); list.forEach(take); }
      saveRun = { left: new Set(list), wrote: new Set(), names: new Map(list.map(it => [it, it.rename])), total: list.length };
      undo.more = !!(undo.last && undo.last.night && Date.now() - undo.last.t < 12 * 3600e3); undoBegin(); undo.run.night = 1;
      const plan = plannedNames(); let wrote = [];
      const reindex = async () => { if (wrote.length) await idx('idxReindex', { uris: wrote }).catch(e => console.warn('reindex', e)); wrote = []; };
      for (const [i, it] of list.entries()) {
        if (state.saveStop || Date.now() > until) break;
        if (it.meta.light) { const lot = list.slice(i, i + READ_MAX); await hydrate(lot, { quiet: true }); lot.forEach(take); }
        jobTell('saves', i, list.length); const e = entry.get(it);
        try {
          if (hasEdits(it)) await saveInPlace(it, plan, e.bak);
          wrote.push(it.src.media); s++; done.ok++; await nqWrite([], [e.k]);
        } catch (x) {
          console.warn('night', it.name, x);
          const here = await idx('idxFind', { ids: [it.mid] }).then(r => r.rows.length, () => 1);
          if (here) await nqWrite([{ ...e, err: String(x.message || x), due: nqDue(Date.now(), true) }]); else { done.gone++; await nqWrite([{ ...e, gone: Date.now() }]); }
        }
        saveRun && saveRun.left.delete(it);
        if (wrote.length >= 100) await reindex();
      }
      await reindex(); await undoEnd();
    } finally { saveRun = null; state.saving = false; jobTell('saves', s, list.length, 'end'); }
  });
  done.bad = (await nqAll()).filter(e => e.err && !e.gone).length;
  if (done.ok || done.gone || done.bad || done.access) await idbSet('nightdone', done);
  state.items = []; state.byId.clear(); nq.items.clear(); touch(); // the analyses read the index again
  return tell();
}

// ---------------------------------------------------------------------------
// Pending changes: the list of every unsaved change, each one can be undone on its own
// ---------------------------------------------------------------------------
const FIELD_LABELS = { date: 'Date et heure', offset: 'Fuseau horaire', title: 'Titre', desc: 'Légende', rating: 'Note',
  author: 'Auteur', rights: 'Copyright', tags: 'Mots-clés', gps: 'Coordonnées GPS', place: 'Lieu', faces: 'Personnes',
  motion: 'Photo animée', rename: 'Nom du fichier' };
const PENDING_FIELDS = [...FIELDS, 'rename'];
const itemLabel = (it) => it.rel ? `${it.rel}/${it.name}` : it.name;
function showVal(f, v, it) {
  const trunc = (t) => t.length > 90 ? t.slice(0, 89) + '…' : t;
  switch (f) {
    case 'date': return v ? fmtDate(v) : '(aucune)';
    case 'offset': return v ? fmtOff(offsetToMin(v)) : '(aucun)';
    case 'title': case 'desc': case 'rights': return v ? `« ${trunc(v)} »` : '(vide)';
    case 'rating': return v ? '★'.repeat(v) : '(aucune)';
    case 'author': return v && v.length ? v.join('; ') : '(aucun)';
    case 'gps': return v ? `${v.lat}, ${v.lon}${v.alt != null ? ` · ${v.alt} m` : ''}` : '(aucune)';
    case 'place': { const t = v ? [v.sublocation, v.city, v.state, v.country].filter(Boolean).join(', ') : ''; return t || '(vide)'; }
    case 'faces': { const n = (v || []).map(x => x.name || 'sans nom'); return n.length ? `${n.length} visage${n.length > 1 ? 's' : ''} : ${n.join(', ')}` : '(aucun)'; }
    case 'motion': return v === false ? 'mouvement supprimé (photo fixe)' : 'photo animée';
    default: return String(v ?? '');
  }
}
// The pending changes of one file: [{ f, from, to }] and, for keywords, [{ f: 'tags', tag, add }] one per keyword.
function pendingOf(it, plan) {
  const out = [];
  for (const f of FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(it.edits, f)) continue;
    const orig = it.meta ? it.meta[f] : undefined, v = it.edits[f];
    if (f === 'fix') { for (const k of v || []) out.push({ f, k, from: FIX_LABELS[k] ? 'à réparer' : k === 'gps' && !cur(it, 'gps') ? '0, 0' : 'copies différentes', to: FIX_LABELS[k] ? 'réécrit' : k === 'gps' && !cur(it, 'gps') ? 'effacée' : 'partout la valeur affichée' }); continue; }
    if (f === 'tags') {
      const o = new Set(orig || []), n = new Set(v || []);
      for (const t of n) if (!o.has(t)) out.push({ f, tag: t, add: true });
      for (const t of o) if (!n.has(t)) out.push({ f, tag: t, add: false });
      if (!out.some(x => x.f === 'tags')) out.push({ f, from: 'ordre des mots-clés', to: 'modifié' });
    } else out.push({ f, from: showVal(f, orig, it), to: showVal(f, v, it) });
  }
  if (it.rename != null) out.push({ f: 'rename', from: it.name, to: (plan || plannedNames()).get(it.id) || it.name });
  return out;
}
function undoChange(it, ch) {
  if (ch.f === 'rename') { it.rename = null; it.renameN = null; return; }
  if (ch.f === 'fix') { setFix(it, ch.k, false); return; }
  if (ch.f === 'tags' && ch.tag) {
    const tags = cur(it, 'tags') || [];
    putTags(it, ch.add ? tags.filter(t => t !== ch.tag) : [...new Set([...tags, ch.tag])]);
    return;
  }
  withAutoTags(it, ch.f, () => { delete it.edits[ch.f]; });
}
function pendingTotal() { const plan = plannedNames(); return state.items.filter(isDirty).reduce((n, it) => n + pendingOf(it, plan).length, 0); }

let pendDlg = null, pendBy = 'photo'; const pendFold = new Set(); // folded groups: 'photo|id', 'field|kind of change'
function openPending() {
  if (pendDlg) { renderPending(); return; }
  const d = pendDlg = openSheet({ cls: 'wide', id: 'pendlg', onClose: () => { pendDlg = null; } });
  pendFold.clear(); pendFold.add('run'); if (laterItems().length) pendFold.add('night'); renderPending(); d.showModal();
}
// While a save runs: its progress in the window, whose list follows from time to time
let pendDrawn = 0;
function pendTick() {
  if (!pendDlg || !saveRun) return;
  const el = $('#pendrun', pendDlg); if (!el || (!pendFold.has('run') && Date.now() - pendDrawn > 4000)) renderPending(); else el.textContent = pendRunText();
}
const pendRunText = () => `En cours d'enregistrement · ${saveRun.total - saveRun.left.size} / ${saveRun.total}`;
function renderPending() {
  const d = pendDlg; if (!d) return;
  const keep = d.scrollTop; d.textContent = '';
  const plan = plannedNames();
  const byLabel = (l) => l.sort((a, b) => itemLabel(a).localeCompare(itemLabel(b), 'fr', { numeric: true })).map(it => [it, pendingOf(it, plan)]);
  const items = laterItems(), changes = byLabel(items), run = saveRun; pendDrawn = Date.now();
  const waits = [...nq.items].filter(it => !isDirty(it) && !(run && run.left.has(it))); // for the night
  const total = changes.reduce((n, [, c]) => n + c.length, 0);
  const done = async (affected) => { // a change to the night's list needs no new « Enregistrer »
    const l = affected.filter(it => waits.includes(it) && hasEdits(it)); if (l.length) await nqPut(l).catch(e => toast(e.message, 'error'));
    afterEdit(affected); renderPending(); };
  const undoBtn = (title, run) => h('button', { class: 'more', title, onclick: (e) => { e.stopPropagation(); run(); } }, icon('undo'));
  const nameBtn = (it) => h('button', { class: 'text pname', title: 'Afficher cette photo', onclick: () => {
    const back = backTo(d, 'Modifications', openPending); d.close(); showOne(it, back);
  } }, itemLabel(it));
  const change = (it, ch) => ch.tag
    ? h('span', { class: 'pchg' }, h('span', { class: ch.add ? 'padd' : 'prem' }, ch.add ? `+ ${ch.tag}` : `− ${ch.tag}`))
    : h('span', { class: 'pchg' }, h('span', { class: 'pfrom' }, ch.from), ' → ', h('span', { class: 'pto' }, ch.to));
  d.append(sheetHead('Modifications en attente', run ? 'Une modification faite sur une photo en cours part avec elle ; celles des autres photos attendent le prochain « Enregistrer ».' :
    total ? `${items.length} fichier${items.length > 1 ? 's' : ''} · ${total} modification${total > 1 ? 's' : ''}. Rien n'est écrit dans les fichiers avant « Enregistrer » ; ↶ annule une modification.`
      : waits.length ? '' : 'Aucune modification en attente.'));
  const keys = [];
  // One group: its title folds it
  const group = (key, title, n, act, rows) => {
    key = part + pendBy + '|' + key; keys.push(key);
    const closed = pendFold.has(key), t = closed ? 'Déplier' : 'Replier';
    return h('div', { class: 'card2' + (closed ? ' closed' : '') },
      h('div', { class: 'phead' }, h('button', { class: 'icon pfold', title: t, 'aria-label': t, 'aria-expanded': String(!closed), onclick: () => { flipIn(pendFold, key); renderPending(); } }, icon('chevdown')),
        title, closed && n ? h('span', { class: 'cnt' }, String(n)) : null, act),
      closed ? null : h('ul', { class: 'flat' }, rows()));
  };
  // List of these changes, as chosen (Par photo / Par type); night: those of the night's list
  let part = '';
  const list = (changes, night = false) => {
    part = night ? 'n|' : '';
    const body = h('div', { class: 'pendbody' });
    if (pendBy === 'photo') {
      for (const [it, chs] of changes) {
        body.append(group(it.id, h('div', { class: 'grow' }, nameBtn(it), night && it.nq.e.err ? h('div', { class: 'small perr' }, 'Échec la nuit dernière : ' + it.nq.e.err) : null), chs.length,
            [night ? h('button', { class: 'more', title: 'Enregistrer cette photo maintenant', 'aria-label': 'Enregistrer cette photo maintenant', disabled: state.saving || null, onclick: () => saveAll([it]) }, icon('check')) : null,
              h('button', { class: 'ghost small', title: 'Tout annuler pour ce fichier', onclick: () => { dropEdits(it); done([it]); } }, 'Tout annuler')],
          () => chs.map(ch => h('li', {},
            h('div', { class: 'grow' }, h('div', { class: 'plbl' }, ch.f === 'fix' ? fixLabel(ch.k) : FIELD_LABELS[ch.f]), change(it, ch)),
            undoBtn('Annuler cette modification', () => { undoChange(it, ch); done([it]); })))));
      }
    } else {
      // One block per kind of change; keywords: one block per keyword added or removed
      const groups = new Map();
      for (const [it, chs] of changes) for (const ch of chs) {
        const k = ch.tag ? `tags|${ch.add ? '+' : '-'}|${ch.tag}` : ch.k ? `${ch.f}|${ch.k}` : ch.f;
        if (!groups.has(k)) groups.set(k, { ch, list: [] });
        groups.get(k).list.push([it, ch]);
      }
      const order = (k) => PENDING_FIELDS.indexOf(k.split('|')[0]);
      for (const [k, { ch, list }] of [...groups].sort((a, b) => order(a[0]) - order(b[0]) || byFr(a[0], b[0]))) {
        const title = ch.tag ? `Mot-clé ${ch.add ? 'ajouté' : 'retiré'} : ${ch.tag}` : ch.f === 'fix' ? `${fixLabel(ch.k)} (correction)` : FIELD_LABELS[ch.f];
        const n = list.length;
        body.append(group(k, h('b', { class: 'grow' }, title, h('span', { class: 'cnt' }, ` · ${n} fichier${n > 1 ? 's' : ''}`)), 0,
            h('button', { class: 'ghost small', onclick: () => { for (const [it, c] of list) undoChange(it, c); done(list.map(x => x[0])); } },
              n > 1 ? `Annuler pour les ${n}` : 'Annuler'),
          () => list.map(([it, c]) => h('li', {},
            h('div', { class: 'grow' }, nameBtn(it), c.tag ? null : h('div', {}, change(it, c))),
            undoBtn('Annuler pour ce fichier', () => { undoChange(it, c); done([it]); })))));
      }
    }
    return body;
  };
  const pendPart = (key, id, title, ...acts) => { // a part of the window: its title folds it → folded?
    const closed = pendFold.has(key), t = closed ? 'Déplier' : 'Replier', flip = () => { flipIn(pendFold, key); renderPending(); };
    d.append(h('div', { class: 'phead pendsec' }, h('button', { class: 'icon pfold' + (closed ? ' closed' : ''), title: t, 'aria-label': t, 'aria-expanded': String(!closed), onclick: flip }, icon('chevdown')), h('b', { id, onclick: flip }, title), ...acts));
    return closed;
  };
  if (run) {
    const closed = pendPart('run', 'pendrun', pendRunText());
    if (!closed) d.append(list(byLabel([...run.left].filter(isDirty))));
    d.append(h('div', { class: 'phead pendsec' }, h('b', { id: 'pendnext' }, total ? `Ensuite · ${plural(items.length, 'fichier')}, ${plural(total, 'modification')}` : 'Ensuite · rien pour l\'instant')));
  }
  if (total) d.append(list(changes));
  if (waits.length) {
    const closed = pendPart('night', 'pendnight', `Cette nuit · ${plural(waits.length, 'fichier')}`,
      h('button', { class: 'more', title: 'Retirer toute la liste', 'aria-label': 'Retirer toute la liste', onclick: async () => { if (await askSheet('Abandonner les enregistrements de cette nuit ?', plural(waits.length, 'photo'), { icon: 'undo', label: 'Les abandonner', danger: true })) { waits.forEach(clearEdits); done(waits); } } }, icon('undo')),
      h('button', { class: 'ghost small', disabled: state.saving || null, onclick: () => { d.close(); saveAll(waits); } }, 'Maintenant'));
    if (!closed) d.append(list(byLabel(waits), true));
  }
  d.append(h('div', { class: 'frow' },
    total ? h('button', { class: 'ghost danger', onclick: () => { d.close(); revertAll(); } }, 'Tout annuler') : null,
    h('button', { class: 'ghost', onclick: () => d.close() }, 'Fermer'),
    total ? h('button', { class: 'save', disabled: state.saving || null, onclick: () => { d.close(); saveAll(); } }, `Enregistrer (${items.length})`) : null));
  if (total || waits.length) footTools(d, segBtns([['photo', 'Par photo'], ['field', 'Par type', 'Par type de modification']], pendBy, (v) => { pendBy = v; d.scrollTop = 0; renderPending(); }), foldAllBtn(keys, pendFold, renderPending));
  d.scrollTop = keep;
}

// ---------------------------------------------------------------------------
// « Vérifier »: mistakes found in the metadata, each with its corrections (pending edits, like any other)
// ---------------------------------------------------------------------------
// The same value kept in several fields of the file that do not agree: { field: [{ src, v }] }, v ≠ the value shown
// (parseMeta's). A missing copy is not a conflict; IPTC copies cut at their maximum length are equal.
const CK_IPTC = { title: 64, desc: 2000, rights: 128, author: 32, sublocation: 32, city: 32, state: 32, country: 64, tags: 64 };
const CK_CAMERA_TEXT = /^(samsung|olympus digital camera|sony dsc|dcim.*|digital camera|kodak.*digital.*|minolta digital camera|exif_jpeg_\S+|default|cof|nor|hdr\w*|binary comment)$/i;
const ckNorm = (s) => String(s ?? '').normalize('NFC').replace(/\r\n?/g, '\n').trim();
const ckBytes = (s) => new TextEncoder().encode(s).length;
const ckSame = (a, b, max) => a === b || (!!max && a.startsWith(b) && ckBytes(b) >= max - 3);
function conflictsOf(o, m) {
  const out = {};
  const add = (f, src, v) => { const l = out[f] || (out[f] = []); if (!l.some(x => same(x.v, v))) l.push({ src, v }); };
  // Date and time zone (videos: QuickTime holds UTC, not compared)
  if (!m.video && m.date && (o['ExifIFD:DateTimeOriginal'] || o['ExifIFD:CreateDate'])) {
    const local = dtMs(m.date), off = offsetToMin(m.offset);
    const test = (src, s) => {
      const p = parseDateStr(s); if (!p) return;
      const l = dtMs(p.date), po = offsetToMin(p.offset);
      if (/ 00:00:00$/.test(p.date) && p.date.slice(0, 10) === m.date.slice(0, 10)) return; // day only
      if (Math.abs(l - local) < 60000) { if (src === 'XMP' && po != null && off != null && po !== off) add('offset', src, p.offset); return; }
      if (po != null && off != null && Math.abs(l - po * 60000 - local + off * 60000) < 60000) return; // same instant
      add('date', src, p.date);
    };
    test('XMP', str(o['XMP-exif:DateTimeOriginal'])); test('XMP', str(o['XMP-photoshop:DateCreated']));
    if (o['IPTC:DateCreated']) test('IPTC', `${str(o['IPTC:DateCreated'])} ${str(o['IPTC:TimeCreated']) || '00:00:00'}`);
  }
  // Texts
  const text = (f, list) => { for (const [src, k, max] of list) { const v = ckNorm(str(o[k])); if (v && m[f] && !ckSame(ckNorm(m[f]), v, max) && !(f === 'desc' && CK_CAMERA_TEXT.test(v))) add(f, src, v); } };
  text('title', [['XMP', 'XMP-dc:Title'], ['IPTC', 'IPTC:ObjectName', CK_IPTC.title], ['Windows', 'IFD0:XPTitle']]);
  text('desc', [['XMP', 'XMP-dc:Description'], ['EXIF', 'IFD0:ImageDescription'], ['IPTC', 'IPTC:Caption-Abstract', CK_IPTC.desc]]);
  text('rights', [['XMP', 'XMP-dc:Rights'], ['EXIF', 'IFD0:Copyright'], ['IPTC', 'IPTC:CopyrightNotice', CK_IPTC.rights]]);
  if (m.author.length) {
    const mine = m.author.map(ckNorm), split = (v) => arr(v).flatMap(s => s.split(';')).map(ckNorm).filter(Boolean);
    for (const [src, v, max] of [['XMP', arr(o['XMP-dc:Creator'])], ['EXIF', split(o['IFD0:Artist'])], ['IPTC', arr(o['IPTC:By-line']), CK_IPTC.author], ['Windows', split(o['IFD0:XPAuthor'])]]) {
      const l = [...new Set(v.map(ckNorm))]; if (!l.length) continue;
      if (l.length === mine.length && l.every(x => mine.some(a => ckSame(a, x, max)))) continue;
      if (same(l.flatMap(x => split(x)).sort(), mine.flatMap(x => split(x)).sort())) continue;
      add('author', src, l);
    }
  }
  if (m.rating) for (const [src, k] of [['XMP', 'XMP-xmp:Rating'], ['EXIF', 'IFD0:Rating']]) {
    const r = Math.round(Number(o[k])); if (r > 0 && r <= 5 && r !== m.rating) add('rating', src, r);
  }
  // Keywords: every flat keyword is a level of a full path (Lightroom also lists the parents), and every path ends in the flat lists
  if (m.tags.length) {
    const key = (s) => ckNorm(s).toLowerCase(), paths = m.tags.map(key), levels = new Set(paths.flatMap(t => [t, ...t.split('/')])), extra = [], diff = [];
    const flat = (src, l, max) => {
      const got = l.map(key);
      const more = l.filter((x, i) => !levels.has(got[i]) && !(max && ckBytes(x) >= max - 3 && [...levels].some(v => v.startsWith(got[i]))));
      const lost = m.tags.filter((_, i) => { const t = paths[i], leaf = t.slice(t.lastIndexOf('/') + 1); return !got.some(g => g === t || ckSame(leaf, g, max)); });
      if (more.length) extra.push(...more.map(ckNorm));
      if (more.length || lost.length) diff.push({ src, more: more.map(ckNorm), lost });
      return more.length > 0 || lost.length > 0;
    };
    let bad = [];
    for (const [src, v, max] of [['XMP', arr(o['XMP-dc:Subject'])], ['IPTC', arr(o['IPTC:Keywords']), CK_IPTC.tags], ['Windows', arr(o['IFD0:XPKeywords']).flatMap(s => s.split(';')).map(s => s.trim()).filter(Boolean)]])
      if (v.length && flat(src, v, max)) bad.push(src);
    for (const [src, v] of [['Lightroom', arr(o['XMP-lr:HierarchicalSubject']).map(t => t.split('|').join('/'))]]) {
      if (!v.length) continue;
      const got = v.map(key), more = v.filter((x, i) => !paths.some(t => t === got[i] || t.startsWith(got[i] + '/')));
      const lost = m.tags.filter((_, i) => !got.includes(paths[i]));
      if (more.length || lost.length) { bad.push(src); extra.push(...more.map(ckNorm)); diff.push({ src, more: more.map(ckNorm), lost }); }
    }
    if (bad.length) {
      // A flat keyword that is the end of an added full path is not added twice
      const seen = new Set(), all = [...new Set(extra)].sort((a, b) => b.split('/').length - a.split('/').length)
        .filter(x => { const k = key(x); if (seen.has(k)) return false; for (const p of [k, ...k.split('/')]) seen.add(p); return true; });
      out.tags = [{ src: bad.join(', '), v: all.length ? [...m.tags, ...all] : null, diff }];
    }
  }
  const place = {};
  for (const [f, x, i] of [['sublocation', PM_SUBLOC[0], PM_SUBLOC[1]], ['city', PM_CITY[0], PM_CITY[1]], ['state', PM_STATE[0], PM_STATE[1]], ['country', PM_COUNTRY[0], PM_COUNTRY[1]]]) {
    const a = ckNorm(str(o[x])), b = ckNorm(str(o[i])); if (a && b && !ckSame(a, b, CK_IPTC[f])) place[f] = b;
  }
  if (Object.keys(place).length) add('place', 'IPTC', { ...m.place, ...place });
  const num = (k) => (str(o[k]) === '' ? NaN : Number(o[k]));
  const la = num('XMP-exif:GPSLatitude'), lo = num('XMP-exif:GPSLongitude');
  if (m.gps && isFinite(la) && isFinite(lo) && !(la === 0 && lo === 0) && kmBetween(m.gps, { lat: la, lon: lo }) > 0.1) add('gps', 'XMP', { lat: round6(la), lon: round6(lo), alt: m.gps.alt });
  // A position written as 0,0 (read as « no position »)
  if (!m.gps && [['GPS:GPSLatitude', 'GPS:GPSLongitude'], ['XMP-exif:GPSLatitude', 'XMP-exif:GPSLongitude']].some(([a, b]) => num(a) === 0 && num(b) === 0)) m.gps0 = true;
  return Object.keys(out).length ? out : null;
}
// The real type of a file whose extension says something else: extension to use, or null.
const CK_TYPES = { JPEG: ['jpg', 'jpeg'], HEIC: ['heic', 'heif', 'hif'], HEIF: ['heic', 'heif', 'hif'], PNG: ['png'], TIFF: ['tif', 'tiff'], WEBP: ['webp'], DNG: ['dng'],
  MP4: VIDEO_EXTS, MOV: VIDEO_EXTS, M4V: VIDEO_EXTS, '3GP': VIDEO_EXTS, M2TS: MTS_EXTS };
function realExtOf(it, raw) {
  const l = CK_TYPES[str((raw || {})['File:FileType']).toUpperCase()];
  return l && !l.includes(extOf(it.name).toLowerCase()) ? l[0] : null;
}
// Extension given to ExifTool, which refuses to write a file whose name says another type
const etExt = (it) => (it.meta && it.meta.realExt) || it.ext;

// Corrections that are not a change of value (edits.fix): a field written again everywhere, or a repair
// (REPAIRS, 'required', 'version', 'video', 'vzone').
const hasFix = (it, k) => (it.edits.fix || []).includes(k);
function setFix(it, k, on = true) {
  const l = (it.edits.fix || []).filter(x => x !== k); if (on) l.push(k);
  setEdit(it, 'fix', l.length ? l : null);
}
const FIX_LABELS = { exif: 'Structure EXIF', xmp: 'Bloc XMP', iptc: 'Bloc IPTC', digest: 'Empreinte IPTC (IPTCDigest)', required: 'Champs EXIF obligatoires', version: 'Version EXIF déclarée', video: 'Adresse de la vidéo', vzone: 'Fuseau pour la Galerie Samsung' };
// A block written again whose loss cannot be ruled out: the original is copied whatever the setting says
const keepsOriginal = (it) => ['exif', 'xmp', 'iptc'].some(k => {
  if (!hasFix(it, k)) return false;
  const c = it.fchk, f = c && c.fix[k]; if (!f || realLost(it, f.lost).length) return true;
  return k === 'exif' && !!(c.warn.exif || c.warn.maker || f.left.exif || f.left.maker);
});
const fixLabel = (k) => FIX_LABELS[k] || FIELD_LABELS[k];

// --- Automatic keywords (Paramètres): a field gives the keyword « start/value ». Library entry autotags[field] = { p: start, s: label }.
// Filling a field follows it in the keywords (withAutoTags, from setEdit); « Vérifier » lists the photos where they differ.
// A deeper keyword (Ville/Paris/Paris 15) is right for Paris, but the value's own keyword (Ville/Paris) must be there too.
const placeField = (k, label) => ({ label, f: 'place', get: it => [(cur(it, 'place') || {})[k]],
  put: (it, v) => setEdit(it, 'place', { ...EMPTY_PLACE, ...cur(it, 'place'), [k]: v }) });
const AUTO_FIELDS = {
  sublocation: placeField('sublocation', 'Lieu précis'), city: placeField('city', 'Ville'), state: placeField('state', 'Région / État'), country: placeField('country', 'Pays'),
  author: { label: 'Auteur', f: 'author', get: it => cur(it, 'author') || [], put: (it, v) => setEdit(it, 'author', [v]) },
  year: { label: 'Année', f: 'date', get: it => { const p = dtParts(cur(it, 'date')); return p ? [String(p[0])] : []; } },
  brand: { label: 'Marque', get: it => [brandOf(it)] }, camera: { label: 'Appareil', get: it => [camOf(it)] },
};
function autoRules() {
  const c = lib().autotags, out = [];
  for (const k of Object.keys(AUTO_FIELDS)) if (c[k] && !c[k].del && c[k].p) out.push({ k, p: c[k].p, F: AUTO_FIELDS[k] });
  return out;
}
const autoSig = () => autoRules().map(r => r.k + '=' + r.p).concat([...autoMem().links.values()].map(l => l.tag || '')).join('|');
// « / » and « | » separate the levels of a keyword: not kept inside a value
const autoVals = (it, r) => [...new Set(r.F.get(it).map(v => String(v || '').replace(/\s*[/|]\s*/g, '-').trim()).filter(Boolean))];
const autoHas = (t, r, v) => fold(t).split('/').slice(r.p.split('/').length).includes(fold(v));
const autoIs = (t, r, v) => autoHas(t, r, v) && fold(leafOf(t)) === fold(v);
// Keyword of a value: the level of a deeper keyword that says it, else start/value
function autoPath(own, r, v) {
  const t = own.find(x => autoHas(x, r, v)); if (!t) return `${r.p}/${v}`;
  const l = t.split('/'), n = r.p.split('/').length; return l.slice(0, n + 1 + l.slice(n).findIndex(x => fold(x) === fold(v))).join('/');
}
const autoUnder = (t, p) => fold(t).startsWith(fold(p) + '/');
// Keywords under the start of a rule, without those of a rule whose start is deeper
const autoOwn = (tags, r, rules) => tags.filter(t => autoUnder(t, r.p) && !rules.some(x => autoUnder(x.p, r.p) && (autoUnder(t, x.p) || fold(t) === fold(x.p))));
// Keywords put back in their first state are no longer an edit, whatever their order
function putTags(it, next) {
  const orig = (it.meta && it.meta.tags) || [];
  if (next.length === orig.length && next.every(t => orig.includes(t))) { delete it.edits.tags; touch(it); } else setEdit(it, 'tags', next);
}
// change() modifies a field: the keyword of a value taken away goes, the one of a new value comes (as it was in the file, else start/value).
function withAutoTags(it, field, change) {
  const rules = it.meta && (field === 'place' || field === 'author' || field === 'date') ? autoRules() : [], mine = rules.filter(r => r.F.f === field);
  const linked = it.meta && field === 'place' ? linkTags(it) : [];
  const before = mine.map(r => autoVals(it, r));
  change();
  const links = it.meta && field === 'place' ? linkTags(it) : [];
  if (!mine.length && !linked.length && !links.length) return;
  const old = cur(it, 'tags') || []; let tags = old;
  mine.forEach((r, i) => {
    const now = autoVals(it, r), has = (l, v) => l.some(x => fold(x) === fold(v));
    const gone = before[i].filter(v => !has(now, v)), come = now.filter(v => !has(before[i], v)); if (!gone.length && !come.length) return;
    const off = new Set(autoOwn(tags, r, rules).filter(t => gone.some(v => autoHas(t, r, v)) && !now.some(v => autoHas(t, r, v))));
    tags = tags.filter(t => !off.has(t));
    for (const v of come) {
      tags = [...new Set([...tags, ...autoOwn(it.meta.tags || [], r, rules).filter(t => autoHas(t, r, v))])];
      const own = autoOwn(tags, r, rules);
      // Field back to the file's value: its keywords as they were
      if (own.some(t => autoIs(t, r, v)) || (own.some(t => autoHas(t, r, v)) && !(field in it.edits))) continue;
      const t = autoPath(own, r, v); addKnownTag(t); tags = [...tags, t];
    }
  });
  if (linked.some(t => !links.includes(t))) tags = tags.filter(t => !linked.includes(t) || links.includes(t));
  for (const t of links) if (!linked.includes(t) && !tags.some(x => under(x, t)) && (field in it.edits || (it.meta.tags || []).includes(t))) { addKnownTag(t); tags = [...tags, t]; }
  if (tags !== old && !same(tags, old)) putTags(it, tags);
}
// Photos whose keywords do not say what the field says (an empty field says nothing)
function findAutoTags(k, list) {
  const rules = autoRules(), r = rules.find(x => x.k === k); if (!r) return [];
  const mates = rules.filter(x => fold(x.p) === fold(r.p)), out = [], linked = new Set([...autoMem().links.values()].map(l => l.tag));
  for (const it of list) {
    const vals = autoVals(it, r); if (!vals.length) continue;
    const tags = cur(it, 'tags') || [], own = autoOwn(tags, r, rules), miss = vals.filter(v => !own.some(t => autoIs(t, r, v)));
    // Several fields under the same start: a keyword is wrong only when all of them are filled and none says it
    const said = mates.map(x => autoVals(it, x)), bad = said.every(l => l.length) ? own.filter(t => !linked.has(t) && !said.flat().some(v => autoHas(t, r, v))) : [];
    if (!miss.length && !bad.length) continue;
    const add = miss.map(v => autoPath(own, r, v)), seg = bad.length === 1 && vals.length === 1 && miss.length ? bad[0].split('/').slice(r.p.split('/').length) : [];
    out.push({ it, add, bad, from: `${r.F.label} : ${vals.join('; ')} · ${bad.length ? 'mot-clé : ' + bad.join(', ') : 'mot-clé absent : ' + add.join(', ')}`, to: [
      { k: 'fix', label: 'Corriger le mot-clé', text: [...add.map(t => '+ ' + t), ...bad.map(t => '− ' + t)].join('  '), hint: 'corriger le mot-clé', run: () => { putTags(it, [...tags.filter(t => !bad.includes(t)), ...add]); add.forEach(t => addKnownTag(t)); } },
      ...(r.F.put && seg.length === 1 ? [{ k: 'field', label: 'Corriger le champ', text: `${r.F.label} : ${seg[0]}`, hint: 'garder le mot-clé', run: () => r.F.put(it, seg[0]) }] : [])] });
  }
  return out;
}
async function openAutoTags() {
  await ignTake();
  const d = openSheet({ calm: true, id: 'autotagdlg' });
  // Changed in place: leaving a field for this button must not take it away under the finger
  const txt = h('span', {}), note = h('span', { class: 'note' }), btn = h('button', { class: 'sheetbtn', 'data-k': 'check', onclick: () => { d.close(); openCheck('auto-'); } }, icon('search'), txt, note), foot = h('div', { class: 'sheetacts' }, btn);
  const count = () => {
    const l = checkScope().filter(it => it.meta), rules = autoRules(), n = new Set(rules.flatMap(r => findAutoTags(r.k, l).filter(e => !ckIgnored('auto-' + r.k, e)).map(e => e.it.id))).size;
    foot.classList.toggle('hidden', !l.length || !rules.length); btn.disabled = !n;
    txt.textContent = n ? 'Voir les photos à corriger' : 'Toutes les photos sont conformes'; note.textContent = n ? plural(n, 'photo') : '';
  };
  const links = h('div', { class: 'sheetsec fsec', 'data-k': 'links' }), drawLinks = () => {
    const l = [...autoMem().links].sort((a, b) => byFr(a[1].p, b[1].p));
    const f = h('select', { 'aria-label': 'Champ' }, PLACE_F.map(k => h('option', { value: k }, PLACE_L[k]))), v = h('input', { type: 'text', class: 'grow', placeholder: 'Valeur', 'aria-label': 'Valeur' }), t = h('input', { type: 'text', class: 'grow', placeholder: 'Mot-clé', 'aria-label': 'Mot-clé', list: 'dl-autotags' });
    attachSuggest(v); v.more = () => [...new Set(autoMem().seen[f.value].map(x => x.v))].map(x => ({ v: x, text: x }));
    const add = () => { const a = v.value.trim(), b = cleanPath(t.value); if (!a || !b) return (a ? t : v).focus(); addKnownTag(b); putLink(f.value, a, b); drawLinks(); count(); };
    links.replaceChildren(...[h('div', { class: 'flabel' }, 'Un lieu donne un mot-clé'),
      h('div', { class: 'row' }, h('button', { class: 'ghost', 'data-k': 'compare', onclick: () => { d.close(); openLinks(); } }, icon('search'), 'Comparer lieux et mots-clés')),
      l.length ? h('div', { class: 'xlist' }, ...l.map(([k, e]) => h('div', { class: 'xrow' }, h('span', { class: 't' }, `${PLACE_L[k.slice(0, k.indexOf('|'))] || ''} : ${e.p}`),
        h('button', { class: 'more', title: 'Retirer', 'aria-label': `Retirer : ${e.p}`, onclick: () => { libDel('autotags', 'lien|' + k); drawLinks(); count(); } }, icon('close'))))) : null,
      h('div', { class: 'row one apartadd' }, f, v), h('div', { class: 'row one apartadd' }, t, h('button', { class: 'io', title: 'Ajouter', 'data-k': 'addlink', onclick: add }, icon('plus')))].filter(Boolean));
  };
  drawLinks();
  d.append(sheetHead('Mots-clés automatiques', 'Début du mot-clé pour chaque champ (« / » : niveaux)'),
    h('div', { class: 'sheetsec orderlist' }, tagList('dl-autotags'), ...Object.entries(AUTO_FIELDS).map(([k, F]) => {
      const e = lib().autotags[k], inp = h('input', { type: 'text', class: 'grow', list: 'dl-autotags', 'data-k': k, 'aria-label': F.label, value: e && !e.del ? e.p : '' });
      inp.addEventListener('change', () => {
        const p = cleanPath(inp.value); inp.value = p; if (p === (autoRules().find(r => r.k === k) || { p: '' }).p) return;
        if (p) libPut('autotags', k, { p, s: F.label }); else libDel('autotags', k);
        count();
      });
      return h('label', { class: 'orderrow autorow' }, h('span', { class: 'autolbl' }, F.label), inp, h('span', { class: 'muted' }, '/ …'));
    })), links, foot, closeRow(d));
  count(); d.showModal();
}

// Problems: k, label, find(items) → [{ it, from, to: [{ k, label (of « Tout… »), text, run() }], sig? }]
const CK_FIELDS = ['date', 'offset', 'tags', 'title', 'desc', 'author', 'rights', 'rating', 'gps', 'place'];
const CK_CONFLICT = { date: 'Dates contradictoires', offset: 'Fuseaux contradictoires', tags: 'Mots-clés contradictoires', title: 'Titres contradictoires', desc: 'Légendes contradictoires',
  author: 'Auteurs contradictoires', rights: 'Copyrights contradictoires', rating: 'Notes contradictoires', gps: 'Positions contradictoires', place: 'Lieux contradictoires' };
const ckOffset = (r) => fmtOff(offsetToMin(r));
// Explanations shown with each problem: [what is wrong, what it changes for the user, what the correction does]
const CK_READ = 'Chaque logiciel lit une copie différente : ';
const CK_FIXALL = 'La valeur choisie est écrite dans tous les champs, les autres valeurs sont remplacées.';
const CK_INFO = {
  mts: ['Ce n\'est pas une erreur : les caméscopes enregistrent en AVCHD (.mts, .m2ts). Aucun mot-clé, lieu, titre ou auteur ne peut être écrit dans ce format.', 'La vidéo ne peut pas être classée comme les autres, et certains téléphones et navigateurs ne la lisent pas.', 'Un MP4 est créé à côté, sans recompression : chaque image et chaque son sont recopiés tels quels, avec la date, le fuseau, l\'appareil et la position s\'ils sont dans le .mts. Le MP4 est relu et comparé avant d\'être gardé. Le .mts n\'est jamais supprimé : il reste à sa place ou va dans « _originaux », au choix.'],
  face: ['La photo n\'a pas pu être ouverte pour y chercher les visages : fichier abîmé, vide, ou format que l\'appareil ne sait pas décoder.', 'Aucun visage n\'y est proposé. Le reste (date, lieu, mots-clés) n\'est pas touché.', '« Réessayer » relance l\'analyse. Si la photo ne s\'affiche pas non plus avec « Voir la photo », l\'image elle-même est abîmée : reprenez une version saine. L\'analyse repart seule si le fichier change.'],
  cut: ['La fin du fichier manque : copie, téléchargement ou synchronisation interrompus.', 'Le bas de la photo peut être gris ou absent, et certains logiciels refusent de l\'ouvrir. Une vidéo peut ne pas se lire.', 'L\'image manquante n\'est plus dans le fichier : rien ne peut la recréer. Reprenez une version saine (historique des versions OneDrive, téléphone, appareil photo) ; « Copier le nom » aide à la retrouver.'],
  exif: ['L\'EXIF est le bloc du fichier qui contient la date, l\'appareil, les réglages et la position. Il fonctionne comme un sommaire : chaque ligne indique où se trouve une information. Ici, une ligne au moins renvoie au mauvais endroit, ou à un endroit illisible.', 'Les logiciels ne réagissent pas tous pareil : certains retrouvent l\'information, d\'autres n\'affichent plus la date, l\'appareil ou la position. Un prochain enregistrement peut échouer ou aggraver les dégâts. L\'image n\'est pas abîmée.', 'Le bloc EXIF est reconstruit avec tout ce qui est encore lisible ; ce qui serait perdu est indiqué sur le bouton. L\'image, les mots-clés et la vidéo d\'une photo animée ne changent pas. L\'original est toujours copié dans « _originaux », par sécurité.'],
  video: ['Une photo animée Samsung en HEIC contient une courte vidéo, et un bloc Samsung qui indique à quel endroit du fichier elle commence. Un enregistrement a changé la taille des métadonnées : la vidéo s\'est déplacée, mais l\'endroit indiqué est resté l\'ancien.', 'La vidéo est intacte et cette page la lit. Un logiciel qui se fie à l\'endroit indiqué, peut-être la Galerie Samsung, peut ne plus lire le mouvement.', 'Seul l\'endroit indiqué est corrigé. La photo, la vidéo, la date, la position et les mots-clés ne changent pas.'],
  vzone: ['Une vidéo enregistre son heure en temps universel (UTC), et son fuseau à part. Le fuseau destiné à la Galerie Samsung a été écrit sous un nom incomplet : il manque « com. » au début. L\'erreur vient d\'une ancienne version de cette page.', 'La Galerie Samsung ne trouve pas le fuseau et affiche l\'heure du fuseau actuel du téléphone : une vidéo prise à 11:16 à São Tomé s\'affiche à 6:16 à Washington. Les autres logiciels ne sont pas touchés.', 'Seul le nom de ce champ est corrigé. L\'heure, le fuseau, l\'image et le son ne changent pas.'],
  vnozone: ['La vidéo contient son fuseau, mais pas dans le champ que lit la Galerie Samsung. C\'est normal pour une vidéo d\'iPhone ou d\'un autre appareil : seuls les téléphones Samsung l\'écrivent.', 'La Galerie Samsung affiche l\'heure du fuseau actuel du téléphone : une vidéo prise à 11:16 à São Tomé s\'affiche à 6:16 à Washington. Les autres logiciels ne sont pas touchés.', 'Le fuseau indiqué ci-dessous est ajouté dans ce champ. L\'heure, l\'image et le son ne changent pas. Si ce fuseau est faux, corrigez-le d\'abord avec « Modifier ».'],
  digest: ['« IPTCDigest » est l\'empreinte des champs IPTC. Elle ne correspond plus : un logiciel a modifié l\'IPTC sans la mettre à jour.', 'Photoshop, Lightroom et d\'autres croient l\'IPTC plus récent que le XMP : ils peuvent afficher un ancien titre, une ancienne légende ou d\'anciens mots-clés, puis les réécrire.', 'L\'empreinte est recalculée. Aucun titre, mot-clé ni autre valeur ne change. Si des champs se contredisent aussi, corrigez-les d\'abord.'],
  xmp: ['Le XMP est le bloc de texte qui contient les mots-clés, le titre, les visages et la note. Son contenu est là, mais sa mise en forme ne respecte pas la norme.', 'Les logiciels tolérants lisent tout. Les plus stricts peuvent ignorer une partie des mots-clés, des visages ou de la note.', 'Le bloc XMP est réécrit dans la bonne forme avec les valeurs lisibles ; ce qui changerait est indiqué sur le bouton. L\'original est copié dans « _originaux » s\'il y a un risque de perte, ou si l\'option « Copie des originaux » est activée.'],
  iptc: ['L\'IPTC est l\'ancien bloc de légendes de la presse : il garde une copie du titre, de la légende, des mots-clés et du lieu. Un de ses champs est trop long, mal placé ou mal codé.', 'Seuls les logiciels qui lisent l\'IPTC sont concernés : ils peuvent couper ou ignorer ce champ. Les autres lisent la copie du bloc XMP quand elle existe.', 'Le bloc IPTC est réécrit proprement, avec les accents en UTF-8 ; ce qui changerait est indiqué sur le bouton. L\'original est copié dans « _originaux » s\'il y a un risque de perte, ou si l\'option « Copie des originaux » est activée.'],
  order: ['Les informations EXIF (date, appareil, réglages) sont présentes, mais mal rangées : champ en double, mauvais ordre ou format inattendu.', 'Presque tous les logiciels les lisent quand même. Les plus stricts peuvent ignorer le champ concerné.', 'Le bloc EXIF est réécrit dans le bon ordre, avec les mêmes valeurs. L\'original est copié dans « _originaux » s\'il y a un risque de perte, ou si l\'option « Copie des originaux » est activée.'],
  maker: ['Chaque marque d\'appareil ajoute un bloc à elle, au format non public (réglages internes, objectif, mode…). Ce bloc a été déplacé ou coupé, souvent par un logiciel de retouche, et ses repères internes ne tombent plus juste.', 'Seuls ces réglages internes peuvent être mal lus, surtout par les logiciels de la marque. Date, lieu, mots-clés et image ne sont pas touchés.', 'Le bloc EXIF est réécrit en recalant ces données quand c\'est possible. L\'original est toujours copié dans « _originaux », par sécurité.'],
  version: ['Chaque photo annonce la version de la norme EXIF qu\'elle suit. Celle-ci annonce une version ancienne, alors qu\'elle contient des champs créés dans une version plus récente (liste ci-dessous). Ces champs sont corrects : c\'est seulement le numéro annoncé qui est faux. Un appareil ou un logiciel a sans doute ajouté les champs sans changer ce numéro.', 'Aucun effet visible dans les logiciels courants. En théorie, un logiciel très strict pourrait ignorer les champs de la liste.', 'Seul le numéro de version (ExifVersion) est remplacé, par une version qui prévoit ces champs. Les champs de la liste, la date, la position et l\'image ne changent pas.'],
  required: ['La norme EXIF demande que quelques champs techniques soient toujours présents, par exemple les dimensions ou la résolution. Il en manque (liste ci-dessous), souvent parce qu\'un logiciel ne les a pas écrits.', 'Aucun effet visible dans les logiciels courants : ils se passent de ces champs.', 'Les champs manquants sont ajoutés : les vraies dimensions de l\'image, et pour les autres une valeur standard. Rien d\'autre ne change.'],
  value: ['Certains champs n\'acceptent que des valeurs prévues par la norme (par exemple un numéro pour chaque mode de flash). Ici, un champ contient une valeur hors de cette liste.', 'Le champ concerné s\'affiche « inconnu » ou vide. Les autres données restent lisibles.', 'La page ne peut pas deviner la bonne valeur, qui n\'est pas dans le fichier : « Détail » montre le champ, et « Modifier » permet de saisir la position ou la date si c\'est elle.'],
  other: ['ExifTool, l\'outil qui contrôle les fichiers, signale une anomalie rare que la page ne sait pas classer. Son message d\'origine, en anglais, est affiché ci-dessous.', 'Il dépend de l\'anomalie et du logiciel utilisé : la page ne peut pas le dire d\'avance.', 'Pas de correction automatique. « Détail » montre toutes les données du fichier. Enregistrer une modification du champ concerné suffit souvent à le réécrire.'],
  orig: ['Ce n\'est pas une erreur : avant une réparation ou un enregistrement, la page a copié le fichier d\'origine dans le sous-dossier « _originaux ». Cette copie est toujours là.', 'La photo existe en double et prend de la place. L\'original reste utile tant que vous n\'avez pas vérifié la photo actuelle.', '« Comparer » montre les deux images et toutes les informations qui diffèrent. Si tout est bon, « Supprimer l\'original » n\'efface que la copie, jamais la photo actuelle.'],
  ext: ['L\'extension du nom ne correspond pas au vrai format du fichier.', 'Windows, OneDrive ou la Galerie peuvent refuser d\'ouvrir la photo, ou ne pas afficher de vignette.', 'Seule l\'extension du nom change. L\'image et les métadonnées restent identiques.'],
  gps0: ['La position enregistrée est 0, 0 : un point au large de l\'Afrique, écrit quand l\'appareil n\'avait pas de GPS.', 'Les cartes de Google Photos, digiKam ou Lightroom placent la photo dans l\'océan.', '« Effacer » retire la fausse position ; « Modifier » permet de choisir la vraie.'],
  'c-date': ['La date n\'est pas la même dans l\'EXIF, le XMP et l\'IPTC.', CK_READ + 'la photo peut être classée à deux dates.', CK_FIXALL],
  'c-offset': ['L\'heure est la même partout, mais le fuseau diffère entre l\'EXIF et le XMP.', 'L\'heure peut être décalée dans les logiciels qui utilisent le fuseau (Google Photos, Lightroom), et l\'ordre des photos changer.', 'Le fuseau choisi est écrit partout. L\'heure affichée ne change pas.'],
  'c-tags': ['Les listes de mots-clés (digiKam, Lightroom, XMP, IPTC, Windows) ne contiennent pas les mêmes mots.', 'Une recherche peut trouver la photo dans un logiciel et pas dans un autre. Un mot-clé supprimé peut réapparaître.', '« Compléter partout » écrit les mots-clés affichés dans toutes les listes, aucun n\'est perdu. S\'il y a des mots en trop : « Garder les affichés » les supprime partout, « Tout réunir » les ajoute aux vôtres. L\'ancienne liste Windows (XPKeywords) est vidée : Windows lit alors la liste XMP.'],
  'c-title': ['Le titre n\'est pas le même partout.', CK_READ + 'l\'Explorateur Windows, digiKam et Lightroom peuvent montrer un titre différent.', CK_FIXALL],
  'c-desc': ['La légende n\'est pas la même partout.', CK_READ + 'une ancienne légende peut réapparaître ailleurs.', CK_FIXALL],
  'c-author': ['L\'auteur n\'est pas le même partout.', CK_READ + 'la photo peut être créditée à la mauvaise personne.', CK_FIXALL],
  'c-rights': ['La mention de copyright n\'est pas la même partout.', CK_READ + 'une mention périmée peut être publiée.', CK_FIXALL],
  'c-rating': ['Le nombre d\'étoiles diffère entre le XMP et l\'EXIF.', 'L\'Explorateur Windows et Lightroom ou digiKam n\'affichent pas la même note, et les filtres par note se contredisent.', CK_FIXALL],
  'c-gps': ['La position EXIF et la position XMP sont à plus de 100 mètres l\'une de l\'autre.', 'La photo n\'est pas au même endroit selon la carte utilisée.', CK_FIXALL],
  'c-place': ['Le lieu, la ville, la région ou le pays diffèrent entre le XMP et l\'IPTC.', 'Un regroupement par ville ou par pays change selon le logiciel.', CK_FIXALL],
  date: ['La date est dans le futur, avant 1990, ou loin de celle écrite dans le nom du fichier.', 'La photo est mal classée dans la chronologie et dans les regroupements par mois. L\'horloge de l\'appareil était peut-être déréglée.', 'La date choisie est écrite dans l\'EXIF, le XMP et l\'IPTC. La date du fichier est moins sûre : c\'est celle de sa dernière modification.'],
  zone: ['Le fuseau enregistré n\'est pas celui du lieu de la photo.', 'L\'heure peut être fausse de plusieurs heures dans les logiciels qui utilisent le fuseau, et la photo passer au jour précédent ou suivant.', '« Même heure » : l\'horloge était à l\'heure locale, seul le fuseau est corrigé. « Heure convertie » : l\'appareil était resté à l\'heure de départ, l\'heure est recalculée.'],
  where: ['La ville, la région ou le pays écrits dans la photo ne correspondent pas à sa position GPS. En France, un département à la place de la région est aussi signalé. Un nom que la base ne connaît pas (petit village, ancienne région) n\'est pas signalé, et près d\'une limite les deux côtés sont acceptés.', 'La photo est rangée au mauvais endroit dans les regroupements et les recherches par lieu, alors que la carte la montre ailleurs.', 'Seuls les champs faux sont remplacés, d\'après la ville connue la plus proche ; le lieu précis ne change pas, et les mots-clés liés au lieu suivent. Si c\'est la position qui est fausse, « Modifier » permet de la changer.'],
  far: ['La photo est très loin de celles prises juste avant et juste après par le même appareil.', 'Elle apparaît au mauvais endroit sur la carte, et dans la mauvaise ville ou le mauvais pays.', 'La position (et le lieu) de la photo la plus proche dans le temps est reprise. Vérifiez-la si vous étiez en déplacement.'],
  tags: ['Le même mot-clé existe sous plusieurs écritures (majuscules, espaces).', 'Il apparaît plusieurs fois dans la liste, et une recherche ne trouve qu\'une partie des photos.', 'L\'écriture la plus utilisée remplace les autres.'],
  enc: ['Les accents sont écrits dans un ancien codage (Windows) au lieu d\'UTF-8. Les lettres sont intactes.', 'La page les lit correctement, mais d\'autres logiciels affichent « ? », « � » ou des signes étranges.', 'Le même texte est réécrit en UTF-8 dans tous les champs. Aucun mot ne change.'],
  chars: ['Des accents ont été remplacés par « Ã© », « � » ou « ? » par un logiciel.', 'Le texte s\'affiche mal partout, et une recherche avec le bon accent ne trouve pas la photo.', '« Ã© » est décodé à coup sûr. Pour « � » et « ? », la lettre est perdue : la proposition vient de vos autres textes ou de mots français courants. Relisez-la, ou tapez le bon texte.'],
  people: ['Un visage porte un nom, mais ce nom manque dans les mots-clés.', 'Les logiciels qui ne lisent pas les visages (Explorateur Windows, Google Photos…) ne trouvent pas la photo avec ce nom.', 'Le nom est ajouté aux mots-clés, sous « Personnes ». Le visage ne change pas.'],
};
for (const [k, F] of Object.entries(AUTO_FIELDS)) CK_INFO['auto-' + k] = [`Le champ « ${F.label} » et le mot-clé prévu dans Paramètres ▸ Mots-clés automatiques ne disent pas la même chose, ou le mot-clé manque. Un sous-mot-clé plus précis n'est pas une erreur, mais il ne remplace pas le mot-clé lui-même.`,
  'Une recherche ou un regroupement par mot-clé ne donne pas les mêmes photos que par le champ.', '« Corriger le mot-clé » ajoute celui du champ et retire celui qui le contredit.' + (F.put ? ' « Garder le mot-clé » change au contraire le champ.' : '')];
const CK_SEC = { ext: 'Renommer', gps0: 'Localisation', 'c-date': 'Date et heure de prise de vue', 'c-offset': 'Fuseau horaire', 'c-tags': 'Mots-clés', 'c-title': 'Titre et légende', 'c-desc': 'Titre et légende',
  'c-author': 'Auteur et droits', 'c-rights': 'Auteur et droits', 'c-rating': 'Titre et légende', 'c-gps': 'Localisation', 'c-place': 'Localisation', date: 'Date et heure de prise de vue', zone: 'Fuseau horaire',
  far: 'Localisation', where: 'Localisation', tags: 'Mots-clés', people: 'Personnes', enc: null, ...Object.fromEntries(Object.keys(AUTO_FIELDS).map(k => ['auto-' + k, 'Mots-clés'])) };
const FIELD_SEC = (f) => (Object.entries(SECTION_FIELDS).find(([, l]) => l.includes(f)) || [])[0];
// Warnings of the file check: kind → repair (REPAIRS in check.js); minor: no visible effect, shown on demand
// A date or a zone still to be saved writes the Samsung zone by itself
const zoneKept = (it) => !('date' in it.edits) && !('offset' in it.edits);
const CK_TECH = [['exif', 'Structure EXIF abîmée', 'exif'], ['digest', 'Empreinte IPTC périmée (IPTCDigest)', 'digest'], ['xmp', 'Bloc XMP mal formé', 'xmp'], ['iptc', 'Bloc IPTC mal formé', 'iptc'],
  ['video', 'Photo animée : vidéo mal localisée', 'video'], ['vzone', 'Vidéo : fuseau ignoré par la Galerie Samsung', 'vzone', false, zoneKept], ['vnozone', 'Vidéo : fuseau absent pour la Galerie Samsung', 'vzone', false, (it) => zoneKept(it) && !!cur(it, 'offset')], ['order', 'EXIF mal rangé', 'exif'], ['maker', 'Données du fabricant déplacées', 'exif', true], ['value', 'Valeurs non prévues par la norme', null, true], ['version', 'Version EXIF déclarée trop ancienne', 'version', true], ['required', 'Champs EXIF obligatoires absents', 'required', true], ['other', 'Autres avertissements', null]];
const techCheck = ([k, label, rep, minor, when]) => ({ k, label, minor, tech: true, find: (l) => l.filter(it => it.fchk && it.fchk.warn[k] && !(rep && hasFix(it, rep)) && (!when || when(it))).map(it => {
  const w = it.fchk.warn[k], r = rep && it.fchk.fix[rep], cures = r && (r.left[k] || 0) < w.length, lost = r ? realLost(it, r.lost).map(t => t.split(':').pop()) : [];
  return { it, from: k === 'vnozone' ? `fuseau de la vidéo : ${ckOffset(cur(it, 'offset'))}` : ckWarnText(k, w), raw: w.map(ckRawText), to: cures ? [lost.length
    ? { k: 'force', label: 'Réparer quand même', text: 'Réparer quand même', hint: `perdu ou modifié : ${lost.slice(0, 8).join(', ')}${lost.length > 8 ? '…' : ''}`, run: () => setFix(it, rep) }
    : { k: 'fix', label: 'Réparer', text: 'Réparer', hint: r.left[k] ? `${w.length - r.left[k]} sur ${w.length} avertissements` : 'aucune donnée lisible perdue', run: () => setFix(it, rep) }] : [] };
}) });
// ExifTool's sentences of the two most common warnings, in French
const CK_TAGS = { LensInfo: 'focales et ouvertures de l\'objectif', LensMake: 'marque de l\'objectif', LensModel: 'modèle de l\'objectif', LensSerialNumber: 'numéro de série de l\'objectif', OwnerName: 'propriétaire de l\'appareil',
  SerialNumber: 'numéro de série de l\'appareil', OffsetTime: 'fuseau horaire de la modification', OffsetTimeOriginal: 'fuseau horaire de la prise de vue', OffsetTimeDigitized: 'fuseau horaire de la numérisation',
  SensitivityType: 'type de sensibilité ISO', RecommendedExposureIndex: 'sensibilité ISO conseillée', CompositeImage: 'photo assemblée à partir de plusieurs vues',
  ExifVersion: 'version de la norme EXIF', ComponentsConfiguration: 'ordre des couleurs', ColorSpace: 'espace de couleurs', FlashpixVersion: 'version du format Flashpix', YCbCrPositioning: 'placement des couleurs', XResolution: 'résolution horizontale',
  YResolution: 'résolution verticale', ResolutionUnit: 'unité de résolution', GPSVersionID: 'version des champs GPS', ExifImageWidth: 'largeur de l\'image', ExifImageHeight: 'hauteur de l\'image' };
// Sizes repeated in the EXIF of a JPEG, where the standard does not allow them: the picture and its thumbnail hold their own
// (ExifIFD: put there by mistake, its own fields are ExifImageWidth / ExifImageHeight). Thumbnail put in IFD0 by mistake
// (Compression, OtherImage): moved to its place by the repair. OffsetSchema: note of Windows, wrong once the block is written again.
const idleLoss = (it, g1, tag) => tag === 'OffsetSchema' || (['jpg', 'jpeg'].includes(etExt(it))
  && ((/^(IFD[01]|ExifIFD)$/.test(g1) && /^Image(Width|Height)$/.test(tag)) || (g1 === 'IFD0' && /^(Compression|OtherImage)$/.test(tag))));
const realLost = (it, l) => l.filter(t => { const [g, n] = t.split(':'); return !idleLoss(it, g, n); });
function ckRawText(w) {
  const m = /tag 0x[0-9a-f]+ (\w+) requires ExifVersion (\d\d)(\d)(\d)/.exec(w), a = !m && /^(?:\[minor\] )?Missing required .*tag 0x[0-9a-f]+ (\w+)$/i.exec(w), t = m || a; if (!t) return w;
  return `${t[1]}${CK_TAGS[t[1]] ? ` (${CK_TAGS[t[1]]})` : ''} : ${m ? `existe depuis EXIF ${+m[2]}.${m[3]}${m[4] === '0' ? '' : m[4]}` : 'absent'}`;
}
function ckWarnText(k, w) {
  const names = [...new Set(w.map(x => (/(?:0x[0-9a-f]+ |for |MakerNotes:|IFD\d?:|IPTC )(\w+)(?: too long.*| overlaps.*| is .*)?$/i.exec(x) || [])[1]).filter(Boolean))];
  const what = { exif: 'illisible', order: 'concerné', maker: 'concerné', required: 'absent', value: 'concerné' }[k];
  return what && names.length ? `${what}${names.length > 1 ? 's' : ''} : ${names.join(', ')}` : null;
}
// find looks at each photo on its own (end: entries completed with the whole list), or whole: at the list as a whole.
// « Réessayer » of one photo or of all: one analysis for those asked together
let faceAgainL = null;
function faceAgain(it) {
  if (!faceAgainL) { faceAgainL = []; Promise.resolve().then(() => { const l = faceAgainL; faceAgainL = null; if (faceRun.on) return toast('Une analyse est déjà en cours.'); faceRetry(l); }); }
  faceAgainL.push(it);
}
// Keywords that differ: the ones shown, then what each list lacks (+) or has too much (−); what is left at the end is on the buttons.
const leafList = (l) => [...new Set(l.map(leafOf))].join(', ');
const leftText = (l) => `restera partout : ${leafList(l)}`;
const TAG_LISTS = { XMP: 'XMP', IPTC: 'IPTC', Windows: 'Windows (XPKeywords)', Lightroom: 'Lightroom' };
const tagDiff = (shown, diff) => () => h('div', { class: 'ckdiff' }, h('div', {}, h('b', {}, 'Affichés dans la page : '), leafList(shown)),
  ...diff.map(({ src, more, lost }) => h('div', { 'data-src': src }, h('b', {}, `${TAG_LISTS[src]} : `),
    lost.length ? [h('span', { class: 'muted' }, 'il manque '), h('span', { class: 'padd' }, leafList(lost))] : null, lost.length && more.length ? ' · ' : null,
    more.length ? [h('span', { class: 'muted' }, 'en trop '), h('span', { class: 'pmore' }, more.join(', '))] : null)));
const CHECKS = [
  { k: 'mts', label: 'Vidéo de caméscope à convertir (.mts)', find: (l) => l.filter(it => isMts(it) && !convertedOf(it)).map(it => ({ it, from: null, to: [{ k: 'fix', label: 'Convertir', text: 'Convertir en MP4', hint: 'même image, même son', run: () => convertSoon(it) }] })) },
  { k: 'cut', label: 'Fichier incomplet', tech: true, find: (l) => l.filter(it => it.fchk && it.fchk.cut).map(it => ({ it, from: null, to: [] })) },
  { k: 'face', label: 'Visages non analysés', tech: true, find: (l) => l.filter(faceErrOf).map(it => ({ it, from: null, raw: [faceErrOf(it).m], to: [{ k: 'fix', label: 'Réessayer', text: 'Réessayer', hint: 'analyser de nouveau', run: () => faceAgain(it) }] })) },
  techCheck(CK_TECH[0]),
  { k: 'ext', label: 'Mauvaise extension', find: (l) => l.filter(it => it.meta.realExt && it.rename == null).map(it => ({ it, from: null,
    to: [{ k: 'fix', label: 'Corriger', text: `.${extOf(it.name)} → .${it.meta.realExt}`, hint: 'renommer', run: () => { it.rename = '[nom]'; touch(it); } }] })) },
  { k: 'enc', label: 'Accents mal encodés', find: (l) => l.flatMap(it => {
    const f = (it.meta.lat || []).filter(x => !(x in it.edits) && !hasFix(it, x)); if (!f.length) return [];
    return [{ it, from: f.map(x => FIELD_LABELS[x]).join(', '), to: [{ k: 'fix', label: 'Réécrire en UTF-8', text: f.map(x => showVal2(x, cur(it, x), it)).join(' · '), hint: 'réécrire en UTF-8', run: () => { for (const x of f) setFix(it, x); } }] }];
  }) },
  { k: 'chars', label: 'Accents abîmés', find: findBrokenTexts, end: mendAccents },
  { k: 'gps0', label: 'Position 0,0', find: (l) => l.filter(it => it.meta.gps0 && !cur(it, 'gps') && !hasFix(it, 'gps')).map(it => ({ it, from: null, to: [{ k: 'fix', label: 'Effacer', text: 'Effacer', hint: 'sans position', run: () => setFix(it, 'gps') }] })) },
  ...CK_FIELDS.map(f => ({ k: 'c-' + f, label: CK_CONFLICT[f], find: (l) => l.filter(it => it.meta.alt && it.meta.alt[f] && !(f in it.edits) && !hasFix(it, f)).map(it => {
    const v = cur(it, f), alts = it.meta.alt[f];
    if (f === 'tags') return { it, from: `différents dans ${alts[0].src}`, diff: tagDiff(v, alts[0].diff || []), to: [{ k: 'keep', label: 'Garder les affichés', text: showVal2(f, v, it), show: alts[0].v ? 'Garder les affichés' : 'Compléter partout', hint: leftText(v), run: () => setFix(it, f) },
      ...(alts[0].v ? [{ k: 'all', label: 'Tout réunir', text: '+ ' + alts[0].v.slice(v.length).join(', '), show: 'Tout réunir', hint: leftText(alts[0].v), run: () => setEdit(it, f, alts[0].v) }] : [])] };
    return { it, from: null, to: [{ k: 'keep', label: 'Garder les affichées', text: showVal2(f, v, it), hint: 'affichée dans la page', run: () => setFix(it, f) },
      ...alts.map(a => ({ k: a.src, label: `Prendre ${a.src}`, text: showVal2(f, a.v, it), hint: `lue dans ${a.src}`, run: () => setEdit(it, f, a.v) }))] };
  }) })),
  { k: 'date', label: 'Date suspecte', find: findBadDates },
  { k: 'zone', label: 'Fuseau différent de la position', find: (l) => l.flatMap(it => {
    const z = gpsZoneOf(it), p = dtParts(cur(it, 'date')), off = cur(it, 'offset');
    if (!z || !z.zone || !p || !off || (it.meta.alt && it.meta.alt.offset)) return [];
    const a = zoneResult(it, z.zone, false), b = zoneResult(it, z.zone, true);
    if (!a || !b || a.offset === off || b.offset === off) return [];
    const put = (r) => () => { setEdit(it, 'date', r.date); setEdit(it, 'offset', r.offset); };
    return [{ it, from: `${fmtDate(cur(it, 'date'))} ${ckOffset(off)} · ${z.city}`, to: [
      { k: 'keep', label: 'Garder l\'heure', text: `${fmtDate(a.date)} ${ckOffset(a.offset)}`, hint: 'même heure', run: put(a) },
      { k: 'conv', label: 'Convertir l\'heure', text: `${fmtDate(b.date)} ${ckOffset(b.offset)}`, hint: 'heure convertie', run: put(b) }] }];
  }) },
  { k: 'where', label: 'Ville, région ou pays différent de la position', find: findBadPlaces },
  { k: 'far', label: 'Position improbable', whole: true, find: findFarPositions },
  { k: 'tags', label: 'Mots-clés en double', whole: true, find: findTagVariants },
  ...Object.entries(AUTO_FIELDS).map(([k, F]) => ({ k: 'auto-' + k, label: `${F.label} : mot-clé différent ou absent`, find: (l) => findAutoTags(k, l) })),
  { k: 'people', label: 'Personne sans mot-clé', find: (l) => l.flatMap(it => {
    const leaves = new Set((cur(it, 'tags') || []).map(leafOf)), miss = [...new Set((cur(it, 'faces') || []).map(f => f.name).filter(n => n && !leaves.has(n)))];
    return miss.length ? [{ it, from: null, to: [{ k: 'fix', label: 'Ajouter', text: '+ ' + miss.join(', '), hint: 'ajouter aux mots-clés', run: () => setEdit(it, 'tags', [...(cur(it, 'tags') || []), ...miss.map(n => `${peopleRoot()}/${n}`)]) }] }] : [];
  }) },
  ...CK_TECH.slice(1).map(techCheck),
  { k: 'orig', label: 'Original gardé, à comparer', whole: true, find: findOrigs },
];
const showVal2 = (f, v, it) => f === 'tags' ? (v || []).map(leafOf).join(', ') : showVal(f, v, it);

// Texts of a photo: [{ f, s }]; swap: one of them replaced by another
const CK_TEXTS = ['title', 'desc', 'rights', 'author', 'tags', 'place'];
const ckTexts = (it) => CK_TEXTS.flatMap(f => { const v = cur(it, f); return (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : [v]).filter(Boolean).map(s => ({ f, s: String(s) })); });
function swapText(it, f, a, b) {
  const v = cur(it, f), one = (s) => s === a ? b : s;
  setEdit(it, f, Array.isArray(v) ? [...new Set(v.map(one).filter(Boolean))] : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, s]) => [k, one(s)])) : one(v));
}
// A letter lost inside or at the start of a word: "�", or "?" next to letters (not in a web address)
const CK_LOST = /\ufffd|\p{L}\?\p{L}|(?:^|[\s/('’])\?\p{Ll}/u;
const ckLost = (s) => CK_LOST.test(s) && !/:\/\//.test(s);
const CK_WORDS = ('à âge août après arrivée année années amérique assemblée beauté bébé blé brésil café caféine carré célébration cérémonie château châteaux chênes cinéma cité côte côté créole crèche débat début décembre décoration défilé '
  + 'déjeuner délégation départ déplacement dernière dîner drapé école écoles église élève élèves élysée entrée équipe été étage états étoile étudiant étudiants événement événements exposition famille février fenêtre ferme fête fêtes '
  + 'forêt forêts français française françaises frère frères gâteau goûter grâce guadeloupéen haïti hélicoptère hôpital hôtel île îles intérieur invités jardinière jérusalem journée journées kermesse lycée légion maïs maître marché '
  + 'mariée mariés médaille médiathèque mémoire mémorial mère mères métro montée montréal mosquée musée musées naïf noël nièce opéra orchidée où pâques parlé pêche père pères photographié pièce pièces plongée poème poésie première '
  + 'présentation préfecture préparation président près prés privé qualité québec randonnée réception région régions réunion réunions rentrée répétition république résidence rivière rivières santé scène sécurité séjour séminaire sénat '
  + 'sénégal série société soirée soirées spécial spécialité théâtre thé très trinité université vélo vérité vidéo vietnamien voilà zoé hélène céleste andré rené josé françois françoise frédéric gérard jérôme mélanie noémie rémi stéphane sébastien thérèse valérie léa léo chloé zoë inès aurélie cécile émilie éric étienne élodie élise agnès').split(' ');
function ckVocabulary(list) {
  const m = new Map(), add = (s, n) => { for (const w of String(s).normalize('NFC').toLowerCase().match(/\p{L}+/gu) || []) if (/[^\x00-\x7f]/.test(w)) m.set(w, (m.get(w) || 0) + n); };
  for (const w of CK_WORDS) add(w, 1);
  for (const it of list) for (const { s } of ckTexts(it)) if (!ckLost(s) && unMojibake(s) === s) add(s, 5);
  for (const k of ['tags', 'authors']) for (const s of libKeys(lib(), k)) if (!ckLost(s)) add(s, 5);
  return m;
}
// The text with its lost letters found again in known words, or null when a word stays unknown
function guessAccents(s, vocab) {
  let bad = false;
  const out = s.replace(/[\p{L}?\ufffd]*[?\ufffd][\p{L}?\ufffd]*/gu, (w, at) => {
    if (!/\ufffd/.test(w) && !/\p{L}\?\p{L}|^\?\p{Ll}/u.test(w)) return w; // a real question mark
    const re = new RegExp('^' + w.toLowerCase().replace(/[?\ufffd]+/g, (r) => `([^\\x00-\\x7f]{1,${r.length}})`) + '$', 'u');
    let best = null; for (const [v, n] of vocab) if (re.test(v) && (!best || n > best[1])) best = [v, n];
    if (!best) { bad = true; return w; }
    const letters = re.exec(best[0]).slice(1), caps = w.replace(/[?\ufffd]/g, ''), up = caps.length > 1 && caps === caps.toUpperCase();
    let i = 0;
    return w.replace(/[?\ufffd]+/g, (r, p) => { const l = letters[i++]; return up || (p === 0 && at === 0) ? l.toUpperCase() : l; });
  });
  return bad || out === s ? null : out;
}
function findBrokenTexts(list) {
  return list.map(it => ({ it, texts: ckTexts(it).filter(({ s }) => unMojibake(s) !== s || ckLost(s)) })).filter(x => x.texts.length);
}
function mendAccents(found, list) {
  let vocab = null; const words = () => vocab || (vocab = ckVocabulary(list));
  return found.map(({ it, texts }) => {
    const l = texts.map(t => { const d = unMojibake(t.s), lost = ckLost(d); return { ...t, lost, to: lost ? guessAccents(d, words()) : d }; }), ok = l.filter(t => t.to), sure = ok.every(t => !t.lost);
    return { it, from: l.map(t => t.s).join(' · ').slice(0, 300), texts: l.map(t => ({ f: t.f, s: t.s, v: t.to || t.s })),
      to: ok.length ? [{ k: sure ? 'fix' : 'guess', label: sure ? 'Corriger' : 'Prendre la proposition', text: ok.map(t => t.to).join(' · ').slice(0, 300), hint: sure ? 'décodé à coup sûr' : 'proposition à relire', run: () => { for (const t of ok) swapText(it, t.f, t.s, t.to); } }] : [] };
  });
}
// "Ã‰tÃ©" → "Été": UTF-8 text once read as Windows-1252; the text itself when it is not that.
const CP1252 = new Map([...'€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'].map((c, i) => [c, 0x80 + i]));
function unMojibake(s) {
  if (!/[ÃÂâ][\u0080-\u00bf€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/.test(s)) return s;
  const b = [];
  for (const c of s) { const n = CP1252.get(c) ?? c.codePointAt(0); if (n > 255) return s; b.push(n); }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(b)); } catch { return s; }
}
// In the future, before 1990, or more than a day from the date of the file name (WhatsApp names: day received, ignored)
function findBadDates(list) {
  const max = Date.now() + 864e5, min = Date.UTC(1990, 0, 1), out = [];
  for (const it of list) {
    const d = cur(it, 'date'), p = dtParts(d); if (!p) continue;
    const ms = partsToMs(p), wrong = ms > max || ms < min;
    const n = /-WA\d+/i.test(it.origName) ? null : dateFromName(it.origName), nms = n && dtMs(n.date);
    const named = n && nms <= max && Math.abs(nms - ms) > (n.dayOnly ? 48 : 26) * 36e5;
    if (!wrong && !named) continue;
    const to = [];
    if (named) { const v = n.dayOnly && !wrong ? n.date.slice(0, 11) + d.slice(11) : n.date;
      to.push({ k: 'name', label: 'Prendre la date du nom', text: fmtDate(v), hint: 'nom', run: () => { setEdit(it, 'date', v); if (n.offset) setEdit(it, 'offset', n.offset); } }); }
    const file = it.fileDate || (it.stat && it.stat.mtime ? localDt(it.stat.mtime) : null);
    if (wrong && file && dtMs(file) <= max && dtMs(file) >= min)
      to.push({ k: 'file', label: 'Prendre la date du fichier', text: fmtDate(file), hint: 'fichier', run: () => setEdit(it, 'date', file) });
    out.push({ it, from: fmtDate(d), to });
  }
  return out;
}
// Far from both the previous and the next photo of the same camera, which are close to each other, at an impossible speed
function findFarPositions(list) {
  const cams = new Map();
  for (const it of list) {
    const gps = cur(it, 'gps'), t = gps && timeOf(it); if (!t) continue;
    addTo(cams, it.meta.camera || '', { it, gps, t: t.utc ?? t.local });
  }
  const out = [];
  for (const l of cams.values()) {
    l.sort((a, b) => a.t - b.t);
    for (let i = 1; i < l.length - 1; i++) {
      const [a, b, c] = [l[i - 1], l[i], l[i + 1]], ab = kmBetween(a.gps, b.gps), bc = kmBetween(b.gps, c.gps);
      const fast = (km, ms) => km / Math.max(ms / 36e5, 1 / 60) > 1000;
      if (ab < 50 || bc < 50 || kmBetween(a.gps, c.gps) > Math.min(ab, bc) * 0.3 || !fast(ab, b.t - a.t) || !fast(bc, c.t - b.t)) continue;
      const ref = b.t - a.t <= c.t - b.t ? a : c, pl = cur(ref.it, 'place') || {}, named = Object.values(pl).some(Boolean);
      out.push({ it: b.it, from: `à ${Math.round(Math.min(ab, bc)).toLocaleString('fr-FR')} km des photos voisines`, to: [{ k: 'near', label: 'Prendre la position voisine',
        text: [pl.city, pl.country].filter(Boolean).join(', ') || `${ref.gps.lat}, ${ref.gps.lon}`, hint: ref.it.name,
        run: () => { setEdit(b.it, 'gps', { ...ref.gps }); if (named) setEdit(b.it, 'place', { ...pl }); } }] });
    }
  }
  return out;
}
// The same keyword written in several ways (case, spaces): the most used one is kept
function findTagVariants(list) {
  const clean = (t) => t.normalize('NFC').split('/').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).join('/'), key = (t) => clean(t).toLowerCase();
  const uses = new Map(), counts = new Map();
  for (const it of list) for (const t of cur(it, 'tags') || []) tally(counts, t);
  for (const [t, n] of counts) {
    const k = key(t), c = clean(t); if (!uses.has(k)) uses.set(k, new Map());
    uses.get(k).set(c, (uses.get(k).get(c) || 0) + n);
  }
  const known = lib().tags, best = new Map();
  for (const [k, m] of uses) best.set(k, [...m].sort((a, b) => b[1] - a[1] || !!(known[b[0]] && !known[b[0]].del) - !!(known[a[0]] && !known[a[0]].del) || byFr(a[0], b[0]))[0][0]);
  const out = [], to = new Map([...counts.keys()].map(t => [t, best.get(key(t))])), bad = new Set([...to].filter(([t, b]) => t !== b).map(x => x[0]));
  for (const it of list) {
    const tags = cur(it, 'tags') || []; if (!tags.some(t => bad.has(t)) && new Set(tags).size === tags.length) continue;
    const next = [...new Set(tags.map(t => to.get(t)))], gone = tags.filter(t => !next.includes(t)), put = [...new Set(gone.map(t => to.get(t)))];
    out.push({ it, from: gone.join(', '), to: [{ k: 'fix', label: 'Corriger', text: put.join(', '), run: () => setEdit(it, 'tags', next) }] });
  }
  return out;
}

// Problems put aside (« Ignorer »): ignPut('c', …), value { k: marks of the signatures }; back if the problem changes.
const ckKey = (it) => faceBase(it) || '#' + it.id;
const ckSig = (e) => [e.from, ...e.to.map(t => t.text)].join('|').slice(0, 120);
const ckIgnored = (k, e) => ignHas('c', e.it, k, ckSig(e));
// What each photo shows on its own is kept, and looked for again only in the photos changed since (a correction among
// tens of thousands of photos). → { find(check) }
// part: some photos alone (the selection), judged among all the open ones; kept apart.
const ckSeen = new Map();
function problemsOf(list, part = false) {
  let m = ckSeen.get(part); const among = part ? state.items.filter(it => it.meta) : list;
  if (!m || m.zones !== gpsZoneCache.size + placeSeen.size || m.auto !== autoSig() || m.pos.size !== list.length || list.some((it, i) => m.pos.get(it) !== i))
    ckSeen.set(part, m = { zones: gpsZoneCache.size + placeSeen.size, auto: autoSig(), pos: new Map(list.map((it, i) => [it, i])), at: [], found: new Map(), whole: new Map() });
  const stale = list.filter((it, i) => { const a = m.at[i], v = it.v || 0; if (a && a[0] === v && a[1] === it.fchk) return false; m.at[i] = [v, it.fchk]; return true; });
  if (stale.length || m.rev !== libRev || m.lib !== lib() || (part && m.data !== dataVer)) { m.whole.clear(); m.rev = libRev; m.lib = lib(); m.data = dataVer; }
  for (const c of CHECKS) {
    if (c.whole) continue;
    let f = m.found.get(c); if (!f) m.found.set(c, f = new Map());
    if (f.size) for (const it of stale) f.delete(it);
    if (stale.length) for (const e of c.find(c.k === 'mts' ? stale : stale.filter(it => !isMts(it)))) addTo(f, e.it, e); // only its conversion is of use for a .mts
  }
  return (c) => {
    if (c.whole) { if (!m.whole.has(c)) m.whole.set(c, part ? c.find(among).filter(e => m.pos.has(e.it)) : c.find(list)); return m.whole.get(c); }
    const l = [...m.found.get(c)].sort((a, b) => m.pos.get(a[0]) - m.pos.get(b[0])).flatMap(x => x[1]);
    return c.end && l.length ? c.end(l, among) : l;
  };
}
// said (part): keywords already told as a problem, for moreChecks()
function findProblems(items, part = false) {
  const list = items.filter(it => it.meta), find = problemsOf(list, part), said = new Set();
  let off = 0, minor = 0;
  const groups = CHECKS.map(c => { const all = find(c); if (part) saidOf(all, said); const left = all.filter(e => !ckIgnored(c.k, e)); off += all.length - left.length; if (c.minor) { minor += left.length; if (lsGet('pm.checkMinor', '0') !== '1') return { ...c, list: [] }; } return { ...c, list: left }; }).filter(g => g.list.length);
  return { groups, off, minor, said };
}

let checkDlg = null;
const ck = { more: new Map(), run: null, zones: false, one: null, its: null, busy: false, memo: null, face: null, dups: [] }; // one: photo checked alone; its: photos selected, checked together; face: id of the chosen one; dups: [{ a, o, s }] (o looks like a)
const checkScope = () => { const l = sortedScope(); return l.length ? l : state.items; };
async function openCheck(at, one = null, its = null) { // at: start of the kind to show first; one: everything about this photo alone; its: the same for these photos
  if (checkDlg) return;
  if (!state.items.length) return toast('Ouvrez d\'abord un dossier de photos.');
  if (state.loading) return toast('Lecture des photos en cours…');
  await ignTake(); if (one) await photoReady(one);
  if (checkDlg) return;
  ck.more.clear(); Object.assign(ck, { one, its, busy: !!its, memo: null, face: null, dups: [] });
  checkDlg = openSheet({ cls: 'wide', id: 'checkdlg', calm: !!(one || its), onClose: () => { checkDlg = null; ck.its = ck.memo = null; if (ck.run && !hasJobs()) ck.run.stop = true; checkBtnSoon(); } });
  if (one) { renderCheck(); checkDlg.showModal(); return dupsOf([one]); }
  if (its) {
    const d = checkDlg; renderCheck(); d.showModal(); await sleep(30);
    await photosReady(its); if (checkDlg !== d) return;
    ck.busy = false; renderCheck(); return dupsOf(its);
  }
  ck.zones = true; await checkLoad(); await faceErrsReady(); await origLoad(state.items, true); renderCheck(); checkDlg.showModal();
  if (at) $(`[data-k^="${at}"]`, checkDlg)?.scrollIntoView();
  try { const l = checkScope().filter(it => it.meta && cur(it, 'gps')); await loadGpsZones(l); await loadPlaces(l); } catch (e) { console.warn('zones', e); }
  ck.zones = false; renderCheck();
}
function renderCheck() {
  const d = checkDlg; if (!d) return;
  const one = ck.one; if (one && !state.byId.has(one.id)) return d.close();
  const title = 'Vérifier', its = ck.its && ck.its.filter(it => state.byId.has(it.id)), part = !!(one || its);
  if (its && !its.length) return d.close();
  if (ck.busy) { d.replaceChildren(sheetHead(title, plural(its.length, 'fichier')), emptyBox(icon('search', 'hero'), 'Vérification…'), closeRow(d)); return; }
  const y = d.scrollTop, scope = one ? [one] : its || checkScope(), { groups, off, minor } = one ? runAll(photoChecks(one)) : its ? partChecks(its) : findProblems(scope), faces = part ? facesToName(scope) : [];
  const n = new Set([...groups.flatMap(g => g.list.map(e => e.it.id)), ...faces.map(f => f.it.id), ...ck.dups.map(x => x.a.id)]).size;
  // Back from the photos: the same window, the same selection
  const back = () => backTo(d, title, () => { if (its) { state.selected.clear(); for (const it of its) state.selected.add(it.id); syncSelection(); } return openCheck(null, null, its); });
  const show = (it) => { const b = back(); d.close(); showOne(it, b); };
  const done = (its) => { afterEdit([...new Set(its)]); renderCheck(); };
  const ignore = (g, l) => { if (g.off) libBatch(() => l.forEach(g.off)); else ignAdd('c', l.map(e => [e.it, g.k, ckSig(e)])); renderCheck(); };
  const row = (g, e) => {
    const im = one ? null : h('button', { class: 'ckthumb', 'data-id': e.it.id, title: 'Afficher cette photo', onclick: () => show(e.it) });
    if (im) ckThumb(im, e.it);
    return h('li', {}, im, h('div', { class: 'grow' }, one ? null : h('div', { class: 'ckname' }, itemLabel(e.it)), e.diff ? e.diff() : e.from ? h('div', { class: 'pchg muted' }, e.from) : null,
      e.to.length ? h('div', { class: 'ckfix' }, ...e.to.map(t => h('button', { class: 'ghost small', 'data-k': t.k, onclick: () => { t.run(); done([e.it]); } },
        h('span', {}, t.show || t.text), t.hint ? h('small', {}, t.hint) : null))) : null,
      ...(e.texts || []).map(t => { const inp = h('input', { type: 'text', value: t.v, 'aria-label': FIELD_LABELS[t.f] }), ok = () => { if (inp.value.trim() === t.s) return; swapText(e.it, t.f, t.s, inp.value.trim()); done([e.it]); };
        inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ok(); } });
        return h('div', { class: 'ckedit' }, inp, h('button', { class: 'ghost small', onclick: ok }, icon('check'), 'OK')); }),
      e.raw ? h('ul', { class: 'ckraw' }, ...e.raw.slice(0, 6).map(x => h('li', {}, x)), e.raw.length > 6 ? h('li', {}, `… et ${e.raw.length - 6} de plus`) : null) : null,
      h('div', { class: 'ckfix' }, ...shortcuts(g, e))),
    h('button', { class: 'more', title: 'Ignorer', onclick: () => ignore(g, [e]) }, icon('close')));
  };
  // Shortcuts of every problem: the panel section of the field, every raw tag, the file's name to look for elsewhere
  const shortcuts = (g, e) => {
    if (g.links) return g.links(e);
    if (g.k === 'orig') return [h('button', { class: 'ghost small', 'data-k': 'compare', onclick: () => openOrig(g.list, e) }, 'Comparer'), one ? null : h('button', { class: 'text small', 'data-k': 'show', onclick: () => show(e.it) }, icon('eye'), 'Voir la photo')].filter(Boolean);
    const sec = g.k === 'chars' ? null : g.k === 'enc' ? FIELD_SEC(e.it.meta.lat[0]) : g.k === 'value' ? (e.raw.some(w => /GPS/.test(w)) ? 'Localisation' : /Date/.test(e.raw.join()) ? CK_SEC.date : null) : CK_SEC[g.k];
    const b = (k, ic, label, run) => h('button', { class: 'text small', 'data-k': k, onclick: run }, icon(ic), label);
    return [sec && !(sec === 'Personnes' && isVideo(e.it)) ? b('edit', 'edit', 'Modifier', () => openRowEdit(e.it, sec)) : null,
      g.tech && g.k !== 'cut' ? b('raw', 'raw', 'Détail', () => openRaw(e.it)) : null,
      g.k === 'cut' ? b('copy', 'copy', 'Copier le nom', () => navigator.clipboard.writeText(e.it.name).then(() => toast('Nom copié.', 'ok'), () => toast('Copie refusée par le navigateur.', 'error'))) : null,
      one ? null : b('show', 'eye', 'Voir la photo', () => show(e.it))].filter(Boolean);
  };
  const info = (k) => CK_INFO[k] ? h('div', { class: 'ckinfo' }, ...['Erreur', 'Impact', 'Correction'].map((t, i) => h('p', {}, h('b', {}, t + ' : '), CK_INFO[k][i]))) : null;
  const section = (g) => {
    const max = ck.more.get(g.k) || 30, kinds = new Map();
    for (const e of g.list) for (const t of e.to) kinds.set(t.k, t.label);
    return h('div', { class: 'sheetsec fsec', 'data-k': g.k }, h('div', { class: 'flabel' }, g.label), info(g.k),
      one || g.list.length < 2 ? null : h('div', { class: 'cktools' }, h('span', { class: 'cnt' }, plural(new Set(g.list.map(e => e.it)).size, 'fichier')),
        ...([...kinds].map(([k, label]) => { const l = g.list.filter(e => e.to.some(t => t.k === k));
          return h('button', { class: 'ghost small', 'data-all': k, onclick: () => { libBatch(() => { for (const e of l) e.to.find(t => t.k === k).run(); }); done(l.map(e => e.it)); } }, `${label} (${l.length})`); })),
        h('button', { class: 'text small', onclick: () => ignore(g, g.list) }, 'Tout ignorer'),
        h('button', { class: 'text small', onclick: () => { const b = back(); d.close(); showPhotos([...new Set(g.list.map(e => e.it))], g.label, { back: b }); } }, 'Voir')),
      h('ul', { class: 'flat' }, ...g.list.slice(0, max).map(e => row(g, e))),
      g.list.length > max ? h('button', { class: 'text', onclick: () => { ck.more.set(g.k, max + 100); renderCheck(); } }, `Afficher la suite (${g.list.length - max})`) : null);
  };
  const todo = checkPending(scope).length, dirty = dirtyCount(), run = ck.run;
  const left = pointsOf(groups) + faces.length + ck.dups.length, pic = one && $('.preview .pimg', d);
  d.replaceChildren(...[sheetHead(title, one ? `${one.name} · ${left ? `${plural(left, 'point')} à revoir` : 'rien à revoir'}` : n ? `${plural(n, 'fichier')} à revoir sur ${scope.length}` : ck.zones ? 'Vérification…' : `Aucun problème sur ${plural(scope.length, 'fichier')}`),
    one ? checkPic(one, faces, pic) : null,
    run || todo ? h('div', { class: 'sheetsec ckfile' }, run ? h('span', { class: 'small', id: 'ckrun' }, run.text) : null,
      run ? h('button', { class: 'ghost', onclick: () => stopRun('checks') }, 'Arrêter')
        : todo ? h('button', { class: 'ghost', id: 'btn-ckfiles', onclick: () => checkFiles(scope) }, icon('search'), one ? 'Contrôler le fichier en entier' : `Contrôler les fichiers en entier (${todo})`) : null) : null,
    faces.length ? faceSec(faces, done, one ? null : show) : null,
    ...groups.map(section), ck.dups.length ? dupSecOf(!one) : null,
    minor ? h('div', { class: 'sheetsec ckfile' }, h('button', { class: 'text small', id: 'btn-ckminor', onclick: () => { lsSet('pm.checkMinor', lsGet('pm.checkMinor', '0') === '1' ? '0' : '1'); renderCheck(); } },
      lsGet('pm.checkMinor', '0') === '1' ? 'Masquer les avertissements sans effet visible' : `Afficher les avertissements sans effet visible (${minor})`)) : null,
    off ? h('div', { class: 'sheetsec ckfile' }, h('button', { class: 'text small', onclick: () => { ignBack('c', scope); if (part) ignBack('t', scope); renderCheck(); } }, `Réafficher les ignorés (${off})`)) : null,
    saveRow(d, dirty)].filter(Boolean));
  foldableSections(d, part ? 'pm.checkOneFold' : 'pm.checkFold', renderCheck);
  d.scrollTop = y;
}
// --- One photo alone (round button « Vérifier »): its problems, what « À traiter » would complete, its author, its
// faces to identify and, once the window is open, the photos that look like it. Same answers and same « Ignorer » as in
// the windows of all the photos.
// Photos needed to judge this one: for « Mots-clés en double » those with one of its keywords, written in any way; for
// « Position improbable » those of the same camera within a day (further apart, no speed is impossible).
const tagKeys = new Map();
const tagKeyOf = (t) => { let k = tagKeys.get(t); if (k == null) tagKeys.set(t, k = t.normalize('NFC').split('/').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).join('/').toLowerCase()); return k; };
const CK_WITH = {
  orig: (it) => [it],
  tags: (it) => { const own = new Set((cur(it, 'tags') || []).map(tagKeyOf)); return own.size ? state.items.filter(x => x.meta && (cur(x, 'tags') || []).some(t => own.has(tagKeyOf(t)))) : []; },
  far: (it) => { const t = cur(it, 'gps') && timeOf(it), c = it.meta.camera || ''; return !t ? [] : state.items.filter(x => x.meta && (x.meta.camera || '') === c && cur(x, 'gps') && Math.abs(dtMs(cur(x, 'date')) - t.local) < 2 * 864e5); },
};
const facesToName = (its) => unknownFaces(its.filter(canScan)).filter(f => !f.off);
const pointsOf = (groups) => groups.reduce((n, g) => n + g.list.length, 0);
// Keywords already told as a problem: not proposed again
const saidOf = (l, said) => { for (const e of l) for (const t of e.add || []) said.add(e.it.id + '|' + t); };
// → { groups, off, minor }, as findProblems(); yields between two searches
function* photoChecks(it) {
  const groups = [], all = lsGet('pm.checkMinor', '0') === '1'; let off = 0, minor = 0;
  if (!it.meta) return { groups, off, minor };
  const said = new Set();
  for (const c of CHECKS) {
    let l = c.find(c.whole ? CK_WITH[c.k](it) : [it]).filter(e => e.it === it); if (c.end && l.length) l = c.end(l, state.items);
    const list = l.filter(e => !ckIgnored(c.k, e)); off += l.length - list.length;
    saidOf(l, said);
    if (c.minor) minor += list.length;
    if (list.length && (all || !c.minor)) groups.push({ ...c, list });
    yield;
  }
  const more = yield* moreChecks([it], said);
  return { groups: [...groups, ...more.groups], off: off + more.off, minor };
}
// The same for the photos selected, together
function partChecks(its) {
  const p = findProblems(its, true), s = [dataVer, libRev, gpsZoneCache.size + placeSeen.size].join('|');
  if (!ck.memo || ck.memo.s !== s) ck.memo = { s, r: runAll(moreChecks(its.filter(it => it.meta), p.said)) };
  return { groups: [...p.groups, ...ck.memo.r.groups], off: p.off + ck.memo.r.off, minor: p.minor };
}
// Author against camera, then what « À traiter » would complete, for some photos
function* moreChecks(its, said) {
  const groups = [], on = new Set(its); let off = 0;
  for (const [k, label] of [['cam', 'Appareil d\'un autre auteur'], ['day', 'Plusieurs appareils le même jour']]) {
    const list = camScan().odd.filter(g => g.k === k).flatMap(g => g.items.filter(it => on.has(it)).map(it => ({ it, g, from: `${g.a} · ${g.c}`,
      to: g.to ? [{ k: 'fix', label: 'Mettre l\'auteur habituel', text: `Mettre « ${g.to} »`, hint: k === 'cam' ? 'auteur habituel de cet appareil' : null, run: () => camSet([it], g.a, g.to) }] : [] })));
    if (list.length) groups.push({ k: 'odd-' + k, label, list, off: ({ it, g }) => camFine(g.c, g.a, [camDay(it)]),
      links: ({ it, g }) => [h('button', { class: 'text small', 'data-k': 'own', onclick: () => { camOwn(g.c, [...new Set([...((camScan().by.get(g.c) || {}).own || []), ...(k === 'cam' && g.to ? [g.to] : []), g.a])]); renderCheck(); } }, icon('camera'), k === 'cam' ? 'C\'est aussi son appareil' : 'C\'est son appareil'),
        h('button', { class: 'text small', 'data-k': 'edit', onclick: () => openRowEdit(it, 'Auteur et droits') }, icon('edit'), 'Modifier')] });
  }
  yield;
  for (const k of todoKinds()) {
    if (k === 'face') continue; // facesToName()
    const list = [];
    for (const g of TODO[k].find(its)) for (const it of g.items) {
      if (k === 'link' && said.has(it.id + '|' + g.key)) continue;
      if (ignHas('t', it, k, g.key)) { off++; continue; }
      list.push({ it, key: g.key, from: null, to: [{ k: 'fix', label: 'Accepter', text: g.label, hint: k === 'date' ? fmtDate(dateFromName(it.name).date) : 'proposition à accepter', run: () => g.run(it) }] });
    }
    if (list.length) groups.push({ k: 'todo-' + k, label: TODO[k].label, list, off: (e) => ignAdd('t', [[e.it, k, e.key]]), links: () => [] });
    yield;
  }
  return { groups, off };
}
// What is known of the photo, read on this device: its last file check, its faces, the zone of its position
async function photoReady(it) {
  if (!it.meta) return;
  const b = faceBase(it);
  if (b && !it.fchk) try { const v = await idbReq((await checkStore('readonly')).get(b)); if (v && v.s === checkStamp(it)) takeCheck(it, v.r); } catch (e) { console.warn('check store', e); }
  await faceErrsReady(); await origLoad([it]);
  if (canScan(it) && !it.faceScanned) await faceLoad([it]).catch(() => {});
  if (cur(it, 'gps')) try { await loadGpsZones([it]); await loadPlaces([it]); } catch (e) { console.warn('zones', e); }
}
async function photosReady(its) {
  await checkLoad(); await faceErrsReady(); await origLoad(its);
  const faces = its.filter(it => canScan(it) && !it.faceScanned); if (faces.length) await faceLoad(faces).catch(() => {});
  const l = its.filter(it => it.meta && cur(it, 'gps')); if (l.length) try { await loadGpsZones(l); await loadPlaces(l); } catch (e) { console.warn('zones', e); }
}
// Photos selected and not looked at one by one: the same button without a count, nothing is searched before it is pressed.
const checkBtnItems = () => state.view !== 'big' && state.selected.size && !checkBtnItem() ? sel() : [];
// The button (#act-check, among the round ones) for the photo looked at is there only when something is to be seen; looked for when the page is idle,
// kept until a photo, the library or the faces change (it.pk = { s, n }).
const photoSig = (it) => [dataVer, it.v || 0, libRev, facesVer, gpsZoneCache.size + placeSeen.size, it.fchk ? 1 : 0, lsGet('pm.checkMinor', '0')].join('|');
// Photo looked at: shown large, else the only one selected (phone: in the edit view)
const checkBtnItem = () => state.view === 'big' ? viewerItem() : state.selected.size === 1 && (!isMobile() || editOpen()) ? sel()[0] : null;
function drawCheckBtn() {
  const it = checkBtnItem(), n = it && it.pk ? it.pk.n : 0, many = !it && checkBtnItems().length, on = !!(n || many), b = $('#act-check');
  const t = n ? `Vérifier cette photo (${plural(n, 'point')} à revoir)` : many === 1 ? 'Vérifier la photo sélectionnée' : many ? `Vérifier les ${many.toLocaleString('fr-FR')} photos sélectionnées` : '';
  b.classList.toggle('hidden', !on); b.classList.toggle('plain', !n); document.body.classList.toggle('tocheck', on);
  if (on) { b.title = t; b.setAttribute('aria-label', t); $('.n', b).textContent = n || ''; }
}
function pressCheckBtn() {
  const it = checkBtnItem(), l = it ? [it] : checkBtnItems(); if (!l.length) return;
  if (l.length === 1) openCheck(null, l[0]); else openCheck(null, null, l);
}
let checkBtnTimer = null, checkBtnRun = 0;
function checkBtnSoon() { clearTimeout(checkBtnTimer); checkBtnTimer = setTimeout(checkBtnFind, 350); }
async function checkBtnFind() {
  const it = checkBtnItem(), run = ++checkBtnRun;
  if (NIGHT || !it || !it.meta || checkDlg || state.saving) return;
  if (state.loading || (state.phone && phone.pulling)) return checkBtnSoon();
  const on = () => run === checkBtnRun;
  await idle(); if (!on()) return;
  await ignTake(); await photoReady(it); if (!on()) return;
  let s = photoSig(it);
  if (!it.pk || it.pk.s !== s) {
    const g = photoChecks(it); let r;
    for (r = g.next(); !r.done; r = g.next()) { await breathe(); if (!on()) return; if (photoSig(it) !== s) return checkBtnSoon(); }
    const n = pointsOf(r.value.groups) + facesToName([it]).length;
    it.pk = { s: photoSig(it), n };
  }
  drawCheckBtn();
}
// The photo in the window, with the frames of its faces to identify (a tap chooses one)
function checkPic(it, faces, old) {
  const pic = picFrame(it, old), layer = $('.faces', pic);
  if (faces.length && !faces.some(f => f.id === ck.face)) ck.face = faces[0].id;
  if (layer) for (const f of faces) layer.append(faceFrame(it, f.rect, f.id === ck.face ? 'cur' : 'todo', f.sugg ? f.sugg + ' ?' : '?', () => pickCheckFace(f.id)));
  if (faces.length && !$('.fbtoggle', pic)) pic.append(faceBoxBtn());
  const box = h('div', { class: 'preview' }, pic);
  if (!it.bigSrc) bigPreviewUrl(it).then(u => { it.bigSrc = u; const p = checkDlg && ck.one === it && $('.fwrap', checkDlg), m = p && $('img, video, .ph', p); if (m) m.replaceWith(mediaEl(it, u)); }).catch(() => {});
  return box;
}
function pickCheckFace(id) { ck.face = id; renderCheck(); const r = checkDlg && $('.ckface.sel', checkDlg); if (r) r.scrollIntoView({ block: 'nearest' }); }
// Faces by person proposed (Personnes, Vérifier): the most faces first, those without a proposition last
function bySugg(faces) {
  const m = new Map(); for (const f of faces) addTo(m, f.sugg || '', f);
  return [...m].map(([key, items]) => ({ key, label: key ? `Peut-être ${key}` : 'Sans proposition', items, suggest: key, none: !key })).sort((a, b) => (!a.key - !b.key) || b.items.length - a.items.length);
}
// Faces to identify, by person proposed: a line each (who it is, ignored, not a face). show(it): opens the photo (several photos), else the face is
// shown on the picture of the window
function faceSec(faces, done, show) {
  const groups = bySugg(faces), head = new Map(show ? groups.map(g => [g.items[0], g]) : []); // one photo: sorted, without titles
  faces = groups.flatMap(g => g.items);
  const max = ck.more.get('faces') || 30, low = (n) => String(n || '').trim().toLocaleLowerCase('fr');
  const give = async (f, n) => {
    n = String(n || '').trim(); if (!n) return;
    if (peopleOf(f.it).some(p => low(p) === low(n)) && !await askSheet(`${n} est déjà sur cette photo`, null, { label: 'Nommer quand même' })) return;
    nameFaces([f], n); done([f.it]);
  };
  return h('div', { class: 'sheetsec fsec', 'data-k': 'faces' }, h('div', { class: 'flabel' }, 'Visages à identifier'), h('datalist', { id: 'dl-ckfaces' }, knownPeople().map(n => h('option', { value: n }))),
    ...faces.slice(0, max).flatMap(f => {
      const g = head.get(f), inp = h('input', { type: 'text', list: 'dl-ckfaces', placeholder: 'Nom', 'aria-label': 'Nom', class: 'grow' }), put = (on) => () => { ignoreFaces([f], on); renderCheck(); };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); give(f, inp.value); } });
      return [g ? h('div', { class: 'ckgrp' }, g.label, h('span', { class: 'n' }, String(g.items.length))) : null, h('div', { class: 'ckface' + (!show && f.id === ck.face ? ' sel' : ''), 'data-f': f.id },
        h('button', { class: 'ckthumb', title: show ? 'Afficher cette photo' : 'Montrer ce visage sur la photo', onclick: () => show ? show(f.it) : pickCheckFace(f.id) }, faceImg(f.it, f.i)),
        h('div', { class: 'grow' }, show ? h('div', { class: 'ckname' }, itemLabel(f.it)) : null,
          f.sugg ? h('div', { class: 'row one' }, h('button', { 'data-k': 'yes', onclick: () => give(f, f.sugg) }, icon('check'), h('span', {}, `C'est ${f.sugg}`)),
            h('button', { class: 'ghost io', 'data-k': 'no', title: `Ce n'est pas ${f.sugg}`, 'aria-label': `Ce n'est pas ${f.sugg}`, onclick: () => { rejectFaces([f]); renderCheck(); } }, icon('close'))) : null,
          h('div', { class: 'row offrow' }, inp, h('button', { class: 'ghost ico', 'data-k': 'name', title: 'Nommer', onclick: () => give(f, inp.value) }, icon('check'))),
          h('div', { class: 'ckfix' }, faceBtn.ign(put('ign'), 'text small'), faceBtn.not(put('not'), 'text small'))))].filter(Boolean);
    }), faces.length > max ? h('button', { class: 'text', onclick: () => { ck.more.set('faces', max + 100); renderCheck(); } }, `Afficher la suite (${faces.length - max})`) : null);
}
// Photos that look like these ones, among those whose fingerprint is known (Doublons, night)
async function dupsOf(its) {
  const d = checkDlg; await dupLoad(); if (!d || checkDlg !== d) return;
  const min = DUP_LEVELS[dupLevel()][1], len = (x) => (x.meta && x.meta.duration) || 0, seen = new Set(), out = []; let t = Date.now();
  const mine = its.filter(it => it.meta && dupKnown(it)); if (!mine.length) return;
  const all = state.items.filter(o => o.meta && dupKnown(o));
  for (const it of mine) {
    const vid = isVideo(it), l = []; seen.add(it); // two selected photos: told once
    for (let i = 0; i < all.length; i++) {
      if (i % 500 === 0 && Date.now() - t > 40) { await breathe(); if (checkDlg !== d) return; t = Date.now(); }
      const o = all[i]; if (seen.has(o) || !it.fp || !o.fp || isVideo(o) !== vid || (vid && Math.abs(len(o) - len(it)) > Math.max(1, 0.03 * len(it)))) continue;
      const s = it.fp.x && it.fp.x === o.fp.x ? DUP_SAME : likeness(it.fp.d, o.fp.d); if (s >= min && !dupIsOff(it, o)) l.push({ a: it, o, s });
    }
    out.push(...l.sort((a, b) => b.s - a.s).slice(0, 30));
  }
  ck.dups = out; if (out.length) whenIdleIn(d, renderCheck);
}
function dupSecOf(many) {
  const max = ck.more.get('dups') || 30, off = (x) => { ignPut('d', new Map([[dupKey(x.a, x.o), 1]])); ck.dups = ck.dups.filter(y => y !== x); renderCheck(); };
  return h('div', { class: 'sheetsec fsec', 'data-k': 'dups' }, h('div', { class: 'flabel' }, 'Doublons'), h('ul', { class: 'flat' }, ...ck.dups.slice(0, max).map((x) => {
    const { a, o, s } = x, im = h('button', { class: 'ckthumb', 'data-id': o.id, title: 'Comparer', onclick: () => dupCompare(a, o, s) }); ckThumb(im, o);
    return h('li', {}, im, h('div', { class: 'grow' }, h('div', { class: 'ckname' }, itemLabel(o)), h('div', { class: 'pchg muted' }, many ? `${dupPct(s)} · ${a.name}` : dupPct(s)),
      h('div', { class: 'ckfix' }, h('button', { class: 'ghost small', 'data-k': 'compare', onclick: () => dupCompare(a, o, s) }, 'Comparer'))),
    h('button', { class: 'more', title: 'Ignorer', onclick: () => off(x) }, icon('close')));
  })), ck.dups.length > max ? h('button', { class: 'text', onclick: () => { ck.more.set('dups', max + 100); renderCheck(); } }, `Afficher la suite (${ck.dups.length - max})`) : null);
}
// The comparison of « Doublons » for these two alone; a search already made is put back after it
function dupCompare(a, b, s) {
  if (dup.run) return toast('Une recherche de doublons est en cours.');
  const { items, pairs, groups, kept } = dup, picked = new Set(dup.sel);
  Object.assign(dup, { items: [a, b], pairs: [[0, 1, s]] }); dupGroups(); openDupView(b);
  dup.view.addEventListener('close', () => {
    Object.assign(dup, { items, pairs, groups, kept, sel: picked });
    ck.dups = ck.dups.filter(x => state.byId.has(x.a.id) && state.byId.has(x.o.id) && !dupIsOff(x.a, x.o)); renderCheck();
  });
}
// ---------------------------------------------------------------------------
// Originals kept in « _originaux »: found again beside their photo (Vérifier kind `orig`), compared with it, deleted
// ---------------------------------------------------------------------------
const orig = { of: new Map(), phone: null, dirs: new Map(), sig: '', names: null }; // of: photo id → copies; phone / dirs: what the disk holds; names: kv 'origNames'
// Something was copied or deleted: read again when next needed
function origDrop() { orig.phone = null; orig.dirs.clear(); }
const origItem = (p) => ({ id: 'orig:' + p.key, name: p.name, ext: extOf(p.name).toLowerCase(), edits: {}, meta: null, orig: true, ...p });
async function origDir(dir, rel) {
  let d; try { d = await dir.getDirectoryHandle(BACKUP_DIR); } catch { return []; }
  const out = [];
  for await (const [name, fh] of d.entries()) if (fh.kind === 'file' && EXTS.includes(extOf(name).toLowerCase())) out.push(origItem({ key: `${rel}/${name}`, name, rel: (rel ? rel + '/' : '') + BACKUP_DIR, at: rel, fileHandle: fh, dirHandle: d }));
  return out;
}
const origPhone = async () => (await window.PhotosMetaApk.originals()).map(r => origItem({ key: r.uri, name: r.name, rel: r.rel.replace(/\/$/, ''), at: r.rel.replace(/\/?[^/]+\/$/, ''), size: r.size,
  src: { media: r.uri }, fileHandle: { getFile: async () => { const x = await fetch('/fs/read?u=' + encodeURIComponent(r.uri)); if (!x.ok) throw new Error('original illisible'); return new File([await x.blob()], r.name, { type: r.mime, lastModified: r.mtime }); } } }));
// Copies of these photos (their folders), or of all; fresh: the disk is read again
async function origLoad(items = state.items, fresh = false) {
  if (fresh) origDrop();
  try {
    if (items.some(inPlaceOf) && window.PhotosMetaApk.originals && !orig.phone) orig.phone = await origPhone();
    const dirs = new Map(items.filter(it => it.dirHandle && !inPlaceOf(it) && !orig.dirs.has(it.dirHandle)).map(it => [it.dirHandle, (it.rel || '').replace(/\/$/, '')]));
    await eachOf([...dirs], 8, async ([d, rel]) => { orig.dirs.set(d, await origDir(d, rel)); });
  } catch (e) { console.warn('originals', e); }
  const found = [...(orig.phone || []), ...[...orig.dirs.values()].flat()], sig = found.map(o => o.id).sort().join('|') + (found.length ? '#' + state.items.length : '');
  if (sig === orig.sig) return;
  orig.sig = sig; orig.of = new Map();
  if (found.length) await origPair(found);
  ckSeen.clear(); touch(); // the answers of « Vérifier » are asked again
}
// Each copy with its photo: the name it had then, followed through the renames made here, in the same folder first
async function origPair(found) {
  const low = (n) => n.normalize('NFC').toLowerCase(), by = new Map(), names = await origNames();
  for (const it of state.items) addTo(by, low(it.name), it);
  for (const o of found) {
    const n = low(o.name), own = n.replace(/(_\d+| \(\d+\))(\.[^.]+)$/, '$2'), l = [];
    for (let x of new Set([n, own])) { const seen = new Set(); while (names[x] && !seen.has(x)) { seen.add(x); x = names[x]; } if (seen.size) l.push(x); }
    let it = null;
    for (const x of [...l, n, own]) {
      const c = by.get(x) || []; it = c.find(i => (i.rel || '').replace(/\/$/, '') === o.at) || (c.length === 1 ? c[0] : null); if (it) break;
    }
    if (it) addTo(orig.of, it.id, o);
  }
}
async function origNames() { return orig.names || (orig.names = await idbGet('origNames') || {}); }
async function origFollow(low) { // lower-case names: from → to
  const m = await origNames(); for (const [a, b] of low) { delete m[a]; m[a] = b; delete m[b]; }
  const k = Object.keys(m); for (const x of k.slice(0, Math.max(0, k.length - 20000))) delete m[x];
  await idbSet('origNames', m); orig.sig = '';
}
function findOrigs(l) { return !orig.of.size ? [] : l.flatMap(it => (orig.of.get(it.id) || []).map(o => ({ it, o, from: `Original : ${o.rel}/${o.name}`, to: [] }))); }

// What the file of the original holds that the photo no longer has, or has otherwise: [{ name, was, now }] (now null: gone; was null: new)
const ORIG_SKIP = /^MediaData|(Offset|Offsets|Length|ByteCounts|Start|Padding|XMPToolkit|IPTCDigest|ExifByteOrder)$/;
const ORIG_TAGS = { ...CK_TAGS, ImageWidth: 'largeur de l\'image', ImageHeight: 'hauteur de l\'image', Make: 'marque de l\'appareil', Model: 'modèle de l\'appareil', Software: 'logiciel', Orientation: 'orientation', DateTimeOriginal: 'date de prise de vue',
  CreateDate: 'date de création', ModifyDate: 'date de modification', MetadataDate: 'date des métadonnées', DateCreated: 'date de création', SubSecTimeOriginal: 'fraction de seconde', ExposureTime: 'temps de pose', FNumber: 'ouverture', ISO: 'sensibilité ISO', FocalLength: 'focale',
  FocalLengthIn35mmFormat: 'focale équivalente 35 mm', Flash: 'flash', WhiteBalance: 'balance des blancs', ExposureProgram: 'programme d\'exposition', ExposureCompensation: 'correction d\'exposition', MeteringMode: 'mesure de la lumière',
  GPSLatitude: 'latitude', GPSLongitude: 'longitude', GPSAltitude: 'altitude', GPSLatitudeRef: 'nord ou sud', GPSLongitudeRef: 'est ou ouest', GPSAltitudeRef: 'au-dessus ou au-dessous de la mer', GPSDateStamp: 'date GPS', GPSTimeStamp: 'heure GPS', GPSMapDatum: 'système de coordonnées',
  Title: 'titre', ObjectName: 'titre', Description: 'légende', ImageDescription: 'légende', 'Caption-Abstract': 'légende', UserComment: 'commentaire', Subject: 'mots-clés', Keywords: 'mots-clés', TagsList: 'mots-clés', HierarchicalSubject: 'mots-clés', XPKeywords: 'mots-clés',
  Creator: 'auteur', Artist: 'auteur', 'By-line': 'auteur', Rights: 'copyright', Copyright: 'copyright', CopyrightNotice: 'copyright', Rating: 'note', City: 'ville', State: 'région', 'Province-State': 'région', Country: 'pays', CountryCode: 'code du pays', Location: 'lieu',
  ThumbnailImage: 'vignette', Compression: 'format de la vignette' };
const ORIG_PLACES = { IFD0: 'photo', IFD1: 'vignette', ExifIFD: 'EXIF', IPTC: 'IPTC', GPS: 'GPS' };
// kind: 'gone' | 'other' (to look at), 'idle' (no consequence), 'new'
function origDiff(it, a, b) { // rows of rawOf(): photo, original
  const map = (rows) => { const m = new Map(); for (const r of rows) if (!['File', 'ExifTool', 'Composite', 'System'].includes(r.g0) && !(ORIG_SKIP.test(r.tag) && !/^OffsetTime/.test(r.tag))) { const k = r.g1 + ':' + r.tag, v = m.get(k); if (v) v.val += ' ; ' + r.val;
    else { const n = ORIG_TAGS[r.tag]; m.set(k, { val: String(r.val), r, name: `${n ? n[0].toUpperCase() + n.slice(1) : r.desc || r.tag} (${ORIG_PLACES[r.g1] || r.g1.replace(/^XMP-.*/, 'XMP')})` }); } } return m; };
  const now = map(a), was = map(b), out = [];
  for (const [k, v] of was) {
    const n = now.get(k); if (n && n.val === v.val) continue;
    const kind = !n ? (idleLoss(it, v.r.g1, v.r.tag) ? 'idle' : 'gone') : v.r.tag === 'ExifVersion' && n.val > v.val ? 'idle' : 'other';
    out.push({ kind, name: v.name, was: v.val, now: n ? n.val : null, why: kind !== 'idle' ? null : n ? 'numéro de version mis à jour, les données ne changent pas' : v.r.tag === 'OffsetSchema' ? 'repère laissé par Windows, sans utilité une fois le bloc réécrit' : !/^Image/.test(v.r.tag) ? 'miniature mal placée, remise à sa place' : `taille répétée inutilement : la ${v.r.g1 === 'IFD1' ? 'vignette' : 'photo'} contient déjà la sienne` });
  }
  for (const [k, v] of now) if (!was.has(k)) out.push({ kind: 'new', name: v.name, was: null, now: v.val });
  return out;
}
// The photo and its original side by side; the next ones of the list follow
function openOrig(list, e) {
  let L = [...list], pos = Math.max(0, L.indexOf(e)), run = 0;
  const d = openSheet({ cls: 'dupview', id: 'origdlg', onClose: () => { run++; dupDrop([]); renderCheck(); checkBtnSoon(); } });
  const step = (k) => { pos = Math.max(0, Math.min(L.length - 1, pos + k)); show(); };
  d.addEventListener('keydown', (ev) => { if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { ev.preventDefault(); step(ev.key === 'ArrowLeft' ? -1 : 1); } });
  const cut = (v) => v === null ? '—' : v.length > 200 ? v.slice(0, 200) + '…' : v;
  const del = async (o) => {
    if (!(inPlaceOf(o) ? await trashItems([o]) : await deleteFiles([o]))) return;
    L = L.filter(x => x.o !== o); await origLoad(state.items, true);
    if (!L.length) return d.close();
    pos = Math.min(pos, L.length - 1); show();
  };
  function show() {
    const { it, o } = L[pos], me = ++run, two = [it, o], note = h('div', { class: 'ckinfo' }, h('p', {}, 'Comparaison des deux fichiers…')), more = h('div', {}), pics = h('div', {});
    const draw = () => pics.replaceChildren(dupPanes(two, (x) => [h('span', { class: 'nm', title: itemLabel(x) }, h('b', {}, x === o ? 'Original' : 'Photo actuelle'), ` ${x.name}${x.size ? ' · ' + fmtSize(x.size) : ''}`)], null));
    dupDrop(two);
    d.replaceChildren(sheetHead('Comparer avec l\'original', `${pos + 1} / ${L.length}`), h('div', { class: 'dupbody' }, pics, note, more),
      h('div', { class: 'frow dupfoot' }, h('button', { class: 'ghost', title: 'Précédent (←)', disabled: !pos || null, 'data-k': 'prev', onclick: () => step(-1) }, icon('back')),
        h('button', { class: 'ghost', title: 'Suivant (→)', disabled: pos >= L.length - 1 || null, 'data-k': 'next', onclick: () => step(1) }, icon('chevron')), h('span', { class: 'grow' }),
        h('button', { class: 'danger', 'data-k': 'del', onclick: () => del(o) }, icon('trash'), 'Supprimer l\'original'), h('button', { title: 'Fermer', onclick: () => d.close() }, isMobile() ? icon('close') : 'Fermer')));
    (async () => {
      await startEngines();
      if (!o.meta) { const f = await fileOf(o), [x] = await etCall({ type: 'read', files: [{ key: o.id, ext: o.ext, file: f }] }); o.size = f.size; o.meta = parseMeta((x && x.meta) || {}); }
      if (me !== run) return; draw();
      const [a, b, pa, pb] = await Promise.all([rawOf(it), rawOf(o), ...two.map(x => dupExact(x).catch(() => null))]);
      if (me !== run) return;
      const l = origDiff(it, a.rows, b.rows), of = (...k) => k.flatMap(x => l.filter(y => y.kind === x)), gone = of('gone').length, other = of('other').length, p = (b2, t) => h('p', {}, h('b', {}, b2 + ' : '), t);
      const same = !!pa && pa === pb, info = (n, one, many) => `${plural(n, 'information')} ${n > 1 ? many : one}`;
      note.replaceChildren(p('Image', !pa || !pb ? 'la comparaison automatique n\'a pas pu se faire, regardez les deux photos.' : same ? 'identique dans les deux fichiers.' : 'différente. Vérifiez qu\'il s\'agit bien de la même photo avant de supprimer l\'original.'),
        p('Informations', gone || other ? [gone ? info(gone, 'de l\'original n\'est plus dans la photo actuelle', 'de l\'original ne sont plus dans la photo actuelle') : '', other ? info(other, 'a une valeur différente', 'ont une valeur différente') : ''].filter(Boolean).join(' ; ') + '. C\'est normal pour ce que vous avez modifié vous-même depuis la copie.'
          : 'rien d\'utile ne manque dans la photo actuelle.'),
        p('Conclusion', !same || gone || other ? 'regardez ce qui est sous « À vérifier » ou les images avant de supprimer l\'original.' : 'vous pouvez supprimer l\'original. Seul ce qui était déjà illisible dedans n\'a pas pu être comparé.'));
      const max = 60, table = (k, title, text, list) => !list.length ? null : h('div', { class: 'sheetsec', 'data-k': k }, h('div', { class: 'flabel' }, title), text ? h('p', { class: 'intro' }, text) : null,
        h('table', { class: 'duptable' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Photo actuelle'), h('th', {}, 'Original'))),
          h('tbody', {}, ...list.slice(0, max).map(x => h('tr', {}, h('th', {}, x.name), h('td', {}, x.now === null ? 'absent' : cut(x.now), x.why ? h('small', { class: 'muted why' }, x.why) : null), h('td', { class: k === 'look' && x.now === null ? 'lost' : '' }, x.was === null ? 'absent' : cut(x.was)))))),
        list.length > max ? h('p', { class: 'intro' }, `… et ${list.length - max} de plus.`) : null);
      more.replaceChildren(...[table('look', 'À vérifier', null, of('gone', 'other')), table('idle', 'Sans conséquence', 'Champs techniques retirés ou mis à jour : la photo n\'y perd rien.', of('idle')),
        table('new', 'Ajouté', 'Ces informations n\'étaient pas dans l\'original : elles viennent de la réparation ou de vos modifications.', of('new'))].filter(Boolean));
    })().catch(err => { if (me === run) note.replaceChildren(h('p', {}, h('b', {}, 'Comparaison impossible : '), err.message || String(err), '. Gardez l\'original.')); });
  }
  show(); d.showModal();
}
// back: the window it comes from ({ label, run }), found again when the photo is left
function showOne(it, back = null) {
  if (back) { showPhotos([it], it.name, { back }); state.pick.one = true; }
  state.selected.clear(); state.selected.add(it.id); state.anchor = it.id; syncSelection();
  if (isMobile()) setMobileTab(true);
}
function ckThumb(el, it) {
  el.replaceChildren(it.thumbUrl ? h('img', { src: it.thumbUrl, alt: '', loading: 'lazy' }) : icon('photos'));
  if (!it.thumbUrl && !it.thumbState) io.observe(el);
}
// Results of the file check, kept on this device (IndexedDB 'photos-meta-check', key faceBase()): { s: stamp, t, r }.
// CHECK_V: change it when the check itself changes (every file is checked again). HEIC motion photos: 'v' = address of the video checked too;
// videos: 'z2' = Samsung's time zone key checked too.
const CHECK_V = '1';
let checkSt = null;
const checkDb = deviceDb('photos-meta-check', 1, 'chk');
const checkStore = async (mode) => (await checkDb(mode)).objectStore('chk');
const checkStamp = (it) => { const s = faceStampOf(it); return s && CHECK_V + (it.meta && it.meta.motion && HEIF_EXTS.includes(etExt(it)) ? 'v' : isVideo(it) ? 'z2' : '') + ':' + s; };
// Entries (faceBase() → { t }) to drop from a store: photos gone from the phone or, for folders, older than 180 days
function storeGone(st) {
  const full = state.phone && !phone.pulling && phone.byMid.size, old = Date.now() - 180 * 864e5;
  return [...st].filter(([k, v]) => k.startsWith('m:') ? full && !phone.byMid.has(Number(k.slice(2))) : v.t < old).map(x => x[0]);
}
async function dropGone(st, open) { const gone = storeGone(st); if (gone.length) { const s = await open('readwrite'); for (const k of gone) { st.delete(k); s.delete(k); } } }
// Known results put on the open photos whose file has not changed.
async function checkLoad() {
  try {
    if (!checkSt) checkSt = await idbAll(await checkStore('readonly'));
    await dropGone(checkSt, checkStore);
  } catch (e) { console.warn('check store', e); checkSt = checkSt || new Map(); }
  for (const it of state.items) {
    if (it.fchk || !it.meta) continue;
    const v = checkSt.get(faceBase(it)); if (v && v.s === checkStamp(it)) takeCheck(it, v.r);
  }
}
function takeCheck(it, r) { it.fchk = r = splitVersion(r); if (r.lat && !it.meta.lat) it.meta.lat = r.lat; }
const CHECK_BYTES = 64 * 1048576; // of files in a batch (read whole in a browser); the next batch is read meanwhile
const checkPending = (l) => l.filter(it => it.meta && !it.fchk && !isMts(it));
// ExifTool workers for the check of many files: the page's own and others beside it (less on a phone: memory, heat), ended after
// the run. Each: call(msg); one that breaks is left out (the page's is restarted by etCall()).
async function checkEngines(n) {
  await startEngines();
  const cores = navigator.hardwareConcurrency || 2, more = Math.min(apkIndex() ? 1 : 2, Math.floor(cores / 3), Math.ceil(n / CHECK_MAX) - 1), l = [{ call: etCall, end() {} }];
  await Promise.all(Array.from({ length: Math.max(0, more) }, async () => {
    const w = newEt(); try { await initEt(w); l.push({ own: true, call: (m) => w.call(m), end: () => w.w.terminate() }); } catch (e) { w.w.terminate(); console.warn('check engine', e); }
  }));
  return l;
}
const CHECK_MAX = 48; // files in a batch: starting ExifTool takes as long as some 15 files
// A photo as the check needs it: { file, known, old }; in the app prepared by the phone (JpegScan.kt), without its picture data
const phoneChecks = (it) => !!nat().check && !!natUri(it) && !isVideo(it) && (it.size || 0) < 64 * 1048576;
async function checkFileOf(it) {
  if (phoneChecks(it)) {
    try { return await window.PhotosMetaApk.forCheck(natUri(it)); } catch (e) { console.warn('phone check', it.name, e); }
  }
  return { file: await snapshotOf(it), known: null, old: true };
}
// Checks files (src/check.js, in the ExifTool workers) by batches; run.stop or `until` ends it. Returns how many were done.
async function checkRun(list, run, { until = 0, each = null } = {}) {
  if (!list.length || (until && Date.now() > until)) return 0;
  const gen = loadGen;
  jobStart('checks', list.length, () => { run.stop = true; });
  let done = 0, seen = 0, i = 0, engines = [];
  const back = [], going = new Set(); // batches to do again; in progress
  const ended = () => run.stop || gen !== loadGen || (until && Date.now() > until);
  const room = (it) => (it.size || 0) / (phoneChecks(it) && /^jpe?g$/.test(it.ext) ? 6 : 1); // the phone leaves the picture data out
  const batch = () => {
    if (back.length) return back.pop();
    if (i >= list.length) return null;
    const its = []; let bytes = 0;
    while (i < list.length && its.length < CHECK_MAX && (!its.length || bytes + room(list[i]) < CHECK_BYTES)) { bytes += room(list[i]); its.push(list[i++]); }
    const files = new Map();
    return { its, big: bytes > CHECK_BYTES, files, read: eachOf(its, 6, async (it) => { try { files.set(it, await checkFileOf(it)); } catch (e) { run.failed++; console.warn('check', it.name, e); } }) };
  };
  const lane = async (eng) => {
    let ahead = null;
    while (!ended()) {
      if (job.gate) { await job.gate; continue; }
      const b = ahead || batch(); ahead = null; if (!b) break;
      await b.read; if (!b.big && i < list.length && room(list[i]) <= CHECK_BYTES) ahead = batch(); // never two large videos in memory
      going.add(b); if (NIGHT) lsSet('pm.checkTry', JSON.stringify([...going].flatMap(x => x.its.map(faceBase))));
      // Phone index: the encoding of the accents is only known from the full read
      const { its, files: got } = b, old = its.filter(it => got.has(it) && got.get(it).old);
      if (old.some(it => it.meta.light)) await hydrate(old, { quiet: true, files: new Map(old.map(it => [it, got.get(it).file])) });
      const files = its.filter(it => got.has(it)).map(it => ({ key: it.id, file: got.get(it).file, known: got.get(it).known, ext: etExt(it) }));
      let res = [];
      try { if (files.length) res = await eng.call({ type: 'check', files }); }
      catch (e) {
        console.warn('check', e);
        if (eng.own) { going.delete(b); back.push(b); if (ahead) back.push(ahead); return; } // left to the others
        run.failed += files.length;
      }
      const put = [];
      for (const { key, r, error } of res) {
        const it = state.byId.get(key); if (!it) continue;
        if (!r) { run.failed++; console.warn('check', it.name, error); continue; }
        if (it.meta.lat) r.lat = it.meta.lat;
        takeCheck(it, r); done++;
        const b = faceBase(it), s = checkStamp(it); if (b && s) put.push([b, { s, t: Date.now(), r }]);
      }
      if (put.length) try { const st = await checkStore('readwrite'); for (const [b, v] of put) { st.put(v, b); if (checkSt) checkSt.set(b, v); } } catch { /* kept until the page is closed */ }
      going.delete(b); seen += its.length;
      if (each) each(seen);
      jobTell('checks', seen, list.length);
    }
  };
  try {
    engines = await checkEngines(list.length);
    await Promise.all(engines.map(lane));
    if (back.length && !ended()) await lane(engines[0]);
  } finally { for (const e of engines) e.end(); jobTell('checks', done, list.length, 'end'); }
  if (NIGHT) localStorage.removeItem('pm.checkTry');
  return done;
}
// run(x) for each of a list, at most n at the same time
const eachOf = (list, n, run) => { let i = 0; return Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await run(list[i++]); })); };
const checkAutoOn = () => lsGet('pm.checkAuto', navigator.webdriver ? '0' : '1') === '1';
const checkTodo = () => checkPending(state.items).filter(it => (it.size || 0) < 150 * 1048576);
// Night (after the index and the faces): newest first; the files being checked when a night was cut short go last.
async function checkNight(until) {
  await checkLoad();
  const last = new Set(lsJson('pm.checkTry', []));
  const todo = checkTodo()
    .sort((a, b) => last.has(faceBase(a)) - last.has(faceBase(b)) || PLAIN_ORDER.compare(dateKey(b), dateKey(a)));
  return checkRun(todo, { stop: false, failed: 0 }, { until });
}
// Button of « Vérifier »: every file of the place not checked yet
async function checkFiles(from = checkScope()) {
  if (ck.run) return;
  const list = checkPending(from), run = ck.run = { stop: false, text: '', failed: 0 };
  let drawn = Date.now(), seen = 0;
  const tell = (i) => { run.text = `Contrôle ${i} / ${list.length}…`; const s = $('#ckrun'); if (s) s.textContent = run.text; };
  tell(0); renderCheck();
  try {
    await checkRun(list, run, { each: (i) => {
      tell(i);
      const bad = list.slice(seen, i).some(it => it.fchk && (it.fchk.cut || Object.keys(it.fchk.warn).length)); seen = i;
      if (bad && Date.now() - drawn > 2000) { renderCheck(); drawn = Date.now(); }
    } });
  } catch (e) { toast('Contrôle impossible : ' + e.message, 'error'); }
  ck.run = null; renderCheck();
  if (run.failed) toast(`${plural(run.failed, 'fichier')} illisible${run.failed > 1 ? 's' : ''} pendant le contrôle.`, 'error');
}

// ---------------------------------------------------------------------------
// Doublons: identical or alike photos of a period or of folders, compared side by side (src/dups.js)
// ---------------------------------------------------------------------------
// Levels: lowest likeness; identical = same picture data (metadata aside). A change of level only groups the pairs again.
const DUP_LEVELS = { same: ['Identiques', 1.01, 'La même image, au fichier près (seules les métadonnées peuvent différer)'], near: ['Très proches', 0.94, 'Copies réduites ou recompressées (WhatsApp…), rafales presque fixes'],
  close: ['Proches', 0.85, 'Rafales, photos recadrées ou retouchées'], wide: ['Larges', 0.7, 'Même scène, cadrage différent : à vérifier de près'] };
const DUP_SAME = 1.01, DUP_MIN = 0.7;
// by: 'date' | 'folder'; items: photos of the search, pairs: [i, j, likeness], groups: [{ key, label, items, of: Map item → likeness with the first }]
const dup = { dlg: null, view: null, by: '', from: '', to: '', folders: null, items: [], pairs: null, groups: [], failed: 0, sel: new Set(), anchor: { id: null, pos: null }, folded: new Set(), run: null, kept: false, list: null, pos: 0 }; // kept: found while the window was closed
const dupLevel = () => { const l = lsGet('pm.dup.level', 'near'); return DUP_LEVELS[l] ? l : 'near'; };
const dupDay = (it) => dateKey(it).slice(0, 10).replace(/:/g, '-');
const dupPixels = (it) => (it.meta && it.meta.width * it.meta.height) || 0;
const dupDims = (it) => dupPixels(it) ? (dispOrient(it) >= 5 ? [it.meta.height, it.meta.width] : [it.meta.width, it.meta.height]).join(' × ') : '';
function dupScope() {
  if (dup.by === 'folder') return dup.folders.length ? state.items.filter(it => inFolders(dup.folders, it.rel || '')) : state.items;
  return !dup.from && !dup.to ? state.items : state.items.filter(it => { const d = dupDay(it); return d && (!dup.from || d >= dup.from) && (!dup.to || d <= dup.to); });
}

// Fingerprints kept on this device (IndexedDB 'photos-meta-dups', key faceBase()): { s: stamp, t, d: fingerprint, x: dupExact() }
const DUP_V = '1';
let dupSt = null; // pairs put aside: ignPut('d', …), key dupKey()
const dupDb = deviceDb('photos-meta-dups', 1, 'fp');
const dupStore = async (mode) => (await dupDb(mode)).objectStore('fp');
const dupKey = (a, b) => [ignName(a), ignName(b)].sort().join('|');
const dupIsOff = (a, b) => !!ignGet('d', dupKey(a, b));
const dupStamp = (it) => { const s = faceStampOf(it); return s && DUP_V + ':' + s; };
async function dupKeep(list) {
  const put = list.map(it => [faceBase(it), dupStamp(it), it]).filter(([b, s]) => b && s).map(([b, s, it]) => [b, { s, t: Date.now(), d: it.fp.d, x: it.fp.x }]);
  if (!put.length) return;
  for (const [b, v] of put) dupSt.set(b, v);
  try { const st = await dupStore('readwrite'); for (const [b, v] of put) st.put(v, b); } catch { /* cache only */ }
}
let dupCanvas = null;
async function dupPrint(it) {
  let blob = null;
  if (it.thumbUrl) blob = await fetch(it.thumbUrl).then(r => r.ok ? r.blob() : null, () => null);
  if (!blob) { it.thumbUrl = null; it.thumbState = 1; await makeThumb(it); updateCard(it); if (it.thumbUrl) blob = await (await fetch(it.thumbUrl)).blob(); }
  if (!blob) throw new Error('aperçu indisponible');
  const bmp = await createImageBitmap(blob);
  if (!dupCanvas) dupCanvas = Object.assign(document.createElement('canvas'), { width: FP_SIDE, height: FP_SIDE }).getContext('2d', { willReadFrequently: true });
  // Black bands of an embedded thumbnail left out: middle part with the proportions of the photo
  let w = bmp.width, hh = bmp.height;
  const r = isVideo(it) ? 0 : shownRatio(it);
  if (r && Math.abs(Math.log(w / hh / r)) > 0.03 && (w > hh) === (r > 1)) { if (w / hh > r) w = hh * r; else hh = w / r; }
  dupCanvas.imageSmoothingQuality = 'high';
  dupCanvas.fillStyle = '#fff'; dupCanvas.fillRect(0, 0, FP_SIDE, FP_SIDE);
  dupCanvas.drawImage(bmp, (bmp.width - w) / 2, (bmp.height - hh) / 2, w, hh, 0, 0, FP_SIDE, FP_SIDE); bmp.close();
  return fingerprint(dupCanvas.getImageData(0, 0, FP_SIDE, FP_SIDE).data);
}
// SHA-256 of the picture itself: JPEG data, video data (its size, start and end), else the decoded picture
async function dupExact(it) {
  const file = await fileOf(it);
  if (isVideo(it)) {
    const r = await mdatRange(file.size, async (p, n) => new Uint8Array(await file.slice(p, p + n).arrayBuffer())); if (!r) return null;
    const M = 1048576, [a, b] = r;
    return `v${b - a}:` + await sha(new Blob([file.slice(a, Math.min(b, a + M)), file.slice(Math.max(a, b - M), b)]));
  }
  if (['jpg', 'jpeg'].includes(it.ext)) {
    const u8 = new Uint8Array(await file.arrayBuffer()), r = jpegPicture(u8);
    if (r) return 'j' + await sha(u8.subarray(...r));
  }
  if (HEIF_EXTS.includes(it.ext)) return 'h' + await sha(await pictureOf(it));
  if (!BROWSER_IMG.includes(it.ext)) return 'f' + await sha(file);
  const bmp = await createImageBitmap(file), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); bmp.close();
  return `p${c.width}x${c.height}:` + await sha(g.getImageData(0, 0, c.width, c.height).data);
}
async function dupLoad() {
  if (dupSt) return;
  try { dupSt = await idbAll(await dupStore('readonly')); await dropGone(dupSt, dupStore); }
  catch (e) { console.warn('dup store', e); dupSt = dupSt || new Map(); }
}
const dupKnown = (it) => { const v = dupSt.get(faceBase(it)); it.fp = v && v.s === dupStamp(it) ? { d: v.d, x: v.x } : it.fp && it.fp.s === dupStamp(it) ? it.fp : null; return !!it.fp; };
// Fingerprints those photos lack (it.fp), made and kept. on() = go on; told(done, total) → { made, failed }
async function dupPrints(items, on, told) {
  await dupLoad();
  const todo = items.filter(it => !dupKnown(it)); let done = 0, made = 0, failed = 0, put = [];
  if (!todo.length) return { made, failed };
  if (!NIGHT) await startEngines();
  await eachOf(todo, 4, async (it) => {
    if (job.gate) await job.gate;
    if (!on()) return;
    try { it.fp = { s: dupStamp(it), d: await dupPrint(it) }; put.push(it); made++; } catch (e) { failed++; console.warn('dup', it.name, e); }
    told(++done, todo.length);
    if (put.length >= 200) { const l = put; put = []; await dupKeep(l); }
  });
  await dupKeep(put);
  return { made, failed };
}
// Pairs that look alike [i, j, likeness]; null when stopped
async function dupAlike(items, min, on, told) {
  const len = (it) => (it.meta && it.meta.duration) || 0, vid = items.map(isVideo);
  const pairs = await alikePairs(items.map(it => it.fp && it.fp.d), { min, pause: async () => { if (job.gate) await job.gate; await breathe(); return on(); }, told,
    same: (i, j) => vid[i] === vid[j] && (!vid[i] || Math.abs(len(items[i]) - len(items[j])) <= Math.max(1, 0.03 * len(items[i]))) });
  return on() ? pairs : null;
}
// The same picture (it.fp.x)? asked only of the pairs that look it and have the same size → these pairs; null when stopped
const DUP_LOOK = 0.985;
async function dupSure(items, pairs, on, told) {
  const maybe = pairs.filter(([i, j, s]) => s >= DUP_LOOK && (!dupPixels(items[i]) || !dupPixels(items[j]) || dupPixels(items[i]) === dupPixels(items[j])));
  const ask = [...new Set(maybe.flatMap(p => [items[p[0]], items[p[1]]]))].filter(it => it.fp.x === undefined); let n = 0, put = [];
  for (const it of ask) {
    if (job.gate) await job.gate;
    if (!on()) break;
    try { it.fp.x = await dupExact(it); put.push(it); } catch (e) { it.fp.x = null; console.warn('dup exact', it.name, e); }
    told(++n, ask.length);
    if (put.length >= 50) { const l = put; put = []; await dupKeep(l); }
  }
  await dupKeep(put);
  return on() ? maybe : null;
}
// Night (after the faces and the file check): all of it but the groups, so that the search has only the comparison left to do.
// pm.dupReady: '1' once the copies of all the fingerprints have been checked. → { d: photos prepared, left }
const dupAutoOn = () => lsGet('pm.dupAuto', navigator.webdriver ? '0' : '1') === '1';
// asked: the user's search (pm.dup.scope), its page closed meanwhile
async function dupNight(until, asked = false) {
  if (asked) dupScopeBack();
  const items = (asked ? dupScope() : state.items).filter(it => it.meta), whole = items.length === state.items.filter(it => it.meta).length; let d = 0, ready = false;
  const run = dup.prep = { stop: false, text: 'Préparation…' }, said = (text) => (n, all) => { run.text = `${text} ${n} / ${all}`; };
  const on = () => !run.stop && !job.stopped && Date.now() < until, told = (...a) => { if (dup.prep === run) jobTell('dups', ...a); }, tell = (n, all) => { said('Préparation')(n, all); told(n, all); };
  if (!on()) { dup.prep = null; return { d, left: true }; }
  jobStart('dups', items.length, () => { run.stop = true; });
  try {
    d = (await dupPrints(items, on, tell)).made;
    if (d) lsSet('pm.dupReady', '0');
    ready = lsGet('pm.dupReady', '0') === '1';
    if (on() && !ready) {
      const pairs = await dupAlike(items, DUP_LOOK, on, (p) => { said('Comparaison')(Math.round(p * items.length), items.length); told(Math.round(p * items.length), items.length, 'run', { step: 'Comparaison' }); });
      ready = !!(pairs && await dupSure(items, pairs, on, (n, all) => told(n, all, 'run', { step: 'Contrôle des copies' })));
      if (ready && whole) lsSet('pm.dupReady', '1');
    }
  } finally { told(d, items.length, 'end', asked && ready ? { note: 'recherche prête, à relancer dans Vue ▸ Doublons' } : {}); if (dup.prep === run) dup.prep = null; }
  return { d, left: asked ? !ready && !run.stop && !job.stopped : Date.now() >= until };
}
// What is searched, kept while a search runs: gone on with off screen or at the next opening if the app is closed.
const dupScopeKeep = () => lsSet('pm.dup.scope', JSON.stringify({ by: dup.by, from: dup.from, to: dup.to, folders: dup.folders || [] }));
function dupScopeBack() { const q = lsJson('pm.dup.scope', null) || {}; Object.assign(dup, { by: q.by === 'folder' ? 'folder' : 'date', from: q.from || '', to: q.to || '', folders: Array.isArray(q.folders) ? q.folders : [] }); }
// Search: fingerprints (those missing), pairs, then exact check of the pairs that look identical. In the app, a
// notification as soon as there is real work (≥ 10 photos to read), and it goes on with its window closed.
async function dupSearch() {
  if (dup.run) return;
  if (dup.prep) { dup.prep.stop = true; dup.prep = null; } // the search does it itself
  const items = dupScope().filter(it => it.meta), run = dup.run = { stop: false, text: 'Préparation…', part: 0 }, gen = loadGen;
  const on = () => !run.stop && gen === loadGen;
  const tell = (text, part) => { run.text = text; run.part = part; dupTold(); };
  let told = false; const start = (all, min) => jobStart('dups', all, () => { run.stop = true; }, min);
  const work = (n, all, step) => { if (!told && all >= 10 && on()) { told = true; dupScopeKeep(); start(all); } jobTell('dups', n, all, 'run', { step }); };
  start(items.length, Infinity);
  dup.kept = false; dup.pairs = null; dup.failed = 0; dup.sel.clear(); dup.folded.clear(); dup.anchor.id = null;
  renderDups();
  try {
    await ignTake();
    dup.failed = (await dupPrints(items, on, (n, all) => { tell(`Analyse ${n} / ${all}…`, 0.8 * n / all); work(n, all); })).failed;
    if (!on()) return;
    const pairs = await dupAlike(items, DUP_MIN, on, (p) => { tell('Comparaison…', 0.8 + 0.1 * p); jobTell('dups', Math.round(p * items.length), items.length, 'run', { step: 'Comparaison' }); }); if (!pairs) return;
    const maybe = await dupSure(items, pairs, on, (n, all) => { tell(`Contrôle des copies ${n} / ${all}…`, 0.9 + 0.1 * n / all); work(n, all, 'Contrôle des copies'); }); if (!maybe) return;
    for (const p of maybe) if (items[p[0]].fp.x && items[p[0]].fp.x === items[p[1]].fp.x) p[2] = DUP_SAME;
    dup.items = items; dup.pairs = pairs;
  } catch (e) { toast('Recherche impossible : ' + e.message, 'error'); }
  finally {
    dup.run = null; dupGroups();
    const found = dup.pairs ? (dup.groups.length ? plural(dup.groups.length, 'groupe') : 'aucun') : '';
    jobTell('dups', items.length, items.length, 'end', found ? { note: found } : {}); if (told) localStorage.removeItem('pm.dup.scope');
    if (!dup.dlg && dup.pairs) { dup.kept = true; toast(`Doublons : ${found}`, 'ok', dup.groups.length ? { label: 'Voir', run: openDups } : null); }
    renderDups();
  }
}
function dupTold() { const s = $('#duprun'); if (s && dup.run) { s.textContent = job.why ? `En pause : ${job.why}` : dup.run.text; $('#dupbar').value = dup.run.part; } }
// Best photo first: more pixels, motion kept, more data, heavier, older name
function dupGroups() {
  dup.groups = []; if (!dup.pairs) return;
  const L = dup.items, min = DUP_LEVELS[dupLevel()][1], here = L.map(it => state.byId.get(it.id) === it);
  const anyOff = ignAny('d'), near = dup.pairs.filter(([i, j, s]) => s >= min && here[i] && here[j] && !(anyOff && dupIsOff(L[i], L[j])));
  const data = new Map(), of = (i) => { if (!data.has(i)) data.set(i, [dupPixels(L[i]), L[i].meta.motion ? 1 : 0, Object.keys(dupData(L[i])).length + (cur(L[i], 'tags') || []).length, L[i].size || 0]); return data.get(i); };
  const order = [...new Set(near.flatMap(p => [p[0], p[1]]))].sort((a, b) => { const x = of(a), y = of(b); for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return y[k] - x[k]; return L[a].name.length - L[b].name.length || NAME_ORDER.compare(L[a].name, L[b].name); });
  dup.groups = groupPairs(near, order, () => true).map(([a, ...rest]) => ({ key: String(L[a].id), items: [L[a], ...rest.map(([j]) => L[j])], of: new Map(rest.map(([j, s]) => [L[j], s])) }))
    .sort((a, b) => PLAIN_ORDER.compare(dateKey(b.items[0]), dateKey(a.items[0])));
  for (const g of dup.groups) g.label = `${fmtShort(dateKey(g.items[0]))} · ${relName(g.items[0].rel || '')}`;
  const ids = new Set(dup.groups.flatMap(g => g.items.map(it => it.id))); for (const id of dup.sel) if (!ids.has(id)) dup.sel.delete(id);
}
const dupPct = (s) => s >= DUP_SAME ? 'Identique' : `${Math.min(99, Math.round(s * 100))} %`;
const dupPairs = () => dup.groups.flatMap(g => g.items.slice(1).map(it => ({ g, a: g.items[0], b: it, s: g.of.get(it) })));

// What a photo has, and what it has that the other lacks: { field: value } (keywords: only the missing ones)
const DUP_FIELDS = ['title', 'desc', 'rating', 'author', 'rights', 'gps', 'place'];
const dupData = (it) => Object.fromEntries(DUP_FIELDS.map(f => [f, cur(it, f)]).filter(([f, v]) => clipHas(f, v)));
function dupMissing(keep, it) {
  const has = dupData(keep), out = Object.fromEntries(Object.entries(dupData(it)).filter(([f]) => !(f in has)));
  const mine = cur(keep, 'tags') || [], tags = (cur(it, 'tags') || []).filter(t => !mine.some(m => under(m, t)));
  if (tags.length) out.tags = tags;
  return out;
}
// Fields of the comparison, chosen in Paramètres (pm.dup.fields): { key: [label, text(it), size of the value?] }
const DUP_ROWS = { size: ['Taille', it => fmtSize(it.size), it => it.size || 0], dims: ['Dimensions', it => dupDims(it), it => dupPixels(it)], date: ['Date', it => fmtDate(dateKey(it), cur(it, 'offset'))],
  folder: ['Dossier', it => it.rel || relName('')], type: ['Type', it => `${typeOf(it)} · ${formatOf(it)}`], camera: ['Appareil', it => camOf(it)], tags: ['Mots-clés', it => keywordsOf(it).map(leafOf).join(', ')],
  people: ['Personnes', it => peopleOf(it).join(', ')], ...Object.fromEntries(DUP_FIELDS.map(f => [f, [FIELD_LABELS[f], it => clipHas(f, cur(it, f)) ? clipText(f, cur(it, f)) : '']])) };
const dupFields = () => { const v = lsJson('pm.dup.fields', null); return Object.keys(DUP_ROWS).filter(k => Array.isArray(v) ? v.includes(k) : k !== 'dims'); };
const dupNote = (it) => ['size', 'dims'].filter(k => dupFields().includes(k)).map(k => DUP_ROWS[k][1](it)).filter(Boolean).join(' · ');
function openDupFields() {
  const d = openSheet({ id: 'dupfieldsdlg' });
  const draw = () => d.replaceChildren(sheetHead('Doublons'), capChips('Champs comparés', 'dupfields', Object.entries(DUP_ROWS).map(([k, [l]]) => [k, l]), dupFields(), (l) => { lsSet('pm.dup.fields', JSON.stringify(l)); draw(); }), closeRow(d));
  draw(); d.showModal();
}
function dupTake(keep, it) {
  for (const [f, v] of Object.entries(dupMissing(keep, it))) setEdit(keep, f, f === 'tags' ? [...(cur(keep, 'tags') || []), ...v] : JSON.parse(JSON.stringify(v)));
}
const dupLacks = (keep, it) => Object.entries(dupMissing(keep, it)).map(([f, v]) => f === 'tags' ? v.map(leafOf).join(', ') : FIELD_LABELS[f].toLowerCase()).join(' · ');

// Deletes photos of the groups: the phone's trash, or the files of the open folder (undo kept). Asks first; data the
// photo kept in the group lacks can be taken over (pending edits).
async function dupDelete(items) {
  if (!items.length || state.saving) return false;
  const gone = new Set(items), lost = []; let whole = 0;
  for (const g of dup.groups) {
    const keep = g.items.find(it => !gone.has(it)); if (!keep) { whole++; continue; }
    for (const it of g.items) if (gone.has(it) && Object.keys(dupMissing(keep, it)).length) lost.push([keep, it]);
  }
  let take = false, sure = false;
  if (lost.length || whole) {
    const act = await new Promise(res => {
      const go = (v) => ({ run: () => res(v) }), del = items.every(inPlaceOf) ? 'Mettre à la corbeille' : 'Supprimer';
      const text = [whole ? `${whole > 1 ? `Dans ${whole} groupes, aucune photo ne sera gardée` : 'Aucune photo de ce groupe ne sera gardée'}.` : '',
        lost.length === 1 ? `${lost[0][1].name} a des données absentes de la photo gardée : ${dupLacks(...lost[0])}.` : lost.length ? `${lost.length} photos ont des données absentes de la photo gardée.` : ''].filter(Boolean).join(' ');
      const d = actionSheet(`Supprimer ${filesLabel(items)} ?`, text, [lost.length ? { icon: 'copy', label: 'Reprendre ces données et supprimer', ...go('take') } : null,
        { icon: 'trash', label: lost.length ? 'Supprimer sans les reprendre' : del, danger: true, ...go('del') }]);
      d.addEventListener('close', () => setTimeout(() => res(null), 50));
    });
    if (!act) return false;
    take = act === 'take'; sure = true;
  }
  if (!(items.every(inPlaceOf) ? await trashItems(items, sure) : await deleteFiles(items, sure))) return false;
  if (take) { for (const [k, it] of lost) dupTake(k, it); afterEdit([...new Set(lost.map(l => l[0]))]); toast('Données reprises : elles restent à enregistrer.'); }
  dupGroups(); renderDups();
  return true;
}
// Files of the open folder: deleted for good, copies kept for « Annuler » as long as they fit
async function deleteFiles(items, sure = false) {
  const size = items.reduce((n, it) => n + (it.size || 0), 0), back = size < UNDO_MAX;
  if ((!sure || !back) && !await askSheet(back ? 'Supprimer ?' : 'Supprimer définitivement ?', `${filesLabel(items)} · ${back ? 'annulation possible pendant 2 jours' : 'trop volumineux pour pouvoir annuler'}`, { label: 'Supprimer', icon: 'trash', danger: true })) return false;
  state.saving = true; saveStart(items.length); updateSaveButton(); undoBegin();
  const done = [], errors = [];
  for (const [i, it] of items.entries()) {
    if (state.saveStop) break;
    jobTell('saves', i, items.length, 'run', { step: 'Suppression' }); setStatus(`Suppression ${i + 1} / ${items.length}…`);
    try {
      const e = back ? await undoSave(it, await snapshotOf(it)) : null;
      if (back && !e) throw new Error('pas assez de place pour garder une copie, fichier laissé');
      await it.dirHandle.removeEntry(it.name);
      if (e) await undoPut({ ...e, name: it.name, gone: 1, rel: it.rel || '', path: undoPath(it) }, it);
      done.push(it);
    } catch (x) { errors.push(`${it.name} : ${x.message}`); }
  }
  await undoEnd(); undo.fresh = false; state.saving = false; jobTell('saves', done.length, items.length, 'end');
  dropItems(done); setStatus(countText());
  if (errors.length) toast(`${plural(done.length, 'fichier')} supprimé${done.length > 1 ? 's' : ''}, ${errors.length} erreur(s). ${errors.slice(0, 3).join(' | ')}`, 'error');
  else toast(`${plural(done.length, 'fichier')} supprimé${done.length > 1 ? 's' : ''}`, 'ok');
  return done.length > 0;
}

function openDups() {
  if (dup.dlg) return;
  if (!state.items.length) return toast('Ouvrez d\'abord un dossier de photos.');
  if (state.loading) return toast('Lecture des photos en cours…');
  if (!dup.by) dup.by = lsGet('pm.dup.by', 'date') === 'folder' ? 'folder' : 'date';
  const at = state.phone ? (phone.view === 'albums' ? phone.album : phone.view === 'folders' ? phone.path : null) : null; // where the user is
  if (dup.kept && dup.pairs) dupGroups();
  else if (!dup.run) { if (!dup.folders || at) dup.folders = at ? [at + '/*'] : []; dup.pairs = null; dup.groups = []; dup.sel.clear(); }
  dup.kept = false;
  dup.dlg = openSheet({ cls: 'tagpick wide', id: 'dupdlg', onClose: () => { dup.dlg = null; dup.list = null; if (dup.run && hasJobs()) return; if (dup.run) dup.run.stop = true; dup.items = []; dup.pairs = null; dup.groups = []; } });
  renderDups(); dup.dlg.showModal();
}
const dupLevelSeg = (redraw) => segBtns(Object.entries(DUP_LEVELS).map(([k, [l, , t]]) => [k, l, t]), dupLevel(), (k) => { lsSet('pm.dup.level', k); redraw(); }, { id: 'duplevel', attr: 'level' });
function renderDups() {
  if (dup.view) renderDupView();
  const d = dup.dlg; if (!d) return;
  if (dup.run) {
    d.replaceChildren(sheetHead('Doublons'), h('div', { class: 'dupwait' }, h('div', { id: 'duprun' }, job.why ? `En pause : ${job.why}` : dup.run.text), h('progress', { id: 'dupbar', max: 1, value: dup.run.part })),
      h('div', { class: 'frow' }, h('button', { class: 'ghost', onclick: () => stopRun('dups') }, 'Arrêter')));
    return;
  }
  dup.pairs ? renderDupList(d) : renderDupAsk(d);
}
function renderDupAsk(d) {
  const old = $('.dupask', d), y = old ? old.scrollTop : 0, n = dupScope().length, set = (o) => { Object.assign(dup, o); renderDups(); };
  const day = (k, label) => h('label', { class: 'fl' }, label, h('input', { type: 'date', value: dup[k], 'data-k': k, onchange: (e) => set({ [k]: e.target.value }) }));
  const now = dtParts(localDt(Date.now())), iso = (y, m, dd) => new Date(Date.UTC(y, m - 1, dd)).toISOString().slice(0, 10);
  const presets = [['Toutes les dates', '', ''], ['Ce mois-ci', iso(now[0], now[1], 1), ''], ['3 derniers mois', iso(now[0], now[1] - 3, now[2]), ''], ['Cette année', iso(now[0], 1, 1), ''], ['L\'an dernier', iso(now[0] - 1, 1, 1), iso(now[0] - 1, 12, 31)]];
  const body = h('div', { class: 'dupask' },
    sheetSec('Chercher', segBtns([['date', 'Par date'], ['folder', 'Par dossier']], dup.by, (k) => { lsSet('pm.dup.by', k); set({ by: k }); }, { id: 'dupby', attr: 'by' }),
      dup.by === 'date' ? h('div', {}, h('div', { class: 'fchips' }, ...presets.map(([l, a, b]) => fchip(dup.from === a && dup.to === b, l, () => set({ from: a, to: b })))), h('div', { class: 'grid2' }, day('from', 'Du'), day('to', 'Au')))
        : folderSection(filterStats().folders, dup.folders, (l) => set({ folders: l }))),
    sheetSec('Ressemblance', dupLevelSeg(renderDups), h('p', { class: 'intro' }, DUP_LEVELS[dupLevel()][2])));
  d.replaceChildren(sheetHead('Doublons'), body, h('div', { class: 'frow' }, h('button', { class: 'ghost', onclick: () => d.close() }, 'Fermer'),
    h('button', { id: 'btn-dupgo', disabled: n < 2 || null, onclick: dupSearch }, icon('search'), `Chercher (${plural(n, 'photo')})`)));
  body.scrollTop = y;
}
function renderDupList(d) {
  const old = dup.list, y = old ? old.host.scrollTop : 0, G = dup.groups, copies = G.flatMap(g => g.items.slice(1)), chosen = G.flatMap(g => g.items).filter(it => dup.sel.has(it.id));
  const host = h('div', { class: 'plist' }), L = dup.list = makeList(host), redraw = () => renderDups();
  const flip = (l) => { const on = l.every(it => dup.sel.has(it.id)); for (const it of l) on ? dup.sel.delete(it.id) : dup.sel.add(it.id); redraw(); };
  const first = new Set(G.map(g => g.items[0])), score = new Map(G.flatMap(g => [...g.of]));
  const card = (it, pos) => {
    const c = h('div', { class: 'card' + (dup.sel.has(it.id) ? ' sel' : ''), 'data-id': it.id, 'data-pos': pos, tabindex: 0, title: itemLabel(it),
      onclick: (e) => { if (cardClick(e, L.order, it, pos, dup.sel, dup.anchor) === 'plain') openDupView(it); else redraw(); } },
      h('div', { class: 'thumb' }, dupImg(it), h('span', { class: 'chk', title: 'Cocher pour supprimer' }, dup.sel.has(it.id) ? '✓' : ''),
        h('span', { class: 'vid' + (first.has(it) ? ' keep' : '') }, first.has(it) ? 'Meilleure' : dupPct(score.get(it)))),
      h('div', { class: 'cap' }, h('div', { class: 'nm' }, it.name), h('div', { class: 'dt' }, dupNote(it)), h('div', { class: 'tg' }, it.rel || relName(''))));
    if (!it.thumbUrl) io.observe(c);
    return c;
  };
  const keys = G.map(g => g.key), size = copies.reduce((n, it) => n + (it.size || 0), 0), allOn = copies.length > 0 && copies.every(it => dup.sel.has(it.id));
  const off = dup.pairs.filter(([i, j]) => dupIsOff(dup.items[i], dup.items[j]));
  const undoable = undo.last && undo.last.list.some(e => e.gone);
  d.replaceChildren(...[sheetHead('Doublons', G.length ? `${plural(G.length, 'groupe')} · ${plural(copies.length, 'copie')} · ${fmtSize(size)}` : `Aucun sur ${plural(dup.items.length, 'photo')}`),
    h('div', { class: 'duplevel pages' }, dupLevelSeg(() => { dupGroups(); redraw(); }), foldAllBtn(keys, dup.folded, redraw)), host,
    h('div', { class: 'frow dupfoot' }, h('button', { class: 'ghost', title: 'Autre recherche', 'data-k': 'back', onclick: () => { dup.pairs = null; dup.groups = []; dup.sel.clear(); redraw(); } }, icon('back')),
      undoable ? h('button', { class: 'ghost', title: 'Annuler la dernière suppression', 'data-k': 'undo', onclick: async () => { if (await undoLast()) dupSearch(); } }, icon('undo')) : null,
      h('span', { class: 'grow' }), copies.length ? h('button', { class: 'ghost', 'data-k': 'all', title: 'Cocher toutes les photos sauf la meilleure de chaque groupe', onclick: () => { if (allOn) dup.sel.clear(); else for (const it of copies) dup.sel.add(it.id); redraw(); } }, allOn ? 'Décocher' : 'Cocher les copies') : null,
      copies.length ? h('button', { class: 'danger', 'data-k': 'del', disabled: !chosen.length || null, onclick: () => dupDelete(chosen) }, icon('trash'), `Supprimer${chosen.length ? ` (${chosen.length})` : ''}`) : null)].filter(Boolean));
  onPinch(host); listReset(L);
  if (!G.length) host.append(emptyBox(icon('photos', 'hero'), 'Aucun doublon à ce niveau de ressemblance'));
  listGroups(L, G, { folded: dup.folded, fkey: (g) => g.key, isSel: (it) => first.has(it) || dup.sel.has(it.id), selTitle: 'Cocher les copies de ce groupe', onSelect: (g) => flip(g.items.slice(1)), redraw, card });
  if (dup.failed) listRow(L, () => h('p', { class: 'intro duprow' }, `${plural(dup.failed, 'fichier')} sans aperçu, non comparé${dup.failed > 1 ? 's' : ''}.`));
  if (off.length) listRow(L, () => h('div', { class: 'duprow' }, h('button', { class: 'text small', 'data-k': 'unhide', onclick: () => { ignPut('d', new Map(off.map(([i, j]) => [dupKey(dup.items[i], dup.items[j]), 0]))); dupGroups(); redraw(); } }, `Réafficher les ignorés (${off.length})`)));
  listFinish(L, y); host.scrollTop = y;
}
// One of the two photos on the whole screen; the other takes its place at the same zoom (arrows, buttons)
function openDupBig(two, at, del) {
  if ($('#dupbigdlg')) return;
  const urls = [], d = openSheet({ cls: 'dupbig', id: 'dupbigdlg', backdrop: false, onClose: () => { for (const u of urls) URL.revokeObjectURL(u); } });
  const stage = h('div', { class: 'bigstage' }), foot = h('div', { class: 'frow dupfoot' }), z = { k: 1, x: 0, y: 0 };
  const pics = two.map(it => {
    const el = h('div', { class: 'bigpic' }, dupImg(it)), put = (u) => { if (d.open) el.replaceChildren(mediaEl(it, u)); };
    // HEIC: the usual preview, then every pixel (to compare sharpness)
    bigPreviewUrl(it).then(put).then(() => HEIF_EXTS.includes(it.ext) && dupPixels(it) > 1600 * 1200 ? fileOf(it).then(file => heifDecoder().call({ file, maxSize: 1e5 })).then(b => { if (d.open) { const u = URL.createObjectURL(b); urls.push(u); put(u); } }) : null)
      .catch(e => console.warn('dup big', it.name, e));
    return el;
  });
  const inner = h('div', { class: 'zin' }, ...pics), show = (i) => {
    at = i; pics.forEach((p, k) => p.classList.toggle('off', k !== i));
    foot.replaceChildren(...[h('div', { class: 'bigname' }, h('b', {}, two[i].name), h('small', {}, dupNote(two[i]))),
      segBtns([[0, '1'], [1, '2']], i, show, { id: 'dupbigseg', attr: 'n' }),
      del ? h('button', { class: 'danger', title: `Supprimer ${two[i].name}`, 'data-k': 'del', onclick: async () => { if (await del([two[i]])) d.close(); } }, icon('trash')) : null,
      h('button', { title: 'Fermer', 'data-k': 'close', onclick: () => d.close() }, icon('close'))].filter(Boolean));
  };
  stage.append(inner); if (!two.some(isVideo)) zoomPic(stage, inner, z);
  d.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); show(1 - at); } });
  d.append(stage, foot); show(at); d.showModal();
}
const dupImg = (it) => it.thumbUrl ? h('img', { src: it.thumbUrl, alt: '', loading: 'lazy' }) : h('div', { class: 'ph' }, '…');

// Two photos side by side (the best of the group and one that looks like it), zoomed together
function openDupView(it) {
  const P = dupPairs(); if (!P.length) return;
  dup.pos = Math.max(0, P.findIndex(p => p.b === it || p.a === it));
  if (!dup.view) {
    const d = dup.view = openSheet({ cls: 'dupview', id: 'dupviewdlg', onClose: () => { dup.view = null; dupDrop([]); if (dup.dlg) renderDups(); } });
    d.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); dupStep(e.key === 'ArrowLeft' ? -1 : 1); } });
    d.shown = []; renderDupView(); d.showModal();
  } else renderDupView();
}
function dupStep(k) { const n = dupPairs().length; dup.pos = Math.max(0, Math.min(n - 1, dup.pos + k)); renderDupView(); }
let dupBig = []; // full pictures loaded for the comparison
function dupDrop(keep) { for (const it of dupBig) if (!keep.includes(it) && !state.selected.has(it.id)) dropBig(it); dupBig = keep; }
// The two pictures zoomed together, head(it): line above each; del: deletion offered in the large view (null: none)
function dupPanes(two, head, del) {
  const zooms = [], z = [0, 1].map(() => ({ k: 1, x: 0, y: 0 })); let busy = false;
  const wide = two.every(it => { const w = dupDims(it).split(' × ').map(Number); return !(w[0] < w[1]); });
  const pane = (it, i) => {
    const [w, hh] = dupDims(it).split(' × ').map(Number), video = isVideo(it), wrap = h('div', { class: 'ufpic' }), inner = h('div', { class: 'zin' }, dupImg(it));
    const fit = (W, H) => { wrap.style.aspectRatio = `${W} / ${H}`; wrap.style.width = `min(100%, calc(var(--ph) * ${(W / H).toFixed(4)}))`; };
    if (w && hh) fit(w, hh);
    wrap.append(inner);
    if (!video) zooms[i] = zoomPic(wrap, inner, z[i], (v) => { const o = zooms[1 - i]; if (busy || !o) return; busy = true; o(v.k, v.x, v.y); busy = false; });
    if (video || BROWSER_IMG.includes(it.ext) || HEIF_EXTS.includes(it.ext)) bigPreviewUrl(it).then(u => {
      if (!wrap.isConnected) return;
      const m = mediaEl(it, u); if (!video) m.onload = () => { if (!w) fit(m.naturalWidth, m.naturalHeight); };
      inner.replaceChildren(m);
    }).catch(() => {});
    // A tap (not the first of a double one, nor a drag) or the button shows it large
    if (!video) { let t = 0; wrap.addEventListener('click', (e) => { if (e.target.closest('button')) return; clearTimeout(t); t = e.detail > 1 ? 0 : setTimeout(() => { if (wrap.isConnected) openDupBig(two, i, del); }, 260); }); }
    wrap.append(h('button', { class: 'fbtoggle', 'data-k': 'big', title: 'Afficher en grand', onclick: () => openDupBig(two, i, del) }, icon('expand')));
    return h('div', { class: 'duppane', 'data-id': it.id }, h('div', { class: 'dupname' }, ...head(it)), wrap);
  };
  return h('div', { class: 'duppair' + (wide ? ' wide' : '') }, pane(two[0], 0), pane(two[1], 1));
}
function renderDupView() {
  const d = dup.view, P = dupPairs(); if (!d) return;
  if (!P.length) { d.close(); return; }
  dup.pos = Math.min(dup.pos, P.length - 1);
  const { g, a, b, s } = P[dup.pos], two = [a, b];
  dupDrop(two);
  // What differs among the chosen fields; the larger in bold
  const rows = dupFields().map(k => DUP_ROWS[k]).map(([l, get, n]) => [l, get(a) || '—', get(b) || '—', n ? Math.sign(n(a) - n(b)) : 0]).filter(([, x, y]) => x !== y);
  const ignore = (l) => { const m = new Map(); for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) m.set(dupKey(l[i], l[j]), 1); ignPut('d', m); dupGroups(); renderDups(); };
  const take = [[a, b], [b, a]].filter(([k, o]) => Object.keys(dupMissing(k, o)).length);
  d.replaceChildren(sheetHead(s >= DUP_SAME ? 'Images identiques' : `Ressemblance ${dupPct(s)}`, `${dup.pos + 1} / ${P.length}`),
    h('div', { class: 'dupbody' }, dupPanes(two, (it) => [h('span', { class: 'nm', title: itemLabel(it) }, it.name),
      h('button', { class: 'danger small', title: `Supprimer ${it.name}`, onclick: () => dupDelete([it]) }, icon('trash'), 'Supprimer')], dupDelete),
      !rows.length ? h('p', { class: 'intro' }, 'Aucune différence dans les champs comparés.') : h('table', { class: 'duptable' }, h('tbody', {}, ...rows.map(([l, x, y, n]) => h('tr', {}, h('th', {}, l), h('td', { class: n > 0 ? 'best' : '' }, x), h('td', { class: n < 0 ? 'best' : '' }, y))))),
      take.length ? h('div', { class: 'ckfix' }, ...take.map(([k, o]) => h('button', { class: 'ghost small', 'data-k': k === a ? 'take-b' : 'take-a', onclick: () => { dupTake(k, o); afterEdit([k]); toast('Données reprises : elles restent à enregistrer.', 'ok'); renderDupView(); } },
        h('span', {}, `Copier vers ${k.name}`), h('small', {}, dupLacks(k, o))))) : null),
    h('div', { class: 'frow dupfoot' }, h('button', { class: 'ghost', title: 'Précédent (←)', disabled: !dup.pos || null, 'data-k': 'prev', onclick: () => dupStep(-1) }, icon('back')),
      h('button', { class: 'ghost', title: 'Suivant (→)', disabled: dup.pos >= P.length - 1 || null, 'data-k': 'next', onclick: () => dupStep(1) }, icon('chevron')), h('span', { class: 'grow' }),
      g.items.length > 2 ? h('button', { class: 'ghost', 'data-k': 'offall', title: 'Ne plus proposer les photos de ce groupe comme doublons', onclick: () => ignore(g.items) }, `Ignorer les ${g.items.length}`) : null,
      h('button', { class: 'ghost', 'data-k': 'off', title: 'Ne plus proposer ces deux photos comme doublons', onclick: () => ignore(two) }, 'Ignorer'), h('button', { title: 'Fermer', onclick: () => d.close() }, isMobile() ? icon('close') : 'Fermer')));
}

// ---------------------------------------------------------------------------
// Large view and phone layout
// ---------------------------------------------------------------------------
// Touch screen or narrow window (same limits in the CSS); isWide(): tablet or unfolded phone among them, the panel
// opens beside the photos instead of taking their place.
const mobileMq = window.matchMedia('(max-width: 800px), (pointer: coarse)'), wideMq = window.matchMedia('(min-width: 600px)');
function isMobile() { return mobileMq.matches; }
function isWide() { return isMobile() && wideMq.matches; }
const editOpen = () => document.body.classList.contains('m-edit');
// Phone folded / unfolded, tablet turned, window resized over a limit
function onScreenChange() {
  applyThumbs(); placeAll(); renderPanel(); updateTabs(); queueViewer();
  if (map) setTimeout(() => map && map.invalidateSize(), 0);
  requestAnimationFrame(showCard);
}

// Phone: "Photos" (grid or large view) or "Modifier" (the panel): one at a time, or side by side (isWide()).
// Android app back button: closes what is open (dialog, large view, edit tab); false when there is nothing to close.
function appBack() {
  const dlg = $$('dialog[open]').pop();
  if (dlg && dlg === facesDlg && fui.picking) { endFacesPicking(); return true; }
  if (dlg && dlg === facesDlg && fui.searchOpen) { fui.searchOpen = false; renderFaces(); return true; }
  if (dlg && dlg.goBack && dlg.goBack()) return true;
  if (dlg) { if (dlg !== libDialog) dlg.close(); else if (!libEnd()) closeLibrary(); return true; }
  if (state.view === 'big' || state.view === 'map') { setView('grid'); return true; }
  if (editOpen()) { setMobileTab(false); return true; }
  if (state.pick && state.pick.back) { leavePick(true); return true; }
  if (state.picking) { endPicking(); return true; }
  if (foldSearch()) return true;
  if (state.filter) { setSearchOpen(false); return true; }
  return phoneBack();
}
function setMobileTab(edit) {
  const p = state.pick;
  if (!edit && p && editOpen()) {
    if (p.one) { p.one = false; document.body.classList.remove('m-edit'); leavePick(true); return; }
    if (p.kept) { state.selected.clear(); for (const id of p.kept) state.selected.add(id); p.kept = null; document.body.classList.remove('m-edit'); syncSelection(); }
  }
  document.body.classList.toggle('m-edit', !!edit);
  if (edit && panelStale) renderPanel();
  updateTabs();
  if (edit && map) setTimeout(() => map && map.invalidateSize(), 0);
  if (!edit) queueViewer();
  if (isWide() || (!edit && gridBehind)) showCard(); // side by side: the cards have moved
}
function updateTabs() {
  const n = state.selected.size, edit = editOpen(), back = isWide() ? 'Fermer le volet' : 'Revenir aux photos';
  // Library or Personnes open over the photos: no « Modifier » button
  document.body.classList.toggle('over', !!((libDialog && libDialog.open) || facesDlg));
  document.body.classList.toggle('ufopen', !!facesDlg);
  document.body.classList.toggle('libopen', !!(libDialog && libDialog.open));
  document.body.classList.toggle('hassel', n > 0);
  document.body.classList.toggle('files', fileItems().length > 0);
  $('#act-move').classList.toggle('hidden', !apkIndex());
  $('#act-open').classList.toggle('hidden', fileItems().length !== 1 || !(edit || state.view === 'big'));
  drawCheckBtn(); checkBtnSoon();
  placeActions(); placeToTop(); drawReview();
  const b = $('#tab-edit');
  b.title = edit ? back : 'Modifier les photos sélectionnées';
  b.replaceChildren(icon(edit ? isWide() ? 'chevron' : 'back' : 'edit'), !edit && n ? h('span', { class: 'n' }, n.toLocaleString('fr-FR')) : '');
  b.setAttribute('aria-label', edit ? back : n ? `Modifier (${n})` : 'Modifier');
}

function setView(v) {
  if (v === 'big' && !state.selected.size) {
    const first = visibleItems()[0];
    if (!first) return;
    state.selected.add(first.id); state.anchor = first.id; syncSelection();
  }
  const wasMap = state.view === 'map';
  state.view = v;
  const tt = $('#totop'); if (tt) tt.classList.add('hidden');
  document.body.classList.toggle('big', v === 'big');
  document.body.classList.toggle('mapv', v === 'map');
  updateFloatbar();
  if (v === 'map' || wasMap) renderFolderMap();
  renderViewer(); renderPanel(); drawReview();
  if (v === 'grid') {
    const card = state.anchor != null && cardOf(state.anchor);
    if (card) card.scrollIntoView({ block: 'nearest' });
  }
}

// The photo shown large: the last one clicked if it is selected, else the first selected one.
function viewerItem() {
  const items = sel(); if (!items.length) return null;
  return items.find(i => i.id === state.anchor) || items[0];
}

let viewerQueued = false;
function queueViewer() {
  if (viewerQueued || state.view !== 'big') return;
  viewerQueued = true;
  queueMicrotask(() => { viewerQueued = false; renderViewer(); });
}

const viewerZoom = { id: null, z: null }; // of the photo shown; a redraw keeps it
function renderViewer() {
  const v = $('#viewer');
  if (state.view !== 'big') { v.textContent = ''; viewerZoom.id = null; hdrShow(null); stopMotion(); return; }
  const it = viewerItem();
  // With several photos selected, the arrows browse the selection; otherwise the whole (filtered) folder.
  const multi = state.selected.size > 1;
  const list = multi ? visibleItems().filter(x => state.selected.has(x.id)) : visibleItems();
  const idx = it ? list.findIndex(x => x.id === it.id) : -1;
  const oldImg = $('.stage .fwrap img, .stage .fwrap video', v);
  // The strip stays in place (it keeps its scroll); the name and the picture are drawn again above it
  const foot = $('.vfoot', v) || v.appendChild(viewerFoot());
  for (const el of $$(':scope > :not(.vfoot)', v)) el.remove();
  foot.before(h('div', { class: 'vbar' },
    h('span', { class: 'vname', title: it ? it.name : '' }, it ? it.name : ''),
    h('span', { class: 'vcount' }, idx >= 0 ? `${idx + 1} / ${list.length}${multi ? ' sélectionnées' : ''}` : '')), viewerInfo(it));
  for (const b of $$('.vacts :is([data-k=simple], [data-k=raw])', foot)) b.disabled = !it;
  $('.vacts [data-k=info]', foot).classList.toggle('on', viewInfo().on);
  strip.show(list, idx);
  const stage = h('div', { class: 'stage' });
  foot.before(stage);
  if (!it) { stage.append(h('div', { class: 'ph' }, 'Aucune photo sélectionnée.')); hdrShow(null, [], -1); stopMotion(); return; }
  const own = hdrShow(it, list, idx); // drawn by the phone: the page need not read it
  const src = it.bigSrc || it.thumbUrl || (own && own.size ? NO_PIC : null);
  let img = null;
  if (src) {
    // Re-use the element when the picture is the same, so a re-render does not flicker (nor stop a video).
    img = oldImg && oldImg.getAttribute('src') === src ? oldImg : it.bigSrc ? mediaEl(it, src) : h('img', { src, alt: '' });
    img.onload = fitViewer; img.onloadedmetadata = fitViewer;
  }
  const zin = h('div', { class: 'zin' }, h('div', { class: 'fwrap' }, img || h('div', { class: 'ph' }, 'Chargement…'), faceLayer(it)));
  stage.append(zin, ...[faceBtnOf(it)].filter(Boolean),
    h('button', { class: 'navbtn prv', title: 'Photo précédente (←)', disabled: idx <= 0, onclick: () => viewerStep(-1) }, '‹'),
    h('button', { class: 'navbtn nxt', title: 'Photo suivante (→)', disabled: idx < 0 || idx >= list.length - 1, onclick: () => viewerStep(1) }, '›'));
  onSwipe(stage, viewerStep, (d) => !!list[idx + d]);
  if (viewerZoom.id !== it.id) Object.assign(viewerZoom, { id: it.id, z: { k: 1, x: 0, y: 0 } });
  if (!isVideo(it)) zoomPic(stage, zin, viewerZoom.z, hdrSoon);
  for (const t of ['pointermove', 'pointerup', 'pointercancel']) stage.addEventListener(t, hdrSoon); // dragged by onSwipe()
  if (motionPlay.it && motionPlay.it !== it) stopMotion();
  else if (motionPlay.el) { $('.fwrap', stage).append(motionPlay.el); motionPlay.el.play().catch(() => {}); } // drawn again meanwhile
  motionBtn();
  fitViewer();
  if (!it.bigSrc && !(own && own.size !== false)) {
    bigPreviewUrl(it).then(u => { it.bigSrc = u; if (state.view === 'big' && viewerItem() === it) renderViewer(); }).catch(() => {});
  }
}

// App: the photo of the large view is drawn by the phone itself under the page (HdrView.kt), with its HDR and wide colours that a
// WebView does not show, exactly where its picture stands; the page's own picture goes transparent (:root.hdr) and keeps the
// face frames, the buttons, zoom and swipe. The photos around are read ahead, at the size of the screen: shown at once when
// their turn comes; the full picture is read when zoomed. map: photos read or being read, now: the one shown.
const NO_PIC = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'; // no thumbnail: holds the place
const HDR_EXTS = ['jpg', 'jpeg', ...HEIF_EXTS];
const hdr = { seq: 0, map: new Map(), now: null, idx: -1, dir: 1, last: '', paper: null, raf: 0 };
const hdrId = (it) => nat().hdr && it && natUri(it) && HDR_EXTS.includes(it.ext) ? `${natUri(it)}|${(it.fileHandle && it.fileHandle._e && it.fileHandle._e.mtime) || ''}` : null;
const hdrLoad = (e, full) => window.PhotosMetaApk.hdrLoad(e.uri, e.key, [...hdr.map.values()].map(x => x.key), full);
// → { key, size: { w, h, whole } once read, false: left to the page }
function hdrGet(it) {
  const id = hdrId(it); if (!id) return null;
  let e = hdr.map.get(id);
  if (!e) {
    e = { key: ++hdr.seq, uri: natUri(it), size: null }; hdr.map.set(id, e);
    e.p = hdrLoad(e, false).catch(() => false).then(r => { e.size = r || false; });
  }
  return e;
}
function hdrShow(it, list, idx) {
  if (!nat().hdr) return null;
  if (state.view !== 'big') { if (hdr.map.size) window.PhotosMetaApk.hdrHide(); hdr.map.clear(); hdr.now = null; hdr.idx = -1; hdrPlace(); return null; }
  const e = hdrGet(it); if (e && e === hdr.now) return e;
  if (hdr.idx >= 0 && idx !== hdr.idx) hdr.dir = idx < hdr.idx ? -1 : 1;
  Object.assign(hdr, { now: e, idx, last: '' });
  if (!e) { hdrPlace(); return null; }
  const known = !!e.size, d = hdr.dir;
  e.p.then(() => {
    if (hdr.now !== e) return;
    if (!known) e.size && $('#viewer .fwrap img') ? fitViewer() : renderViewer();
    const near = [idx, idx + d, idx + 2 * d, idx - d].map(i => list[i]).filter(Boolean), ids = new Set(near.map(hdrId));
    for (const k of hdr.map.keys()) if (!ids.has(k)) hdr.map.delete(k);
    for (const x of near) hdrGet(x);
  });
  return e;
}
const hdrSoon = () => { if (hdr.now && !hdr.raf) hdr.raf = requestAnimationFrame(() => { hdr.raf = 0; hdrPlace(); }); };
function hdrPlace() {
  const root = document.documentElement, v = $('#viewer'), stage = $('.stage', v), img = $('.fwrap img', v), e = hdr.now;
  if (!e || !e.size || !stage || !img || !stage.clientWidth || !img.clientWidth) { root.classList.remove('hdr'); return; }
  if (!hdr.paper) hdrTone();
  const r = (el) => { const b = el.getBoundingClientRect(), k = devicePixelRatio; return [b.left * k, b.top * k, b.right * k, b.bottom * k].map(x => Math.round(x * 10) / 10); };
  const o = { key: e.key, pic: r(img), clip: r(stage), box: r(v), r: (parseFloat(getComputedStyle(v).borderTopLeftRadius) || 0) * devicePixelRatio, paper: hdr.paper };
  const s = JSON.stringify(o);
  if (s !== hdr.last) { hdr.last = s; window.PhotosMetaApk.hdrPlace(o); }
  if (viewerZoom.z && viewerZoom.z.k > 1.05 && !e.size.whole && !e.full) { e.full = true; hdrLoad(e, true).catch(() => {}); }
  // Transparent once the phone has drawn it (no blink)
  if (!root.classList.contains('hdr')) requestAnimationFrame(() => requestAnimationFrame(() => { if (hdr.now === e && stage.isConnected && stage.clientWidth) root.classList.add('hdr'); }));
}
// Colour of the page around the photo, painted by the phone
function hdrTone() {
  if (!nat().hdr || !document.body) return;
  const p = h('i', { style: 'background:var(--bg)' }); document.body.append(p);
  hdr.paper = getComputedStyle(p).backgroundColor.match(/[\d.]+/g).slice(0, 3).map(x => Math.round(x)); p.remove();
}

// Motion photo in the large view: its short video plays over the picture, then the photo comes back. A second press stops it.
const motionPlay = { it: null, el: null };
function stopMotion() {
  const { el } = motionPlay; Object.assign(motionPlay, { it: null, el: null });
  if (el) { el.pause(); el.remove(); URL.revokeObjectURL(el.src); }
  motionBtn();
}
function motionBtn() {
  const b = $('#viewer .vacts [data-k=motion]'); if (!b) return;
  const it = viewerItem(), on = !!motionPlay.it;
  b.classList.toggle('hidden', !(it && !isVideo(it) && it.meta && it.meta.motion)); b.classList.toggle('on', on);
  b.title = on ? 'Arrêter' : 'Lire la photo animée'; b.setAttribute('aria-label', b.title); b.replaceChildren(icon(on ? 'close' : 'play'));
}
async function playMotion() {
  if (motionPlay.it) return stopMotion();
  const it = viewerItem(), no = (t) => { if (motionPlay.it === it) { stopMotion(); toast(t, 'error'); } };
  motionPlay.it = it; motionBtn();
  try {
    const file = await fileOf(it), b = motionVideo(new Uint8Array(await file.arrayBuffer()));
    if (motionPlay.it !== it) return;
    if (!b) return no('Aucune vidéo trouvée dans cette photo.');
    const el = motionPlay.el = h('video', { class: 'motionv', src: URL.createObjectURL(new Blob([b], { type: 'video/mp4' })), playsinline: true });
    el.addEventListener('ended', stopMotion); el.addEventListener('error', () => no('Cet appareil ne peut pas lire cette vidéo.'));
    const w = $('#viewer .stage .fwrap'); if (!w) return stopMotion();
    w.append(el); await el.play().catch(() => { el.muted = true; return el.play(); });
  } catch (e) { no('Lecture impossible : ' + e.message); }
}

// Size the image (and the face layer over it) to fit the stage, keeping its proportions.
function fitViewer() {
  if (state.view === 'big') footRoom();
  const stage = $('#viewer .stage'), img = $('#viewer .stage .fwrap img, #viewer .stage .fwrap video');
  const own = hdr.now && hdr.now.size;
  const nw = img && ((own && own.w) || img.naturalWidth || img.videoWidth), nh = img && ((own && own.h) || img.naturalHeight || img.videoHeight);
  if (!stage || !img || !nw) return;
  const pad = isMobile() ? 0 : 16;
  const W = stage.clientWidth - pad * 2, H = stage.clientHeight - pad * 2;
  if (W <= 0 || H <= 0) return;
  const s = Math.min(W / nw, H / nh);
  img.style.width = Math.max(1, Math.floor(nw * s)) + 'px';
  img.style.height = Math.max(1, Math.floor(nh * s)) + 'px';
  hdrPlace();
}

// Under the picture: a strip of the photos around the one shown, as in the phone's gallery (tap, or slide: the photo in the
// middle is opened), and the buttons of the view.
function viewerFoot() {
  const btn = (k, ic, label, title, onclick) => h('button', { class: 'fb', 'data-k': k, title, 'aria-label': label, onclick }, icon(ic));
  return h('div', { class: 'vfoot' }, strip.make(), h('div', { class: 'vacts' },
    btn('grid', 'grid', 'Vignettes', 'Revenir aux vignettes (Échap)', () => setView('grid')),
    btn('simple', 'eye', 'Simple', 'Toutes les données modifiables de la photo (V)', () => openSimple(viewerItem())),
    btn('raw', 'raw', 'Détail', 'Toutes les métadonnées du fichier, onglet par onglet (I)', () => openRaw(viewerItem())),
    btn('motion', 'play', 'Lire la photo animée', 'Lire la photo animée', playMotion),
    btn('info', 'info', 'Infos', 'Infos affichées sous le nom', openViewInfo)));
}
// Under the name, what the user chose among the rows of Simple, in his order: { on, rows: [{ k, t: with its title, br: on a new
// line }] }, in the library (autotags.infos: online and in the phone's file); an empty value is left out
const INFO_DEFAULT = ['Date et heure', 'Titre', 'Mots-clés', 'Personnes'];
function viewInfo() {
  const e = lib().autotags.infos;
  return e && !e.del ? { on: !!e.on, rows: (e.rows || []).filter(r => SIMPLE_ROWS.includes(r.k)) } : { on: false, rows: INFO_DEFAULT.map(k => ({ k })) };
}
function setViewInfo(on, rows) {
  libPut('autotags', 'infos', { on: on ? 1 : 0, rows: rows.map(({ k, t, br }) => ({ k, ...(t ? { t: 1 } : {}), ...(br ? { br: 1 } : {}) })), s: 'Agrandir', p: rows.map(r => r.k).join(' ; ') });
}
// Choices made before they were in the library
function takeViewInfo() {
  const l = lsJson('pm.viewInfo', null), on = lsGet('pm.viewInfoOn', null); if (l == null && on == null) return;
  if (!lib().autotags.infos) setViewInfo(on === '1', userOrder('simple').filter(k => (Array.isArray(l) ? l : INFO_DEFAULT).includes(k)).map(k => ({ k })));
  localStorage.removeItem('pm.viewInfo'); localStorage.removeItem('pm.viewInfoOn');
}
function viewerInfo(it) {
  const o = viewInfo(); if (!o.on || !it || !it.meta) return '';
  const val = new Map(simpleRows(it).map(([k, v]) => [k, k === 'Mots-clés' ? keywordsOf(it).map(leafOf).join(', ') : [].concat(v).join(', ')])), lines = [[]];
  let br = false; // a line asked for by an empty value goes to the next one
  for (const r of o.rows) {
    br = br || !!r.br; if (!val.get(r.k)) continue;
    if (br && lines.at(-1).length) lines.push([]);
    br = false; lines.at(-1).push(h('span', { title: r.k }, r.t ? h('b', {}, `${r.k} : `) : null, val.get(r.k)));
  }
  return lines[0].length ? h('div', { class: 'vinfo' }, ...lines.map(l => h('div', {}, ...l))) : '';
}
function openViewInfo() {
  const d = openSheet({ id: 'viewinfodlg' }), put = (on, rows) => { setViewInfo(on, rows); renderViewer(); draw(); };
  const draw = () => {
    const o = viewInfo(), keep = d.scrollTop, set = (k, f) => put(true, o.rows.map(r => r.k === k ? { ...r, [f]: !r[f] } : r));
    const list = h('div', { class: 'orderlist' }, ...o.rows.map((r, i) => h('div', { class: 'orderrow', 'data-t': r.k }, h('span', { class: 'grow' }, r.k),
      fchip(!!r.t, 'Intitulé', () => set(r.k, 't'), { k: 'title' }), i ? fchip(!!r.br, 'À la ligne', () => set(r.k, 'br'), { k: 'line' }) : null)));
    d.replaceChildren(sheetHead('Infos sous le nom'), h('div', { class: 'sheetsec' }, segBtns([['1', 'Afficher'], ['0', 'Masquer']], o.on ? '1' : '0', (v) => put(v === '1', o.rows), { id: 'viewinfo-seg', attr: 'n' })),
      capChips('Infos', 'viewinfo-chips', userOrder('simple').filter(k => k !== 'Fichier').map(k => [k, k]), o.rows.map(r => r.k),
        (l) => put(true, [...o.rows.filter(r => l.includes(r.k)), ...l.filter(k => !o.rows.some(r => r.k === k)).map(k => ({ k }))])),
      ...(o.rows.length ? [sheetSec('Ordre et présentation', list)] : []), closeRow(d));
    dragOrder(list, (rows) => put(true, rows.map(x => o.rows.find(r => r.k === x.dataset.t)))); d.scrollTop = keep;
  };
  draw(); d.showModal();
}
function stripThumb(el, it) {
  el.replaceChildren(it.thumbUrl ? thumbImg(it) : icon('photos'), ...(isVideo(it) ? [h('i', { class: 'vid' }, '▶')] : []));
  if (!it.thumbUrl && !it.thumbState) { it.thumbState = 1; thumbQueue.push(it); pumpThumbs(); }
}
// Only the thumbnails in sight exist (40,000 photos). own: being slid by the user, the photo in the middle opens once it stops.
const strip = {
  W: 40, el: null, list: [], idx: -1, own: false, held: false, timer: 0,
  make() {
    const inner = h('div', { class: 'in' }), el = this.el = h('div', { class: 'vstrip' }, inner);
    this.list = []; this.idx = -1; this.own = this.held = false;
    el.addEventListener('scroll', () => { this.draw(); this.soon(); }, { passive: true });
    el.addEventListener('touchstart', () => { this.own = this.held = true; }, { passive: true });
    for (const t of ['touchend', 'touchcancel']) el.addEventListener(t, () => { this.held = false; this.soon(); }, { passive: true });
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.own = true; el.scrollLeft += e.deltaX || e.deltaY; this.soon(); }, { passive: false });
    inner.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) { this.own = false; this.go(Number(b.dataset.i)); } });
    new ResizeObserver(() => this.center()).observe(el);
    return el;
  },
  show(list, idx) {
    const same = this.list === list || (this.list.length === list.length && list.every((x, i) => x === this.list[i])), near = same && Math.abs(idx - this.idx) <= 3;
    this.idx = idx;
    if (!same) { this.list = list; $('.in', this.el).textContent = ''; $('.in', this.el).style.width = list.length * this.W + 'px'; }
    if (!this.own) this.center(near);
    this.draw();
  },
  center(smooth) { if (this.idx >= 0 && !this.own) this.el.scrollTo({ left: this.idx * this.W, behavior: smooth ? 'smooth' : 'instant' }); },
  soon() {
    clearTimeout(this.timer);
    if (this.own && !this.held) this.timer = setTimeout(() => { this.own = false; this.go(Math.round(this.el.scrollLeft / this.W)); }, 140);
  },
  go(i) {
    const it = this.list[Math.max(0, Math.min(this.list.length - 1, i))];
    if (!it || !this.el.isConnected) return;
    if (it === viewerItem()) this.center(true); else viewerGo(it);
  },
  draw() {
    const { el, list, W } = this, inner = $('.in', el), n = Math.ceil(el.clientWidth / W / 2) + 6, mid = Math.round(el.scrollLeft / W);
    if (!el.clientWidth) return;
    const from = Math.max(0, mid - n), to = Math.min(list.length - 1, mid + n), have = new Map();
    for (const b of [...inner.children]) { const i = Number(b.dataset.i); if (i < from || i > to) b.remove(); else have.set(i, b); }
    for (let i = from; i <= to; i++) {
      let b = have.get(i);
      if (!b) { b = h('button', { 'data-i': i, 'data-id': list[i].id, 'aria-label': list[i].name, tabindex: -1, style: `left:${i * W}px` }); stripThumb(b, list[i]); inner.append(b); }
      b.classList.toggle('on', i === this.idx);
    }
  },
};
function viewerGo(it) {
  if (state.selected.size > 1) { state.anchor = it.id; renderViewer(); } else stepTo(it);
}
// Room taken at the bottom of the view by the floating buttons (#actions, #reviewbar) that stand over it
function footRoom() {
  const v = $('#viewer'), b = v.getBoundingClientRect(); let top = b.bottom;
  if (!b.width) return;
  for (const el of [...$$('#actions > *'), $('#reviewbar')]) {
    const r = el.getBoundingClientRect();
    if (r.height && r.left < b.right && r.right > b.left && r.top > b.top + b.height / 2) top = Math.min(top, r.top - 6);
  }
  v.style.paddingBottom = Math.round(b.bottom - top) + 'px';
}
function viewerStep(d) {
  const it = viewerItem(); if (!it) return;
  if (state.selected.size > 1) {
    const list = visibleItems().filter(x => state.selected.has(x.id));
    const i = list.findIndex(x => x.id === it.id) + d;
    if (list[i]) viewerGo(list[i]);
    return;
  }
  const list = visibleItems();
  const i = list.findIndex(x => x.id === it.id) + d;
  if (list[i]) viewerGo(list[i]);
}

// Thumbnail size 's' / 'm' / 'l' (pm.thumbs) → <html data-thumbs>; layout 'grid' / 'list' (pm.layout) → <html data-layout>.
// The CSS sets the grid columns / list rows. Both chosen in the Vue sheet of the floating bar.
// Mosaïque: pictures alone, edge to edge; on a phone 2 to 6 columns (pm.cols, <html data-cols>), twice as many when isWide(), else the thumbnail size.
const COLS = [2, 3, 4, 5, 6];
const mosaicCols = () => { const n = Number(lsGet('pm.cols', '4')); return COLS.includes(n) ? n : 4; };
// Pinch on a list (touch): columns of the mosaic, or size of the thumbnails; the photo under the fingers stays there.
function onPinch(host) {
  let d0 = 0;
  const dist = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  host.addEventListener('touchstart', (e) => { d0 = e.touches.length === 2 ? dist(e) : 0; }, { passive: true });
  host.addEventListener('touchmove', (e) => {
    if (!d0 || e.touches.length !== 2) return;
    const lay = document.documentElement.dataset.layout; if (lay === 'list') return;
    e.preventDefault();
    const d = dist(e), step = d > d0 * 1.3 ? -1 : d < d0 / 1.3 ? 1 : 0; if (!step) return;
    d0 = d;
    const [key, all, now] = lay === 'mosaic' ? ['pm.cols', COLS, mosaicCols()] : ['pm.thumbs', ['l', 'm', 's'], document.documentElement.dataset.thumbs];
    const next = all[all.indexOf(now) + step]; if (next == null) return;
    const x = (e.touches[0].clientX + e.touches[1].clientX) / 2, y = (e.touches[0].clientY + e.touches[1].clientY) / 2;
    const el = document.elementFromPoint(x, y), card = el && el.closest('.card'), top = card && card.getBoundingClientRect().top;
    lsSet(key, String(next)); applyThumbs();
    if (card) host.scrollTop += card.getBoundingClientRect().top - top;
  }, { passive: false });
}
function applyThumbs() {
  let t = lsGet('pm.thumbs', 'm'), l = lsGet('pm.layout', 'grid');
  if (!['s', 'm', 'l'].includes(t)) t = 'm';
  if (!['list', 'mosaic'].includes(l)) l = 'grid';
  const root = document.documentElement;
  root.dataset.thumbs = t; root.dataset.layout = l; root.dataset.cols = mosaicCols();
  for (const b of $$('#cols-seg button')) b.classList.toggle('on', b.dataset.cols === String(mosaicCols()));
  for (const b of $$('#thumbs-seg button')) b.classList.toggle('on', b.dataset.thumbs === t);
  for (const b of $$('#layout-seg button')) b.classList.toggle('on', b.dataset.layout === l);
  const vi = $('#btn-view .ic'); if (vi) vi.replaceWith(icon(l === 'list' ? 'list' : 'grid'));
}
// First sections of every Vue sheet: the place (Galerie, on the phone Albums / Dossiers, Personnes, Carte), with or
// without the sub-folders; in Personnes, which faces. One tap goes there from anywhere.
function placeSecs(d) {
  const ph = apkIndex(), cur = facesDlg ? 'people' : state.view === 'map' ? 'map' : !ph ? 'gallery' : !state.phone ? '' : phone.view === 'checked' ? 'folders' : phone.view;
  const go = (k) => { d.close(); goPlace(k); };
  const sub = !facesDlg && !state.shared && (!state.phone || ['albums', 'folders'].includes(phone.view));
  return [sheetSec('Photos', h('div', { class: 'fchips', id: 'place-chips' }, ...[...(ph ? Object.entries(PHONE_VIEWS) : [['gallery', 'Galerie']]), ['people', 'Personnes'], ['map', 'Carte'], ['todo', 'À traiter'], ['events', 'Voyages'], ['cams', 'Auteurs et appareils'], ['check', 'Vérifier'], ...(state.shared ? [] : [['dups', 'Doublons']]), ...(nq.items.size ? [['night', `Cette nuit (${nq.items.size})`]] : []), ...(ph && window.PhotosMetaApk.mergeDir ? [['dirs', 'Noms de dossiers']] : []), ...(ph && window.PhotosMetaApk.trashed ? [['trash', 'Corbeille']] : [])]
      .map(([k, l]) => fchip(cur === k, l, () => go(k), { k }))),
    sub ? h('label', { id: 'subdirs', class: 'switch' }, h('span', { class: 't' }, 'Sous-dossiers'),
      h('input', { type: 'checkbox', id: 'opt-recursive', checked: state.recursive || null, onchange: onRecursiveChange })) : null),
  facesDlg ? sheetSec('Personnes', segBtns([['todo', 'À identifier'], ['named', 'Identifiées']], fui.mode, (k) => { d.close(); openPeople(k); }, { attr: 'mode', id: 'people-seg' })) : null];
}
function goPlace(k) {
  if (k === 'check') { openCheck(); return; }
  if (k === 'todo') { openTodo(); return; }
  if (k === 'night') { openPending(); return; }
  if (k === 'events') { openEvents(); return; }
  if (k === 'trash') { openTrash(); return; }
  if (k === 'dups') { openDups(); return; }
  if (k === 'dirs') { openFolderAudit(); return; }
  if (k === 'cams') { openCams(); return; }
  if (k === 'people') { closeLibrary(); openPeople(); return; }
  if (facesDlg) facesDlg.close();
  closeLibrary();
  if (k === 'map') { if (state.items.length) setView('map'); return; }
  if (state.view !== 'grid') setView('grid');
  if (apkIndex()) { if (!state.phone) phoneOpen(k); else phoneGo({ view: k, album: null }); }
}
// Photos received from another app (« Partager », « Ouvrir avec »): back to all the photos of the phone (#btn-back)
async function leaveShared() {
  if (state.saving) return toast('Attendez la fin de l\'enregistrement.', 'error');
  if (dirtyCount() && !await askLose('Continuer')) return;
  for (const it of state.items) clearEdits(it); // not asked again by phoneOpen()
  state.selected.clear();
  if (state.view !== 'grid') setView('grid');
  setMobileTab(false);
  await phoneOpen();
}
// "Photos" of the bar: back to the thumbnails; already there, to the top of the list.
function showGrid() {
  const there = state.view === 'grid' && !facesDlg && !(libDialog && libDialog.open);
  if (facesDlg) facesDlg.close();
  closeLibrary();
  if (state.view !== 'grid') setView('grid'); else if (there) $('#grid').scrollTop = 0;
}
// "Vue" sheet of a list: o: { extra (sections first), big (offer « Grande photo »), close }. Layout and size are
// shared by every list (pm.layout, pm.thumbs).
const cls = (el, c) => { el.classList.add(c); return el; };
function viewSheetBody(d, o = {}) {
  const seg = (id, key, attr, opts) => segBtns(opts, lsGet(key, ''), (v) => {
    if (v === 'big') { d.close(); setView('big'); return; }
    lsSet(key, v); applyThumbs();
  }, { id, attr });
  return [sheetHead('Vue'), ...placeSecs(d), ...(o.extra || []),
    sheetSec('Affichage', seg('layout-seg', 'pm.layout', 'layout', [['grid', 'Grille'], ['mosaic', 'Mosaïque', 'Photos seules, bord à bord'], ['list', 'Liste'],
      ...(o.big ? [['big', 'Grande photo', 'La photo sélectionnée en grand à la place des vignettes (Entrée, double-clic sur une vignette)']] : [])])),
    cls(sheetSec('Taille des vignettes', seg('thumbs-seg', 'pm.thumbs', 'thumbs', [['s', 'Petites'], ['m', 'Moyennes'], ['l', 'Grandes']])), 'sizesec'),
    cls(sheetSec('Colonnes', seg('cols-seg', 'pm.cols', 'cols', COLS.map(n => [String(n), String(isWide() ? n * 2 : n)]))), 'colsec'), ...(o.caps || []).map(x => cls(x, 'capsec')), ...(o.tail || []),
    closeRow(d)].filter(Boolean);
}
function openViewSheet() {
  if ($('#viewdlg')) return;
  const d = openSheet({ id: 'viewdlg' });
  // Whole paths or last names: with the grouping when it is by folder or keyword, else after the captions (folder shown there)
  const paths = () => FULL_PATHS[facet.group] ? { extra: [pathSwitch(facet.group, renderGrid)] } : {};
  const capPath = () => facet.group !== 'folder' && captions().includes('folder') ? [pathSwitch('folder', renderGrid)] : [];
  const draw = () => { const y = d.scrollTop; d.replaceChildren(...viewSheetBody(d, albumList() ? { tail: [albumCapSec(draw)] } : { big: true, ...paths(), caps: [...captionSecs(draw), ...capPath()] })); applyThumbs(); d.scrollTop = y; };
  draw();
  d.showModal();
}

// ---------------------------------------------------------------------------
// Copy and paste metadata from one photo to others
// ---------------------------------------------------------------------------
// clip: { from, v: { field: value } }. Keywords and people (person keywords) are separate entries.
let clip = null;
const CLIP_FIELDS = [
  ['date', 'Date et heure'], ['offset', 'Fuseau horaire'], ['title', 'Titre'], ['desc', 'Légende'], ['rating', 'Note'],
  ['author', 'Auteur(s)'], ['rights', 'Droits d\'auteur'], ['tags', 'Mots-clés'], ['people', 'Personnes (mots-clés)'],
  ['gps', 'Coordonnées GPS'], ['place', 'Noms de lieu']];
const CLIP_DEFAULT = ['title', 'desc', 'rating', 'author', 'rights', 'tags', 'people', 'gps', 'place'];
const isPersonTag = (t) => under(t, peopleRoot());
function clipHas(k, v) {
  if (v == null || v === '' || v === 0) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (k === 'place') return Object.values(v).some(Boolean);
  return true;
}
function clipText(k, v) {
  switch (k) {
    case 'date': return fmtDate(v);
    case 'rating': return '★'.repeat(v) + '☆'.repeat(5 - v);
    case 'author': return v.join(' ; ');
    case 'tags': return v.map(t => t.split('/').join(' › ')).join(' · ');
    case 'people': return v.map(t => t.split('/').pop()).join(', ');
    case 'gps': return `${v.lat}, ${v.lon}`;
    case 'place': return [v.sublocation, v.city, v.state, v.country].filter(Boolean).join(', ');
    default: return String(v);
  }
}
function copyMeta(it) {
  if (!it || !it.meta) return;
  const tags = cur(it, 'tags') || [];
  clip = { from: it.name, v: { date: cur(it, 'date'), offset: cur(it, 'offset'), title: cur(it, 'title'), desc: cur(it, 'desc'),
    rating: Number(cur(it, 'rating')) || 0, author: [...(cur(it, 'author') || [])], rights: cur(it, 'rights'),
    tags: tags.filter(t => !isPersonTag(t)), people: tags.filter(isPersonTag),
    gps: cur(it, 'gps') ? { ...cur(it, 'gps') } : null, place: { ...(cur(it, 'place') || {}) } } };
  const n = CLIP_FIELDS.filter(([k]) => clipHas(k, clip.v[k])).length;
  toast(`Données copiées (${n} champ${n > 1 ? 's' : ''}).`, 'ok');
  renderPanel();
}
function pasteMeta(items) {
  items = items.filter(it => it.meta);
  if (!clip) return toast('Copiez d\'abord les métadonnées d\'une photo (bouton « Copier »).');
  if (!items.length) return toast('Sélectionnez les photos sur lesquelles coller.');
  const chosen = new Set(lsJson('pm.pasteFields', CLIP_DEFAULT));
  const avail = CLIP_FIELDS.filter(([k]) => clipHas(k, clip.v[k]));
  const d = openSheet({ id: 'pastedlg' });
  const boxes = avail.map(([k, label]) => {
    const cb = h('input', { type: 'checkbox', 'data-k': k }); cb.checked = chosen.has(k);
    return h('label', { class: 'rulelbl pasterow' }, cb, h('span', { class: 'grow' }, h('b', {}, label), h('div', { class: 'small muted' }, clipText(k, clip.v[k]))));
  });
  const replace = h('input', { type: 'checkbox' });
  const go = () => {
    const ks = $$('input[data-k]', d).filter(c => c.checked).map(c => c.dataset.k);
    if (!ks.length) return toast('Cochez au moins un champ.');
    lsSet('pm.pasteFields', JSON.stringify(ks));
    for (const it of items) {
      for (const k of ks) {
        const v = clip.v[k];
        if (k === 'tags' || k === 'people') {
          const isP = k === 'people';
          let list = [...(cur(it, 'tags') || [])];
          if (replace.checked) list = list.filter(t => isPersonTag(t) !== isP);
          for (const t of v) if (!list.includes(t)) list.push(t);
          setEdit(it, 'tags', list);
        } else setEdit(it, k, Array.isArray(v) ? [...v] : v && typeof v === 'object' ? { ...v } : v);
      }
    }
    for (const k of ['tags', 'people']) if (ks.includes(k)) clip.v[k].forEach(t => addKnownTag(t));
    d.close(); afterEdit(items);
    toast(`${ks.length} champ${ks.length > 1 ? 's' : ''} collé${ks.length > 1 ? 's' : ''} sur ${plural(items.length, 'photo')}.`, 'ok');
  };
  d.append(sheetHead('Coller les métadonnées', `De ${clip.from} sur ${plural(items.length, 'photo')} sélectionnée${items.length > 1 ? 's' : ''}`),
    h('div', { class: 'sheetsec pastebody' }, avail.length ? boxes : h('div', { class: 'small muted' }, 'La photo copiée n\'a aucune métadonnée à coller.')),
    avail.some(([k]) => k === 'tags' || k === 'people') ? h('div', { class: 'sheetsec' }, h('label', { class: 'switch' },
      h('span', { class: 't' }, 'Remplacer les mots-clés', h('small', {}, 'Sinon ils sont ajoutés à ceux de chaque photo')), replace)) : null,
    h('div', { class: 'frow' }, h('button', { class: 'ghost', onclick: () => d.close() }, 'Annuler'),
      h('button', { onclick: go, disabled: !avail.length || null }, icon('paste'), `Coller sur ${plural(items.length, 'photo')}`)));
  if (avail.length) footTools(d, null, h('button', { class: 'ghost gfold', title: 'Tout cocher / décocher', 'aria-label': 'Tout cocher / décocher', 'data-k': 'allfields', onclick: () => {
    const cs = $$('input[data-k]', d), on = !cs.every(c => c.checked); cs.forEach(c => { c.checked = on; }); } }, icon('selectall'), h('span', {}, 'Tout / rien')));
  d.showModal();
}

// ---------------------------------------------------------------------------
// Faces to identify: every face found by the analysis that has no name yet, with or without a proposal (closest
// learned person), shown by likeness, proposal, folder, day or month; named, accepted or ignored a selection at once.
// ---------------------------------------------------------------------------
// it.faceScan: [{ x, y, w, h, desc, thumb }] faces found by the analysis, named or not (stored rectangles, thumb =
// small JPEG data URL of the face); it.faceFull: named ones included (older analyses left them out); it.faceScanned once analysed, it.faceStamp = file stamp then.
// Kept on this device (IndexedDB 'photos-meta-faces': 'st' base → stamp, 'scan' base → { f, t }; thumbnails apart in
// 'photos-meta-thumbs' (base → [thumb]), read when a card is drawn: faceImg()); '*' = saved here
// since (the next stamp seen is taken). Ignored faces: library 'nofaces' (online backup), key `name#x,y`.
// Nothing is written to a photo until a face is named (pending edit, written at save).
const NIGHT = /[?&]nuit=1(&|$)/.test(location.search);
const faceAutoOn = () => lsGet('pm.faceAuto', navigator.webdriver ? '0' : '1') === '1';
const idle = () => new Promise(r => window.requestIdleCallback ? requestIdleCallback(r, { timeout: 4000 }) : setTimeout(r, 200));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let faceStP = null;
const faceDb = deviceDb('photos-meta-faces', 2, 'st', 'scan', 'crop');
const faceTx = (stores, mode) => faceDb(mode, stores);
// Base key of a photo in the store (phone: MediaStore id; folder: same path as the metadata cache; shared photo: none).
const faceBase = (it) => it.mid != null ? 'm:' + it.mid : (state.root && !state.shared ? cacheKeyOf(it) : null);
function faceStampOf(it) {
  const e = it.fileHandle && it.fileHandle._e;
  if (it.mid != null && e) return `${e.size}:${e.mtime}`;
  return it.stat ? `${it.stat.size}:${it.stat.mtime}` : null;
}
function faceStamps() {
  if (!faceStP) faceStP = (async () => {
    try { return await idbAll((await faceTx('st', 'readonly')).objectStore('st')); }
    catch { return new Map(); }
  })();
  return faceStP;
}
async function facePutStamp(list) { // [[base, stamp]]
  if (!list.length) return;
  const st = await faceStamps(); for (const [b, s] of list) st.set(b, s);
  try { const s = (await faceTx('st', 'readwrite')).objectStore('st'); for (const [b, v] of list) s.put(v, b); } catch { /* cache only */ }
}
const thumbDb = deviceDb('photos-meta-thumbs', 1, 'thumb');
const txDone = (tx) => new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = tx.onabort = () => rej(tx.error); });
const scanRec = (f, thumb) => ({ x: f.x, y: f.y, w: f.w, h: f.h, desc: Float32Array.from(f.desc), ...(thumb ? { thumb } : {}), ...(f.no ? { no: f.no } : {}) });
let facesVer = 0; // analyses read or made (facesModel() is kept until something changes)
async function faceStore(it) {
  const b = faceBase(it); facesVer++; if (!b) return;
  const stamp = it.faceStamp || '*';
  (await faceStamps()).set(b, stamp);
  try {
    if (it.faceScan.some(f => f.thumb)) {
      const l = it.faceScan.map(f => f.thumb || '');
      try { const tx = await thumbDb('readwrite'); tx.objectStore('thumb').put(l, b); await txDone(tx); faceThumbs.set(b, l); for (const f of it.faceScan) f.thumb = undefined; } catch { /* they stay with the faces */ }
    } else await moveThumbs([b]);
    const tx = await faceTx(['st', 'scan'], 'readwrite');
    tx.objectStore('st').put(stamp, b);
    tx.objectStore('scan').put({ t: Date.now(), ...(it.faceFull ? { full: 1 } : {}), f: it.faceScan.map(f => scanRec(f, f.thumb)) }, b);
  } catch { /* cache only */ }
}
// Older analyses have the thumbnails inside the faces: moved to their own store (in the background, by small lots).
async function moveThumbs(bases, rest = 0) {
  for (let i = 0; i < bases.length; i += 100) {
    if (rest) { await sleep(rest); await idle(); }
    const part = bases.slice(i, i + 100), s = (await faceTx('scan', 'readonly')).objectStore('scan');
    const old = (await Promise.all(part.map(async b => [b, await idbReq(s.get(b))]))).filter(([, v]) => v && v.f && v.f.some(f => f.thumb));
    if (!old.length) continue;
    const tx = await thumbDb('readwrite'); for (const [b, v] of old) tx.objectStore('thumb').put(v.f.map(f => f.thumb || ''), b);
    await txDone(tx);
    const tw = await faceTx('scan', 'readwrite'), w = tw.objectStore('scan');
    for (const [b, v] of old) idbReq(w.get(b)).then(n => { if (n && n.t === v.t && n.f.length === v.f.length) w.put({ ...n, f: n.f.map(f => scanRec(f)) }, b); }).catch(() => {});
    await txDone(tw);
  }
}
// Pictures read from a store by lots, those asked at the same time in one go. get(key) → value or undefined; the last ones used stay in memory.
function lazyStore(read, max) {
  const have = new Map(); let want = null;
  const keep = (k, v) => { have.delete(k); have.set(k, v); if (have.size > max) have.delete(have.keys().next().value); };
  return { has: (k) => have.has(k), peek: (k) => have.get(k), set: keep,
    get(k) {
      if (have.has(k)) return Promise.resolve(have.get(k));
      if (!want) { const w = want = { keys: new Set() }; w.p = Promise.resolve().then(() => { want = null; return read([...w.keys]); }).catch(() => new Map()); }
      const w = want; w.keys.add(k);
      return w.p.then(m => { const v = m.get(k); if (v !== undefined && !have.has(k)) keep(k, v); return have.get(k); });
    } };
}
const readKeys = async (s, keys) => new Map(await Promise.all(keys.map(async k => [k, await idbReq(s.get(k))])));
const faceThumbs = lazyStore(async (keys) => {
  const m = await readKeys((await thumbDb('readonly')).objectStore('thumb'), keys).catch(() => new Map()), left = keys.filter(k => !m.get(k));
  if (left.length) for (const [k, v] of await readKeys((await faceTx('scan', 'readonly')).objectStore('scan'), left)) if (v && v.f) m.set(k, v.f.map(f => f.thumb || ''));
  return m;
}, 2000);
// <img> of a face found by the analysis (i-th of the photo)
function faceImg(it, i, attrs = {}) {
  const f = (it.faceScan || [])[i], b = faceBase(it), img = h('img', { alt: '', ...attrs });
  const put = (l) => { if (l && l[i]) img.src = l[i]; };
  if (f && f.thumb) img.src = f.thumb;
  else if (b) { if (faceThumbs.has(b)) put(faceThumbs.peek(b)); else faceThumbs.get(b).then(put); }
  return img;
}
const canScan = (it) => !isVideo(it) && !!it.meta;
// Analysed, and the file has not changed since (except by a save here).
function faceUpToDate(it, st) {
  const now = faceStampOf(it);
  if (it.faceScanned && (it.faceStamp == null || it.faceStamp === '*' || it.faceStamp === now)) return true;
  const b = faceBase(it), s = b && st ? st.get(b) : null;
  return !!s && (s === now || s === '*');
}
// Photos saved here keep their analysis (their file changes, not the faces found).
function faceKeepScans(items) {
  const list = [];
  for (const it of items) {
    if (!it.faceScanned) continue;
    it.faceStamp = '*'; const b = faceBase(it); if (b) list.push([b, '*']);
  }
  facePutStamp(list);
}
// Analysis results of the open photos, read from this device's store (all of them: one reading at a time; tell(done, total)).
let faceLoadP = Promise.resolve();
const faceLoad = (only, tell) => only ? faceRead(only) : (faceLoadP = faceLoadP.catch(() => {}).then(() => faceRead(null, tell)));
async function faceRead(only, tell) {
  const st = await faceStamps();
  const want = new Map();
  for (const it of only || state.items) if (canScan(it) && !it.faceScanned && faceUpToDate(it, st)) want.set(faceBase(it), it);
  const restamp = [], old = [];
  const take = (b, v) => {
    const it = want.get(b); if (!it || !v || it.faceScanned) return;
    const l = v.f || []; if (l.some(f => f.thumb)) old.push(b);
    it.faceScan = l.map(f => ({ x: f.x, y: f.y, w: f.w, h: f.h, desc: f.desc, thumb: undefined, no: f.no, near: undefined, gen: undefined, sg: undefined, sgv: undefined }));
    it.faceFull = !!v.full; it.faceScanned = true;
    if (l.some(f => f.no)) faceNoVer++;
    const now = faceStampOf(it); it.faceStamp = now;
    if (now && st.get(b) === '*') restamp.push([b, now]);
  };
  if (want.size) {
    try {
      const open = async () => (await faceTx('scan', 'readonly')).objectStore('scan');
      if (want.size < 300) for (const [b, v] of await readKeys(await open(), [...want.keys()])) take(b, v);
      else for (let from = null, n = 0, LOT = 300; ; LOT = old.length ? 300 : 2000) { // many: whole lots, much faster than one by one
        const s = await open(), range = from == null ? null : IDBKeyRange.lowerBound(from, true);
        const [ks, vs] = await Promise.all([idbReq(s.getAllKeys(range, LOT)), idbReq(s.getAll(range, LOT))]);
        ks.forEach((b, i) => take(b, vs[i])); n += ks.length;
        if (ks.length < LOT) break;
        from = ks[ks.length - 1]; if (tell) tell(Math.min(n, want.size), want.size);
      }
      facesVer++;
      if (!only) await nearLoad();
      if (old.length) moveThumbs(old, only ? 0 : 60).catch(e => console.warn('thumbs', e));
    } catch (e) { console.warn('faces store', e); }
  }
  if (only) return facePutStamp(restamp);
  for (const it of state.items) if (it.faceStamp === '*' && it.faceScanned) { const now = faceStampOf(it); if (now) { it.faceStamp = now; const b = faceBase(it); if (b) restamp.push([b, now]); } }
  facePutStamp(restamp);
  // Phone: entries of photos no longer on the phone
  if (state.phone && !phone.pulling && phone.byMid.size) {
    const gone = [...st.keys()].filter(k => k.startsWith('m:') && !phone.byMid.has(Number(k.slice(2))));
    if (gone.length) {
      for (const k of gone) st.delete(k);
      try {
        const tx = await faceTx(['st', 'scan', 'crop'], 'readwrite');
        for (const k of gone) { tx.objectStore('st').delete(k); tx.objectStore('scan').delete(k); tx.objectStore('crop').delete(IDBKeyRange.bound(k + '|', k + '|\uffff')); }
        const tt = await thumbDb('readwrite'); for (const k of gone) tt.objectStore('thumb').delete(k);
      } catch { /* cache only */ }
    }
  }
}
// Photos still to analyse, newest first.
async function facePending() {
  const st = await faceStamps(); await faceErrsReady();
  return state.items.filter(it => canScan(it) && !faceUpToDate(it, st) && !faceErrOf(it)).sort((a, b) => byText(dateKey(b), dateKey(a)));
}

// One photo: its faces, kept with a thumbnail; those of named regions are taught to the library.
async function scanOne(eng, it, pic) {
  const kept = !!it.bigUrl;
  try {
    const hits = await findFaces(eng, it, true, pic);
    const named = (cur(it, 'faces') || []).filter(f => f.name);
    const scan = []; let n = 0;
    for (const { rect, desc, thumb } of hits) {
      const nf = named.find(f => iou(f, rect) > 0.3), was = scanFaceOf(it, rect);
      if (nf) learnFace(nf.name, desc); else n++;
      scan.push({ ...rect, desc, thumb, ...(was && was.no ? { no: was.no } : {}) });
    }
    it.faceScan = scan; it.faceScanned = it.faceFull = true; it.faceStamp = faceStampOf(it);
    await faceStore(it);
    return n;
  } finally {
    // The full picture is kept only for the photo being looked at (thousands may be analysed in a row)
    if (!kept && it.bigUrl && !state.selected.has(it.id)) dropBig(it);
  }
}
// Long work of the page (analyses, saves): job.runs holds what is going on, shown with its stop in the page (drawRuns()). In the
// Android app a notification shows it too and keeps it going once the app is left (AnalysisService.kt), which answers with
// __photoMetaJob('pause' | 'go' | 'stop', why).
const job = { gate: null, open: null, why: '', stopped: false, runs: new Map() };
const JOBS = { faces: 'Visages', checks: 'Vérification', dups: 'Doublons', conv: 'Conversion', saves: 'Enregistrement' };
const hasJobs = () => !!(window.PhotosMetaApk && window.PhotosMetaApk.job);
window.__photoMetaJob = (cmd, why = '') => {
  if (cmd === 'stop') { job.stopped = true; for (const k of [...job.runs.keys()]) stopRun(k); }
  if (cmd === 'pause' && !job.gate) job.gate = new Promise(r => { job.open = r; });
  if (cmd !== 'pause' && job.gate) { job.open(); job.gate = null; }
  job.why = cmd === 'pause' ? why : '';
  drawRuns(); dupTold();
};
// kind: 'faces' | 'checks' | 'dups' | 'saves' (never paused); more: { step: name of the step, note: result told at the end }; stop() ends it. min: a few photos need no notification.
function jobStart(kind, total, stop, min = NIGHT ? 1 : 10) {
  job.stopped = false;
  job.runs.set(kind, { done: 0, total, stop, told: 0, app: hasJobs() && total >= min }); jobTell(kind, 0, total);
}
function jobTell(kind, done, total, state = 'run', more = {}) {
  const r = job.runs.get(kind); if (!r) return;
  const tell = r.app && (state === 'end' || (!job.stopped && (!done || r.step !== more.step || Date.now() - r.told >= 1000))); // once a second, and each new step
  if (state === 'end') job.runs.delete(kind); else Object.assign(r, { done, total, step: more.step });
  drawRuns();
  if (!tell) return;
  r.told = Date.now();
  idx('job', { kind, state, done, total, ...more, phone: state === 'end' ? false : !!phone.byMid.size }).catch(() => {});
}
function stopRun(kind) {
  const r = job.runs.get(kind); if (!r) return;
  if (kind !== 'saves' && !r.ending) stopAsk(kind, r);
  r.ending = true; r.stop();
  if (job.gate) { const open = job.open; job.gate = new Promise(res => { job.open = res; }); open(); } // paused: it ends, the others wait again
  drawRuns();
}
// What is going on: analyses beside the title with « Arrêter »; a save on its own button, which stops it
function drawRuns() {
  if (NIGHT) return;
  const l = [...job.runs].filter(([k]) => k !== 'saves'), b = $('#btn-stop'), at = ([k, r]) => `${JOBS[k]} ${r.done} / ${r.total}`;
  $('#busy').textContent = job.why && l.length ? `En pause : ${job.why}` : l.map(at).join(' · ') || readBusy;
  b.classList.toggle('hidden', !l.length); b.disabled = l.every(([, r]) => r.ending);
  b.onclick = () => l.length === 1 ? stopRun(l[0][0]) : actionSheet('Arrêter', '', l.map(x => ({ icon: 'close', label: at(x), run: () => stopRun(x[0]) })));
  const r = job.runs.get('saves'), s = $('#btn-save'); document.body.classList.toggle('saving', !!r);
  if (!r) return;
  s.disabled = !!r.ending || r.step === 'Relecture';
  $('span:not(.ic)', s).textContent = r.step === 'Relecture' ? 'Relecture…' : r.ending ? 'Arrêt…' : `Arrêter · ${r.done} / ${r.total}`;
}
// Lets the page breathe between two photos (a timer would be slowed down once the app is left).
const breathe = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });

// Analysis of photos, one per worker at a time (or in the page when workers are not possible: manual detection then waits
// only for the photo in progress); stopped by faceRun.stop, another folder, or the time limit (night).
const faceRun = { on: false, stop: false, done: 0, total: 0, found: 0, ok: 0, bg: false };
async function faceScanRun(items, { bg = false, until = 0 } = {}) {
  if (faceRun.on || !items.length) return 0;
  const gen = loadGen;
  Object.assign(faceRun, { on: true, stop: false, done: 0, total: items.length, found: 0, ok: 0, bg });
  facesProgress(); jobStart('faces', items.length, () => { faceRun.stop = true; });
  const ended = () => faceRun.stop || gen !== loadGen || (until && Date.now() > until);
  let pool = null, next = 0, list = items;
  const ready = new Map(); // photo → promise of its picture, one ahead for each worker
  const take = (it) => { const p = ready.get(it); ready.delete(it); return p; };
  const prepare = () => {
    const it = list[next + ready.size]; if (!pool || !it || ready.size >= pool.length || ended()) return;
    const p = pictureOf(it); p.catch(() => {}); ready.set(it, p);
  };
  const bad = [], broken = []; // photos that cannot be analysed [[photo, why]]; lost by a worker out of memory
  const own = async () => ensureFaceApi();
  const lane = async (eng) => {
    const page = eng === own;
    while (next < list.length && !ended()) {
      if (job.gate) { await job.gate; continue; }
      if (page) { while (faceBusy || faceWant) await sleep(150); if (ended()) break; faceBusy = true; }
      const it = list[next++], pic = take(it);
      if (eng !== PHONE) prepare();
      let ok = true;
      try { faceRun.found += await scanOne(eng, it, pic); faceRun.ok++; }
      catch (e) {
        console.warn('scan', it.name, e); ok = false;
        if (eng === PHONE) { rest.push(it); if (e.engine) phoneFacesOff = true; if (phoneFacesOff) break; continue; } // the page's way for this one
        if (!page && ENGINE_BROKEN.test(e.message)) { broken.push(it); break; } // this worker is out of memory: the others go on
        bad.push([it, String(e && e.message || e)]);
      } finally { if (page) faceBusy = false; }
      faceRun.done++;
      facesProgress(); jobTell('faces', faceRun.done, faceRun.total);
      if (ok || page) await breathe();
    }
  };
  const rest = [];
  try {
    // Android app: the phone's own engine, then the page for what it could not do
    if (items.some(phoneFaces)) {
      list = items.filter(phoneFaces); rest.push(...items.filter(it => !phoneFaces(it)));
      await Promise.all(Array.from({ length: nat().faces }, () => lane(PHONE)));
      list = [...rest, ...list.slice(next)]; next = 0;
    }
    if (next < list.length && !ended()) {
      pool = await facePool();
      if (pool && pool.length > 1) setHeifMore(1);
      if (!pool) await ensureFaceApi();
      await Promise.all((pool || [own]).map(lane));
      if (pool) { // every worker stopped (memory): the rest in the page
        for (const w of pool) w.w.terminate();
        pool = null; ready.clear(); list = [...broken, ...list.slice(next)]; next = 0;
        if (list.length && !ended()) { await ensureFaceApi(); await lane(own); }
      }
    }
  } catch (e) {
    if (!NIGHT) toast('La détection de visages n\'a pas pu démarrer : ' + e.message, 'error');
    else console.warn('night faces', e);
  } finally {
    if (pool) for (const w of pool) w.w.terminate();
    ready.clear(); setHeifMore(0);
    // Few of them: these photos are at fault, set apart (else: no access to the files, tried again next time)
    const kept = bad.length && gen === loadGen && (bad.length <= 200 || bad.length < faceRun.ok);
    if (kept) await faceFailed(bad);
    faceRun.on = false; jobTell('faces', faceRun.done, faceRun.total, 'end');
    if (!NIGHT) showCount();
    if (facesDlg) renderFaces(); else if (faceRun.found && !bg && !NIGHT) toast(`${plural(faceRun.found, 'visage')} à identifier.`, 'ok');
    if (bad.length && !NIGHT) toast(`${plural(bad.length, 'photo')} impossible${bad.length > 1 ? 's' : ''} à analyser.`, 'error', kept ? { label: 'Voir', run: () => { if (facesDlg) facesDlg.close(); openCheck('face'); } } : undefined);
    if (checkDlg) renderCheck();
  }
  return faceRun.done;
}
// Photos that could not be analysed: not asked for again until the file changes or « Réessayer » / « Réanalyser »
// (kv 'faceErrs': faceBase() → { s: stamp, m: why }), listed in « Vérifier ».
let faceErrs = {}, faceErrsP = null;
const faceErrsReady = () => faceErrsP || (faceErrsP = idbGet('faceErrs').then(v => { faceErrs = v || {}; }, () => {}));
const faceErrOf = (it) => { const b = canScan(it) && faceBase(it), e = b && faceErrs[b]; return e && (e.s === faceStampOf(it) || !e.s) ? e : null; };
async function faceFailed(list) {
  await faceErrsReady();
  for (const [it, m] of list) { const b = faceBase(it); if (b) { faceErrs[b] = { s: faceStampOf(it), m }; touch(it); } }
  await idbSet('faceErrs', faceErrs).catch(() => {});
}
async function faceRetry(items) {
  await faceErrsReady();
  for (const it of items) { delete faceErrs[faceBase(it)]; touch(it); }
  await idbSet('faceErrs', faceErrs).catch(() => {});
  return faceScanRun(items);
}
// Computer: the new photos of a folder are analysed once it is read (Visages à identifier ▸ switch).
let faceAutoTimer = null;
function faceAutoSoon() {
  clearTimeout(faceAutoTimer);
  faceAutoTimer = setTimeout(async () => {
    if (NIGHT || !faceAutoOn() || state.phone || state.shared || state.loading || faceRun.on) return;
    const todo = await facePending();
    if (todo.length) faceScanRun(todo, { bg: true });
  }, 2000);
}

// Faces put aside (library 'nofaces'): per file name, their positions; `no: 1` = not a face, else an ignored person.
const faceIgnKey = (it, f) => `${it.name}#${f.x.toFixed(3)},${f.y.toFixed(3)}`;
function ignoredIndex() {
  const m = new Map();
  for (const [k, e] of Object.entries(lib().nofaces)) {
    if (e.del) continue;
    const i = k.lastIndexOf('#'); if (i < 0) continue;
    const [x, y] = k.slice(i + 1).split(',').map(Number);
    addTo(m, k.slice(0, i), [x, y, k, !!e.no]);
  }
  return m;
}
const ignoredOf = (ign, it, f) => { const e = (ign.get(it.name) || []).find(([x, y]) => Math.abs(x - f.x) < 0.02 && Math.abs(y - f.y) < 0.02); return { ign: e ? e[2] : '', off: e ? (e[3] ? 'not' : 'ign') : '' }; };

// Face of the analysis at a rectangle of the photo.
function scanFaceOf(it, r) {
  let best = null, bi = 0.3;
  for (const f of it.faceScan || []) { const x = iou(f, r); if (x > bi) { bi = x; best = f; } }
  return best;
}
// Learned person of each face: { name, sure } or null (cached until the learned faces or the refusals change).
// A person's distance counts the two closest descriptors, so that one wrong descriptor is not enough; two people too
// close to each other: no proposal. sure: close, and far from everybody else.
let faceNoVer = 0; // refusals (f.no) changed
const learnedAt = () => Object.values(lib().faces).reduce((a, e) => a + e.t, 0);
const faceLibSig = () => learnedAt() + ':' + faceNoVer;
const FACE_NEAR = 0.55, FACE_FAR = 0.8, FACE_REFUSED = 0.3;
function dist2(a, b, lim) { let s = 0; for (let j = 0; j < a.length && s < lim; j++) { const x = a[j] - b[j]; s += x * x; } return s; }
// The same for the descriptor at o of a table (both Float32Array, 128 numbers): by 8, much faster
function distAt(l, o, d, lim) {
  let s = 0;
  for (let j = 0; j < 128 && s < lim; j += 8, o += 8) {
    const a = l[o] - d[j], b = l[o + 1] - d[j + 1], c = l[o + 2] - d[j + 2], e = l[o + 3] - d[j + 3],
      f = l[o + 4] - d[j + 4], g = l[o + 5] - d[j + 5], h = l[o + 6] - d[j + 6], i = l[o + 7] - d[j + 7];
    s += a * a + b * b + c * c + e * e + f * f + g * g + h * h + i * i;
  }
  return s;
}
const f32 = (d) => d instanceof Float32Array ? d : Float32Array.from(d);
// Learned people, a new object each time one changes: a face (memo) is compared again with those only.
const facePeople = new Map(); let faceGen = 0;
function learnedPeople() {
  const all = faceLib();
  for (const n of [...facePeople.keys()]) if (!all[n]) facePeople.delete(n);
  for (const [name, l] of Object.entries(all)) {
    const key = `${lib().faces[name].t}/${l.length}/${l.length ? descKey(l[0]) + descKey(l[l.length - 1]) : ''}`, p = facePeople.get(name);
    if (!p || p.key !== key) facePeople.set(name, { name, key, gen: ++faceGen, n: l.length, l: Float32Array.from(l.flat()) });
  }
  return [...facePeople.values()];
}
// { p, a: closest, score } of a person near this face, else null
function facePerson(p, desc) {
  const { l, n } = p; let a = FACE_NEAR ** 2, k = -1, b = FACE_FAR ** 2;
  for (let i = 0; i < n; i++) { const x = distAt(l, i * 128, desc, a); if (x < a) { a = x; k = i; } }
  if (k < 0) return null;
  for (let i = 0; i < n; i++) if (i !== k) b = Math.min(b, distAt(l, i * 128, desc, b));
  return { p, a, score: n > 1 ? 0.7 * Math.sqrt(a) + 0.3 * Math.sqrt(b) : Math.sqrt(a) };
}
function faceMatcher() {
  const people = learnedPeople().sort((x, y) => y.gen - x.gen), gen = faceGen, ver = faceNoVer; // last changed first
  let refused = null;
  return (desc, no, memo = {}) => { // no: people this face is not. memo (kept with the face): only what changed is compared
    desc = f32(desc);
    let near = memo.near, same = !!near && memo.ver === ver;
    if (!near) near = [];
    else if (near.some(c => facePeople.get(c.p.name) !== c.p)) { near = near.filter(c => facePeople.get(c.p.name) === c.p); same = false; }
    for (const p of people) { if (p.gen <= memo.gen) break; const c = facePerson(p, desc); if (c) { near = near.concat(c); same = false; } }
    memo.gen = gen;
    if (same) return memo.out;
    memo.near = near; memo.ver = ver;
    if (!near.length) return memo.out = null;
    if (!refused) { refused = []; for (const it of state.items) for (const f of it.faceScan || []) if (f.no) refused.push(f); }
    // « Ce n'est pas X », also said of an almost identical face (closer than those of X)
    const [best, next] = near.filter(c => !(no && no.includes(c.p.name))
      && !refused.some(f => f.no.includes(c.p.name) && dist2(f.desc, desc, FACE_REFUSED ** 2) < Math.min(c.a, FACE_REFUSED ** 2))).sort((x, y) => x.score - y.score);
    const gap = next ? next.score - (best ? best.score : 0) : 1;
    return memo.out = !best || gap < 0.03 ? null : { name: best.p.name, sure: best.p.n > 2 && best.score < 0.42 && gap > 0.1 };
  };
}
// What the comparisons gave is kept on this device ('photos-meta' / 'faceNear'), so that a start only compares with the
// people changed since: people [[name, key]], b bases, n faces of each, v per face: first number of its descriptor, its group (likeness, -1: none),
// how many people near, then [person, a, score] each; groups: c = centres one after the other, v = as for a face, from the number of people (-1: not compared); full, added, at: see like.
let nearSaved = '', nearTimer = null, nearRead = false;
async function nearLoad(again = false) { // again: the groups only, made meanwhile by the night
  if (nearRead && !again) return; nearRead = true;
  const s = await idbGet('faceNear'); if (!s || !s.b) return;
  learnedPeople();
  const ps = s.people.map(([name, key]) => { const p = facePeople.get(name); return p && p.key === key ? p : null; });
  if (!again) for (const p of ps) if (p) p.gen = 0;
  const by = new Map(); for (const it of state.items) if (it.faceScan && it.faceScan.length) by.set(faceBase(it), it);
  const nearAt = (v, o, c) => { const l = []; for (let k = 0; k < c; k++, o += 3) if (ps[v[o]]) l.push({ p: ps[v[o]], a: v[o + 1], score: v[o + 2] }); return l; };
  let o = 0;
  const gs = []; for (let i = 0; i * 128 < s.gc.length; i++) { const c = s.gv[o++], n = Math.max(0, c); gs.push({ id: i + 1, c: s.gc.slice(i * 128, i * 128 + 128), memo: again || c < 0 ? {} : { near: nearAt(s.gv, o, n), gen: 0 } }); o += n * 3; }
  if (!like.groups.length || (s.at || 0) > like.at) { like = { groups: gs, of: new WeakMap(), id: gs.length, full: !!s.full, added: s.added || 0, at: s.at || 0 }; facesVer++; }
  o = 0;
  s.b.forEach((b, i) => {
    const l = (by.get(b) || {}).faceScan, ok = l && l.length === s.n[i];
    for (let j = 0; j < s.n[i]; j++) {
      const d0 = s.v[o++], g = s.v[o++], c = s.v[o++], f = ok && l[j].desc[0] === d0 ? l[j] : null;
      if (f && !again && !f.near) { f.near = nearAt(s.v, o, c); f.gen = 0; }
      if (f && like.groups === gs && gs[g]) like.of.set(f, gs[g]);
      o += c * 3;
    }
  });
}
// The night (another page of the app) has grouped all the faces since: taken, never written over.
async function nearFresh() {
  if (nearRead && (await idbGet('likeAt') || 0) > like.at) await nearLoad(true);
}
async function nearSave() {
  await nearFresh();
  await runSliced(matchAll(), 8, 4); // those named meanwhile too
  clearTimeout(nearTimer); nearTimer = null;
  const sig = faceLibSig() + '/' + facesVer; if (sig === nearSaved || !(facePeople.size || like.groups.length)) return;
  nearSaved = sig;
  const ps = [...facePeople.values()], at = new Map(ps.map((p, i) => [p, i])), b = [], n = [], v = [], gv = [];
  const put = (v, near) => { const c = (near || []).filter(x => at.has(x.p)); v.push(c.length); for (const x of c) v.push(at.get(x.p), x.a, x.score); };
  const used = new Set(); for (const it of state.items) for (const f of it.faceScan || []) used.add(like.of.get(f));
  const gs = like.groups.filter(g => used.has(g)), ga = new Map(gs.map((g, i) => [g, i])), gc = new Float32Array(gs.length * 128);
  gs.forEach((g, i) => { gc.set(g.c, i * 128); if (g.memo.gen === faceGen) put(gv, g.memo.near); else gv.push(-1); });
  for (const it of state.items) {
    const l = it.faceScan, k = l && l.length ? faceBase(it) : null;
    if (!k || l.some(f => !f.near || f.gen !== faceGen)) continue; // not compared with everybody yet
    b.push(k); n.push(l.length);
    for (const f of l) { v.push(f.desc[0], ga.get(like.of.get(f)) ?? -1); put(v, f.near); }
  }
  await idbSet('faceNear', { people: ps.map(p => [p.name, p.key]), b, n: Uint16Array.from(n), v: Float64Array.from(v), gc, gv: Float64Array.from(gv), full: like.full, added: like.added, at: like.at });
  if (like.at) await idbSet('likeAt', like.at);
}
function nearSoon() { if (!nearTimer) nearTimer = setTimeout(async () => { await idle(); nearSave(); }, 15000); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && nearTimer) nearSave(); else if (document.visibilityState === 'visible') followToday(); });
// Long work (generator yielding where it can stop) done at once, or by slices of ms with the page free between them (given up after until).
const runAll = (g) => { let r; do r = g.next(); while (!r.done); return r.value; };
async function runSliced(g, ms = 24, rest = 0, until = 0) {
  for (let r; !until || Date.now() < until;) {
    const t = performance.now();
    do { r = g.next(); if (r.done) return r.value; } while (performance.now() - t < ms);
    await (rest ? sleep(rest) : breathe());
  }
}
// Compares every face with the learned people, without drawing anything.
function* matchAll(tell) {
  const sig = faceLibSig(), items = state.items.filter(it => it.faceScan && it.faceScan.length && !isVideo(it)), match = faceMatcher();
  let n = 0;
  for (const it of items) {
    for (const f of it.faceScan) if (f.sgv !== sig) { f.sg = match(f.desc, f.no, f); f.sgv = sig; yield; }
    if (tell && ++n % 200 === 0) tell(n, items.length);
  }
  nearSoon();
}
// Reads and compares the faces so that Personnes opens at once: before it is drawn (tell), or ahead on the phone (rest).
async function facesReady(tell, rest = 0) {
  await faceLoad(null, tell && ((a, b) => tell('Lecture', a, b))); await nearFresh();
  await runSliced(matchAll(tell && ((a, b) => tell('Comparaison', a, b))), rest ? 8 : 24, rest);
  await runSliced(likeWarm(), rest ? 8 : 24, rest);
}
async function facesWarm() {
  if (NIGHT || document.visibilityState !== 'visible' || faceRun.on || (facesDlg && facesDlg.open)) return;
  try { await facesReady(null, 12); } catch (e) { console.warn('faces ahead', e); }
}
// Unnamed faces of the open photos: { id, it, i, rect, desc, ign (key), off ('' | 'ign' | 'not'), sugg, sure, dk (photo date) }.
function unknownFaces(items = state.items) {
  const ign = ignoredIndex(), sig = faceLibSig();
  let match = null;
  const out = [];
  for (const it of items) {
    if (!it.faceScan || !it.faceScan.length || isVideo(it)) continue;
    const named = (cur(it, 'faces') || []).filter(f => f.name);
    const dk = dateKey(it);
    it.faceScan.forEach((f, i) => {
      if (named.some(n => iou(n, f) > 0.3)) return;
      if (f.sgv !== sig) { match = match || faceMatcher(); f.sg = match(f.desc, f.no, f); f.sgv = sig; }
      out.push({ id: `${it.id}:${i}`, it, i, rect: { x: f.x, y: f.y, w: f.w, h: f.h }, desc: f.desc, ...ignoredOf(ign, it, f), sugg: f.sg ? f.sg.name : '', sure: !!f.sg && f.sg.sure, dk });
    });
  }
  if (match && items === state.items) nearSoon();
  return out;
}
// Groups of faces that look alike: [{ faces, centroid }], largest first (one pass to centroids, then each face to
// its nearest centroid, since the first pass depends on the order).
const LIKE_NEAR = 0.45 ** 2, LIKE_SURE = 0.38 ** 2, LIKE_SAME = 0.3 ** 2;
function* likenessWork(faces, tell) {
  const N = faces.length ? faces[0].desc.length : 0, all = [];
  const add = (g, s, n) => { g.n += n; for (let j = 0; j < N; j++) { g.s[j] += s[j]; g.c[j] = g.s[j] / g.n; } };
  let k = 0;
  for (const f of faces) {
    yield; if (tell && ++k % 100 === 0) tell(k, faces.length);
    const best = nearestGroup(all, f.desc, LIKE_NEAR);
    if (best) add(best, f.desc, 1); else all.push({ n: 1, s: Float64Array.from(f.desc), c: Float32Array.from(f.desc) });
  }
  // One person cut in two by the order of the faces: joined, only when their centres nearly are the same
  const groups = [];
  for (const g of all.filter(x => x.n > 1).sort((a, b) => b.n - a.n)) {
    yield; const same = nearestGroup(groups, g.c, LIKE_SAME);
    if (same) add(same, g.s, g.n); else groups.push(g);
  }
  const alone = [];
  for (const g of groups) g.faces = [];
  for (const f of faces) { yield; const g = nearestGroup(groups, f.desc, LIKE_NEAR); (g ? g.faces : alone).push(f); }
  for (const g of groups) if (g.faces.length === 1) alone.push(g.faces[0]);
  return groups.filter(g => g.faces.length > 1).map(({ faces: l }) => {
    const c = new Float32Array(N); for (let j = 0; j < N; j++) { let x = 0; for (const f of l) x += f.desc[j]; c[j] = x / l.length; }
    return { faces: l, centroid: c };
  }).sort((a, b) => b.faces.length - a.faces.length).concat(alone.map(f => ({ faces: [f], centroid: Float32Array.from(f.desc) })));
}
function nearestGroup(groups, desc, lim) {
  let best = null; desc = f32(desc);
  for (let i = 0; i < groups.length; i++) { const x = distAt(groups[i].c, 0, desc, lim); if (x < lim) { lim = x; best = groups[i]; } }
  return best;
}
// The groups shown are kept from one drawing to the next: naming faces only takes them away, and a face that comes in
// joins the nearest group (or starts one). Clustering costs n × groups: only the LIKE_MAX most recent faces, until all of
// them have been grouped (like.full: end of the night, « Réanalyser »). added: faces come in since; at: when.
const LIKE_MAX = 3000;
let like = { groups: [], of: new WeakMap(), id: 0, full: false, added: 0, at: 0 };
const likeSrc = (list) => list.length > LIKE_MAX && !like.full ? [...list].sort((a, b) => byText(b.dk, a.dk)).slice(0, LIKE_MAX) : list;
const scanOf = (f) => f.it.faceScan[f.i];
function* likeAll(src, full, tell) {
  const now = { groups: [], of: new WeakMap(), id: like.id, full, added: 0, at: full ? Date.now() : 0 };
  for (const g of yield* likenessWork(src, tell)) { const x = { id: ++now.id, c: g.centroid, memo: {} }; now.groups.push(x); for (const f of g.faces) now.of.set(scanOf(f), x); }
  like = now; facesVer++;
}
function* likeWork(src) {
  const fresh = src.filter(f => !like.of.has(scanOf(f)));
  if (!like.full && fresh.length > src.length * 0.3 && fresh.length > 20) yield* likeAll(src, false);
  else for (const f of fresh) {
    yield;
    let g = nearestGroup(like.groups, f.desc, LIKE_NEAR);
    if (!g) like.groups.push(g = { id: ++like.id, c: Float32Array.from(f.desc), memo: {} });
    like.of.set(scanOf(f), g); like.added++;
  }
  const by = new Map(); for (const f of src) addTo(by, like.of.get(scanOf(f)), f);
  const match = faceMatcher(), out = [], alone = [];
  for (const [g, items] of by) {
    if (items.length === 1) { alone.push(items[0]); continue; }
    yield;
    for (const f of items) f.far = distAt(g.c, 0, f32(f.desc), Infinity) > LIKE_SURE; // the least sure: last in the group
    out.push({ id: g.id, items, suggest: (match(g.c, null, g.memo) || {}).name || '' });
  }
  const bySize = (a, b) => b.items.length - a.items.length || byText(String(a.id).padStart(9), String(b.id).padStart(9));
  out.sort(bySize);
  // A face alone goes with the person proposed for it (to check), else among the lone ones
  const of = new Map(); for (const g of out) if (g.suggest && !of.has(g.suggest)) of.set(g.suggest, g);
  const solo = [];
  for (const f of alone) {
    if (!f.sugg) { solo.push(f); continue; }
    let g = of.get(f.sugg); if (!g) { of.set(f.sugg, g = { id: 's' + f.sugg, items: [], suggest: f.sugg }); out.push(g); }
    f.far = true; g.items.push(f);
  }
  out.sort(bySize);
  if (solo.length) out.push({ id: 0, items: solo, suggest: '' });
  return out;
}
// Groups all the faces to identify (minutes on a phone): at night when never done or many have come in, or asked (force).
async function likeFull({ force = false, until = 0, tell = null } = {}) {
  const src = unknownFaces().filter(f => !f.off).sort((a, b) => byText(b.dk, a.dk));
  if (!force && like.full && like.added < Math.max(200, src.length * 0.05)) return;
  await runSliced(likeAll(src, true, tell), 24, 0, until);
  await runSliced(likeWarm());
}
function* likeWarm() { yield* likeWork(likeSrc(unknownFaces().filter(f => !f.off))); }
const facesByPhoto = (faces) => { const m = new Map(); for (const f of faces) addTo(m, f.it, f); return m; };
// Names faces (several photos at once): the region gets the name (or is added), the person keyword follows.
function nameFaces(faces, name, { learn = true } = {}) {
  name = String(name || '').trim().replace(/\//g, '-');
  if (!name || !faces.length) return 0;
  const byItem = facesByPhoto(faces);
  for (const [it, list] of byItem) {
    const cf = (cur(it, 'faces') || []).map(x => ({ ...x }));
    for (const f of list) {
      const same = cf.findIndex(x => !x.name && iou(x, f.rect) > 0.3);
      if (same >= 0) { cf[same].name = name; delete cf[same].suggest; } else cf.push({ name, ...f.rect });
    }
    setFaces(it, cf);
  }
  ignoreFaces(faces, '');
  if (learn) learnFaces(name, faces.map(f => f.desc));
  afterEdit([...byItem.keys()]);
  return byItem.size;
}
// Puts faces aside: on = 'ign' (ignored person), 'not' (not a face), '' (back to identify).
function ignoreFaces(faces, on) {
  const c = lib().nofaces; let n = 0;
  for (const f of faces) {
    if (f.off === on) continue;
    if (on) c[f.ign || faceIgnKey(f.it, f.rect)] = { t: libNow(), ...(on === 'not' ? { no: 1 } : {}) };
    else c[f.ign] = { t: libNow(), del: 1 };
    n++;
  }
  if (n) { libChanged(); if (faceUi.drawOff) faceUi.drawOff(); }
  return n;
}
// Ignored faces of a photo, and the chip « 2 ignorés » that shows them (faceUi.off, the same in the panel and in the
// viewer). What is not a face is an error: never mentioned on a photo, only in its list (Personnes ▸ Filtrer).
const FACE_OFF = { ign: 1, not: 1 };
const asideFaces = (it) => unknownFaces([it]).filter(f => f.off === 'ign');
function asideChip(faces, redraw) {
  if (!faces.length) return null;
  const on = faceUi.off;
  const b = fchip(on, plural(faces.length, 'ignoré'), () => { faceUi.off = !on; redraw(); }, { k: 'off-ign', title: on ? 'Masquer' : 'Afficher' });
  b.classList.add('mini'); if (!on) b.prepend(icon('eye'));
  return b;
}
const faceBtn = {
  ign: (go, cls = 'ghost') => h('button', { class: cls, 'data-k': 'ignore', title: 'Ne plus proposer cette personne', onclick: go }, icon('close'), h('span', {}, 'Ignorer')),
  not: (go, cls = 'ghost') => h('button', { class: cls, 'data-k': 'notface', title: 'Ce n\'est pas un visage', onclick: go }, icon('noface'), h('span', {}, 'Pas un visage')),
  back: (go, cls = 'ghost') => h('button', { class: cls, 'data-k': 'restore', title: 'Remettre dans « À identifier »', onclick: go }, icon('undo'), h('span', {}, 'Rétablir')),
};

// "Ce n'est pas X": that person is no longer proposed for these faces (kept with the analysis, on this device).
function rejectFaces(faces) {
  const items = new Set();
  for (const f of faces) {
    const sf = f.it.faceScan && f.it.faceScan[f.i]; if (sf && f.sugg) { refuseFace(sf, f.sugg); items.add(f.it); }
  }
  for (const it of items) faceStore(it);
  return items.size;
}
function refuseFace(sf, name) { facesVer++; sf.no = [...new Set([...(sf.no || []), name])]; faceNoVer++; }

// « Réanalyser »: learns again from every named face, drops what the names contradict, then compares the faces to
// identify again. Photos analysed before named faces were kept are analysed once more. Night: only when all photos are
// analysed and names or learned faces have changed since the last time (pm.faceRev).
const faceNeedsFull = (it) => canScan(it) && it.faceScanned && !it.faceFull && (cur(it, 'faces') || []).some(f => f.name && !scanFaceOf(it, f));
function faceRev() {
  let x = 0; const add = (t) => { for (let j = 0; j < t.length; j++) x = (Math.imul(x, 31) + t.charCodeAt(j)) | 0; };
  for (const f of namedFaces()) add(`${f.it.name}|${f.name}|${f.rect.x.toFixed(3)}`);
  return x + '/' + learnedAt();
}
function relearnFaces() {
  const by = new Map(), all = [];
  for (const f of namedFaces()) { const sf = scanFaceOf(f.it, f.rect); if (sf) { addTo(by, f.name, sf.desc); all.push([f.name, sf.desc]); } }
  const lim = SAME_FACE ** 2;
  for (const name of libKeys(lib(), 'faces')) unlearnFace(name, d => {
    const same = all.filter(([, v]) => dist2(v, d, lim) < lim);
    return same.length > 0 && !same.some(([n]) => n === name);
  });
  for (const [name, l] of by) learnFaces(name, l);
}
async function faceReview({ until = 0 } = {}) {
  if (faceRun.on) return 0;
  await faceLoad();
  const known = new Map(unknownFaces().map(f => [`${f.it.id}|${faceIgnKey(f.it, f.rect)}`, f.sugg]));
  await faceErrsReady();
  const again = NIGHT ? [] : state.items.filter(faceErrOf), todo = [...state.items.filter(it => faceNeedsFull(it) && !faceErrOf(it)), ...again];
  for (const it of again) { delete faceErrs[faceBase(it)]; touch(it); }
  if (again.length) idbSet('faceErrs', faceErrs).catch(() => {});
  const run = todo.length ? faceScanRun(todo, { bg: true, until }) : 0;
  if (todo.length && facesDlg) renderFaces(); // its button: Arrêter
  const n = await run;
  relearnFaces();
  if (!state.items.some(it => faceNeedsFull(it) && !faceErrOf(it))) lsSet('pm.faceRev', faceRev());
  if (NIGHT) return n;
  await likeFull({ force: true, tell: (a, b) => { const el = facesDlg && $('.stat', facesDlg); if (el) el.textContent = `Regroupement… ${Math.floor(a / b * 100)} %`; } });
  const faces = unknownFaces().filter(f => !f.off), sugg = faces.filter(f => f.sugg);
  const fresh = sugg.filter(f => known.get(`${f.it.id}|${faceIgnKey(f.it, f.rect)}`) !== f.sugg).length;
  if (facesDlg) renderFaces();
  toast(`${plural(faces.length, 'visage')} à identifier · ${plural(sugg.length, 'proposition')}${fresh ? `, dont ${fresh} nouvelle${fresh > 1 ? 's' : ''}` : ''}.`, 'ok');
  return n;
}

// --- The window: the faces (or the photos that have some) by group, and a viewer to go through them one by one
// Two tabs (fui.mode): 'todo' = faces to identify, 'named' = faces already named in the photos (by person, to check
// and correct). Settings kept per tab: pm.uf.* (to identify), pm.pf.* (identified); pm.uf.mode = last tab.
let facesDlg = null, faceViewDlg = null, facesList = null;
// fui: tab (mode), what is shown (show / who), grouping, sort (same values as the grid: name, namez, date, recent),
// order of the groups, faces or photos (by), search (q), selection of faces (sel, Shift anchor), folded groups, viewer (v).
const fui = { mode: 'todo', show: 'todo', group: 'like', sort: 'recent', gsort: 'count', by: 'face', who: '', q: '', searchOpen: false,
  picking: false, sel: new Set(), anchor: { id: null, pos: null }, v: null, folded: new Set() };
const FUI_SHOW = { todo: 'À identifier', sure: 'Propositions sûres', sugg: 'Avec proposition', nosugg: 'Sans proposition', ign: 'Ignorés', not: 'Pas un visage' };
const FUI_GROUP = { like: 'Ressemblance', sugg: 'Personne proposée', folder: 'Dossier', day: 'Jour', month: 'Mois', none: 'Aucun' };
const FUI_GROUP_N = { person: 'Personne', folder: 'Dossier', day: 'Jour', month: 'Mois', none: 'Aucun' };
const FUI_SORT = Object.fromEntries(SORTS.map(k => [k, 1]));
const FUI_SORT_OLD = { old: 'date', new: 'recent' }; // values kept before the grid's
// Order of the groups (groupings by likeness, proposed person, person, folder; days and months follow the date order)
const FUI_GSORT = { countasc: 'Nombre de visages (croissant)', count: 'Nombre de visages (décroissant)', name: 'Nom (croissant)', namez: 'Nom (décroissant)',
  recentasc: 'Dernière photo (croissant)', recent: 'Dernière photo (décroissant)' };
const GSORT_OF = { count: ['count', -1], countasc: ['count', 1], name: ['name', 1], namez: ['name', -1], recent: ['recent', -1], recentasc: ['recent', 1] };
const fuiGsortOn = () => ['like', 'sugg', 'folder', 'person'].includes(fui.by === 'photo' && fui.group === 'like' ? 'none' : fui.group);
const fuiPfx = () => fui.mode === 'named' ? 'pm.pf.' : 'pm.uf.';
function fuiLoad() {
  const by = { face: 1, photo: 1 };
  const defs = fui.mode === 'named' ? [['group', 'person', FUI_GROUP_N], ['sort', 'recent', FUI_SORT], ['gsort', 'name', FUI_GSORT], ['by', 'face', by]]
    : [['show', 'todo', FUI_SHOW], ['group', 'like', FUI_GROUP], ['sort', 'recent', FUI_SORT], ['gsort', 'count', FUI_GSORT], ['by', 'face', by]];
  for (const [k, def, all] of defs) { let v = lsGet(fuiPfx() + k, def); if (k === 'sort') v = FUI_SORT_OLD[v] || v; fui[k] = all[v] ? v : def; }
  fui.who = ''; fui.q = ''; fui.searchOpen = false; fui.sel.clear(); fui.picking = false; fui.anchor = { id: null, pos: null }; fui.folded.clear();
}
// Header of the window: same as the photos' (title, counts beside it, buttons on the right)
const facesHead = (sub, ...btns) => h('header', { class: 'appbar' }, h('div', { class: 'titles' }, h('h1', {}, 'Personnes'), h('div', { class: 'sub' }, h('span', { class: 'stat', title: sub }, sub))), ...btns);
// Phone: while a name is typed the keyboard takes half of the screen, so what is not needed is hidden (.typing). The
// buttons keep the focus in the field: nothing moves under the finger before the tap is taken.
const isField = (el, sel) => !!el && el.matches && el.matches(sel);
function typingMode(d, sel) {
  d.addEventListener('focusin', (e) => d.classList.toggle('typing', isField(e.target, sel)));
  d.addEventListener('focusout', (e) => { if (isField(e.target, sel) && !isField(e.relatedTarget, sel)) d.classList.remove('typing'); });
  d.addEventListener('mousedown', (e) => { if (d.classList.contains('typing') && e.target.closest('button')) e.preventDefault(); });
}
function openUnknownFaces() { return openPeople('todo'); }
async function openPeople(mode, was = null) { // was: facesBack()
  if (!state.items.length) return toast(state.phone ? 'Aucune photo dans l\'index.' : 'Ouvrez d\'abord un dossier.');
  mode = mode || (lsGet('pm.uf.mode', 'todo') === 'named' ? 'named' : 'todo');
  if (facesDlg && facesDlg.open) { if (mode !== fui.mode) setFacesMode(mode); return; }
  fui.mode = mode; fuiLoad(); fui.v = null; facesMemo = null;
  if (was) { const { y, ...x } = was; Object.assign(fui, x); }
  const d = facesDlg = openSheet({ cls: 'wide faces', id: 'facesdlg', backdrop: false, onClose: () => { if (facesDlg === d) { facesDlg = null; facesList = null; } closeFaceViewer(); document.body.classList.remove('ufpick'); updateTabs(); } });
  d.append(facesHead('Lecture…'));
  typingMode(d, '.ufbar input');
  d.show(); // not modal: « Enregistrer » stays usable over it
  updateTabs();
  const stat = $('.stat', d); let told = 0;
  const tell = (what, a, b) => { if (Date.now() - told > 200) { told = Date.now(); stat.textContent = `${what}… ${Math.floor(a / b * 100)} %`; } };
  if (mode === 'named') await faceLoad(null, (a, b) => tell('Lecture', a, b)); else await facesReady(tell);
  if (facesDlg === d) renderFaces(was ? was.y : 0);
}
function setFacesMode(mode) {
  fui.mode = mode; lsSet('pm.uf.mode', mode); fuiLoad(); closeFaceViewer();
  if (facesDlg) { renderFaces(); if (facesList) facesList.host.scrollTop = 0; }
}

// --- Identified faces: the named regions of the open photos, with a zoom on each head (crops kept on this device,
// IndexedDB 'photos-meta-faces' / 'crop', key `base|x,y,w,h`; drawn from the thumbnail at once, then from the large
// picture when the tile is seen).
function namedFaces() {
  const out = [];
  for (const it of state.items) {
    if (!it.meta || isVideo(it)) continue;
    const fs = cur(it, 'faces'); if (!fs || !fs.length) continue;
    const dk = dateKey(it);
    fs.forEach((f, i) => { if (f.name) out.push({ id: `${it.id}:n${i}`, it, i, rect: { x: f.x, y: f.y, w: f.w, h: f.h }, name: f.name, dk }); });
  }
  return out;
}
// Corrections: new name for named faces (several photos at once), or name removed (the region goes, as in the panel).
function renameFaces(faces, name) {
  name = String(name || '').trim().replace(/\//g, '-');
  if (!name || !faces.length) return 0;
  const byItem = facesByPhoto(faces);
  for (const [it, list] of byItem) {
    const cf = (cur(it, 'faces') || []).map(x => ({ ...x }));
    for (const f of list) if (cf[f.i] && cf[f.i].name === f.name) {
      cf[f.i].name = name;
      const sf = scanFaceOf(it, f.rect); if (sf) relearnFace(f.name, name, sf.desc);
    }
    setFaces(it, cf);
  }
  afterEdit([...byItem.keys()]);
  return byItem.size;
}
function unnameFaces(faces) {
  const byItem = facesByPhoto(faces);
  for (const [it, list] of byItem) {
    const idx = new Set(list.map(f => f.i));
    for (const f of list) { const sf = scanFaceOf(it, f.rect); if (sf) { relearnFace(f.name, '', sf.desc); refuseFace(sf, f.name); } }
    if (it.faceScan) faceStore(it);
    setFaces(it, (cur(it, 'faces') || []).filter((f, i) => !(idx.has(i) && f.name)));
  }
  afterEdit([...byItem.keys()]);
  return byItem.size;
}
const cropKey = (it, r) => (faceBase(it) || 'id:' + it.id) + '|' + [r.x, r.y, r.w, r.h].map(v => (+v).toFixed(4)).join(',');
const faceCrops = lazyStore(async (keys) => readKeys((await faceTx('crop', 'readonly')).objectStore('crop'), keys), 4000);
// Square around the face (1.5 × its size), in pixels of a picture shown as is (orientation applied).
function cropBox(it, r, W, H) {
  const q = mapRect(storedToDisp, dispOrient(it), r);
  const S = Math.max(q.w * W, q.h * H) * 1.5;
  return { S, x: (q.x + q.w / 2) * W - S / 2, y: (q.y + q.h / 2) * H - S / 2 };
}
// Tile picture: the crop if known, else the thumbnail placed so that the face fills the tile.
function cropImg(f) {
  const u = faceCrops.peek(cropKey(f.it, f.rect));
  if (u) return h('img', { src: u, alt: '' });
  if (!f.it.thumbUrl) return h('img', { alt: '', style: 'visibility:hidden' });
  const img = h('img', { src: f.it.thumbUrl, alt: '', style: 'visibility:hidden' });
  img.onload = () => {
    const W = img.naturalWidth, H = img.naturalHeight, b = cropBox(f.it, f.rect, W, H);
    img.style.cssText = `position:absolute;object-fit:fill;max-width:none;width:${W / b.S * 100}%;height:${H / b.S * 100}%;left:${-b.x / b.S * 100}%;top:${-b.y / b.S * 100}%`;
  };
  return img;
}
const cropQ = []; let cropBusy = false, cropIO = null;
function cropWatch(el, it) {
  if (!cropIO) cropIO = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { cropIO.unobserve(e.target); const x = e.target._it; if (x && !cropQ.includes(x)) cropQ.push(x); }
    cropNext();
  });
  el._it = it; cropIO.observe(el);
}
async function cropNext() {
  if (cropBusy) return;
  cropBusy = true;
  try {
    while (cropQ.length && facesDlg && fui.mode === 'named') {
      const it = cropQ.shift();
      const all = (cur(it, 'faces') || []).filter(f => f.name), got = await Promise.all(all.map(f => faceCrops.get(cropKey(it, f))));
      const want = all.filter((f, i) => !got[i]);
      if (!want.length) continue;
      while (faceBusy || faceWant) await sleep(150); // detection first
      const kept = !!it.bigUrl;
      try {
        const img = new Image(); img.src = await bigPreviewUrl(it); await img.decode();
        const put = [];
        for (const f of want) {
          const b = cropBox(it, f, img.naturalWidth, img.naturalHeight);
          const c = document.createElement('canvas'); c.width = c.height = 128;
          const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 128, 128);
          g.drawImage(img, b.x, b.y, b.S, b.S, 0, 0, 128, 128);
          const k = cropKey(it, f), u = c.toDataURL('image/jpeg', 0.8);
          faceCrops.set(k, u); if (!k.startsWith('id:')) put.push([k, u]);
        }
        if (put.length) try { const s = (await faceTx('crop', 'readwrite')).objectStore('crop'); for (const [k, u] of put) s.put(u, k); } catch { /* cache only */ }
        const done = new Set(want.map(f => cropKey(it, f)));
        if (facesDlg) for (const t of $$('.card.fcard.named', facesDlg)) {
          if (!done.has(t.dataset.ck)) continue;
          const im = $('.thumb img', t); if (im) im.replaceWith(h('img', { src: faceCrops.peek(t.dataset.ck), alt: '' }));
        }
      } catch (e) { console.warn('crop', it.name, e); }
      finally {
        if (!kept && it.bigUrl && !state.selected.has(it.id) && !(fui.v && fui.v.it === it)) dropBig(it);
      }
      await sleep(0);
    }
  } finally { cropBusy = false; }
}
function facesProgress() {
  const el = facesDlg && $('.ufrun', facesDlg); if (!el) return;
  if (faceRun.on) { $('.t', el).textContent = `${faceRun.done} / ${faceRun.total}`; el.title = `Analyse en cours, ${plural(faceRun.found, 'visage')} trouvé${faceRun.found > 1 ? 's' : ''} : toucher pour arrêter`; }
}
// Groups of faces, in the shape of the grid's groups: { key, label, items (faces), suggest, none }.
function faceGroupsOf(list) {
  const nm = sortIsName(fui.sort), desc = sortIsDesc(fui.sort);
  const cmp = sortField(fui.sort) === 'size' ? (a, b) => (desc ? -1 : 1) * ((a.it.size || 0) - (b.it.size || 0)) || a.i - b.i
    : nm ? (a, b) => (desc ? -1 : 1) * NAME_ORDER.compare(a.it.name, b.it.name) || a.i - b.i
    : (a, b) => (desc ? -1 : 1) * byText(a.dk, b.dk) || a.i - b.i;
  const by = (keyOf, labelOf) => {
    const m = new Map();
    for (const f of list) addTo(m, keyOf(f), f);
    return [...m].map(([k, faces]) => ({ key: k, label: labelOf(k, faces), items: faces }));
  };
  // Photos: not by likeness (a photo is in the group of each person proposed for one of its faces)
  const mode = fui.by === 'photo' && fui.group === 'like' ? 'none' : fui.group;
  let groups;
  switch (mode) {
    case 'like': {
      const src = likeSrc(list);
      groups = runAll(likeWork(src)).map((g, i) => ({ key: 'g' + g.id, label: !g.id ? 'Visages isolés' : g.suggest ? `Ressemble à ${g.suggest}` : `Groupe ${i + 1}`, suggest: g.suggest, items: g.items, none: !g.id }));
      if (src.length < list.length) { const inSrc = new Set(src); groups.push({ key: 'rest', label: `${plural(list.length - src.length, 'autre visage')} (plus anciens)`, items: list.filter(f => !inSrc.has(f)), none: true }); }
      break;
    }
    case 'sugg':
      groups = bySugg(list);
      break;
    case 'person':
      groups = by(f => f.name, (k) => k);
      break;
    case 'folder':
      groups = shortPaths('folder', by(f => f.it.rel || '', (k) => k || (state.root ? state.root.name : 'Stockage interne'))).sort((a, b) => NAME_ORDER.compare(a.sort ?? a.key, b.sort ?? b.key));
      break;
    case 'day': case 'month': {
      const n = mode === 'day' ? 10 : 7;
      groups = by(f => (f.dk || '').slice(0, n), (k) => {
        const p = /^(\d{4}):(\d{2})(?::(\d{2}))?/.exec(k); if (!p) return 'Sans date';
        if (!p[3]) return monthLabel(+p[1], +p[2]);
        const l = DAY_FMT.format(new Date(+p[1], +p[2] - 1, +p[3])); return l.charAt(0).toUpperCase() + l.slice(1);
      }).map(g => ({ ...g, none: !g.key })).sort((a, b) => (!a.key - !b.key) || (desc ? PLAIN_ORDER.compare(b.key, a.key) : PLAIN_ORDER.compare(a.key, b.key)));
      break;
    }
    default: groups = null;
  }
  if (groups && fuiGsortOn()) {
    // Groups without a name (no proposed person, older faces) stay after the others
    const nameOf = (g) => mode === 'folder' ? g.label : mode === 'sugg' || mode === 'person' ? g.key : g.suggest || '';
    const [field, sign] = GSORT_OF[fui.gsort] || GSORT_OF.count;
    const last = (g) => g.key === 'rest' ? 3 : g.key === 'g0' || (mode === 'sugg' && !g.key) ? 2 : field === 'name' && !nameOf(g) ? 1 : 0;
    const latest = (g) => g.items.reduce((m, f) => (f.dk || '') > m ? f.dk : m, '');
    const order = field === 'name' ? (a, b) => sign * NAME_ORDER.compare(nameOf(a), nameOf(b))
      : field === 'recent' ? (a, b) => sign * byText(a.last, b.last) : (a, b) => sign * (a.items.length - b.items.length);
    if (field === 'recent') for (const g of groups) g.last = latest(g);
    groups = groups.map((g, i) => ({ g, i })).sort((a, b) => last(a.g) - last(b.g) || order(a.g, b.g) || a.i - b.i).map(x => x.g);
  }
  if (!groups) return [{ key: 'all', label: '', items: [...list].sort(cmp), all: true }];
  const sure = mode === 'like' ? (a, b) => !!a.far - !!b.far || cmp(a, b) : cmp;
  for (const g of groups) g.items.sort(g.none ? cmp : sure);
  return groups;
}
// What the window shows: faces of the chosen kind found by the search, their groups, and the order of the viewer.
let facesMemo = null;
function facesModel() {
  const key = () => JSON.stringify([fui.mode, fui.show, fui.group, fui.sort, fui.gsort, fui.by, fui.who, fui.q, fullPath('folder'), dataVer, libRev, facesVer, faceLibSig(), state.items.length]);
  if (!facesMemo || facesMemo.key !== key()) { const m = facesWork(); facesMemo = { m, key: key() }; } // (the work may correct fui.who)
  return facesMemo.m;
}
function facesWork() {
  const q = fold(fui.q.trim());
  const found = (f) => !q || fold([f.name, f.sugg, f.it.name, f.it.rel].filter(Boolean).join(' ')).includes(q);
  if (fui.mode === 'named') {
    const all = namedFaces();
    const people = new Map(); for (const f of all) tally(people, f.name);
    if (fui.who && !people.has(fui.who)) fui.who = '';
    const list = all.filter(f => (!fui.who || f.name === fui.who) && found(f));
    const groups = faceGroupsOf(list);
    const order = groups.flatMap(g => g.items);
    return { named: true, all, people, list, groups, order, photos: [...new Set(order.map(f => f.it))], counts: {} };
  }
  const all = unknownFaces();
  const counts = { todo: 0, sure: 0, sugg: 0, nosugg: 0, ign: 0, not: 0 };
  for (const f of all) { if (f.off) counts[f.off]++; else { counts.todo++; counts[f.sugg ? 'sugg' : 'nosugg']++; if (f.sure) counts.sure++; } }
  const list = all.filter(f => (FACE_OFF[fui.show] ? f.off === fui.show : !f.off && (fui.show === 'todo' || (fui.show === 'sure' ? f.sure : (fui.show === 'sugg') === !!f.sugg))) && found(f));
  const groups = faceGroupsOf(list);
  const order = groups.flatMap(g => g.items);
  return { all, counts, list, groups, order, photos: [...new Set(order.map(f => f.it))] };
}
// Photos view: one card per photo of a group, standing for its faces in that group.
function photoCards(faces) {
  const per = new Map();
  for (const f of faces) { let e = per.get(f.it); if (!e) per.set(f.it, e = { id: 'p' + f.it.id, it: f.it, dk: f.dk, faces: [] }); e.faces.push(f); }
  return [...per.values()];
}
// The window: the same list engine, floating bar, sheets and group headers as the photo grid.
function endFacesPicking() { fui.picking = false; fui.sel.clear(); renderFaces(); }
function renderFaces(at = 0) { // at: where to scroll when it opens
  const d = facesDlg; if (!d) return;
  const m = facesModel();
  if (faceViewDlg) renderFaceViewer(m);
  const { counts, list } = m;
  const named = !!m.named, photos = fui.by === 'photo';
  const byId = new Map(list.map(f => [f.id, f]));
  for (const id of [...fui.sel]) if (!byId.has(id)) fui.sel.delete(id);
  const keepY = facesList ? facesList.host.scrollTop || at : at;
  const setPref = (k, v) => { fui[k] = v; if (k !== 'who') lsSet(fuiPfx() + k, v); fui.folded.clear(); renderFaces(); facesList.host.scrollTop = 0; };
  // Items of the list: faces, or photos standing for their faces; selected when all their faces are
  const groups = m.groups.map(g => photos ? { ...g, faces: g.items, items: photoCards(g.items) } : { ...g, faces: g.items });
  const facesOf = (x) => x.faces || [x];
  const isSel = (x) => facesOf(x).every(f => fui.sel.has(f.id));
  // Selection by card ids for the shared click (a photo card adds / removes all its faces)
  const selProxy = { has: (id) => { const x = cardsById.get(id); return !!x && isSel(x); }, clear: () => fui.sel.clear(),
    add: (id) => { for (const f of facesOf(cardsById.get(id))) fui.sel.add(f.id); }, delete: (id) => { for (const f of facesOf(cardsById.get(id))) fui.sel.delete(f.id); } };
  const cardsById = new Map(); for (const g of groups) for (const x of g.items) cardsById.set(x.id, x);
  const allFaces = groups.flatMap(g => g.faces);
  const refreshSel = () => {
    for (const c of $$('.card', host)) { const x = cardsById.get(c.dataset.id); if (!x) continue; const on = isSel(x); c.classList.toggle('sel', on); $('.chk', c).textContent = on ? '✓' : ''; }
    showPicking();
    $$('.ghead', host).forEach((hd, i) => { const g = groups[i]; if (g) setGroupHeadSel(hd, g.items.every(isSel)); });
    drawBar(); updateBar();
  };
  const showPicking = () => {
    if (isMobile()) fui.picking = fui.sel.size > 0;
    host.classList.toggle('has-sel', fui.sel.size > 0); host.classList.toggle('picking', fui.picking);
    $('[data-k="pick"]', fb).classList.toggle('on', fui.picking);
  };
  // A card: a face (its head zoomed, or the analysis thumbnail) or a photo with its number of faces
  const card = (x, pos) => {
    const f = photos ? null : x, it = x.it, on = isSel(x);
    const img = photos ? (it.thumbUrl ? h('img', { src: it.thumbUrl, alt: '', loading: 'lazy' }) : faceImg(it, 0))
      : named ? cropImg(f) : faceImg(it, f.i);
    const c = h('div', { class: 'card' + (photos ? ' fphoto' : ' fcard' + (named ? ' named' : '')) + (on ? ' sel' : ''), 'data-id': x.id, 'data-pos': pos, tabindex: 0,
      'data-ck': named && f ? cropKey(it, f.rect) : null, title: f ? (named ? `${f.name} · ${it.name}` : it.name + (f.sugg ? ` · ${f.sugg} ?` : '')) : it.name,
      onclick: (e) => {
        const kind = cardClick(e, facesList.order, x, Number(c.dataset.pos), selProxy, fui.anchor, fui.picking);
        if (kind === 'plain') { openFaceViewer(photos ? 'photo' : 'face', photos ? it.id : f.id); return; }
        refreshSel();
      } },
      h('div', { class: 'thumb' }, img, h('span', { class: 'chk', title: 'Ajouter à la sélection / retirer de la sélection' }, on ? '✓' : ''),
        photos ? h('span', { class: 'vid', title: 'Visages' }, plural(x.faces.length, 'visage')) : null),
      h('div', { class: 'cap' },
        h('div', { class: 'nm' }, f ? (named ? f.name : f.sugg ? `${f.sugg} ?` : it.name) : it.name),
        h('div', { class: 'dt' }, f && f.far ? `À vérifier · ${it.name}` : f && (named || f.sugg) ? it.name : (it.meta ? fmtShort(cur(it, 'date')) : ''))));
    if (named && f && !faceCrops.has(c.dataset.ck)) faceCrops.get(c.dataset.ck).then(u => { if (!u) return cropWatch(c, it); const im = $('.thumb img', c); if (im) im.replaceWith(h('img', { src: u, alt: '' })); });
    return c;
  };
  // Over the floating bar: what the checked faces become (name; then accept the proposals, ignore, open on one line)
  const bar = h('div', { class: 'ufbar hidden' });
  const chosen = () => list.filter(f => fui.sel.has(f.id));
  const drawBar = () => {
    const sel = chosen(), n = sel.length, off = !named && FACE_OFF[fui.show] ? fui.show : '';
    bar.classList.toggle('hidden', !n); document.body.classList.toggle('ufpick', n > 0);
    if (!n) { bar.textContent = ''; return; }
    const byN = new Map(); for (const f of sel) if (f.sugg) addTo(byN, f.sugg, f);
    const withS = [...byN.values()].reduce((a, l) => a + l.length, 0);
    const name = h('input', { type: 'text', list: 'dl-people', placeholder: named ? 'Nouveau nom' : 'Nom', class: 'grow' });
    const done = (msg) => { fui.sel.clear(); if (msg) toast(msg, 'ok'); renderFaces(); };
    const go = () => {
      const v = name.value.trim(); if (!v) { name.focus(); return; }
      const nn = named ? renameFaces(sel, v) : nameFaces(sel, v);
      done(`${plural(n, 'visage')} ${named ? `renommé${n > 1 ? 's' : ''} ` : ''}« ${v} » sur ${plural(nn, 'photo')}.`);
    };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    const btn = (k, ic, label, onclick, o = {}) => h('button', { class: o.cls || 'ghost', 'data-k': k, title: o.title || null, onclick }, icon(ic), h('span', {}, label));
    const accept = () => {
      let ph = 0; for (const [nm, fs] of byN) { ph += nameFaces(fs, nm); for (const f of fs) fui.sel.delete(f.id); }
      toast(`${plural(withS, 'proposition')} acceptée${withS > 1 ? 's' : ''} sur ${plural(ph, 'photo')}.`, 'ok'); renderFaces();
    };
    bar.replaceChildren(...[
      off === 'not' ? null : h('div', { class: 'row' }, name, h('button', { 'data-k': 'name', onclick: go }, `${named ? 'Renommer' : 'Nommer'} (${n})`)),
      h('div', { class: 'row acts' }, ...[
        withS && !off && !named ? btn('accept', 'check', `Accepter (${withS})`, accept, { cls: 'save', title: [...byN].map(([k, l]) => `${k} (${l.length})`).join(', ') }) : null,
        ...(named ? [btn('unname', 'close', 'Retirer le nom', () => { const nn = unnameFaces(sel); done(`Nom retiré de ${plural(n, 'visage')} sur ${plural(nn, 'photo')}.`); }, { cls: 'ghost danger' })]
          : [off ? faceBtn.back(() => { ignoreFaces(sel, ''); done(); }) : faceBtn.ign(() => { ignoreFaces(sel, 'ign'); done(); }),
            off === 'not' ? null : faceBtn.not(() => { ignoreFaces(sel, 'not'); done(); })]),
        btn('open', 'eye', 'Ouvrir', () => viewFacePhotos(sel), { cls: 'ghost ico', title: 'Voir les photos de ces visages' })].filter(Boolean))].filter(Boolean));
  };
  // Header button: photos not analysed yet (automatic analysis: Paramètres), or progress and stop
  const run = h('button', { class: 'ghost hbtn ufrun hidden' }, icon('face'), h('span', { class: 'w' }, faceRun.on ? 'Arrêter' : 'Analyser'), h('span', { class: 't' }));
  if (!named) facePending().then(todo => {
    if (!d.isConnected || (!faceRun.on && !todo.length && !m.all.length)) return;
    run.classList.remove('hidden');
    if (faceRun.on) { run.firstChild.replaceWith(icon('close')); run.onclick = () => stopRun('faces'); facesProgress(); return; }
    if (!todo.length) {
      run.firstChild.replaceWith(icon('sync')); $('.w', run).textContent = 'Réanalyser'; run.dataset.k = 'review';
      run.title = 'Comparer de nouveau les visages avec les personnes identifiées'; run.onclick = () => { run.disabled = true; faceReview().finally(() => { run.disabled = false; }); };
      return;
    }
    $('.t', run).textContent = String(todo.length); run.title = `${plural(todo.length, 'photo')} pas encore analysée${todo.length > 1 ? 's' : ''}`;
    run.onclick = () => { faceScanRun(todo); renderFaces(); };
  });
  // Bar of the filters (as above the grid); fold button in the header
  const fkeys = groups.length > 1 || !groups[0]?.all ? groups.filter(g => !g.all).map(g => fui.group + '\u0001' + g.key) : [];
  const grouped = fkeys.length > 0, filtered = named ? !!fui.who : fui.show !== 'todo';
  const what = named ? (fui.who || 'Toutes les personnes') : FUI_SHOW[fui.show];
  const fbar = h('div', { class: 'facetbar' + (filtered || fui.q.trim() ? '' : ' hidden') }, ...facetBarKids({
    text: [fui.q.trim() && quoted(fui.q), filtered && what, plural(list.length, 'visage')].filter(Boolean).join(' · '),
    onOpen: filtered ? openFacesFilter : () => openSearch(),
    onClear: () => { fui.q = ''; fui.searchOpen = false; if (filtered) named ? setPref('who', '') : setPref('show', 'todo'); else renderFaces(); } }));
  const foldAll = grouped ? foldAllBtn(fkeys, fui.folded, () => { facesList.host.scrollTop = 0; renderFaces(); }) : null;
  // The list, its fast scroll and floating bar
  const host = h('div', { class: 'plist' });
  const fast = fastScrollEl();
  const fb = floatBar({ buttons: [
    FB.photos('Revenir aux photos', { onclick: showGrid }),
    FB.search('Rechercher par personne, proposition, nom de fichier ou dossier', { onclick: () => openSearch() }),
    FB.filter(named ? 'Une personne ou toutes' : 'Visages à identifier, avec ou sans proposition, ignorés, pas un visage', { onclick: openFacesFilter }),
    FB.group('Regrouper et trier', { onclick: openFacesGroups }),
    FB.view('À identifier ou identifiées, visages ou photos, grille ou liste, taille', { onclick: openFacesView }),
    FB.pick('Mode sélection : un clic sur un visage l\'ajoute ou le retire (Échap pour finir)', { onclick: () => { fui.picking = !fui.picking; showPicking(); } }),
    FB.all('Sélectionner tous les visages affichés', { onclick: () => { if (fui.sel.size) fui.sel.clear(); else for (const f of allFaces) fui.sel.add(f.id); refreshSel(); } }),
    FB.settings()] });
  $('[data-k="pick"]', fb).classList.add('d-only');
  onLongPress(host, (c) => { const x = cardsById.get(c.dataset.id); if (!x) return; isSel(x) ? selProxy.delete(x.id) : selProxy.add(x.id); fui.anchor = { id: x.id, pos: Number(c.dataset.pos) }; refreshSel(); });
  menuHost(host); onPinch(host);
  const input = $('input', fb); input.value = fui.q;
  input.oninput = () => { fui.q = input.value; const at = input.selectionStart; renderFaces(); const i2 = $('.fsearch input', facesDlg); i2.focus(); i2.setSelectionRange(at, at); };
  input.onkeydown = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSearch(); } };
  const openSearch = () => { fui.searchOpen = true; updateBar(); input.focus(); };
  searchFolds(input, host, () => { if (fui.searchOpen) { fui.searchOpen = false; updateBar(); } });
  const closeSearch = () => { fui.searchOpen = false; if (fui.q) { fui.q = ''; renderFaces(); } else updateBar(); };
  $('.fsearch button', fb).onclick = closeSearch;
  const updateBar = () => {
    const open = fui.searchOpen;
    $('.fsearch', fb).classList.toggle('hidden', !open);
    const sb = $('[data-k="search"]', fb); sb.classList.toggle('hidden', open); sb.classList.toggle('on', !!fui.q);
    const fl = $('[data-k="filter"]', fb); fl.classList.toggle('on', filtered); $('.fcount', fl).textContent = filtered ? '1' : '';
    const g = $('[data-k="group"]', fb); g.classList.toggle('on', grouped);
    $('span:not(.ic)', g).replaceChildren(...(grouped ? [(named ? FUI_GROUP_N : FUI_GROUP)[fui.group]] : fbLabel('Regrouper', 'Grouper')));
    drawAll($('[data-k="all"]', dock), fui.sel.size > 0, 'Sélectionner tous les visages affichés', 'Annuler la sélection');
    requestAnimationFrame(() => facesList && fsUpdate(facesList, false));
  };
  const sub = named ? (m.all.length ? `${plural(m.all.length, 'visage')} · ${plural(m.people.size, 'personne')}` : 'Aucun visage identifié')
    : counts.todo ? `${plural(counts.todo, 'visage')} à identifier · ${counts.sugg} avec proposition` : 'Aucun visage à identifier';
  const dock = h('div', { class: 'dock' }, bar, fb);
  d.replaceChildren(facesHead(sub, ...[run, foldAll].filter(Boolean)), fbar,
    h('datalist', { id: 'dl-people' }, knownPeople().map(n => h('option', { value: n }))),
    h('div', { class: 'ufwrap' }, host, fast, dock));
  placeAll();
  d.classList.remove('typing');
  fbarRO.disconnect(); fbarRO.observe($('#fbar')); fbarRO.observe(fb);
  const L = facesList = makeList(host, { fast, bar: () => dock, label: (x) => sortIsName(fui.sort) ? (x.it.name || '').charAt(0).toUpperCase() : sortField(fui.sort) === 'size' ? fmtSize(x.it.size) : monthOfKey(x.dk) });
  setupFastScroll(L);
  listReset(L);
  if (!list.length) host.append(emptyBox(icon('face', 'hero'), fui.q ? 'Aucun visage ne correspond à la recherche.' : named ? 'Aucun visage identifié.' : { ign: 'Aucun visage ignoré.', not: 'Rien n\'a été marqué « Pas un visage ».' }[fui.show] || 'Aucun visage à identifier.'));
  else if (groups.length === 1 && groups[0].all) for (const x of groups[0].items) listCard(L, x, card);
  else listGroups(L, groups, { folded: fui.folded, fkey: (g) => fui.group + '\u0001' + g.key, isSel, card, redraw: renderFaces,
    menu: (g) => named && fui.group === 'person' ? groupMenu('person', { ...g, items: [...new Set(g.faces.map(f => f.it))] }) : null,
    selTitle: 'Sélectionner les visages de ce groupe (Ctrl+clic : les ajouter à la sélection)',
    onSelect: (g, e) => {
      const add = e.ctrlKey || e.metaKey, all = g.faces.every(f => fui.sel.has(f.id));
      if (!add) fui.sel.clear();
      if (add && all) for (const f of g.faces) fui.sel.delete(f.id); else for (const f of g.faces) fui.sel.add(f.id);
      refreshSel();
    } });
  listFinish(L, keepY);
  host.scrollTop = keepY;
  showPicking();
  drawBar(); updateBar();
}
// Sheets of the Personnes window: the same as the photo grid's
function facesSheet(id, body) {
  if ($('#' + id)) return;
  const d = openSheet({ id });
  const draw = () => { d.replaceChildren(...body(d, draw)); };
  draw(); d.showModal();
}
function openFacesFilter() {
  facesSheet('ufilterdlg', (d, draw) => {
    const m = facesModel(), named = !!m.named;
    const pick = (k, v) => { fui[k] = v; if (k !== 'who') lsSet(fuiPfx() + k, v); fui.folded.clear(); renderFaces(); draw(); };
    const sec = named
      ? sheetSec('Personne', moreChips([...m.people].map(([n, c]) => [n, n, c]), fui.who ? [fui.who] : [], (l) => pick('who', l[0] || ''), { id: 'uf-who', all: 'Toutes', title: 'Personne', one: true }))
      : sheetSec('Afficher', h('div', { class: 'fchips', id: 'uf-show' },
          ...Object.entries(FUI_SHOW).map(([k, l]) => fchip(fui.show === k, l, () => pick('show', k), { n: m.counts[k], k }))));
    return [sheetHead('Filtres', plural(m.list.length, 'visage')), sec,
      h('div', { class: 'frow' }, h('button', { onclick: () => d.close() }, icon('check'), `Voir ${plural(m.list.length, 'visage')}`))];
  });
}
function openFacesGroups() {
  facesSheet('ugroupdlg', (d, draw) => {
    const all = fui.mode === 'named' ? FUI_GROUP_N : FUI_GROUP;
    const set = (k, v) => { fui[k] = v; lsSet(fuiPfx() + k, v); fui.folded.clear(); renderFaces(); draw(); };
    return groupSheetBody({ count: plural(facesModel().list.length, 'visage'),
      groups: Object.entries(all).filter(([k]) => k !== 'none'), group: fui.group === 'none' ? '' : fui.group, onGroup: (k) => set('group', k || 'none'),
      sort: fui.sort, onSort: (v) => set('sort', v),
      gsort: fuiGsortOn() ? { value: fui.gsort, options: Object.entries(FUI_GSORT), onPick: (k) => set('gsort', k) } : null,
      close: () => d.close() });
  });
}
function openFacesView() {
  facesSheet('uviewdlg', (d, draw) => {
    const set = (v) => { fui.by = v; lsSet(fuiPfx() + 'by', v); fui.folded.clear(); renderFaces(); draw(); };
    const body = viewSheetBody(d, { extra: [sheetSec('Afficher', segBtns([['face', 'Visages'], ['photo', 'Photos']], fui.by, set, { id: 'ufby-seg', attr: 'by' })),
      ...(fui.group === 'folder' ? [pathSwitch('folder', renderFaces)] : [])] });
    setTimeout(applyThumbs, 0);
    return body;
  });
}
function viewFacePhotos(faces) {
  const items = [...new Set(faces.map(f => f.it))];
  closeFaceViewer();
  showPhotos(items, fui.mode === 'named' ? 'Personnes identifiées' : 'Visages à identifier');
}

// Viewer: one face (zoomed, with its whole photo) or one photo with all its faces to identify, previous / next.
// fui.v = { mode: 'face' | 'photo', key (face id or photo id), pos (place in the order, kept when the current one
// leaves it once named), face (photo mode: id of the chosen face), it (photo whose large picture is loaded) }.
// A window of its own, over the list (Escape or the phone's Back key closes it).
function openFaceViewer(mode, key) {
  fui.v = { mode, key, pos: 0, face: null, it: null };
  if (!faceViewDlg) {
    const d = faceViewDlg = openSheet({ cls: 'wide faceview', id: 'faceviewdlg', onClose: () => { if (faceViewDlg === d) faceViewDlg = null; dropViewerBig(); fui.v = null; } });
    typingMode(d, '.ufact input');
    d.addEventListener('keydown', (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); stepFaceViewer(e.key === 'ArrowLeft' ? -1 : 1); }
    });
    d.showModal();
  }
  renderFaceViewer(facesModel());
}
// Zoom of a picture in its frame: z = { k (1 = whole, up to 8), x, y (offset, in frames) }; inner moves in wrap.
// Returns set(k, x, y); told(z) after every move. A drag or a pinch never counts as a tap on what is under it.
function zoomPic(wrap, inner, z, told = null) {
  const set = (k, x, y) => {
    z.k = Math.min(8, Math.max(1, k)); z.x = Math.min(0, Math.max(1 - z.k, x)); z.y = Math.min(0, Math.max(1 - z.k, y));
    inner.style.transform = z.k > 1 ? `translate(${z.x * 100}%, ${z.y * 100}%) scale(${z.k})` : '';
    inner.style.setProperty('--z', z.k); wrap.classList.toggle('zoomed', z.k > 1);
    if (told) told(z);
  };
  const at = (e) => { const b = wrap.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; };
  const around = (k, [cx, cy]) => { k = Math.min(8, Math.max(1, k)); set(k, cx - (cx - z.x) * k / z.k, cy - (cy - z.y) * k / z.k); };
  const pts = new Map(); let moved = false;
  wrap.addEventListener('wheel', (e) => { e.preventDefault(); around(z.k * Math.exp(-e.deltaY / 400), at(e)); }, { passive: false });
  wrap.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) around(z.k > 1 ? 1 : 3, at(e)); });
  wrap.addEventListener('pointerdown', (e) => { if (faceUi.draw) return; if (!pts.size) moved = false; pts.set(e.pointerId, at(e)); });
  wrap.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId); if (!p) return;
    const q = at(e);
    if (pts.size === 1) {
      if (z.k === 1 || (!moved && Math.hypot((q[0] - p[0]) * wrap.clientWidth, (q[1] - p[1]) * wrap.clientHeight) < 6)) return;
      set(z.k, z.x + q[0] - p[0], z.y + q[1] - p[1]);
    } else {
      const r = [...pts].find(([id]) => id !== e.pointerId)[1], len = (a) => Math.hypot((a[0] - r[0]) * wrap.clientWidth, (a[1] - r[1]) * wrap.clientHeight);
      around(z.k * len(q) / Math.max(1, len(p)), [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2]);
      set(z.k, z.x + (q[0] - p[0]) / 2, z.y + (q[1] - p[1]) / 2);
    }
    if (!moved) { moved = true; for (const id of pts.keys()) try { wrap.setPointerCapture(id); } catch { /* gone */ } }
    pts.set(e.pointerId, q);
  });
  for (const t of ['pointerup', 'pointercancel']) wrap.addEventListener(t, (e) => pts.delete(e.pointerId));
  wrap.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  set(z.k, z.x, z.y);
  return set;
}
function dropViewerBig() {
  const it = fui.v && fui.v.it;
  if (it && it.bigUrl && !state.selected.has(it.id) && it.viewerBig) { it.viewerBig = false; dropBig(it); }
}
function closeFaceViewer() { if (faceViewDlg) faceViewDlg.close(); }
function stepFaceViewer(k) {
  const v = fui.v; if (!v) return;
  const m = facesModel(), seq = v.mode === 'face' ? m.order : m.photos;
  if (!seq.length) return closeFaceViewer();
  const pos = Math.max(0, Math.min(seq.length - 1, v.pos + k));
  v.pos = pos; v.key = seq[pos].id; v.face = null; v.extra = null;
  renderFaceViewer(m);
}
// Frame of a face over a picture: named, to identify (todo), current (cur), ignored (off)
const FCLS = { named: 'face', todo: 'face unnamed', cur: 'face sel', off: 'face unnamed off' };
function faceFrame(it, r, cls, label, onclick) {
  const q = mapRect(storedToDisp, dispOrient(it), r);
  return h('div', { class: FCLS[cls], style: `left:${q.x * 100}%;top:${q.y * 100}%;width:${q.w * 100}%;height:${q.h * 100}%`, title: label || null,
    onclick: onclick ? (e) => { e.stopPropagation(); onclick(); } : null }, label ? h('span', {}, label) : null);
}
function renderFaceViewer(m) {
  const v = fui.v, d = faceViewDlg; if (!v || !d) return;
  const seq = v.mode === 'face' ? m.order : m.photos;
  let pos = seq.findIndex(x => x.id === v.key);
  if (pos < 0) pos = Math.min(v.pos, seq.length - 1);
  if (pos < 0) return closeFaceViewer(); // nothing left to identify
  v.pos = pos; v.key = seq[pos].id;
  const it = v.mode === 'face' ? seq[pos].it : seq[pos];
  if (v.it !== it) { dropViewerBig(); v.it = it; it.viewerBig = !it.bigUrl; }
  const faces = m.list.filter(f => f.it === it);
  // Ignored faces of this photo (not those the window already lists); one of them can be the current face (v.extra)
  const aside = asideFaces(it).filter(f => m.named || f.off !== fui.show);
  const extra = (faceUi.off && aside.find(f => f.id === v.extra)) || null;
  if (!extra) v.extra = null;
  const named = !!m.named && !extra;
  const curF = extra || (v.mode === 'face' ? seq[pos] : (faces.find(f => f.id === v.face) || faces[0]));
  v.face = curF.id;
  const o = dispOrient(it);
  const people = peopleOf(it);
  // The photo with its faces: named ones (solid), the ones to identify (dashed), the current one
  const img = it.bigSrc || it.thumbUrl || named ? h('img', { src: it.bigSrc || it.thumbUrl || '', alt: '' }) : faceImg(it, curF.i);
  const wrap = h('div', { class: 'ufpic' });
  // The frame has exactly the picture's proportions (the face boxes are placed in % of it)
  const fit = (W, H) => {
    if (!W || !H) return;
    const [mw, mh] = v.mode === 'face' ? [560, 42] : [960, 52];
    wrap.style.aspectRatio = `${W} / ${H}`; wrap.style.width = `min(100%, ${mw}px, ${(mh * W / H).toFixed(2)}vh)`;
  };
  { const mw = it.meta && it.meta.width, mh = it.meta && it.meta.height; if (mw && mh) (o >= 5 ? fit(mh, mw) : fit(mw, mh)); }
  // Same frames as on the photos (.faces .face): named, to identify (.unnamed), current (.sel)
  const layer = h('div', { class: 'faces' });
  // The photo zooms (pinch, wheel, double tap, button) and is dragged; kept while the same face is shown
  if (!v.z || v.z.id !== curF.id) v.z = { id: curF.id, k: 1, x: 0, y: 0 };
  const zq = mapRect(storedToDisp, o, curF.rect), zin = h('div', { class: 'zin' }, img, layer);
  const zbtn = h('button', { class: 'fbtoggle zbtn', title: 'Zoomer sur le visage / voir toute la photo', onclick: (e) => { e.stopPropagation(); zoomFace(); } }, icon('search'));
  wrap.append(zin, zbtn, faceBoxBtn());
  const zoom1 = zoomPic(wrap, zin, v.z);
  const zoomFace = () => {
    if (v.z.k > 1) { zoom1(1, 0, 0); return; }
    const k = Math.min(8, Math.max(1.6, 0.45 / Math.max(zq.w, zq.h)));
    zoom1(k, 0.5 - (zq.x + zq.w / 2) * k, 0.5 - (zq.y + zq.h / 2) * k);
  };
  const box = (r, cls, label, onclick) => layer.append(faceFrame(it, r, cls, label, onclick));
  const pickFace = (f) => () => {
    v.extra = null;
    if (v.mode === 'face') { const i = m.order.indexOf(f); if (i >= 0) { v.pos = i; v.key = f.id; } } else v.face = f.id;
    renderFaceViewer(m);
  };
  if (m.named) {
    (cur(it, 'faces') || []).forEach((f, i) => {
      if (!f.name) return;
      const lf = faces.find(x => x.i === i);
      box(f, lf && lf.id === curF.id ? 'cur' : 'named', lf && lf.id === curF.id ? '' : f.name, lf ? pickFace(lf) : null);
    });
  } else {
    for (const f of cur(it, 'faces') || []) if (f.name) box(f, 'named', f.name);
    for (const f of faces) box(f.rect, f.id === curF.id ? 'cur' : 'todo', f.id === curF.id ? '' : (f.sugg ? f.sugg + ' ?' : '?'), pickFace(f));
  }
  if (faceUi.off) for (const f of aside) box(f.rect, f === extra ? 'cur' : 'off', 'Ignoré', () => { v.extra = f.id; renderFaceViewer(m); });
  // Face mode: the face zoomed (drawn from the large picture once it is loaded)
  const zoom = v.mode === 'face' ? h('div', { class: 'ufzoom', title: 'Zoomer sur le visage dans la photo', onclick: () => zoomFace() }, named ? h('img', { src: faceCrops.peek(cropKey(it, curF.rect)) || '', alt: '' }) : faceImg(it, curF.i)) : null;
  const drawZoom = () => {
    if (!zoom || !img.naturalWidth || fui.v !== v || v.face !== curF.id) return;
    const q = mapRect(storedToDisp, o, curF.rect), W = img.naturalWidth, H = img.naturalHeight;
    const s = Math.max(q.w * W, q.h * H) * 1.6, cx = (q.x + q.w / 2) * W, cy = (q.y + q.h / 2) * H;
    const c = document.createElement('canvas'); c.width = c.height = 320;
    c.getContext('2d').drawImage(img, cx - s / 2, cy - s / 2, s, s, 0, 0, 320, 320);
    zoom.replaceChildren(c);
  };
  img.onload = () => { if (it.bigSrc && img.src === it.bigSrc) fit(img.naturalWidth, img.naturalHeight); drawZoom(); };
  if (!it.bigSrc) bigPreviewUrl(it).then(u => { it.bigSrc = u; if (fui.v === v && v.it === it) img.src = u; }).catch(() => {});
  // What to do with the current face
  const name = h('input', { type: 'text', list: 'dl-ufview', placeholder: 'Nom', class: 'grow' });
  const warn = h('div', { class: 'ufwarn small' });
  const low = (n) => String(n || '').trim().toLocaleLowerCase('fr');
  const dup = (n) => (!named || low(n) !== low(curF.name)) && people.some(p => low(p) === low(n));
  if (named) name.value = curF.name;
  const showWarn = () => {
    const n = name.value.trim() || curF.sugg;
    warn.textContent = n && dup(n) ? `${n} est déjà sur cette photo.` : '';
  };
  name.addEventListener('input', showWarn);
  const give = async (n) => {
    n = String(n || '').trim(); if (!n) { name.focus(); return; }
    if (dup(n) && !await askSheet(`${n} est déjà sur cette photo`, null, { label: 'Nommer quand même' })) return;
    if (named) { if (n !== curF.name) { renameFaces([curF], n); toast(`« ${curF.name} » → « ${n} » · ${it.name}`, 'ok'); renderFaces(); } return; }
    nameFaces([curF], n);
    toast(`« ${n} » · ${it.name}`, 'ok');
    renderFaces();
  };
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); give(name.value); } });
  d.classList.remove('typing');
  const total = seq.length;
  const nav = h('div', { class: 'ufnav' },
    h('button', { class: 'ghost', onclick: closeFaceViewer }, icon('close'), h('span', {}, 'Fermer')),
    h('span', { class: 'grow c' }, `${v.mode === 'face' ? 'Visage' : 'Photo'} ${pos + 1} / ${total}`),
    h('button', { class: 'icon', title: 'Précédent', disabled: pos === 0 || null, onclick: () => stepFaceViewer(-1) }, icon('back')),
    h('button', { class: 'icon fwd', title: 'Suivant', disabled: pos >= total - 1 || null, onclick: () => stepFaceViewer(1) }, icon('back')));
  // Put aside or back: the face put back becomes the current one when it is in the list
  const put = (on) => () => { if (extra && !on && v.mode === 'face') v.key = curF.id; v.extra = null; ignoreFaces([curF], on); renderFaces(); };
  const open = () => h('button', { class: 'ghost', onclick: () => viewFacePhotos([curF]) }, icon('eye'), h('span', {}, 'Ouvrir'));
  const act = named ? h('div', { class: 'ufact' },
    v.mode === 'photo' && faces.length > 1 ? h('div', { class: 'small muted' }, `Visage ${faces.indexOf(curF) + 1} sur ${faces.length} sur cette photo`) : null,
    h('div', { class: 'row' }, name, h('button', { onclick: () => give(name.value) }, 'Renommer')),
    warn,
    h('div', { class: 'row wrap' },
      h('button', { class: 'ghost danger', 'data-k': 'unname', onclick: () => { unnameFaces([curF]); toast(`Nom « ${curF.name} » retiré · ${it.name}`, 'ok'); renderFaces(); } }, icon('close'), 'Retirer le nom'),
      open())) : null;
  d.replaceChildren(
    h('datalist', { id: 'dl-ufview' }, knownPeople().map(n => h('option', { value: n }))),
    nav,
    h('div', { class: 'ufview' + (zoom ? ' withzoom' : '') }, zoom, wrap),
    h('div', { class: 'ufinfo small muted' }, [it.rel ? it.rel + '/' + it.name : it.name, (dateKey(it) || '').slice(0, 16).replace(/^(\d{4}):(\d{2}):(\d{2})/, '$3/$2/$1')].filter(Boolean).join(' · ')),
    h('div', { class: 'ufpeople' }, h('span', { class: 'small muted' }, 'Sur cette photo :'),
      people.length ? h('div', { class: 'chips' }, people.map(p => h('span', { class: 'chip', style: 'padding-right:12px' }, p)))
        : h('span', { class: 'small' }, ' aucune personne identifiée'),
      asideChip(aside, () => renderFaceViewer(m))),
    act || h('div', { class: 'ufact' },
      v.mode === 'photo' && faces.length > 1 && !extra ? h('div', { class: 'small muted' }, `Visage ${faces.indexOf(curF) + 1} sur ${faces.length}${curF.off ? '' : ' à identifier'} sur cette photo`) : null,
      curF.sugg && !curF.off ? h('div', { class: 'row' },
        h('button', { class: 'ufyes grow', onclick: () => give(curF.sugg) }, icon('check'), h('span', {}, `C'est ${curF.sugg}`)),
        h('button', { class: 'ghost ufnot', onclick: () => { rejectFaces([curF]); renderFaces(); } }, icon('close'), h('span', {}, `Ce n'est pas ${curF.sugg}`))) : null,
      curF.off === 'not' ? null : h('div', { class: 'row' }, name, h('button', { onclick: () => give(name.value) }, 'Nommer')),
      warn,
      h('div', { class: 'row acts' }, curF.off ? faceBtn.back(put('')) : faceBtn.ign(put('ign')), curF.off === 'not' ? null : faceBtn.not(put('not')), open())));
  showWarn();
  if (!isMobile() && curF.off !== 'not') setTimeout(() => { if (name.isConnected) { name.focus(); if (named) name.select(); } }, 0);
}

// ---------------------------------------------------------------------------
// Folder map: the photos of the (filtered) folder on a map; select by zone, place photos by dragging or tapping
// ---------------------------------------------------------------------------
let fmap = null, fmapPins = null, fmapMode = '', fmapFitted = false, fmapQueued = false, fmapRO = null;
function queueFolderMap() {
  if (fmapQueued || state.view !== 'map') return;
  fmapQueued = true;
  queueMicrotask(() => { fmapQueued = false; refreshFolderMap(); });
}
function renderFolderMap() {
  const box = $('#mapview');
  if (fmap) { fmap.remove(); fmap = null; }
  if (fmapRO) { fmapRO.disconnect(); fmapRO = null; }
  box.textContent = '';
  if (state.view !== 'map') return;
  fmapFitted = false; fmapMode = '';
  const { q, results } = mapSearch();
  box.append(h('div', { class: 'mvbar' },
    h('button', { class: 'ghost', onclick: () => setView('grid') }, icon('grid'), 'Vignettes'),
    h('span', { class: 'mvinfo grow' }),
    h('button', { class: 'ghost', 'data-k': 'fit', onclick: () => { fmapFitted = false; refreshFolderMap(); }, title: 'Cadrer toutes les photos' }, icon('expand'), h('span', {}, 'Tout afficher')),
    h('button', { class: 'ghost', 'data-k': 'zone', onclick: () => setMapMode(fmapMode === 'zone' ? '' : 'zone'), title: 'Tracer un rectangle sur la carte pour sélectionner les photos qui s\'y trouvent (Ctrl : ajouter à la sélection)' }, icon('zone'), h('span', {}, 'Sélectionner une zone')),
    h('button', { class: 'ghost', 'data-k': 'place', onclick: () => setMapMode(fmapMode === 'place' ? '' : 'place'), title: 'Toucher la carte à l\'endroit où placer les photos sélectionnées' }, icon('place'), h('span', {}, 'Placer la sélection')), searchBox(q)), results,
    h('div', { class: 'mvhint hidden' }),
    h('div', { id: 'fmap' }),
    h('div', { class: 'mvstrip' }));
  if (!window.L) { $('#fmap').append(h('div', { class: 'ph' }, 'Carte indisponible (pas d\'accès à Internet).')); return; }
  const el = $('#fmap');
  fmap = L.map(el, { zoomControl: true }).setView([20, 0], 2);
  addTiles(fmap);
  fmapCenter = centerBtn(fmap, sel);
  fmapPins = pinLayer(fmap, it => `${it.thumbUrl ? `<img src="${it.thumbUrl}" style="width:120px;display:block;border-radius:8px;margin-bottom:4px">` : ''}${it.name.replace(/</g, '&lt;')}`, { direction: 'top' });
  fmapPins.on('click', (e) => {
    if (fmapMode) return;
    L.DomEvent.stopPropagation(e);
    const oe = e.originalEvent || {}, id = e.layer.options.it.id;
    if (oe.ctrlKey || oe.metaKey) toggleSel(id);
    else { state.selected.clear(); state.selected.add(id); }
    state.anchor = id; syncSelection();
  });
  fmap.on('click', (e) => {
    if (fmapMode !== 'place') return;
    const items = sel(); if (!items.length) return toast('Sélectionnez d\'abord des photos.');
    placeItems(items, e.latlng.lat, e.latlng.lng); setMapMode('');
  });
  // Zone: a rectangle drawn with the pointer (map dragging is off meanwhile)
  let start = null, rect = null, add = false;
  el.addEventListener('pointerdown', (e) => {
    if (fmapMode !== 'zone' || e.button !== 0 || e.target.closest('.leaflet-control')) return;
    e.preventDefault(); e.stopPropagation();
    start = fmap.mouseEventToLatLng(e); add = e.ctrlKey || e.metaKey || e.shiftKey;
    rect = L.rectangle([start, start], { color: '#2a6df4', weight: 2, dashArray: '4 4', fillOpacity: 0.12 }).addTo(fmap);
    el.setPointerCapture(e.pointerId);
  }, true);
  el.addEventListener('pointermove', (e) => { if (start) rect.setBounds([start, fmap.mouseEventToLatLng(e)]); }, true);
  el.addEventListener('pointerup', (e) => {
    if (!start) return;
    const b = L.latLngBounds(start, fmap.mouseEventToLatLng(e)); start = null; rect.remove();
    const inside = visibleItems().filter(it => { const g = cur(it, 'gps'); return g && b.contains([g.lat, g.lon]); });
    if (!add) state.selected.clear();
    for (const it of inside) state.selected.add(it.id);
    if (inside[0]) state.anchor = inside[0].id;
    setMapMode(''); syncSelection();
    toast(inside.length ? `${plural(inside.length, 'photo')} sélectionnée${inside.length > 1 ? 's' : ''} dans la zone.` : 'Aucune photo dans cette zone.');
  }, true);
  // Photos dropped from the strip
  el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/x-photo')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  el.addEventListener('drop', (e) => {
    const id = Number(e.dataTransfer.getData('text/x-photo')); if (!id) return;
    e.preventDefault();
    const it = state.byId.get(id); if (!it) return;
    const ll = fmap.mouseEventToLatLng(e);
    placeItems(state.selected.has(id) ? sel() : [it], ll.lat, ll.lng);
  });
  fmapRO = new ResizeObserver(() => { if (fmap && el.clientWidth) { fmap.invalidateSize({ pan: false }); if (!fmapFitted) refreshFolderMap(); } });
  fmapRO.observe(el);
  refreshFolderMap();
}
// Search of the folder map: own places, addresses and places (online), cities (offline); the map goes there, with a pin
// that can receive the selection.
function mapSearch() {
  const q = h('input', { type: 'search', placeholder: 'Chercher un lieu', 'aria-label': 'Chercher un lieu', enterkeyhint: 'search' }), results = h('div', { class: 'results mvresults hidden' });
  let token = 0, pin = null;
  const show = (...kids) => { results.replaceChildren(...kids); results.classList.toggle('hidden', !kids.length); };
  const unpin = () => { if (pin) pin.remove(); pin = null; };
  const go = (p) => {
    show(); q.blur(); if (!fmap) return;
    unpin(); fmapFitted = true; fmap.setView([p.lat, p.lon], p.zoom || 13, { animate: false });
    const pop = () => { const n = state.selected.size; return h('div', { class: 'mvpop' }, h('b', {}, p.label), n ? h('button', { 'data-k': 'here', onclick: () => { placeItems(sel(), p.lat, p.lon); unpin(); } }, icon('place'), `Placer la sélection ici (${n})`) : null); };
    pin = L.circleMarker([p.lat, p.lon], { radius: 11, color: '#b91c1c', weight: 4, fillColor: '#fff', fillOpacity: 0.9 }).addTo(fmap).bindPopup(pop, { autoPan: false }).openPopup();
  };
  const search = async () => {
    const t = ++token, query = q.value.trim(); if (!query) { show(); return; }
    show(h('div', { class: 'small' }, 'Recherche…'));
    if (!et) await startEngines().catch(() => {}); // cities, without Internet
    const { online, offline, error } = await searchPlaces(query); if (t !== token) return;
    const f = fold(query), mine = libKeys(lib(), 'places').filter(k => fold(k).includes(f) && lib().places[k].gps).map(k => ({ ...lib().places[k].gps, label: k, sub: 'Mes lieux', zoom: 16 }));
    const l = [...mine, ...online.map(r => ({ lat: r.lat, lon: r.lon, label: r.title, sub: r.sub, zoom: r.zoom })), ...offline.map(cityResult)].slice(0, 10);
    show(...l.map(p => h('button', { class: 'res', onclick: () => go(p) }, h('b', {}, p.label), p.sub ? ` — ${p.sub}` : '')), ...(l.length ? [] : [h('div', { class: 'small' }, 'Aucun résultat.')]),
      ...(error ? [h('div', { class: 'small muted' }, 'Sans accès à Internet : seules les villes sont proposées.')] : []));
  };
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
  q.addEventListener('input', () => { if (!q.value.trim()) { token++; show(); unpin(); } });
  return { q, results };
}
function placeItems(items, lat, lon) {
  for (const it of items) setEdit(it, 'gps', { lat: round6(lat), lon: round6(lon), alt: null });
  afterEdit(items);
  toast(`Position donnée à ${plural(items.length, 'photo')}. « Noms d'après le GPS » dans Localisation complète la ville.`, 'ok');
}
function setMapMode(m) {
  fmapMode = m;
  const box = $('#mapview'); if (!box) return;
  $$('.mvbar [data-k=zone], .mvbar [data-k=place]', box).forEach(b => b.classList.toggle('on', b.dataset.k === m));
  if (fmap) { if (m === 'zone') fmap.dragging.disable(); else fmap.dragging.enable(); }
  $('#fmap', box).classList.toggle('picking', !!m);
  const hint = $('.mvhint', box);
  const n = state.selected.size;
  hint.textContent = m === 'zone' ? 'Tracez un rectangle sur la carte (Ctrl : ajouter à la sélection). Échap pour annuler.'
    : m === 'place' ? (n ? `Touchez la carte à l'endroit où placer ${n > 1 ? `les ${n} photos sélectionnées` : 'la photo sélectionnée'}. Échap pour annuler.` : 'Sélectionnez d\'abord des photos (dans la bande du bas ou sur la carte).') : '';
  hint.classList.toggle('hidden', !m);
}
function refreshFolderMap() {
  const box = $('#mapview'); if (!box || state.view !== 'map') return;
  if (!$('#fmap', box)) return renderFolderMap();
  const list = visibleItems();
  const placed = list.filter(it => cur(it, 'gps')), loose = list.filter(it => it.meta && !cur(it, 'gps'));
  $('.mvinfo', box).textContent = `${plural(placed.length, 'photo')} sur la carte · ${loose.length} sans position`;
  if (fmap) {
    fmapCenter();
    if (!fmapFitted && $('#fmap', box).clientWidth) {
      fitPoints(fmap, gpsPoints(placed));
      fmapFitted = true;
    }
    fmapPins.draw(placed, (it) => { const on = state.selected.has(it.id); return { radius: on ? 9 : 7, color: on ? '#c2410c' : '#1d4ed8', weight: 2, fillOpacity: on ? 0.85 : 0.6 }; });
  }
  const strip = $('.mvstrip', box);
  strip.textContent = '';
  strip.classList.toggle('hidden', !loose.length);
  if (loose.length) {
    strip.append(h('div', { class: 'mvlbl small' }, isMobile() ? 'Sans position : touchez des photos, puis « Placer la sélection »' : 'Sans position : glissez une photo sur la carte (avec la sélection si elle en fait partie)'));
    const row = h('div', { class: 'mvthumbs' });
    for (const it of loose.slice(0, 300)) {
      const t = h('div', { class: 'mt' + (state.selected.has(it.id) ? ' sel' : ''), draggable: 'true', title: it.name, 'data-id': it.id },
        it.thumbUrl ? h('img', { src: it.thumbUrl, alt: '' }) : h('span', { class: 'ph' }, '…'));
      t.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-photo', String(it.id)); e.dataTransfer.effectAllowed = 'copy'; });
      t.addEventListener('click', (e) => {
        if (e.ctrlKey || e.metaKey || isMobile()) toggleSel(it.id);
        else { state.selected.clear(); state.selected.add(it.id); }
        state.anchor = it.id; syncSelection();
      });
      row.append(t);
      if (!it.thumbUrl && !it.thumbState) { it.thumbState = 1; thumbQueue.push(it); pumpThumbs(); }
    }
    if (loose.length > 300) row.append(h('span', { class: 'small muted' }, `+ ${loose.length - 300}`));
    strip.append(row);
  }
  if (fmapMode === 'place') setMapMode('place');
}

// ---------------------------------------------------------------------------
// CSV export of the metadata (shown photos, or the selection)
// ---------------------------------------------------------------------------
function exportCsv() {
  const selItems = sel();
  const items = selItems.length > 1 ? visibleItems().filter(it => state.selected.has(it.id)) : visibleItems();
  if (!items.length) return toast('Aucune photo à exporter.');
  const cols = [
    ['Dossier', it => it.rel || ''], ['Fichier', it => it.name], ['Date', it => { const p = dtParts(cur(it, 'date')); return p ? cur(it, 'date').replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3') : ''; }],
    ['Fuseau horaire', it => cur(it, 'offset') || ''], ['Titre', it => cur(it, 'title') || ''], ['Légende', it => cur(it, 'desc') || ''],
    ['Note', it => Number(cur(it, 'rating')) || ''], ['Auteurs', it => (cur(it, 'author') || []).join(' ; ')], ['Droits', it => cur(it, 'rights') || ''],
    ['Mots-clés', it => keywordsOf(it).join(' ; ')], ['Personnes', it => peopleOf(it).join(' ; ')],
    ['Latitude', it => cur(it, 'gps') ? cur(it, 'gps').lat : ''], ['Longitude', it => cur(it, 'gps') ? cur(it, 'gps').lon : ''],
    ['Altitude', it => cur(it, 'gps') && cur(it, 'gps').alt != null ? cur(it, 'gps').alt : ''],
    ['Lieu', it => placeOf(it, 'sublocation')], ['Ville', it => placeOf(it, 'city')], ['Région', it => placeOf(it, 'state')],
    ['Pays', it => placeOf(it, 'country')], ['Code pays', it => placeOf(it, 'countryCode')], ['Marque', it => brandOf(it)], ['Appareil', it => camOf(it)],
    ['Largeur', it => (it.meta && it.meta.width) || ''], ['Hauteur', it => (it.meta && it.meta.height) || ''],
    ['Durée (s)', it => (it.meta && it.meta.duration) ? Math.round(it.meta.duration) : ''], ['Photo animée', it => it.meta && it.meta.motion ? 'oui' : ''],
    ['Type', it => typeOf(it)], ['Taille (octets)', it => it.size || ''],
    ['Non enregistré', it => hasEdits(it) ? 'oui' : '']];
  const cell = (v) => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [cols.map(c => c[0]).join(';'), ...items.map(it => cols.map(c => cell(it.meta ? c[1](it) : (c[0] === 'Fichier' || c[0] === 'Dossier' ? c[1](it) : ''))).join(';'))];
  const folder = (state.root ? state.root.name : 'photos').normalize('NFC').replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'photos';
  download(new Blob(['\uFEFF' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' }), `${folder} - metadonnees.csv`);
  toast(`${plural(items.length, 'photo')} exportée${items.length > 1 ? 's' : ''} en CSV${dirtyCount() ? ' (modifications en attente comprises)' : ''}.`, 'ok');
}

// ---------------------------------------------------------------------------
// Raw metadata: every tag of the file, as ExifTool lists it (read only)
// ---------------------------------------------------------------------------
const rawCache = new Map(); // `${id}|${size}|${lastModified}` → promise of { rows, warnings }
const rawUi = { dlg: null, it: null, data: null, err: null, tab: lsGet('pm.rawTab', 'EXIF'), q: '', num: false };
const RAW_ALL = '*';
function rawOf(it) {
  return (async () => {
    const f = await fileOf(it);
    const key = `${it.id}|${f.size}|${f.lastModified}`;
    if (!rawCache.has(key)) {
      const p = (async () => { await startEngines(); return et.call({ type: 'readRaw', file: f, ext: it.ext, name: it.name, modified: f.lastModified }); })();
      p.catch(() => rawCache.delete(key));
      rawCache.set(key, p);
    }
    return rawCache.get(key);
  })();
}
function rawTarget() {
  if (state.view === 'big') return viewerItem();
  const items = sel();
  return items.length === 1 ? items[0] : null;
}
function openRaw(it) {
  it = it || rawTarget();
  if (!it) return toast('Sélectionnez une seule photo.');
  if (!rawUi.dlg) {
    const d = openSheet({ cls: 'raw', id: 'rawdlg', onClose: () => { rawUi.dlg = null; rawUi.it = null; } });
    d.addEventListener('keydown', (e) => {
      const typing = /^(input|textarea|select)$/i.test(e.target.tagName || '');
      if (!typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); rawStep(e.key === 'ArrowLeft' ? -1 : 1); }
    });
    rawUi.dlg = d; d.showModal();
  }
  loadRaw(it);
}
function loadRaw(it) {
  rawUi.it = it; rawUi.data = null; rawUi.err = null;
  renderRaw();
  rawOf(it).then(r => { if (rawUi.it === it) { rawUi.data = r; renderRaw(); } })
    .catch(e => { if (rawUi.it === it) { rawUi.err = e.message || String(e); renderRaw(); } });
}
// Previous / next photo, as the arrows of the large view or of the grid would do (the selection follows).
function rawList() {
  if (state.view === 'big' && state.selected.size > 1) return visibleItems().filter(x => state.selected.has(x.id));
  return visibleItems();
}
function rawStep(d) {
  const list = rawList(), i = list.indexOf(rawUi.it) + d;
  if (!list[i]) return;
  photoStep(d);
  loadRaw(list[i]);
}
function rawRowsShown() {
  const rows = rawUi.data ? rawUi.data.rows : [];
  const q = rawUi.q.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter(r => [r.tag, r.desc, r.val, r.num, r.g1].some(x => x && x.toLowerCase().includes(q)));
}
// Tabs of the groups the file holds; while searching, only those with matches, plus the open tab (0 matches)
// so the view does not jump.
function rawTabsOf(rows) {
  const tabs = rawTabs(rows);
  const keep = rawUi.q.trim() && rawUi.tab !== RAW_ALL && !tabs.some(t => t.g0 === rawUi.tab) && rawUi.data.rows.some(r => r.g0 === rawUi.tab);
  if (!keep) return tabs;
  return rawTabs([...rows, { g0: rawUi.tab, ghost: true }]).map(t => ({ g0: t.g0, rows: t.rows.filter(r => !r.ghost) }));
}
function rawMark(text) {
  const q = rawUi.q.trim();
  if (!q || !text) return text;
  const lo = text.toLowerCase(), ql = q.toLowerCase(), out = [];
  let at = 0, i;
  while ((i = lo.indexOf(ql, at)) >= 0) { out.push(text.slice(at, i), h('mark', {}, text.slice(i, i + q.length))); at = i + q.length; }
  out.push(text.slice(at));
  return out;
}
function rawText(rows) {
  return rows.map(r => `[${r.g0}${r.g1 !== r.g0 ? ':' + r.g1 : ''}] ${r.tag} : ${rawUi.num && r.num ? r.num : r.val}`).join('\n');
}
function renderRaw() {
  const d = rawUi.dlg; if (!d) return;
  const it = rawUi.it;
  const list = rawList(), idx = list.indexOf(it);
  d.textContent = '';
  d.append(h('div', { class: 'rawhead' },
    h('div', { class: 'sheethead grow' }, 'Détail', h('small', { class: 'rawname' }, it ? it.name : '')),
    h('button', { class: 'more', title: 'Photo précédente (←)', disabled: idx <= 0, onclick: () => rawStep(-1) }, '‹'),
    h('button', { class: 'more', title: 'Photo suivante (→)', disabled: idx < 0 || idx >= list.length - 1, onclick: () => rawStep(1) }, '›'),
    h('button', { class: 'more', title: 'Fermer (Échap)', onclick: () => d.close() }, icon('close'))));
  if (it && hasEdits(it)) d.append(h('div', { class: 'warn rawnote' }, `Valeurs actuellement dans le fichier : les modifications en attente n'y seront écrites ${isDirty(it) ? 'qu\'avec « Enregistrer »' : 'que cette nuit'}.`));
  const search = h('input', { type: 'search', class: 'grow', value: rawUi.q, placeholder: 'Chercher', 'aria-label': 'Chercher dans les métadonnées' });
  search.addEventListener('input', () => {
    const was = rawUi.q.trim();
    rawUi.q = search.value;
    if (!was && rawUi.q.trim()) rawUi.tab = RAW_ALL; // a search looks in every tab at once
    renderRawBody();
  });
  const num = h('input', { type: 'checkbox', checked: rawUi.num, onchange: (e) => { rawUi.num = e.target.checked; renderRawBody(); } });
  d.append(h('div', { class: 'rawtools' }, search,
    h('label', { class: 'rawnum', title: 'Valeurs numériques, sans conversion (comme exiftool -n)' }, num, 'Valeurs numériques'),
    h('button', { class: 'ghost small', title: 'Copier les lignes affichées', onclick: () => { const rows = rawVisible(); if (rows.length) copyText(rawText(rows), 'Texte'); } }, icon('copy'), 'Copier')));
  d.append(h('div', { class: 'rawtabs', role: 'tablist' }), h('div', { class: 'rawlist' }));
  renderRawBody();
}
function rawVisible() {
  const rows = rawRowsShown();
  return rawUi.tab === RAW_ALL ? rawTabs(rows).flatMap(t => t.rows) : rows.filter(r => r.g0 === rawUi.tab);
}
function renderRawBody() {
  const d = rawUi.dlg; if (!d) return;
  const tabsEl = $('.rawtabs', d), listEl = $('.rawlist', d);
  const scrollX = tabsEl.scrollLeft; // choosing a tab keeps the strip where it is
  tabsEl.textContent = ''; listEl.textContent = ''; listEl.scrollTop = 0;
  if (rawUi.err) { listEl.append(h('div', { class: 'rawempty' }, 'Lecture impossible : ' + rawUi.err)); return; }
  if (!rawUi.data) { listEl.append(h('div', { class: 'rawempty' }, 'Lecture des métadonnées…')); return; }
  const shown = rawRowsShown(), tabs = rawTabsOf(shown);
  if (rawUi.tab !== RAW_ALL && !tabs.some(t => t.g0 === rawUi.tab)) {
    const fileTabs = rawTabs(rawUi.data.rows);
    rawUi.tab = fileTabs.length ? fileTabs[0].g0 : RAW_ALL;
  }
  const tabBtn = (key, label, n) => h('button', { role: 'tab', class: (rawUi.tab === key ? 'on' : '') + (n ? '' : ' empty'), 'data-tab': key, 'aria-selected': String(rawUi.tab === key),
    onclick: () => { rawUi.tab = key; if (key !== RAW_ALL) lsSet('pm.rawTab', key); renderRawBody(); } }, label, h('span', { class: 'n' }, String(n)));
  tabsEl.append(tabBtn(RAW_ALL, 'Tout', shown.length), ...tabs.map(t => tabBtn(t.g0, t.g0, t.rows.length)));
  tabsEl.scrollLeft = scrollX;
  const on = $('button.on', tabsEl);
  if (on && (on.offsetLeft < tabsEl.scrollLeft || on.offsetLeft + on.offsetWidth > tabsEl.scrollLeft + tabsEl.clientWidth))
    on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const rows = rawVisible();
  if (!rows.length) {
    listEl.append(h('div', { class: 'rawempty' }, rawUi.q.trim() ? `Rien ne correspond à « ${rawUi.q.trim()} »${rawUi.tab === RAW_ALL ? '' : ' dans cet onglet'}.` : `Aucune donnée ${rawUi.tab} dans ce fichier.`));
    return;
  }
  // One card per group (IFD0, ExifIFD, GPS, XMP-dc…), in ExifTool's order.
  const groups = new Map();
  for (const r of rows) {
    const k = r.g0 + ':' + r.g1;
    if (!groups.has(k)) groups.set(k, { g0: r.g0, g1: r.g1, rows: [] });
    groups.get(k).rows.push(r);
  }
  for (const g of groups.values()) {
    const title = rawUi.tab === RAW_ALL && g.g1 !== g.g0 ? `${g.g0} · ${g.g1}` : g.g1;
    listEl.append(h('div', { class: 'rawgrp' }, h('h4', {}, title, h('span', { class: 'n' }, String(g.rows.length))),
      ...g.rows.map(r => {
        const v = rawUi.num && r.num ? r.num : r.val;
        return h('div', { class: 'rawrow' },
          h('div', { class: 'k' }, h('span', { class: 'd' }, rawMark(r.desc || r.tag)), r.desc && r.desc.replace(/\W/g, '') !== r.tag ? h('code', {}, rawMark(r.tag)) : null),
          h('div', { class: 'v' }, rawMark(v), !rawUi.num && r.num ? h('span', { class: 'num', title: 'Valeur numérique' }, rawMark(r.num)) : null));
      })));
  }
}

// ---------------------------------------------------------------------------
// Simple view: the editable data of one photo on one screen (pending edits included, marked ●)
// ---------------------------------------------------------------------------
const simpleUi = { dlg: null, it: null };
function simpleList() {
  return state.selected.size > 1 ? visibleItems().filter(x => state.selected.has(x.id)) : visibleItems();
}
function openSimple(it) {
  it = it || (state.view === 'big' ? viewerItem() : sel()[0]);
  if (!it) return toast('Sélectionnez une photo.');
  if (!simpleUi.dlg) {
    const d = openSheet({ cls: 'raw simple', id: 'simpledlg', onClose: () => { simpleUi.dlg = null; simpleUi.it = null; } });
    d.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); simpleStep(e.key === 'ArrowLeft' ? -1 : 1); }
    });
    simpleUi.dlg = d; d.showModal();
  }
  simpleUi.it = it; renderSimple();
}
function simpleStep(d) {
  const list = simpleList(), i = list.indexOf(simpleUi.it) + d;
  if (!list[i]) return;
  // One photo selected: the selection follows, as with the arrows of the grid or the large view.
  if (state.selected.size <= 1) photoStep(d);
  simpleUi.it = list[i]; renderSimple();
}
function simpleRows(it) {
  const pend = (f) => Object.prototype.hasOwnProperty.call(it.edits, f);
  const plan = it.rename != null ? plannedNames().get(it.id) : null;
  const g = cur(it, 'gps'), off = cur(it, 'offset'), offMin = off ? offsetToMin(normOffset(off)) : null, r = Number(cur(it, 'rating')) || 0;
  const type = RULE_FIELDS.type.get(it) + (it.meta && it.meta.duration ? ' · ' + fmtDuration(it.meta.duration) : '');
  return [
    ['Fichier', plan && plan !== it.name ? `${it.name} → ${plan}` : it.name, it.rename != null],
    ['Dossier', it.rel || rootName()],
    ['Date et heure', cur(it, 'date') ? fmtDate(cur(it, 'date')) : '', pend('date')],
    ['Fuseau horaire', offMin != null ? fmtOff(offMin) : (off || ''), pend('offset')],
    ['Marque', brandOf(it)],
    ['Appareil', camOf(it)],
    ['Type', type, pend('motion')],
    ['Taille', fmtSize(it.size)],
    ['Dimensions', it.meta && it.meta.width ? `${it.meta.width} × ${it.meta.height}` : ''],
    ['Note', r ? '★'.repeat(r) + '☆'.repeat(5 - r) : '', pend('rating')],
    ['Titre', cur(it, 'title') || '', pend('title')],
    ['Légende', cur(it, 'desc') || '', pend('desc')],
    ['Auteur', (cur(it, 'author') || []).join(' ; '), pend('author')],
    ['Copyright', cur(it, 'rights') || '', pend('rights')],
    ['Mots-clés', keywordsOf(it).map(t => t.split('/').join(' › ')), pend('tags')],
    ['Personnes', peopleOf(it), pend('faces')],
    ['Lieu', placeOf(it, 'sublocation'), pend('place')],
    ['Ville', placeOf(it, 'city'), pend('place')],
    ['Région', placeOf(it, 'state'), pend('place')],
    ['Pays', [placeOf(it, 'country'), placeOf(it, 'countryCode')].filter(Boolean).join(' · '), pend('place')],
    ['Position GPS', g ? `${g.lat}, ${g.lon}${g.alt != null ? ` · ${g.alt} m` : ''}` : '', pend('gps')],
  ];
}
const SIMPLE_ROWS = ['Fichier', 'Dossier', 'Date et heure', 'Fuseau horaire', 'Marque', 'Appareil', 'Type', 'Taille', 'Dimensions', 'Note', 'Titre', 'Légende',
  'Auteur', 'Copyright', 'Mots-clés', 'Personnes', 'Lieu', 'Ville', 'Région', 'Pays', 'Position GPS'];
// Simple-view row -> panel section that edits it (rows without one are not editable).
const SIMPLE_EDIT = { 'Fichier': 'Renommer', 'Date et heure': 'Date et heure de prise de vue', 'Fuseau horaire': 'Fuseau horaire',
  'Type': 'Photo animée', 'Note': 'Titre et légende', 'Titre': 'Titre et légende', 'Légende': 'Titre et légende',
  'Auteur': 'Auteur et droits', 'Copyright': 'Auteur et droits', 'Mots-clés': 'Mots-clés', 'Personnes': 'Personnes',
  'Lieu': 'Localisation', 'Ville': 'Localisation', 'Région': 'Localisation', 'Pays': 'Localisation', 'Position GPS': 'Localisation' };
function simpleEditOf(it, label) {
  const t = SIMPLE_EDIT[label];
  if (!t || !it.meta || (isMts(it) && t !== 'Renommer')) return null;
  if (t === 'Photo animée' && (isVideo(it) || !it.meta.motion)) return null;
  if (t === 'Personnes' && isVideo(it)) return null;
  return t;
}
function renderSimple() {
  const d = simpleUi.dlg; if (!d) return;
  const it = simpleUi.it, list = simpleList(), idx = list.indexOf(it);
  const order = userOrder('simple');
  const rows = it.meta ? simpleRows(it).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])) : [];
  const text = rows.map(([k, v]) => `${k} : ${Array.isArray(v) ? v.join(' ; ') : v}`).join('\n');
  d.replaceChildren(
    h('div', { class: 'rawhead' },
      h('div', { class: 'sheethead grow' }, 'Simple', h('small', { class: 'rawname' }, idx >= 0 ? `${idx + 1} / ${list.length}` : '')),
      h('button', { class: 'more', title: 'Copier toutes les données (à coller sur d\'autres photos)', onclick: () => { copyMeta(it); if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {}); } }, icon('copy')),
      h('button', { class: 'more', title: 'Photo précédente (←)', disabled: idx <= 0, onclick: () => simpleStep(-1) }, '‹'),
      h('button', { class: 'more', title: 'Photo suivante (→)', disabled: idx < 0 || idx >= list.length - 1, onclick: () => simpleStep(1) }, '›'),
      h('button', { class: 'more', title: 'Fermer (Échap)', onclick: () => d.close() }, icon('close'))),
    h('div', { class: 'rawlist simplelist' }, !it.meta ? h('div', { class: 'rawempty' }, 'Lecture des métadonnées…')
      : h('div', { class: 'rawgrp' }, ...rows.map(([k, v, dirty]) => h('div', { class: 'rawrow' + (dirty ? ' dirty' : '') + (simpleEditOf(it, k) ? ' edit' : ''),
        'data-row': k, ...(simpleEditOf(it, k) ? { role: 'button', tabindex: '0', title: 'Modifier',
          onclick: () => openRowEdit(it, simpleEditOf(it, k)),
          onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRowEdit(it, simpleEditOf(it, k)); } } } : {}) },
        h('div', { class: 'k' }, h('span', { class: 'd' }, k), dirty ? h('span', { class: 'pend', title: 'Modifié, pas encore enregistré' }, ' ●') : null),
        h('div', { class: 'v' + ((Array.isArray(v) ? v.length : v) ? '' : ' none') },
          Array.isArray(v) ? (v.length ? h('div', { class: 'chips' }, ...v.map(x => h('span', { class: 'chip' }, x))) : '—') : (v || '—')))))));
}

// Edit window opened from a row of the simple view: the panel section of that row, for that photo only.
// While it is open, renderPanel() refreshes it instead of the panel (the map and face tools live here).
const editUi = { dlg: null, items: [], title: null };
const editHost = () => editUi.dlg || $('#panel');
function dropMap() { if (map) { map.remove(); map = null; tempMarker = null; } }
// One section for one photo, or for several (an array)
function openRowEdit(it, title) {
  const items = [].concat(it || []); if (!items.length || !title) return;
  const d = openSheet({ cls: 'rowedit', id: 'editdlg', onClose: () => {
    dropMap(); editUi.dlg = null; editUi.items = []; faceUi.draw = false;
    renderPanel(); renderSimple(); renderCheck();
  } });
  Object.assign(editUi, { dlg: d, items, title });
  renderRowEdit(); d.showModal();
}
function renderRowEdit() {
  const d = editUi.dlg, items = editUi.items, it = items[0]; if (!d) return;
  const keep = d.scrollTop;
  dropMap();
  const sec = buildSection(editUi.title, items);
  if (!sec) { d.close(); return; }
  sec.classList.remove('closed');
  const pv = editUi.title === 'Personnes' ? h('div', { class: 'preview' }, picFrame(it, $('.preview .pimg', d))) : null;
  d.replaceChildren(...[sheetHead(editUi.title, filesLabel(items)), pv, sec].filter(Boolean),
    closeRow(d));
  d.scrollTop = keep;
  renderSimple();
}

// ---------------------------------------------------------------------------
// Keyboard shortcuts
// ---------------------------------------------------------------------------
let lastTags = []; // keywords added last, for R
const SHORTCUTS = [
  ['1 … 5', 'Note de 1 à 5 étoiles sur la sélection'], ['0', 'Retirer la note'],
  ['← →', 'Photo précédente / suivante (ou faire glisser la photo)'], ['Entrée', 'Grande photo'], ['Échap', 'Revenir aux vignettes, ou tout désélectionner'],
  ['K', 'Aller au champ des mots-clés'], ['L', 'Choisir des mots-clés dans la liste'], ['R', 'Ajouter de nouveau le dernier mot-clé ajouté'], ['M', 'Carte du dossier'], ['I', 'Détail de la photo (EXIF, IPTC, XMP…)'], ['V', 'Simple : toutes les données modifiables de la photo'],
  ['Ctrl+Maj+C', 'Copier les métadonnées de la photo'], ['Ctrl+Maj+V', 'Coller les métadonnées sur la sélection'],
  ['Ctrl+A', 'Tout sélectionner'], ['Ctrl+S', 'Enregistrer'], ['Ctrl+Z', 'Annuler le dernier enregistrement'], ['?', 'Cette liste']];
function openShortcuts() {
  const d = openSheet({ id: 'keysdlg' });
  d.append(sheetHead('Raccourcis clavier', 'Quand le curseur n\'est pas dans un champ de saisie'),
    h('div', { class: 'sheetsec' }, h('ul', { class: 'flat keys' }, ...SHORTCUTS.map(([k, t]) => h('li', {}, h('kbd', {}, k), h('span', { class: 'grow' }, t))))),
    closeRow(d));
  d.showModal();
}
function setRating(items, r) {
  items = items.filter(it => it.meta); if (!items.length) return;
  for (const it of items) setEdit(it, 'rating', r);
  afterEdit(items);
  toast(r ? `Note ${'★'.repeat(r)}${'☆'.repeat(5 - r)} sur ${plural(items.length, 'photo')}` : `Note retirée sur ${plural(items.length, 'photo')}`);
}
function stepTo(it) {
  state.selected.clear(); state.selected.add(it.id); state.anchor = it.id;
  stepped = true; try { syncSelection(); } finally { stepped = false; }
}
// Moves the selection to the previous / next photo of the grid.
function gridStep(d) {
  const list = visibleItems(); if (!list.length) return;
  const curIt = state.selected.size === 1 ? sel()[0] : state.anchor != null ? state.byId.get(state.anchor) : null;
  let i = curIt ? list.indexOf(curIt) : -1;
  i = i < 0 ? (d > 0 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, i + d));
  if (list[i] === curIt && state.selected.has(curIt.id)) return; // first / last photo
  state.anchorPos = null; stepTo(list[i]);
  // Phone, edit view: the grid is hidden, it goes to the photo when it comes back (setMobileTab)
  if (isMobile() && !isWide() && editOpen()) gridBehind = true; else showCard();
}
let gridBehind = false;
function showCard() {
  gridBehind = false;
  const card = state.view === 'grid' && state.anchor != null && cardOf(state.anchor);
  if (card) card.scrollIntoView({ block: 'nearest' });
}
// Previous / next photo, in the view shown
function photoStep(d) { if (state.view === 'big') viewerStep(d); else gridStep(d); }
function focusKeywords() {
  if (!state.selected.size) return toast('Sélectionnez d\'abord des photos.');
  const sec = showSection('Mots-clés'), inp = sec && $('input', sec);
  if (inp) inp.focus();
}
// Returns true when the key was handled.
function onShortcut(e) {
  const k = e.key;
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && k.toLowerCase() === 'c') { const s = sel(); if (s.length === 1) copyMeta(s[0]); else toast('Sélectionnez une seule photo à copier.'); return true; }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && k.toLowerCase() === 'v') { pasteMeta(sel()); return true; }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && k.toLowerCase() === 'z') { undoLast(); return true; }
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (/^[0-5]$/.test(k)) { if (!state.selected.size) return false; setRating(sel(), Number(k)); return true; }
  if (k === '?') { openShortcuts(); return true; }
  const l = k.toLowerCase();
  if (l === 'k') { focusKeywords(); return true; }
  if (l === 'l') { openTagPicker(sel()); return true; }
  if (l === 'r') { if (!lastTags.length) toast('Aucun mot-clé ajouté pour l\'instant.'); else if (!state.selected.size) toast('Sélectionnez d\'abord des photos.'); else { addTags(sel(), lastTags); toast(`Mot-clé ajouté : ${lastTags.map(t => t.split('/').pop()).join(', ')}`); } return true; }
  if (l === 'm') { setView(state.view === 'map' ? 'grid' : 'map'); return true; }
  if (l === 'i') { openRaw(); return true; }
  if (l === 'v') { openSimple(); return true; }
  if (state.view !== 'big' && (k === 'ArrowLeft' || k === 'ArrowRight') && state.selected.size <= 1) {
    if (e.target.closest && e.target.closest('.leaflet-container')) return false; // the arrows move the map
    gridStep(k === 'ArrowLeft' ? -1 : 1); return true;
  }
  if (state.view === 'grid' && k === 'Enter' && !(e.target && e.target.closest && e.target.closest('button, a'))) { setView('big'); return true; }
  return false;
}

// ---------------------------------------------------------------------------
// Phone index (Android app): every photo and video of the phone, from the app's index (android/…/PhotoIndex.kt)
// ---------------------------------------------------------------------------
// The app reads the phone's photos into an index (SQLite) with their metadata under ExifTool's names; parseMeta()
// reads them here (meta.light: without what only ExifTool reads). The page asks for the rows changed since its last
// sequence number (idxRows), at start and each time the app reports that the index changed. Views: Galerie (every
// photo), Albums (one per folder), Dossiers (folder tree; folders can be checked, to see and search them together, or
// excluded from the index). A photo is read again with ExifTool (hydrate) when selected, and always before saving.
const apkIndex = () => !!(window.PhotosMetaApk && window.PhotosMetaApk.index);
const idx = (op, args) => window.PhotosMetaApk.idx(op, args);
const phone = {
  seq: 0, byMid: new Map(), pulling: false, again: false, lastPull: 0, status: null,
  view: lsGet('pm.phone.view', 'gallery'), album: lsJson('pm.phone.album', null), path: lsGet('pm.phone.path', ''),
  checked: new Set(lsJson('pm.phone.checked', [])), folders: null, excluded: [], foldersAt: 0,
};
const PHONE_VIEWS = { gallery: 'Galerie', albums: 'Albums', folders: 'Dossiers' };
const folderLabel = (rel) => rel ? rel.split('/').pop() : 'Stockage interne';

function phoneProps(r) {
  const [mid, uri, rel, name, mime, size, mtime, taken, w, hh, dur, , raw] = r;
  const meta = parseMeta(raw || {}); meta.light = !MTS_EXTS.includes(extOf(name).toLowerCase()); meta.realExt = realExtOf({ name }, raw);
  if (!meta.width && w) { meta.width = w; meta.height = hh || null; }
  if (meta.video && !meta.duration && dur) meta.duration = dur / 1000;
  const relp = String(rel || '').replace(/\/$/, '');
  const ms = mtime * 1000;
  return { mid, name, origName: name, size: size || 0, ext: extOf(name).toLowerCase(), rel: relp, dirKey: relp || '.', file: null,
    fileDate: localDt(taken || ms), fileHandle: window.PhotosMetaApk.mediaHandle({ uri, name, mime, mtime: ms, size }),
    dirHandle: null, src: { media: uri, name }, meta, thumbUrl: `/fs/thumb?u=${encodeURIComponent(uri)}&v=${mtime}`, thumbState: 2 };
}
function phoneUpsert(r) {
  const p = phoneProps(r);
  const it = phone.byMid.get(p.mid);
  if (!it) { const n = addItem(p); phone.byMid.set(p.mid, n); return n; }
  // Changed on the phone (or just saved here): pending edits are kept
  dropBig(it);
  const was = faceStampOf(it);
  const waits = it.nq && !isDirty(it);
  Object.assign(it, p); if (faceStampOf(it) !== was) it.fchk = null;
  if (waits) nqAttach(it, it.nq.e); else touch(it);
  return it;
}
function phoneRemove(mids) {
  const ids = new Set();
  for (const mid of mids) {
    const it = phone.byMid.get(mid); if (!it) continue;
    phone.byMid.delete(mid); state.byId.delete(it.id); state.selected.delete(it.id); ids.add(it.id);
  }
  if (ids.size) { state.items = state.items.filter(i => !ids.has(i.id)); touch(); }
  return ids.size;
}

// Phone mode: the photos of the whole phone (index), in the last view used.
async function phoneOpen(view) {
  if (!apkIndex()) return;
  if (!state.phone) {
    if (dirtyCount() && !await askLose('Continuer')) return;
    resetItems(null, false);
    state.phone = true; document.body.classList.add('phone');
    phone.seq = 0; phone.byMid.clear();
    $('#folder-name').textContent = '';
    if (lsGet('pm.sort', '') === '') { state.sort = 'recent'; lsSet('pm.sort', 'recent'); }
    if (lsGet('pm.group', null) == null) { facet.group = 'month'; lsSet('pm.group', 'month'); }
  }
  if (view) phoneSetView(view);
  renderGrid(); renderPanel(); updateSaveButton();
  setStatus('Lecture de l\'index…');
  phone.status = await idx('idxStatus').catch(() => null);
  await phonePull();
  setStatus(phoneCount());
  if (phone.status && phone.status.perm) idx('idxSync').catch(() => {});
  takeStored(); resumeJobs(); cutOffer().then(nqLoad);
}
function phoneSetView(v) {
  phone.view = v; lsSet('pm.phone.view', v);
  if (v !== 'albums') { phone.album = null; lsSet('pm.phone.album', 'null'); }
}
function phoneGo(change) {
  Object.assign(phone, change); state.pick = null;
  lsSet('pm.phone.view', phone.view); lsSet('pm.phone.album', JSON.stringify(phone.album)); lsSet('pm.phone.path', phone.path);
  state.selected.clear();
  const grid = $('#grid');
  renderGrid(); grid.scrollTop = 0; renderPanel();
  if (!state.saving && !faceRun.on && !job.runs.size) setStatus(phoneCount());
}
// Counts of the open place in the header
const placeCount = () => state.phone ? phoneCount() : countText(), showCount = () => setStatus(placeCount());
const phoneCount = () => (albumList() && state.items.length ? `${plural(folderDates().size, 'album')} · ` : '') + countText() + (!phone.status ? '' : !phone.status.perm ? ' · accès refusé' : phone.status.running && phone.status.total ? ` · lecture ${phone.status.done} / ${phone.status.total}` : '');

// Rows changed since phone.seq (all of them the first time), by pages.
async function phonePull() {
  if (!state.phone) return;
  if (phone.pulling) { phone.again = true; return; }
  phone.pulling = true; phone.lastPull = Date.now();
  const gen = loadGen;
  try {
    do {
      phone.again = false;
      const fresh = []; let removed = 0, more = true;
      const page = (after) => { const q = idx('idxRows', { after, limit: 2000 }); q.catch(() => {}); return q; };
      let next = page(phone.seq);
      while (more) {
        const r = await next;
        if (gen !== loadGen || !state.phone) return;
        if (r.more) next = page(Math.max(phone.seq, r.seq)); // prepared by the app while this one is taken in
        for (const row of r.rows) fresh.push(phoneUpsert(row));
        removed += phoneRemove(r.gone || []);
        phone.seq = Math.max(phone.seq, r.seq); more = r.more;
        if (more) setStatus(`Lecture de l'index… ${plural(state.items.length, 'photo')}`);
      }
      if (fresh.length || removed) phoneUpdated(fresh);
      if (nq.loose && fresh.length) nqLoad();
    } while (phone.again);
  } catch (e) { toast('Index du téléphone illisible : ' + e.message, 'error'); }
  finally { phone.pulling = false; }
}
function phoneUpdated(fresh) {
  const tags = new Set(), authors = new Set();
  for (const it of fresh) { it.meta.tags.forEach(t => tags.add(t)); it.meta.author.forEach(a => authors.add(a)); }
  for (const t of tags) if (!ruleFor(t)) addKnownTag(t, false);
  for (const a of authors) addKnownAuthor(a, false);
  learnPlaces(fresh);
  const grid = $('#grid'), y = grid.scrollTop;
  renderGrid(); grid.scrollTop = y;
  if (fresh.some(it => state.selected.has(it.id))) renderPanel();
  updateSaveButton(); setStatus(phoneCount());
  if (phone.view === 'folders') refreshFolders();
}

// Events of the app's index: progress, end of a sync (then the page asks for the changes).
function onIndexEvent(m) {
  const perm = phone.status && phone.status.perm;
  phone.status = { ...(phone.status || {}), ...m };
  if (!state.phone) return;
  if ('perm' in m && m.perm !== perm) renderGrid();
  if (!m.running || Date.now() - phone.lastPull > 5000) phonePull();
  else setStatus(phoneCount());
}

// The photos of the current view (before search, filters and sorting).
function phoneScope() {
  const sub = state.recursive;
  const inDir = (rel, d) => d === '' ? (sub || rel === '') : (rel === d || (sub && rel.startsWith(d + '/')));
  switch (phone.view) {
    case 'albums': return phone.album == null ? [] : state.items.filter(it => inDir(it.rel, phone.album));
    case 'folders': return state.items.filter(it => inDir(it.rel, phone.path));
    case 'checked': {
      const dirs = [...phone.checked];
      return state.items.filter(it => dirs.some(d => it.rel === d || d === '' || it.rel.startsWith(d + '/')));
    }
    default: return state.items;
  }
}

// Top of the grid in phone mode: title of an album or of checked folders, folder path and sub-folders,
// (the list of albums is drawAlbums()).
function phoneGridTop(grid) {
  if (phone.view === 'albums') grid.append(phoneTitle(folderLabel(phone.album), () => phoneGo({ album: null }), 'Albums', () => albumMenu(phone.album)));
  if (phone.view === 'checked') grid.append(phoneTitle(`Dossiers cochés (${phone.checked.size})`, () => phoneGo({ view: 'folders' }), 'Dossiers'));
  if (phone.view === 'folders') grid.append(folderBlock());
}
function phoneTitle(label, back, backLabel, menu) {
  return h('div', { class: 'ptitle' }, h('button', { class: 'ghost', title: 'Retour', onclick: back }, icon('back'), h('span', {}, backLabel)),
    h('span', { class: 't' }, label), h('span', { class: 'gn' }, String(phoneScope().length)), menu ? moreBtn('Options du dossier', menu) : null);
}
function phoneEmpty() {
  const st = phone.status;
  if (st && !st.perm) return emptyBox(icon('photos', 'hero'), 'Accès aux photos refusé',
    h('button', { onclick: () => idx('askPerm').catch(() => {}) }, 'Autoriser'),
    h('button', { class: 'ghost', onclick: () => idx('appSettings').catch(() => {}) }, 'Réglages de l\'application'));
  return emptyBox(icon('photos', 'hero'), st && st.running ? 'Lecture des photos du téléphone…' : 'Aucune photo');
}
function phoneEmptyFolder() {
  return subFolders(phone.path).length ? document.createTextNode('') : emptyBox(null, 'Aucune photo');
}
// Nothing to say when a folder has only sub-folders.
const phoneQuietEmpty = () => phone.view === 'folders' && !state.filter && !facetFiltering();

// « déc. 2026 », « oct. – déc. 2026 », « 2019 – 2026 »
const MONTH_SHORT = Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(new Date(2020, i, 1)));
function periodText(a, b) {
  const p = dtParts(a), q = dtParts(b); if (!p || !q) return '';
  const m = (x) => MONTH_SHORT[x[1] - 1];
  return p[0] !== q[0] ? `${p[0]} – ${q[0]}` : p[1] !== q[1] ? `${m(p)} – ${m(q)} ${q[0]}` : `${m(q)} ${q[0]}`;
}
const albumDay = (d) => { const p = dtParts(d); return p ? `${p[2]} ${MONTH_SHORT[p[1] - 1]} ${p[0]}` : ''; };
// Albums: one per folder holding photos that pass the filters, with the latest of them as cover; grouped by day, month or
// year of that photo, sorted, drawn by the list engine of the photos. Settings: pm.alb.group / sort / caps.
const albumList = () => !!(state.phone && !state.pick && phone.view === 'albums' && phone.album == null);
const ALB_GROUPS = { day: 'Jour', month: 'Mois', year: 'Année' };
const ALB_CAPS = { n: 'Nombre', dates: 'Dates', size: 'Taille', folder: 'Dossier' };
const alb = { group: ALB_GROUPS[lsGet('pm.alb.group', '')] ? lsGet('pm.alb.group', '') : '', sort: SORTS.includes(lsGet('pm.alb.sort', '')) ? lsGet('pm.alb.sort', '') : 'recent',
  caps: lsJson('pm.alb.caps', ['n', 'dates']), dates: lsJson('pm.alb.dates', {}), folded: new Set(), memo: null };
// Date chosen for an album (pm.alb.dates: folder → YYYY-MM-DD, in the phone's file like every setting): it takes the place of
// those of its photos to show, sort, group and search it. day = '': back to the photos.
function setAlbumDate(rel, day) {
  if (day) alb.dates[rel] = day; else delete alb.dates[rel];
  albumDatesKept();
  if (albumList()) phoneStay({}); else toast(day ? `Date de l'album : ${albumDay(day.replace(/-/g, ':') + ' 00:00:00')}` : 'Date des photos reprise', 'ok');
}
function albumDatesKept() { lsSet('pm.alb.dates', JSON.stringify(alb.dates)); alb.memo = null; }
async function askAlbumDate(rel) {
  const r = await askText('Date de l\'album', { sub: folderLabel(rel), type: 'date', value: alb.dates[rel] || (folderDates().get(rel) || '').slice(0, 10).replace(/:/g, '-'), label: 'Appliquer' });
  if (r) setAlbumDate(rel, r.v);
}
// Folders renamed, moved or merged: the date follows (the one of the folder merged into wins)
function albumDatesFollow(re) {
  const l = Object.entries(alb.dates).filter(([rel]) => re(rel) !== rel); if (!l.length) return;
  for (const [rel] of l) delete alb.dates[rel];
  for (const [rel, day] of l) if (!alb.dates[re(rel)]) alb.dates[re(rel)] = day;
  albumDatesKept();
}
const albumMenu = (rel) => folderMenu(rel, isExcluded(rel), [{ label: 'Modifier la date', icon: 'calendar', run: () => askAlbumDate(rel) },
  alb.dates[rel] ? { label: 'Reprendre la date des photos', icon: 'undo', run: () => setAlbumDate(rel, '') } : null]);
const albKey = (g) => alb.group + '\u0001' + g.key;
// → { list, groups (null: not grouped), photos (number), all (number of albums before search and filters) }
function albumData() {
  const k = JSON.stringify([dataVer, state.filter, [...facet.missing], facet.any, facet.has, facet.rules, alb.group, alb.sort, peopleRoot()]);
  if (alb.memo && alb.memo.k === k && alb.memo.items === state.items) return alb.memo.v;
  const by = new Map(), q = fold(state.filter.trim()), words = q.split(/\s+/).filter(Boolean), filt = facetFiltering();
  for (const it of state.items) {
    if (filt && !facetMatch(it)) continue;
    let a = by.get(it.rel);
    if (!a) by.set(it.rel, a = { album: true, id: 'al:' + it.rel, rel: it.rel, name: folderLabel(it.rel), n: 0, size: 0, cover: it, last: '', first: '', days: new Set() });
    a.n++; a.size += it.size || 0;
    const d = dateKey(it); if (!d) continue;
    if (d > a.last) { a.last = d; a.cover = it; }
    if (!a.first || d < a.first) a.first = d;
    if (q) a.days.add(d.slice(0, 10));
  }
  for (const a of by.values()) {
    const day = alb.dates[a.rel]; if (!day) continue;
    a.day = day.replace(/-/g, ':'); a.first = a.last = a.day + ' 00:00:00'; a.days.add(a.day);
  }
  // Search: name or path, or a day of its photos (« déc 2026 », « 25/12 », « 2019 »)
  const hit = (a) => fold(a.name).includes(q) || fold(a.rel).includes(q) || [...a.days].some(d => { const t = fold(dayWords(d)); return words.every(w => t.includes(w)); });
  const list = [...by.values()].filter(a => !q || hit(a)), f = sortField(alb.sort), s = sortIsDesc(alb.sort) ? -1 : 1;
  const name = (a, b) => NAME_ORDER.compare(a.name, b.name);
  list.sort((a, b) => f === 'name' ? s * name(a, b) : f === 'size' ? s * (a.size - b.size) || name(a, b)
    : !a.last || !b.last ? (a.last ? -1 : b.last ? 1 : name(a, b)) : s * PLAIN_ORDER.compare(a.last, b.last) || name(a, b));
  let groups = null;
  if (alb.group) {
    const m = new Map(), len = { day: 10, month: 7, year: 4 }[alb.group];
    for (const a of list) {
      const p = dtParts(a.last), key = p ? a.last.slice(0, len) : '';
      if (!m.has(key)) m.set(key, { key, none: !p, items: [], label: !p ? 'Sans date' : alb.group === 'day' ? dayLabel(p[0], p[1], p[2]) : alb.group === 'month' ? monthLabel(p[0], p[1]) : String(p[0]) });
      m.get(key).items.push(a);
    }
    groups = [...m.values()].sort((a, b) => !a.key - !b.key || s * PLAIN_ORDER.compare(a.key, b.key));
  }
  const v = { list, groups, photos: list.reduce((n, a) => n + a.n, 0) };
  alb.memo = { k, items: state.items, v };
  return v;
}
function drawAlbums(grid, keepY) {
  const { list, groups } = albumData();
  if (!state.items.length) { grid.append(phoneEmpty()); return; }
  if (!list.length) { grid.append(emptyBox(icon('search', 'hero'), 'Aucun album ne correspond.')); return; }
  // Opening an album leaves the album search (it would filter the photos); the filters stay
  const open = (a) => { if (state.filter || searchOpen) { state.filter = ''; $('#filter').value = ''; searchOpen = false; } phoneGo({ album: a.rel }); };
  const info = { n: a => plural(a.n, 'élément'), dates: a => a.day ? albumDay(a.last) : periodText(a.first, a.last), size: a => fmtSize(a.size), folder: a => a.rel };
  const card = (a) => withMenu(h('div', { class: 'card album', tabindex: 0, role: 'button', title: a.rel || folderLabel(''), onclick: () => open(a),
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); open(a); } } },
    h('div', { class: 'thumb' }, h('img', { src: a.cover.thumbUrl, alt: '', loading: 'lazy' })),
    h('div', { class: 'cap' }, h('div', { class: 'an' }, a.name),
      h('div', { class: 'ac' }, ...Object.keys(ALB_CAPS).filter(k => alb.caps.includes(k)).map(k => info[k](a)).filter(Boolean).map(t => h('span', {}, t))))), a.rel ? () => albumMenu(a.rel) : null);
  if (groups) listGroups(gridList, groups, { folded: alb.folded, fkey: albKey, icon: 'calendar', isSel: () => false, card, redraw: renderGrid });
  else for (const a of list) listCard(gridList, a, card);
  listFinish(gridList, keepY);
}
const albumFoldAll = () => { const { groups } = albumData(); return groups ? foldAllBtn(groups.map(albKey), alb.folded, () => { $('#grid').scrollTop = 0; renderGrid(); }) : null; };
function openAlbumGroups() {
  const d = groupDialog = openSheet({ id: 'groupdlg', onClose: () => { if (groupDialog === d) groupDialog = null; } });
  const put = (k, v) => { alb[k] = v; lsSet('pm.alb.' + k, v); alb.folded.clear(); renderGrid(); draw(); };
  const draw = () => d.replaceChildren(...groupSheetBody({ count: `${plural(albumData().list.length, 'album')} · date choisie, sinon photo la plus récente`, groups: Object.entries(ALB_GROUPS), group: alb.group,
    onGroup: (k) => put('group', k), sort: alb.sort, onSort: (v) => put('sort', v), close: () => d.close() }));
  draw(); d.showModal();
}
const albumCapSec = (redraw) => capChips('Infos sous les albums', 'albcaps-chips', Object.entries(ALB_CAPS), alb.caps, (l) => {
  alb.caps = l; lsSet('pm.alb.caps', JSON.stringify(l)); renderGrid(); redraw(); });

// Dossiers: path of the folder, its sub-folders (check box: see and search them together; menu: exclude from
// the index), then its photos below (with those of its sub-folders when "Sous-dossiers" is on).
async function refreshFolders(force) {
  if (!force && phone.folders && Date.now() - phone.foldersAt < 30000) return;
  try {
    const r = await idx('idxFolders');
    phone.folders = new Map((r.folders || []).map(([rel, n]) => [String(rel).replace(/\/$/, ''), n]));
    phone.excluded = (r.excluded || []).map(e => String(e).replace(/\/$/, ''));
    phone.foldersAt = Date.now();
  } catch (e) { phone.folders = phone.folders || new Map(); }
  if (state.phone && phone.view === 'folders') { const blk = $('#grid .pfolders'); if (blk) blk.replaceWith(folderBlock()); }
}
// Latest photo date of each folder of the index
let folderDatesMemo = null;
function folderDates() {
  if (!folderDatesMemo || folderDatesMemo.v !== dataVer) {
    const m = new Map();
    for (const it of state.items) { const d = dateKey(it); if (!(m.get(it.rel) >= d)) m.set(it.rel, d); }
    folderDatesMemo = { v: dataVer, m };
  }
  return folderDatesMemo.m;
}
function subFolders(path) {
  const kids = new Map();
  const pre = path ? path + '/' : '';
  for (const [rel, n] of phone.folders || []) {
    if (path && !rel.startsWith(pre)) continue;
    if (!rel || rel === path) continue;
    const name = rel.slice(pre.length).split('/')[0];
    const full = pre + name;
    const k = kids.get(full) || { rel: full, name, n: 0 };
    k.n += n; kids.set(full, k);
  }
  const list = [...kids.values()].sort((a, b) => NAME_ORDER.compare(a.name, b.name));
  if (sortField(state.sort) !== 'date') return list;
  for (const [rel, d] of folderDates()) {
    if (!rel.startsWith(pre)) continue;
    const k = kids.get(pre + rel.slice(pre.length).split('/')[0]);
    if (k && !(k.last >= d)) k.last = d;
  }
  return list.sort((a, b) => byLast(a.last, b.last));
}
const isExcluded = (rel) => phone.excluded.some(e => rel === e || rel.startsWith(e + '/'));
function folderBlock() {
  if (!phone.folders) refreshFolders(true);
  const path = phone.path;
  const parts = path ? path.split('/') : [];
  const crumbs = h('div', { class: 'crumbs' }, h('button', { class: 'ghost' + (path ? '' : ' on'), onclick: () => phoneGo({ path: '' }) }, icon('folder'), 'Téléphone'),
    ...parts.map((p, i) => [icon('chevron'), h('button', { class: 'ghost' + (i === parts.length - 1 ? ' on' : ''), onclick: () => phoneGo({ path: parts.slice(0, i + 1).join('/') }) }, p)]).flat());
  // The list of sub-folders can be folded (pm.phone.fhide) to reach the photos; the breadcrumb stays.
  const subs = subFolders(path), folded = lsGet('pm.phone.fhide', '0') === '1';
  const toggle = subs.length ? h('button', { class: 'ftoggle' + (folded ? ' folded' : ''), 'aria-expanded': String(!folded),
    title: folded ? 'Afficher la liste des dossiers' : 'Masquer la liste des dossiers',
    onclick: () => { lsSet('pm.phone.fhide', folded ? '0' : '1'); blk.replaceWith(folderBlock()); } },
    icon('chevdown'), h('span', {}, plural(subs.length, 'dossier'))) : null;
  const rows = h('div', { class: 'frows' + (folded ? ' folded' : '') });
  for (const f of subs) {
    const ex = isExcluded(f.rel), on = phone.checked.has(f.rel);
    rows.append(withMenu(h('div', { class: 'frow2' + (ex ? ' excl' : '') },
      h('label', { class: 'fchk', title: 'Cocher ce dossier' }, h('input', { type: 'checkbox', checked: on, disabled: ex, onchange: (e) => {
        if (e.target.checked) phone.checked.add(f.rel); else phone.checked.delete(f.rel);
        lsSet('pm.phone.checked', JSON.stringify([...phone.checked])); renderCheckedBar(); } })),
      h('button', { class: 'fname ghost', onclick: () => phoneGo({ path: f.rel }) }, icon('folder'), h('span', { class: 't' }, f.name),
        ex ? h('span', { class: 'xchip' }, 'exclu') : null, h('span', { class: 'gn' }, String(f.n))),
      h('button', { class: 'icon', title: 'Options du dossier', onclick: () => folderMenu(f.rel, ex) }, icon('more'))), () => folderMenu(f.rel, ex)));
  }
  const blk = h('div', { class: 'pfolders' }, h('div', { class: 'fhead' }, crumbs, toggle), rows, h('div', { class: 'checkedbar hidden' }));
  if (path && isExcluded(path)) blk.append(emptyBox(null, 'Dossier exclu de l\'index',
    h('button', { onclick: () => setExcluded(phone.excluded.find(e => path === e || path.startsWith(e + '/')), false) }, 'Inclure')));
  setTimeout(renderCheckedBar, 0);
  return blk;
}
function renderCheckedBar() {
  const bar = $('#grid .checkedbar'); if (!bar) return;
  const n = phone.checked.size;
  bar.classList.toggle('hidden', !n);
  bar.replaceChildren(h('span', { class: 't' }, `${plural(n, 'dossier')} coché${n > 1 ? 's' : ''}`),
    h('button', { onclick: () => phoneGo({ view: 'checked' }) }, icon('eye'), 'Afficher'),
    h('button', { class: 'ghost', onclick: () => { phone.checked.clear(); lsSet('pm.phone.checked', '[]'); phoneGo({}); } }, 'Décocher'));
}
function folderMenu(rel, ex, more = []) {
  if (!state.phone) return actionSheet(folderLabel(rel), rel, [ // a browser cannot rename or move a folder of the computer
    { label: 'Renommer le dossier', icon: 'rename', note: 'dans l\'Explorateur', disabled: true }, { label: 'Déplacer le dossier', icon: 'move', note: 'dans l\'Explorateur', disabled: true }]);
  actionSheet(folderLabel(rel), rel, [...more,
    canRenameFolder(rel) ? { label: 'Renommer le dossier', icon: 'rename', run: () => renameFolder(rel) } : null,
    canRenameFolder(rel) && window.PhotosMetaApk.moveDir ? { label: 'Déplacer le dossier', icon: 'move', run: () => openMoveFolder(rel) } : null,
    ex ? { label: 'Inclure dans l\'index', icon: 'plus', run: () => setExcluded(phone.excluded.find(e => rel === e || rel.startsWith(e + '/')) || rel, false) }
      : { label: 'Exclure de l\'index', icon: 'close', run: () => setExcluded(rel, true) },
  ]);
}
async function setExcluded(rel, on) {
  try { await idx('idxExclude', { rel, on }); } catch (e) { toast(e.message, 'error'); return; }
  if (on) { phone.checked.delete(rel); lsSet('pm.phone.checked', JSON.stringify([...phone.checked])); }
  await refreshFolders(true);
  phoneStay({});
  phonePull();
  if (on) toast(`« ${folderLabel(rel)} » exclu de l'index`, 'ok', { label: 'Annuler', run: () => setExcluded(rel, false) });
}
// phoneGo() without leaving the place of the list, unless another folder is shown
function phoneStay(change) {
  const grid = $('#grid'), y = grid.scrollTop, at = () => JSON.stringify([phone.view, phone.album, phone.path]), was = at();
  phoneGo(change); if (at() === was) grid.scrollTop = y;
}

// Paramètres ▸ Téléphone ▸ Analyses de nuit: what is done at night, and what the last night did.
async function openNight() {
  const d = openSheet({ id: 'nightdlg' });
  const draw = () => {
    const st = phone.status || {}, last = (n, w, done, at) => `${plural(n || 0, w)} ${done}${n > 1 ? 's' : ''} · ${fmtStamp(at)}`;
    const sw = (label, note, on, onchange) => h('label', { class: 'switch' }, h('span', { class: 't' }, label, h('small', {}, note)), h('input', { type: 'checkbox', checked: on || null, onchange }));
    const pref = (k) => (e) => { lsSet(k, e.target.checked ? '1' : '0'); };
    d.replaceChildren(...[sheetHead('Analyses de nuit'), h('div', { class: 'sheetsec fsec' },
      sw('Mise à jour des photos', 'téléphone en charge', !!st.bg, (e) => { const on = e.target.checked; idx('idxBackground', { on }).then(() => { phone.status = { ...phone.status, bg: on }; }, err => toast(err.message, 'error')); }),
      sw('Analyse des visages', st.facesAt ? last(st.facesN, 'photo', 'analysée', st.facesAt) : 'avec la mise à jour', faceAutoOn(), pref('pm.faceAuto')),
      sw('Contrôle des fichiers', st.checksAt ? last(st.checksN, 'fichier', 'contrôlé', st.checksAt) : 'après les visages', checkAutoOn(), pref('pm.checkAuto')),
      sw('Préparation des doublons', st.dupsAt ? last(st.dupsN, 'photo', 'préparée', st.dupsAt) : 'après le contrôle', dupAutoOn(), pref('pm.dupAuto')),
      st.battery === false || st.notif === false ? h('div', { class: 'row wrap' },
        st.battery === false ? h('button', { class: 'ghost', id: 'btn-battery', onclick: () => idx('askBattery').catch(e => toast(e.message, 'error')) }, icon('check'), 'Autoriser toute la nuit') : null,
        st.notif === false ? h('button', { class: 'ghost', id: 'btn-notif', onclick: askNotif }, icon('check'), 'Autoriser la notification') : null) : null), closeRow(d)]);
  };
  draw(); d.showModal();
  phone.status = await idx('idxStatus').catch(() => phone.status) || phone.status;
  if (d.isConnected) draw();
}
const askNotif = () => idx('askNotif').catch(e => toast(e.message, 'error'));
// What is left to analyse on the phone, each with its button; follows what is running while the settings are open.
const PHONE_TODO = {
  faces: { label: 'Visages non analysés', count: async () => (await facePending()).length, on: () => faceRun.on, text: () => `Analyse ${faceRun.done} / ${faceRun.total}`,
    go: async () => faceScanRun(await facePending(), { bg: true }) },
  checks: { label: 'Fichiers non contrôlés', count: async () => { await checkLoad(); return checkPending(state.items).length; }, on: () => !!ck.run, text: () => ck.run.text,
    go: () => checkFiles(state.items) },
  dups: { label: 'Doublons non préparés', count: async () => { await dupLoad(); return state.items.filter(it => it.meta && !dupKnown(it)).length; }, on: () => !!(dup.prep || dup.run), text: () => (dup.prep || dup.run).text,
    go: () => dupNight(Infinity) },
};
let phoneTodoN = {}, phoneTodoTimer = 0;
function phoneTodo() {
  const box = h('div', { class: 'xlist', id: 'phone-todo' }), was = {}, going = new Set(); clearInterval(phoneTodoTimer);
  const count = async (k) => { if (!state.phone || phone.pulling) return; try { phoneTodoN[k] = await PHONE_TODO[k].count(); } catch (e) { console.warn('left', k, e); } draw(); };
  const start = async (k) => { going.add(k); draw(); try { await PHONE_TODO[k].go(); } catch (e) { toast('Analyse impossible : ' + e.message, 'error'); } finally { going.delete(k); } count(k); };
  const draw = () => box.replaceChildren(...Object.entries(PHONE_TODO).map(([k, x]) => {
    const on = x.on(), n = phoneTodoN[k];
    return h('div', { class: 'xrow', 'data-k': k }, h('span', { class: 't' }, x.label, h('small', {}, on ? x.text() : n == null ? '…' : plural(n, 'photo'))),
      on ? h('button', { class: 'ghost', 'data-k': 'stop', onclick: () => stopRun(k) }, icon('close'), 'Arrêter')
        : h('button', { class: 'ghost', 'data-k': 'go', disabled: !n || going.has(k) || null, onclick: () => start(k) }, icon('play'), 'Lancer'));
  }));
  draw(); for (const k in PHONE_TODO) count(k);
  phoneTodoTimer = setInterval(() => {
    if (!box.isConnected || !$('#moredlg').open) { clearInterval(phoneTodoTimer); return; }
    let any = false; for (const [k, x] of Object.entries(PHONE_TODO)) { const on = x.on(); if (on) any = true; else if (was[k] || (phoneTodoN[k] == null && !going.has(k))) count(k); was[k] = on; }
    if (any) draw();
  }, 1000);
  return box;
}
// Paramètres ▸ Téléphone: state of the index, night analyses, what is left to do, excluded folders, read again.
async function drawPhoneSettings() {
  const box = $('#phone-set'); box.classList.toggle('hidden', !apkIndex()); $('#row-faceauto').classList.toggle('hidden', apkIndex());
  if (!apkIndex()) return;
  const todo = phoneTodo(), file = h('div'), drawFile = async () => file.replaceChildren(...await fileBox(drawFile)); drawFile();
  const draw = () => {
    const st = phone.status || {}, close = () => $('#moredlg').close();
    box.replaceChildren(h('div', { class: 'flabel' }, 'Téléphone'),
      h('div', { class: 'small muted' }, st.running ? `Lecture ${st.done} / ${st.total}` : `${plural(st.count || 0, 'fichier')} · ${st.last ? fmtStamp(st.last) : '—'}`),
      h('button', { class: 'sheetbtn', id: 'btn-night', onclick: () => { close(); openNight(); } }, icon('moon'), 'Analyses de nuit', h('span', { class: 'note' }, st.bg ? `${[faceAutoOn(), checkAutoOn(), dupAutoOn()].filter(Boolean).length} / 3` : 'désactivées')),
      todo, file,
      h('div', { class: 'fsub' }, 'Dossiers exclus'),
      phone.excluded.length ? h('div', { class: 'xlist' }, ...phone.excluded.map(e => h('div', { class: 'xrow' }, h('span', { class: 't' }, e),
        h('button', { class: 'ghost', onclick: async () => { await setExcluded(e, false); draw(); } }, 'Inclure')))) : h('div', { class: 'small' }, 'Aucun'),
      h('div', { class: 'row wrap' },
        h('button', { class: 'ghost', onclick: () => { idx('idxSync').catch(() => {}); close(); } }, icon('sync'), 'Mettre à jour'),
        h('button', { class: 'ghost', onclick: async () => {
          if (!await askSheet('Relire toutes les photos du téléphone ?', null, { icon: 'undo', label: 'Tout relire' })) return;
          idx('idxReset').catch(e => toast(e.message, 'error')); close(); } }, icon('undo'), 'Tout relire')));
  };
  draw();
  phone.status = await idx('idxStatus').catch(() => phone.status) || phone.status;
  await refreshFolders(true);
  draw();
}

// Full metadata (ExifTool) of index photos, read when they are selected and before they are saved.
async function hydrate(items, { quiet = false, files = null, told = null } = {}) {
  const todo = items.filter(it => it.meta && it.meta.light && !it.hydrating);
  if (!todo.length) return;
  for (const it of todo) it.hydrating = true;
  try {
    await startEngines();
    for (let i = 0; i < todo.length;) {
      if (told) { if (state.saveStop) break; told(i, todo.length); }
      const chunk = []; let bytes = 0;
      while (i < todo.length && chunk.length < READ_MAX && bytes < READ_BYTES) {
        const it = todo[i++];
        try { chunk.push({ key: it.id, ext: it.ext, file: (files && files.get(it)) || await fileOf(it) }); bytes += it.fileHandle._e.size || 0; } catch (e) { it.hydrating = false; }
      }
      if (!quiet && todo.length > READ_MAX) setStatus(`Lecture des métadonnées ${i} / ${todo.length}…`);
      const res = await etCall({ type: 'read', files: chunk });
      for (const r of res) {
        const it = state.byId.get(r.key); if (!it || !r.meta) continue;
        // Same values as the index gave (the usual case): the lists drawn from all the photos stay valid
        const full = parseMeta(r.meta); full.realExt = realExtOf(it, r.meta);
        const changed = !sameMeta(it.meta, full);
        it.meta = full; it.hydrating = false; if (changed) touch(it);
        updateCard(it);
      }
      if (chunk.some(c => state.selected.has(c.key))) renderPanel();
    }
  } catch (e) { if (!quiet) toast('Erreur de lecture : ' + e.message, 'error'); }
  finally { for (const it of todo) it.hydrating = false; if (!quiet && todo.length > READ_MAX) setStatus(phoneCount()); }
}
function sameMeta(a, b) {
  for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) if (k !== 'light' && !same(a[k], b[k])) return false;
  return true;
}
let hydrateTimer = null;
function hydrateSelection() {
  if (!state.phone) return;
  clearTimeout(hydrateTimer);
  hydrateTimer = setTimeout(() => { const s = sel(); if (s.length <= 400) hydrate(s, { quiet: true }); }, 250);
}
// After saving: the app reads the saved files again, the page takes the new rows.
async function phoneAfterSave(items) {
  const uris = items.map(it => it.src && it.src.media).filter(Boolean);
  if (!uris.length) return;
  try { await idx('idxReindex', { uris }); } catch (e) { console.warn('reindex', e); }
  if (!NIGHT) phonePull();
}
// --- Files of the phone (Android app): share, open with another app, trash, rename, move, rename a folder.
// Photos concerned: the one shown large, else the selection.
function fileItems() {
  const list = state.view === 'big' && (isWide() || !editOpen()) ? [viewerItem()].filter(Boolean) : sel();
  return list.filter(inPlaceOf);
}
const mediaOf = (items) => items.map(it => it.src.media);
const filesLabel = (items) => items.length === 1 ? items[0].name : plural(items.length, items.some(isVideo) ? 'fichier' : 'photo');
function shareItems(items) {
  if (!items.length) return;
  if (items.length > 500) return toast('500 photos au plus par partage.', 'error');
  if (items.some(hasEdits)) toast('Les modifications non enregistrées ne sont pas partagées.');
  window.PhotosMetaApk.share(mediaOf(items)).catch(e => toast(e.message, 'error'));
}
// Before changing or trashing originals: with « Accès à tous les fichiers » Android no longer asks, so the page does.
const confirmHere = async (title, items, action) => !await window.PhotosMetaApk.allFiles() || askSheet(title, filesLabel(items), action);
// To the phone's trash, once confirmed (Android or confirmHere()); a photo looked at alone gives way to the next one.
async function trashItems(items, sure = false) { // sure: already confirmed here. → true when done
  if (!items.length) return;
  if (items.length > 2000) return toast('2 000 photos au plus à la fois.', 'error');
  let ok = false;
  try {
    if (!sure && !await confirmHere('Mettre à la corbeille ?', items, { label: 'Mettre à la corbeille', icon: 'trash', danger: true })) return;
    ok = await window.PhotosMetaApk.trash(mediaOf(items));
  } catch (e) { toast(e.message, 'error'); return; }
  if (!ok) return;
  dropItems(items);
  if (apkIndex()) idx('idxSync').catch(() => {});
  toast(`${plural(items.length, items.some(isVideo) ? 'fichier' : 'photo')} dans la corbeille du téléphone`, 'ok');
  return true;
}
// Photos whose files are gone: out of the lists
function dropItems(items) {
  const looking = state.view === 'big' || editOpen();
  const list = visibleItems(), gone = new Set(items.map(it => it.id)), at = list.findIndex(it => gone.has(it.id));
  const next = list.slice(at + 1).find(it => !gone.has(it.id)) || list.slice(0, Math.max(at, 0)).reverse().find(it => !gone.has(it.id));
  phoneRemove(items.filter(it => it.mid != null).map(it => it.mid));
  for (const id of gone) { state.byId.delete(id); state.selected.delete(id); }
  state.items = state.items.filter(it => !gone.has(it.id)); touch();
  if (looking && !state.selected.size) {
    if (next) { state.selected.add(next.id); state.anchor = next.id; state.anchorPos = null; }
    else { if (state.view === 'big') setView('grid'); setMobileTab(false); }
  }
  const grid = $('#grid'), y = grid.scrollTop;
  renderGrid(); grid.scrollTop = y; syncSelection(); queueViewer(); updateSaveButton(); showCount();
}
// Android's own trash (MediaStore: photos trashed here or by any app that uses it; emptied by Android): see and restore.
async function openTrash() {
  let rows;
  try { rows = await window.PhotosMetaApk.trashed(); } catch (e) { return toast(e.message, 'error'); }
  const sel = new Set(), anchor = { id: null, pos: null }, idOf = (r) => r.uri;
  const d = openSheet({ cls: 'tagpick wide', id: 'trashdlg' }), host = h('div', { class: 'plist picking' }), L = makeList(host);
  const ok = h('button', { onclick: () => restore([...sel]) }), all = h('button', { class: 'ghost', onclick: () => { const on = sel.size === rows.length; sel.clear(); if (!on) for (const r of rows) sel.add(r.uri); show(); } });
  const show = () => {
    for (const c of $$('.card', host)) { const on = sel.has(c.dataset.id); c.classList.toggle('sel', on); $('.chk', c).textContent = on ? '✓' : ''; }
    ok.disabled = !sel.size; ok.replaceChildren(icon('undo'), `Restaurer${sel.size ? ` (${sel.size})` : ''}`);
    all.disabled = !rows.length; all.textContent = rows.length && sel.size === rows.length ? 'Aucun' : 'Tout';
  };
  const left = (r) => { const n = Math.ceil((r.expires * 1000 - Date.now()) / 864e5); return !r.expires ? '' : n > 1 ? `Effacé dans ${n} jours` : 'Effacé demain au plus tard'; };
  const card = (r, pos) => h('div', { class: 'card' + (sel.has(r.uri) ? ' sel' : ''), 'data-id': r.uri, 'data-pos': pos, tabindex: 0, title: r.rel + r.name, onclick: (e) => { cardClick(e, L.order, r, pos, sel, anchor, true, idOf); show(); } },
    h('div', { class: 'thumb' }, h('img', { src: `/fs/thumb?u=${encodeURIComponent(r.uri)}&v=t`, alt: '', loading: 'lazy', onerror: (e) => e.target.replaceWith(h('div', { class: 'ph' }, 'Aperçu indisponible')) }),
      h('span', { class: 'chk' }, sel.has(r.uri) ? '✓' : ''), /^video/.test(r.mime) ? h('span', { class: 'vid' }, '▶') : null),
    h('div', { class: 'cap' }, h('div', { class: 'nm' }, r.name), h('div', { class: 'dt' }, left(r)), h('div', { class: 'tg' }, r.rel.replace(/\/$/, ''))));
  const restore = async (uris) => {
    try { if (!await window.PhotosMetaApk.untrash(uris)) return; } catch (e) { return toast(e.message, 'error'); }
    d.close(); toast(`${plural(uris.length, 'fichier')} restauré${uris.length > 1 ? 's' : ''}`, 'ok');
    idx('idxSync').catch(() => {});
  };
  d.append(sheetHead('Corbeille du téléphone', rows.length ? plural(rows.length, 'fichier') : 'Vide'), host,
    h('div', { class: 'frow' }, all, h('button', { class: 'ghost', onclick: () => d.close() }, 'Fermer'), ok));
  onPinch(host); listReset(L);
  if (!rows.length) host.append(emptyBox(icon('trash', 'hero'), 'La corbeille est vide'));
  for (const r of rows) listCard(L, r, card);
  d.showModal(); listFinish(L); show();
}
// « Accès à tous les fichiers »: true when allowed, after Android's settings screen if the user agrees.
async function allFilesAccess(why = 'pour déplacer des photos et renommer des dossiers', no = undefined) {
  const apk = window.PhotosMetaApk;
  if (await apk.allFiles()) return true;
  const go = await askSheet('Accès à tous les fichiers', `Android le demande ${why}. À autoriser une seule fois.`,
    { label: 'Ouvrir le réglage', icon: 'settings' }, no);
  return go && !!(await apk.askAllFiles());
}
// Leave to change these photos. Many: the setting that covers them all is proposed first, else Android asks for each lot
const WRITE_LOT = 2000;
async function askWrite(media) {
  if (media.length > WRITE_LOT) await allFilesAccess(`pour enregistrer autant de photos d'un coup (sinon il pose la question ${Math.ceil(media.length / WRITE_LOT)} fois)`, 'Continuer sans');
  return window.PhotosMetaApk.writeAccess(media);
}
async function renameFile(it) {
  const ext = extOf(it.name);
  const r = await askText('Renommer le fichier', { sub: it.name, value: baseName(it.name) }), base = r && sanitizeName(r.v);
  if (!base || base === baseName(it.name)) return;
  const apk = window.PhotosMetaApk, run = () => apk.renameMedia(it.src.media, base + (ext ? '.' + ext : ''));
  let e = null;
  try {
    if (!await apk.writeAccess([it.src.media])) return toast('Android n\'a pas autorisé la modification.', 'error');
    try { e = await run(); }
    catch (x) { if (x.name !== 'NeedAllFilesError') throw x; if (!await allFilesAccess()) return; e = await run(); }
  } catch (x) { toast('Renommage impossible : ' + x.message, 'error'); return; }
  const name = (e && e.name) || base;
  it.name = it.origName = it.src.name = name; it.rename = null; it.renameN = null;
  if (it.nq) { const e = { ...it.nq.e, rename: null, n: null }; it.nq = { e, sig: nqSig(nqEdits(e, it), null, null) }; nqWrite([e]).catch(x => console.warn('night', x)); }
  if (it.fileHandle && it.fileHandle._e) { it.fileHandle._e.name = name; it.fileHandle.name = name; }
  if (it.file) it.file = new File([it.file], name, { type: it.file.type, lastModified: it.file.lastModified });
  touch(it); renderGrid(); renderPanel(); queueViewer(); updateSaveButton();
  if (state.phone) await phoneAfterSave([it]);
  toast(`Renommé : ${name}`, 'ok');
}
// Opens the edit view on one section
function showSection(title) {
  if (isMobile()) setMobileTab(true);
  const sec = $(`#panel section[data-title="${title}"]`); if (!sec) return null;
  if (sec.classList.contains('closed')) { setSectionOpen(sec, true); saveCollapsed(); updateSectionTools(); }
  sec.scrollIntoView({ block: 'start' });
  return sec;
}
const cleanFolder = (s) => s.split('/').map(p => sanitizeName(p.trim()).replace(/^\.+/, '')).filter(Boolean).join('/');
// Choice of a folder of the phone: tree, search, new folder inside the chosen one (made by the move itself).
// o: { title, sub, from: folders opened first, off(path): not allowed, root: the storage itself allowed, go(path) }
let moveOpen = null;
async function pickFolder(o) {
  if (!await allFilesAccess().catch(e => { toast(e.message, 'error'); return false; })) return;
  await refreshFolders(true);
  const counts = phone.folders || new Map(), system = (p) => /^Android(\/|$)/i.test(p), low = (p) => p.toLowerCase();
  const paths = [...counts.keys()].filter(p => p && !system(p)), fresh = new Set(); // fresh: named here, not made yet
  let root = pathTree(paths); const openTo = (p) => addLevels(moveOpen, p, false);
  if (!moveOpen) moveOpen = new Set();
  for (const r of o.from) if (r) openTo(r);
  let to = null, found = true; // to: null = none, '' = the storage itself
  const d = openSheet({ calm: true, cls: 'tagpick', id: 'movedlg' });
  const treeBox = h('div', { class: 'picktree' });
  const go = (p) => { d.close(); o.go(p); };
  const okBtn = h('button', { onclick: () => { if (foot.make() && to != null) go(to); } }, 'Déplacer');
  const foldAll = treeFoldBtn(() => treeBranches(root), moveOpen, () => render());
  const pick = (p) => { to = p; if (p) openTo(p); render(); };
  const create = (p) => { // the folder joins the tree, chosen
    if (system(p)) { toast('Dossier réservé à Android.', 'error'); return false; }
    const full = knownPath(paths, p);
    if (o.off(full)) { toast('Ce dossier ne convient pas.', 'error'); return false; }
    if (!paths.includes(full)) { paths.push(full); fresh.add(full); root = pathTree(paths); }
    pick(full);
  };
  const radio = (p, label) => h('label', { class: 'lbl' + (o.off(p) ? ' off' : ''), title: p || label },
    h('input', { type: 'radio', name: 'moveto', checked: to === p || null, disabled: o.off(p) || null, onchange: () => pick(p) }),
    h('span', { class: 'nm' }, label), counts.get(p) ? h('span', { class: 'cnt' }, String(counts.get(p))) : fresh.has(p) ? h('span', { class: 'cnt' }, 'nouveau') : null);
  const render = () => {
    foldAll.refresh();
    const top = treeBox.scrollTop, q = foot.q, matches = treeMatcher(q);
    treeBox.textContent = '';
    if (!q.trim() && !o.off('')) treeBox.append(h('ul', { class: 'tree' }, h('li', {}, h('div', { class: 'node' }, h('button', { class: 'tw none' }), radio('', folderLabel(''))))));
    found = [...root.values()].some(matches);
    if (found) treeBox.append(treeList(root, { matches, isOpen: (n) => !!q.trim() || moveOpen.has(n.path),
      onToggle: (n) => { flipIn(moveOpen, n.path); render(); }, row: (n) => [radio(n.path, leafOf(n.path))] }));
    else treeBox.append(h('p', { class: 'intro' }, 'Aucun dossier.'));
    treeBox.scrollTop = top; tell();
  };
  const tell = () => { foot.sum.textContent = to || (to === '' ? folderLabel('') : 'Choisissez un dossier'); foot.refresh(); okBtn.disabled = to == null && !foot.paths.length; };
  const foot = pickFoot(d, { find: 'Chercher un dossier', fold: foldAll, search: (typed) => { if (typed) treeBox.scrollTop = 0; typed && foot.adding ? tell() : render(); },
    add: { label: 'Nouveau dossier', one: true, at: () => to || '', root: () => { to = null; render(); }, clean: cleanFolder, make: create, any: () => found },
    buttons: [h('button', { class: 'ghost', onclick: () => d.close() }, 'Annuler'), okBtn] });
  d.append(sheetHead(o.title, o.sub), foot.sum, treeBox, foot.el);
  render(); d.showModal();
}
function openMove(items) {
  const here = new Set(items.map(it => it.rel));
  return pickFolder({ title: 'Déplacer vers', sub: filesLabel(items), from: here, off: (p) => !p || (here.size === 1 && here.has(p)), go: (to) => moveItems(items, to) });
}
// A whole folder, with its sub-folders, into another one
function openMoveFolder(rel) {
  const up = rel.split('/').slice(0, -1).join('/');
  return pickFolder({ title: `Déplacer « ${folderLabel(rel)} » vers`, sub: rel, from: [rel], off: (p) => p === up || under(p, rel), go: async (to) => {
    if (dirtyIn(rel)) return;
    let now;
    try { now = await window.PhotosMetaApk.moveDir(rel, to); } catch (e) { toast('Déplacement impossible : ' + e.message, 'error'); return; }
    await folderIsNow(rel, now); toast(`Dossier déplacé dans « ${folderLabel(to)} »`, 'ok');
  } });
}
async function moveItems(items, to) {
  setStatus('Déplacement…');
  let r;
  try { r = await window.PhotosMetaApk.moveMedia(mediaOf(items), to); }
  catch (e) { showCount(); toast('Déplacement impossible : ' + e.message, 'error'); return; }
  const done = new Set(r.moved);
  if (state.phone) await phonePull();
  await refreshFolders(true);
  showCount();
  const n = done.size, w = items.some(isVideo) ? 'fichier' : 'photo';
  if (r.errors.length) toast(`${plural(n, w)} déplacé(s), ${r.errors.length} erreur(s). ${r.errors.slice(0, 3).join(' | ')}`, 'error');
  else toast(n ? `${plural(n, w)} dans « ${to} »` : 'Déjà dans ce dossier', 'ok');
}
// Folders Android and the camera expect under their own name are left alone.
const canRenameFolder = (rel) => !!rel && !/^(Android(\/.*)?|DCIM|DCIM\/Camera|Pictures|Movies|Music|Download|Documents|Alarms|Audiobooks|Notifications|Podcasts|Recordings|Ringtones)$/i.test(rel);
async function renameFolder(rel) {
  if (dirtyIn(rel)) return;
  try { if (!await allFilesAccess()) return; } catch (e) { toast(e.message, 'error'); return; }
  const r = await askText('Renommer le dossier', { sub: rel, value: folderLabel(rel) });
  const name = r && cleanFolder(r.v.replace(/\//g, ' '));
  if (!name || name === folderLabel(rel)) return;
  let to;
  try { to = await window.PhotosMetaApk.renameDir(rel, name); } catch (e) { toast('Renommage impossible : ' + e.message, 'error'); return; }
  await folderIsNow(rel, to); toast(`Dossier renommé : ${name}`, 'ok');
}
// All that some folders hold goes into another one (names already taken: « nom_1 », done by the app)
async function mergeFolders(from, to) {
  const list = [...from].sort((a, b) => b.split('/').length - a.split('/').length); // a sub-folder before the folder it is in
  if (list.some(dirtyIn)) return;
  const shut = phone.excluded.find(e => list.some(p => under(e, p)));
  if (shut) { toast(`« ${shut} » est exclu de l'index : incluez-le avant de fusionner.`, 'error'); return; }
  const n = state.items.filter(it => list.some(p => under(it.rel, p))).length, q = (p) => `« ${p} »`;
  if (!await askSheet(`Fusionner dans ${q(to)} ?`, `${list.map(q).join(', ')} → ${q(to)} · ${plural(n, 'photo')} et tout le reste du contenu. Les sous-dossiers de même nom sont fusionnés aussi. Rien n'est remplacé : un nom déjà pris devient « nom_1 ». Ne s'annule pas.`, { icon: 'move', label: 'Fusionner' })) return;
  try { if (!await allFilesAccess()) return; } catch (e) { toast(e.message, 'error'); return; }
  setStatus('Fusion…');
  const errors = [], moves = [];
  for (const p of list) {
    try { const r = await window.PhotosMetaApk.mergeDir(p, to); if (r.errors.length) errors.push(...r.errors); else moves.push([p, to]); } catch (e) { errors.push(`${folderLabel(p)} : ${e.message}`); }
  }
  await foldersAreNow(moves); showCount();
  if (errors.length) toast(`Fusion incomplète, ${plural(errors.length, 'erreur')}. ${errors.slice(0, 3).join(' | ')}`, 'error');
  else toast(`${plural(n, 'photo')} dans ${q(to)}`, 'ok');
}
function dirtyIn(rel) {
  const on = state.items.some(it => under(it.rel, rel) && isDirty(it));
  if (on) toast('Enregistrez d\'abord les modifications des photos de ce dossier.', 'error');
  return on;
}
// Folders have another path: what points at them follows
const folderIsNow = (rel, to) => foldersAreNow([[rel, to]]);
async function foldersAreNow(moves) {
  const re = (p) => moves.reduce((q, [rel, to]) => q != null && under(q, rel) ? to + q.slice(rel.length) : q, p);
  dirKept(re); albumDatesFollow(re);
  phone.checked = new Set([...phone.checked].map(re)); lsSet('pm.phone.checked', JSON.stringify([...phone.checked]));
  refold('folder', re);
  await phonePull(); await refreshFolders(true);
  if (facet.has.folder) setFacet({ has: { folder: facet.has.folder.map(re) } });
  phoneStay({ path: re(phone.path), album: re(phone.album) });
}
// Phone's Back key in phone mode: up one folder, out of an album or of the checked folders.
function phoneBack() {
  if (!state.phone) return false;
  if (phone.view === 'albums' && phone.album != null) { phoneGo({ album: null }); return true; }
  if (phone.view === 'checked') { phoneGo({ view: 'folders' }); return true; }
  if (phone.view === 'folders' && phone.path) { phoneGo({ path: phone.path.split('/').slice(0, -1).join('/') }); return true; }
  return false;
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  const fast = fastScrollEl(); fast.id = 'fastscroll';
  $('#mapview').after(fast, floatBar({ id: 'fbar', cls: 'bare', scopes: true, ids: { scopes: 'fscopes', search: 'fsearch', input: 'filter', close: 'btn-search-close' },
    buttons: [FB.photos('Revenir aux photos, ou en haut de la liste', { id: 'tab-photos', onclick: showGrid }),
      FB.search('Rechercher par nom, titre, auteur, mot-clé ou lieu', { id: 'btn-search' }),
      FB.filter('Filtrer les photos (règles, valeurs manquantes, note, période, lieu…)', { id: 'btn-filter' }),
      FB.group('Regrouper et trier les photos', { id: 'btn-group' }),
      FB.view('Galerie, carte ou personnes ; grille ou liste ; taille', { id: 'btn-view' }),
      FB.pick('Mode sélection : un clic sur une photo l\'ajoute ou la retire (Échap pour finir)', { id: 'btn-pick', onclick: () => setPicking(!state.picking) }),
      FB.all('Sélectionner toutes les photos affichées (Ctrl+A)', { id: 'btn-all' }), FB.settings({ id: 'btn-more' })] }));
  $('#btn-pick').classList.add('d-only');
  onLongPress($('#grid'), (c) => {
    const it = state.byId.get(Number(c.dataset.id)); if (!it) return;
    if (review()) { review().set(it.id, !isTicked(it.id)); syncSelection(); return; }
    if (!state.picking && !state.pick) { state.selected.clear(); setPicking(true); }
    toggleSel(it.id); state.anchor = it.id; state.anchorPos = Number(c.dataset.pos); syncSelection();
  });
  menuHost($('#grid')); onPinch($('#grid'));
  placeAll();
  fbarRO.observe($('#fbar'));
  gridList = makeList($('#grid'), { fast: $('#fastscroll'), bar: () => $(review() ? '#reviewbar' : '#fbar'), label: fsLabel, on: () => state.view === 'grid' });
  fillIcons(); applyTheme(); applyThumbs(); applyFaceBoxes();
  searchIn = new Set(lsJson('pm.searchIn', []).filter(k => SEARCH_IN[k]));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme());
  $('#btn-open').onclick = openFolder; $('#btn-back').onclick = leaveShared;
  const more = $('#moredlg');
  $('#opt-faceauto').onchange = (e) => { lsSet('pm.faceAuto', e.target.checked ? '1' : '0'); if (e.target.checked) faceAutoSoon(); };
  more.addEventListener('click', (e) => {
    if (e.target === more) return more.close();
    const act = e.target.closest('[data-act]'); if (act) {
      more.close();
      ({ lib: () => openLibrary(), csv: exportCsv, keys: openShortcuts, undo: undoLast,
        autotags: () => openAutoTags(), autorules: openAutoRules, dupfields: openDupFields, langs: openNameLangs, 'order-panel': () => openOrder('panel'), 'order-simple': () => openOrder('simple'), close: () => {} })[act.dataset.act]();
    }
    const th = e.target.closest('#theme-seg button'); if (th) { lsSet('pm.theme', th.dataset.theme); applyTheme(); }
  });
  $('#btn-dest').onclick = chooseDest;
  $('#btn-save').onclick = () => job.runs.has('saves') ? stopRun('saves') : saveAll();
  $('#btn-revert').onclick = revertAll;
  $('#btn-pending').onclick = openPending;
  $('#btn-all').onclick = toggleSelectAll;
  $('#btn-view').onclick = openViewSheet;
  setupFastScroll(gridList); setupToTop();
  // Search fields: the keyboard's Search / Enter key closes the keyboard on a touch screen
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (e.key === 'Enter' && t instanceof HTMLInputElement && t.type === 'search' && touchMq.matches) setTimeout(() => t.blur(), 0);
  });
  $('#act-check').onclick = pressCheckBtn;
  $('#act-night').onclick = openPending;
  $('#act-share').onclick = () => shareItems(fileItems());
  $('#act-open').onclick = () => { const it = fileItems()[0]; if (it) window.PhotosMetaApk.openWith(it.src.media).catch(e => toast(e.message, 'error')); };
  $('#act-move').onclick = () => openMove(fileItems());
  $('#act-trash').onclick = () => trashItems(fileItems());
  $('#act-rename').onclick = () => { const l = fileItems(); if (l.length === 1) renameFile(l[0]); else openRowEdit(l, 'Renommer'); };
  $('#tab-edit').onclick = () => setMobileTab(!editOpen());
  const vro = new ResizeObserver(() => { fitViewer(); hdrPlace(); });
  for (const el of [$('#viewer'), $('#actions'), $('#reviewbar')]) vro.observe(el);
  for (const q of [mobileMq, wideMq]) q.addEventListener('change', onScreenChange);
  state.sort = SORTS.includes(lsGet('pm.sort', 'name')) ? lsGet('pm.sort', 'name') : 'name';
  $('#filter').oninput = (e) => { state.filter = e.target.value; renderGrid(); };
  $('#filter').onkeydown = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSearchOpen(false); } };
  searchFolds($('#filter'), $('#grid'), foldSearch);
  $('#btn-search').onclick = () => setSearchOpen(true);
  $('#btn-search-close').onclick = () => setSearchOpen(false);
  $('#btn-filter').onclick = openFilters;
  $('#btn-group').onclick = openGroups;
  state.recursive = lsGet('pm.recursive', '0') === '1';
  facet.group = GROUPS[lsGet('pm.group', '')] ? lsGet('pm.group', '') : '';
  const roots = lsJson('pm.groupTags', []); facet.tagRoots = Array.isArray(roots) ? roots.filter(x => typeof x === 'string' && x) : [];
  document.addEventListener('keydown', (e) => {
    if ($('dialog[open]')) { // sheets handle their own keys; library and Personnes are not modal
      if (e.key === 'Escape' && !$('dialog:modal')) { e.preventDefault(); if (libDialog && libDialog.open) { if (!libEnd()) closeLibrary(); } else if (facesDlg && fui.picking) endFacesPicking(); else if (facesDlg) facesDlg.close(); }
      return;
    }
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (document.activeElement) document.activeElement.blur(); setTimeout(saveAll, 0); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !typing) { e.preventDefault(); selectAll(); }
    else if (e.key === 'Escape' && !typing) {
      if (state.view === 'map' && fmapMode) setMapMode('');
      else if (state.view === 'big' || state.view === 'map') setView('grid');
      else if (state.pick && state.pick.back) { e.preventDefault(); setTimeout(() => leavePick(true), 0); } // else this Escape closes the window just opened
      else endPicking();
    }
    else if (!typing && state.items.length && onShortcut(e)) e.preventDefault();
    else if (state.view === 'big' && !typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault(); viewerStep(e.key === 'ArrowLeft' ? -1 : 1);
    }
  });
  window.addEventListener('beforeunload', (e) => { if (dirtyCount()) { e.preventDefault(); e.returnValue = ''; } });
  if (!window.showDirectoryPicker) {
    $('#compat').textContent = 'Ce navigateur ne peut pas modifier les fichiers d\'un dossier. Ouvrez cette page dans Microsoft Edge ou Google Chrome.';
    $('#compat').classList.remove('hidden');
  }
  setupInstall();
  await libReady(); takeViewInfo(); setupSync();
  if (NIGHT) { nightRun(); return; }
  cutReady = cutLoad();
  renderGrid(); renderPanel(); updateSaveButton();
  receiveShare();
  setTimeout(pruneMetaCache, 8000);
  // The list of time zones (about 600 labels) is built while nothing happens, not at the first tap on a photo
  setTimeout(() => (window.requestIdleCallback || setTimeout)(() => zoneOptions()), 2500);
  // Android app: the photos of the whole phone (index) when nothing else was opened
  const apk = window.PhotosMetaApk;
  if (apk && apk.ready) {
    apk.ready.then(() => document.body.classList.toggle('indexed', apkIndex()));
    apk.onIndex = onIndexEvent; apk.onNotif = () => toast('Notifications bloquées par Android.', '', { label: 'Autoriser', run: askNotif });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { takeStored(); nqLoad(); } });
    apk.ready.then(async () => { if (apkIndex() && !state.items.length && !state.shared) await phoneOpen(); }).catch(() => {}).then(async () => { await sleep(1500); await idle(); engines(); if (state.phone) { await sleep(3000); await ignTake(); todoTell(); facesWarm(); await sleep(5000); fileBackup(); } });
  }
  // Start the engines early so the first folder opens faster (phone: after the photos of the index).
  const engines = () => startEngines().catch(e => toast('Le moteur ExifTool n\'a pas pu démarrer : ' + e.message, 'error'));
  if (!apk || !apk.ready) setTimeout(engines, 300);
}

function openSettings() {
  $('#opt-faceauto').checked = faceAutoOn();
  $('#btn-undo').classList.toggle('hidden', !undo.last); if (undo.last) $('#btn-undo .note').textContent = undoText();
  drawPhoneSettings();
  leaveField(); $('#moredlg').showModal(); $('#moredlg').scrollTop = 0;
}

// Night (Android app, IndexWorker after the index update): the page is loaded off screen with ?nuit=1&fin=<ms>; it
// analyses the faces of the photos not analysed yet, newest first, then checks the files, until then; tells
// the app (op 'night').
async function nightRun() {
  const apk = window.PhotosMetaApk;
  let s = 0, n = 0, c = 0, d = 0, left = 0, why = 'ok';
  try {
    if (!apk) throw new Error('hors de l\'application');
    await apk.ready;
    // quoi=faces|checks|dups: analysis started by the user, taken over because the app was closed
    const asked = (/[?&]quoi=([\w|]+)/.exec(decodeURIComponent(location.search)) || [])[1];
    const fin = Number((/[?&]fin=(\d+)/.exec(location.search) || [])[1]) || Date.now() + 8 * 60000;
    // First what the user validated for the night; the analyses then see the photos as written
    let bg = true, saves = null;
    if (!asked && apkIndex()) {
      state.phone = true; bg = (await idx('idxStatus')).bg !== false;
      if (apk.nightSave) { saves = await nqNight(fin - 40000); s = saves.s; }
      if (saves && saves.left) left = 1;
    }
    const on = (kind, auto) => asked ? asked.includes(kind) : nightWants(kind, bg && auto()), faces = on('faces', faceAutoOn), checks = on('checks', checkAutoOn), dups = on('dups', dupAutoOn);
    if (saves && job.stopped) left = 0;
    else if (!faces && !checks && !dups) why = 'off';
    else if (!apkIndex()) why = 'index';
    else {
      state.phone = true;
      let seq = 0, more = true;
      while (more) {
        const r = await idx('idxRows', { after: seq, limit: 2000 });
        for (const row of r.rows) { const p = phoneProps(row); phone.byMid.set(p.mid, addItem(p)); }
        seq = Math.max(seq, r.seq); more = r.more;
      }
      const rev = libRev;
      if (faces) n = await faceScanRun(await facePending(), { bg: true, until: fin - 20000 });
      const facesLeft = async () => (await facePending()).length + state.items.filter(it => faceNeedsFull(it) && !faceErrOf(it)).length;
      if (faces && !job.stopped && Date.now() < fin - 40000 && !(await facePending()).length) {
        await faceLoad();
        if (state.items.some(it => faceNeedsFull(it) && !faceErrOf(it)) || lsGet('pm.faceRev', '') !== faceRev()) n += await faceReview({ until: fin - 20000 });
        await facesReady(); await likeFull({ until: fin - 20000 }); await nearSave(); // Personnes opens at once in the morning
      }
      if (libRev !== rev && syncUrl()) await syncNow({ quiet: true });
      clearTimeout(libTimer); await libStore();
      // Nearest city of every position, for « À traiter »
      if (!asked && !job.stopped && Date.now() < fin - 60000) try { await loadGpsZones(state.items.filter(it => it.meta)); } catch (e) { console.warn('places', e); }
      if (checks && !job.stopped) c = await checkNight(fin - 40000); // only when every face is done
      let dupLeft = false; // last: the duplicates
      if (dups && !job.stopped) { const x = await dupNight(fin - 40000, !!asked); d = x.d; dupLeft = x.left; }
      // Work left: the app opens another session of the same night
      left = job.stopped ? 0 : left + (faces ? await facesLeft() : 0) + (checks ? checkTodo().length : 0) + (dupLeft ? 1 : 0);
    }
  } catch (e) { why = String((e && e.message) || e); console.warn('night', e); }
  // Analyses kept for tonight: done, or nothing more can be (else what is left goes on with the next session)
  if ((!left || !(s + n + c + d)) && !job.stopped) { const m = nightPlan(), l = Object.keys(m).filter(k => m[k].on && m[k].due <= Date.now()); if (l.length) { for (const k of l) delete m[k]; planPut(m); await idx('nightSaves', { at: nqNext(await nqAll().catch(() => [])) }).catch(() => {}); } }
  try { await idx('night', { s, n, c, d, more: left > 0, why }); } catch { /* the app stopped waiting */ }
}

// Back in the app: what an analysis without the page (night, or app closed) has stored since.
async function takeStored() {
  if (NIGHT || !apkIndex() || !state.phone) return;
  const st = await idx('idxStatus').catch(() => null); if (!st) return;
  phone.status = { ...(phone.status || {}), ...st };
  if ($('#moredlg').open) drawPhoneSettings();
  const at = `${st.facesAt}/${st.checksAt}/${st.dupsAt}`;
  if (phone.storedAt === at) return;
  const first = phone.storedAt == null; phone.storedAt = at;
  if (first || faceRun.on || ck.run) return;
  libData = libMerge(lib(), await idbGet('lib'));
  faceStP = null; await faceLoad(); await nearFresh(); if (facesDlg) renderFaces();
  checkSt = null; await checkLoad(); renderCheck();
  if (!dup.run) dupSt = null;
}
// An analysis the user had started, cut short by closing the app and reopening it, goes on in the page.
async function resumeJobs() {
  if (!hasJobs()) return;
  const kinds = (await idx('jobResume').catch(() => null)) || [];
  if (kinds.includes('faces')) await faceScanRun(await facePending(), { bg: true });
  if (kinds.includes('checks') && !job.stopped) { await checkLoad(); await checkFiles(state.items); }
  if (kinds.includes('dups') && !job.stopped && !dup.run) { dupScopeBack(); await dupSearch(); }
}

// ---------------------------------------------------------------------------
// Library (keywords, learned faces, authors, rename and place templates) and online backup
// ---------------------------------------------------------------------------
// Kept in IndexedDB (photos-meta / kv / 'lib': learned faces outgrow the 5 MB of localStorage; merge rules in src/library.js) and, once set up, synchronized
// with a Google Apps Script web app (apps-script/Code.gs) that stores it in a Google Sheet.
let libData = null, libTimer = null, libRev = 0, libLastT = 0;
const lib = () => libData || (libData = libEmpty());
// Read once at start. Whatever is found in localStorage (older versions, or no database) is taken in, then moved.
let libReadP = null;
const libReady = () => libReadP || (libReadP = (async () => {
  const stored = await idbGet('lib'), old = lsJson('pm.lib', null), faces = lsJson('pm.faceLib', null);
  let l = stored && old ? libMerge(stored, old) : libNormalize(stored || old);
  for (const [name, d] of Object.entries(faces || {})) if (!l.faces[name] && Array.isArray(d) && d.length) l.faces[name] = { t: libNow(), d };
  libData = libData ? libMerge(l, libData) : l;
  if (old || faces) libStore();
})());
function libNow() { libLastT = Math.max(Date.now(), libLastT + 1); return libLastT; }
async function libStore() {
  await libReady();
  try {
    await idb('readwrite', st => st.put(libData, 'lib'));
    localStorage.removeItem('pm.lib'); localStorage.removeItem('pm.faceLib');
  } catch (e) {
    console.warn('lib', e);
    if (!lsSet('pm.lib', JSON.stringify(libData))) toast('Le navigateur refuse d\'enregistrer la bibliothèque (stockage plein ?).', 'error');
  }
}
// Saves soon (several changes in a row are written once), then synchronizes.
function libChanged() {
  libRev++;
  clearTimeout(libTimer);
  libTimer = setTimeout(() => { libStore(); scheduleSync(); }, 300);
  if (libHold) return;
  updateSyncBadge();
  refreshLibrary();
}
// Many changes in a row: the window is drawn once, at the end
let libHold = 0;
function libBatch(run) { libHold++; try { run(); } finally { if (!--libHold) { updateSyncBadge(); refreshLibrary(); } } }
// Adds or updates an entry. revive = false leaves an entry deleted by the user deleted.
function libPut(kind, key, data = {}, revive = true) {
  key = String(key || '').trim(); if (!key) return;
  const c = lib()[kind], e = c[key];
  if (e && e.del && !revive) return;
  if (e && !e.del) {
    const { t, ...old } = e;
    if (JSON.stringify(old) === JSON.stringify(data)) return;
  }
  c[key] = { t: libNow(), ...data };
  libChanged();
}
function libDel(kind, key) {
  const c = lib()[kind];
  if (!c[key] || c[key].del) return;
  c[key] = { t: libNow(), del: 1 };
  libChanged();
}

// --- Online backup (Google Apps Script web app)
const LIB_KIND_LABELS = { tags: 'mots-clés', faces: 'personnes', authors: 'auteurs', renames: 'modèles de renommage', places: 'modèles de lieux',
  filters: 'filtres', nofaces: 'visages ignorés', autotags: 'mots-clés automatiques' };
const sync = { busy: false, again: false, timer: null, error: '', at: Number(lsGet('pm.syncAt', '')) || 0, rev: -1, lastPull: 0, stray: [] };
function syncUrl() { return lsGet('pm.syncUrl', ''); }
function syncKey() {
  let k = lsGet('pm.syncKey', '');
  if (!k) {
    const b = crypto.getRandomValues(new Uint8Array(12));
    k = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    lsSet('pm.syncKey', k);
  }
  return k;
}
// Yann's rule: on the computer he only opens folders. What only serves on the phone (duplicates and folder names put
// aside, settings of the app) stays out of the online backup: it is in the phone's file only (fileBackup()).
const phoneOnly = (k) => k.startsWith('ign|d|') || k.startsWith('dossier|');
function libForSync() {
  const l = lib(), a = {};
  for (const [k, e] of Object.entries(l.autotags)) if (!phoneOnly(k)) a[k] = e;
  for (const [k, t] of sync.stray) a[k] = { t: t + 1, del: 1 }; // sent by an earlier version: taken off the sheet
  return { ...l, autotags: a };
}
// What comes back, without them
function libFromSync(x) {
  sync.stray = [];
  if (!x || !x.autotags) return x;
  const a = {}; for (const [k, e] of Object.entries(x.autotags)) if (!phoneOnly(k)) a[k] = e; else if (!e.del) sync.stray.push([k, e.t]);
  if (sync.stray.length) sync.again = true;
  return { ...x, autotags: a };
}
// While faces are named the backup waits for a pause (the whole library is sent each time), or for the page to be left.
function scheduleSync(delay = facesDlg ? 15000 : 2500) {
  if (!syncUrl()) return;
  clearTimeout(sync.timer);
  sync.timer = setTimeout(() => syncNow({ quiet: true }), delay);
}
async function syncNow({ quiet = false } = {}) {
  const url = syncUrl(); if (!url) return false;
  if (sync.busy) { sync.again = true; return false; }
  sync.busy = true; updateSyncBadge();
  clearTimeout(libTimer); libStore();
  const rev = libRev;
  try {
    const res = await fetch(url, { method: 'POST', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // no CORS preflight (Apps Script does not answer one)
      body: JSON.stringify({ key: syncKey(), action: 'sync', lib: libForSync() }) });
    if (!res.ok) throw new Error(`le script répond ${res.status}`);
    let j; try { j = await res.json(); } catch { throw new Error('réponse illisible (vérifiez l\'URL et que l\'accès est « Tout le monde »)'); }
    if (!j.ok) throw new Error(j.error || 'refusé');
    const before = JSON.stringify(libData);
    // A script deployed before a collection existed drops it: that collection is then kept on this device only.
    sync.old = j.lib && typeof j.lib === 'object' ? LIB_KINDS.filter(k => !(k in j.lib)).map(k => LIB_KIND_LABELS[k] || k).join(', ') : '';
    const got = libFromSync(j.lib); libData = libMerge(libData, got);
    libStore();
    sync.at = Date.now(); lsSet('pm.syncAt', String(sync.at)); sync.error = ''; sync.rev = rev; sync.lastPull = sync.at;
    if (JSON.stringify(libData) !== before) { if (state.selected.size) renderPanel(); }
    // Choices of both sides put together here: sent back
    const there = j.lib && j.lib.autotags; if (there && Object.entries(libData.autotags).some(([k, e]) => k.startsWith('ign|') && !phoneOnly(k) && e.t !== (there[k] || {}).t)) libRev++;
    settingsUp();
    if (!quiet) toast('Bibliothèque synchronisée.', 'ok');
    return true;
  } catch (e) {
    sync.error = navigator.onLine === false ? 'hors connexion' : (e && e.message) || String(e);
    if (!quiet) toast('Synchronisation impossible : ' + sync.error, 'error');
    return false;
  } finally {
    sync.busy = false;
    if (sync.again || libRev !== rev) { sync.again = false; scheduleSync(1000); }
    updateSyncBadge();
    refreshLibrary();
  }
}
function syncPending() { return !!syncUrl() && sync.rev !== libRev; }
function updateSyncBadge() {
  const b = $('#btn-lib'); if (!b) return;
  const st = !syncUrl() ? '' : sync.busy ? 'busy' : sync.error ? 'err' : syncPending() ? 'busy' : 'ok';
  b.dataset.sync = st; $('#btn-more').dataset.sync = st === 'err' ? st : '';
  b.title = !syncUrl() ? 'Mots-clés, personnes, auteurs, modèles de renommage et de lieux (sauvegarde en ligne non configurée)'
    : sync.error ? 'Sauvegarde en ligne : ' + sync.error
    : sync.at ? 'Sauvegarde en ligne : à jour (' + new Date(sync.at).toLocaleString('fr-FR') + ')' : 'Sauvegarde en ligne configurée';
}
// A link that sets up another computer or phone with the same backup: …/#sync=<url>&cle=<key>
function syncLink() {
  const base = /^https?:$/.test(location.protocol) ? location.origin + location.pathname : 'https://yanninho65.github.io/photos-metadonnees/';
  return `${base}#sync=${encodeURIComponent(syncUrl())}&cle=${encodeURIComponent(syncKey())}`;
}
function readSyncLink() {
  const m = /[#&]sync=([^&]+)&cle=([^&]+)/.exec(location.hash);
  if (!m) return;
  const url = decodeURIComponent(m[1]), key = decodeURIComponent(m[2]);
  history.replaceState(null, '', location.pathname + location.search);
  if (!/^https:\/\//.test(url)) return;
  lsSet('pm.syncUrl', url); lsSet('pm.syncKey', key);
  toast('Sauvegarde en ligne configurée sur cet appareil.', 'ok');
}
function setupSync() {
  readSyncLink();
  updateSyncBadge();
  if (syncUrl()) setTimeout(() => syncNow({ quiet: true }), window.PhotosMetaApk ? 6000 : 1500);
  window.addEventListener('online', () => scheduleSync(500));
  // Pick up changes made on another device when coming back to the page.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') settingsUp();
    if (document.visibilityState === 'hidden' && syncPending() && facesDlg) scheduleSync(0);
    if (document.visibilityState === 'visible' && Date.now() - sync.lastPull > 60000) scheduleSync(300);
  });
}

// --- Library window: a home screen with large tiles, one screen per list.
let libDialog = null, libTab = 'home';
const LIB_SECTIONS = [
  ['tags', 'Mots-clés', 'tag', 'c1'], ['faces', 'Personnes', 'person', 'c2'], ['authors', 'Auteurs', 'author', 'c3'],
  ['renames', 'Modèles de renommage', 'rename', 'c4'], ['places', 'Lieux', 'place', 'c5'], ['filters', 'Filtres', 'filter', 'c7'],
  ['sync', 'Sauvegarde en ligne', 'cloud', 'c6'],
];
function openLibrary(tab) {
  if (!libDialog) {
    // Not modal: « Enregistrer » stays usable over it (a scrim covers the rest on a computer).
    libDialog = h('dialog', { id: 'libdlg' });
    libDialog.append(h('div', { class: 'libhead' }), h('div', { class: 'libstatus' }), h('div', { class: 'libwrap' }, h('div', { class: 'libbody' })));
    typingMode(libDialog, LIB_TYPED);
    libDialog.addEventListener('pointerdown', (e) => { if (libUi.search && e.pointerType === 'touch' && e.target.closest('.libbody')) foldLibSearch(); }, { passive: true });
    libDialog.addEventListener('dragstart', () => { if (libDialog.contains(document.activeElement)) document.activeElement.blur(); });
    libDialog.addEventListener('close', () => { libUi.edit = null; libUi.pick = null; $('#libscrim')?.remove(); updateTabs(); if (state.selected.size) renderPanel(); });
    document.body.append(libDialog);
  }
  tab = tab || 'home'; if (tab !== libTab) libClear();
  libTab = tab;
  renderLibrary();
  if (!libDialog.open) {
    document.body.append(h('div', { id: 'libscrim', onclick: () => libDialog.close() }));
    libDialog.show();
    updateTabs();
  }
}
function closeLibrary() { if (libDialog && libDialog.open) libDialog.close(); }
function libClear() { Object.assign(libUi, { edit: null, pick: null, filter: '', search: false }); }
function libGo(tab) { libTab = tab; libClear(); renderLibrary(); }
// Places scrolled in the window (the list, or both lists side by side)
const libScroll = () => $$('.libbody, .libcol', libDialog).map(e => e.scrollTop);
const libScrollTo = (l) => $$('.libbody, .libcol', libDialog).forEach((e, i) => { e.scrollTop = l[i] || 0; });
const LIB_TYPED = '.libbody :is(input:not([type=checkbox]), textarea)';
function renderLibrary() {
  const d = libDialog; if (!d) return;
  const y = d.dataset.tab === libTab ? libScroll() : [], a = document.activeElement;
  // The search field in use stays as it is: the keyboard of a phone must not close
  const old = $('.dock', d), live = old && d.dataset.tab === libTab && old.contains(a) && a.tagName === 'INPUT';
  const again = !live && a && a.type === 'search' && $('.libcol', d)?.parentElement.contains(a) ? [a.dataset.k, a.selectionStart] : null;
  d.dataset.tab = libTab;
  const sec = LIB_SECTIONS.find(x => x[0] === libTab), body = h('div', { class: 'libbody' });
  if (libUi.filter.trim()) body.append(h('div', { class: 'facetbar' }, ...facetBarKids({ text: quoted(libUi.filter), onOpen: () => setLibSearch(true), onClear: () => { libUi.filter = ''; setLibSearch(false); } })));
  d.classList.toggle('split', libSplit());
  if (!sec) libHome(body);
  else ({ tags: libTags, faces: libFaces, authors: libAuthors, renames: libRenames, places: libPlaces, filters: libFilters, sync: libSync })[libTab](body);
  $('.libhead', d).replaceChildren(...[sec ? h('button', { class: 'icon', title: 'Retour', onclick: () => libGo('home') }, icon('back')) : null,
    h('h2', {}, sec ? sec[1] : 'Bibliothèque'),
    h('button', { class: 'icon', title: 'Fermer', onclick: () => d.close() }, icon('close'))].filter(Boolean));
  $('.libstatus', d).textContent = libStatusLine();
  $('.libbody', d).replaceWith(body);
  const pick = libTab === 'tags' && libUi.pick ? libPickBar() : null;
  if (live) { $('.libpick', old)?.remove(); if (pick) old.prepend(pick); }
  else { old?.remove(); const dock = sec ? h('div', { class: 'dock' }, pick, libBar()) : null; if (dock) $('.libwrap', d).append(dock); }
  if (!isField(document.activeElement, LIB_TYPED)) d.classList.remove('typing'); // the field went with the list
  libScrollTo(y);
  if (again) { const i = $(`.libbody input[data-k="${again[0]}"]`, d); if (i) { i.focus(); i.setSelectionRange(again[1], again[1]); } }
  placeActions();
}
// --- Bar at the bottom of a list of the library: back, search, add, then what the list can do
const LIB_BAR = {
  tags: () => [libAddBtn('Nouveau mot-clé', () => addTagsAsked()),
    FB.pick('Sélectionner plusieurs mots-clés', { lg: 'Sélectionner', sh: 'Choisir', on: !!libUi.pick, onclick: () => { libUi.pick = libUi.pick ? null : new Set(); libUi.edit = null; renderLibrary(); } }),
    libFoldBtn(), { k: 'split', cls: 'd-only', icon: 'grid', lg: 'Deux listes', title: 'Deuxième liste à droite, pour glisser les mots-clés de l\'une à l\'autre', on: libSplit(), onclick: () => { lsSet('pm.libSplit', libSplit() ? '0' : '1'); renderLibrary(); } },
    { id: 'btn-tagaudit', k: 'audit', icon: 'target', lg: 'Analyser', title: 'Analyser les mots-clés', onclick: () => openTagAudit() }],
  faces: () => [libAddBtn('Nouvelle personne', async () => {
    const r = await askText('Nouvelle personne', { hint: 'Nom (« ; » pour plusieurs)', label: 'Ajouter' }); if (!r) return;
    libBatch(() => { for (const x of splitAuthors(r.v)) { const n = x.replace(/\//g, '-'), e = lib().faces[n]; if (!e || e.del) libPut('faces', n, { d: [] }); addKnownTag(personTag(n)); } });
  })],
  authors: () => [libAddBtn('Nouvel auteur', async () => {
    const r = await askText('Nouvel auteur', { hint: 'Nom (« ; » pour plusieurs)', label: 'Ajouter' }); if (r) { libBatch(() => splitAuthors(r.v).forEach(a => addKnownAuthor(a))); }
  }), { k: 'cams', icon: 'camera', lg: 'Appareils', title: 'Comparer avec les appareils', onclick: () => openCams() }],
  renames: () => [libAddBtn('Nouveau modèle', () => newTemplate('renames')), { k: 'abbr', icon: 'edit', lg: 'Abréviations', sh: 'Abrév.', title: 'Abréviations : auteurs et appareils', onclick: () => openAbbr() }],
  places: () => [FB.view('Lieux, villes, régions ou pays', { on: false, onclick: openPlaceView }),
    libAddBtn('Ajouter un lieu', () => actionSheet('Ajouter', null, [...PLACE_F.map(f => ({ icon: 'place', label: PLACE_L[f], run: () => addKnownPlace(f) })),
      { icon: 'plus', label: 'Modèle de lieu', run: () => newTemplate('places') }])),
    { k: 'compare', icon: 'tag', lg: 'Comparer', title: 'Comparer avec les mots-clés', onclick: openLinks }],
  filters: () => [libAddBtn('Nouveau filtre', () => { if (!state.items.length) return toast('Ouvrez d\'abord un dossier.'); closeLibrary(); openFilters(); })],
  sync: () => syncUrl() ? [{ k: 'sync', icon: 'sync', lg: 'Synchroniser', title: 'Synchroniser maintenant', onclick: () => syncNow() }] : [],
};
const libAddBtn = (title, onclick) => ({ k: 'add', icon: 'plus', lg: 'Ajouter', title, onclick });
function libFoldBtn() {
  const ps = libUi.branches || [], any = ps.some(p => !libUi.open.has(p));
  return { k: 'foldall', icon: any ? 'unfoldall' : 'foldall', lg: any ? 'Tout déplier' : 'Tout replier', sh: any ? 'Déplier' : 'Replier', title: any ? 'Tout déplier' : 'Tout replier',
    onclick: () => { for (const p of ps) any ? libUi.open.add(p) : libUi.open.delete(p); renderLibrary(); } };
}
function libBar() {
  const btns = [{ k: 'home', icon: 'back', lg: 'Bibliothèque', sh: 'Retour', title: 'Revenir à la bibliothèque', onclick: () => libGo('home') },
    ...(libTab === 'sync' ? [] : [FB.search('Rechercher dans la liste', { on: !!libUi.filter.trim(), onclick: () => setLibSearch(true) })]), ...LIB_BAR[libTab]()];
  const bar = floatBar({ buttons: btns }), box = $('.fsearch', bar), input = $('input', box);
  input.value = libUi.filter; box.classList.toggle('hidden', !libUi.search); $('[data-k="search"]', bar)?.classList.toggle('hidden', libUi.search);
  let wait = 0;
  input.addEventListener('input', () => { libUi.filter = input.value; libUi.placeN = 0; clearTimeout(wait); wait = setTimeout(() => { renderLibrary(); libScrollTo([]); }, 80); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); foldLibSearch(); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); libUi.filter = ''; setLibSearch(false); } });
  box.lastChild.onclick = () => { libUi.filter = ''; setLibSearch(false); };
  fbarRO.observe(bar);
  return bar;
}
function setLibSearch(open) {
  libUi.search = open; if (document.activeElement) document.activeElement.blur();
  renderLibrary();
  if (open) $('.dock .fsearch input', libDialog)?.focus();
}
// Search box put away, results kept (the list under the finger stays as it is)
function foldLibSearch() {
  libUi.search = false; const dock = $('.dock', libDialog); if (!dock) return;
  $('.fsearch', dock).classList.add('hidden'); $('input', dock).blur();
  const b = $('[data-k="search"]', dock); b.classList.remove('hidden'); b.classList.toggle('on', !!libUi.filter.trim());
}
// Back key, Escape: what is open in the library first → false when only the window is left
function libEnd() {
  if (!libDialog || !libDialog.open) return false;
  if (libUi.search) { foldLibSearch(); return true; }
  if (libUi.pick) { libUi.pick = null; renderLibrary(); return true; }
  return false;
}
// Entries of a list that match the search
const libHits = (names, text = (n) => n) => { const q = fold(libUi.filter.trim()); return q ? names.filter(n => fold(text(n)).includes(q)) : names; };
const libNone = (text) => h('p', { class: 'intro' }, libUi.filter.trim() ? 'Aucun résultat.' : text);
function newTemplate(kind) { libUi.filter = ''; libUi.search = false; startEdit(kind, ''); libScrollTo([]); }
function libStatusLine() { return syncUrl() ? syncStatusText() : 'Sauvegarde en ligne non configurée.'; }
// Re-renders the library window after a change, unless the user is typing in it (then only the
// status line is updated, so a background synchronization never wipes what is being typed).
function refreshLibrary() {
  if (!libDialog || !libDialog.open) return;
  const a = document.activeElement;
  if (libUi.edit || (a && libDialog.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && a.type !== 'search')) {
    const st = libDialog.querySelector('.libstatus'); if (st) st.textContent = libStatusLine();
    return;
  }
  renderLibrary();
}
function syncStatusText() {
  if (sync.busy) return 'Synchronisation…';
  if (sync.error) return 'Sauvegarde en ligne : ' + sync.error;
  if (syncPending()) return 'Sauvegarde en ligne : modifications en attente';
  if (sync.old) return `Sauvegarde en ligne : script à mettre à jour (${sync.old})`;
  return sync.at ? 'Sauvegardée en ligne le ' + new Date(sync.at).toLocaleString('fr-FR') : 'Sauvegarde en ligne configurée';
}
function libHome(body) {
  const usedTags = new Set(libUse('tag', it => cur(it, 'tags') || []).keys()).size;
  const n = (k) => libKeys(lib(), k).length;
  const subs = {
    tags: `${n('tags')} mot(s)-clé(s)` + (state.items.length ? ` · ${usedTags} utilisé(s) dans le dossier ouvert` : ''),
    faces: `${n('faces')} personne(s) reconnue(s)`,
    authors: `${n('authors')} auteur(s)`,
    renames: `${n('renames')} modèle(s)`,
    places: `${n('places')} modèle(s) · ${PLACE_F.reduce((s, f) => s + autoMem().seen[f].length, 0)} connu(s)`,
    filters: `${n('filters')} filtre(s)`,
    sync: !syncUrl() ? 'Non configurée' : sync.error ? 'Erreur : ' + sync.error : syncPending() ? 'Modifications en attente' : 'À jour',
  };
  body.append(h('div', { class: 'libtiles' }, LIB_SECTIONS.map(([k, label, ic, c]) =>
    h('button', { class: 'libtile ' + c, onclick: () => libGo(k) },
      h('span', { class: 'bub' }, icon(ic)), h('span', {}, h('b', {}, label), h('small', {}, subs[k]))))));
}

// --- Action sheet (large buttons, bottom of the screen on a phone)
function actionSheet(title, sub, actions, { cancel = 'Annuler' } = {}) {
  const d = openSheet();
  const close = () => { if (d.open) d.close(); };
  d.append(sheetHead(title, sub),
    ...actions.filter(Boolean).map(a => h('button', { class: 'sheetbtn' + (a.danger ? ' danger' : ''), disabled: a.disabled || null,
      onclick: () => { close(); setTimeout(a.run, 0); } }, icon(a.icon), h('span', {}, a.label), a.note ? h('span', { class: 'note' }, a.note) : null)),
    h('button', { class: 'sheetbtn cancel', onclick: close }, cancel));
  d.showModal();
  return d;
}
// One action to confirm → true, false when the sheet is closed otherwise.
// Question before one action → true / false (closed, « Annuler »). no: text of the other button, when it does something too
const askSheet = (title, sub, action, no) => new Promise(res => {
  let yes = false;
  const d = actionSheet(title, sub, [{ icon: 'check', ...action, run: () => { yes = true; res(true); } }], no ? { cancel: no } : {});
  d.classList.add('ask');
  d.addEventListener('close', () => setTimeout(() => { if (!yes) res(false); }, 50));
});
// Order and separator of a day as this device writes it: { order: ['day', 'month', 'year'], sep: '/' }
const DAY_SHAPE = (() => {
  const l = new Intl.DateTimeFormat(undefined, { day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date(2020, 10, 25));
  const order = l.map(x => x.type).filter(t => t === 'day' || t === 'month' || t === 'year'), at = l.findIndex(x => x.type === order[0]);
  return { order, sep: ((l[at + 1] || {}).value || '').trim().slice(0, 1) || '/' };
})();
const dayTyped = (iso) => { const [year, month, day] = iso.split('-'); return iso ? DAY_SHAPE.order.map(k => ({ year, month, day })[k]).join(DAY_SHAPE.sep) : ''; };
// « 05/03/2026 », « 5/3/26 », « 05032026 » → 2026-03-05; null when it is not a day
function dayParse(text) {
  const { order } = DAY_SHAPE; let l = text.match(/\d+/g) || [];
  if (l.length === 1 && (l[0].length === 6 || l[0].length === 8)) { let i = 0; l = order.map(k => l[0].slice(i, i += k === 'year' ? l[0].length - 4 : 2)); }
  if (l.length !== 3) return null;
  let [y, m, d] = ['year', 'month', 'day'].map(k => l[order.indexOf(k)]);
  if (y.length === 2) y = (Number(y) > new Date().getFullYear() % 100 + 1 ? '19' : '20') + y;
  if (y.length !== 4 || y < '1000' || m.length > 2 || d.length > 2) return null;
  const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === Number(d) ? `${y}-${pad(m)}-${pad(d)}` : null;
}
// A day: typed in the format of the device (separators put by themselves) or taken in the calendar → { el, input, get() → YYYY-MM-DD, '' or null }
function dayField(value, label) {
  const { order, sep } = DAY_SHAPE; let fresh = false;
  const cal = h('input', { type: 'date', class: 'daypick', tabindex: -1, 'aria-hidden': 'true', onchange: () => { input.value = dayTyped(cal.value); } });
  const input = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', value: dayTyped(value), 'aria-label': label,
    onfocus: () => { fresh = true; }, onclick: () => { if (fresh) input.select(); fresh = false; },
    oninput: (e) => {
      if (/^delete/.test(e.inputType || '') || input.selectionStart !== input.value.length) return;
      let out = '', n = 0, i = 0;
      for (const c of input.value) {
        const w = order[i] === 'year' ? 4 : 2;
        if (!/\d/.test(c)) { if (n && i < 2) { out += sep; i++; n = 0; } continue; }
        if (n === w) break; // the last one is full
        out += c; if (++n === w && i < 2) { out += sep; i++; n = 0; }
      }
      input.value = out;
    } });
  const open = () => { cal.value = dayParse(input.value) || value; input.blur(); try { cal.showPicker(); } catch { cal.focus(); cal.click(); } };
  return { input, get: () => input.value.trim() ? dayParse(input.value) : '',
    el: h('div', { class: 'row one dayfield' }, input, h('button', { class: 'ghost io', type: 'button', title: 'Calendrier', onclick: open }, icon('calendar')), cal) };
}
// A text to type → { v: text, k: scope chosen }, null when closed. o: { sub, value, label of the button, hint, options: values
// proposed, type: 'date' for a day (dayField), empty: may be empty, scopes: [[key, label]] (the first one chosen) }
const askText = (title, o = {}) => new Promise(res => {
  const day = o.type === 'date' ? dayField(o.value || '', title) : null;
  const d = openSheet({ cls: 'asktext', calm: !!day }); let out = null, k = o.scopes && o.scopes[0][0];
  const input = day ? day.input : h('input', { type: 'text', value: o.value || '', 'aria-label': o.hint || title, list: o.options ? 'dl-ask' : null });
  const go = () => { const v = day ? day.get() : input.value.trim(); if (v === null) toast('Cette date n\'existe pas.', 'error'); if (!v && !o.empty || v === null) return input.focus(); out = { v, k }; d.close(); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  const seg = () => segBtns(o.scopes, k, (v) => { k = v; const s = $('.seg', d); s.replaceWith(seg()); }, { attr: 'scope' });
  d.addEventListener('close', () => res(out));
  d.append(sheetHead(title, o.sub), h('div', { class: 'askbody' }, day ? day.el : h('label', { class: 'fl' }, o.hint || '', input), o.scopes ? seg() : null,
    o.options ? h('datalist', { id: 'dl-ask' }, o.options.map(v => h('option', { value: v }))) : null),
    h('div', { class: 'frow' }, h('button', { class: 'ghost', onclick: () => d.close() }, 'Annuler'), h('button', { 'data-k': 'ok', onclick: go }, icon('check'), o.label || 'Renommer')));
  d.showModal(); if (!day) { input.focus(); input.select(); }
});
const subTags = (n) => `${plural(n, 'sous-mot')}-clé${n > 1 ? 's' : ''}`;
const askDelete = (title, sub, label = 'Supprimer') => askSheet(title, sub, { icon: 'trash', label, danger: true });
const askReplace = (what) => askSheet(`Remplacer ${what} ?`, 'Il en existe déjà un du même nom.', { label: 'Remplacer' });
const askLose = (label, n = dirtyCount()) => askSheet('Abandonner les modifications ?', `${plural(n, 'photo')} modifiée${n > 1 ? 's' : ''} et non enregistrée${n > 1 ? 's' : ''}.`, { icon: 'undo', label, danger: true }, 'Garder les modifications');
// A change of the library that can also be made in the open photos
const askPhotosToo = (title, n) => askSheet(title, `${plural(n, 'photo')} à enregistrer ensuite.`, { label: n > 1 ? 'Changer aussi les photos' : 'Changer aussi la photo' }, 'Seulement la bibliothèque');
const moreBtn = (title, fn) => h('button', { class: 'more', title, onclick: (e) => { e.stopPropagation(); fn(); } }, icon('more'));
const useChip = (n, onclick) => n ? h('button', { class: 'use', title: 'Voir ces photos', onclick: (e) => { e.stopPropagation(); onclick(); } }, `${plural(n, 'photo')}`) : null;

// --- Usage in the open folder
// Keyword path (and every parent level) -> ids of the photos of the open folder that carry it.
const tagUsage = () => libUse('tags', it => { const s = new Set(); for (const t of cur(it, 'tags') || []) addLevels(s, t); return s; }, (l) => new Set(l.map(it => it.id)));
// Value → photos of the open folder that carry it, in one pass kept until a photo changes (never one pass per value: 36,000 photos)
const libUses = new Map();
function libUse(kind, of, end) {
  const root = peopleRoot(); let m = libUses.get(kind);
  if (m && m.v === dataVer && m.items === state.items && m.n === state.items.length && m.root === root) return m.map;
  const map = new Map(); for (const it of state.items) for (const k of new Set(of(it))) addTo(map, k, it);
  if (end) for (const [k, l] of map) map.set(k, end(l));
  libUses.set(kind, { v: dataVer, items: state.items, n: state.items.length, root, map }); return map;
}
const photosWithTag = (path) => state.items.filter(it => (cur(it, 'tags') || []).some(t => under(t, path)));
const photosWithAuthor = (a) => libUse('author', it => cur(it, 'author') || []).get(a) || [];
const photosWithPerson = (n) => libUse('person', it => {
  const root = personTag(''), out = []; for (const f of cur(it, 'faces') || []) if (f.name) out.push(f.name);
  for (const t of cur(it, 'tags') || []) if (t.startsWith(root)) out.push(t.slice(root.length));
  return out;
}).get(n) || [];

// --- Library editor: every list can be renamed, edited, reorganized and deleted from.
// Changes made here can also be applied, as pending edits, to the photos of the open folder.
const libUi = { open: new Set(), open2: new Set(), q2: '', edit: null, filter: '', search: false, drag: null, scope: 'all', pick: null, branches: [] }; // pick: Set of checked keywords (multi-selection)
// Two lists of keywords side by side (computer)
const libSplit = () => libTab === 'tags' && !isMobile() && innerWidth >= 900 && lsGet('pm.libSplit', '0') === '1';
async function addTagsAsked() {
  const ps = pickedTags(), l = await pickParent('Nouveau mot-clé', { sub: 'Choisissez où ranger.', at: ps.length === 1 ? ps[0] : '', id: 'addtagdlg', paths: treeTags(), names: true, ok: 'Ajouter' }); if (!l) return;
  libBatch(() => { for (const t of l) { addKnownTag(t); addLevels(libUi.open, t, false); } });
}
// An inline text field that applies on Enter (or the OK button) and cancels on Escape.
function inlineInput(value, onOk, { placeholder = '', list = null } = {}) {
  const input = h('input', { type: 'text', value, placeholder, class: 'grow', list });
  const ok = () => { const v = input.value.trim(); libUi.edit = null; if (v) onOk(v); renderLibrary(); };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); ok(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); libUi.edit = null; renderLibrary(); }
  });
  setTimeout(() => { input.focus(); input.select(); }, 0);
  return h('span', { class: 'inline row' }, input, h('button', { onclick: ok }, 'OK'),
    h('button', { class: 'ghost', onclick: () => { libUi.edit = null; renderLibrary(); } }, 'Annuler'));
}
const isEditing = (kind, key, mode) => libUi.edit && libUi.edit.kind === kind && libUi.edit.key === key && (!mode || libUi.edit.mode === mode);
const startEdit = (kind, key, mode, side = 'a') => { libUi.edit = { kind, key, mode, side }; renderLibrary(); };

// Applies f (old keyword -> new keyword, or null to remove) to the library and, if the user
// agrees, to the photos of the open folder. Every keyword below a changed one follows it.
// sure: already agreed for the photos too.
async function rewriteTags(change, what, rule, sure) {
  const memo = new Map(), f = (t) => { if (!memo.has(t)) memo.set(t, change(t)); return memo.get(t); };
  const keys = new Set(libKeys(lib(), 'tags'));
  for (const it of state.items) for (const t of cur(it, 'tags') || []) keys.add(t);
  const changes = [...keys].map(t => [t, f(t)]).filter(([t, n]) => n !== t);
  const touched = state.items.filter(it => (cur(it, 'tags') || []).some(t => f(t) !== t));
  if (touched.length && (sure || await askPhotosToo(`${what} aussi dans les photos ?`, touched.length))) {
    for (const it of touched) {
      const list = [];
      for (const t of cur(it, 'tags') || []) { const n = f(t); if (n && !list.includes(n)) list.push(n); }
      setEdit(it, 'tags', list);
    }
    afterEdit(touched);
  }
  libBatch(() => { for (const [t, n] of changes) { libDel('tags', t); if (n) libPut('tags', n); } });
  for (const t of [...state.knownTags]) {
    const n = f(t);
    if (n !== t) { state.knownTags.delete(t); if (n) addLevels(state.knownTags, n); }
  }
  for (const r of autoRules()) { const n = f(r.p); if (n && n !== r.p) libPut('autotags', r.k, { p: n, s: r.F.label }); }
  libBatch(() => { // what gives a keyword gives the new one
    const put = (kind, k, ch) => { const { t, ...e } = lib()[kind][k]; libPut(kind, k, { ...e, ...ch }); };
    for (const [k, e] of Object.entries(lib().autotags)) {
      if (e.del) continue;
      if (e.tag && f(e.tag) !== e.tag) { const n = f(e.tag); n ? put('autotags', k, { tag: n, p: e.p.replace(e.tag, n) }) : libDel('autotags', k); }
      if (k.startsWith('debut|') && f(e.p) && f(e.p) !== e.p) put('autotags', k, { p: f(e.p) });
      if (k.startsWith('regle|') && (e.do || []).some(a => a.f === 'tags' && f(a.v) !== a.v)) {
        const l = e.do.map(a => a.f === 'tags' ? { ...a, v: f(a.v) } : a).filter(a => a.v); l.length ? putRule({ id: k, any: e.any, if: e.if, do: l }) : libDel('autotags', k);
      }
    }
    for (const [k, e] of Object.entries(lib().places)) if (!e.del && e.tag && f(e.tag) !== e.tag) put('places', k, { tag: f(e.tag) || '' });
  });
  const apart = tagApart();
  if (apart.length) setTagApart(apart.map(([a, b]) => [f(a), f(b), a === b]).filter(([a, b, one]) => a && b && (one || a !== b)).map(([a, b]) => [a, b]));
  for (const o of [libUi.open, libUi.open2]) for (const p of [...o]) { const n = f(p); if (n && n !== p) o.add(n); }
  refreshLibrary();
  if (rule) askSaveTagRule(rule);
}
// --- Saved keyword changes. A rename, move, ungroup or deletion made in the library can be saved
// ("Enregistrer ce changement ?"); photos read later that still carry the old keyword then get the same
// change proposed (proposeTagRules). The change is kept in the deletion marker of the old keyword:
// tags[old] = { t, del: 1, rule: { to, kids } }, to = new path or null (removed), kids = where its
// sub-keywords go (a path, '' = first level, null = removed with it). It is therefore backed up and merged
// like any library entry (an Apps Script deployed before this feature keeps the extra field), and adding
// the keyword again (libPut with revive) replaces the marker, which forgets the change.
function tagRule(path) { const e = lib().tags[path]; return e && e.del && e.rule ? e.rule : null; }
function tagRuleRoots() { const c = lib().tags; return Object.keys(c).filter(k => c[k].del && c[k].rule).sort(byFr); }
// The closest saved change at keyword t or above it: { root, rule }, or null.
function ruleFor(t) {
  for (const k of levels(t).reverse()) { const r = tagRule(k); if (r) return { root: k, rule: r }; }
  return null;
}
function ruleStep(t, root, rule) {
  if (t === root) return rule.to || null;
  if (rule.kids == null) return null;
  return (rule.kids ? rule.kids + '/' : '') + t.slice(root.length + 1);
}
// What keyword t becomes (null = removed), following chained changes (A → B, then B → C gives C).
// only: Set of change roots allowed (all when omitted).
function ruleTarget(t, only) {
  let x = t; const seen = new Set();
  while (x) {
    const m = ruleFor(x);
    if (!m || seen.has(m.root) || (only && !only.has(m.root))) break;
    seen.add(m.root); x = ruleStep(x, m.root, m.rule);
  }
  return x;
}
function saveTagRule(path, rule) { lib().tags[path] = { t: libNow(), del: 1, rule }; libChanged(); }
function forgetTagRule(path) { if (tagRule(path)) { lib().tags[path] = { t: libNow(), del: 1 }; libChanged(); } }
function ruleText(root, rule) {
  if (rule.to) return `Renommer « ${root} » en « ${rule.to} »`;
  if (rule.kids != null) return `Retirer « ${root} » (ses sous-mots-clés remontent d'un niveau)`;
  return `Supprimer « ${root} »`;
}
function askSaveTagRule(rules) {
  if (Array.isArray(rules) && rules.length > 1) return actionSheet('Enregistrer ces changements ?',
    `Si une photo ouverte plus tard porte encore l'un de ces ${rules.length} mots-clés, je vous proposerai le même changement.`,
    [{ icon: 'check', label: 'Enregistrer ces changements', run: () => { for (const r of rules) saveTagRule(r.path, { to: r.to || null, kids: r.kids ?? null }); } }],
    { cancel: 'Ne pas enregistrer' });
  const { path, to, kids } = [].concat(rules)[0];
  const what = to ? `de le renommer en « ${to} »` : kids != null ? 'de le retirer (ses sous-mots-clés remontant d\'un niveau)' : 'de le supprimer';
  actionSheet('Enregistrer ce changement ?',
    `Si une photo ouverte plus tard porte encore « ${path} », je vous proposerai ${what}.`,
    [{ icon: 'check', label: 'Enregistrer ce changement', run: () => saveTagRule(path, { to: to || null, kids: kids ?? null }) }],
    { cancel: 'Ne pas enregistrer' });
}
// Photos still carrying keywords covered by saved changes: Map root -> { rule, photos: Set, pairs: Map(old -> new) }
function tagRuleGroups(items, skip) {
  const groups = new Map(), memo = new Map();
  if (!tagRuleRoots().length) return groups;
  for (const it of items) for (const t of cur(it, 'tags') || []) {
    if (!memo.has(t)) memo.set(t, ruleFor(t));
    const m = memo.get(t);
    if (!m || (skip && skip.has(m.root))) continue;
    if (!groups.has(m.root)) groups.set(m.root, { rule: m.rule, photos: new Set(), pairs: new Map() });
    const g = groups.get(m.root); g.photos.add(it); if (!g.pairs.has(t)) g.pairs.set(t, ruleTarget(t));
  }
  return groups;
}
// Sub-keywords concerned by a change, under its title
function rulePairs(root, g) {
  const pairs = [...g.pairs].sort((a, b) => byFr(a[0], b[0]));
  return pairs.length > 1 || pairs[0][0] !== root ? h('ul', { class: 'flat small muted' }, pairs.slice(0, 4).map(([a, b]) => h('li', {}, `${a} → ${b || 'retiré'}`)),
    pairs.length > 4 ? h('li', {}, `… et ${pairs.length - 4} autre(s)`) : null) : null;
}
// After reading photos: if some carry keywords covered by saved changes, offer to apply them (as pending edits).
let rulesDlg = null;
function proposeTagRules(items) {
  if (rulesDlg) return;
  const groups = tagRuleGroups(items, state.rulesSkipped);
  if (!groups.size) return;
  const checked = new Set(groups.keys());
  const skipRest = () => { for (const r of groups.keys()) if (!checked.has(r) || d.dataset.applied !== '1') state.rulesSkipped.add(r); };
  const d = rulesDlg = openSheet({ cls: 'wide', id: 'rulesdlg', backdrop: false, onClose: () => { skipRest(); rulesDlg = null; } });
  const draw = () => {
    d.textContent = '';
    const n = new Set([...groups].filter(([r]) => checked.has(r)).flatMap(([, g]) => [...g.photos])).size;
    d.append(sheetHead('Anciens mots-clés',
      'Ces mots-clés ont été modifiés dans la bibliothèque, mais des photos les portent encore. Les changements cochés sont ajoutés aux modifications en attente : rien n\'est écrit avant « Enregistrer ».'));
    const body = h('div', { class: 'pendbody' });
    for (const [root, g] of groups) {
      const cb = h('input', { type: 'checkbox', checked: checked.has(root) || null,
        onchange: () => { if (cb.checked) checked.add(root); else checked.delete(root); draw(); } });
      const k = g.photos.size;
      body.append(h('div', { class: 'card2 rule', 'data-root': root },
        h('div', { class: 'phead' },
          h('label', { class: 'grow rulelbl' }, cb, h('span', {}, h('b', {}, ruleText(root, g.rule)), h('span', { class: 'cnt' }, ` · ${plural(k, 'photo')}`))),
          h('button', { class: 'ghost small', onclick: () => { d.close(); showPhotos([...g.photos], `Mot-clé « ${root} »`); } }, 'Voir'),
          h('button', { class: 'ghost small', title: 'Ne plus proposer ce changement', onclick: () => { forgetTagRule(root); groups.delete(root); checked.delete(root); if (groups.size) draw(); else d.close(); } }, 'Oublier')),
        rulePairs(root, g)));
    }
    d.append(body, h('div', { class: 'frow' },
      h('button', { class: 'ghost', onclick: () => d.close() }, 'Pas maintenant'),
      h('button', { class: 'save', disabled: !checked.size || null, onclick: () => { d.dataset.applied = '1'; d.close(); applyTagRules(groups, checked); } },
        n ? `Appliquer (${plural(n, 'photo')})` : 'Appliquer')));
  };
  draw();
  d.showModal();
}
function applyTagRules(groups, checked) {
  const only = new Set(checked);
  const touched = new Set([...groups].filter(([r]) => only.has(r)).flatMap(([, g]) => [...g.photos]));
  for (const it of touched) {
    const list = [];
    for (const t of cur(it, 'tags') || []) { const x = ruleTarget(t, only); if (x && !list.includes(x)) list.push(x); }
    setEdit(it, 'tags', list);
  }
  afterEdit([...touched]);
  toast(`Mots-clés changés sur ${touched.size} photo(s). Cliquez sur « Enregistrer » pour écrire les fichiers.`, 'ok');
}

const under = (t, path) => t === path || t.startsWith(path + '/');
const cleanPath = (s) => s.split('/').map(x => x.trim()).filter(Boolean).join('/');
// Renames/moves keywords (pairs [from, to]; no from inside another), each with its sub-keywords.
// A target that already exists is merged with the moved keyword. what(pairs) = text for the confirmation.
function moveTags(pairs, what, sure) {
  pairs = pairs.map(([f, t]) => [f, cleanPath(t)]).filter(([f, t]) => t && t !== f);
  if (!pairs.length) return false;
  if (pairs.some(([f, t]) => under(t, f))) { toast('Impossible de ranger un mot-clé sous lui-même.', 'error'); return false; }
  rewriteTags(t => { for (const [f, to] of pairs) if (under(t, f)) return to + t.slice(f.length); return t; }, what(pairs),
    pairs.map(([path, to]) => ({ path, to, kids: to })), sure);
  for (const [, to] of pairs) { addLevels(libUi.open, to, false); addLevels(libUi.open2, to, false); }
  return true;
}
const relocateTag = (from, to) => moveTags([[from, to]], ([[f, t]]) => `Renommer « ${f} » en « ${t} »`);
// Several keywords put under one parent ('' = first level), each keeping its own name.
const relocateTags = (froms, parent) => {
  parent = cleanPath(parent);
  return moveTags(froms.map(f => [f, (parent ? parent + '/' : '') + leafOf(f)]),
    (ps) => ps.length === 1 ? `Renommer « ${ps[0][0]} » en « ${ps[0][1]} »` : `Ranger ces ${ps.length} mots-clés sous « ${parent || 'premier niveau'} »`);
};
// Checked keywords of the library tree (libUi.pick), without those already covered by a checked parent.
const pickedTags = () => { const p = [...(libUi.pick || [])]; return p.filter(x => !p.some(y => y !== x && under(x, y))).sort(byFr); };
const parentOf = (path) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
const leafOf = (path) => path.slice(path.lastIndexOf('/') + 1);

// Every keyword of the tree of the library: known ones and those of the open photos, with their parents
const treeTags = () => [...new Set([...allKnownTags(), ...tagUsage().keys()])].sort(byFr);
async function removePickedTags() {
  const ps = pickedTags(); if (!ps.length) return;
  const kids = treeTags().filter(t => ps.some(p => t !== p && under(t, p))).length, one = ps.length === 1;
  const what = one ? `« ${ps[0]} »` : `ces ${ps.length} mots-clés`;
  if (!await askDelete(`Supprimer ${what} de la bibliothèque ?`, [one ? '' : ps.join(', '), kids ? `avec ${subTags(kids)}` : ''].filter(Boolean).join(' · ') || null)) return;
  libUi.pick = null;
  rewriteTags(t => ps.some(p => under(t, p)) ? null : t, `Retirer ${what}`, ps.map(p => ({ path: p, to: null, kids: null })));
  renderLibrary();
}
// Where to put these keywords: the tree, with a search and « Créer le parent »
async function askMoveTags(froms) {
  const one = froms.length === 1, at = froms.every(f => parentOf(f) === parentOf(froms[0])) ? parentOf(froms[0]) : '';
  const to = await pickParent(one ? `Déplacer « ${leafOf(froms[0])} »` : `Déplacer ${froms.length} mots-clés`, { sub: 'Choisissez où ranger.', at, id: 'movetagdlg', leaf: one ? leafOf(froms[0]) : '',
    paths: treeTags().filter(t => !froms.some(f => under(t, f))), ok: 'Déplacer' });
  if (to !== null && relocateTags(froms, to)) { libUi.pick = null; renderLibrary(); }
}
// Keywords checked: what to do with them, over the bar (as for the faces in Personnes)
function libPickBar() {
  const ps = pickedTags(), n = ps.length, off = !n || null;
  return h('div', { class: 'ufbar libpick' }, h('b', { class: 'cnt' }, n > 1 ? `${n} mots-clés sélectionnés` : n ? `« ${leafOf(ps[0])} »` : 'Touchez des mots-clés'),
    h('div', { class: 'row acts' }, h('button', { disabled: off, onclick: () => askMoveTags(pickedTags()) }, icon('move'), 'Déplacer'),
      h('button', { class: 'ghost danger', disabled: off, onclick: removePickedTags }, icon('trash'), 'Supprimer'),
      h('button', { class: 'ghost', onclick: () => { libUi.pick = null; renderLibrary(); } }, icon('close'), 'Annuler')));
}

function libTags(body) {
  const libTagList = libKeys(lib(), 'tags');
  const usage = tagUsage();
  const exact = new Set(libTagList);
  for (const it of state.items) for (const t of cur(it, 'tags') || []) exact.add(t);
  const scope = state.items.length ? libUi.scope : 'all';
  const source = [...exact].filter(t => scope === 'all' || usage.has(t));
  const root = pathTree(source);
  const sideA = { k: 'a', open: libUi.open, q: () => libUi.filter }, sideB = { k: 'b', open: libUi.open2, q: () => libUi.q2 };
  libUi.branches = treeBranches(root);
  const total = (n) => [...n.kids.values()].reduce((s, k) => s + 1 + total(k), 0);
  const nUsed = (path) => (usage.get(path) || new Set()).size;

  const dropOn = (el, target) => {
    el.addEventListener('dragover', (e) => { if (libUi.drag && !under(target, libUi.drag)) { e.preventDefault(); el.classList.add('over'); } });
    el.addEventListener('dragleave', () => el.classList.remove('over'));
    el.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation(); el.classList.remove('over');
      const from = libUi.drag; libUi.drag = null;
      if (from && libUi.pick && libUi.pick.has(from)) { if (relocateTags(pickedTags(), target)) libUi.pick = null; renderLibrary(); }
      else if (from && !under(target, from)) relocateTag(from, (target ? target + '/' : '') + leafOf(from));
    });
  };
  const ungroup = async (n) => {
    if (!await askSheet(`Dégrouper « ${n.path} » ?`, `Ses sous-mots-clés remontent d'un niveau${exact.has(n.path) ? ' et « ' + leafOf(n.path) + ' » est supprimé' : ''}.`, { icon: 'ungroup', label: 'Dégrouper' })) return;
    const par = parentOf(n.path);
    rewriteTags(t => t === n.path ? null : t.startsWith(n.path + '/') ? (par ? par + '/' : '') + t.slice(n.path.length + 1) : t, `Dégrouper « ${n.path} »`,
      { path: n.path, to: null, kids: par });
  };
  const remove = async (n) => {
    const kids = total(n);
    if (!await askDelete(`Supprimer « ${n.path} » de la bibliothèque ?`, kids ? `avec ${subTags(kids)}` : null)) return;
    rewriteTags(t => under(t, n.path) ? null : t, `Retirer « ${n.path} »`, { path: n.path, to: null, kids: null });
  };
  const startPick = (path) => { libUi.pick = new Set(path ? [path] : []); libUi.edit = null; renderLibrary(); };
  const togglePick = (path, on) => { if (on) libUi.pick.add(path); else libUi.pick.delete(path); renderLibrary(); };
  const menu = (n, side) => {
    const used = nUsed(n.path), kids = n.kids.size > 0;
    actionSheet(leafOf(n.path), n.path !== leafOf(n.path) ? n.path : null, [
      { icon: 'eye', label: 'Voir les photos', note: state.items.length ? `${used} dans le dossier ouvert` : 'aucun dossier ouvert', disabled: !used,
        run: () => showPhotos(photosWithTag(n.path), `Mot-clé « ${n.path} »`) },
      { icon: 'rename', label: 'Renommer', run: () => startEdit('tags', n.path, 'rename', side.k) },
      { icon: 'move', label: 'Déplacer / ranger sous…', run: () => askMoveTags([n.path]) },
      { icon: 'plus', label: 'Ajouter un sous-mot-clé', run: () => startEdit('tags', n.path, 'add', side.k) },
      { icon: 'selectall', label: 'Sélectionner plusieurs', run: () => startPick(n.path) },
      kids ? { icon: 'ungroup', label: 'Dégrouper', note: 'les sous-mots-clés remontent', run: () => ungroup(n) } : null,
      { icon: 'trash', label: kids ? 'Supprimer avec ses sous-mots-clés' : 'Supprimer', danger: true, run: () => remove(n) },
    ]);
  };
  // Right list: where to drop, no check boxes
  const editingAt = (n, side) => isEditing('tags', n.path) && libUi.edit.side === side.k;
  const draw = (m, side) => treeList(m, { matches: treeMatcher(side.q()), isOpen: (n) => side.open.has(n.path) || !!side.q().trim() || (side === sideA && scope === 'used'),
    onToggle: (n) => { flipIn(side.open, n.path); renderLibrary(); },
    node: (n, hasKids) => {
      const pick = libUi.pick, covered = pick && [...pick].some(p => p !== n.path && under(n.path, p)), editing = editingAt(n, side);
      return { cls: pick && (pick.has(n.path) || covered) ? ' on' : '',
        attrs: { 'data-path': n.path, draggable: isMobile() || editing || (pick && !pick.has(n.path)) ? null : 'true',
          onclick: (e) => { if (!editing && (!pick || side === sideB) && hasKids && e.target.closest('.lbl')) { flipIn(side.open, n.path); renderLibrary(); } } },
        after: (row) => {
          row.addEventListener('dragstart', (e) => { libUi.drag = n.path; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', n.path); });
          row.addEventListener('dragend', () => { libUi.drag = null; });
          dropOn(row, n.path);
        } };
    },
    row: (n, open, hasKids) => {
      let label;
      const pick = side === sideA && libUi.pick, covered = pick && [...pick].some(p => p !== n.path && under(n.path, p)), editing = editingAt(n, side);
      if (pick) label = h('label', { class: 'lbl pk' + (exact.has(n.path) ? '' : ' group'), title: n.path },
        h('input', { type: 'checkbox', checked: pick.has(n.path) || covered || null, disabled: covered || null, onchange: (e) => togglePick(n.path, e.target.checked) }),
        h('span', { class: 'nm' }, leafOf(n.path)), hasKids ? h('span', { class: 'cnt' }, ` ${total(n)}`) : null);
      else if (editing && isEditing('tags', n.path, 'rename')) label = inlineInput(leafOf(n.path), (v) => relocateTag(n.path, (parentOf(n.path) ? parentOf(n.path) + '/' : '') + v), { placeholder: 'Nouveau nom' });
      else if (editing) label = h('span', { class: 'grow' }, h('div', { class: 'small muted' }, `Nouveau sous-mot-clé de « ${leafOf(n.path)} » :`),
        inlineInput('', (v) => { addKnownTag(n.path + '/' + cleanPath(v)); libUi.open.add(n.path); }, { placeholder: 'Sous-mot-clé' }));
      else label = h('span', { class: 'lbl' + (exact.has(n.path) ? '' : ' group'), title: n.path, ondblclick: () => startEdit('tags', n.path, 'rename', side.k) }, leafOf(n.path),
        hasKids ? h('span', { class: 'cnt' }, ` ${total(n)}`) : null);
      return [label,
        editing ? null : useChip(nUsed(n.path), () => showPhotos(photosWithTag(n.path), `Mot-clé « ${n.path} »`)),
        editing || pick ? null : moreBtn('Actions', () => menu(n, side))].filter(Boolean);
    } });
  const usedCount = [...exact].filter(t => usage.has(t)).length;
  const seg = segBtns([['all', `Tous (${exact.size})`], ['used', `Dans le dossier ouvert (${usedCount})`, state.items.length ? null : 'Ouvrez d\'abord un dossier', !state.items.length]],
    scope, (v) => { libUi.scope = v; renderLibrary(); });
  const tree = source.length ? h('div', { class: 'card2' }, root.size && treeKeys(root).some(k => treeMatcher(libUi.filter)(root.get(k))) ? draw(root, sideA) : libNone(''))
    : h('p', { class: 'intro' }, scope === 'used' ? 'Aucun mot-clé sur les photos du dossier ouvert.' : 'Aucun mot-clé pour l\'instant : ouvrez un dossier ou ajoutez-en.');
  const zone = () => { const z = h('div', { class: 'rootzone' }, 'Déposer ici un mot-clé pour le mettre au premier niveau'); dropOn(z, ''); return z; };
  let main = body;
  if (libSplit()) {
    const all = pathTree(exact), box = h('div', { class: 'card2' }), search = h('input', { type: 'search', value: libUi.q2, placeholder: 'Rechercher', 'aria-label': 'Rechercher dans la liste de droite', 'data-k': 'right' });
    const right = () => box.replaceChildren(draw(all, sideB)); right();
    search.addEventListener('input', () => { libUi.q2 = search.value; right(); });
    main = h('div', { class: 'libcol' }, ...body.childNodes);
    body.append(main, h('div', { class: 'libcol', id: 'libright' }, h('div', { class: 'coltop' }, h('div', { class: 'row find' }, searchBox(search), treeFoldBtn(() => treeBranches(all), libUi.open2, renderLibrary)), zone()), box));
  }
  main.append(seg, tree, source.length ? zone() : '');
  if (isMobile() && !libUi.pick) onLongPress(main, (row) => startPick(row.dataset.path), '.node'); // as on a photo
  const roots = tagRuleRoots();
  if (roots.length) main.append(h('div', { class: 'card2 rules' },
    h('div', { class: 'phead' }, h('b', { class: 'grow' }, `Changements enregistrés (${roots.length})`)),
    h('p', { class: 'small muted', style: 'margin: 0 6px 4px' }, 'Proposés quand une photo porte encore l\'ancien mot-clé. Ajouter de nouveau un ancien mot-clé oublie son changement.'),
    h('ul', { class: 'flat' }, roots.map(r => h('li', {}, h('span', { class: 'grow' }, ruleText(r, tagRule(r))),
      h('button', { class: 'ghost small', onclick: () => forgetTagRule(r) }, 'Oublier'))))));
}

const photosWithFace = (n) => state.items.filter(it => (cur(it, 'faces') || []).some(f => f.name === n));
function renameFaceIn(items, from, to) { for (const it of items) setFaces(it, (cur(it, 'faces') || []).map(f => f.name === from ? { ...f, name: to } : f)); }
// New name for a person, an author, a place: in these photos and in the library (from: Bibliothèque, menu of a group)
function renamePersonIn(items, from, to) {
  renameFaceIn(items.filter(it => (cur(it, 'faces') || []).some(f => f.name === from)), from, to);
  swapTag(items, personTag(from), personTag(to));
}
function swapTag(items, from, to) { // to: null = taken off
  for (const it of items) { const l = cur(it, 'tags') || []; if (l.includes(from)) setEdit(it, 'tags', [...new Set(l.map(t => t === from ? to : t))].filter(Boolean)); }
}
function renamePerson(from, to, items) {
  renamePersonIn(items, from, to); joinLearned(from, to);
  const pf = personTag(from), pt = personTag(to);
  if (lib().tags[pf] && !lib().tags[pf].del) { libDel('tags', pf); libPut('tags', pt); }
  if (items.length) afterEdit(items);
}
const setAuthorIn = (items, from, to) => { for (const it of items) setEdit(it, 'author', [...new Set((cur(it, 'author') || []).map(a => a === from ? to : a))].filter(Boolean)); };
function renameAuthor(from, to, items) {
  setAuthorIn(items, from, to); libDel('authors', from); state.knownAuthors.delete(from); addKnownAuthor(to); camsRenamed(from, to);
  if (items.length) afterEdit(items);
}
const setPlaceIn = (items, f, v) => { for (const it of items) setEdit(it, 'place', { ...EMPTY_PLACE, ...cur(it, 'place'), [f]: v, ...(f === 'country' && !v ? { countryCode: '' } : {}) }); };
function renamePlace(f, known, to, items) { // known: entries of autoMem().seen[f]
  libBatch(() => { for (const x of known) { // the link first: the keyword stays on the photos
    const link = linkOf(f, x.v); if (link && link.tag && !linkOf(f, to)) putLink(f, to, link.tag);
    const { t, ...e } = lib().autotags[x.key]; libDel('autotags', x.key);
    libPut('autotags', seenKey(f, { [f]: to, city: x.w[0], country: x.w[2] }), { ...e, p: to });
  } });
  setPlaceIn(items, f, to); if (items.length) afterEdit(items);
}

// Learned faces of one name given to another (united when both have some)
function joinLearned(from, to) {
  const e = lib().faces[from], ex = lib().faces[to]; if (!e || e.del) return;
  libDel('faces', from);
  libPut('faces', to, { d: mergeDescriptors(ex && !ex.del ? ex.d : [], e.d), ...(ex && !ex.del && ex.x ? { x: ex.x } : {}) });
}

// --- What the library remembers besides the lists: kept in the collection autotags under prefixed keys (a collection the
// deployed script already knows, so it is backed up without touching the script). s and p = the two columns of the sheet.
//   apart|…       branches never compared (tagApart())
//   lien|f|value  { tag } place value → keyword, or { no: 1 } = never asked again
//   vu|f|value|…  { w: [city, state, country, countryCode] } every place name met, with what it is in
//   regle|id      { any, if: [{ f, op, v }], do: [{ f, v }] }
//   evt|id        { a, b, tag, k } trip or event named (dates), or { a, b, no: 1 } put aside
//   dossier|…     { k, l: [paths] } folders whose names are not compared (folderAudit())
//   abr|kind|n    { v, n } short name of an author or a camera in file names (openAbbr())
//   debut|k     { p } keyword under which trips / events are put
//   appar|camera { c, who: [authors] } whose camera it is, told by the user (camScan())
//   okapp|camera|author { c, a, d: [days] } photos of this author with this camera that are right (a = '': without author, left so)
//   coin|id       { lat, lon, no: 1 } frequent place not to be named
//   boite         { off: [kinds] } kinds of proposals not wanted
//   langues       { d, by: { code: language } } language of the names of cities and regions (nameLang())
//   infos         { on, rows: [{ k, t, br }] } infos under the name in the large view (viewInfo())
//   ign|c·t·d|nn  { m: { photo: [seconds, choice or 0] } } « Ignorer » of Vérifier, À traiter, Doublons (ignPut())
//   reglages|pc   { v: { pm.key: text } } settings of the page on the computer (settingsUp())
//   dossier| and ign|d| : phone only, never online (phoneOnly())
const PLACE_F = ['sublocation', 'city', 'state', 'country'];
const PLACE_L = { sublocation: 'Lieu', city: 'Ville', state: 'Région', country: 'Pays' };
let autoMemo = null;
function autoMem() {
  const L = lib();
  if (autoMemo && autoMemo.L === L && autoMemo.rev === libRev) return autoMemo;
  const m = { L, rev: libRev, links: new Map(), seen: Object.fromEntries(PLACE_F.map(f => [f, []])), rules: [], events: [], corners: [], habits: [], off: [], cams: new Map(), camOk: new Map() };
  for (const [k, e] of Object.entries(L.autotags)) {
    if (e.del) continue;
    const i = k.indexOf('|'), kind = i < 0 ? k : k.slice(0, i), rest = k.slice(i + 1);
    if (kind === 'lien') m.links.set(rest, e);
    else if (kind === 'vu') { const f = rest.slice(0, rest.indexOf('|')); if (m.seen[f]) m.seen[f].push({ key: k, v: e.p, w: e.w || [] }); }
    else if (kind === 'regle') m.rules.push({ id: k, any: !!e.any, if: e.if || [], do: e.do || [] });
    else if (kind === 'evt') m.events.push({ id: k, a: dtMs(e.a), b: dtMs(e.b), tag: e.tag || '', no: !!e.no });
    else if (kind === 'coin') m.corners.push(e);
    else if (kind === 'appar') { if ((e.who || []).length) m.cams.set(rest, e); }
    else if (kind === 'okapp') m.camOk.set(rest, new Set(e.d || []));
    else if (k === 'boite') m.off = e.off || [];
  }
  for (const [name, e] of Object.entries(L.places)) if (!e.del && e.r > 0 && e.gps) m.habits.push({ name, ...e });
  return autoMemo = m;
}
// A city found offline (geoSearch), as the lists of places show it
const cityResult = (r) => ({ lat: r.lat, lon: r.lon, label: r.city, sub: [r.region, r.country].filter(Boolean).join(', ') });
const EMPTY_PLACE = { sublocation: '', city: '', state: '', country: '', countryCode: '' };
// Fills the empty names of a photo's place → something changed
function fillPlaceOf(it, o) {
  const was = { ...EMPTY_PLACE, ...(cur(it, 'place') || {}) }, pl = { ...was };
  for (const k of Object.keys(EMPTY_PLACE)) if (!pl[k] && o[k]) pl[k] = o[k];
  if (same(was, pl)) return false;
  setEdit(it, 'place', pl); return true;
}
function tagsMore(it, tags) {
  const has = cur(it, 'tags') || [], add = [...new Set(tags)].filter(t => t && !has.includes(t)); if (!add.length) return;
  putTags(it, [...has, ...add]); add.forEach(t => addKnownTag(t));
}

// --- Choices made photo by photo (« Ignorer »), in the library so that they are backed up and found on the other device.
// A photo is known by its file name, the only thing the phone and the computer share. IGN_LOTS lots per kind (one entry
// per photo would be too much); libMerge() takes the latest choice of each photo.
// kind c: Vérifier, t: À traiter ({ problem or proposal: 'mark mark' }); d: Doublons (key « a|b », 1).
const IGN_LOTS = 32, IGN_SAYS = { c: 'Vérifier : ignorés', t: 'À traiter : ignorés', d: 'Doublons : ignorés' };
function tinyMark(s) { let n = 2166136261; for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 16777619); return (n >>> 0).toString(36); }
const ignName = (it) => it.name.normalize('NFC').toLowerCase();
const ignLot = (kind, key) => `ign|${kind}|${parseInt(tinyMark(key), 36) % IGN_LOTS}`;
const ignLots = (kind) => Array.from({ length: IGN_LOTS }, (_, i) => lib().autotags[`ign|${kind}|${i}`]).filter(e => e && !e.del && e.m);
const ignAny = (kind) => ignLots(kind).some(e => Object.values(e.m).some(x => x[1]));
function ignGet(kind, key) { const e = lib().autotags[ignLot(kind, key)]; return e && !e.del && e.m && Object.hasOwn(e.m, key) ? e.m[key][1] || null : null; }
function ignHas(kind, it, k, sig) { const v = ignGet(kind, ignName(it)); return !!v && !!v[k] && v[k].split(' ').includes(tinyMark(sig)); }
function ignPut(kind, changes) { // Map(key → choice, 0: none)
  if (!changes.size) return;
  const c = lib().autotags, lots = new Map(), s = Math.floor(Date.now() / 1000), calm = autoMemo && autoMemo.L === lib() && autoMemo.rev === libRev;
  for (const [key, v] of changes) { const id = ignLot(kind, key); let m = lots.get(id); if (!m) lots.set(id, m = { ...((c[id] || {}).m || {}) }); m[key] = [s, v]; }
  for (const [id, m] of lots) c[id] = { t: libNow(), s: IGN_SAYS[kind], m };
  libChanged(); if (calm) autoMemo.rev = libRev; // nothing autoMem() reads
}
function ignAdd(kind, list) { // [photo, problem or proposal, its signature]
  const m = new Map();
  for (const [it, k, sig] of list) {
    const n = ignName(it), v = { ...(m.get(n) || ignGet(kind, n) || {}) }, has = v[k] ? v[k].split(' ') : [], x = tinyMark(sig);
    if (!has.includes(x)) v[k] = [...has, x].slice(-4).join(' '); // several: photos of the same name
    m.set(n, v);
  }
  ignPut(kind, m);
}
const ignBack = (kind, items) => ignPut(kind, new Map(items.map(ignName).filter(n => ignGet(kind, n)).map(n => [n, 0])));
// A photo renamed keeps its choices (all the renames of a save at once), ignored faces too
let ignRen = null;
function ignFollow(from, to) {
  if (from === to || !from) return;
  if (!ignRen) { ignRen = new Map(); setTimeout(() => { const m = ignRen; ignRen = null; ignRenamed(m); }, 0); }
  ignRen.set(from, to);
}
function ignRenamed(map) {
  const low = new Map([...map].map(([a, b]) => [a.normalize('NFC').toLowerCase(), b.normalize('NFC').toLowerCase()]));
  origFollow(low);
  libBatch(() => {
    for (const kind of ['c', 't']) ignPut(kind, new Map([...low].map(([a, b]) => [b, ignGet(kind, a)]).filter(([, v]) => v)));
    const pairs = new Map();
    for (const e of ignLots('d')) for (const [key, x] of Object.entries(e.m)) { if (!x[1]) continue; const l = key.split('|'); if (l.some(n => low.has(n))) pairs.set(l.map(n => low.get(n) || n).sort().join('|'), 1); }
    ignPut('d', pairs);
    const c = lib().nofaces; let n = 0;
    for (const [k, e] of Object.entries(c)) { const i = k.lastIndexOf('#'), to = !e.del && map.get(k.slice(0, i)); if (to) { c[to + k.slice(i)] = { ...e, t: libNow() }; n++; } }
    if (n) libChanged();
  });
}
// Choices kept on the device before (kv checkOff, todoOff, dupOff): taken into the library as their photos are met
let ignOld = null;
async function ignTake() {
  if (!ignOld) ignOld = { c: (await idbGet('checkOff')) || {}, t: (await idbGet('todoOff')) || {}, d: (await idbGet('dupOff')) || [] };
  const o = ignOld; if (!state.items.length || (!Object.keys(o.c).length && !Object.keys(o.t).length && !o.d.length)) return;
  const by = new Map(state.items.map(it => [ckKey(it), it])), gone = [];
  libBatch(() => {
    for (const kind of ['c', 't']) {
      const l = []; let n = 0;
      for (const [key, v] of Object.entries(o[kind])) { const it = by.get(key); if (!it) continue; for (const [k, sig] of Object.entries(v)) l.push([it, k, sig]); delete o[kind][key]; n++; }
      if (n) { ignAdd(kind, l); gone.push([kind === 'c' ? 'checkOff' : 'todoOff', o[kind]]); }
    }
    const pairs = new Map(), left = o.d.filter(p => {
      for (let i = p.indexOf('|'); i > 0; i = p.indexOf('|', i + 1)) { const a = by.get(p.slice(0, i)), b = by.get(p.slice(i + 1)); if (a && b) { pairs.set(dupKey(a, b), 1); return false; } }
      return true;
    });
    if (pairs.size) { ignPut('d', pairs); o.d = left; gone.push(['dupOff', left]); }
  });
  if (gone.length) { await libStore(); for (const [k, v] of gone) await idbSet(k, v); }
}

// --- Settings of this device: those of the computer go online with the library, those of the app in its file only.
// Left out: what is not a choice (states, last place seen) and the key of the online backup.
const SET_ID = 'reglages|pc';
const SET_SKIP = new Set(['lib', 'faceLib', 'tagApart', 'syncUrl', 'syncKey', 'syncAt', 'tfBackend', 'checkTry', 'dupReady', 'nightPlan', 'faceRev', 'todoTold', 'cachePrune', 'lastAuthor', 'phone.path', 'phone.album', 'setOwn', 'fileAt', 'fileMark', 'fileHold', 'fileError'].map(k => 'pm.' + k));
const isSetting = (k) => k.startsWith('pm.') && !SET_SKIP.has(k);
async function settingsNow() {
  const v = {}; for (const k of Object.keys(localStorage).filter(isSetting).sort()) v[k] = lsGet(k, '');
  if (!apkIndex()) return { v };
  const [f, st] = await Promise.all([idx('idxFolders'), idx('idxStatus')]);
  return { v, x: (f.excluded || []).map(e => String(e).replace(/\/$/, '')).sort(), bg: st.bg !== false };
}
const settingsOnline = () => { const e = !window.PhotosMetaApk && lib().autotags[SET_ID]; return e && !e.del && e.v ? e : null; };
// Sent when they changed. A device that never took nor sent any does not write over those found online: the user chooses.
async function settingsUp() {
  if (window.PhotosMetaApk || isMobile() || !syncUrl() || !sync.lastPull) return;
  const e = settingsOnline();
  if (e && lsGet('pm.setOwn', '') !== '1') {
    if (!sync.told) { sync.told = true; toast('Des réglages sont sauvegardés en ligne', '', { label: 'Voir', run: () => openLibrary('sync') }); }
    return;
  }
  let s; try { s = await settingsNow(); } catch (x) { console.warn('settings', x); return; }
  lsSet('pm.setOwn', '1');
  libPut('autotags', SET_ID, { s: 'Réglages de l\'ordinateur', ...s });
}
// all = false: only what this device has not set
async function settingsTake(s, all) {
  if (!s || !s.v) return;
  if (all) for (const k of Object.keys(localStorage)) if (isSetting(k) && !(k in s.v)) localStorage.removeItem(k);
  for (const [k, v] of Object.entries(s.v)) if (isSetting(k) && typeof v === 'string' && (all || lsGet(k, null) == null)) lsSet(k, v);
  if (!all && s.v['pm.alb.dates']) try { lsSet('pm.alb.dates', JSON.stringify({ ...JSON.parse(s.v['pm.alb.dates']), ...lsJson('pm.alb.dates', {}) })); } catch { /* left as here */ } // a list: completed too
  lsSet('pm.setOwn', '1');
  if (!apkIndex()) return;
  const was = new Set(((await idx('idxFolders')).excluded || []).map(e => String(e).replace(/\/$/, '')));
  for (const rel of s.x || []) if (!was.has(rel)) await idx('idxExclude', { rel, on: true });
  if (all && s.x) for (const rel of was) if (!s.x.includes(rel)) await idx('idxExclude', { rel, on: false });
  if (s.bg != null && all) await idx('idxBackground', { on: !!s.bg });
}
const busyForRestore = () => { if (!dirtyCount() && !state.saving) return false; toast('Enregistrez d\'abord les modifications en attente.', 'error'); return true; };
async function pageAgain() { clearTimeout(libTimer); await libStore(); location.reload(); }

// --- Backup in a folder of the phone (app): the library with every choice, and the settings, in one file written over
// once a day, when the app is opened and something changed. Paramètres ▸ Téléphone.
const FILE_NAME = 'Photos-meta sauvegarde.json', FILE_EVERY = 20 * 3600e3;
async function fileDir() { const d = await idbGet('fileDir'), apk = window.PhotosMetaApk; return d && apk && apk.revive ? apk.revive(d) : null; }
const fileText = async () => { const body = JSON.stringify({ lib: lib(), settings: await settingsNow() }); return { body, mark: tinyMark(body) + body.length }; };
async function fileBackup({ asked = false } = {}) {
  if (NIGHT || !apkIndex()) return false;
  const dir = await fileDir(); if (!dir) return false;
  if (!asked && (lsGet('pm.fileHold', '') || Date.now() - Number(lsGet('pm.fileAt', 0)) < FILE_EVERY)) return false;
  try {
    await ignTake();
    const { body, mark } = await fileText();
    if (asked || mark !== lsGet('pm.fileMark', '')) {
      const blob = new Blob([`{"app":"Photos-meta","v":1,"at":${Date.now()},`, body.slice(1)], { type: 'application/json' });
      const f = await dir.getFileHandle(FILE_NAME, { create: true }); await writeFile(f, blob);
      if ((await f.getFile()).size !== blob.size) throw new Error('fichier incomplet');
      lsSet('pm.fileMark', mark);
    }
    lsSet('pm.fileAt', String(Date.now())); localStorage.removeItem('pm.fileError'); localStorage.removeItem('pm.fileHold');
    if (asked) toast('Sauvegarde enregistrée.', 'ok');
    return true;
  } catch (e) {
    lsSet('pm.fileError', e.message || String(e)); toast('Sauvegarde dans le dossier impossible : ' + e.message, 'error');
    return false;
  }
}
async function fileRead(dir) {
  let f; try { f = await (await dir.getFileHandle(FILE_NAME)).getFile(); } catch (e) { if (e.name === 'NotFoundError') return null; throw e; }
  let j = null; try { j = JSON.parse(await f.text()); } catch { /* told below */ }
  if (!j || j.app !== 'Photos-meta' || !j.lib) throw new Error('fichier illisible');
  return j;
}
async function chooseFileDir() {
  let dir; try { dir = await window.showDirectoryPicker({ mode: 'readwrite' }); } catch (e) { if (e.name !== 'AbortError') toast(e.message, 'error'); return; }
  let j = null, bad = false; try { j = await fileRead(dir); } catch { bad = true; }
  await idbSet('fileDir', dir); for (const k of ['fileAt', 'fileMark', 'fileError']) localStorage.removeItem('pm.' + k);
  if (!j && !bad) { await fileBackup({ asked: true }); return; }
  lsSet('pm.fileHold', '1'); // nothing is written over it before the user has chosen
  if (bad) { if (await askReplace(`« ${FILE_NAME} », illisible`)) await fileBackup({ asked: true }); return; }
  fileRestore(j, true);
}
function fileRestore(j, found) {
  const n = LIB_KINDS.reduce((a, k) => a + libKeys(libNormalize(j.lib), k).length, 0);
  const run = async (all) => {
    if (busyForRestore()) return;
    if (all && !await askSheet('Tout remplacer par la sauvegarde ?', `Ce qui a été ajouté depuis disparaît${syncUrl() ? ', aussi dans la sauvegarde en ligne et sur l\'ordinateur' : ''}. Les photos ne changent pas.`, { icon: 'undo', label: 'Tout remplacer', danger: true })) return;
    try {
      const from = libNormalize(j.lib);
      if (all) for (const k of LIB_KINDS) {
        const c = lib()[k];
        for (const key of Object.keys(c)) if (!c[key].del && !from[k][key]) c[key] = { t: libNow(), del: 1 };
        for (const [key, e] of Object.entries(from[k])) c[key] = { ...e, t: libNow() };
      } else libData = libMerge(lib(), from);
      await settingsTake(j.settings, all);
      localStorage.removeItem('pm.fileHold'); await pageAgain();
    } catch (e) { toast('Restauration impossible : ' + e.message, 'error'); }
  };
  actionSheet(found ? 'Une sauvegarde existe dans ce dossier' : 'Restaurer la sauvegarde', `${fmtStamp(j.at)} · ${plural(n, 'élément')} et les réglages`, [
    { icon: 'plus', label: 'Compléter', note: 'ajoute ce qui manque ici', run: () => run(false) },
    { icon: 'undo', label: 'Tout remplacer', note: 'comme ce jour-là', danger: true, run: () => run(true) },
    found ? { icon: 'install', label: 'Garder les données d\'ici', note: 'fichier remplacé', run: () => fileBackup({ asked: true }) } : null]);
}
async function fileBox(redraw) {
  const dir = await fileDir(), at = Number(lsGet('pm.fileAt', 0)), bad = lsGet('pm.fileError', '');
  const says = !dir ? 'Un fichier avec la bibliothèque, vos choix et vos réglages, une fois par jour' : [`« ${dir.name} »`, bad ? `échec : ${bad}` : lsGet('pm.fileHold', '') ? 'en attente de votre choix' : at ? fmtStamp(at) : '—'].join(' · ');
  const go = (run) => async () => { await run(); redraw(); };
  return [h('div', { class: 'fsub' }, 'Sauvegarde dans un dossier'), h('div', { class: 'small muted', id: 'file-says' }, says),
    h('div', { class: 'row one', id: 'file-row' }, h('button', { class: 'ghost', 'data-k': 'dir', onclick: go(chooseFileDir) }, dir ? null : icon('folder'), dir ? 'Dossier' : 'Choisir le dossier'),
      dir ? h('button', { class: 'ghost', 'data-k': 'now', onclick: go(async () => { if (lsGet('pm.fileHold', '')) { const j = await fileRead(dir).catch(() => null); if (j) return fileRestore(j, true); } await fileBackup({ asked: true }); }) }, 'Sauvegarder') : null,
      dir ? h('button', { class: 'ghost', 'data-k': 'back', onclick: go(async () => { try { const j = await fileRead(dir); j ? fileRestore(j) : toast('Aucune sauvegarde dans ce dossier.', 'error'); } catch (e) { toast('Sauvegarde illisible : ' + e.message, 'error'); } }) }, 'Restaurer') : null)];
}

// History of the place names. explicit = typed by the user (brings back a name taken off the list).
const placeRaw = new Set();
const seenKey = (f, pl) => ['vu', f, fold(pl[f]), ...(f === 'country' ? [] : f === 'city' || f === 'state' ? [fold(pl.country)] : [fold(pl.city), fold(pl.country)])].join('|');
function learnPlaces(items, explicit = false) {
  const todo = [];
  for (const it of items) {
    const pl = cur(it, 'place'); if (!pl) continue;
    const raw = PLACE_F.map(f => pl[f] || '').join('\n') + '\n' + (pl.countryCode || '');
    if (placeRaw.has(raw) && !explicit) continue;
    placeRaw.add(raw); todo.push({ ...EMPTY_PLACE, ...pl });
  }
  if (todo.length) learnPlaceNames(todo, explicit);
}
function learnPlaceNames(todo, explicit) {
  libBatch(() => {
    for (const pl of todo) for (const f of PLACE_F) {
      if (!pl[f]) continue;
      const k = seenKey(f, pl), e = lib().autotags[k], w = [f === 'sublocation' ? pl.city : '', f === 'sublocation' || f === 'city' ? pl.state : '', f === 'country' ? '' : pl.country, pl.countryCode];
      if (e && !explicit && (e.del || w.every((x, i) => !x || (e.w || [])[i]))) continue;
      const old = e && !e.del ? e : null;
      libPut('autotags', k, { s: PLACE_L[f] + ' connu' + (f === 'city' || f === 'state' ? 'e' : ''), p: old && !explicit ? old.p : pl[f], w: w.map((x, i) => (explicit && x) || (old && (old.w || [])[i]) || x) });
    }
  });
}
// Suggestions of a place field: known names, with what they are in; the empty fields around are filled with it
function suggestPlaces(fields, can, picked) {
  for (const f of PLACE_F) {
    const el = fields[f]; if (!el) continue;
    if (!el.setSuggest) attachSuggest(el);
    el.more = () => autoMem().seen[f].map(({ v, w }) => ({ v, text: [v, ...w.slice(0, 3)].filter((x, i, l) => x && l.indexOf(x) === i).join(' › '), run: () => {
      el.value = v; picked(f);
      ['city', 'state', 'country', 'countryCode'].forEach((k, i) => { if (k !== f && w[i] && !fields[k].value.trim() && can(k)) { fields[k].value = w[i]; picked(k); } });
    } }));
  }
}

// Place value → keyword. The keyword follows the field (withAutoTags); asked once per value, when a keyword has that name.
const linkKey = (f, v) => `lien|${f}|${fold(v)}`;
const linkOf = (f, v) => autoMem().links.get(`${f}|${fold(v)}`);
function putLink(f, v, tag) { libPut('autotags', linkKey(f, v), tag ? { tag, s: `${PLACE_L[f]} → mot-clé`, p: `${v} → ${tag}` } : { no: 1, s: `${PLACE_L[f]} → mot-clé`, p: `${v} → ne pas proposer` }); }
function linkTags(it) {
  const out = []; if (!autoMem().links.size) return out;
  const pl = cur(it, 'place') || {};
  for (const f of PLACE_F) { const l = pl[f] && linkOf(f, pl[f]); if (l && l.tag && !out.includes(l.tag)) out.push(l.tag); }
  return out;
}
// Names of the places of these photos never met before: Set of linkKey()
function newPlaces(items) {
  const seen = autoMem().seen, known = Object.fromEntries(PLACE_F.map(f => [f, new Set(seen[f].map(x => fold(x.v)))])), out = new Set();
  for (const it of items) for (const f of PLACE_F) { const v = placeOf(it, f); if (v && !known[f].has(fold(v))) out.add(linkKey(f, v)); }
  return out;
}
// Where the keyword of a new place would go: with those of the same field when they are kept together (Villes/…), else under
// the keyword of the wider place (Lieux/France/…)
function placeParent(f, it) {
  const mem = autoMem(), m = tagWords(), wider = PLACE_F.slice(PLACE_F.indexOf(f) + 1);
  const tagOf = (x, v) => (linkOf(x, v) || {}).tag || (m.get(nameWords(v).join(' ')) || [])[0] || '';
  const by = new Map(); for (const { v } of mem.seen[f]) { const p = parentOf(tagOf(f, v)); if (p) tally(by, p); }
  const top = (byCount(by)[0] || [''])[0], names = new Set(wider.flatMap(x => mem.seen[x].map(y => nameWords(y.v).join(' '))));
  if (top && !names.has(nameWords(leafOf(top)).join(' '))) return top;
  for (const x of wider) { const v = placeOf(it, x), t = v && tagOf(x, v); if (t) return t; }
  return top;
}
// Name of the keyword of a place: « Musée du Louvre, 99 Rue de Rivoli » → « Musée du Louvre »; '' for an address alone
const placeLeaf = (v) => { const n = v.split(',')[0].trim().replace(/\//g, '-'); return STREET.test(fold(n)) ? '' : n; };
// Place in the tree of the keywords → path of the parent ('' = first level), null when closed.
// o: { sub, at: parent chosen first, paths: keywords offered, leaf: name put there, id, ok, no: labels of the buttons }
// o.self: the keyword itself is chosen, not a parent
// o.names: new keywords are typed there → list of their paths instead of the parent. o.scopes: [[value, label]], the one chosen in o.scope
function pickParent(title, o) {
  return new Promise(res => {
    const paths = o.paths, open = new Set(), fresh = []; let root = null, to = o.at, out = null, found = true;
    const grow = () => { root = pathTree(paths); }; if (to && !paths.includes(to)) paths.push(to); grow(); if (to) addLevels(open, to);
    const d = openSheet({ calm: true, cls: 'tagpick', id: o.id, onClose: () => res(out) });
    const box = h('div', { class: 'picktree' }), fold1 = treeFoldBtn(() => treeBranches(root), open, () => draw());
    const pick = (p) => { to = p; if (p) addLevels(open, p); draw(); };
    const radio = (p, label) => h('label', { class: 'lbl' + (fresh.includes(p) ? ' add fresh' : ''), title: p || label }, h('input', { type: 'radio', name: 'newtagat', checked: to === p || null, onchange: () => pick(p) }), h('span', { class: 'nm' }, label));
    const okBtn = h('button', { 'data-k': 'ok', onclick: () => { foot.make(); out = o.names ? fresh : to; d.close(); } }, icon('check'), o.ok);
    const tell = () => {
      foot.sum.textContent = o.names ? fresh.join(' ; ') || to || 'À la racine' : [to, o.leaf].filter(Boolean).join('/') || (o.self ? 'Aucun mot-clé choisi' : 'À la racine');
      foot.refresh(); okBtn.disabled = o.names ? !fresh.length && !foot.paths.length : !!o.self && !to && !foot.paths.length;
    };
    const draw = () => {
      const q = foot.q, y = box.scrollTop, matches = treeMatcher(q); fold1.refresh(); found = [...root.values()].some(matches);
      box.replaceChildren(...[q || o.self ? null : h('ul', { class: 'tree' }, h('li', {}, h('div', { class: 'node' }, h('button', { class: 'tw none' }), radio('', 'À la racine')))),
        found ? treeList(root, { matches, isOpen: (n) => !!q.trim() || open.has(n.path), onToggle: (n) => { flipIn(open, n.path); draw(); }, row: (n) => [radio(n.path, leafOf(n.path))] })
          : q ? h('p', { class: 'intro' }, 'Aucun mot-clé ne correspond.') : null].filter(Boolean));
      box.scrollTop = y; tell();
    };
    const make = (p) => {
      const t = knownPath(paths, p); if (!paths.includes(t)) { paths.push(t); grow(); }
      if (o.names) { if (!fresh.includes(t)) fresh.push(t); addLevels(open, t, false); } else { to = t; addLevels(open, t); }
    };
    const foot = pickFoot(d, { find: 'Chercher un mot-clé', fold: fold1, search: (typed) => { if (typed) box.scrollTop = 0; typed && foot.adding ? tell() : draw(); },
      add: { label: o.names || o.self ? 'Nouveau mot-clé' : 'Nouveau parent', one: !o.names, at: () => to || '', root: () => pick(''), clean: cleanPath, make, any: () => found, preview: (p) => o.leaf ? `${p}/${o.leaf}` : p },
      buttons: [h('button', { class: 'ghost', 'data-k': 'no', onclick: () => d.close() }, o.no || 'Annuler'), okBtn] });
    const seg = h('div', { class: 'pickscope' }), scope = (v) => { o.scope = v; seg.replaceChildren(segBtns(o.scopes, v, scope, { attr: 'data-scope' })); };
    if (o.scopes) scope(o.scopes[0][0]);
    d.append(...[sheetHead(title, o.sub), foot.sum, o.scopes ? seg : null, box, foot.el].filter(Boolean));
    draw(); d.showModal(); if (o.names) foot.set('add');
    const el = $('input:checked', box); if (el) el.scrollIntoView({ block: 'center' });
  });
}
// New keyword « v »: where in the tree? → its path, null when not wanted
const placeTags = () => allKnownTags().filter(t => !under(t, peopleRoot()));
async function askNewTag(title, v, at, o = {}) {
  const leaf = placeLeaf(v) || v.replace(/\//g, '-'), to = await pickParent(title, { sub: 'Nouveau nom : en faire un mot-clé ? Choisissez où le ranger.', at, id: 'newtagdlg', leaf, paths: placeTags(), ok: 'Créer', no: 'Non', ...o });
  return to === null ? null : [to, leaf].filter(Boolean).join('/');
}
// fresh: names met for the first time. No keyword for one of them, and no automatic start: asked whether to make one.
// The widest first, so that a city can go under the country just made.
async function askPlaceLinks(items, fresh = newPlaces(items)) {
  const asked = new Map();
  for (const f of [...PLACE_F].reverse()) for (const it of items) { const v = placeOf(it, f); if (v && !linkOf(f, v) && !asked.has(linkKey(f, v))) asked.set(linkKey(f, v), [f, v]); }
  if (!asked.size || asked.size > 12) return;
  for (const [f, v] of asked.values()) {
    const r = linkFind(f, v), found = r ? r.tags.slice(0, 6) : [];
    if (!found.length) {
      if (!fresh.has(linkKey(f, v)) || !placeLeaf(v) || autoRules().some(x => x.k === f)) continue;
      const on = items.filter(it => fold(placeOf(it, f)) === fold(v)), t = on.length ? await askNewTag(`${PLACE_L[f]} « ${v} »`, v, placeParent(f, on[0])) : null;
      if (t) { addKnownTag(t); putLink(f, v, t); for (const it of on) tagsMore(it, [t]); afterEdit(on); }
      continue;
    }
    const title = `${PLACE_L[f]} « ${v} »`, on = items.filter(it => fold(placeOf(it, f)) === fold(v)), name = placeLeaf(v) || v;
    let pick;
    do { // closed without a choice in the tree: back to the question
      pick = await new Promise(res => {
        let a = null;
        const d = actionSheet(title, found.length > 1 ? 'Ajouter automatiquement l\'un de ces mots-clés à partir de maintenant ?' : 'Ajouter automatiquement ce mot-clé à partir de maintenant ?',
          [...found.map(t => ({ icon: 'tag', label: t, run: () => res(a = t) })), { icon: 'plus', label: `Créer « ${name} »`, run: () => res(a = 'new') }, { icon: 'list', label: 'Choisir un autre mot-clé', run: () => res(a = 'tree') },
            { icon: 'close', label: 'Ne plus demander', run: () => res(a = 0) }], { cancel: 'Pas maintenant' });
        d.addEventListener('close', () => setTimeout(() => { if (a === null) res(null); }, 60));
      });
      const own = pick === 'new' || pick === 'tree' ? pick : '';
      if (own === 'new') pick = await askNewTag(title, v, r.how === 'near' ? parentOf(found[0]) : placeParent(f, on[0]), { sub: 'Choisissez où ranger le mot-clé.', no: 'Retour' }) ?? undefined;
      else if (own) pick = await pickParent(title, { self: true, sub: 'Choisissez ou créez le mot-clé.', at: '', id: 'newtagdlg', paths: placeTags(), ok: 'Choisir', no: 'Retour' }) || undefined;
      if (own && pick) addKnownTag(pick);
    } while (pick === undefined);
    if (pick === null) continue;
    putLink(f, v, pick || '');
    if (pick) { for (const it of on) tagsMore(it, [pick]); afterEdit(on); }
  }
}

// --- Known places and known keywords compared with each other (« Lieux et mots-clés », openLinks()).
// Words of a name, without case, accents or plural
const nameWords = (t) => fold(t).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w => w.length > 3 ? w.replace(/[sx]$/, '') : w);
const STREET = /^(\d|(rue|avenue|av|bd|boulevard|place|chemin|impasse|allee|route|quai|cours|square|street|st|road|rd|ave|drive|dr|lane|blvd)\b)|\b(street|road|avenue|drive|lane|blvd|st|rd|ave|nw|ne|sw|se)\b/;
let tagWordsMemo = null;
// Name of a keyword (words) → keywords; people and the starts of the automatic keywords of another field left out
function tagWords() {
  const mem = autoMem(), k = autoSig() + state.knownTags.size; if (tagWordsMemo && tagWordsMemo.mem === mem && tagWordsMemo.k === k) return tagWordsMemo.m;
  const m = new Map(); for (const t of allKnownTags()) if (!under(t, peopleRoot())) addTo(m, nameWords(leafOf(t)).join(' '), t);
  tagWordsMemo = { mem, k, m }; return m;
}
// Keywords that go with a place value: { how: 'same' | 'near', tags }, or null. A field with an automatic start (Ville →
// « Ville/… ») keeps only the keywords found elsewhere, and only when there is none under the start.
function linkFind(f, v) {
  const rules = autoRules(), own = rules.find(r => r.k === f), W = nameWords(v), m = tagWords();
  const fit = (l) => (l || []).filter(t => !rules.some(r => r !== own && autoUnder(t, r.p)));
  const get = (how, l) => { l = fit(l); if (!l.length || (own && l.some(t => autoUnder(t, own.p)))) return null; return { how, tags: l }; };
  const same = m.get(W.join(' ')); if (same) return get('same', same);
  if (own || STREET.test(fold(v))) return null;
  for (let n = Math.min(4, W.length - 1); n > 0; n--) for (let i = 0; i + n <= W.length; i++) {
    const w = W.slice(i, i + n).join(' '); if (w.length < 4 || /^\d+$/.test(w)) continue;
    const r = get('near', m.get(w)); if (r) return r;
  }
  return null;
}
// → { starts: [{ f, p, n, of }], list: [{ f, v, how, tags, items }] }: starts = a field whose values are nearly all under one keyword
let linkMemo = null;
function linkScan() {
  const mem = autoMem(), n = state.knownTags.size; if (linkMemo && linkMemo.v === dataVer && linkMemo.mem === mem && linkMemo.n === n) return linkMemo;
  const rules = autoRules(), ruled = new Set(rules.map(r => r.k)), by = new Map(), total = new Map(), starts = [], list = [];
  for (const f of PLACE_F) for (const x of mem.seen[f]) { const k = `${f}|${fold(x.v)}`; if (!by.has(k)) by.set(k, { f, v: x.v, items: [], days: new Set(), tags: new Map() }); }
  const events = new Set(mem.events.map(e => e.tag).filter(Boolean)), debuts = ['trip', 'event'].map(eventStart);
  const plain = (t) => !events.has(t) && !debuts.some(p => under(t, p)) && !rules.some(r => autoUnder(t, r.p));
  for (const it of state.items) {
    const pl = cur(it, 'place'); if (!pl) continue;
    const tags = keywordsOf(it).filter(plain); for (const t of tags) tally(total, t);
    for (const f of PLACE_F) { const e = pl[f] && by.get(`${f}|${fold(pl[f])}`); if (!e) continue; e.items.push(it); e.days.add(dateKey(it).slice(0, 10)); for (const t of tags) tally(e.tags, t); }
  }
  const parents = new Map(PLACE_F.map(f => [f, new Map()])), found = new Map();
  for (const [k, e] of by) {
    const r = linkFind(e.f, e.v); found.set(k, r);
    if (r && r.how === 'same') for (const p of new Set(r.tags.map(parentOf).filter(Boolean))) tally(parents.get(e.f), p);
  }
  for (const f of PLACE_F) {
    if (ruled.has(f) || lib().autotags['lien|' + f + '|*']?.no) continue;
    const of = mem.seen[f].length, top = byCount(parents.get(f))[0];
    if (top && top[1] >= 4 && top[1] >= of * 0.6) starts.push({ f, p: top[0], n: top[1], of: new Set(mem.seen[f].map(x => fold(x.v))).size });
  }
  const began = new Set(starts.map(x => x.f));
  for (const [k, e] of by) {
    if (mem.links.has(k) || began.has(e.f)) continue;
    let r = found.get(k);
    // Precise places only: always together on the photos, on several days, and the keyword is rarely elsewhere
    if (!r && e.f === 'sublocation' && !ruled.has(e.f) && e.items.length >= 5 && e.days.size >= 3) {
      const l = [...e.tags].filter(([t, n]) => n >= e.items.length * 0.8 && n >= total.get(t) * 0.5).sort((a, b) => b[1] - a[1]).map(x => x[0]).filter(t => !e.tags.has(t + '/')).slice(0, 4);
      if (l.length) r = { how: 'often', tags: l };
    }
    if (r) list.push({ key: k, f: e.f, v: e.v, items: e.items, ...r, tags: r.tags.slice().sort((a, b) => (e.tags.get(b) || 0) - (e.tags.get(a) || 0) || byFr(a, b)) });
  }
  list.sort((a, b) => b.items.length - a.items.length || byFr(a.v, b.v));
  return linkMemo = { v: dataVer, mem, n: state.knownTags.size, starts, list };
}
const LINK_HOW = { same: 'Même nom', near: 'Nom proche', often: 'Souvent ensemble sur les photos' };
// Photos that lack the keyword of their place
const linkLate = () => autoMem().links.size ? state.items.filter(it => it.meta && linkTags(it).some(t => !(cur(it, 'tags') || []).some(x => under(x, t)))) : [];
function openLinks() {
  if (state.loading) return toast('Lecture des photos en cours…');
  const d = openSheet({ calm: true, cls: 'wide', id: 'linksdlg' }), pick = new Map(), more = new Map(); let only = '';
  const chosen = (e) => pick.get(e.key) || e.tags[0];
  const take = (l) => { libBatch(() => { for (const e of l) { addKnownTag(chosen(e)); putLink(e.f, e.v, chosen(e)); } }); draw(); };
  const row = (e) => {
    const sel = e.tags.length > 1 ? h('select', { class: 'grow', 'aria-label': 'Mot-clé', onchange: (x) => pick.set(e.key, x.target.value) }, e.tags.slice(0, 12).map(t => h('option', { value: t, selected: t === chosen(e) || null }, t))) : h('span', { class: 'grow' }, icon('tag'), ' ', e.tags[0]);
    return h('div', { class: 'todogrp', 'data-key': e.key }, h('div', { class: 'tagdupname' }, h('span', { class: 'grow' }, e.v, h('small', {}, PLACE_L[e.f])), useChip(e.items.length, () => { const back = backTo(d, 'Lieux et mots-clés', openLinks); d.close(); showPhotos(e.items, `${PLACE_L[e.f]} « ${e.v} »`, { back }); })),
      h('div', { class: 'row one linkrow' }, sel, h('button', { class: 'io', title: 'Associer', 'aria-label': 'Associer', 'data-k': 'ok', onclick: () => take([e]) }, icon('check')),
        ignoreBtn(() => { putLink(e.f, e.v, ''); draw(); })));
  };
  const draw = () => {
    if (!d.isConnected) return;
    const y = d.scrollTop, { starts, list } = linkScan(), l = list.filter(e => !only || e.f === only), late = linkLate(), dirty = dirtyCount(), n = (f) => list.filter(e => e.f === f).length;
    const sec = (how) => { const x = l.filter(e => e.how === how), max = more.get(how) || 30; return !x.length ? null : sheetSec(LINK_HOW[how],
      x.length > 1 ? h('div', { class: 'cktools' }, h('span', { class: 'cnt' }, plural(x.length, 'proposition')), h('button', { class: 'ghost small', 'data-all': how, onclick: async () => {
        if (await askSheet(`Associer ces ${x.length} lieux ?`, x.slice(0, 8).map(e => `${e.v} → ${chosen(e)}`).join(' · ') + (x.length > 8 ? ' …' : ''), { icon: 'check', label: 'Associer' })) take(x); } }, 'Tout associer')) : null,
      ...x.slice(0, max).map(row), x.length > max ? h('button', { class: 'text', onclick: () => { more.set(how, max + 60); draw(); } }, `Afficher la suite (${x.length - max})`) : null); };
    d.replaceChildren(...[sheetHead('Lieux et mots-clés', list.length + starts.length ? `${list.length + starts.length} à associer` : 'Tout est associé'),
      late.length ? h('div', { class: 'row' }, h('button', { class: 'grow', 'data-k': 'late', onclick: () => { for (const it of late) tagsMore(it, linkTags(it)); afterEdit(late); draw(); } }, icon('tag'), `Ajouter les mots-clés à ${plural(late.length, 'photo')}`)) : null,
      ...starts.filter(x => !only || x.f === only).map(x => sheetSec(`${PLACE_L[x.f]} : tous sous « ${x.p} »`, h('p', { class: 'small muted' }, `${x.n} sur ${x.of} y sont déjà. Les autres y seront ajoutés.`),
        h('div', { class: 'row one' }, h('button', { 'data-k': 'start', onclick: () => { libPut('autotags', x.f, { p: x.p, s: AUTO_FIELDS[x.f].label }); draw(); } }, icon('check'), 'Associer tous'),
          h('button', { class: 'ghost', 'data-k': 'nostart', onclick: () => { libPut('autotags', `lien|${x.f}|*`, { no: 1, s: `${PLACE_L[x.f]} → mot-clé`, p: 'un par un' }); draw(); } }, 'Un par un')))),
      ...Object.keys(LINK_HOW).map(sec), saveRow(d, dirty)].filter(Boolean));
    footTools(d, segBtns([['', 'Tous'], ...PLACE_F.map(f => [f, PLACE_L[f], plural(n(f), 'proposition')])], only, (v) => { only = v; d.scrollTop = 0; draw(); }, { id: 'links-seg' }));
    foldableSections(d, 'pm.linkFold', draw); d.scrollTop = y;
  };
  draw(); d.showModal();
}

// Rules: conditions of the filters → values. A field already filled is never replaced, a keyword is added.
const RULE_DO = { tags: 'Mot-clé', author: 'Auteur', rights: 'Copyright', title: 'Titre', ...PLACE_L };
const doText = (a) => `${RULE_DO[a.f] || a.f} « ${a.v} »`;
const ruleSays = (r) => `${r.if.filter(ruleActive).map(filterRuleText).join(r.any ? ' ou ' : ' et ') || '…'} → ${r.do.map(doText).join(', ') || '…'}`;
function ruleHits(r, it) { const l = r.if.filter(ruleActive); return !!l.length && !!it.meta && (r.any ? l.some(c => ruleTest(it, c)) : l.every(c => ruleTest(it, c))); }
// Value a rule gives this photo ('' = nothing to do). [AAAA] = year of the photo.
function doValue(it, a) {
  if (!a.v || !RULE_DO[a.f]) return '';
  if (a.f === 'tags') return (cur(it, 'tags') || []).some(t => under(t, a.v)) ? '' : a.v;
  if (a.f === 'author' ? (cur(it, 'author') || []).length : PLACE_L[a.f] ? placeOf(it, a.f) : cur(it, a.f)) return '';
  if (!a.v.includes('[AAAA]')) return a.v;
  const p = dtParts(cur(it, 'date')); return p ? a.v.replaceAll('[AAAA]', String(p[0])) : '';
}
function doRule(it, r) {
  for (const a of r.do) {
    const v = doValue(it, a); if (!v) continue;
    if (a.f === 'tags') tagsMore(it, [v]);
    else if (a.f === 'author') { const l = splitAuthors(v); setEdit(it, 'author', l); l.forEach(x => addKnownAuthor(x)); }
    else if (PLACE_L[a.f]) fillPlaceOf(it, { [a.f]: v });
    else setEdit(it, a.f, v);
  }
}
const putRule = (r) => libPut('autotags', r.id, { any: r.any ? 1 : 0, if: r.if, do: r.do, s: 'Règle', p: ruleSays(r) });
// A camera whose photos nearly all have the same author, but not all of them
function guessRules() {
  const by = new Map(), out = [];
  for (const it of state.items) {
    const c = it.meta && camOf(it); if (!c) continue;
    let e = by.get(c); if (!e) by.set(c, e = { n: 0, who: new Map(), own: new Map() });
    e.n++; const a = (cur(it, 'author') || []).join('; '), r = cur(it, 'rights') || '';
    if (a) tally(e.who, a); if (/^©\s*\d{4}\s+\S/.test(r)) tally(e.own, r.replace(/^(©\s*)\d{4}/, '$1[AAAA]'));
  }
  for (const [c, e] of by) {
    const sum = [...e.who.values()].reduce((s, x) => s + x, 0), top = byCount(e.who)[0];
    if (!top || sum < 10 || sum === e.n || top[1] < sum * 0.95 || autoMem().rules.some(r => r.do.some(a => a.f === 'author') && r.if.some(x => x.f === 'camera' && fold(x.v) === fold(c)))) continue;
    const own = byCount(e.own)[0];
    out.push({ any: false, if: [{ f: 'camera', op: 'is', v: c }], do: [{ f: 'author', v: top[0] }, ...(own && own[1] > sum * 0.8 ? [{ f: 'rights', v: own[0] }] : [])] });
  }
  return out;
}
function openAutoRules() {
  const d = openSheet({ calm: true, cls: 'wide', id: 'autorulesdlg' });
  const loaded = state.items.filter(it => it.meta), n = (r) => loaded.filter(it => ruleHits(r, it)).length;
  let ed = null; // the rule being edited
  const edit = (r) => { ed = JSON.parse(JSON.stringify(r)); draw(); }, fresh = () => ({ id: 'regle|' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), any: false });
  const list = () => {
    const rules = autoMem().rules, guess = guessRules();
    const line = (r, ...more) => h('li', {}, h('span', { class: 'grow' }, ruleSays(r), loaded.length ? h('div', { class: 'small muted' }, plural(n(r), 'photo')) : null), ...more);
    return [sheetHead('Règles automatiques'),
      rules.length ? h('div', { class: 'sheetsec' }, h('ul', { class: 'flat' }, rules.map(r => line(r, moreBtn('Actions', () => actionSheet('Règle', ruleSays(r), [
        { icon: 'edit', label: 'Modifier', run: () => edit(r) },
        { icon: 'trash', label: 'Supprimer', danger: true, run: () => { libDel('autotags', r.id); draw(); } }])))))) : emptyBox(icon('apply', 'hero'), 'Aucune règle'),
      guess.length ? sheetSec('Proposées', h('ul', { class: 'flat' }, guess.map(g => line(g, h('button', { class: 'ghost', 'data-k': 'guess', onclick: () => { putRule({ ...fresh(), ...g }); draw(); } }, icon('plus'), 'Ajouter'))))) : null,
      h('div', { class: 'frow' }, h('button', { class: 'ghost', onclick: () => d.close() }, 'Fermer'),
        h('button', { 'data-k': 'new', onclick: () => edit({ ...fresh(), if: [{ f: 'camera', op: 'is', v: '' }], do: [{ f: 'author', v: '' }] }) }, icon('plus'), 'Nouvelle règle'))];
  };
  const form = () => {
    const known = (f) => f === 'tags' ? allKnownTags() : f === 'author' ? libKeys(lib(), 'authors') : PLACE_L[f] ? [...new Set(autoMem().seen[f].map(x => x.v))].sort(byFr) : [];
    const doRow = (a, i) => {
      const inp = h('input', { type: 'text', class: 'grow', value: a.v, 'aria-label': 'Valeur', placeholder: 'Valeur', list: 'dl-do-' + i });
      inp.addEventListener('input', () => { a.v = inp.value; }); inp.addEventListener('change', () => { a.v = a.f === 'tags' ? cleanPath(inp.value) : inp.value.trim(); });
      return h('div', { class: 'rule' }, h('select', { 'aria-label': 'Champ', onchange: (e) => { a.f = e.target.value; a.v = a.f === 'rights' ? `© [AAAA] ${lsGet('pm.lastAuthor', '')}`.trim() : ''; draw(); } },
        Object.entries(RULE_DO).map(([k, l]) => h('option', { value: k, selected: k === a.f || null }, l))),
      h('span', { class: 'grow rval' }, inp, h('datalist', { id: 'dl-do-' + i }, known(a.f).slice(0, 2000).map(x => h('option', { value: x })))),
      h('button', { class: 'icon', title: 'Retirer', onclick: () => { ed.do.splice(i, 1); draw(); } }, icon('close')));
    };
    const save = () => {
      ed.if = ed.if.filter(ruleActive); ed.do = ed.do.map(a => ({ f: a.f, v: a.f === 'tags' ? cleanPath(a.v) : a.v.trim() })).filter(a => a.v);
      if (!ed.if.length || !ed.do.length) { toast('Il faut au moins une condition et une valeur.', 'error'); if (!ed.if.length) ed.if = [{ f: 'camera', op: 'is', v: '' }]; if (!ed.do.length) ed.do = [{ f: 'author', v: '' }]; draw(); return; }
      ed.do.filter(a => a.f === 'tags').forEach(a => addKnownTag(a.v)); putRule(ed); ed = null; draw();
    };
    return [sheetHead('Règle automatique'),
      sheetSec('Quand', ...ed.if.map((r, i) => ruleRow(r, { id: 'dl-if-' + i, loaded, upd: (ch) => { Object.assign(r, ch); draw(); }, drop: () => { ed.if.splice(i, 1); draw(); } })),
        ed.if.length > 1 ? segBtns([['all', 'Toutes les conditions'], ['any', 'Au moins une']], ed.any ? 'any' : 'all', (v) => { ed.any = v === 'any'; draw(); }) : null,
        h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => { ed.if.push({ f: 'folder', op: 'has', v: '' }); draw(); } }, icon('plus'), 'Condition'))),
      sheetSec('Remplir, si c\'est vide', ...ed.do.map(doRow),
        h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => { ed.do.push({ f: 'tags', v: '' }); draw(); } }, icon('plus'), 'Valeur')),
        ed.do.some(a => a.f === 'rights' || a.f === 'title') ? h('p', { class: 'small muted' }, '[AAAA] : année de la photo') : null),
      h('div', { class: 'frow' }, h('button', { class: 'ghost', onclick: () => { ed = null; draw(); } }, 'Annuler'), h('button', { 'data-k': 'save', onclick: save }, icon('check'), 'Enregistrer'))];
  };
  const draw = () => { const y = d.scrollTop; d.replaceChildren(...(ed ? form() : list()).filter(Boolean)); d.scrollTop = y; };
  draw(); d.showModal();
}

// --- Authors and cameras (Vue ▸ Auteurs et appareils): whose camera it is, told by the user (appar|…) or read from the photos;
// photos whose author is not the one of the camera, an author with several cameras the same day, photos without author.
const CAM_MIN = 5; // photos with an author needed to know whose camera it is
const camKey = (c, a) => a == null ? fold(c) : fold(c) + '|' + fold(a);
const authorsOf = (it) => cur(it, 'author') || [];
const camDay = (it) => dateKey(it).slice(0, 10);
const camOkay = (c, a, day) => { const s = autoMem().camOk.get(camKey(c, a)); return !!s && s.has(day); };
let camMemo = null;
// → { cams: [{ c, n, items, who: [[author, n]], none, from, to, own: [authors] or null, guess }], by: Map(c → cam),
//     odd: [{ k: 'cam' | 'day', c, a, to: author proposed or '', items, days, others: cameras of the same days }] }
function camScan() {
  const mem = autoMem();
  if (camMemo && camMemo.v === dataVer && camMemo.mem === mem && camMemo.items === state.items) return camMemo;
  const by = new Map(), days = new Map(), odd = new Map();
  for (const it of state.items) {
    const c = it.meta && camOf(it); if (!c) continue;
    let e = by.get(c); if (!e) by.set(c, e = { c, items: [], tally: new Map(), months: new Map(), usual: new Map(), none: 0, from: '', to: '', own: (mem.cams.get(camKey(c)) || {}).who || null });
    e.items.push(it); const d = dateKey(it), l = authorsOf(it);
    if (d) { if (!e.from || d < e.from) e.from = d; if (d > e.to) e.to = d; }
    if (!l.length) { e.none++; continue; }
    const mo = camMonth(d); let m = null; if (mo != null) { m = e.months.get(mo); if (!m) e.months.set(mo, m = new Map()); }
    for (const a of l) { tally(e.tally, a); if (m) tally(m, a); if (d) { const k = a + '\u0001' + d.slice(0, 10); let x = days.get(k); if (!x) days.set(k, x = new Map()); addTo(x, c, it); } }
  }
  for (const e of by.values()) {
    e.n = e.items.length; e.who = byCount(e.tally);
    const sum = e.who.reduce((n, x) => n + x[1], 0); e.sum = sum;
    e.guess = sum >= CAM_MIN && e.who[0][1] >= sum * 0.9 ? e.who[0][0] : '';
  }
  const memo = camMemo = { v: dataVer, mem, items: state.items, by, cams: [...by.values()].sort((a, b) => b.n - a.n), odd: [] };
  const seen = new Set(), put = (k, c, a, it, others) => {
    const id = [k, c, a].join('\u0001'); let g = odd.get(id); if (!g) odd.set(id, g = { k, c, a, items: [], days: new Set(), others: new Set(), votes: new Map() });
    g.items.push(it); g.days.add(camDay(it)); for (const o of others) g.others.add(o); const e = camOwner(memo, it); if (e && e !== a) tally(g.votes, e);
  };
  // The camera is somebody else's
  for (const e of by.values()) for (const it of e.items) {
    const l = authorsOf(it); if (!l.length) continue;
    const to = e.own ? '' : camOwner(memo, it);
    if (e.own ? l.some(a => e.own.includes(a)) : !to || l.includes(to)) continue;
    seen.add(it); if (!camOkay(e.c, l[0], camDay(it))) put('cam', e.c, l[0], it, []);
  }
  // Several cameras the same day: those not known as this author's, but the one he uses most
  for (const [k, m] of days) {
    if (m.size < 2) continue;
    const a = k.slice(0, k.indexOf('\u0001')), day = k.slice(k.indexOf('\u0001') + 1), mine = (c) => (by.get(c).own || []).includes(a), cs = [...m.keys()];
    const main = cs.reduce((x, c) => by.get(c).tally.get(a) > by.get(x).tally.get(a) ? c : x);
    for (const c of cs) if (!mine(c) && c !== main && !camOkay(c, a, day)) for (const it of m.get(c)) if (!seen.has(it)) put('day', c, a, it, cs.filter(x => x !== c));
  }
  for (const g of odd.values()) { const top = byCount(g.votes)[0]; g.to = top ? top[0] : ''; }
  memo.odd = [...odd.values()].sort((a, b) => b.items.length - a.items.length);
  return memo;
}
const camMonth = (d) => { const p = dtParts(d); return p ? p[0] * 12 + p[1] : null; };
// Whose camera took this photo: told by the user, else the author of nearly all its photos within a month (a camera can change hands), else of all of them
function camOwner(memo, it) {
  const e = memo.by.get(camOf(it)); if (!e) return '';
  if (e.own && e.own.length === 1) return e.own[0];
  const mo = camMonth(dateKey(it)), was = e.usual.get(mo); if (was != null) return was;
  const near = new Map(); let sum = 0;
  if (mo != null) for (let i = mo - 1; i <= mo + 1; i++) for (const [a, n] of e.months.get(i) || []) { near.set(a, (near.get(a) || 0) + n); sum += n; }
  const top = byCount(near)[0], a = sum >= CAM_MIN ? (top[1] >= sum * 0.8 ? top[0] : '') : e.guess;
  const own = a && (!e.own || e.own.includes(a)) ? a : ''; e.usual.set(mo, own); return own;
}
// Author proposed for a photo without one ('' = nothing to say)
function camAuthor(it) {
  const c = it.meta && camOf(it); if (!c || authorsOf(it).length || !takenHere(it) || camOkay(c, '', camDay(it))) return '';
  const a = camOwner(camScan(), it);
  return a && !autoMem().rules.some(r => r.do.some(x => x.f === 'author') && ruleHits(r, it)) ? a : '';
}
// from → to in the author (from = '': none yet), and in a copyright that names it
function camSet(items, from, to) {
  const l = splitAuthors(to);
  for (const it of items) {
    setEdit(it, 'author', from ? [...new Set(authorsOf(it).flatMap(a => a === from ? l : [a]))] : l);
    const c = cur(it, 'rights') || ''; if (from && c.endsWith(' ' + from)) setEdit(it, 'rights', c.slice(0, -from.length) + l.join(', '));
  }
  l.forEach(a => addKnownAuthor(a));
}
const camOwn = (c, who) => { const id = 'appar|' + camKey(c); if (who.length) { libPut('autotags', id, { c, who, s: 'Appareil', p: `${c} : ${who.join(' ; ')}` }); who.forEach(a => addKnownAuthor(a)); } else libDel('autotags', id); };
function camFine(c, a, days) { // these photos are right as they are
  const id = 'okapp|' + camKey(c, a), d = [...new Set([...(autoMem().camOk.get(camKey(c, a)) || []), ...days])].sort();
  libPut('autotags', id, { c, a, d, s: 'Auteur vérifié', p: `${c} : ${a || 'sans auteur'}, ${plural(d.length, 'jour')}` });
}
function camsRenamed(from, to) {
  const mem = autoMem(), { autotags } = lib();
  libBatch(() => {
    for (const e of mem.cams.values()) if (e.who.includes(from)) camOwn(e.c, [...new Set(e.who.map(a => a === from ? to : a))]);
    for (const k of mem.camOk.keys()) { const e = autotags['okapp|' + k]; if (e && e.a === from) { libDel('autotags', 'okapp|' + k); camFine(e.c, to, e.d || []); } }
  });
}
function openCams(was = null) { // was: { out, more, y } when coming back from the photos
  if (!state.items.length) return toast('Ouvrez d\'abord un dossier de photos.');
  if (state.loading) return toast('Lecture des photos en cours…');
  const title = 'Auteurs et appareils', d = openSheet({ calm: true, cls: 'wide', id: 'camsdlg' }), { out, more } = was || { out: new Set(), more: new Map() }; let wait = 0;
  d.addEventListener('close', () => clearTimeout(wait));
  const see = (items, label) => { const kept = { out, more, y: d.scrollTop }; d.close(); showPhotos(items, label, { back: { label: title, run: () => openCams(kept) } }); };
  const kept = (l) => l.filter(it => !out.has(it.id)), days = (l) => { const s = [...new Set(l.map(camDay))].sort(), t = s.length === 1 && dtMs(s[0] + ' 00:00:00'); return !s[0] && s.length === 1 ? 'sans date' : t ? dayRange(t, t) : plural(s.length, 'jour'); };
  const strip = (l) => photoStrip(l, (it) => out.has(it.id), (it) => { flipIn(out, it.id); draw(); });
  const change = (l, from, to) => { camSet(l, from, to); afterEdit(l); draw(); };
  const known = () => libKeys(lib(), 'authors').sort(byFr);
  const other = async (g, l) => {
    const all = camScan().by.get(g.c).items.filter(it => authorsOf(it).includes(g.a) && !out.has(it.id));
    const x = await askText('Changer l\'auteur', { sub: `${g.a} · ${g.c}`, value: g.to, hint: 'Auteur', label: 'Changer', options: known(),
      scopes: all.length > l.length ? [['these', `Ces ${plural(l.length, 'photo')}`], ['all', `Tout l'appareil (${all.length})`]] : null });
    if (x && x.v !== g.a) change(x.k === 'all' ? all : l, g.a, x.v);
  };
  const oddCard = (g) => {
    const l = kept(g.items), e = camScan().by.get(g.c), usual = g.to || (e.own || []).join(', ');
    return h('div', { class: 'todogrp', 'data-k': g.k, 'data-c': g.c, 'data-a': g.a },
      h('div', { class: 'tagdupname' }, h('span', { class: 'grow' }, `${g.a} · ${g.c}`, h('small', {}, [g.k === 'cam' ? `Appareil de ${usual}` : `Le même jour : ${[...g.others].join(', ')}`, days(g.items), g.k === 'day' && g.to ? `d'habitude ${g.to}` : ''].filter(Boolean).join(' · '))),
        useChip(g.items.length, () => see(g.items, `${g.a} · ${g.c}`))),
      strip(g.items),
      h('div', { class: 'row one' }, g.to ? h('button', { 'data-k': 'set', disabled: !l.length || null, onclick: () => change(l, g.a, g.to) }, icon('check'), `Mettre « ${g.to} » (${l.length})`) : null,
        h('button', { class: 'ghost' + (g.to ? ' io' : ''), 'data-k': 'other', title: 'Changer l\'auteur', 'aria-label': 'Changer l\'auteur', disabled: !l.length || null, onclick: () => other(g, l) }, icon('edit'), g.to ? null : `Changer l'auteur (${l.length})`)),
      h('div', { class: 'row one' }, h('button', { class: 'ghost', 'data-k': 'own', title: `${g.c} : appareil de ${g.a}`, onclick: () => { camOwn(g.c, [...new Set([...(e.own || (g.k === 'cam' && g.to ? [g.to] : [])), g.a])]); draw(); } }, icon('camera'), g.k === 'cam' ? 'C\'est aussi son appareil' : 'C\'est son appareil'),
        h('button', { class: 'ghost', 'data-k': 'fine', title: 'Ces photos sont justes', onclick: () => { camFine(g.c, g.a, g.days); draw(); } }, 'Ignorer')));
  };
  const noneCard = (g) => {
    const l = kept(g.items), it = g.items[0], c = camOf(it);
    return h('div', { class: 'todogrp', 'data-k': 'none', 'data-c': c }, h('div', { class: 'tagdupname' }, h('span', { class: 'grow' }, g.label, h('small', {}, days(g.items))), useChip(g.items.length, () => see(g.items, g.label))), strip(g.items),
      h('div', { class: 'row one' }, h('button', { class: 'ghost', 'data-k': 'ok', disabled: !l.length || null, onclick: () => { libBatch(() => l.forEach(x => g.run(x))); afterEdit(l); draw(); } }, icon('check'), `Accepter (${l.length})`),
        h('button', { class: 'ghost', 'data-k': 'fine', onclick: () => { camFine(c, '', new Set(g.items.map(camDay))); draw(); } }, 'Ignorer')));
  };
  const edit = async (e) => {
    const x = await askText(e.c, { value: (e.own || (e.who[0] ? [e.who[0][0]] : [])).join(' ; '), hint: 'Appareil de (« ; » entre plusieurs)', label: 'Valider', options: known(), empty: true });
    if (x) { camOwn(e.c, splitAuthors(x.v)); draw(); }
  };
  const camCard = (e) => h('div', { class: 'todogrp', 'data-k': 'one', 'data-c': e.c },
    h('div', { class: 'tagdupname' }, h('span', { class: 'grow' }, e.c, h('small', {}, [e.own ? `Appareil de ${e.own.join(', ')}` : 'À valider', periodText(e.from, e.to)].filter(Boolean).join(' · '))), useChip(e.n, () => see(e.items, e.c))),
    h('div', { class: 'fchips' }, ...e.who.map(([a, n]) => fchip(false, a, () => see(e.items.filter(it => authorsOf(it).includes(a)), `${a} · ${e.c}`), { n })),
      e.none ? fchip(false, 'Sans auteur', () => see(e.items.filter(it => !authorsOf(it).length), `Sans auteur · ${e.c}`), { n: e.none }) : null),
    h('div', { class: 'row one' }, !e.own && e.who.length ? h('button', { class: 'ghost', 'data-k': 'valid', onclick: () => { camOwn(e.c, [e.who[0][0]]); draw(); } }, icon('check'), `Appareil de « ${e.who[0][0]} »`) : null,
      h('button', { class: 'ghost' + (!e.own && e.who.length ? ' io' : ''), 'data-k': 'edit', title: 'Choisir à qui il est', 'aria-label': 'Choisir à qui il est', onclick: () => edit(e) }, icon('edit'), !e.own && e.who.length ? null : e.own ? 'Modifier' : 'À qui est-il ?')));
  const draw = () => {
    if (!d.isConnected) return;
    clearTimeout(wait);
    if (auditWaits(d, title, 'camera')) { wait = setTimeout(draw, 700); return; }
    const y = d.scrollTop, m = camScan(), none = TODO.cam.find(state.items).sort((a, b) => b.items.length - a.items.length), sure = m.cams.filter(e => !e.own && e.guess && e.sum >= 10);
    const sec = (k, label, l, card, tools) => { const max = more.get(k) || 15; return !l.length ? null : sheetSec(label, tools || null, ...l.slice(0, max).map(card),
      l.length > max ? h('button', { class: 'text', onclick: () => { more.set(k, max + 50); draw(); } }, `Afficher la suite (${l.length - max})`) : null); };
    d.replaceChildren(...[sheetHead(title, m.odd.length ? `${m.odd.length} à vérifier` : 'Rien à vérifier'),
      sec('cam', 'Appareil d\'un autre auteur', m.odd.filter(g => g.k === 'cam'), oddCard),
      sec('day', 'Plusieurs appareils le même jour', m.odd.filter(g => g.k === 'day'), oddCard),
      sec('none', 'Sans auteur', none, noneCard),
      m.cams.length ? sec('all', 'Appareils', m.cams, camCard, h('div', { class: 'cktools' }, h('span', { class: 'cnt' }, `${m.cams.filter(e => e.own).length} / ${m.cams.length} validés`),
        sure.length > 1 ? h('button', { class: 'ghost small', 'data-k': 'allvalid', onclick: async () => {
          if (await askSheet(`Valider ${sure.length} appareils ?`, sure.map(e => `${e.c} : ${e.guess}`).join(' · '), { label: 'Valider' })) { libBatch(() => sure.forEach(e => camOwn(e.c, [e.guess]))); draw(); } } }, `Valider les évidents (${sure.length})`) : null))
        : emptyBox(icon('camera', 'hero'), 'Aucun appareil dans les photos'),
      saveRow(d, dirtyCount())].filter(Boolean));
    foldableSections(d, 'pm.camsFold', draw); d.scrollTop = y;
  };
  draw(); d.showModal(); if (was) d.scrollTop = was.y;
}

// Names of a position, written as in the user's own photos: nearest city of the offline database, then the city, region
// and country names most used on the photos near that city (country in French when there is none).
let spellMemo = null;
function placeSpelling() {
  if (spellMemo && spellMemo.v === dataVer && spellMemo.n === gpsZoneCache.size) return spellMemo;
  const city = new Map(), land = new Map(), put = (m, k, v) => { let c = m.get(k); if (!c) m.set(k, c = new Map()); tally(c, v); };
  for (const it of state.items) {
    const pl = cur(it, 'place'), z = pl && gpsZoneOf(it); if (!z || !z.cc) continue;
    if (pl.city && pl.country) put(city, z.city + '|' + z.cc, JSON.stringify([pl.city, pl.state || '', pl.country, pl.countryCode || z.cc]));
    if (pl.country) put(land, z.cc, pl.country);
  }
  const top = (m) => new Map([...m].map(([k, c]) => [k, byCount(c)[0][0]]));
  return spellMemo = { v: dataVer, n: gpsZoneCache.size, city: top(city), land: top(land) };
}
// French names of well-known cities and regions (the offline database has the English or local ones)
const FR_NAMES = new Map('FR Brittany=Bretagne|FR Corsica=Corse|FR New Aquitaine=Nouvelle-Aquitaine|FR Normandy=Normandie|PT Lisbon=Lisbonne|GB London=Londres|GB Edinburgh=Édimbourg|GB Dover=Douvres|GB Canterbury=Cantorbéry|GB England=Angleterre|GB Scotland=Écosse|GB Wales=Pays de Galles|GB Northern Ireland=Irlande du Nord|ES Barcelona=Barcelone|ES Seville=Séville|ES Sevilla=Séville|ES Córdoba=Cordoue|ES Granada=Grenade|ES Zaragoza=Saragosse|ES Valencia=Valence|ES Andalusia=Andalousie|ES Catalonia=Catalogne|ES Balearic Islands=Îles Baléares|ES Canary Islands=Îles Canaries|IT Venice=Venise|IT Genoa=Gênes|IT Bologna=Bologne|IT Verona=Vérone|IT Padova=Padoue|IT Siena=Sienne|IT Pisa=Pise|IT Palermo=Palerme|IT Tuscany=Toscane|IT Sicily=Sicile|IT Sardinia=Sardaigne|IT Lombardy=Lombardie|IT Lazio=Latium|DE Hamburg=Hambourg|DE Köln=Cologne|DE Frankfurt am Main=Francfort-sur-le-Main|DE Nürnberg=Nuremberg|DE Dresden=Dresde|DE Aachen=Aix-la-Chapelle|DE Freiburg=Fribourg-en-Brisgau|DE Bavaria=Bavière|AT Vienna=Vienne|AT Salzburg=Salzbourg|CH Geneva=Genève|CH Basel=Bâle|CH Bern=Berne|CH Zürich=Zurich|CH Luzern=Lucerne|BE Brussels=Bruxelles|BE Antwerpen=Anvers|BE Gent=Gand|BE Brugge=Bruges|NL The Hague=La Haye|DK Copenhagen=Copenhague|GR Athens=Athènes|GR Thessaloníki=Thessalonique|PL Warsaw=Varsovie|PL Kraków=Cracovie|RO Bucharest=Bucarest|RU Moscow=Moscou|RU Saint Petersburg=Saint-Pétersbourg|MT Valletta=La Valette|EG Cairo=Le Caire|EG Alexandria=Alexandrie|DZ Algiers=Alger|MA Marrakesh=Marrakech|MA Tangier=Tanger|LB Beirut=Beyrouth|IL Jerusalem=Jérusalem|CN Beijing=Pékin|KR Seoul=Séoul|SG Singapore=Singapour|VN Hanoi=Hanoï|VN Ho Chi Minh City=Hô Chi Minh-Ville|CU Havana=La Havane|MX Mexico City=Mexico|CA Montreal=Montréal|CA Quebec=Québec|US New Orleans=La Nouvelle-Orléans|US Philadelphia=Philadelphie|US California=Californie|US Florida=Floride|US Virginia=Virginie|US West Virginia=Virginie-Occidentale|US Pennsylvania=Pennsylvanie|US Louisiana=Louisiane|US Georgia=Géorgie|US North Carolina=Caroline du Nord|US South Carolina=Caroline du Sud|US New Mexico=Nouveau-Mexique|US Hawaii=Hawaï'.split('|').map(x => x.split('=')));
const frName = (cc, x) => FR_NAMES.get(cc + ' ' + x) || x || '';
const landNames = new Intl.DisplayNames('fr', { type: 'region' });
// Name of a country: the one most used on the photos, else in French
const landName = (cc, other = '') => { const own = placeSpelling().land.get(cc); if (own) return own; try { return landNames.of(cc); } catch { return other; } };
// Language of the names of cities and regions (countries always in French): for all, and by country. Library entry
// autotags.langues = { d, by: { GH: 'en' } }. The offline database has the English or local name only.
const NAME_LANGS = [['fr', 'Français'], ['en', 'Anglais'], ['local', 'Langue du pays']];
const nameLangs = () => { const e = lib().autotags.langues; return e && !e.del ? { d: e.d || 'fr', by: e.by || {} } : { d: 'fr', by: {} }; };
const nameLang = (cc) => { const l = nameLangs(); return l.by[(cc || '').toUpperCase()] || l.d; };
const geoName = (cc, x) => nameLang(cc) === 'fr' ? frName(cc, x) : x || '';
function setNameLangs(d, by) {
  const say = (v) => NAME_LANGS.find(l => l[0] === v)[1].toLowerCase();
  libPut('autotags', 'langues', { d, by, s: 'Langue des noms de lieux', p: [`Par défaut : ${say(d)}`, ...Object.entries(by).map(([cc, v]) => `${landNames.of(cc)} : ${say(v)}`)].join(' ; ') });
  touch(null); // proposals and « Vérifier » follow
}
function openNameLangs() {
  const d = openSheet({ calm: true, id: 'langsdlg' });
  const draw = () => {
    const y = d.scrollTop, L = nameLangs(), name = (cc) => landNames.of(cc);
    const pick = (label, v, run) => h('select', { 'aria-label': label, onchange: (e) => { run(e.target.value); draw(); } }, NAME_LANGS.map(([k, t]) => h('option', { value: k, selected: k === v || null }, t)));
    const row = (cc) => h('div', { class: 'orderrow abbrow', 'data-cc': cc }, h('span', { class: 'grow' }, name(cc)), pick(name(cc), L.by[cc], (v) => setNameLangs(L.d, { ...L.by, [cc]: v })),
      h('button', { class: 'ghost io', title: 'Retirer', 'aria-label': `Retirer : ${name(cc)}`, onclick: () => { const by = { ...L.by }; delete by[cc]; setNameLangs(L.d, by); draw(); } }, icon('close')));
    const add = async () => {
      const x = await askText('Ajouter un pays', { hint: 'Pays', label: 'Ajouter', options: landList().filter(n => !L.by[landCode(n)]) }); if (!x) return;
      const cc = landCode(x.v.trim()); if (!cc) return toast('Pays inconnu.', 'error');
      if (!L.by[cc]) setNameLangs(L.d, { ...L.by, [cc]: L.d === 'en' ? 'fr' : 'en' });
      draw();
    };
    const by = Object.keys(L.by).sort((a, b) => byFr(name(a), name(b)));
    d.replaceChildren(sheetHead('Langue des noms de lieux', 'Villes et régions'),
      cls(sheetSec('Par défaut', h('div', { class: 'orderrow abbrow', 'data-cc': '*' }, h('span', { class: 'grow' }, by.length ? 'Autres pays' : 'Tous les pays'), pick('Par défaut', L.d, (v) => setNameLangs(v, L.by)))), 'orderlist'),
      cls(sheetSec('Par pays', ...by.map(row), h('button', { class: 'text', 'data-k': 'add', onclick: add }, icon('plus'), 'Ajouter un pays')), 'orderlist'), closeRow(d));
    d.scrollTop = y;
  };
  draw(); d.showModal();
}
// --- City, region and country of a photo against its position (« Vérifier »). Answers of the worker kept by position and names.
const placeSeen = new Map();
const placeKey = (it) => { const g = cur(it, 'gps'), p = cur(it, 'place'); return g && p && (p.city || p.state || p.country || p.countryCode) ? [gpsKey(g), p.city, p.state].join('|') : null; };
let otherNames = null; // French name → those of the offline database
const spellings = (x) => {
  if (!x) return [];
  if (!otherNames) { otherNames = new Map(); for (const [k, v] of FR_NAMES) addTo(otherNames, fold(v), k.slice(3)); }
  return [x, ...(otherNames.get(fold(x)) || [])];
};
async function loadPlaces(items) {
  const need = new Map();
  for (const it of items) { const k = placeKey(it); if (k && !placeSeen.has(k) && !need.has(k)) { const p = cur(it, 'place'), [lat, lon] = gpsKey(cur(it, 'gps')).split(',').map(Number); need.set(k, { lat, lon, city: spellings(p.city), state: spellings(p.state) }); } }
  if (!need.size) return;
  const res = await etGeo({ type: 'placesAround', list: [...need.values()] });
  [...need.keys()].forEach((k, i) => placeSeen.set(k, res[i]));
}
// Code of a country written in French or English; places apart that are written with the country they belong to
let landCodes = null;
function landCode(name) {
  if (!landCodes) {
    landCodes = new Map([['usa', 'US'], ['etats-unis d\'amerique', 'US'], ['united states of america', 'US'], ['uk', 'GB'], ['angleterre', 'GB'], ['ecosse', 'GB'], ['republique tcheque', 'CZ']]);
    const en = new Intl.DisplayNames('en', { type: 'region' }), A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const a of A) for (const b of A) for (const n of [landNames, en]) { const x = n.of(a + b); if (x && x !== a + b && !landCodes.has(fold(x)) && new Intl.Locale('und-' + a + b).region === a + b) landCodes.set(fold(x), a + b); }
  }
  return landCodes.get(fold(name)) || '';
}
const LAND_PARTS = Object.fromEntries(['FR GP MQ GF RE YT PM BL MF NC PF WF TF', 'US PR GU VI AS MP', 'GB GG JE IM GI BM KY VG FK', 'NL AW CW SX BQ', 'DK GL FO', 'NO SJ', 'FI AX', 'CN HK MO', 'AU NF CX CC'].flatMap(l => { const [a, ...r] = l.split(' '); return r.map(x => [x, a]); }));
// Names of the countries, in French
const landList = () => { landCode(''); return [...new Set(landCodes.values())].filter(cc => !/^(EU|EZ|UN|ZZ|QO|XA|XB)$/.test(cc)).map(cc => landNames.of(cc)).sort(byFr); };
const landOf = (cc) => LAND_PARTS[cc] || cc;
// Fields that do not agree with the position: those written again, the others as they are
function findBadPlaces(list) {
  return list.flatMap(it => {
    const k = placeKey(it), a = k && placeSeen.get(k), z = a && gpsZoneOf(it); if (!z || !z.cc || z.km > 20 || !a.cc.length) return [];
    const p = { ...EMPTY_PLACE, ...cur(it, 'place') }, near = a.cc.map(landOf), off = (cc) => !!cc && !near.includes(landOf(cc)), own = landCode(p.country);
    const land = off(own) || (!own && off(p.countryCode.toUpperCase())), code = off(p.countryCode.toUpperCase()), city = a.city === 'away' || (land && !!p.city && a.city !== 'here'), state = a.state === 'away' || (a.state === 'sub' && z.cc === 'FR') || (land && !!p.state && a.state !== 'here');
    if (!land && !code && !city && !state) return [];
    const to = { ...p }, bad = [];
    if (city) { to.city = geoName(z.cc, z.city); bad.push(p.city); }
    if (state) { to.state = geoName(z.cc, z.region); bad.push(a.state === 'sub' ? `${p.state} (département)` : p.state); }
    if (land) { try { to.country = landNames.of(z.cc); } catch { to.country = z.country; } bad.push(p.country); }
    if (land || code) { to.countryCode = z.cc; if (!land || !p.country) bad.push(p.countryCode); }
    return [{ it, from: `${bad.filter(Boolean).join(', ')} · position près de ${geoName(z.cc, z.city)}`, to: [{ k: 'fix', label: 'Corriger le lieu', text: [to.city, to.state, to.country].filter(Boolean).join(', '), hint: 'd\'après la position', run: () => { setEdit(it, 'place', to); learnPlaces([it]); } }] }];
  });
}
function namesOf(z) {
  if (!z || !z.cc) return null;
  const own = placeSpelling().city.get(z.city + '|' + z.cc), lang = nameLangs().by[z.cc];
  // A language chosen for the country comes before the spelling of the photos (but a name in another script is the local one)
  if (own && (!lang || (lang === 'local' && /[^\u0000-\u024f\u1e00-\u1eff\u2000-\u206f]/.test(own)))) { const [city, state, country, countryCode] = JSON.parse(own); return { city, state, country, countryCode }; }
  const country = landName(z.cc, z.country);
  return z.km > 25 ? { country, countryCode: z.cc } : { city: geoName(z.cc, z.city), state: geoName(z.cc, z.region), country, countryCode: z.cc };
}
function habitOf(g) {
  let best = null, at = Infinity;
  for (const p of autoMem().habits) { if (Math.abs(p.gps.lat - g.lat) > 0.1) continue; const m = kmBetween(p.gps, g) * 1000; if (m <= p.r && m < at) { best = p; at = m; } }
  return best;
}
// Received or captured pictures: neither the phone's position nor a trip
const RECEIVED = /screenshot|screen_record|capture|whatsapp|-wa\d{3,}|telegram|messenger|signal-|snapchat|download/i;
const takenHere = (it) => !!it.meta && !RECEIVED.test((it.rel || '') + '/' + it.name) && (!!camOf(it) || isVideo(it) || !!cur(it, 'gps'));

// --- Trips and events: photos far from the place lived in at that time (most days with photos within ± 3 months), without
// a break; else many photos in a row. Those already carrying a keyword of their own are left out.
const TRIP_KM = 60, TRIP_GAP = 3 * 864e5, TRIP_MIN = 10, EVT_GAP = 3 * 36e5, EVT_MIN = 20;
let eventMemo = null;
function eventScan() {
  const mem = autoMem();
  if (eventMemo && eventMemo.v === dataVer && eventMemo.mem === mem) return eventMemo;
  const list = state.items.filter(takenHere).map(it => ({ it, t: dtMs(cur(it, 'date')), g: cur(it, 'gps') })).filter(x => x.t != null).sort((a, b) => a.t - b.t);
  const month = (t) => { const d = new Date(t); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  const cells = new Map(); // half a degree → { days per month, mean position }
  for (const x of list) if (x.g) {
    const k = Math.round(x.g.lat * 2) + ',' + Math.round(x.g.lon * 2); let c = cells.get(k); if (!c) cells.set(k, c = { m: new Map(), n: 0, lat: 0, lon: 0 });
    const mo = month(x.t); if (!c.m.has(mo)) c.m.set(mo, new Set()); c.m.get(mo).add(Math.floor(x.t / 864e5)); c.n++; c.lat += x.g.lat; c.lon += x.g.lon;
  }
  const homes = new Map();
  const homeOf = (t) => {
    const mo = month(t);
    if (!homes.has(mo)) {
      let best = null, at = 0;
      for (const c of cells.values()) { let s = 0; for (let i = -3; i <= 3; i++) s += (c.m.get(mo + i) || { size: 0 }).size; if (s > at) { at = s; best = c; } }
      homes.set(mo, best && { lat: best.lat / best.n, lon: best.lon / best.n });
    }
    return homes.get(mo);
  };
  const found = [], add = (k, l) => found.push({ k, a: l[0].t, b: l[l.length - 1].t, items: l.map(x => x.it) });
  const inTrip = new Set();
  let from = -1, last = -1;
  const close = () => { if (from >= 0) { const l = list.slice(from, last + 1); if (l.length >= TRIP_MIN) { add('trip', l); for (const x of l) inTrip.add(x); } } from = -1; };
  list.forEach((x, i) => {
    if (from >= 0 && x.t - list[last].t > TRIP_GAP) close();
    if (!x.g) return;
    const far = kmBetween(homeOf(x.t), x.g) > TRIP_KM;
    if (far) { if (from < 0) from = i; last = i; } else close();
  });
  close();
  let run = [];
  const end = () => { if (run.length >= EVT_MIN) add('event', run); run = []; };
  for (const x of list) { if (inTrip.has(x)) { end(); continue; } if (run.length && x.t - run[run.length - 1].t > EVT_GAP) end(); run.push(x); }
  end();
  // Named already: a stored one over most of it, or a keyword of its own
  const total = new Map(), auto = autoRules(), fixed = new Set([...mem.links.values()].map(l => l.tag).concat(mem.rules.flatMap(r => r.do.filter(a => a.f === 'tags').map(a => a.v)), mem.habits.map(p => p.tag)));
  for (const it of state.items) for (const t of cur(it, 'tags') || []) tally(total, t);
  for (const e of found) {
    const over = (x) => (Math.min(x.b, e.b) - Math.max(x.a, e.a) + 6e4) / (Math.min(x.b - x.a, e.b - e.a) + 6e4);
    e.known = mem.events.find(x => x.a != null && x.b != null && over(x) >= 0.5) || null;
    if (e.known) continue;
    const c = new Map(); for (const it of e.items) for (const t of keywordsOf(it)) tally(c, t);
    for (const [t, n] of c) if (n >= e.items.length * 0.6 && total.get(t) <= n / 0.7 && !fixed.has(t) && !auto.some(r => autoUnder(t, r.p))) { e.own = t; break; }
  }
  found.sort((a, b) => b.a - a.a);
  return eventMemo = { v: dataVer, mem, list: found, todo: found.filter(e => !e.known && !e.own) };
}
const dayRange = (a, b) => new Intl.DateTimeFormat('fr', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).formatRange(new Date(a), new Date(b));
// Most photographed cities of some photos, and the country
function whereOf(items) {
  const c = new Map(), l = new Map();
  for (const it of items) { const n = placeOf(it, 'city') ? { city: placeOf(it, 'city'), country: placeOf(it, 'country') } : namesOf(gpsZoneOf(it)); if (!n) continue; if (n.city) tally(c, n.city); if (n.country) tally(l, n.country); }
  const top = (m) => byCount(m).map(x => x[0]);
  return { cities: top(c), country: top(l)[0] || '' };
}
const eventStart = (k) => {
  const own = lib().autotags['debut|' + k]; if (own && !own.del) return own.p;
  const names = k === 'trip' ? ['voyages', 'voyage', 'vacances'] : ['evenements', 'evenement'];
  return allKnownTags().find(t => names.includes(sameNameKey(t))) || (k === 'trip' ? 'Voyages' : 'Événements');
};
// A strip of photos; off: those left out (a tap); all of them in the grid with the count
const STRIP = 12;
function photoStrip(items, off, redraw) {
  const step = Math.max(1, items.length / STRIP), l = items.length <= STRIP ? items : Array.from({ length: STRIP }, (_, i) => items[Math.floor(i * step)]);
  return h('div', { class: 'strip' }, ...l.map(it => { const b = h('button', { class: 'ckthumb' + (off && off(it) ? ' out' : ''), 'data-id': it.id, title: off ? `${it.name} : retirer ou remettre` : it.name, 'aria-pressed': off ? String(!off(it)) : null, onclick: () => redraw(it) }); ckThumb(b, it); return b; }));
}
async function openEvents(was = null) { // was: { out, typed, more, all, y } when coming back from the photos
  if (!state.items.length) return toast('Ouvrez d\'abord un dossier de photos.');
  if (state.loading) return toast('Lecture des photos en cours…');
  const d = openSheet({ calm: true, cls: 'wide', id: 'eventsdlg' }), { out, typed } = was || { out: new Set(), typed: new Map() }; let more = was ? was.more : 15, all = !!(was && was.all), title = lsGet('pm.eventTitle', '0') === '1';
  const see = (e) => { const kept = { out, typed, more, all, y: d.scrollTop }; d.close(); showPhotos(e.items, dayRange(e.a, e.b), { back: { label: 'Voyages', run: () => openEvents(kept) }, review: { off: (it) => out.has(it.id), flip: (it, on) => { on ? out.delete(it.id) : out.add(it.id); }, apply: null } }); };
  const store = (e, o) => { const day = (t) => msToDt(t); libPut('autotags', e.known ? e.known.id : `evt|${day(e.a)}`, { a: day(e.a), b: day(e.b), k: e.k, ...o, s: e.k === 'trip' ? 'Voyage' : 'Événement', p: `${dayRange(e.a, e.b)} : ${o.tag || 'mis de côté'}` }); };
  const name = (e, tag) => {
    const items = e.items.filter(it => !out.has(it.id)), p = parentOf(tag); if (!items.length) return;
    if (p) libPut('autotags', 'debut|' + e.k, { s: e.k === 'trip' ? 'Voyages : début du mot-clé' : 'Événements : début du mot-clé', p });
    store(e, { tag });
    for (const it of items) { tagsMore(it, [tag]); if (title && !cur(it, 'title')) setEdit(it, 'title', leafOf(tag)); }
    afterEdit(items); draw();
    toast(`« ${leafOf(tag)} » ajouté à ${plural(items.length, 'photo')}.`, 'ok');
  };
  const card = (e) => {
    const w = whereOf(e.items), id = e.k + e.a, year = new Date(e.a).getUTCFullYear(), n = e.items.filter(it => !out.has(it.id)).length;
    const def = typed.get(id) ?? `${eventStart(e.k)}/${e.k === 'trip' && (w.cities[0] || w.country) ? `${w.cities[0] || w.country} ${year}` : ''}`;
    const inp = h('input', { type: 'text', class: 'grow', value: (e.known ? e.known.tag : e.own) || def, list: 'dl-events', 'aria-label': 'Mot-clé' }), ok = h('button', { class: 'io', title: 'Ajouter ce mot-clé aux photos', 'data-k': 'ok' }, icon('check'));
    const look = () => { ok.disabled = !cleanPath(inp.value) || /\/\s*$/.test(inp.value); };
    inp.addEventListener('input', () => { typed.set(id, inp.value); look(); }); look();
    ok.onclick = () => name(e, cleanPath(inp.value));
    inp.addEventListener('keydown', (x) => { if (x.key === 'Enter') { x.preventDefault(); if (!ok.disabled) ok.click(); } });
    return h('div', { class: 'todogrp', 'data-k': e.k, 'data-a': msToDt(e.a) }, h('div', { class: 'tagdupname' }, h('span', { class: 'grow' }, [w.cities.slice(0, 2).join(', '), w.country].filter(Boolean).join(', ') || 'Lieu inconnu', h('small', {}, dayRange(e.a, e.b))), useChip(n, () => see(e))),
      photoStrip(e.items, (it) => out.has(it.id), (it) => { flipIn(out, it.id); draw(); }),
      h('div', { class: 'row one' }, inp, ok, ignoreBtn(() => { store(e, { no: 1 }); draw(); })));
  };
  const draw = () => {
    if (!d.isConnected) return;
    const y = d.scrollTop, s = eventScan(), l = all ? s.list : s.todo, dirty = dirtyCount();
    let left = more;
    const sec = (k, label) => { const x = l.filter(e => e.k === k), show = x.slice(0, Math.max(0, left)); left -= show.length; return show.length ? sheetSec(label, ...show.map(card)) : null; };
    d.replaceChildren(...[sheetHead('Voyages et événements', !all && l.length ? `${l.length} à nommer` : null),
      tagList('dl-events'),
      l.length ? h('div', { class: 'sheetsec' }, h('label', { class: 'switch' }, h('span', { class: 't' }, 'Remplir aussi le titre, s\'il est vide'), h('input', { type: 'checkbox', id: 'evt-title', checked: title || null, onchange: (e) => { title = e.target.checked; lsSet('pm.eventTitle', title ? '1' : '0'); } }))) : emptyBox(icon('calendar', 'hero'), 'Aucun voyage à nommer'),
      sec('trip', 'Voyages'), sec('event', 'Événements'),
      l.length > more ? h('button', { class: 'text', onclick: () => { more += 30; draw(); } }, `Afficher la suite (${l.length - more})`) : null,
      s.list.length > s.todo.length ? h('div', { class: 'sheetsec ckfile' }, h('button', { class: 'text small', 'data-k': 'all', onclick: () => { all = !all; draw(); } }, all ? 'Masquer ceux déjà nommés ou ignorés' : `Afficher aussi ceux déjà nommés ou ignorés (${s.list.length - s.todo.length})`)) : null,
      saveRow(d, dirty)].filter(Boolean));
    foldableSections(d, 'pm.eventFold', draw); d.scrollTop = y;
  };
  d.append(sheetHead('Voyages et événements'), emptyBox(icon('calendar', 'hero'), 'Recherche…'), closeRow(d)); d.showModal();
  await sleep(30);
  try { await loadGpsZones(eventScan().list.flatMap(e => e.items)); } catch (e) { console.warn('zones', e); }
  draw(); if (was) d.scrollTop = was.y;
}
// Last row of a window whose changes wait to be saved
const saveRow = (d, dirty, ...more) => h('div', { class: 'frow' }, h('button', { class: 'ghost', onclick: () => d.close() }, 'Fermer'), ...more,
  dirty ? h('button', { class: 'save', disabled: state.saving || null, onclick: () => { d.close(); saveAll(); } }, `Enregistrer (${dirty})`) : null);

// --- « À traiter »: everything the page can fill by itself, in groups (one value, its photos); nothing changes before a tap.
// TODO[kind] = { label, find(items) → [{ key, label, items, run(it) }] }, in the order they build on each other.
const byGroup = (m, key, label, it, run) => { let g = m.get(key); if (!g) m.set(key, g = { key, label, items: [], runs: new Map() }); g.items.push(it); g.runs.set(it, run); };
const groupsBy = (fn) => (items) => { const m = new Map(), put = (key, label, it, run) => byGroup(m, key, label, it, run); fn(items, put); return [...m.values()].map(g => ({ ...g, run: (it) => g.runs.get(it)(it) })); };
const TODO = {
  date: { label: 'Date d\'après le nom du fichier', find: groupsBy((items, put) => { for (const it of items) { if (cur(it, 'date')) continue; const r = dateFromName(it.name); if (r) put(r.dayOnly ? 'day' : 'full', r.dayOnly ? 'Jour seulement (12:00)' : 'Date et heure', it, () => { setEdit(it, 'date', r.date); if (r.offset) setEdit(it, 'offset', r.offset); }); } }) },
  habit: { label: 'Lieux habituels', find: groupsBy((items, put) => {
    if (!autoMem().habits.length) return;
    for (const it of items) {
      const g = cur(it, 'gps'), p = g && habitOf(g); if (!p) continue;
      const pl = cur(it, 'place') || {}, other = pl.sublocation && p.sublocation && fold(pl.sublocation) !== fold(p.sublocation);
      const tag = p.tag && !other && !(cur(it, 'tags') || []).some(t => under(t, p.tag)) ? p.tag : '', names = !other && Object.keys(EMPTY_PLACE).some(k => p[k] && !pl[k]);
      if (tag || names) put(p.name, p.name, it, () => { fillPlaceOf(it, p); if (tag) tagsMore(it, [tag]); });
    } }) },
  near: { label: 'Position des photos voisines (moins de 30 min)', find: groupsBy((items, put) => {
    const need = items.filter(it => it.meta && !cur(it, 'gps') && !it.meta.gpsBlank && takenHere(it)); if (!need.length) return;
    for (const { it, ref } of gpsNeighbors(need, 30)) {
      const g = cur(ref, 'gps'), pl = cur(ref, 'place') || {}, n = namesOf(gpsZoneOf(ref)) || {}, label = [pl.sublocation, pl.city || n.city, pl.country || n.country].filter(Boolean).join(', ') || gpsKey(g);
      put(label, label, it, () => { setEdit(it, 'gps', { lat: g.lat, lon: g.lon, alt: g.alt ?? null }); fillPlaceOf(it, pl); });
    } }) },
  place: { label: 'Noms de lieu d\'après la position', find: groupsBy((items, put) => { for (const it of items) {
    const n = namesOf(gpsZoneOf(it)); if (!n) continue;
    const pl = cur(it, 'place') || {}; if (pl.country && n.country && fold(pl.country) !== fold(n.country)) continue;
    if (pl.city && n.city && fold(pl.city) !== fold(n.city) && pl.country) continue;
    if ((n.city && !pl.city) || (n.country && !pl.country)) { const l = [n.city, n.state, n.country].filter(Boolean).join(', '); put(l, l, it, () => fillPlaceOf(it, pl.city && fold(pl.city) !== fold(n.city) ? { country: n.country, countryCode: n.countryCode } : n)); }
  } }) },
  zone: { label: 'Fuseau horaire d\'après la position', find: groupsBy((items, put) => { for (const it of items) {
    if (cur(it, 'offset') || !it.meta || (it.meta.utcOnly && !('date' in it.edits))) continue;
    const z = gpsZoneOf(it), t = z && z.zone && dtMs(cur(it, 'date')); if (t == null || !z) continue;
    put(z.zone, zoneLabel(z.zone), it, () => setEdit(it, 'offset', minToOffset(zoneOffsetForLocal(z.zone, t))));
  } }) },
  rule: { label: 'Règles', find: groupsBy((items, put) => { for (const r of autoMem().rules) { const l = ruleSays(r); for (const it of items) if (ruleHits(r, it) && r.do.some(a => doValue(it, a))) put(r.id, l, it, () => doRule(it, r)); } }) },
  cam: { label: 'Auteur d\'après l\'appareil', find: groupsBy((items, put) => { for (const it of items) { const a = camAuthor(it); if (a) put(`${camOf(it)}|${a}`, `${a} · ${camOf(it)}`, it, () => camSet([it], '', a)); } }) },
  link: { label: 'Mots-clés automatiques', find: groupsBy((items, put) => {
    if (autoMem().links.size) for (const it of items) for (const t of linkTags(it)) if (!(cur(it, 'tags') || []).some(x => under(x, t))) put(t, t, it, () => tagsMore(it, [t]));
    for (const r of autoRules()) for (const e of findAutoTags(r.k, items)) if (!e.bad.length) for (const t of e.add) put(t, t, e.it, () => tagsMore(e.it, [t]));
  }) },
  event: { label: 'Voyages et événements déjà nommés', find: groupsBy((items, put) => {
    const ev = autoMem().events.filter(e => e.tag && e.a != null); if (!ev.length) return;
    const wider = new Map(); for (const e of eventScan().list) if (e.known && e.known.tag) for (const it of e.items) wider.set(it, e.known);
    for (const it of items) { if (!takenHere(it)) continue; const t = dtMs(cur(it, 'date')); if (t == null) continue;
      const e = ev.find(x => t >= x.a && t <= x.b) || wider.get(it); if (e && !(cur(it, 'tags') || []).some(x => under(x, e.tag))) put(e.tag, e.tag, it, () => tagsMore(it, [e.tag])); }
  }) },
  face: { label: 'Visages reconnus', find: (items) => {
    if (!todo.faces) return [];
    const m = new Map(); for (const f of unknownFaces(items)) if (!f.off && f.sure) addTo(m, f.sugg, f);
    return [...m].map(([n, l]) => ({ key: n, label: n, items: [...new Set(l.map(f => f.it))], all: (its) => { const s = new Set(its); nameFaces(l.filter(f => s.has(f.it)), n); } }));
  } },
};
const todo = { dlg: null, faces: false, out: new Set(), more: new Map(), y: 0 }; // out: photos left out (tap); put aside: ignAdd('t', …)
const TODO_DAYS = [['7', '7 jours'], ['30', '30 jours'], ['365', '1 an'], ['all', 'Tout']];
const todoDays = () => { const v = lsGet('pm.todoDays', state.phone ? '30' : 'all'); return TODO_DAYS.some(x => x[0] === v) ? v : '30'; };
let todoMemo = { key: '', items: null, found: new Map() };
function todoScope() {
  const n = todoDays(), from = n === 'all' ? '' : localDt(Date.now() - Number(n) * 864e5).slice(0, 16), key = `${n}|${from}|${dataVer}`;
  if (todoMemo.key !== key) todoMemo = { key, items: state.items.filter(it => it.meta && (!from || dateKey(it) >= from)), found: new Map() };
  return todoMemo.items;
}
// What each kind finds in todoScope() is kept until a photo, the library or the faces change
function todoFind(k, items) {
  const any = ignAny('t'), sig = k === 'face' ? `${todo.faces}|${facesVer}|${faceLibSig()}` : '';
  let m = items === todoMemo.items ? todoMemo.found.get(k) : null;
  if (!m || m.lib !== autoMem() || m.zones !== gpsZoneCache.size || m.sig !== sig) { m = { lib: autoMem(), zones: gpsZoneCache.size, sig, l: TODO[k].find(items) }; if (items === todoMemo.items) todoMemo.found.set(k, m); }
  return m.l.map(g => ({ ...g, k, items: any ? g.items.filter(it => !ignHas('t', it, k, g.key)) : g.items })).filter(g => g.items.length).sort((a, b) => b.items.length - a.items.length);
}
const todoKinds = () => Object.keys(TODO).filter(k => !autoMem().off.includes(k));
const todoOut = (g, it) => todo.out.size > 0 && todo.out.has(`${g.k}|${g.key}|${it.id}`);
function todoDo(g) { const l = g.items.filter(it => !todoOut(g, it)); if (g.all) g.all(l); else for (const it of l) g.run(it); return l; }
// Everything accepted: each kind after what it builds on (a position gives a city, a city gives a keyword)
function todoAll() {
  const done = new Set();
  libBatch(() => { for (let pass = 0; pass < 3; pass++) { let n = 0; for (const k of todoKinds()) { const its = []; for (const g of todoFind(k, todoScope())) its.push(...todoDo(g)); n += its.length; for (const it of its) done.add(it); } if (!n) break; } });
  afterEdit([...done]); return done.size;
}
// Places with photos on many days that have no name yet: { lat, lon, days, items, name }
let cornerMemo = null;
function frequentPlaces() {
  const mem = autoMem(); if (cornerMemo && cornerMemo.v === dataVer && cornerMemo.mem === mem) return cornerMemo.list;
  const S = 500, cells = new Map(), out = [];
  for (const it of state.items) { const g = cur(it, 'gps'); if (!g || !takenHere(it) || habitOf(g)) continue; const k = Math.round(g.lat * S) + ',' + Math.round(g.lon * S); let c = cells.get(k); if (!c) cells.set(k, c = { items: [], days: new Set() }); c.items.push(it); c.days.add(dateKey(it).slice(0, 10)); }
  const used = new Set();
  for (const [k, c] of [...cells].sort((a, b) => b[1].days.size - a[1].days.size)) {
    if (c.days.size < 4) break; if (used.has(k)) continue;
    const [x, y] = k.split(',').map(Number), items = [], days = new Set();
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const q = `${x + i},${y + j}`, e = cells.get(q); if (!e || used.has(q)) continue; used.add(q); items.push(...e.items); e.days.forEach(v => days.add(v)); }
    if (days.size < 6) continue;
    const lat = c.items.reduce((s, it) => s + cur(it, 'gps').lat, 0) / c.items.length, lon = c.items.reduce((s, it) => s + cur(it, 'gps').lon, 0) / c.items.length;
    if (mem.corners.some(e => kmBetween(e, { lat, lon }) < 0.3)) continue;
    const n = new Map(); for (const it of items) { const v = placeOf(it, 'sublocation'); if (v) tally(n, v); }
    const top = byCount(n)[0];
    out.push({ lat: round6(lat), lon: round6(lon), days: days.size, items, name: top && top[1] >= items.length * 0.3 ? top[0] : '' });
    if (out.length >= 12) break;
  }
  cornerMemo = { v: dataVer, mem, list: out }; return out;
}
const RADII = [50, 100, 150, 300, 500, 1000], radiusText = (m) => m >= 1000 ? `${m / 1000} km` : `${m} m`;
const radiusSelect = (v) => h('select', { 'aria-label': 'Rayon', title: 'Rayon' }, [...new Set([...RADII, Number(v) || 150])].sort((a, b) => a - b).map(m => h('option', { value: m, selected: m === (Number(v) || 150) || null }, radiusText(m))));
function cornerCard(c, redraw) {
  const names = namesOf(gpsZoneOf(c.items[0])) || {}, name = h('input', { type: 'text', class: 'grow', value: c.name, placeholder: 'Nom du lieu', 'aria-label': 'Nom du lieu' });
  const tag = h('input', { type: 'text', class: 'grow', list: 'dl-corner', placeholder: 'Mot-clé', 'aria-label': 'Mot-clé' }), rad = radiusSelect(150);
  const ok = async () => {
    const v = name.value.trim(); if (!v) return name.focus();
    const e = lib().places[v], old = e && !e.del ? (({ t, ...x }) => x)(e) : { sublocation: v, city: names.city || '', state: names.state || '', country: names.country || '', countryCode: names.countryCode || '' };
    if (e && !e.del && e.gps && kmBetween(e.gps, c) > 1 && !await askSheet(`« ${v} » existe ailleurs`, null, { icon: 'place', label: 'Le déplacer ici' })) return;
    const t = cleanPath(tag.value); if (t) addKnownTag(t);
    libPut('places', v, { ...old, gps: { lat: c.lat, lon: c.lon, alt: null }, r: Number(rad.value), ...(t ? { tag: t } : {}) });
    redraw();
  };
  for (const el of [name, tag]) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
  return h('div', { class: 'todogrp corner' }, h('div', { class: 'tagdupname' }, h('span', { class: 'grow' }, [names.city, names.country].filter(Boolean).join(', ') || `${c.lat}, ${c.lon}`, h('small', {}, plural(c.days, 'jour'))), useChip(c.items.length, () => { const back = todoBack(); if (todo.dlg) todo.dlg.close(); showPhotos(c.items, 'Lieu fréquent', { back }); })),
    photoStrip(c.items, null, (it) => { const back = todoBack(); if (todo.dlg) todo.dlg.close(); showOne(it, back); }),
    h('div', { class: 'row one' }, name, rad), h('div', { class: 'row one' }, tag, h('button', { class: 'io', title: 'Enregistrer ce lieu', 'data-k': 'ok', onclick: ok }, icon('check')),
      ignoreBtn(() => { libPut('autotags', `coin|${c.lat},${c.lon}`, { lat: c.lat, lon: c.lon, no: 1, s: 'Lieu fréquent ignoré', p: `${c.lat}, ${c.lon}` }); redraw(); })));
}
// Back to « À traiter », where it was
function todoBack() { const y = todo.dlg ? todo.dlg.scrollTop : 0; return { label: 'À traiter', run: () => openTodo(y) }; }
// The photos of a proposal, to look at and tick, then accepted from there
function todoSee(g, back) {
  const key = (it) => `${g.k}|${g.key}|${it.id}`;
  showPhotos(g.items, `${TODO[g.k].label} : ${g.label}`, { back, review: { off: (it) => todoOut(g, it), flip: (it, on) => { on ? todo.out.delete(key(it)) : todo.out.add(key(it)); },
    apply: () => {
      // Found again: a photo may have been completed by hand meanwhile
      const ids = state.pick.ids, now = todoFind(g.k, todoScope()).find(x => x.key === g.key); let l = [];
      if (now) { now.items = now.items.filter(it => ids.has(it.id)); libBatch(() => { l = todoDo(now); }); if (!now.all) afterEdit(l); }
      leavePick(true); toast(l.length ? `${plural(l.length, 'photo')} complétée${l.length > 1 ? 's' : ''}. Reste à enregistrer.` : 'Rien à compléter sur ces photos.', l.length ? 'ok' : '');
    } } });
}
async function openTodo(y0 = 0) {
  if (todo.dlg) return;
  if (!state.items.length) return toast('Ouvrez d\'abord un dossier de photos.');
  if (state.loading) return toast('Lecture des photos en cours…');
  const d = todo.dlg = openSheet({ calm: true, cls: 'wide', id: 'tododlg', onClose: () => { todo.dlg = null; } });
  d.append(sheetHead('À traiter'), emptyBox(icon('apply', 'hero'), 'Recherche…'), closeRow(d)); d.showModal();
  let last = null;
  await ignTake(); await sleep(30);
  const zones = async () => { try { await loadGpsZones(todoScope()); } catch (e) { console.warn('zones', e); } };
  await zones(); draw(); if (y0) d.scrollTop = y0;
  facesReady().then(() => { todo.faces = true; whenIdleIn(d, draw); }).catch(e => console.warn('faces', e));
  function draw(kept) { // kept: only a photo left out or put back
    if (!d.isConnected) return;
    if (kept !== true || !last) { const scope = todoScope(), links = linkScan(); last = { scope, lk: links.list.length + links.starts.length, cams: camScan().odd.length, groups: todoKinds().flatMap(k => todoFind(k, scope)) }; }
    const y = d.scrollTop, { scope, groups, lk, cams } = last, on = todoKinds(), dirty = dirtyCount();
    const n = new Set(groups.flatMap(g => g.items.filter(it => !todoOut(g, it)).map(it => it.id))).size;
    const ev = eventScan().todo.length, corners = on.includes('habit') ? frequentPlaces() : [];
    const card = (g) => { const m = g.items.filter(it => !todoOut(g, it)).length; return h('div', { class: 'todogrp', 'data-k': g.k, 'data-key': g.key }, h('div', { class: 'tagdupname' }, h('span', { class: 'grow' }, g.label), useChip(g.items.length, () => { const back = todoBack(); d.close(); todoSee(g, back); })),
      photoStrip(g.items, (it) => todoOut(g, it), (it) => { flipIn(todo.out, `${g.k}|${g.key}|${it.id}`); draw(true); }),
      h('div', { class: 'row one' }, h('button', { class: 'ghost', 'data-k': 'ok', disabled: !m || null, onclick: () => { let l = []; libBatch(() => { l = todoDo(g); }); if (!g.all) afterEdit(l); draw(); } }, icon('check'), `Accepter (${m})`),
        h('button', { class: 'ghost', 'data-k': 'no', onclick: () => { ignAdd('t', g.items.map(it => [it, g.k, g.key])); draw(); } }, 'Ignorer'))); };
    const sec = (k) => { const l = groups.filter(g => g.k === k), max = todo.more.get(k) || 10; return !l.length ? null : sheetSec(TODO[k].label, ...l.slice(0, max).map(card), l.length > max ? h('button', { class: 'text', onclick: () => { todo.more.set(k, max + 30); draw(); } }, `Afficher la suite (${l.length - max})`) : null); };
    const off = ignAny('t') ? scope.filter(it => ignGet('t', ignName(it))).length : 0;
    d.replaceChildren(...[sheetHead('À traiter', n ? `${plural(n, 'photo')} sur ${scope.length}` : `Rien à compléter sur ${plural(scope.length, 'photo')}`),
      corners.length ? tagList('dl-corner') : null,
      n ? h('div', { class: 'row' }, h('button', { class: 'grow', id: 'btn-todoall', onclick: () => { const m = todoAll(); draw(); toast(`${plural(m, 'photo')} complétée${m > 1 ? 's' : ''}. Reste à enregistrer.`, 'ok'); } }, icon('check'), `Tout accepter (${plural(n, 'photo')})`)) : null,
      h('div', { class: 'sheetacts' }, ev ? h('button', { class: 'sheetbtn', 'data-k': 'events', onclick: () => { d.close(); openEvents(); } }, icon('calendar'), 'Voyages et événements à nommer', h('span', { class: 'note' }, String(ev))) : null,
        lk ? h('button', { class: 'sheetbtn', 'data-k': 'links', onclick: () => { d.close(); openLinks(); } }, icon('tag'), 'Lieux et mots-clés à associer', h('span', { class: 'note' }, String(lk))) : null,
        cams ? h('button', { class: 'sheetbtn', 'data-k': 'cams', onclick: () => { d.close(); openCams(); } }, icon('camera'), 'Auteurs à vérifier', h('span', { class: 'note' }, String(cams))) : null,
        h('button', { class: 'sheetbtn', 'data-k': 'rules', onclick: () => { d.close(); openAutoRules(); } }, icon('apply'), 'Règles automatiques', h('span', { class: 'note' }, String(autoMem().rules.length)))),
      corners.length ? sheetSec('Lieux fréquents à nommer', ...corners.slice(0, 4).map(c => cornerCard(c, draw))) : null,
      ...on.map(sec),
      capChips('Proposer', 'todo-kinds', Object.entries(TODO).map(([k, x]) => [k, x.label]), on, (l) => { libPut('autotags', 'boite', { off: Object.keys(TODO).filter(k => !l.includes(k)), s: 'À traiter', p: 'propositions désactivées' }); draw(); }),
      off ? h('div', { class: 'sheetsec ckfile' }, h('button', { class: 'text small', 'data-k': 'back', onclick: () => { ignBack('t', scope); draw(); } }, `Réafficher les ignorées (${off})`)) : null,
      saveRow(d, dirty)].filter(Boolean));
    footTools(d, segBtns(TODO_DAYS, todoDays(), async (v) => { lsSet('pm.todoDays', v); await zones(); d.scrollTop = 0; draw(); }, { id: 'todo-days' }));
    foldableSections(d, 'pm.todoFold', draw); d.scrollTop = y;
  }
}
// A redraw not asked by the user waits until nothing is being typed in the window
function whenIdleIn(d, run) { if (!d.isConnected) return; const a = document.activeElement; if (a && d.contains(a) && /^(INPUT|SELECT)$/.test(a.tagName) && a.type !== 'checkbox') setTimeout(() => whenIdleIn(d, run), 1500); else run(); }
// Once a day, when the app opens: the photos of the last days that can be completed
async function todoTell(force) {
  const day = localDt(Date.now()).slice(0, 10);
  if (NIGHT || !state.phone || (!force && (navigator.webdriver || lsGet('pm.todoTold', '') === day)) || document.visibilityState !== 'visible') return;
  await ignTake(); await geoLoad();
  const l = todoScope(), its = new Set();
  for (const k of todoKinds()) if (k !== 'face') { await idle(); for (const g of todoFind(k, l)) for (const it of g.items) its.add(it); } // one at a time: the page stays free
  if (!its.size || $('dialog[open]')) return;
  lsSet('pm.todoTold', day);
  toast(`${plural(its.size, 'photo')} à compléter`, '', { label: 'Voir', run: () => openTodo() });
}

// --- Keywords to tidy up (« Analyser »): keywords no photo carries (phone only: there every photo is known, so a count of
// 0 means something), old keywords still on photos (saved changes), keywords of the same name in several places (merge or delete), and the branches never compared with
// each other ([[path, path]], sub-keywords included; twice the same = not compared inside it). These are kept in the
// library, collection autotags, key « apart|a|b » (a collection the deployed script already knows): { a, b, s, p: text }.
const APART = 'apart|';
const tagApart = () => libKeys(lib(), 'autotags').filter(k => k.startsWith(APART)).map(k => lib().autotags[k]).filter(e => e.a && e.b).map(e => [e.a, e.b]);
function setTagApart(list) {
  const want = new Map(list.map(([a, b]) => [APART + [fold(a), fold(b)].sort(byFr).join('|'), [a, b]]));
  libBatch(() => {
    for (const k of libKeys(lib(), 'autotags')) if (k.startsWith(APART) && !want.has(k)) libDel('autotags', k);
    for (const [k, [a, b]] of want) libPut('autotags', k, { a, b, s: 'Ne pas comparer', p: a === b ? a : `${a} ; ${b}` });
  });
}
const tagIn = (t, p) => fold(t) === fold(p) || autoUnder(t, p);
const sameNameKey = (t) => fold(leafOf(t)).replace(/\s+/g, ' ').trim();
let tagAuditMemo = null;
// → { usage, old: tagRuleGroups(), unused: Set of paths, dups: [[path, …]] most used first }
function tagAudit() {
  const apart = tagApart(), k = [dataVer, libRev, autoSig(), JSON.stringify(apart)].join('|');
  if (tagAuditMemo && tagAuditMemo.k === k && tagAuditMemo.lib === lib()) return tagAuditMemo;
  const usage = tagUsage(), nodes = new Set(), used = new Set(usage.keys());
  // A keyword taken off but not saved yet is still in the file
  for (const it of state.items) if (it.edits.tags && it.meta) for (const t of it.meta.tags || []) addLevels(used, t);
  for (const t of libKeys(lib(), 'tags')) addLevels(nodes, t);
  const old = tagRuleGroups(state.items);
  for (const t of usage.keys()) if (!old.size || !ruleFor(t)) nodes.add(t); // an old keyword is settled by its saved change
  const kept = [peopleRoot(), ...autoRules().map(r => r.p)];
  const unused = new Set([...nodes].filter(t => !used.has(t) && !kept.some(p => tagIn(p, t))));
  const n = (t) => (usage.get(t) || new Set()).size, off = (a, b) => apart.some(([p, q]) => (tagIn(a, p) && tagIn(b, q)) || (tagIn(a, q) && tagIn(b, p)));
  const byName = new Map(), dups = [];
  for (const t of nodes) addTo(byName, sameNameKey(t), t);
  for (const l of byName.values()) {
    if (l.length < 2) continue;
    l.sort((a, b) => n(b) - n(a) || byFr(a, b));
    // Under two keywords that are themselves of the same name: settled with them
    const alike = (a, b) => { const p = parentOf(a), q = parentOf(b); return !off(a, b) && !(p && q && p !== q && sameNameKey(p) === sameNameKey(q) && !off(p, q)); };
    const done = new Set(), key = (i, j) => i < j ? i + ',' + j : j + ',' + i;
    // Groups in which every keyword may be compared with every other
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      if (done.has(key(i, j)) || !alike(l[i], l[j])) continue;
      const g = [i, j];
      for (let x = 0; x < l.length; x++) if (!g.includes(x) && g.every(y => alike(l[x], l[y]))) g.push(x);
      for (const x of g) for (const y of g) if (x !== y) done.add(key(x, y));
      dups.push(g.sort((a, b) => a - b).map(x => l[x]));
    }
  }
  dups.sort((a, b) => byFr(leafOf(a[0]), leafOf(b[0])));
  return tagAuditMemo = { k, lib: lib(), usage, old, unused, dups };
}
// Where two paths part: Lieux/France/X and Lieux/Italie/X → [Lieux/France, Lieux/Italie]
function apartOf(a, b) {
  const A = a.split('/'), B = b.split('/'); let i = 0;
  while (i < A.length - 1 && i < B.length - 1 && A[i] === B[i]) i++;
  return [A.slice(0, i + 1).join('/'), B.slice(0, i + 1).join('/')];
}
// Counts mean nothing before every photo of the index has been read: the window says so → true (to draw again soon)
function auditWaits(d, title, ic) {
  const st = phone.status || {}, busy = state.phone ? phone.pulling || st.running : state.loading;
  if (!busy && !(state.phone && !state.items.length)) return false;
  d.replaceChildren(sheetHead(title), emptyBox(icon(ic, 'hero'), busy ? 'Lecture des photos en cours…' : 'Aucune photo dans l\'index'), closeRow(d));
  return true;
}
// q: search kept when coming back from the photos
async function openTagAudit(q = '') {
  const old = lsJson('pm.tagApart', null); // kept on the device before
  if (Array.isArray(old)) { setTagApart([...tagApart(), ...old]); localStorage.removeItem('pm.tagApart'); }
  const where = state.phone ? '' : ' du dossier ouvert';
  const d = openSheet({ calm: true, cls: 'wide', id: 'tagauditdlg' }), picked = new Set(), open = new Set(); let more = 30, wait = 0;
  d.addEventListener('close', () => clearTimeout(wait));
  if (state.phone) await refreshFolders(true);
  if (!d.isConnected) return;
  const say = (p) => `« ${p} »`, pairText = ([a, b]) => a === b ? `À l'intérieur de ${say(a)}` : `${say(a)} et ${say(b)}`;
  const see = (path) => { const back = backTo(d, 'Analyse', () => openTagAudit(find.q)); d.close(); showPhotos(photosWithTag(path), `Mot-clé « ${path} »`, { back }); };
  for (const p of treeBranches(pathTree(tagAudit().unused))) open.add(p);
  // Search over every section: a card stays whole as soon as one of its keywords matches
  const find = sheetFind(d, 'Chercher un mot-clé', q, () => { more = 30; draw(); }), hit = find.hit;

  const merge = async (to, from) => {
    const n = new Set(from.flatMap(p => [...(tagAudit().usage.get(p) || [])])).size;
    if (!await askSheet(`Fusionner dans ${say(to)} ?`, `${from.map(say).join(', ')} → ${say(to)} · ${n ? plural(n, 'photo') + where + ' à enregistrer ensuite' : `aucune photo${where} à changer`}`, { icon: 'move', label: 'Fusionner' })) return;
    // Two names of a person: the faces follow
    const root = peopleRoot(), touched = new Set();
    if (parentOf(to) === root) for (const p of from) if (parentOf(p) === root) {
      const l = photosWithFace(leafOf(p)); renameFaceIn(l, leafOf(p), leafOf(to)); l.forEach(it => touched.add(it)); joinLearned(leafOf(p), leafOf(to));
    }
    moveTags(from.filter(p => !from.some(q => q !== p && under(p, q))).map(p => [p, to]), () => '', true);
    if (touched.size) afterEdit([...touched]);
    draw();
  };
  const remove = async (paths, ask) => {
    const usage = tagAudit().usage, n = new Set(paths.flatMap(p => [...(usage.get(p) || [])])).size, kids = allKnownTags().filter(t => paths.some(p => t !== p && under(t, p))).length;
    const names = paths.slice(0, 12).map(say).join(', ') + (paths.length > 12 ? ` et ${paths.length - 12} autres` : '');
    if (!await askSheet(paths.length > 1 ? `Supprimer ${paths.length} mots-clés ?` : `Supprimer ${say(paths[0])} ?`,
      [paths.length > 1 ? names : '', kids ? `avec ${subTags(kids)}` : '', n ? `retiré de ${plural(n, 'photo')}${where}, à enregistrer ensuite` : `aucune photo${where} à changer`].filter(Boolean).join(' · '),
      { icon: 'trash', label: 'Supprimer', danger: true })) return;
    const set = new Set(paths);
    rewriteTags(t => levels(t).some(p => set.has(p)) ? null : t, '', ask && (n || !state.phone) ? paths.map(p => ({ path: p, to: null, kids: null })) : null, true);
    picked.clear(); draw();
  };
  const separate = (g) => {
    const pairs = g.flatMap((a, i) => g.slice(i + 1).map(b => [a, b])), opts = new Map();
    const put = (l) => { setTagApart([...tagApart(), ...l]); draw(); };
    for (const [a, b] of pairs) {
      const p = apartOf(a, b), r = a.split('/')[0];
      if (p[0] !== a || p[1] !== b) opts.set(pairText(p), p);
      if (r === b.split('/')[0]) opts.set(pairText([r, r]), [r, r]);
    }
    actionSheet('Ne pas comparer', g.map(say).join(', '), [
      { icon: 'close', label: g.length > 2 ? `Seulement ces ${g.length} mots-clés` : 'Seulement ces deux mots-clés', run: () => put(pairs) },
      ...[...opts].map(([label, p]) => ({ icon: 'ungroup', label, run: () => put([p]) }))]);
  };

  // Photos still carrying a keyword changed in the library (saved change)
  const oldSec = ({ old }) => {
    const n = new Set([...old.values()].flatMap(g => [...g.photos])).size, apply = (roots) => { applyTagRules(old, new Set(roots)); draw(); };
    return sheetSec('Anciens mots-clés',
      old.size ? h('div', { class: 'cktools' }, h('span', { class: 'cnt' }, plural(old.size, 'changement') + ` · ${plural(n, 'photo')}${where}`),
        old.size > 1 ? h('button', { class: 'ghost small', 'data-k': 'oldall', onclick: () => apply(old.keys()) }, 'Tout appliquer') : null) : h('p', { class: 'small muted' }, 'Aucun'),
      ...[...old].sort((a, b) => byFr(a[0], b[0])).map(([root, g]) => h('div', { class: 'tagdup', 'data-old': root },
        h('div', { class: 'tagdupname' }, h('span', { class: 'grow' }, ruleText(root, g.rule)),
          useChip(g.photos.size, () => { const back = backTo(d, 'Analyse', () => openTagAudit(find.q)); d.close(); showPhotos([...g.photos], `Mot-clé « ${root} »`, { back }); })),
        rulePairs(root, g),
        h('div', { class: 'row one' }, h('button', { class: 'ghost', 'data-k': 'oldok', onclick: () => apply([root]) }, icon('check'), `Appliquer (${g.photos.size})`),
          h('button', { class: 'ghost', 'data-k': 'oldno', title: 'Ne plus proposer ce changement', onclick: () => { forgetTagRule(root); draw(); } }, 'Oublier')))));
  };
  const unusedSec = ({ unused: every }) => {
    // While searching, only what is seen can be ticked
    const unused = new Set([...every].filter(p => hit(p))), root = pathTree(unused), finding = find.on;
    const all = unused.size && [...unused].every(p => picked.has(p));
    const flip = (p, on) => { if (on) for (const t of unused) { if (under(t, p)) picked.add(t); } else { for (const t of every) if (under(t, p) || under(p, t)) picked.delete(t); } draw(); };
    return sheetSec('Sans photo',
      phone.excluded.length ? h('p', { class: 'small muted' }, `Dossiers exclus de l'index non comptés : ${phone.excluded.join(', ')}`) : null,
      !unused.size ? h('p', { class: 'small muted' }, 'Aucun') : null,
      unused.size ? h('div', { class: 'cktools' }, h('span', { class: 'cnt' }, plural(unused.size, 'mot') + (unused.size > 1 ? '-clés' : '-clé')),
        h('button', { class: 'ghost small', 'data-k': 'all', onclick: () => { if (all) for (const p of unused) for (const t of levels(p)) picked.delete(t); else for (const t of unused) picked.add(t); draw(); } }, all ? 'Tout désélectionner' : 'Tout sélectionner'),
        finding ? null : treeFoldBtn(() => treeBranches(root), open, draw)) : null,
      unused.size ? treeList(root, { matches: () => true, isOpen: (n) => finding || open.has(n.path), onToggle: (n) => { flipIn(open, n.path); draw(); },
        row: (n) => [unused.has(n.path) ? h('label', { class: 'lbl pk', title: n.path }, h('input', { type: 'checkbox', checked: picked.has(n.path) || null, onchange: (e) => flip(n.path, e.target.checked) }), h('span', { class: 'nm' }, leafOf(n.path)))
          : h('span', { class: 'lbl group' }, leafOf(n.path))] }) : null);
  };
  const dupSec = ({ dups, usage }) => sheetSec('Même nom',
    dups.length ? h('div', { class: 'cktools' }, h('span', { class: 'cnt' }, plural(dups.length, 'doublon') + (where && state.items.length ? ` · photos${where}` : ''))) : h('p', { class: 'small muted' }, 'Aucun'),
    ...dups.slice(0, more).map(g => h('div', { class: 'tagdup', 'data-n': leafOf(g[0]) }, ...g.map(p => {
      const n = (usage.get(p) || new Set()).size, others = g.filter(q => q !== p), auto = autoRules().some(r => autoUnder(p, r.p));
      return h('div', { class: 'tagduprow', 'data-p': p }, h('div', { class: 'tagdupname' }, h('span', { class: 'grow' }, p, auto ? h('small', {}, 'mot-clé automatique') : null),
        useChip(n, () => see(p)) || (state.items.length ? h('span', { class: 'cnt' }, '0 photo') : null)),
      h('div', { class: 'row one' },
        // Never into one of its own sub-keywords
        h('button', { class: 'ghost', 'data-k': 'merge', disabled: others.some(q => under(p, q)) || null, title: `Déplacer ${others.map(say).join(', ')} vers ${say(p)}`, onclick: () => merge(p, others) }, icon('move'), others.length > 1 ? 'Déplacer les autres ici' : 'Déplacer l\'autre ici'),
        h('button', { class: 'ghost io danger', 'data-k': 'del', title: 'Supprimer', 'aria-label': `Supprimer ${say(p)}`, onclick: () => remove([p], true) }, icon('trash'))));
    }), h('button', { class: 'text small', 'data-k': 'apart', onclick: () => separate(g) }, 'Ne pas comparer…'))),
    dups.length > more ? h('button', { class: 'text', onclick: () => { more += 100; draw(); } }, `Afficher la suite (${dups.length - more})`) : null);
  const apartSec = () => {
    const list = tagApart(), shown = list.filter(x => hit(...x)), inp = (k, label) => h('input', { type: 'text', class: 'grow', list: 'dl-apart', 'data-k': k, 'aria-label': label, placeholder: label });
    const a = inp('a', 'Mot-clé'), b = inp('b', 'Autre mot-clé');
    const add = () => { const p = cleanPath(a.value), q = cleanPath(b.value); if (!p || !q) return (p ? b : a).focus(); setTagApart([...list, [p, q]]); draw(); };
    return sheetSec('Ne pas comparer', shown.length ? h('div', { class: 'xlist' }, ...shown.map(x => h('div', { class: 'xrow' }, h('span', { class: 't' }, pairText(x)),
      h('button', { class: 'more', title: 'Retirer', 'aria-label': `Retirer : ${pairText(x)}`, onclick: () => { setTagApart(list.filter(y => y !== x)); draw(); } }, icon('close'))))) : null,
    tagList('dl-apart'),
    h('div', { class: 'row one apartadd' }, a, b, h('button', { class: 'io', title: 'Ajouter', 'data-k': 'add', onclick: add }, icon('plus'))));
  };
  const draw = () => {
    if (!d.isConnected) return;
    clearTimeout(wait);
    if (auditWaits(d, 'Analyser les mots-clés', 'tag')) { wait = setTimeout(draw, 700); return; }
    const y = d.scrollTop, m = tagAudit(), dirty = dirtyCount(), finding = find.on;
    for (const p of picked) if (!m.unused.has(p)) picked.delete(p);
    const roots = [...picked].filter(p => !levels(p, false).some(x => picked.has(x)));
    const old = new Map([...m.old].filter(([root, g]) => hit(root, g.rule.to, ...[...g.pairs].flat()))), dups = m.dups.filter(g => hit(...g));
    // While searching: only the sections with a result, all unfolded
    const secs = [(!finding || old.size) && oldSec({ old }), state.phone && (!finding || [...m.unused].some(p => hit(p))) && unusedSec(m),
      (!finding || dups.length) && dupSec({ dups, usage: m.usage }), (!finding || tagApart().some(x => hit(...x))) && apartSec()].filter(Boolean);
    find.show(sheetHead('Analyser les mots-clés'), secs,
      saveRow(d, dirty, picked.size ? h('button', { class: 'danger', 'data-k': 'delpicked', onclick: () => remove(roots) }, icon('trash'), `Supprimer (${picked.size})`) : null), 'pm.tagAuditFold');
    d.scrollTop = y;
  };
  draw(); d.showModal();
}

// --- Names of the folders of the phone (Vue ▸ Noms de dossiers): folders of the same name in several places, and folders
// whose names are close; to merge, rename or ignore. Case, accents and signs do not count (« Noël_2019 » = « noel 2019 »).
// Ignored: library, collection autotags, key « dossier|same|… » { k, l: paths } or « dossier|near|… », « dossier|date|… » (the same).
const DIR_OFF = 'dossier|';
const dirOff = () => libKeys(lib(), 'autotags').filter(k => k.startsWith(DIR_OFF)).map(id => ({ id, ...lib().autotags[id] })).filter(o => o.l);
// Ignored folders follow a folder renamed, moved or merged
function dirKept(re) {
  libBatch(() => { for (const { id, k, l, s, p } of dirOff()) if (l.some(x => re(x) !== x)) libPut('autotags', id, { k, s, p, l: [...new Set(l.map(re))] }); });
}
// Words of a name, letters and digits apart: [{ w, end }] (end: where it stops in the name)
const dirWords = (t) => [...t.normalize('NFC').matchAll(/\p{L}[\p{L}\p{M}]*|\d+/gu)].map(m => ({ w: fold(m[0]), end: m.index + m[0].length }));
const dirKey = (t) => dirWords(t).map(x => x.w).join(' ') || fold(t).trim();
// Two names close to each other (« Vacances Rome » / « Vacance à Rome », « Week-end » / « Weekend », « Rome (1) »): same words
// in any order, small words and marks of a copy left out, a letter or two apart in a long word. Other numbers: other folders.
const DIR_SMALL = new Set('a à au aux d de des du en et l la le les the of and'.split(' ').map(fold));
const DIR_MONTHS = new Map(['janvier january', 'fevrier february', 'mars march', 'avril april', 'mai may', 'juin june', 'juillet july', 'aout august', 'septembre september', 'octobre october', 'novembre november', 'decembre december']
  .flatMap((x, i) => x.split(' ').map(w => [w, String(i + 1)])));
// « 20190812 », « 2019-08-12 », « 12 août 2019 »: the same numbers
function dirNumbers(w) {
  const m = /^((?:19|20)\d\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])?$/.exec(w);
  return (m ? m.slice(1).filter(Boolean) : [DIR_MONTHS.get(w) || w]).map(x => /^\d/.test(x) ? x.replace(/^0+(?=\d)/, '') : x);
}
// Date a name starts with (« 19-08-12 Rome », year of 2 or 4 digits, « 20190812 ») → { day: count of days, parts, len } or null
function dirDate(t) {
  const m = /^\s*(\d{4}|\d{2})([-_. ])(\d{2})\2(\d{2})(?!\d)/.exec(t) || /^\s*((?:19|20)\d{2})()(\d{2})(\d{2})(?!\d)/.exec(t); if (!m) return null;
  const y = m[1].length === 4 ? +m[1] : +m[1] + (+m[1] < 70 ? 2000 : 1900), at = Date.UTC(y, m[3] - 1, +m[4]), d = new Date(at);
  return d.getUTCMonth() + 1 === +m[3] && d.getUTCDate() === +m[4] ? { day: at / 864e5, parts: [y, +m[3], +m[4]].map(String), len: m[0].length } : null;
}
// Days a name speaks of, wherever the date is in it: « 19-08-12 Rome » (at the start), « Rome 2019-08-12 », « 12-08-2019 »,
// « 12 août 2019 », « août 2019 », « 2019-08 », « 2019 », « 2019-2020 » → { a, b: first and last day (count of days), day: one day only } or null
function dirSpan(t) {
  const start = dirDate(t); if (start) return { a: start.day, b: start.day, day: true };
  const at = (y, m, d) => { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? x.getTime() / 864e5 : null; };
  const one = (y, m, d) => { const a = at(+y, +m, +d); return a == null ? null : { a, b: a, day: true }; }, month = (y, m) => ({ a: at(y, m, 1), b: Date.UTC(y, m, 0) / 864e5 });
  let m = /(?<!\d)((?:19|20)\d\d)([-_. ]?)(0[1-9]|1[0-2])\2(\d\d)(?!\d)/.exec(t), r = m && one(m[1], m[3], m[4]); if (r) return r;
  m = /(?<!\d)(\d\d?)([-_. ])(\d\d?)\2((?:19|20)\d\d)(?!\d)/.exec(t); r = m && one(m[4], m[3], m[1]); if (r) return r;
  const w = dirWords(t).map(x => x.w), i = w.findIndex((x, k) => DIR_MONTHS.has(x) && /^(19|20)\d\d$/.test(w[k + 1] || ''));
  if (i >= 0) { const mo = +DIR_MONTHS.get(w[i]); r = /^\d\d?$/.test(w[i - 1] || '') && one(w[i + 1], mo, w[i - 1]); return r || month(+w[i + 1], mo); }
  m = /(?<!\d)((?:19|20)\d\d)[-_. ](0[1-9]|1[0-2])(?![-_.]?\d)/.exec(t); if (m) return month(+m[1], +m[2]);
  const y = [...t.matchAll(/(?<!\d)((?:19|20)\d\d)(?:[-/](\d\d))?(?!\d)/g)].flatMap(x => [+x[1], ...(+x[2] === (+x[1] + 1) % 100 ? [+x[1] + 1] : [])]); if (!y.length) return null;
  return { a: at(Math.min(...y), 1, 1), b: at(Math.max(...y), 12, 31) };
}
// One folder per day, no day of tolerance (user's rule): only the photos of the night that go on with the evening (before
// DIR_NIGHT o'clock, no break longer than DIR_BREAK hours since the day before) count for the day before.
const DIR_NIGHT = 6, DIR_BREAK = 3;
const DIR_DAYS = 14; // same title at most so many days apart: may be the same event
const DIR_DATES = 10; // a title found on more dates than that: a usual one, only its folders of the same day go together
function dirShape(t) {
  const date = dirDate(t); if (date) t = t.slice(date.len);
  const all = dirWords(t.replace(/\s*\(\d{1,2}\)\s*$/, '').replace(/[\s_-]+(copie|copy)$/i, '')).map(x => x.w), l = all.filter(w => !DIR_SMALL.has(w)), w = (l.length ? l : all).flatMap(dirNumbers).sort();
  return { day: date ? date.day : null, parts: date ? date.parts : [], glued: all.join(''), set: w.join(' '), num: w.filter(x => /^\d/.test(x)).join(' '), text: w.filter(x => !/^\d/.test(x)) };
}
// Are two words at most max letters apart (one added, missing, changed, or two swapped)?
function lettersApart(a, b, max) {
  let old = [], row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const r = [i];
    for (let j = 1; j <= b.length; j++) {
      r[j] = Math.min(row[j] + 1, r[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) r[j] = Math.min(r[j], old[j - 2] + 1);
    }
    old = row; row = r;
  }
  return row[b.length] <= max;
}
const wordsSeen = new Map(); // pairs of words already compared
function wordsClose(a, b) {
  if (a === b || a + 's' === b || b + 's' === a) return true;
  const n = Math.min(a.length, b.length), max = n >= 9 ? 2 : 1;
  if (n < 5 || Math.abs(a.length - b.length) > max) return false;
  const k = a + ' ' + b; let r = wordsSeen.get(k);
  if (r == null) { if (wordsSeen.size > 200000) wordsSeen.clear(); wordsSeen.set(k, r = lettersApart(a, b, max)); }
  return r;
}
function dirClose(x, y) {
  if ((x.day == null) !== (y.day == null) || Math.abs(x.day - y.day) > DIR_DAYS) return false;
  if (x.day != null && x.day === y.day && !x.glued && !y.glued) return true;
  if ((x.glued && x.glued === y.glued) || (x.set && x.set === y.set && (x.text.length || /\d{4}/.test(x.num)))) return true;
  if (x.num !== y.num || !x.text.length || x.text.length !== y.text.length) return false;
  return wordsIn(x.text, y.text);
}
// Are all these words among the others (each one used once)?
function wordsIn(few, many) {
  const left = [...many];
  return few.every(w => { let i = left.indexOf(w); if (i < 0) i = left.findIndex(v => wordsClose(w, v)); if (i < 0) return false; left.splice(i, 1); return true; });
}
// Is all of a name in a longer one (« Rome » in « Vacances Rome 2019 », « Noël » in « Noël 2019 »)?
function dirWithin(x, y) {
  if (!x.text.some(w => w.length >= 3) || x.text.length > y.text.length) return false;
  if (x.day == null ? y.day == null && x.set.length >= y.set.length : y.day == null || x.set.length >= y.set.length || Math.abs(x.day - y.day) > DIR_DAYS) return false;
  const nums = [...y.num.split(' '), ...y.parts];
  return (!x.num || x.num.split(' ').every(n => nums.includes(n))) && wordsIn(x.text, y.text);
}
const DIR_COMMON = 5; // a name found in more names than that: a common word (« Vacances »), nothing to merge
const dirLastOnly = () => lsGet('pm.dirLast', '1') === '1'; // option: only the last folders of the tree
let folderAuditMemo = null;
// Names that can go together: dates at most DIR_DAYS apart, or none for both. shapes → near(day) = their places in the list, in order
function dirNear(shapes) {
  const by = new Map(), kept = new Map(); shapes.forEach((x, i) => addTo(by, x.day, i));
  return (day) => {
    if (!kept.has(day)) kept.set(day, day == null ? by.get(null) : Array.from({ length: 2 * DIR_DAYS + 1 }, (_, k) => by.get(day - DIR_DAYS + k) || []).flat().sort((a, b) => a - b));
    return kept.get(day);
  };
}
// → { info: Map(path → { n, a, b: first and last day }), same: [group], near: [group], dated: [group] }; group = { kind, k, l: [paths], loose: only a part in common }
function folderAudit() {
  const last = dirLastOnly(), key = [dataVer, libRev, last, JSON.stringify(alb.dates), ...phone.excluded].join('|');
  if (folderAuditMemo && folderAuditMemo.key === key && folderAuditMemo.lib === lib()) return folderAuditMemo;
  const own = new Map(), info = new Map();
  const more = (m, p, x) => { const e = m.get(p); if (!e) { m.set(p, { ...x }); return; } e.n += x.n; if (x.a && (!e.a || x.a < e.a)) e.a = x.a; if (x.b > e.b) e.b = x.b; };
  for (const it of state.items) if (it.rel) { const d = dateKey(it) || ''; more(own, it.rel, { n: 1, a: d, b: d }); }
  for (const [rel, x] of own) for (const p of levels(rel)) more(info, p, x);
  const off = dirOff(), byKey = new Map(), most = (a, b) => info.get(b).n - info.get(a).n || byFr(a, b);
  // Folders that hold another one: left out by the option
  const holds = new Set(last ? [...info.keys(), ...phone.excluded].map(parentOf) : []);
  for (const p of info.keys()) {
    if (holds.has(p)) continue;
    const k = dirKey(leafOf(p)), up = parentOf(p);
    // « 07 » of 2019 and « 07 » of 2020: months, days
    if (!(/^\d{1,2}$/.test(k) && up && /\d/.test(leafOf(up)))) addTo(byKey, k, p);
  }
  // Names close to one another, together: family of a name = its first one
  const keys = [...byKey.keys()], shapes = keys.map(k => dirShape(leafOf(byKey.get(k)[0]))), boss = keys.map((_, i) => i);
  const top = (i) => { while (boss[i] !== i) i = boss[i] = boss[boss[i]]; return i; };
  const nearOf = dirNear(shapes), join = (sameDay) => shapes.forEach((x, i) => { for (const j of nearOf(x.day)) { if (j >= i) break; if ((x.day === shapes[j].day) === sameDay && dirClose(x, shapes[j])) boss[top(i)] = top(j); } });
  join(true); const sameDay = keys.map((_, i) => top(i)), dates = new Map();
  join(false);
  shapes.forEach((x, i) => { const r = top(i); if (!dates.has(r)) dates.set(r, new Set()); dates.get(r).add(x.day); });
  const famOf = keys.map((_, i) => dates.get(top(i)).size > DIR_DATES ? 'd' + sameDay[i] : top(i));
  const family = new Map(keys.map((k, i) => [k, famOf[i]])), familyOf = (p) => family.get(dirKey(leafOf(p))) ?? p;
  // In two folders that are themselves together: settled with them
  const apart = (a, b) => { const p = parentOf(a), q = parentOf(b); return !last && p && q && p !== q && familyOf(p) === familyOf(q); };
  const group = (kind, k, all) => {
    const l = all.filter(a => all.some(b => a !== b && !apart(a, b) && (kind === 'same' || dirKey(leafOf(a)) !== dirKey(leafOf(b))))).sort(most);
    return l.length < 2 || !l.some(canRenameFolder) || off.some(o => l.every(p => o.l.includes(p))) ? null : { kind, k, l };
  };
  let near = [];
  const same = [], families = new Map(), at = new Map(keys.map((k, i) => [k, i]));
  keys.forEach((k) => { addTo(families, family.get(k), k); const g = group('same', k, byKey.get(k)); if (g) same.push(g); });
  for (const ks of families.values()) { const g = ks.length > 1 && group('near', [...ks].sort().join(' / '), ks.flatMap(k => byKey.get(k))); if (g) near.push({ ...g, loose: new Set(ks.map(k => shapes[at.get(k)].day)).size > 1 }); }
  const fams = [...families.values()].map(ks => ({ ks, shape: shapes[at.get(ks[0])], all: ks.flatMap(k => byKey.get(k)) }));
  const famsNear = dirNear(fams.map(f => f.shape));
  for (const f of fams) { // without a date: maybe in a dated name
    const long = (f.shape.day == null ? fams : famsNear(f.shape.day).map(i => fams[i])).filter(o => o !== f && dirWithin(f.shape, o.shape)); if (!long.length || long.length > DIR_COMMON) continue;
    // Not a folder and what it holds
    const ok = (a, b) => !under(a, b) && !under(b, a) && !apart(a, b), rest = long.flatMap(o => o.all).filter(b => f.all.some(a => ok(a, b)));
    const g = rest.length && group('near', f.ks[0] + '…', [...f.all.filter(a => rest.some(b => ok(a, b))), ...rest]); if (g) near.push({ ...g, loose: true });
  }
  // Names starting with the same date, whatever the title. A group is shown once: same name, else same date, else close names
  const dated = [], byDate = new Map(), within = (g, lists) => lists.some(l => l.some(o => g.l.every(p => o.l.includes(p))));
  for (const p of [...byKey.values()].flat()) { const x = dirDate(leafOf(p)); if (x) addTo(byDate, x.day, p); }
  for (const [day, all] of byDate) {
    const l = all.filter(a => all.some(b => a !== b && !under(a, b) && !under(b, a))), g = l.length > 1 && !within({ l }, [same]) && group('date', new Date(day * 864e5).toISOString().slice(0, 10), l);
    if (g) dated.push({ ...g, loose: true });
  }
  dated.sort((a, b) => a.k < b.k ? 1 : -1);
  near = near.filter(g => !within(g, [same, dated]));
  const when = dirWhen([...byKey.values()].flat(), off);
  for (const l of [same, near]) l.sort((a, b) => byFr(leafOf(a.l[0]), leafOf(b.l[0])));
  return folderAuditMemo = { key, lib: lib(), info, same, near, dated, when };
}
// Folders whose name gives another date than theirs: the date chosen for the album, else those of the photos (sub-folders
// too), all of them within the days of the name → [{ p, span, bad: photos of other days, whole: all of them, a, b: their first and last date, own }]
function dirWhen(paths, off) {
  const fine = new Set(off.filter(o => o.id.startsWith(DIR_OFF + 'when|')).flatMap(o => o.l)), by = new Map(), H = 36e5;
  for (const p of paths) { const span = !fine.has(p) && dirSpan(leafOf(p)); if (span) by.set(p, { p, span, all: [] }); }
  if (!by.size) return [];
  const ups = new Map();
  for (const it of state.items) {
    const d = it.rel && cur(it, 'date'); if (!d) continue;
    let l = ups.get(it.rel); if (!l) ups.set(it.rel, l = levels(it.rel).map(p => by.get(p)).filter(Boolean)); if (!l.length) continue;
    const t = dtMs(d); if (t != null) for (const e of l) e.all.push({ it, t });
  }
  const out = [];
  for (const { p, span, all } of by.values()) {
    const from = span.a * 864e5, end = (span.b + 1) * 864e5;
    const own = alb.dates[p];
    if (own) { const t = dtMs(own.replace(/-/g, ':') + ' 00:00:00'); if (t != null && (t < from || t >= end)) out.push({ p, span, bad: [], own }); continue; }
    const bad = []; let last = null; // last photo of the evening, then of the night that goes on
    for (const { it, t } of all.sort((x, y) => x.t - y.t)) {
      if (t >= from && (t < end || (t < end + DIR_NIGHT * H && last != null && t - last <= DIR_BREAK * H))) last = t; else bad.push(it);
    }
    if (!bad.length) continue;
    const l = bad.map(it => cur(it, 'date')).sort(); out.push({ p, span, bad, whole: bad.length === all.length, a: l[0], b: l[l.length - 1] });
  }
  return out.sort((x, y) => y.span.a - x.span.a || byFr(x.p, y.p));
}
const DIR_ROWS = 8; // folders of a card shown at first
async function openFolderAudit(q = '') {
  const d = openSheet({ calm: true, cls: 'wide', id: 'dirauditdlg' }), title = 'Noms de dossiers', picked = new Map(), long = new Set(); let more = 30, wait = 0, busy = false;
  d.addEventListener('close', () => clearTimeout(wait));
  await refreshFolders(true);
  if (!d.isConnected) return;
  const idOf = (g) => g.kind + '|' + g.k;
  const find = sheetFind(d, 'Chercher un dossier', q, () => { more = 30; draw(); });
  const see = (p, l = state.items.filter(it => under(it.rel, p))) => { const back = backTo(d, title, () => openFolderAudit(find.q)); d.close(); showPhotos(l, `Dossier « ${folderLabel(p)} »`, { back }); };
  const act = async (run) => { if (busy) return; busy = true; try { await run(); } finally { busy = false; draw(); } };
  const ignore = (g) => { libPut('autotags', DIR_OFF + idOf(g), { k: g.k, s: g.kind === 'when' ? 'Date de dossier vérifiée' : 'Dossiers à ne pas comparer', p: g.l.join(' ; '), l: g.l }); draw(); };
  const card = (info) => (g) => {
    const id = idOf(g);
    // Ticked, but for several folders with only a part of the name in common
    if (!picked.has(id)) picked.set(id, new Set(g.loose && g.l.length > 2 ? [] : g.l.filter(canRenameFolder)));
    const on = picked.get(id); for (const p of on) if (!g.l.includes(p)) on.delete(p);
    const shown = long.has(id) ? g.l : g.l.slice(0, DIR_ROWS);
    return h('div', { class: 'tagdup', 'data-g': id }, ...shown.map(p => {
      const x = info.get(p), free = canRenameFolder(p), from = [...on].filter(q => !under(p, q)), up = parentOf(p);
      return h('div', { class: 'tagduprow', 'data-p': p },
        h('div', { class: 'tagdupname' }, h('label', { class: 'grow dirpick', title: p },
          h('input', { type: 'checkbox', checked: on.has(p) || null, disabled: !free || null, onchange: () => { flipIn(on, p); draw(); } }),
          h('span', {}, leafOf(p), h('small', {}, [up || folderLabel(''), periodText(x.a, x.b)].filter(Boolean).join(' · ')))), useChip(x.n, () => see(p))),
        h('div', { class: 'row one' },
          h('button', { class: 'ghost', 'data-k': 'merge', disabled: !from.length || null, title: from.length ? `Déplacer dans « ${p} » le contenu de ${from.map(q => `« ${q} »`).join(', ')}` : 'Cochez les dossiers à fusionner dans celui-ci', onclick: () => act(() => mergeFolders(from, p)) }, icon('move'), `Fusionner ici${from.length ? ` (${from.length})` : ''}`),
          h('button', { class: 'ghost', 'data-k': 'ren', disabled: !free || null, onclick: () => act(() => renameFolder(p)) }, icon('rename'), 'Renommer')));
    }),
    g.l.length > shown.length ? h('button', { class: 'text small', 'data-k': 'long', onclick: () => { long.add(id); draw(); } }, `Afficher les ${g.l.length - shown.length} autres`) : null,
    h('button', { class: 'text small', 'data-k': 'no', onclick: () => ignore(g) }, 'Ignorer'));
  };
  // Name and dates that differ: the photos concerned, the name or the date of the album to change
  const whenCard = (e) => {
    const { p, span, bad } = e, free = canRenameFolder(p), up = parentOf(p), iso = new Date(span.a * 864e5).toISOString().slice(0, 10);
    const days = (a, b) => { const x = dtMs(a.slice(0, 10) + ' 00:00:00'), y = dtMs(b.slice(0, 10) + ' 00:00:00'); return dayRange(x, y); };
    const says = e.own ? `Date de l'album : ${days(e.own.replace(/-/g, ':'), e.own.replace(/-/g, ':'))}` : `${e.whole ? 'Photos' : 'Photos d\'un autre jour'} : ${days(e.a, e.b)}`;
    return h('div', { class: 'tagdup', 'data-g': 'when|' + p }, h('div', { class: 'tagduprow', 'data-p': p },
      h('div', { class: 'tagdupname' }, h('span', { class: 'grow', title: p }, leafOf(p), h('small', {}, [up, says].filter(Boolean).join(' · '))), useChip(bad.length, () => see(p, bad))),
      h('div', { class: 'row one' }, h('button', { class: 'ghost', 'data-k': 'ren', disabled: !free || null, onclick: () => act(() => renameFolder(p)) }, icon('rename'), 'Renommer'),
        span.day ? h('button', { class: 'ghost', 'data-k': 'take', title: 'Donner à l\'album la date de son nom (les photos ne changent pas)', onclick: () => { setAlbumDate(p, iso); draw(); } }, icon('calendar'), 'Dater l\'album')
          : h('button', { class: 'ghost', 'data-k': 'date', title: 'Modifier la date de l\'album (les photos ne changent pas)', onclick: () => act(() => askAlbumDate(p)) }, icon('calendar'), 'Dater l\'album'))),
    h('button', { class: 'text small', 'data-k': 'no', onclick: () => ignore({ kind: 'when', k: p, l: [p] }) }, 'Ignorer'));
  };
  const draw = () => {
    if (!d.isConnected) return;
    clearTimeout(wait);
    if (auditWaits(d, title, 'folder')) { wait = setTimeout(draw, 700); return; }
    const y = d.scrollTop, m = folderAudit(), finding = find.on, off = dirOff().filter(o => find.hit(...o.l));
    const sec = (label, all, one = card(m.info), what = 'groupe') => { const l = all.filter(g => find.hit(...(g.l || [g.p]))); return finding && !l.length ? null : sheetSec(label, l.length ? h('div', { class: 'cktools' }, h('span', { class: 'cnt' }, plural(l.length, what))) : h('p', { class: 'small muted' }, dirLastOnly() ? 'Aucun parmi les derniers sous-dossiers' : 'Aucun'),
      ...l.slice(0, more).map(one), l.length > more ? h('button', { class: 'text', onclick: () => { more += 100; draw(); } }, `Afficher la suite (${l.length - more})`) : null); };
    find.show(sheetHead(title), [
      finding ? null : h('div', { class: 'sheetsec' }, h('label', { class: 'switch' }, h('span', { class: 't' }, 'Derniers sous-dossiers seulement'),
        h('input', { type: 'checkbox', id: 'dir-last', checked: dirLastOnly() || null, onchange: (e) => { lsSet('pm.dirLast', e.target.checked ? '1' : '0'); draw(); } }))),
      sec('Même nom', m.same), sec('Même date', m.dated), sec('Noms proches', m.near), sec('Date différente du nom', m.when, whenCard, 'dossier'),
      off.length ? sheetSec('Ignorés', h('div', { class: 'xlist' }, ...off.map(o => h('div', { class: 'xrow' }, h('span', { class: 't' }, o.p),
        h('button', { class: 'more', title: 'Ne plus ignorer', 'aria-label': `Ne plus ignorer : ${o.p}`, onclick: () => { libDel('autotags', o.id); draw(); } }, icon('close')))))) : null].filter(Boolean), closeRow(d), 'pm.dirAuditFold');
    d.scrollTop = y;
  };
  draw(); d.showModal();
}

function libFaces(body) {
  const names = libHits(libKeys(lib(), 'faces'));
  const rename = async (from, to) => {
    if (to === from) return;
    const ex = lib().faces[to];
    if (ex && !ex.del && !await askSheet(`« ${to} » existe déjà`, null, { label: 'Réunir les visages des deux' })) return;
    const touched = photosWithPerson(from);
    renamePerson(from, to, touched.length && await askPhotosToo(`Renommer « ${from} » en « ${to} » aussi dans les photos ?`, touched.length) ? touched : []);
  };
  body.append(h('p', { class: 'intro' }, 'Personnes dont le visage a été appris, pour proposer leur nom sur les nouvelles photos. Oublier un visage ne retire rien des photos.'),
    names.length ? h('div', { class: 'card2' }, h('ul', { class: 'flat' }, names.map(n => {
      const used = photosWithPerson(n);
      return h('li', {},
        isEditing('faces', n) ? inlineInput(n, (v) => rename(n, v)) : h('span', { class: 'grow' }, h('b', {}, n), h('div', { class: 'small muted' }, `${(lib().faces[n].d || []).length} visage(s) appris`)),
        isEditing('faces', n) ? null : useChip(used.length, () => showPhotos(used, `Personne « ${n} »`)),
        isEditing('faces', n) ? null : moreBtn('Actions', () => actionSheet(n, null, [
          { icon: 'eye', label: 'Voir les photos', note: `${used.length} dans le dossier ouvert`, disabled: !used.length, run: () => showPhotos(used, `Personne « ${n} »`) },
          { icon: 'rename', label: 'Renommer', run: () => startEdit('faces', n) },
          { icon: 'trash', label: 'Oublier ce visage', danger: true, run: async () => { if (await askDelete(`Oublier le visage de « ${n} » ?`, null, 'Oublier')) libDel('faces', n); } },
        ])));
    }))) : libNone('Aucun visage appris : nommez des visages dans le panneau « Personnes », ou panneau « Personnes » ▸ ⋮ ▸ « Apprendre les visages déjà nommés ».'));
}

function libAuthors(body) {
  const names = libHits(libKeys(lib(), 'authors'));
  const rename = async (from, to) => {
    if (to === from) return;
    const touched = photosWithAuthor(from);
    renameAuthor(from, to, touched.length && await askPhotosToo(`Remplacer « ${from} » par « ${to} » aussi dans les photos ?`, touched.length) ? touched : []);
  };
  body.append(h('p', { class: 'intro' }, 'Auteurs proposés à la saisie. Les retirer de la liste ne les retire pas des photos.'),
    names.length ? h('div', { class: 'card2' }, h('ul', { class: 'flat' }, names.map(n => {
      const used = photosWithAuthor(n);
      return h('li', {},
        isEditing('authors', n) ? inlineInput(n, (v) => rename(n, v)) : h('span', { class: 'grow' }, h('b', {}, n)),
        isEditing('authors', n) ? null : useChip(used.length, () => showPhotos(used, `Auteur « ${n} »`)),
        isEditing('authors', n) ? null : moreBtn('Actions', () => actionSheet(n, null, [
          { icon: 'eye', label: 'Voir les photos', note: `${used.length} dans le dossier ouvert`, disabled: !used.length, run: () => showPhotos(used, `Auteur « ${n} »`) },
          { icon: 'rename', label: 'Renommer', run: () => startEdit('authors', n) },
          { icon: 'trash', label: 'Retirer de la liste', danger: true, run: () => { libDel('authors', n); state.knownAuthors.delete(n); } },
        ])));
    }))) : libNone('Aucun auteur.'));
}

// Edit form for a template (rename or place): name + fields; saving under a new name replaces the old entry.
function templateForm(kind, name, fields, toData) {
  const nameIn = h('input', { type: 'text', value: name, placeholder: 'Nom' });
  const inputs = fields.map(([k, label, v, cls, list]) => [k, k === 'p' ? patternInput(v) : h('input', { type: k === 'n' ? 'number' : 'text', value: v ?? '', placeholder: label, class: cls || '', list: list || null })]);
  const save = async () => {
    const nn = nameIn.value.trim(); if (!nn) return toast('Donnez un nom au modèle.', 'error');
    const vals = Object.fromEntries(inputs.map(([k, el]) => [k, el.value.trim()]));
    const data = toData(vals); if (!data) return;
    const ex = lib()[kind][nn];
    if (nn !== name && ex && !ex.del && !await askReplace(`le modèle « ${nn} »`)) return;
    libUi.edit = null;
    if (name && nn !== name) libDel(kind, name);
    libPut(kind, nn, data);
    renderLibrary();
  };
  const pat = kind === 'renames' && inputs.find(x => x[0] === 'p')[1], ex = pat && renameSample(), start = pat && inputs.find(x => x[0] === 'n')[1];
  const preview = h('div', { class: 'small mono prev' }), showEx = () => { start.parentElement?.classList.toggle('hidden', !/\[n\]/.test(pat.value)); preview.textContent = ex && pat.value.trim() ? `${ex.name} → ${(renderPattern(pat.value, ex, parseInt(start.value, 10) || 0) || '(pas de date)')}.${extOf(ex.name)}` : ''; };
  for (const el of [nameIn, ...inputs.map(x => x[1])]) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
  setTimeout(() => nameIn.focus(), 0);
  const form = h('div', { class: 'tform' },
    h('label', { class: 'fl' }, 'Nom', nameIn),
    h('div', { class: 'grid2' }, inputs.flatMap(([k, el]) => [h('label', { class: 'fl' + (k === 'p' ? ' full' : '') }, fields.find(f => f[0] === k)[1], el), k === 'p' ? h('div', { class: 'full' }, renameTokens(pat, showEx), preview) : null]).filter(Boolean)),
    h('div', { class: 'row' }, h('button', { onclick: save }, icon('check'), 'Enregistrer'), h('button', { class: 'ghost', onclick: () => { libUi.edit = null; renderLibrary(); } }, 'Annuler')));
  if (pat) { pat.addEventListener('input', showEx); start.addEventListener('input', showEx); showEx(); }
  return form;
}
function libRenames(body) {
  const names = libHits(libKeys(lib(), 'renames'), n => n + ' ' + (lib().renames[n].p || ''));
  const form = (n, e) => templateForm('renames', n, [['p', 'Modèle', e.p], ['n', 'Compteur [n] à partir de', e.n ?? 1]],
    (v) => v.p ? { p: v.p, n: Math.max(0, parseInt(v.n, 10) || 0) } : (toast('Le modèle est vide.', 'error'), null));
  body.append(h('p', { class: 'intro' }, 'Modèles enregistrés depuis le panneau « Renommer » (« Enregistrer ce modèle »), à choisir dans « Mes modèles ».'),
    isEditing('renames', '') ? h('div', { class: 'card2 newform' }, form('', { p: lastPattern })) : '',
    names.length ? h('div', { class: 'card2' }, h('ul', { class: 'flat' }, names.map(n => {
      const e = lib().renames[n];
      if (isEditing('renames', n)) return h('li', {}, form(n, e));
      return h('li', {}, h('span', { class: 'grow' }, h('b', {}, n), h('div', { class: 'small muted mono' }, e.p || ''),
        /\[n\]/.test(e.p || '') ? h('div', { class: 'small muted' }, `Compteur à partir de ${e.n ?? 1}`) : null),
        moreBtn('Actions', () => actionSheet(n, e.p, [
          { icon: 'edit', label: 'Modifier', run: () => startEdit('renames', n) },
          { icon: 'trash', label: 'Supprimer', danger: true, run: async () => { if (await askDelete(`Supprimer le modèle « ${n} » ?`)) libDel('renames', n); } },
        ])));
    }))) : libNone('Aucun modèle de renommage.'));
}
function libPlaces(body) {
  const detailOf = (e) => [e.sublocation, e.city, e.state, e.country, e.countryCode].filter(Boolean).join(' · ') + (e.gps ? ` · GPS ${e.gps.lat}, ${e.gps.lon}` : '') + (e.gps && e.r ? ` · reconnu à ${e.r} m` : '') + (e.tag ? ` · ${e.tag}` : '');
  const names = libHits(libKeys(lib(), 'places'), n => n + ' ' + detailOf(lib().places[n]));
  const form = (n, e, g) => templateForm('places', n,
        [['sublocation', 'Lieu précis', e.sublocation], ['city', 'Ville', e.city], ['state', 'Région / État', e.state], ['country', 'Pays', e.country],
         ['countryCode', 'Code pays', e.countryCode], ['lat', 'Latitude', g.lat], ['lon', 'Longitude', g.lon], ['alt', 'Altitude (m)', g.alt], ['r', 'Rayon (m)', e.r || ''], ['tag', 'Mot-clé', e.tag, '', 'dl-placetags']],
        (v) => {
          const num = (x) => { const f = parseFloat(String(x).replace(',', '.')); return isFinite(f) ? f : null; };
          const la = num(v.lat), lo = num(v.lon), al = num(v.alt);
          if ((v.lat || v.lon) && (la == null || lo == null || Math.abs(la) > 90 || Math.abs(lo) > 180)) { toast('Coordonnées invalides (ou laissez-les vides).', 'error'); return null; }
          const d = { sublocation: v.sublocation, city: v.city, state: v.state, country: v.country, countryCode: v.countryCode };
          if (la != null && lo != null) d.gps = { lat: round6(la), lon: round6(lo), alt: al };
          const r = num(v.r), tag = cleanPath(v.tag); if (r > 0) d.r = r; if (tag) { d.tag = tag; addKnownTag(tag); }
          return d;
        });
  body.append(h('p', { class: 'intro' }, 'Lieux enregistrés depuis le panneau « Localisation » (« Enregistrer comme modèle »). Il suffit ensuite de les choisir dans « Mes lieux ».'),
    isEditing('places', '') ? h('div', { class: 'card2 newform' }, form('', {}, {})) : '',
    names.length ? h('div', { class: 'card2' }, h('ul', { class: 'flat' }, names.map(n => {
      const e = lib().places[n], g = e.gps || {};
      if (isEditing('places', n)) return h('li', {}, form(n, e, g));
      const detail = detailOf(e);
      return h('li', {}, h('span', { class: 'grow' }, h('b', {}, n), h('div', { class: 'small muted' }, detail)),
        moreBtn('Actions', () => actionSheet(n, detail, [
          { icon: 'apply', label: 'Appliquer à la sélection', note: state.selected.size ? `${state.selected.size} photo(s)` : 'aucune photo sélectionnée', disabled: !state.selected.size,
            run: () => { applyPlaceTemplate(sel(), e); askPlaceLinks(sel()); toast(`« ${n} » appliqué à ${state.selected.size} photo(s).`, 'ok'); } },
          { icon: 'edit', label: 'Modifier', run: () => startEdit('places', n) },
          { icon: 'trash', label: 'Supprimer', danger: true, run: async () => { if (await askDelete(`Supprimer le lieu « ${n} » ?`)) libDel('places', n); } },
        ])));
    }))) : libNone('Aucun modèle de lieu.'), tagList('dl-placetags'));
  knownPlaces(body);
}
const libPlaceF = () => PLACE_F.includes(libUi.placeF) ? libUi.placeF : 'city';
function setPlaceField(f) { libUi.placeF = f; libUi.placeN = 0; renderLibrary(); }
function openPlaceView() {
  const seen = autoMem().seen;
  actionSheet('Vue', null, PLACE_F.map(f => ({ icon: f === libPlaceF() ? 'check' : 'place', label: `${PLACE_L[f]} (${seen[f].length})`,
    note: plural(libUse('in|' + f, it => placeOf(it, f) ? [1] : []).get(1)?.length || 0, 'photo'),
    run: () => { setPlaceField(f); $('.libsub', libDialog)?.scrollIntoView({ block: 'start' }); } })));
}
// New known place, with what it is in
function addKnownPlace(f) {
  const d = openSheet({ id: 'newplacedlg' }), ks = PLACE_F.slice(PLACE_F.indexOf(f)), known = (k) => [...new Set(autoMem().seen[k].map(x => x.v))].sort(byFr);
  const F = Object.fromEntries(ks.map(k => [k, h('input', { type: 'text', list: 'dl-np-' + k })]));
  const go = () => {
    const pl = { ...EMPTY_PLACE }; for (const k of ks) pl[k] = F[k].value.trim(); if (!pl[f]) return F[f].focus();
    const land = autoMem().seen.country.find(x => fold(x.v) === fold(pl.country)); if (land) pl.countryCode = land.w[3] || '';
    learnPlaceNames([pl], true); d.close(); setPlaceField(f);
  };
  d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); go(); } });
  d.append(sheetHead(`Ajouter : ${PLACE_L[f].toLowerCase()}`), h('div', { class: 'askbody' }, ks.map(k => h('label', { class: 'fl' }, PLACE_L[k], F[k], h('datalist', { id: 'dl-np-' + k }, known(k).slice(0, 2000).map(v => h('option', { value: v })))))),
    h('div', { class: 'frow' }, h('button', { class: 'ghost', onclick: () => d.close() }, 'Annuler'), h('button', { 'data-k': 'ok', onclick: go }, icon('check'), 'Ajouter')));
  d.showModal(); F[f].focus();
}
// Every place name met (history), by field: rename (photos too), take off the list
function knownPlaces(body) {
  const mem = autoMem(), f = libPlaceF(), q = fold(libUi.filter.trim());
  const all = mem.seen[f].slice().sort((a, b) => byFr(a.v, b.v)), hit = all.filter(x => fold([x.v, ...x.w].join(' ')).includes(q)), max = libUi.placeN || 60;
  const count = libUse('place|' + f, it => { const v = placeOf(it, f); return v ? [fold(v) + '|' + (f === 'country' ? '' : fold(placeOf(it, 'country')))] : []; });
  const photos = (x) => (count.get(fold(x.v) + '|' + (f === 'country' ? '' : fold(x.w[2] || ''))) || []).filter(it => f !== 'sublocation' || fold(placeOf(it, 'city')) === fold(x.w[0] || ''));
  const rename = async (x, to) => {
    if (to === x.v) return;
    const l = photos(x);
    renamePlace(f, [x], to, l.length && await askPhotosToo(`Remplacer « ${x.v} » par « ${to} » aussi dans les photos ?`, l.length) ? l : []);
  };
  body.append(h('h3', { class: 'libsub' }, 'Lieux connus'),
    segBtns(PLACE_F.map(k => [k, `${PLACE_L[k]} (${mem.seen[k].length})`]), f, setPlaceField, { id: 'known-seg' }),
    hit.length ? h('div', { class: 'card2', id: 'knownplaces' }, h('ul', { class: 'flat' }, hit.slice(0, max).map(x => {
      const l = photos(x), link = linkOf(f, x.v), ed = isEditing('vu', x.key);
      return h('li', {}, ed ? inlineInput(x.v, (v) => rename(x, v)) : h('span', { class: 'grow' }, h('b', {}, x.v), h('div', { class: 'small muted' }, [x.w[0], x.w[1], x.w[2], link && link.tag ? '→ ' + link.tag : ''].filter(Boolean).join(' · '))),
        ed ? null : useChip(l.length, () => showPhotos(l, `${PLACE_L[f]} « ${x.v} »`)),
        ed ? null : moreBtn('Actions', () => actionSheet(x.v, null, [
          { icon: 'rename', label: 'Renommer', run: () => startEdit('vu', x.key) },
          { icon: 'trash', label: 'Retirer de la liste', danger: true, run: () => libDel('autotags', x.key) }])));
    }))) : libNone('Aucun lieu.'),
    hit.length > max ? h('button', { class: 'text', onclick: () => { libUi.placeN = max + 200; renderLibrary(); } }, `Afficher la suite (${hit.length - max})`) : '');
}
// --- Menu of a group of photos (long press, right click): folder → folderMenu(), else its value renamed, moved (keywords)
// or taken off, in the photos of the group or everywhere. Changes of the photos are pending edits.
// GROUP_EDIT[group]: { all(g): every photo with the value, name(g), options(), set(items, g, to, whole): to null = taken off, key(g, to) }
const placeEdit = (f) => ({ name: g => placeOf(g.items[0], f), options: () => autoMem().seen[f].map(x => x.v),
  all: g => state.items.filter(it => it.meta && GROUPS[f].keys(it).some(x => x.key === g.key)),
  set: (items, g, to, whole) => {
    if (to && whole) { const keys = new Set(items.map(it => seenKey(f, { ...EMPTY_PLACE, ...cur(it, 'place') }))); renamePlace(f, autoMem().seen[f].filter(x => keys.has(x.key)), to, items); }
    else { setPlaceIn(items, f, to || ''); afterEdit(items); }
  } });
const GROUP_EDIT = {
  tag: { name: g => leafOf(g.key), sub: g => parentOf(g.key), all: g => photosWithTag(g.key), exact: true, options: () => allKnownTags(),
    set: (items, g, to, whole) => {
      if (to) {
        if (whole) return void moveTags([[g.key, to]], () => '', true);
        for (const it of items) setEdit(it, 'tags', [...new Set((cur(it, 'tags') || []).map(t => under(t, g.key) ? to + t.slice(g.key.length) : t))]);
        addKnownTag(to);
      } else if (whole) { // its sub-keywords stay
        const kids = allKnownTags().some(t => t !== g.key && under(t, g.key));
        return void rewriteTags(t => t === g.key ? null : t, '', kids ? null : { path: g.key, to: null, kids: null }, true);
      } else swapTag(items, g.key, null);
      afterEdit(items);
    } },
  person: { name: g => g.key, all: g => state.items.filter(it => peopleOf(it).includes(g.key)), options: () => knownPeople(),
    set: (items, g, to, whole) => {
      if (to && whole) return renamePerson(g.key, to, items);
      const on = new Set(items), faces = namedFaces().filter(f => f.name === g.key && on.has(f.it));
      if (faces.length) { if (to) renameFaces(faces, to); else unnameFaces(faces); }
      swapTag(items, personTag(g.key), to && personTag(to)); afterEdit(items);
    } },
  author: { name: g => g.key, all: g => photosWithAuthor(g.key), options: () => [...state.knownAuthors],
    set: (items, g, to, whole) => { if (to && whole) return renameAuthor(g.key, to, items); setAuthorIn(items, g.key, to); if (to) addKnownAuthor(to); afterEdit(items); } },
  ...Object.fromEntries(PLACE_F.map(f => [f, placeEdit(f)])),
};
// Folded groups stay folded under their new key
function refold(kind, key) {
  const pre = kind + '\u0001';
  for (const k of [...facet.folded]) if (k.startsWith(pre)) { const n = pre + key(k.slice(pre.length)); if (n !== k) { facet.folded.delete(k); facet.folded.add(n); } }
}
function groupMenu(kind, g) {
  if (g.none) return null;
  if (kind === 'folder') return g.key ? () => folderMenu(g.key, isExcluded(g.key)) : null;
  const E = GROUP_EDIT[kind]; if (!E) return null;
  const label = GROUPS[kind].label, name = E.name(g), here = g.items, n = here.length;
  const run = (whole, to, all) => {
    const items = whole ? all : here;
    if (to && whole && ['tag', 'person', 'author'].includes(kind)) refold(kind, (k) => kind === 'tag' && under(k, g.key) ? to + k.slice(g.key.length) : k === g.key ? to : k);
    E.set(items, g, to, whole); if (facesDlg) renderFaces();
    toast(`${label} « ${name} » ${to ? `→ « ${kind === 'tag' ? to.split('/').join(' › ') : to} »` : 'retiré' + (kind === 'city' || kind === 'state' || kind === 'person' ? 'e' : '')} : ${plural(items.length, 'photo')} à enregistrer`, 'ok');
  };
  const scopes = (all) => all.length > n ? [['all', `Toutes les photos (${all.length})`], ['here', `Ce groupe (${n})`]] : null;
  const rename = async () => {
    const all = E.all(g), r = await askText(`Renommer « ${name} »`, { sub: E.sub && E.sub(g).split('/').join(' › ') || label, value: name, options: E.sub ? null : E.options(), scopes: scopes(all) }); if (!r) return;
    let to = E.sub ? cleanPath((E.sub(g) ? E.sub(g) + '/' : '') + r.v) : kind === 'person' && !g.key.includes('/') ? r.v.replace(/\//g, '-') : r.v;
    if (to && to !== (E.sub ? g.key : name)) run(r.k !== 'here', to, all);
  };
  const move = async () => {
    const all = E.all(g), o = { sub: 'Choisissez où ranger.', at: E.sub(g), id: 'movetagdlg', leaf: name, ok: 'Déplacer', paths: [...E.options()].filter(t => !under(t, g.key)), scopes: scopes(all) };
    const p = await pickParent(`Déplacer « ${name} »`, o); if (p === null) return;
    const to = [p, name].filter(Boolean).join('/'); if (to === g.key) return;
    if (under(to, g.key)) return toast('Impossible de ranger un mot-clé sous lui-même.', 'error');
    run(o.scope !== 'here', to, all);
  };
  const remove = async () => {
    const all = E.exact ? E.all(g).filter(it => cur(it, 'tags').includes(g.key)) : E.all(g), title = `Retirer « ${name} » ?`;
    if (all.length <= n && !E.exact) { if (await askSheet(title, `${plural(n, 'photo')} à enregistrer ensuite.`, { icon: 'close', label: 'Retirer', danger: true })) run(false, null, all); return; }
    actionSheet(title, 'Photos à enregistrer ensuite.', [{ icon: 'close', label: n > 1 ? `De ces ${n} photos` : 'De cette photo', run: () => run(false, null, all) },
      { icon: 'trash', label: E.exact ? 'Partout, bibliothèque comprise' : 'De toutes les photos', note: String(all.length), danger: true, run: () => run(true, null, all) }]);
  };
  return () => actionSheet(name, [E.sub && E.sub(g).split('/').join(' › ') || label, plural(n, 'photo')].join(' · '), [
    { icon: 'rename', label: 'Renommer', run: rename }, E.sub ? { icon: 'move', label: 'Déplacer sous un autre mot-clé', run: move } : null,
    { icon: 'close', label: 'Retirer des photos', danger: true, run: remove }]);
}

function libFilters(body) {
  const names = libHits(libKeys(lib(), 'filters'), n => n + ' ' + (lib().filters[n].s || ''));
  const rename = async (from, to) => {
    to = String(to || '').trim(); if (!to || to === from) return;
    if (libKeys(lib(), 'filters').includes(to) && !await askReplace(`le filtre « ${to} »`)) return;
    const { t, ...data } = lib().filters[from];
    libDel('filters', from); libPut('filters', to, data);
  };
  body.append(names.length ? h('div', { class: 'card2' }, h('ul', { class: 'flat' }, names.map(n => {
    const e = lib().filters[n];
    return h('li', {},
      isEditing('filters', n) ? inlineInput(n, (v) => rename(n, v)) : h('span', { class: 'grow' }, h('b', {}, n), h('div', { class: 'small muted' }, e.s || '')),
      isEditing('filters', n) ? null : moreBtn('Actions', () => actionSheet(n, e.s, [
        { icon: 'filter', label: 'Appliquer', disabled: !state.items.length, note: state.items.length ? null : 'aucun dossier ouvert',
          run: () => { applySavedFilter(n); closeLibrary(); if (isMobile()) setMobileTab(false); } },
        { icon: 'rename', label: 'Renommer', run: () => startEdit('filters', n) },
        { icon: 'trash', label: 'Supprimer', danger: true, run: async () => { if (await askDelete(`Supprimer le filtre « ${n} » ?`)) libDel('filters', n); } },
      ])));
  }))) : libNone('Aucun filtre. Dans « Filtres », choisissez des critères puis « Enregistrer ce filtre ».'));
}
function appsScriptCode() {
  return document.getElementById('apps-script').textContent.replace('__KEY__', syncKey().replace(/[\\']/g, ''));
}
async function copyText(text, what) {
  try { await navigator.clipboard.writeText(text); toast(`${what} copié.`, 'ok'); }
  catch { // not allowed here: the text itself, ready to be copied
    const d = openSheet({ cls: 'asktext' }), t = h('textarea', { readonly: '', rows: 6, class: 'mono', 'aria-label': 'Texte à copier' }, text);
    d.append(sheetHead('Copier'), h('div', { class: 'askbody' }, t), closeRow(d)); d.showModal(); t.focus(); t.select();
  }
}
function libSync(body) {
  const url = h('input', { type: 'url', value: syncUrl(), placeholder: 'URL de l\'application Web', class: 'grow mono' });
  const key = h('input', { type: 'text', value: syncKey(), class: 'grow mono', spellcheck: 'false' });
  const connect = async () => {
    const u = url.value.trim();
    if (!/^https:\/\/script\.google(usercontent)?\.com\/.+/.test(u)) return toast('Collez l\'URL de l\'application Web (elle commence par https://script.google.com/macros/s/ et finit par /exec).', 'error');
    lsSet('pm.syncUrl', u);
    if (key.value.trim()) lsSet('pm.syncKey', key.value.trim());
    sync.rev = -1;
    await syncNow();
    renderLibrary();
  };
  const disconnect = async () => {
    if (!await askSheet('Arrêter la sauvegarde en ligne sur cet appareil ?', 'La feuille Google n\'est pas effacée.', { icon: 'close', label: 'Arrêter', danger: true })) return;
    localStorage.removeItem('pm.syncUrl'); sync.error = ''; sync.at = 0; localStorage.removeItem('pm.syncAt');
    updateSyncBadge(); renderLibrary();
  };
  const big = (ic, label, fn, cls = '') => h('button', { class: 'sheetbtn ' + cls, onclick: fn }, icon(ic), h('span', {}, label));
  if (syncUrl()) {
    body.append(
      h('div', { class: 'syncbox' }, h('div', { class: 'syncstate' }, icon('cloud'), h('span', {}, syncStatusText()))),
      sync.old ? h('div', { class: 'syncbox', id: 'sync-old' },
        h('p', { class: 'small' }, `Le script en ligne ne connaît pas : ${sync.old}. Copiez le script, collez-le à la place de l'ancien dans Apps Script, puis `,
          h('b', {}, 'Déployer ▸ Gérer les déploiements ▸ ✎ ▸ Version : Nouvelle version ▸ Déployer'), ' (l\'URL ne change pas).'),
        h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => copyText(appsScriptCode(), 'Script') }, icon('copy'), 'Copier le script'))) : '',
      h('div', { class: 'syncbox' },
        big('sync', 'Synchroniser maintenant', () => syncNow()),
        settingsOnline() ? big('undo', `Reprendre les réglages en ligne (${fmtStamp(settingsOnline().t)})`, async () => {
          if (busyForRestore() || !await askSheet('Reprendre les réglages en ligne ?', 'Ils remplacent ceux de cet appareil.', { icon: 'undo', label: 'Reprendre' })) return;
          try { await settingsTake(settingsOnline(), true); await pageAgain(); } catch (e) { toast(e.message, 'error'); } }) : null,
        settingsOnline() && lsGet('pm.setOwn', '') !== '1' ? big('check', 'Garder les réglages de cet appareil', () => { lsSet('pm.setOwn', '1'); settingsUp(); renderLibrary(); }) : null,
        big('link', 'Copier le lien pour un autre appareil', () => copyText(syncLink(), 'Lien de configuration')),
        big('copy', 'Copier le script Apps Script', () => copyText(appsScriptCode(), 'Script')),
        big('logout', 'Déconnecter cet appareil', disconnect, 'danger')),
      h('p', { class: 'intro' }, 'Ouvrez le lien une fois sur l\'autre appareil. Gardez-le pour vous.'),
      h('details', {}, h('summary', {}, 'Réglages'),
        h('label', { class: 'fl' }, 'URL de l\'application Web', url), h('label', { class: 'fl' }, 'Clé', key),
        h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: connect }, 'Enregistrer et synchroniser'))));
    return;
  }
  body.append(
    h('p', { class: 'intro' }, 'Sauvegarde de la bibliothèque dans une feuille Google Sheets.'),
    h('div', { class: 'syncbox' }, h('ol', { class: 'steps' },
      h('li', {}, 'Créez une feuille Google Sheets (', h('a', { href: 'https://sheets.new', target: '_blank', rel: 'noopener' }, 'sheets.new'), ').'),
      h('li', {}, 'Menu ', h('b', {}, 'Extensions ▸ Apps Script'), '. Effacez le code, collez le script, enregistrez.',
        h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => copyText(appsScriptCode(), 'Script') }, icon('copy'), 'Copier le script'))),
      h('li', {}, h('b', {}, 'Déployer ▸ Nouveau déploiement'), ', type ', h('b', {}, 'Application Web'), ' ; Exécuter en tant que : ', h('b', {}, 'Moi'),
        ' ; Qui a accès : ', h('b', {}, 'Tout le monde'), '. Déployez et autorisez l\'accès (Paramètres avancés ▸ Accéder au projet si Google avertit que l\'application n\'est pas validée).'),
      h('li', {}, 'Copiez l\'URL de l\'application Web et collez-la ici :',
        h('div', { class: 'row' }, url, h('button', { onclick: connect }, 'Connecter'))))),
    h('details', {}, h('summary', {}, 'Clé'),
      h('p', { class: 'small muted' }, 'Pour rejoindre une sauvegarde existante, saisissez sa clé avant de connecter.'),
      h('div', { class: 'row' }, key)));
}

// Online version (GitHub Pages): web app manifest + service worker make the page installable
// and usable offline. A copy opened from a file (file://) skips this.
function setupInstall() {
  if (!/^https?:$/.test(location.protocol) || window.PhotosMetaApk) return; // the Android app needs no web install
  document.head.append(h('link', { rel: 'manifest', href: 'manifest.webmanifest' }),
    h('link', { rel: 'icon', href: 'icon-192.png', type: 'image/png' }));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  const btn = $('#btn-install');
  let deferred = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; btn.classList.remove('hidden'); });
  window.addEventListener('appinstalled', () => { deferred = null; btn.classList.add('hidden'); toast('Application installée : elle s\'ouvre depuis le menu Démarrer ou le bureau.', 'ok'); });
  btn.onclick = async () => {
    if (!deferred) return;
    deferred.prompt();
    try { await deferred.userChoice; } catch {}
    deferred = null; btn.classList.add('hidden');
  };
}

// Leaflet is optional (needs Internet for the map tiles)
window.addEventListener('DOMContentLoaded', boot);

// Exposed for automated tests
window.__photoMeta = { convertRun, orig, origLoad, origDiff, askWrite, nq, nqAll, nqLoad, nqDue, isDirty, openPending, saveRun: () => saveRun, dupTest: (it) => dupPrints([it], () => true, () => {}), cut, undoText, checkFiles, ignGet, ignHas, ignAdd, ignTake, settingsNow, settingsUp, fileBackup, setName, cur, viewFacePhotos, libForSync, checkRunAll: () => checkRun(checkPending(state.items), { stop: false, failed: 0 }), undoChange, pendingOf, openAutoTags, openTagAudit, tagAudit, openTodo, openLinks, linkScan, linkFind, todoTell, todoAll, openEvents, eventScan, openAutoRules, autoMem, learnPlaces, loadGpsZones, namesOf, openNameLangs, setNameLangs, geocodeOnline, bothNames, gpsZoneOf, frequentPlaces, faceReview, faceMatcher, rejectFaces, undo, undoLast, proposedTags, openTrash, openDups, openFolderAudit, folderAudit, openCams, camScan, openMoveFolder, dup, dupPairs, dupPrint, openCheck, findProblems, checkLoad, checkPending, openPeople, namedFaces, renameFaces, unnameFaces, restartEt, rotateFaces, saveFilter, applySavedFilter, openRaw, openSimple, openRowEdit, openOrder, userOrder, ruleTest, facetSnapshot, dateFromName, gpsNeighbors, facesModel, nearSave, likeFull, like: () => like, nameFaces, unknownFaces, ignoreFaces, faceScanRun, facePending, faceLoad, faceRun, openUnknownFaces, copyMeta, pasteMeta, exportCsv, setRating, refreshFolderMap, fmap: () => fmap, matchesHas, facet, setFacet, openFilters, fmtSize, visibleItems, lib: () => lib(), libStored: () => idbGet('lib'), libPut, libDel, syncNow, openLibrary, loadShared, setView, setMobileTab, setFaces, detectFacesFor, learnFromFolder, faceLib, ensureFaceApi, engines: () => startEngines(), et: () => et, heif: () => heifs[0], state, loadFolder, saveAll, phone, phoneOpen, phoneGo, trashItems, openMove, renameFile, renameFolder, hydrate, buildArgs, parseMeta, plannedNames, setEdit, afterEdit, zoneOffsetForLocal, renderPanel, map: () => map, back: appBack };
