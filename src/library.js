// The library: what is kept between folders and synchronized online (keywords, learned faces,
// authors, rename templates, place templates, saved filters, ignored faces, automatic keywords). Shared by the page (src/app.js) and by the Google
// Apps Script backend (apps-script/Code.gs, which gets this file inlined by the build with the
// `export` keywords removed), so both sides merge in exactly the same way.
//
// Shape: { v: 1, tags: {…}, faces: {…}, authors: {…}, renames: {…}, places: {…}, filters: {…}, nofaces: {…}, autotags: {…} }
// Each collection maps a key (keyword path, person name, author, template name, ignored face) to an entry
// { t: <ms timestamp of the last change>, …data } or a deletion marker { t, del: 1 }.
// Merging keeps, for each key, the entry with the latest t; learned faces of a person that is
// alive on both sides are united (descriptors learned on another device are not lost), without those taken away from
// that person on either side (x: their descKey()).

export const LIB_KINDS = ['tags', 'faces', 'authors', 'renames', 'places', 'filters', 'nofaces', 'autotags'];
export const FACE_MAX = 30;

export function libEmpty() {
  const lib = { v: 1 };
  for (const k of LIB_KINDS) lib[k] = {};
  return lib;
}

export function libNormalize(x) {
  const lib = libEmpty();
  if (!x || typeof x !== 'object') return lib;
  for (const k of LIB_KINDS) {
    const src = x[k];
    if (!src || typeof src !== 'object') continue;
    for (const key of Object.keys(src)) {
      const e = src[key];
      if (e && typeof e === 'object' && typeof e.t === 'number' && key) lib[k][key] = e;
    }
  }
  return lib;
}

export function descDist(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.sqrt(s);
}

// Short name of a descriptor, for those taken away from a person (entry field x)
export const FACE_X_MAX = 60;
export function descKey(d) { return d.slice(0, 4).join(','); }

// Unites two descriptor lists, skipping near duplicates, keeping at most FACE_MAX, as varied as possible (ages, angles):
// over the limit, one that looks like none of the others goes (probably a mistake), else the older of the closest two.
export function mergeDescriptors(a, b) {
  const out = [], D = [];
  for (const d of (a || []).concat(b || [])) {
    if (!Array.isArray(d) || !d.length) continue;
    const row = out.map(x => descDist(x, d));
    if (row.some(x => x < 0.15)) continue;
    D.forEach((r, i) => r.push(row[i])); D.push(row.concat(Infinity)); out.push(d);
    if (out.length <= FACE_MAX) continue;
    const near = D.map(r => Math.min.apply(null, r));
    let k = near.findIndex(x => x > 0.6);
    if (k < 0) k = near.indexOf(Math.min.apply(null, near));
    out.splice(k, 1); D.splice(k, 1); D.forEach(r => r.splice(k, 1));
  }
  return out;
}

// The same learned faces on both sides (nothing to unite)
function sameFaces(x, y) {
  const p = x.d || [], q = y.d || [];
  return p.length === q.length && String(x.x || '') === String(y.x || '') && p.every((d, i) => descKey(d) === descKey(q[i]));
}

// Lots of choices kept photo by photo (m: { photo: [seconds, choice or 0] }, autotags « ign|… »): the latest of each photo.
// Neither side had them all: a later t, so that the result goes to the other one (a script deployed before keeps one lot).
function mergeLots(x, y) {
  const newer = x.t >= y.t ? x : y, older = newer === x ? y : x, m = {};
  let more = 0;
  for (const n of Object.keys(newer.m)) m[n] = newer.m[n];
  for (const n of Object.keys(older.m)) {
    const p = Object.prototype.hasOwnProperty.call(m, n) ? m[n] : null, q = older.m[n];
    if (p && (p[0] > q[0] || (p[0] === q[0] && JSON.stringify(p) >= JSON.stringify(q)))) continue;
    m[n] = q; more++;
  }
  return more ? Object.assign({}, newer, { t: newer.t + 1, m: m }) : newer;
}

export function libMerge(a, b) {
  a = libNormalize(a); b = libNormalize(b);
  const out = libEmpty();
  for (const k of LIB_KINDS) {
    const keys = Object.keys(a[k]).concat(Object.keys(b[k]));
    for (const key of keys) {
      if (Object.prototype.hasOwnProperty.call(out[k], key)) continue;
      const x = a[k][key], y = b[k][key];
      if (!x || !y) { out[k][key] = x || y; continue; }
      if (k === 'faces' && !x.del && !y.del) {
        if (x.t === y.t && sameFaces(x, y)) { out[k][key] = x; continue; }
        const newer = x.t >= y.t ? x : y, older = newer === x ? y : x;
        const gone = (older.x || []).concat(newer.x || []).filter((v, i, l) => l.indexOf(v) === i).slice(-FACE_X_MAX);
        const left = (l) => (l || []).filter(d => gone.indexOf(descKey(d)) < 0);
        out[k][key] = { t: newer.t, d: mergeDescriptors(left(older.d), left(newer.d)) };
        if (gone.length) out[k][key].x = gone;
        continue;
      }
      out[k][key] = x.m && y.m ? mergeLots(x, y) : x.t >= y.t ? x : y;
    }
  }
  return out;
}

// Sorted keys of the live (not deleted) entries of a collection.
export function libKeys(lib, kind) {
  const c = (lib && lib[kind]) || {};
  return Object.keys(c).filter(key => !c[key].del).sort((p, q) => p.localeCompare(q, 'fr'));
}
