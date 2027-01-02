// Builds dist/Photos-metadonnees.html: one self-contained file with the app, two Web
// Workers (ExifTool, HEIC decoder, faces), the Perl/ExifTool WebAssembly runtime, Leaflet and
// the face-detection models. No network access is needed at run time (except map tiles).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { zeroperlPatch } from './scripts/zeroperl-patch.mjs';

const pkgFile = (spec) => fileURLToPath(import.meta.resolve(spec));
const nm = (rel) => join(dirname(fileURLToPath(import.meta.url)), 'node_modules', rel);

const common = {
  bundle: true, format: 'iife', platform: 'browser', write: false, minify: !process.env.NOMIN,
  external: ['node:*'], logLevel: 'warning', target: 'es2022',
};

const [et, heif, face, dups, app] = await Promise.all([
  build({ ...common, entryPoints: ['src/worker-et.js'], plugins: [zeroperlPatch] }),
  build({ ...common, entryPoints: ['src/worker-heif.js'], define: { 'process.env.NODE_ENV': '"production"' } }),
  build({ ...common, entryPoints: ['src/worker-face.js'] }),
  build({ ...common, entryPoints: ['src/worker-dups.js'] }),
  build({ ...common, entryPoints: ['src/app.js'] }),
]);

// Text placed inside <script> elements must not close them early.
const esc = (s) => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const gz64 = (buf) => gzipSync(buf, { level: 9 }).toString('base64');

const wasm = readFileSync(join(dirname(pkgFile('@6over3/zeroperl-ts')), 'zeroperl.wasm'));

// Face models (SSD MobileNet v1 detector, 68-point landmarks, 128-d recognition)
const MODELS = ['ssd_mobilenetv1_model', 'face_landmark_68_model', 'face_recognition_model'];
const modelDir = nm('@vladmandic/face-api/model');
let modelTags = '';
for (const m of MODELS) {
  const manifest = readFileSync(join(modelDir, `${m}-weights_manifest.json`), 'utf8');
  const bin = readFileSync(join(modelDir, `${m}.bin`));
  modelTags += `<script type="application/json" id="model-${m}-weights_manifest.json">${esc(manifest)}</script>\n`;
  modelTags += `<script type="application/octet-stream" id="model-${m}.bin">${gz64(bin)}</script>\n`;
}

const parts = {
  '/*LEAFLET_CSS*/': readFileSync(nm('leaflet/dist/leaflet.css'), 'utf8'),
  '/*LEAFLET_JS*/': esc(readFileSync(nm('leaflet/dist/leaflet.js'), 'utf8')),
  '/*WORKER_ET*/': esc(et.outputFiles[0].text),
  '/*WORKER_HEIF*/': esc(heif.outputFiles[0].text),
  '/*WORKER_FACE*/': esc(face.outputFiles[0].text),
  '/*WORKER_DUPS*/': esc(dups.outputFiles[0].text),
  // Same TensorFlow.js version as the one inside face-api
  '/*WASM_TF*/': gz64(readFileSync(nm('@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-simd.wasm'))),
  '/*FACE_API*/': esc(readFileSync(nm('@vladmandic/face-api/dist/face-api.js'), 'utf8')),
  '<!--MODELS-->': modelTags,
  '/*WASM_PERL*/': gz64(wasm),
  '/*EXIFTOOL_LIB*/': readFileSync('.cache/exiftool_lib.gz').toString('base64'),
  '/*APP*/': esc(app.outputFiles[0].text),
  '/*APPS_SCRIPT*/': esc(appsScript()),
  '/*COMMUNES*/': readFileSync('src/communes-fr.txt', 'utf8'), // France: départements and communes
};

// Google Apps Script backend for the online backup, shown in the page ready to copy:
// apps-script/Code.gs with the library merge code (src/library.js) inlined, `export` removed.
function appsScript() {
  const lib = readFileSync('src/library.js', 'utf8').replace(/^export /gm, '');
  return readFileSync('apps-script/Code.gs', 'utf8').replace('/*LIBRARY*/', () => lib);
}

let html = readFileSync('src/template.html', 'utf8');
for (const [k, v] of Object.entries(parts)) {
  const i = html.indexOf(k);
  if (i < 0) throw new Error(`Placeholder ${k} missing from template`);
  html = html.slice(0, i) + v + html.slice(i + k.length);
}
mkdirSync('dist', { recursive: true });
writeFileSync('dist/Photos-metadonnees.html', html);
console.log(`dist/Photos-metadonnees.html  ${(html.length / 1048576).toFixed(1)} MB`);
