// esbuild plugin patching the WASI file writes of @6over3/zeroperl-ts.
// The original fd_write allocates a new array of the final size and copies the whole file on
// every write that extends it: quadratic, so writing a video of a few hundred MB never ends.
// The patch grows the file in a reserved buffer (size hint from src/etcore.mjs, else ×1.5).
import { readFileSync } from 'node:fs';

const FROM = 'let P=u.position,v=f.reduce((C,S)=>C+S.byteLength,0),F=P+v,h;if(F>k(u.node))h=new Uint8Array(F),h.set(u.node.content,0);else h=u.node.content;';
const TO = 'let P=u.position,v=f.reduce((C,S)=>C+S.byteLength,0),F=P+v,h;if(F>k(u.node)){let c0=u.node.content,b0=c0.buffer;'
  + 'if(c0.byteOffset===0&&F<=b0.byteLength)h=new Uint8Array(b0,0,F);'
  + 'else{let H0=globalThis.__etOutHint||0,cap=Math.max(F,F<=H0?H0:Math.floor(b0.byteLength*1.5),65536),nb=new Uint8Array(cap);nb.set(c0,0);h=nb.subarray(0,F)}}'
  + 'else h=u.node.content;';

export const zeroperlPatch = {
  name: 'zeroperl-fd-write',
  setup(b) {
    b.onLoad({ filter: /zeroperl-ts[\\/]dist[\\/]esm[\\/]index\.js$/ }, (args) => {
      const src = readFileSync(args.path, 'utf8');
      if (src.split(FROM).length !== 2) throw new Error('zeroperl-ts: fd_write not found, update scripts/zeroperl-patch.mjs');
      return { contents: src.replace(FROM, TO), loader: 'js' };
    });
  },
};
