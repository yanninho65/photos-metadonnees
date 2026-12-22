// esbuild plugin patching the WASI file reads and writes of @6over3/zeroperl-ts, which are far too
// slow for videos:
// - fd_write allocates a new array of the final size and copies the whole file on every write that
//   extends it: quadratic, so writing a video of a few hundred MB never ends. The patch grows the
//   file in a reserved buffer (size hint from src/etcore.mjs, else ×1.5).
// - fd_read is async and reads a Blob (the user's file) with one slice().arrayBuffer() per call;
//   Perl reads 8 KB at a time, so a 100 MB video means 12,000 asynchronous reads (and as many
//   Asyncify unwinds), which takes minutes on a phone. The patch reads ahead into a block cached
//   on the file node (64 KB, doubling while reading goes on in order, up to 16 MB) and answers
//   from it synchronously; only a cache miss returns a promise.
// - standard output is decoded piece by piece, which breaks an accented letter cut between two pieces. The patch
//   hands over the bytes; src/etcore.mjs decodes them in one stream.
import { readFileSync } from 'node:fs';

const FROM = 'let P=u.position,v=f.reduce((C,S)=>C+S.byteLength,0),F=P+v,h;if(F>k(u.node))h=new Uint8Array(F),h.set(u.node.content,0);else h=u.node.content;';
const TO = 'let P=u.position,v=f.reduce((C,S)=>C+S.byteLength,0),F=P+v,h;if(F>k(u.node)){let c0=u.node.content,b0=c0.buffer;'
  + 'if(c0.byteOffset===0&&F<=b0.byteLength)h=new Uint8Array(b0,0,F);'
  + 'else{let H0=globalThis.__etOutHint||0,cap=Math.max(F,F<=H0?H0:Math.floor(b0.byteLength*1.5),65536),nb=new Uint8Array(cap);nb.set(c0,0);h=nb.subarray(0,F)}}'
  + 'else h=u.node.content;';

const FROM_READ = "fd_read:async(A,l,b,m)=>{let d=t(),f=r.iovViews(d,l,b),u=E(A);if(!u)return i.WASI_ERRNO_BADF;if(u.node.type===\"character\"&&u.node.kind===\"stdio\"){let h=u.node.entry.readv(f);return d.setUint32(m,h,!0),i.WASI_ESUCCESS}if(u.node.type===\"dir\")return i.WASI_ERRNO_ISDIR;if(u.node.type===\"character\"&&u.node.kind===\"devnull\")return d.setUint32(m,0,!0),i.WASI_ESUCCESS;let p=u.node,P=p.content,v=k(p)-u.position,F=0;if(v<=0)return d.setUint32(m,0,!0),i.WASI_ESUCCESS;if(p.content instanceof Blob){let h=p.content;for(let C of f){if(u.position>=h.size)break;let S=Math.min(C.byteLength,h.size-u.position);if(S<=0)break;let x=await h.slice(u.position,u.position+S).arrayBuffer();C.set(new Uint8Array(x)),F+=x.byteLength,u.position+=x.byteLength}}else if(ArrayBuffer.isView(P))for(let h of f){if(u.position>=P.byteLength)break;let C=Math.min(h.byteLength,P.byteLength-u.position);if(C<=0)break;h.set(P.slice(u.position,u.position+C)),F+=C,u.position+=C}return d.setUint32(m,F,!0),i.WASI_ESUCCESS},";
const TO_READ = "fd_read:(A,l,b,m)=>{let d=t(),f=r.iovViews(d,l,b),u=E(A);if(!u)return i.WASI_ERRNO_BADF;if(u.node.type===\"character\"&&u.node.kind===\"stdio\"){let h=u.node.entry.readv(f);return d.setUint32(m,h,!0),i.WASI_ESUCCESS}if(u.node.type===\"dir\")return i.WASI_ERRNO_ISDIR;if(u.node.type===\"character\"&&u.node.kind===\"devnull\")return d.setUint32(m,0,!0),i.WASI_ESUCCESS;let p=u.node,P=p.content,v=k(p)-u.position,F=0;if(v<=0)return d.setUint32(m,0,!0),i.WASI_ESUCCESS;if(p.content instanceof Blob){let h=p.content,need=f.reduce((C,S)=>C+S.byteLength,0),c=p.__c,serve=(g)=>{let n=0;for(let C of g){let o=u.position-c.s,S=Math.min(C.byteLength,c.b.byteLength-o);if(S<=0)break;C.set(c.b.subarray(o,o+S)),n+=S,u.position+=S}return n};if(c&&u.position>=c.s&&u.position+Math.min(need,h.size-u.position)<=c.s+c.b.byteLength)return d.setUint32(m,serve(f),!0),i.WASI_ESUCCESS;let near=c&&u.position>=c.s&&u.position<=c.s+c.b.byteLength,len=Math.min(h.size-u.position,Math.max(need,near?Math.min(c.b.byteLength*2,16777216):65536));return(async()=>{let s=u.position,x=new Uint8Array(await h.slice(s,s+len).arrayBuffer());c=p.__c={s,b:x};let d2=t(),f2=r.iovViews(d2,l,b);return d2.setUint32(m,serve(f2),!0),i.WASI_ESUCCESS})()}if(ArrayBuffer.isView(P))for(let h of f){if(u.position>=P.byteLength)break;let C=Math.min(h.byteLength,P.byteLength-u.position);if(C<=0)break;h.set(P.slice(u.position,u.position+C)),F+=C,u.position+=C}return d.setUint32(m,F,!0),i.WASI_ESUCCESS},";

const FROM_OUT = 'withStdIo:{stdout:(E)=>e.stdout?.(E),stderr:(E)=>e.stderr?.(E)}';
const TO_OUT = FROM_OUT.replace('withStdIo:{', 'withStdIo:{outputBuffers:!0,');

export const zeroperlPatch = {
  name: 'zeroperl-fd-write',
  setup(b) {
    b.onLoad({ filter: /zeroperl-ts[\\/]dist[\\/]esm[\\/]index\.js$/ }, (args) => {
      const src = readFileSync(args.path, 'utf8');
      for (const [what, from] of [['fd_write', FROM], ['fd_read', FROM_READ], ['stdout', FROM_OUT]])
        if (src.split(from).length !== 2) throw new Error(`zeroperl-ts: ${what} not found, update scripts/zeroperl-patch.mjs`);
      return { contents: src.replace(FROM, TO).replace(FROM_READ, TO_READ).replace(FROM_OUT, TO_OUT), loader: 'js' };
    });
  },
};
