// Android app: copies the built page into the app's assets with android/shim.js inserted at the top of <head>
// (it must run before the page's own scripts). Run after `npm run build`.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const html = readFileSync('dist/Photos-metadonnees.html', 'utf8');
const shim = readFileSync('android/shim.js', 'utf8').replace(/<\/script/gi, '<\\/script');
const i = html.indexOf('<head>');
if (i < 0) throw new Error('<head> not found in dist/Photos-metadonnees.html');
const out = html.slice(0, i + 6) + '\n<script>' + shim + '</script>' + html.slice(i + 6);
mkdirSync('android/app/src/main/assets', { recursive: true });
writeFileSync('android/app/src/main/assets/index.html', out);
console.log(`android/app/src/main/assets/index.html  ${(out.length / 1048576).toFixed(1)} MB`);
