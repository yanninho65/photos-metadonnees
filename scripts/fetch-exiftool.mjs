// Fetches the official ExifTool distribution (version pinned in package.json, "config.exiftool")
// from github.com/exiftool/exiftool and prepares it for the zeroperl WebAssembly runtime:
//   .cache/exiftool_script.js  the exiftool application (ES module exporting the script as a string)
//   .cache/exiftool_lib.gz     the Image::ExifTool library + Geolocation.dat, packed and gzipped.
// zeroperl.wasm embeds an older Image::ExifTool; the exiftool script puts "/lib" first in @INC,
// so the library unpacked there at start-up (src/etcore.mjs) is the one that runs.
// To update ExifTool: change "config.exiftool" in package.json, then npm run build && npm test.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { join, relative, sep } from 'node:path';

const ver = JSON.parse(readFileSync('package.json', 'utf8')).config?.exiftool;
if (!/^\d+\.\d+$/.test(ver || '')) throw new Error('package.json: config.exiftool must be an ExifTool version such as "13.68"');

mkdirSync('.cache', { recursive: true });
const dir = join('.cache', `exiftool-${ver}`);
if (!existsSync(join(dir, 'exiftool'))) {
  rmSync(dir, { recursive: true, force: true });
  console.log(`Downloading ExifTool ${ver} from github.com/exiftool/exiftool…`);
  execFileSync('git', ['-c', 'advice.detachedHead=false', 'clone', '-q', '--depth', '1', '--branch', ver,
    'https://github.com/exiftool/exiftool', dir], { stdio: 'inherit' });
}

// Perl stops reading a file at __END__; what follows is documentation (POD), not needed here.
const stripPod = (text) => { const i = text.search(/^__END__\r?$/m); return i < 0 ? text : text.slice(0, i); };

// WASI has no signals: setting $SIG{INT} / $SIG{CONT} only prints "No such signal" on every run.
const SIGNALS = /^\$SIG\{(INT|CONT)\}\s*=.*$/gm;
let script = stripPod(readFileSync(join(dir, 'exiftool'), 'utf8'));
if ((script.match(SIGNALS) || []).length !== 2) throw new Error('exiftool script: signal handlers not found, update scripts/fetch-exiftool.mjs');
script = script.replace(SIGNALS, '# $&  (removed: no signals in WebAssembly)');
const found = /my \$version = '([\d.]+)'/.exec(script)?.[1];
if (found !== ver) throw new Error(`exiftool script reports version ${found}, expected ${ver}`);
writeFileSync('.cache/exiftool_script.js', 'export default ' + JSON.stringify(script) + ';\n');

// Time zone of a video for the Samsung Gallery: its key is com.samsung.android.utc_offset, but ExifTool writes it without
// « com. », and beside the phone's own key instead of over it. Written, and put right in a file that has the short name.
const KEYS = [
  ["$tag =~ s/^com\\.apple\\.quicktime\\.// if $ns eq 'mdta'; # remove apple quicktime domain\n", (s) => s + `
        $tag =~ s/^com\\.(?=samsung\\.android\\.utc_offset$)// if $ns eq 'mdta';
        if ($tag eq 'samsung.android.utc_offset' and substr($$dataPt, $pos + 8, 4) ne 'com.') {
            ++$$et{CHANGED};
            if ($$dataPt =~ /mdtacom\\.samsung\\.android\\.utc_offset/) {
                $pos += $len;
                $remap{$index++} = 0;
                next;
            }
            substr($$dataPt, $pos, $len) = Set32u($len + 4) . 'mdtacom.samsung.android.utc_offset';
            $len += 4;
            $dirLen += 4;
        }
`],
  ['        $newData .= Set32u(8 + length($val)) . \'mdta\' . $val;\n', (s) => "        $val = \"com.$val\" if $val eq 'samsung.android.utc_offset';\n" + s],
];
function fixKeys(text) {
  for (const [at, put] of KEYS) {
    if (text.split(at).length !== 2) throw new Error('WriteQuickTime.pl: Keys code changed, check the Samsung time zone key in scripts/fetch-exiftool.mjs');
    text = text.replace(at, put);
  }
  return text;
}

// Library files: Perl modules (.pm), the .pl files they require, and the geolocation database.
const lib = join(dir, 'lib');
const files = [];
(function walk(d) {
  for (const name of readdirSync(d).sort()) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    const rel = relative(lib, p).split(sep).join('/');
    if (rel.startsWith('Image/ExifTool/Lang/')) continue; // translations, only for -lang
    if (/\.(pm|pl)$/.test(name)) { const t = stripPod(readFileSync(p, 'latin1')); files.push([rel, Buffer.from(rel === 'Image/ExifTool/WriteQuickTime.pl' ? fixKeys(t) : t, 'latin1')]); }
    else if (rel === 'Image/ExifTool/Geolocation.dat') files.push([rel, readFileSync(p)]);
  }
})(lib);
const libVer = /\$VERSION = '([\d.]+)'/.exec(files.find(([p]) => p === 'Image/ExifTool.pm')[1].toString('latin1'))?.[1];
if (libVer !== ver) throw new Error(`Image::ExifTool reports version ${libVer}, expected ${ver}`);
if (!files.some(([p]) => p.endsWith('Geolocation.dat'))) throw new Error('Geolocation.dat missing from the distribution');

// Pack: 4-byte little-endian length of a JSON index [[path, size], …], the index, then the file contents.
const index = Buffer.from(JSON.stringify(files.map(([p, b]) => [p, b.length])));
const head = Buffer.alloc(4); head.writeUInt32LE(index.length);
const packed = gzipSync(Buffer.concat([head, index, ...files.map(([, b]) => b)]), { level: 9 });
writeFileSync('.cache/exiftool_lib.gz', packed);
console.log(`ExifTool ${ver}: script ${(script.length / 1024).toFixed(0)} KB, library ${files.length} files, `
  + `${(packed.length / 1048576).toFixed(1)} MB gzipped`);
