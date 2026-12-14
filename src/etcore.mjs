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
        collected[p] = node.content instanceof Blob ? await node.content.arrayBuffer()
          : node.content.buffer.slice(node.content.byteOffset, node.content.byteOffset + node.content.byteLength);
      }
      temp.push(p);
    }
    return { ok: result.success && result.exitCode === 0, exitCode: result.exitCode,
             stdout: out.join(''), stderr: err.join('') || (perl.getLastError ? perl.getLastError() || '' : ''), outputs: collected };
  } finally {
    for (const p of temp) { try { fs.removeFile(p); } catch {} }
  }
}
