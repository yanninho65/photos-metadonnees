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
  const await_ = (l) => { const o = new Uint8Array(l.reduce((s, x) => s + x.length, 0)); let q = 0; for (const x of l) { o.set(x, q); q += x.length; } return o; };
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
          case 'hello': res = { original: true, arrayBuffer: true, version: 'mock', inPlace: true, index: !!window.__mockIndex, job: !!window.__mockIndex, nightSave: !!window.__mockNightSave, native: window.__mockNative || {} }; break;
          // Phone index (window.__mockIndex = { rows: [[id, uri, rel, name, mime, size, mtime, taken, w, h, dur, seq, meta]], gone: [[id, seq]], excl: [], seq })
          case 'idxStatus': { const I = window.__mockIndex; res = { count: I.rows.length, running: false, done: 0, total: 0, perm: true, media: I.media || 'v1', bg: I.bg !== false, level: I.level ?? 50, last: Date.now(), seq: I.seq, battery: I.battery !== false, notif: true, facesAt: I.facesAt || 0, checksAt: 0 }; break; }
          case 'idxRowsOf': res = { rows: window.__mockIndex.rows.filter(r => j.uris.includes(r[1])) }; break;
          case 'idxRows': {
            const I = window.__mockIndex;
            const all = I.rows.filter(r => r[11] > j.after).sort((a, b) => a[11] - b[11]), rows = all.slice(0, j.limit), more = all.length > rows.length;
            const gone = more ? [] : I.gone.filter(g => g[1] > j.after);
            res = { rows, gone: gone.map(g => g[0]), seq: Math.max(j.after, ...gone.map(g => g[1]), rows.reduce((m, r) => Math.max(m, r[11]), 0)), more }; break;
          }
          case 'idxFolders': {
            const I = window.__mockIndex, c = {};
            for (const r of I.rows.concat(I.hidden || [])) c[r[2]] = (c[r[2]] || 0) + 1;
            for (const [rel, n] of I.extraFolders || []) c[rel] = n;
            res = { folders: Object.entries(c), excluded: I.excl }; break;
          }
          case 'idxExclude': {
            const I = window.__mockIndex, rel = j.rel.replace(/\/?$/, '/');
            if (j.on) { I.excl.push(rel); for (const r of I.rows.filter(r => r[2].startsWith(rel))) { I.gone.push([r[0], ++I.seq]); I.rows.splice(I.rows.indexOf(r), 1); (I.hidden = I.hidden || []).push(r); } }
            else I.excl = I.excl.filter(e => e !== rel);
            res = true; break;
          }
          case 'idxReindex': {
            const I = window.__mockIndex;
            for (const u of j.uris) { const r = I.rows.find(r => r[1] === u); if (r) { r[11] = ++I.seq; r[6] = Math.floor(Date.now() / 1000); } }
            window.__mockReindexed = (window.__mockReindexed || []).concat(j.uris); res = I.seq; break;
          }
          case 'idxSync': case 'idxBackground': case 'idxReset': case 'askPerm': case 'appSettings': res = true; break;
          case 'idxLevel': window.__mockIndex.level = j.level; res = true; break;
          case 'job': (window.__mockJobs = window.__mockJobs || []).push(j); res = true; break;
          case 'jobResume': res = window.__mockResume || []; window.__mockResume = []; break;
          case 'autoAt': window.__mockAt = j.at; res = true; break;
          case 'go': res = window.__mockGo || ''; window.__mockGo = ''; break;
          case 'keys': res = true; break;
          case 'askBattery': case 'askNotif': res = true; break;
          // Saves put off to the night (window.__mockNightSave): when the app plans them, files as MediaStore has them now
          case 'nightSaves': window.__mockSavesAt = j.at; res = true; break;
          case 'idxFind': { const all = window.__mockIndex.rows.concat(window.__mockIndex.hidden || []), row = (r) => [...r.slice(0, 11), 0, {}];
            res = { rows: (j.ids ? all.filter(r => j.ids.includes(r[0])) : all.filter(r => j.paths.some(([d, n]) => r[2] === d.replace(/\/?$/, '/') && r[3] === n))).map(row) }; break; }
          case 'night': window.__mockNight = j; res = true; break;
          case 'pickDir': res = ent(''); break;
          case 'list': res = kids(p).map(ent); break;
          case 'child': { const k = kids(p).find(k => name(k) === j.name); if (!k) throw { errName: 'NotFoundError', error: j.name }; res = ent(k); break; }
          case 'create': { const k = (p ? p + '/' : '') + j.name; fs.set(k, { data: new Uint8Array(0), mtime: Date.now() }); res = ent(k); break; }
          case 'mkdir': { const k = (p ? p + '/' : '') + j.name; fs.set(k, { dir: true }); res = ent(k); break; }
          case 'remove': fs.delete(p); res = true; break;
          case 'rename': { const k = p.split('/').slice(0, -1).concat(j.name).join('/'); fs.set(k, fs.get(p)); fs.delete(p); res = ent(k); break; }
          case 'writeBegin': w = { p, parts: [] }; res = true; break;
          case 'writeEnd': { const n = w.parts.reduce((s, x) => s + x.length, 0); const d = new Uint8Array(n); let o = 0; for (const x of w.parts) { d.set(x, o); o += x.length; } fs.set(w.p, { data: d, mtime: Date.now() }); res = ent(w.p); w = null; break; }
          // New video beside another (MediaWriter.kt): named at its end, seen in the index
          case 'newBegin': w = { p, parts: [] }; res = true; break;
          case 'newSync': res = true; break;
          case 'newCancel': w = null; res = true; break;
          case 'newEnd': {
            const d = new Uint8Array(await_(w.parts)), h = atob(j.head); for (let i = 0; i < h.length; i++) d[i] = h.charCodeAt(i);
            if (window.__mockBadCopy) d[5000] ^= 1;
            const dir = p.split('/').slice(0, -1).join('/'), k = dir + '/' + j.name, I = window.__mockIndex; fs.set(k, { data: d, mtime: Date.now() });
            if (I && !window.__mockBadCopy) I.rows.push([++window.__mockMid || (window.__mockMid = 900), uri(k), dir + '/', j.name, 'video/mp4', d.length, 1, 1, 0, 0, 0, ++I.seq, { 'File:FileType': 'MP4' }]);
            res = ent(k); break;
          }
          case 'newDrop': fs.delete(p); res = true; break;
          case 'shared': res = (window.__mockShared || []).splice(0).map(p => window.__mockMedia ? { ...ent(p), media: uri(p) } : ent(p)); break;
          // Saving over the originals (MediaStore): the system confirmation, rename in the folder, backup copy
          case 'writeAccess': window.__mockWriteAsked = (window.__mockWriteAsked || 0) + 1; res = window.__mockWriteOk !== false; break;
          case 'renameMedia': {
            const dir = p.split('/').slice(0, -1).join('/'), ext = j.name.includes('.') ? j.name.slice(j.name.lastIndexOf('.')) : '', base = j.name.slice(0, j.name.length - ext.length);
            let n = 1, k = (dir ? dir + '/' : '') + j.name;
            while (fs.has(k) && k !== p) k = (dir ? dir + '/' : '') + `${base}_${n++}${ext}`;
            fs.set(k, fs.get(p)); if (k !== p) fs.delete(p);
            { const r = window.__mockIndex && window.__mockIndex.rows.concat(window.__mockIndex.hidden || []).find(r => r[1] === j.uri); if (r) r[3] = name(k); }
            res = { ...ent(k), uri: j.uri }; window.__mockRenamed = k; break;
          }
          // Files: share menu, other app, trash (system confirmation), all-files access, move, folder name
          // Large view in HDR (native.hdr; window.__mockHdr = names worth it): places asked for in __mockPlaces
          case 'hdrLoad': (window.__mockHdrAsks = window.__mockHdrAsks || []).push([name(p), j.full, j.keep.length]); res = (window.__mockHdr || []).includes(name(p)) ? { w: 1200, h: 900, whole: false } : null; break;
          case 'hdrPlace': (window.__mockPlaces = window.__mockPlaces || []).push(j); res = true; break;
          case 'hdrHide': window.__mockHdrHides = (window.__mockHdrHides || 0) + 1; res = true; break;
          case 'share': window.__mockShare = j.uris; res = true; break;
          case 'openWith': window.__mockOpen = j.uri; res = true; break;
          case 'trash': {
            res = window.__mockTrashOk !== false;
            if (res) for (const u of j.uris) { fs.delete(path(u)); const I = window.__mockIndex, r = I && I.rows.find(r => r[1] === u); if (r) { I.gone.push([r[0], ++I.seq]); I.rows.splice(I.rows.indexOf(r), 1); } }
            break;
          }
          case 'originals': res = [...fs.keys()].filter(k => /\/_originaux\/[^/]+$/.test(k)).map(k => ({ uri: uri(k), name: name(k), rel: k.slice(0, -name(k).length), mime: 'image/jpeg', size: fs.get(k).data.length, mtime: fs.get(k).mtime })); break;
          case 'trashed': res = window.__mockTrash || []; break;
          case 'untrash': { res = true; const I = window.__mockIndex; for (const u of j.uris) { const T = window.__mockTrash, i = T.findIndex(r => r.uri === u), row = T[i].row; T.splice(i, 1); row[11] = ++I.seq; I.gone = I.gone.filter(g => g[0] !== row[0]); I.rows.push(row); } break; }
          case 'allFiles': res = !!window.__mockAll; break;
          case 'askAllFiles': window.__mockAsked = (window.__mockAsked || 0) + 1; res = window.__mockAll = true; break;
          case 'moveMedia': {
            const I = window.__mockIndex; if (!window.__mockAll) throw { errName: 'NeedAllFilesError', error: 'x' };
            for (const u of j.uris) { const r = I.rows.concat(I.hidden || []).find(r => r[1] === u); r[2] = j.rel + '/'; r[11] = ++I.seq; }
            res = { moved: j.uris, errors: [] }; break;
          }
          case 'renameDir': case 'moveDir': {
            const I = window.__mockIndex, a = j.rel + '/', to = j.op === 'moveDir' ? (j.to ? j.to + '/' : '') + j.rel.split('/').pop() : j.rel.split('/').slice(0, -1).concat(j.name).join('/');
            for (const r of I.rows) if (r[2].startsWith(a)) { r[2] = to + '/' + r[2].slice(a.length); r[11] = ++I.seq; }
            res = to; break;
          }
          case 'mergePlan': {
            const I = window.__mockIndex, a = j.rel + '/', b = j.to + '/', has = (d) => I.rows.some(r => r[2].startsWith(d)); if (!has(b)) { res = null; break; }
            const in_ = I.rows.filter(r => r[2].startsWith(a)), dirs = new Set(); for (const r of in_) { const l = r[2].slice(a.length).split('/').filter(Boolean); l.forEach((_, i) => dirs.add(l.slice(0, i + 1).join('/'))); }
            res = { to: j.to, files: in_.length, taken: in_.filter(r => I.rows.some(x => x[2] === b + r[2].slice(a.length) && x[3] === r[3])).length, hidden: false,
              same: [...dirs].filter(d => has(b + d + '/')).sort().map(d => [d, in_.filter(r => r[2] === a + d + '/').length, (window.__mockHidden || []).includes(j.to + '/' + d)]) }; break;
          }
          case 'mergeDir': {
            const I = window.__mockIndex, a = j.rel + '/'; if (window.__mockMergeError) throw { errName: 'NotAllowedError', error: window.__mockMergeError };
            (window.__mockMerged = window.__mockMerged || []).push([j.rel, j.to, ...(j.skip && j.skip.length ? [j.skip] : [])]); let n = 0;
            const left = (r) => (j.skip || []).some(d => r[2].startsWith(a + d + '/'));
            for (const r of I.rows) if (r[2].startsWith(a) && !left(r)) { r[2] = j.to + '/' + r[2].slice(a.length); r[11] = ++I.seq; n++; }
            res = { moved: n, errors: [], dirs: (j.skip || []).length ? [] : [[j.rel, j.to]] }; break;
          }
          case 'backupMedia': { const dir = p.split('/').slice(0, -1).join('/'), b = (dir ? dir + '/' : '') + j.dir; fs.set(b, { dir: true }); fs.set(b + '/' + name(p), { data: fs.get(p).data.slice(), mtime: Date.now() }); res = ent(b + '/' + name(p)); break; }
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
    // window.__mockNative = { faces: lanes, picture, check, crop }: what the app does itself (MediaFiles.kt); __mockFaces(path) → answer
    if (/^\/fs\/(faces|check|picture)$/.test(url.pathname)) {
      const p = path(url.searchParams.get('u')), f = fs.get(p); (window.__mockAsks = window.__mockAsks || []).push(url.pathname.slice(4) + ' ' + p);
      if (url.pathname === '/fs/faces') return new Response(JSON.stringify(f && window.__mockFaces ? await window.__mockFaces(p) : { error: 'illisible' }));
      if (!f || url.pathname === '/fs/picture') throw new TypeError('Failed to fetch');
      const j = new TextEncoder().encode(JSON.stringify(window.__mockCheck ? window.__mockCheck(p, f.data) : { old: false }));
      const g = window.__mockCheck && window.__mockCheck(p, f.data).gap, n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, j.length, true);
      return new Response(new Blob(g ? [n, j, f.data.subarray(0, g[0]), f.data.subarray(g[2])] : [n, j, f.data]));
    }
    // Picture of a named face (MediaFiles.crop()), drawn here as the phone does it
    if (url.pathname === '/fs/crop') {
      const p = path(url.searchParams.get('u')), f = fs.get(p); (window.__mockAsks = window.__mockAsks || []).push('crop ' + p);
      if (!f) throw new TypeError('Failed to fetch');
      const [x, y, w, h] = url.searchParams.get('r').split(',').map(Number), s = Number(url.searchParams.get('s')) || 128;
      const bmp = await createImageBitmap(new Blob([f.data]), { imageOrientation: 'from-image' }), W = bmp.width, H = bmp.height, S = Math.max(w * W, h * H) * 1.5;
      const c = new OffscreenCanvas(s, s), g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, s, s);
      g.drawImage(bmp, (x + w / 2) * W - S / 2, (y + h / 2) * H - S / 2, S, S, 0, 0, s, s);
      return new Response(await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 }), { headers: { 'content-type': 'image/jpeg' } });
    }
    return of(u, o);
  };
})();
