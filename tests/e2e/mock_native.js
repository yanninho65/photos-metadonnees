// Mock of the Android side (MainActivity.kt) for testing android/shim.js in desktop Chrome.
(() => {
  const fs = new Map(); // path -> {dir, data, mtime}
  fs.set('', { dir: true });
  window.__mockFs = fs;
  const uri = (p) => 'mock:' + p;
  const path = (u) => u.slice(5);
  const name = (p) => p.split('/').pop();
  const ent = (p) => { const f = fs.get(p); if (!f) throw { errName: 'NotFoundError', error: p }; return { uri: uri(p), name: name(p) || 'DCIM', dir: !!f.dir, size: f.data ? f.data.length : 0, mtime: f.mtime || 0, mime: '' }; };
  const kids = (p) => [...fs.keys()].filter(k => k !== p && k.startsWith(p ? p + '/' : '') && !k.slice(p ? p.length + 1 : 0).includes('/'));
  let w = null; const log = window.__mockLog = [];
  const N = {
    onmessage: null,
    postMessage(m) {
      if (m instanceof ArrayBuffer) { w.parts.push(new Uint8Array(m)); return; }
      const j = JSON.parse(m);
      if (j.op === 'chunk') { const b = atob(j.b64); w.parts.push(Uint8Array.from(b, c => c.charCodeAt(0))); return; }
      let res, err = null;
      try {
        const p = j.uri ? path(j.uri) : '';
        log.push(j.op + ' ' + (j.uri || '') + ' ' + (j.name || ''));
        switch (j.op) {
          case 'hello': res = { original: true, arrayBuffer: true, version: 'mock' }; break;
          case 'pickDir': res = ent(''); break;
          case 'list': res = kids(p).map(ent); break;
          case 'child': { const k = kids(p).find(k => name(k) === j.name); if (!k) throw { errName: 'NotFoundError', error: j.name }; res = ent(k); break; }
          case 'create': { const k = (p ? p + '/' : '') + j.name; fs.set(k, { data: new Uint8Array(0), mtime: Date.now() }); res = ent(k); break; }
          case 'mkdir': { const k = (p ? p + '/' : '') + j.name; fs.set(k, { dir: true }); res = ent(k); break; }
          case 'remove': fs.delete(p); res = true; break;
          case 'rename': { const k = p.split('/').slice(0, -1).concat(j.name).join('/'); fs.set(k, fs.get(p)); fs.delete(p); res = ent(k); break; }
          case 'writeBegin': w = { p, parts: [] }; res = true; break;
          case 'writeEnd': { const n = w.parts.reduce((s, x) => s + x.length, 0); const d = new Uint8Array(n); let o = 0; for (const x of w.parts) { d.set(x, o); o += x.length; } fs.set(w.p, { data: d, mtime: Date.now() }); res = ent(w.p); w = null; break; }
          case 'shared': res = (window.__mockShared || []).splice(0).map(ent); break;
          default: throw { errName: 'NotSupportedError', error: j.op };
        }
      } catch (e) { err = e; }
      setTimeout(() => this.onmessage({ data: JSON.stringify(err ? { id: j.id, ok: false, ...err } : { id: j.id, ok: true, result: res }) }), 1);
    },
  };
  window.PhotosMetaNative = N;
  const of = window.fetch;
  window.fetch = async (u, o) => {
    const url = new URL(u, location.href);
    if (url.pathname === '/fs/read') {
      const f = fs.get(path(url.searchParams.get('u')));
      if (!f) return new Response('nf', { status: 404 });
      return new Response(f.data, { headers: { 'x-modified': String(f.mtime) } });
    }
    return of(u, o);
  };
})();
