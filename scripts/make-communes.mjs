// Makes src/communes-fr.txt: the départements of France, their région and their communes (names without accents nor hyphens, townNorm() of
// src/app.js). Source: @etalab/decoupage-administratif (MIT). Usage: npm pack @etalab/decoupage-administratif, unpack, then
// node scripts/make-communes.mjs <folder>/package/data
// Line: name|région|commune;commune… « * » after a commune = the one meant when several départements have that name (much larger).
import { readFileSync, writeFileSync } from 'node:fs';
const dir = process.argv[2], read = (f) => JSON.parse(readFileSync(`${dir}/${f}.json`, 'utf8'));
const norm = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/œ/g, 'oe').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\bste\b/g, 'sainte').replace(/\bst\b/g, 'saint');
const regions = new Map(read('regions').map(r => [r.code, r.nom])), deps = read('departements').filter(d => d.zone !== 'com'), by = new Map(deps.map(d => [d.code, new Map()])), all = read('communes');
const now = new Map(all.filter(c => c.type === 'commune-actuelle').map(c => [c.code, c]));
for (const c of all) {
  if (c.type === 'arrondissement-municipal') continue; // « Paris 15e »: read as Paris by the page
  const dep = c.departement || (now.get(c.chefLieu) || {}).departement, m = by.get(dep); if (!m) continue;
  const k = norm(c.nom), pop = c.type === 'commune-actuelle' ? c.population || 0 : 0; m.set(k, Math.max(m.get(k) || 0, pop));
}
const pops = new Map(); for (const [d, m] of by) for (const [k, p] of m) { if (!pops.has(k)) pops.set(k, []); pops.get(k).push([p, d]); }
const main = (k, d) => { const l = pops.get(k).sort((a, b) => b[0] - a[0]); return l.length > 1 && l[0][1] === d && l[0][0] >= 5000 && l[0][0] >= 10 * l[1][0]; };
const text = deps.map(d => `${d.nom}|${regions.get(d.region)}|${[...by.get(d.code).keys()].sort().map(k => k + (main(k, d.code) ? '*' : '')).join(';')}`).join('\n');
writeFileSync('src/communes-fr.txt', text); console.log(deps.length, 'départements', pops.size, 'names', [...pops.values()].filter(l => l.length > 1).length, 'in several', text.length, 'bytes');
