// The library: what is kept between folders and synchronized online (keywords, learned faces,
// authors, rename templates, place templates, saved filters, ignored faces). Shared by the page (src/app.js) and by the Google
// Apps Script backend (apps-script/Code.gs, which gets this file inlined by the build with the
// `export` keywords removed), so both sides merge in exactly the same way.
//
// Shape: { v: 1, tags: {…}, faces: {…}, authors: {…}, renames: {…}, places: {…}, filters: {…}, nofaces: {…} }
// Each collection maps a key (keyword path, person name, author, template name, ignored face) to an entry
// { t: <ms timestamp of the last change>, …data } or a deletion marker { t, del: 1 }.
// Merging keeps, for each key, the entry with the latest t; learned faces of a person that is
// alive on both sides are united (descriptors learned on another device are not lost).

export const LIB_KINDS = ['tags', 'faces', 'authors', 'renames', 'places', 'filters', 'nofaces'];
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

// Unites two descriptor lists, skipping near duplicates, keeping at most FACE_MAX (latest last).
export function mergeDescriptors(a, b) {
  const out = [];
  for (const d of (a || []).concat(b || [])) {
    if (!Array.isArray(d) || !d.length) continue;
    if (out.some(x => descDist(x, d) < 0.15)) continue;
    out.push(d);
  }
  return out.slice(-FACE_MAX);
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
        const newer = x.t >= y.t ? x : y, older = newer === x ? y : x;
        out[k][key] = { t: newer.t, d: mergeDescriptors(older.d, newer.d) };
        continue;
      }
      out[k][key] = x.t >= y.t ? x : y;
    }
  }
  return out;
}

// Sorted keys of the live (not deleted) entries of a collection.
export function libKeys(lib, kind) {
  const c = (lib && lib[kind]) || {};
  return Object.keys(c).filter(key => !c[key].del).sort((p, q) => p.localeCompare(q, 'fr'));
}
