// Android app only (android/): inserted at the top of the page by scripts/apk-assets.mjs.
// The WebView has no File System Access API; this file provides window.showDirectoryPicker and the
// FileSystemDirectoryHandle / FileSystemFileHandle methods the page uses, backed by the app's Java/Kotlin
// side (MainActivity.kt) through the PhotosMetaNative message channel:
//   requests  JSON {id, op, ...}            → replies JSON {id, ok, result | error, errName}
//   writes    writeBegin, binary chunks (ArrayBuffer, or base64 'chunk' messages), writeEnd
//   reads     GET /fs/read?u=<content uri>  (served by the app: the original file, GPS included)
//   native    GET /fs/faces, /fs/picture, /fs/check, /fs/crop (MediaFiles.kt): done by the phone itself, see apk.nativeFaces…
//   events    JSON {event: 'shared' | 'perm' | 'idx' | 'notif' (notifications blocked) | 'go' (shortcut of the icon), ...} sent by the app
//   index     idx* requests (phone index, PhotoIndex.kt); thumbnails GET /fs/thumb?u=<content uri>&v=<date>
(() => {
  const N = window.PhotosMetaNative;
  if (!N) return;
  const apk = window.PhotosMetaApk = { original: false, arrayBuffer: false, version: '' };
  let seq = 0;
  const pending = new Map();
  const fail = (m) => new DOMException(m.error || 'Erreur', m.errName || 'NotReadableError');

  N.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.event) return onEvent(m);
    const p = pending.get(m.id); if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.res(m.result); else p.rej(fail(m));
  };
  const call = (op, args = {}) => new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    N.postMessage(JSON.stringify({ id, op, ...args }));
  });

  // Writes go one at a time (the chunks of a write follow its writeBegin on the channel).
  let lock = Promise.resolve();
  const CHUNK = 4 * 1024 * 1024;
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  function writeBlob(uri, blob) {
    const job = lock.then(async () => {
      await call('writeBegin', { uri, size: blob.size });
      for (let o = 0; o < blob.size; o += CHUNK) {
        const buf = await blob.slice(o, o + CHUNK).arrayBuffer();
        if (apk.arrayBuffer) N.postMessage(buf);
        else N.postMessage(JSON.stringify({ op: 'chunk', b64: b64(new Uint8Array(buf)) }));
      }
      return call('writeEnd', { uri });
    });
    lock = job.catch(() => {});
    return job;
  }

  // What both kinds of handle share: the document entry (_e: uri, name, mime, mtime…), permissions and identity.
  class Handle {
    constructor(kind, e) { this.kind = kind; this.name = e.name; this._e = e; }
    async queryPermission() { return 'granted'; }
    async requestPermission() { return 'granted'; }
    async isSameEntry(o) { return !!(o && o._e && o._e.uri === this._e.uri); }
  }

  class FileHandle extends Handle {
    constructor(e) { super('file', e); }
    async getFile() {
      const r = await fetch('/fs/read?u=' + encodeURIComponent(this._e.uri) + '&t=' + Date.now());
      if (!r.ok) throw new DOMException(await r.text().catch(() => '') || 'Lecture impossible', r.status === 404 ? 'NotFoundError' : 'NotReadableError');
      const b = await r.blob();
      const mtime = Number(r.headers.get('x-modified')) || this._e.mtime || Date.now();
      return new File([b], this.name, { type: this._e.mime || b.type, lastModified: mtime });
    }
    async createWritable() {
      const parts = []; const self = this;
      return {
        async write(d) {
          if (d && typeof d === 'object' && d.type === 'write') d = d.data;
          parts.push(d);
        },
        async close() { const r = await writeBlob(self._e.uri, new Blob(parts)); Object.assign(self._e, r || {}); },
        async abort() { parts.length = 0; },
      };
    }
    async move(name) { const e = await call('rename', { uri: this._e.uri, name }); this._e = e; this.name = e.name; }
  }

  class DirHandle extends Handle {
    constructor(e) { super('directory', e); }
    async *entries() {
      for (const e of await call('list', { uri: this._e.uri })) yield [e.name, e.dir ? new DirHandle(e) : new FileHandle(e)];
    }
    async *values() { for await (const [, h] of this.entries()) yield h; }
    async *keys() { for await (const [n] of this.entries()) yield n; }
    [Symbol.asyncIterator]() { return this.entries(); }
    async _child(name) {
      try { return await call('child', { uri: this._e.uri, name }); }
      catch (e) { if (e.name === 'NotFoundError') return null; throw e; }
    }
    async getFileHandle(name, opts = {}) {
      const e = await this._child(name);
      if (e) { if (e.dir) throw new DOMException(name + ' est un dossier', 'TypeMismatchError'); return new FileHandle(e); }
      if (!opts.create) throw new DOMException(name + ' introuvable', 'NotFoundError');
      return new FileHandle(await call('create', { uri: this._e.uri, name }));
    }
    async getDirectoryHandle(name, opts = {}) {
      const e = await this._child(name);
      if (e) { if (!e.dir) throw new DOMException(name + ' est un fichier', 'TypeMismatchError'); return new DirHandle(e); }
      if (!opts.create) throw new DOMException(name + ' introuvable', 'NotFoundError');
      return new DirHandle(await call('mkdir', { uri: this._e.uri, name }));
    }
    async removeEntry(name) {
      const e = await this._child(name);
      if (!e) throw new DOMException(name + ' introuvable', 'NotFoundError');
      await call('remove', { uri: e.uri });
    }
  }

  window.showDirectoryPicker = async () => new DirHandle(await call('pickDir'));

  // Photos shared from the Gallery are saved over the originals (src.media: their MediaStore address).
  apk.writeAccess = (uris) => call('writeAccess', { uris });   // one system confirmation; true if allowed
  apk.writeMedia = (uri, blob) => writeBlob(uri, blob);
  apk.renameMedia = (uri, name) => call('renameMedia', { uri, name });
  apk.go = () => call('go').catch(() => '');                    // shortcut of the icon the app was opened with: 'search' | 'today' | '' (given once)
  apk.share = (uris) => call('share', { uris });               // Android share menu
  apk.openWith = (uri) => call('openWith', { uri });
  apk.trash = (uris) => call('trash', { uris });               // phone's trash; one system confirmation, true if accepted
  apk.trashed = () => call('trashed');                         // what is in it: [{ uri, name, rel, mime, size, expires (s) }], newest first
  apk.originals = () => call('originals');                     // copies kept in the _originaux folders: [{ uri, name, rel, mime, size, mtime (ms) }]
  apk.untrash = (uris) => call('untrash', { uris });           // out of the trash, after the system confirmation
  apk.allFiles = () => call('allFiles');                       // « Accès à tous les fichiers », needed by the next two
  apk.askAllFiles = () => call('askAllFiles');                 // settings screen; its state when the user comes back
  apk.moveMedia = (uris, rel) => call('moveMedia', { uris, rel });   // → { moved: [uri], errors: [text] }
  apk.moveDir = (rel, to) => call('moveDir', { rel, to });           // into the folder « to » → new path
  apk.mergePlan = (rel, to) => call('mergePlan', { rel, to });       // what it would do → { to, files, taken, hidden, same: [[path, files, hidden]] }, null: « to » does not exist
  apk.mergeDir = (rel, to, skip = []) => call('mergeDir', { rel, to, skip }); // all of a folder into « to » (exists), but the sub-folders of skip → { moved, errors: [text], dirs: [[from, to]] }
  apk.renameDir = (rel, name) => call('renameDir', { rel, name });   // → new path
  apk.backupMedia = (uri, dir) => call('backupMedia', { uri, dir });
  // New video beside another one, written by pieces: put(bytes) one after the other, end(name, head) puts the first bytes and
  // gives the file its name → entry; cancel(). dropNew(uri): one of them, just made, that turned out wrong.
  apk.newVideo = (src) => {
    let free, sent = 0; const before = lock; lock = new Promise(r => { free = r; });
    const at = before.then(() => call('newBegin', { uri: src }));
    return {
      ready: at.catch((e) => { free(); throw e; }),
      async put(b) {
        for (let o = 0; o < b.length; o += CHUNK) {
          const x = b.slice(o, o + CHUNK); // ArrayBuffer of its own
          if (apk.arrayBuffer) N.postMessage(x.buffer); else N.postMessage(JSON.stringify({ op: 'chunk', b64: b64(x) }));
          if ((sent += x.length) >= 4 * CHUNK) { sent = 0; await call('newSync', { uri: src }); }
        }
      },
      end: (name, head) => call('newEnd', { uri: src, name, head: b64(head) }).finally(() => free()),
      cancel: () => call('newCancel', { uri: src }).catch(() => {}).finally(() => free()),
    };
  };
  apk.dropNew = (uri) => call('newDrop', { uri });
  // Bytes of a file of the phone, by pieces (never whole in memory)
  apk.pieces = async function* (uri) {
    const r = await fetch('/fs/read?u=' + encodeURIComponent(uri) + '&t=' + Date.now()); if (!r.ok) throw new DOMException('Lecture impossible', 'NotReadableError');
    const s = r.body.getReader(); try { for (;;) { const { done, value } = await s.read(); if (done) return; yield value; } } finally { s.cancel().catch(() => {}); }
  };
  // Phone index: requests (idxStatus, idxRows, idxFolders, idxExclude…), handle of an indexed file, events.
  apk.idx = (op, args) => call(op, args || {});
  apk.mediaHandle = (e) => new FileHandle(e);
  // Work done by the phone itself, much faster than in the page (apk.native: what this version of the app can do). Each
  // fails when the phone cannot: the page then does it as in a browser.
  const get = async (what, uri, s, more = '') => { const r = await fetch(`/fs/${what}?u=${encodeURIComponent(uri)}${s ? '&s=' + s : ''}${more}&t=${Date.now()}`); if (!r.ok) throw new Error('HTTP ' + r.status); return r; };
  apk.picture = async (uri, max) => (await get('picture', uri, max)).blob();  // upright JPEG, max pixels on its long side
  // Picture of a named face, size × size JPEG (MediaFiles.crop()); r = face on the picture shown upright, parts of its width and height
  apk.crop = async (uri, r, size) => (await get('crop', uri, size, '&r=' + [r.x, r.y, r.w, r.h].map(v => (+v).toFixed(5)).join(','))).blob();
  // The photo of the large view drawn by the phone under the page, in HDR (HdrView.kt). hdrLoad → { w, h, whole } or null; keep: keys
  // of the photos still wanted; full: the whole picture of one already read (zoom)
  apk.hdrLoad = (uri, key, keep, full) => call('hdrLoad', { uri, key, keep, full: !!full });
  apk.hdrPlace = (o) => N.postMessage(JSON.stringify({ op: 'hdrPlace', ...o }));
  apk.hdrHide = () => N.postMessage(JSON.stringify({ op: 'hdrHide' }));
  apk.faces = async (uri, max) => {                                          // as src/worker-face.js
    const r = await (await get('faces', uri, max)).json();
    if (r.error) throw Object.assign(new Error(r.error), { engine: !!r.engine });
    return r;
  };
  // A photo for the file check: { file, old, known: { cut } or null }, a JPEG without its picture data
  const NOTHING = new Blob([new Uint8Array(1 << 20)]);
  const nothing = (n) => { const l = []; for (; n > 0; n -= NOTHING.size) l.push(n < NOTHING.size ? NOTHING.slice(0, n) : NOTHING); return l; };
  apk.forCheck = async (uri) => {
    const b = await (await get('check', uri)).arrayBuffer(), n = new DataView(b).getUint32(0, true);
    const j = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), at = 4 + n, cut = j.gap ? at + j.gap[0] : b.byteLength;
    return { old: j.old, known: 'cut' in j ? { cut: j.cut } : null,
      file: new Blob([new Uint8Array(b, at, cut - at), ...(j.gap ? nothing(j.gap[1]) : []), new Uint8Array(b, cut)]) };
  };
  apk.onIndex = apk.onNotif = null;
  // A folder handle kept in IndexedDB comes back as a plain object: make it a handle again.
  apk.revive = (o) => (o && o._e && o.kind === 'directory' && !(o instanceof DirHandle)) ? new DirHandle(o._e) : o;

  // Photos shared to the app (Android Share menu): read the originals and open them in the page.
  async function openShared() {
    const list = await call('shared');
    if (!list || !list.length) return;
    while (!window.__photoMeta) await new Promise(r => setTimeout(r, 50));
    await apk.ready;
    if (await window.__photoMeta.openFromPhone(list)) return; // photos of the index: opened as from the app itself
    const files = [];
    for (const e of list) {
      // Read through the MediaStore address when there is one: the original bytes, GPS included.
      let f = null;
      if (e.media) { try { f = await new FileHandle({ ...e, uri: e.media }).getFile(); } catch (err) { console.warn('shared media', e.name, err); } }
      if (!f) { try { f = await new FileHandle(e).getFile(); } catch (err) { console.warn('shared', e.name, err); } }
      if (f) { f.__src = e; files.push(f); }
    }
    if (files.length) window.__photoMeta.loadShared(files);
  }

  function onEvent(m) {
    if (m.event === 'shared') openShared();
    if (m.event === 'go' && apk.onGo) apk.onGo();
    if (m.event === 'perm') apk.original = !!m.original;
    if (m.event === 'idx' && apk.onIndex) apk.onIndex(m);
    if (m.event === 'notif' && apk.onNotif) apk.onNotif();
  }

  // Back button of the phone: the page closes what is open, otherwise the app goes to the background.
  window.__photoMetaBack = () => !!(window.__photoMeta && window.__photoMeta.back && window.__photoMeta.back());

  apk.ready = call('hello').then((r) => { Object.assign(apk, r || {}); }).catch(() => {});
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', openShared, { once: true });
  else openShared();
})();
