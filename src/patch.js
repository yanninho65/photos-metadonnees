// What a file was before a save, told from what it became: only the bytes that changed are kept (the picture, nearly all of
// the file, is the same), for « Annuler ». No DOM here (tests/patch.test.mjs).
// A patch: { size, parts: [Uint8Array (bytes of the old file) | [from, length] (taken from the new one)] }.

const STEP = 4 << 20, KEY = 32, MIN = 2048, INNER = 64 << 20;
const at = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());

// old: Blob, read by pieces (a video can be large); neu: Uint8Array → patch
export async function makePatch(old, neu) {
  const max = Math.min(old.size, neu.length);
  let p = 0, s = 0;
  for (let go = true; go && p < max;) {
    const b = await at(old, p, Math.min(p + STEP, max)); let i = 0;
    while (i < b.length && b[i] === neu[p + i]) i++;
    p += i; go = i === b.length;
  }
  for (let go = true; go && s < max - p;) {
    const n = Math.min(STEP, max - p - s), b = await at(old, old.size - s - n, old.size - s), e = neu.length - s - n; let i = n;
    while (i && b[i - 1] === neu[e + i - 1]) i--;
    s += n - i; go = !i;
  }
  const parts = []; if (p) parts.push([0, p]);
  const a = p, b = old.size - s;
  if (b > a) {
    if (b - a > INNER) for (let i = a; i < b; i += STEP) parts.push(await at(old, i, Math.min(i + STEP, b)));
    else middle(await at(old, a, b), neu, p, neu.length - s, parts);
  }
  if (s) parts.push([neu.length - s, s]);
  return { size: old.size, parts };
}

// The bytes of o found moved in neu[lo, hi): in order (a block rewritten before the picture shifts it), the rest kept as is
function middle(o, neu, lo, hi, parts) {
  const at = new Map(); // place in neu of one key every KEY bytes
  const M = Math.imul, word = (u, i) => u[i] | u[i + 1] << 8 | u[i + 2] << 16 | u[i + 3] << 24;
  const hash = (u, i) => { let x = 0; for (let k = 0; k < KEY; k += 4) x = M(x ^ word(u, i + k), 0x9E3779B1) ^ (x >>> 15); return x; };
  const step = Math.max(KEY, Math.ceil((hi - lo) / 5e5)); // at most 500,000 keys
  for (let i = lo; i + KEY <= hi; i += step) { const x = hash(neu, i); if (!at.has(x)) at.set(x, i); }
  // One key looked up every step + 1 bytes: falls on a kept one within step × (step + 1) bytes of a moved run
  let from = 0, i = 0;
  while (i + KEY <= o.length) {
    const j = at.get(hash(o, i));
    if (j !== undefined) {
      let a = i, b = j, n = 0;
      while (i + n < o.length && j + n < hi && o[i + n] === neu[j + n]) n++;
      while (n && a > from && b > lo && o[a - 1] === neu[b - 1]) { a--; b--; n++; }
      if (n >= MIN) { if (a > from) parts.push(o.slice(from, a)); parts.push([b, n]); from = i = a + n; continue; }
    }
    i += step + 1;
  }
  if (from < o.length) parts.push(o.slice(from));
}

// Bytes a patch takes
export const patchBytes = (p) => p.parts.reduce((n, x) => n + (x instanceof Uint8Array ? x.length : 0), 0);

// neu: Blob, the new file → Blob, the old one
export function applyPatch(neu, p) {
  const b = new Blob(p.parts.map(x => x instanceof Uint8Array ? x : neu.slice(x[0], x[0] + x[1])));
  if (b.size !== p.size) throw new Error('copie d\'avant incomplète');
  return b;
}
