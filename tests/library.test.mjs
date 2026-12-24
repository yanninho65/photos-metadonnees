// Library merge (src/library.js) and the Google Apps Script backend (apps-script/Code.gs),
// run in a sandbox with small fakes of SpreadsheetApp, ContentService and LockService.
import assert from 'node:assert/strict';
import { libEmpty, libMerge, libKeys, mergeDescriptors, descKey, FACE_MAX } from '../src/library.js';
import { loadAppsScript } from './apps-script-sandbox.mjs';

// --- Merge rules
const a = libEmpty(), b = libEmpty();
a.tags['Lieux/France/Paris'] = { t: 10 };
b.tags['Lieux/France/Paris'] = { t: 20, del: 1 };       // deleted later on the other device
a.tags['Famille'] = { t: 30 }; b.tags['Famille'] = { t: 5, del: 1 }; // re-added later
b.authors['Marine'] = { t: 1 };
a.renames['Jour'] = { t: 1, p: '[AAAA]-[MM]-[JJ]', n: 1 };
b.renames['Jour'] = { t: 2, p: '[AAAA][MM][JJ]', n: 1 };
a.faces['Céleste'] = { t: 1, d: [[0, 0, 0], [1, 1, 1]] };
b.faces['Céleste'] = { t: 2, d: [[0, 0, 0.01], [2, 2, 2]] };
a.places['Bureau'] = { t: 5, city: 'Washington', country: 'États-Unis', gps: { lat: 38.9, lon: -77.04, alt: null } };
const m = libMerge(a, b);
assert.deepEqual(libKeys(m, 'tags'), ['Famille']);
assert.equal(m.tags['Lieux/France/Paris'].del, 1);
assert.deepEqual(libKeys(m, 'authors'), ['Marine']);
assert.equal(m.renames['Jour'].p, '[AAAA][MM][JJ]');
assert.deepEqual(m.faces['Céleste'].d, [[0, 0, 0], [1, 1, 1], [2, 2, 2]]); // united, near-duplicate dropped
assert.equal(m.places['Bureau'].city, 'Washington');
assert.deepEqual(libMerge(m, libMerge(b, a)), libMerge(libMerge(b, a), m));
// Choices photo by photo (« ign| » lots): the latest of each photo, whatever the order; what neither side had gets a later t
{
  const p = libEmpty(), q = libEmpty(), K = 'ign|c|1';
  p.autotags[K] = { t: 9, m: { 'a.jpg': [5, { tags: 'x' }], 'b.jpg': [7, 0], 'c.jpg': [1, 1] } };
  q.autotags[K] = { t: 12, m: { 'a.jpg': [4, 0], 'b.jpg': [6, { tags: 'y' }], 'd.jpg': [3, 1] } };
  const r = libMerge(p, q).autotags[K];
  assert.deepEqual(r, { t: 13, m: { 'a.jpg': [5, { tags: 'x' }], 'b.jpg': [7, 0], 'c.jpg': [1, 1], 'd.jpg': [3, 1] } });
  assert.deepEqual(libMerge(q, p).autotags[K].m, r.m);
  const back = libMerge({ autotags: { [K]: r } }, p).autotags[K]; assert.equal(back.t, 13); // stable
}
// A descriptor taken away from a person on one device does not come back from the other
{
  const p = libEmpty(), q = libEmpty(), bad = [5, 5, 5, 5], good = [1, 1, 1, 1], more = [2, 2, 2, 2];
  p.faces.X = { t: 9, d: [good], x: [descKey(bad)] }; q.faces.X = { t: 10, d: [good, bad, more] };
  assert.deepEqual(libMerge(p, q).faces.X, { t: 10, d: [good, more], x: [descKey(bad)] });
  assert.deepEqual(libMerge(q, p).faces.X.d.length, 2);
}
// Over the limit: the odd one goes first, then the closest ones, the extremes stay
{
  const l = Array.from({ length: 60 }, (_, i) => [i * 0.16 / 2 * (i % 2 ? 1 : 1.01), 0]).filter((_, i) => i % 2 === 0);
  const r = mergeDescriptors([[99, 0], ...l], [[0.24, 0.1]]);
  assert.equal(r.length, FACE_MAX); assert(!r.some(d => d[0] === 99)); assert(r.some(d => d[0] === l.at(-1)[0])); assert(r.some(d => d[0] === 0));
}
console.log('ok  merge rules');

// --- Apps Script backend
const { ctx, book, code } = loadAppsScript('secret');
assert(!/^export /m.test(code));
const post = (o) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(o) } }).text);

assert.equal(post({ key: 'wrong', action: 'sync', lib: a }).ok, false);
let r = post({ key: 'secret', action: 'sync', lib: a });
assert.equal(r.ok, true);
assert.deepEqual(libKeys(r.lib, 'tags'), ['Famille', 'Lieux/France/Paris']);
r = post({ key: 'secret', action: 'sync', lib: b });                 // second device
assert.deepEqual(r.lib, libMerge(a, b));
r = JSON.parse(ctx.doGet({ parameter: { key: 'secret' } }).text);
assert.deepEqual(r.lib, libMerge(a, b));

// Large library: stored over several cells, read back intact
const big = libEmpty();
for (let p = 0; p < 40; p++) big.faces['Personne ' + p] = { t: 100 + p, d: Array.from({ length: 30 }, (_, i) => Array.from({ length: 128 }, (_, j) => (Math.round(Math.sin(p * 1000 + i * 31 + j) * 1e4) / 1e4) || 0)) };
for (const t of ['Lieux/France/Paris/Montmartre', 'Lieux/États-Unis/Washington', 'Personnes/Céleste', 'Événements/Noël']) big.tags[t] = { t: 50 };
r = post({ key: 'secret', action: 'sync', lib: big });
const data = book.getSheetByName('Données');
assert(data.getLastRow() > 10, 'expected several chunks');
assert(data.isSheetHidden());
assert.deepEqual(JSON.parse(ctx.doGet({ parameter: { key: 'secret' } }).text).lib, libMerge(libMerge(a, b), big));

// Readable sheets
const view = (n) => JSON.parse(JSON.stringify(book.getSheetByName(n).cells()));
const kw = view('Mots-clés');
assert.deepEqual(kw[0], ['Niveau 1', 'Niveau 2', 'Niveau 3', 'Niveau 4']);
assert.deepEqual(kw.slice(1).map(row => row.join('|').replace(/\|+$/, '')), [
  'Événements', '|Noël', 'Famille', 'Lieux', '|États-Unis', '||Washington', '|France', '||Paris', '|||Montmartre', 'Personnes', '|Céleste']);
assert.equal(view('Personnes').length, 42);
assert.deepEqual(view('Modèles de lieux')[1].slice(0, 3), ['Bureau', '', 'Washington']);
assert.deepEqual(view('Modèles de renommage')[1], ['Jour', '[AAAA][MM][JJ]', '1']);
assert(!book.getSheetByName('Feuille 1'));
console.log('ok  Apps Script backend (key check, merge, chunked storage, readable sheets)');
