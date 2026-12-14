// Extracts the ExifTool Perl script embedded in @uswriting/exiftool so that we can
// drive the zeroperl WebAssembly runtime ourselves (batch reads, argfiles, -listgeo).
// Output: .cache/exiftool_script.js (an ES module exporting the script as a string).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(fileURLToPath(import.meta.resolve('@uswriting/exiftool')), 'utf8');

const marker = 'var y=`';
const at = src.indexOf(marker);
if (at < 0) throw new Error('ExifTool script not found in @uswriting/exiftool (package layout changed?)');
const start = at + marker.length - 1;
let i = start + 1;
for (;;) {
  if (src[i] === '\\') { i += 2; continue; }
  if (src[i] === '`') break;
  if (src[i] === '$' && src[i + 1] === '{') throw new Error('Unexpected template interpolation');
  if (i >= src.length) throw new Error('Unterminated template literal');
  i++;
}
const script = (0, eval)(src.slice(start, i + 1));
if (!script.startsWith('use strict;')) throw new Error('Extracted text does not look like the ExifTool script');
mkdirSync('.cache', { recursive: true });
writeFileSync('.cache/exiftool_script.js', 'export default ' + JSON.stringify(script) + ';\n');
console.log(`ExifTool script extracted (${script.length} chars, version ${/\$version='([\d.]+)'/.exec(script)?.[1]})`);
