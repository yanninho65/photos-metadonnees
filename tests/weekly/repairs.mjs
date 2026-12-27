// Every repair Vérifier proposes for the files of tests/output/dmg_in, written as the page does it (mendExif() first): what it really
// loses must be what the check tells. Usage (repo root): node tests/weekly/repairs.mjs   → exit status 1 on a loss not told
import { init, run } from '../../src/etcore.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { checkFiles, REPAIRS, mendExif, writeError, lostTags } from '../../src/check.js';
await init(undefined, gunzipSync(readFileSync('.cache/exiftool_lib.gz')));
const D = 'tests/output/dmg_in/';
let bad = 0;
const ALL = ['-json', '-a', '-G1', '-n', '-m', '-EXIF:all', '-XMP:all', '-IPTC:all', '-MakerNotes:all'];
for (const n of readdirSync(D).filter(n => /\.(jpe?g|heic|png|webp)$/i.test(n))) {
  const ext = n.split('.').pop().toLowerCase(), raw = new Uint8Array(readFileSync(D + n));
  const [{ r, error }] = await checkFiles(run, [{ key: 1, file: new Blob([raw]), ext }]);
  if (error) { console.log('!! ' + n, 'check failed', error); bad++; continue; }
  for (const k of Object.keys(r.fix).filter(k => REPAIRS[k])) {
    const src = (/^jpe?g$/.test(ext) && await mendExif(raw)) || new Blob([raw]);
    const data = new Uint8Array(await src.arrayBuffer());
    const w = await run(['-m', ...REPAIRS[k], '-o', '/o.' + ext, '/i.' + ext], [{ path: '/i.' + ext, data }], ['/o.' + ext]);
    const failed = writeError(w); if (failed) { console.log('!! ' + n, k, 'proposed but not written:', failed); bad++; continue; }
    const out = new Uint8Array(w.outputs['/o.' + ext]);
    const a = JSON.parse((await run([...ALL, '/i.' + ext], [{ path: '/i.' + ext, data }])).stdout)[0], b = JSON.parse((await run([...ALL, '/i.' + ext], [{ path: '/i.' + ext, data: out }])).stdout)[0];
    const real = lostTags(a, b).filter(t => !/^(IFD1|ExifTool):|OffsetSchema|ExifImage|ImageWidth|ImageHeight|ThumbnailImage|OtherImage/.test(t));
    const told = r.fix[k].lost || [];
    const untold = real.filter(t => !told.includes(t));
    console.log((untold.length ? '!! ' : 'ok ') + n, k, 'told', told.length, 'lost', real.length, untold.length ? 'NOT TOLD ' + untold.slice(0, 10).join(' ') : ''); bad += !!untold.length;
  }
}
console.log('PROBLEMS', bad); process.exit(bad ? 1 : 0);
