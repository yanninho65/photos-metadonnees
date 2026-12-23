// Android app: copies the built page into the app's assets with android/shim.js inserted at the top of <head>
// (it must run before the page's own scripts). Run after `npm run build`.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';

// The large binaries leave the page: files of the app read when they are needed (partBytes() in app.js), so that the
// page opens without going through 25 MB of text.
const DIR = 'android/app/src/main/assets';
rmSync(`${DIR}/parts`, { recursive: true, force: true }); mkdirSync(`${DIR}/parts`, { recursive: true });
const html = readFileSync('dist/Photos-metadonnees.html', 'utf8')
  .replace(/<script id="(wasm-tf|wasm-perl|exiftool-lib)" type="application\/octet-stream">([^<]*)<\/script>|<script type="application\/octet-stream" id="(model-[^"]+)">([^<]*)<\/script>/g, (m, a, x, b, y) => {
    const id = a || b; writeFileSync(`${DIR}/parts/${id}`, Buffer.from(x || y, 'base64'));
    return `<script type="application/octet-stream" id="${id}" data-src="parts/${id}"></script>`;
  });
const shim = readFileSync('android/shim.js', 'utf8').replace(/<\/script/gi, '<\\/script');
const i = html.indexOf('<head>');
if (i < 0) throw new Error('<head> not found in dist/Photos-metadonnees.html');
const out = html.slice(0, i + 6) + '\n<script>' + shim + '</script>' + html.slice(i + 6);
writeFileSync(`${DIR}/index.html`, out);
console.log(`android/app/src/main/assets/index.html  ${(out.length / 1048576).toFixed(1)} MB`);
