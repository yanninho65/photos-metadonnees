// Core ExifTool runner shared by the browser worker and Node tests.
import { MemoryFileSystem, ZeroPerl } from '@6over3/zeroperl-ts';
import EXIFTOOL from '../.cache/exiftool_script.js';

let perl = null, fs = null, perlOpts = null;
const out = [], err = [];
const dec = new TextDecoder();
// Output arrives in pieces that may split an accented letter: each stream keeps its own decoder for the whole run.
let decOut = new TextDecoder(), decErr = new TextDecoder();
// Safety net: the interpreter is recreated (fresh WebAssembly memory) once its memory passes this size.
// WebAssembly pointers above 2 GB reach JavaScript as negative numbers, which breaks every run
// ("offset is out of bounds"); recreating it well before that keeps a long session working.
let memRecycle = 768 * 1024 * 1024;
// A WebAssembly trap ("memory access out of bounds", "unreachable"…) leaves the interpreter unusable: every
// later run fails the same way. The interpreter is then recreated and the run tried once more.
const TRAP = /memory access out of bounds|out of bounds|unreachable|RuntimeError|call stack|null function|table index/i;
export const isTrap = (e) => (typeof WebAssembly !== 'undefined' && WebAssembly.RuntimeError && e instanceof WebAssembly.RuntimeError)
  || (e instanceof RangeError && /out of bounds/i.test(e.message)) || TRAP.test(String(e && (e.message || e)));

// lib: the unpacked .cache/exiftool_lib.gz (see scripts/fetch-exiftool.mjs). Its files go under
// /lib, which the exiftool script puts first in @INC, ahead of the older copy inside zeroperl.wasm.
// memLimit: recycle size (a phone gets a lower one: its browser gives a worker less memory).
export async function init(fetchFn, lib, memLimit) {
  if (memLimit) memRecycle = memLimit;
  if (perl) return;
  fs = new MemoryFileSystem({ '/': '' });
  fs.addFile('/exiftool', EXIFTOOL);
  for (const [path, data] of unpackLib(lib)) fs.addFile('/lib/' + path, data);
  perlOpts = {
    fileSystem: fs,
    // Full clean-up of the interpreter between runs: without it, each ExifTool run leaves about 13 MB
    // of WebAssembly memory behind (the compiled ExifTool code), and memory only grows during a session.
    env: { PERL_DESTRUCT_LEVEL: '2' },
    stdout: d => out.push(typeof d === 'string' ? d : decOut.decode(d, { stream: true })),
    stderr: d => err.push(typeof d === 'string' ? d : decErr.decode(d, { stream: true })),
    fetch: fetchFn,
  };
  perl = await ZeroPerl.create(perlOpts);
}

async function recreate() {
  try { perl.dispose(); } catch {}
  perl = null;
  perl = await ZeroPerl.create(perlOpts);
}
async function recycleIfLarge() {
  const mem = perl && perl.exports && perl.exports.memory;
  if (perl && (!mem || mem.buffer.byteLength < memRecycle)) return;
  await recreate();
}
// Number of interpreters recreated after a trap (tests).
export let trapRecoveries = 0;
// Tests: the next run of the current interpreter traps, as on a phone short of memory.
export function breakForTest() { perl.runFile = async () => { throw new WebAssembly.RuntimeError('memory access out of bounds'); }; }

// Size of the interpreter's WebAssembly memory (tests).
export function memoryBytes() { return perl && perl.exports && perl.exports.memory ? perl.exports.memory.buffer.byteLength : 0; }

export function unpackLib(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const n = b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24);
  const index = JSON.parse(dec.decode(b.subarray(4, 4 + n)));
  let at = 4 + n;
  return index.map(([path, size]) => { const data = b.subarray(at, at + size); at += size; return [path, data]; });
}

// files: [{path, data(Blob|Uint8Array)}]; outputs: paths to collect after the run
export async function run(args, files = [], outputs = []) {
  try { return await runOnce(args, files, outputs); }
  catch (e) {
    if (!isTrap(e)) throw e;
    trapRecoveries++;
    await recreate();
    return runOnce(args, files, outputs);
  }
}

async function runOnce(args, files, outputs) {
  out.length = 0; err.length = 0; decOut = new TextDecoder(); decErr = new TextDecoder();
  await recycleIfLarge();
  await perl.reset();
  const temp = [];
  for (const f of files) { fs.addFile(f.path, f.data); temp.push(f.path); }
  // Output files grow while ExifTool writes them: reserve about the size of the (largest) input once
  // (read by the patched WASI fd_write, see build.mjs) instead of growing chunk by chunk.
  globalThis.__etOutHint = outputs.length ? Math.max(0, ...files.map(f => f.data.size ?? f.data.byteLength ?? 0)) + (1 << 20) : 0;
  const argPath = '/args.txt';
  // Arguments go through an argfile so values may contain any character.
  fs.addFile(argPath, new TextEncoder().encode(args.join('\n') + '\n'));
  temp.push(argPath);
  let result;
  try {
    result = await perl.runFile('/exiftool', ['-charset', 'utf8', '-@', argPath]);
    perl.flush();
    out.push(decOut.decode()); err.push(decErr.decode());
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
