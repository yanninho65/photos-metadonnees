"""« Doublons » among many photos of the phone, fingerprints already known: comparison shared between workers, found pairs, page
still answering meanwhile, stop. Usage: python3 tests/e2e/t_dupmany.py [apk page] [count] [any word: real pictures, 64×64 RGBA one after the other in tests/pics.bin]"""
import asyncio, json, os, sys, time
import numpy as np
from playwright.async_api import async_playwright
APK = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
N = int(sys.argv[2]) if len(sys.argv) > 2 else 3000; M = '__photoMeta'; PICS = sys.argv[3] if len(sys.argv) > 3 else None
def pictures():  # random scenes; every 100th photo = the one before, moved by 4 %
    if PICS: return None  # served with the page: tests/pics.bin
    r = np.random.default_rng(5); y, x = np.mgrid[0:64, 0:64].astype(np.float32); out = np.full((N, 64, 64, 4), 255, np.uint8)
    for i in range(N):
        if i % 100 != 99: spots = [(r.random() * 64, r.random() * 64, 2 + r.random() * 9, r.random(3) * 255) for _ in range(25)]
        im = np.full((64, 64, 3), 110, np.float32)
        for cx, cy, s, c in spots: im += (c - im) * np.exp(-((x - cx + (2.5 if i % 100 == 99 else 0)) ** 2 + (y - cy) ** 2) / (s * s))[..., None]
        out[i, :, :, :3] = im
    return out.tobytes()
SEED = """async ([n, size]) => { const px = new Uint8Array(await (await fetch('/pics.bin')).arrayBuffer());
  const db = await new Promise((r, j) => { const q = indexedDB.open('photos-meta-dups', 1); q.onupgradeneeded = () => q.result.createObjectStore('fp'); q.onsuccess = () => r(q.result); q.onerror = j; });
  const t = db.transaction('fp', 'readwrite'), st = t.objectStore('fp');
  for (let i = 0; i < n; i++) st.put({ s: `2:1000:${(1766000000 + i) * 1000}`, t: 1, d: __photoMeta.fingerprint(px.subarray(i * 16384, (i + 1) * 16384)), x: 'x' + i }, 'm:' + (i + 1));
  await new Promise(r => { t.oncomplete = r; }); db.close(); }"""
async def main():
    rows = [[i + 1, f'mock:DCIM/Camera/{i}.jpg', 'DCIM/Camera/', f'{i}.jpg', 'image/jpeg', 1000, 1766000000 + i, 0, 400, 300, 0, i + 1, {'ExifIFD:DateTimeOriginal': time.strftime('%Y:%m:%d %H:%M:%S', time.gmtime(1700000000 + i * 60))}] for i in range(N)]
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}); pics = pictures()
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': N}) + ';')
        async def serve(r): await (r.fulfill(status=200, body=pics) if pics else r.continue_())
        await ctx.route('**/pics.bin', serve); await ctx.route('**/fs/thumb*', lambda r: r.fulfill(status=404, body=''))
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(APK); await pg.wait_for_function(f'window.{M} && {M}.state.phone && {M}.state.items.length === {N}', timeout=60000); await pg.evaluate(SEED, [N, 1000]); await pg.reload()
        await pg.wait_for_function(f'window.{M} && {M}.state.phone && {M}.state.items.length === {N}', timeout=60000); await pg.wait_for_timeout(1500)
        await pg.evaluate("localStorage.setItem('pm.dup.level', 'wide'); window.__ws = 0; window.Worker = class extends Worker { constructor(...a) { super(...a); window.__ws++; } }; window.__late = 0; let l = performance.now(); setInterval(() => { const n = performance.now(); window.__late = Math.max(window.__late, n - l); l = n; }, 20)")
        await pg.evaluate(f'{M}.openDups()'); await pg.click('#btn-dupgo'); t = time.time()
        await pg.wait_for_function(f'{M}.dup.pairs && !{M}.dup.run', timeout=600000)
        r = await pg.evaluate(f'({{ failed: {M}.dup.failed, late: Math.round(window.__late), ws: window.__ws, pairs: {M}.dup.pairs.length, names: {M}.dup.pairs.slice(0, 50).map(p => [p[0], p[1]].map(i => parseInt({M}.dup.items[i].name)).sort((a, b) => a - b)) }})')
        print(f'{N} photos: {time.time() - t:.1f} s, page held {r["late"]} ms at most, {r["ws"]} workers, {r["pairs"]} pairs')
        assert r['ws'] >= 1 and not errs, (r, errs)
        if not PICS:
            assert sorted(r['names']) == [[i - 1, i] for i in range(99, N, 100)][:50], r; assert r['late'] < 1500, r
        # again: nothing compared; page opened again with a photo changed: this one alone
        n = r['pairs']; G = f'{M}.dup.pairs.map(p => [...p.slice(0, 2).map(i => parseInt({M}.dup.items[i].name)).sort((a, b) => a - b), p[2].toFixed(4)].join()).sort().join("|")'; was = await pg.evaluate(G)
        async def again(ws):
            await pg.evaluate("window.__ws = 0"); t = time.time(); await pg.click('#btn-dupgo'); await pg.wait_for_function(f'{M}.dup.pairs && !{M}.dup.run', timeout=600000); print(f'again: {time.time() - t:.2f} s'); assert await pg.evaluate(G) == was
            assert ws is None or await pg.evaluate("window.__ws") == ws
        await pg.click('#dupdlg [data-k="back"]'); await again(0)
        await pg.evaluate(f"(async () => {{ const db = await new Promise(r => {{ const q = indexedDB.open('photos-meta-dup-pairs'); q.onsuccess = () => r(q.result); }}); const st = db.transaction('pairs', 'readwrite').objectStore('pairs'), q = st.get('all'); q.onsuccess = () => {{ const v = q.result; v.of.set('m:99', 'other'); v.of.delete('m:100'); v.pairs = v.pairs.filter(p => !['m:99', 'm:100'].some(x => p.includes(x))); st.put(v, 'all'); }}; await new Promise(r => {{ st.transaction.oncomplete = r; }}); db.close(); }})()")
        await pg.reload(); await pg.wait_for_function(f'window.{M} && {M}.state.phone && {M}.state.items.length === {N}', timeout=60000); await pg.wait_for_timeout(1500); await pg.evaluate(f'{M}.openDups()'); await again(None)
        # stopped (everything to compare again)
        await pg.evaluate("indexedDB.deleteDatabase('photos-meta-dup-pairs')")
        await pg.click('#dupdlg [data-k="back"]'); await pg.click('#btn-dupgo'); await pg.evaluate("__photoMetaJob('stop')"); await pg.wait_for_function(f'!{M}.dup.run', timeout=10000)
        await b.close(); print('OK')
asyncio.run(main())
