// Core ExifTool runner shared by the browser worker and Node tests.
import { MemoryFileSystem, ZeroPerl } from '@6over3/zeroperl-ts';
import EXIFTOOL from '../.cache/exiftool_script.js';

let perl = null, fs = null;
const out = [], err = [];
const dec = new TextDecoder();

export async function init(fetchFn) {
  if (perl) return;
  fs = new MemoryFileSystem({ '/': '' });
  fs.addFile('/exiftool', EXIFTOOL);
  perl = await ZeroPerl.create({
    fileSystem: fs,
    stdout: d => out.push(typeof d === 'string' ? d : dec.decode(d)),
    stderr: d => err.push(typeof d === 'string' ? d : dec.decode(d)),
    fetch: fetchFn,
  });
}

// files: [{path, data(Blob|Uint8Array)}]; outputs: paths to collect after the run
export async function run(args, files = [], outputs = []) {
  out.length = 0; err.length = 0;
  await perl.reset();
  const temp = [];
  for (const f of files) { fs.addFile(f.path, f.data); temp.push(f.path); }
  // Output files grow while ExifTool writes them: reserve about the size of the inputs once
  // (read by the patched WASI fd_write, see build.mjs) instead of growing chunk by chunk.
  globalThis.__etOutHint = outputs.length ? files.reduce((n, f) => n + (f.data.size ?? f.data.byteLength ?? 0), 0) + (1 << 20) : 0;
  const argPath = '/args.txt';
  // Arguments go through an argfile so values may contain any character.
  fs.addFile(argPath, new TextEncoder().encode(args.join('\n') + '\n'));
  temp.push(argPath);
  let result;
  try {
    result = await perl.runFile('/exiftool', ['-charset', 'utf8', '-@', argPath]);
    perl.flush();
    const collected = {};
    for (const p of outputs) {
      const node = fs.lookup(p);
      if (node && node.content) {
        const c = node.content;
        // A whole buffer is handed over as is (no copy of a large video); a reserved buffer is cut to size.
        collected[p] = c instanceof Blob ? await c.arrayBuffer()
          : c.byteOffset === 0 && c.byteLength === c.buffer.byteLength ? c.buffer
          : c.byteOffset === 0 && typeof c.buffer.transfer === 'function' ? c.buffer.transfer(c.byteLength)
          : c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength);
      }
      temp.push(p);
    }
    return { ok: result.success && result.exitCode === 0, exitCode: result.exitCode,
             stdout: out.join(''), stderr: err.join('') || (perl.getLastError ? perl.getLastError() || '' : ''), outputs: collected };
  } finally {
    globalThis.__etOutHint = 0;
    for (const p of temp) { try { fs.removeFile(p); } catch {} }
  }
}
