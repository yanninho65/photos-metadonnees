"""Speed of Personnes with many faces to identify (26,000 by default, 30,000 photos), CPU slowed down like a phone. The
analysis is first stored in the older format (thumbnail inside each face): it must be shown, moved, and shown again.
Usage: python3 tests/e2e/t_faceperf.py http://localhost:8765/apk.html [faces] [cpu slowdown]"""
import asyncio, json, sys, functools
print = functools.partial(print, flush=True)
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
F = int(sys.argv[2]) if len(sys.argv) > 2 else 26000
CPU = float(sys.argv[3]) if len(sys.argv) > 3 else 2
CHECK = '--measure' not in sys.argv
N = 30000
rows = []
for i in range(N):
    dt = f'{2015 + i % 11}:{1 + i % 12:02d}:{1 + i % 28:02d} {i % 24:02d}:{i % 60:02d}:00'
    rows.append([i + 1, f'mock:DCIM/Camera/IMG_{i:05d}.jpg', f'DCIM/A{i % 30}/', f'IMG_{i:05d}.jpg', 'image/jpeg', 2000000, 1700000000 + i, 0, 4000, 3000, 0, i + 1, {'ExifIFD:DateTimeOriginal': dt}])
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': N}) + ';'
FILL = """async (F) => {
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const unit = (r) => { const v = Array.from({ length: 128 }, rnd), n = Math.hypot(...v); return v.map(x => x / n * r); };
  const near = (c, r) => { const u = unit(r); return c.map((x, i) => Math.round((x + u[i]) * 1e4) / 1e4); };
  const M = __photoMeta, known = Array.from({ length: 120 }, () => unit(0.6)), other = Array.from({ length: 300 }, () => unit(0.6));
  known.forEach((c, i) => { M.lib().faces['Personne ' + i] = { t: 1000 + i, d: Array.from({ length: 30 }, () => near(c, 0.3)) }; });
  for (let i = 0; i < 3000; i++) M.lib().nofaces[`IMG_${String(i * 3).padStart(5, '0')}.jpg#0.900,0.900`] = { t: 1000 + i };
  M.libPut('tags', 'Divers');
  const db = await new Promise((r, j) => { const q = indexedDB.open('photos-meta-faces'); q.onsuccess = () => r(q.result); q.onerror = j;
    q.onupgradeneeded = () => ['st', 'scan', 'crop'].forEach(s => q.result.createObjectStore(s)); });
  const cv = document.createElement('canvas'); cv.width = cv.height = 80; const g = cv.getContext('2d');
  const pad = 'A'.repeat(2400); let n = 0, id = 0;
  while (n < F) {
    const tx = db.transaction(['st', 'scan'], 'readwrite');
    for (let k = 0; k < 500 && n < F; k++) {
      id++; const f = [];
      for (let j = 0; j < 1 + id % 2 && n < F; j++, n++) {
        const w = n % 10, c = w < 2 ? known[n % 120] : w < 6 ? other[n % 300] : null;
        g.fillStyle = `hsl(${n % 360} 60% 50%)`; g.fillRect(0, 0, 80, 80);
        f.push({ x: 0.1 + j * 0.3, y: 0.1, w: 0.1, h: 0.1, desc: Float32Array.from(c ? near(c, 0.33) : unit(0.9)), thumb: (n < 400 ? cv.toDataURL('image/jpeg') : 'data:image/jpeg;base64,' + pad + n) });
      }
      tx.objectStore('st').put(`2000000:${1700000000 + id - 1}000`, 'm:' + id); tx.objectStore('scan').put({ t: 1, full: 1, f }, 'm:' + id);
    }
    await new Promise((r, j) => { tx.oncomplete = r; tx.onerror = j; });
  }
  const tx = db.transaction(['st', 'scan'], 'readwrite'); for (let i = id + 1; i <= 30000; i++) { tx.objectStore('st').put(`2000000:${1700000000 + i - 1}000`, 'm:' + i); tx.objectStore('scan').put({ t: 1, full: 1, f: [] }, 'm:' + i); }
  await new Promise(r => { tx.oncomplete = r; }); db.close(); return n;
}"""
WATCH = "() => { window.__long = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.__long.push(Math.round(e.duration)))).observe({ type: 'longtask' }); }"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True,
            user_agent='Mozilla/5.0 (Linux; Android 16; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36 PhotosMetaApk/1.0.0')
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        await ctx.route('**/fs/thumb*', lambda r: r.fulfill(status=200, content_type='image/gif', body=b'GIF89a\x01\x00\x01\x00\x00\x00\x00;'))
        pg = await ctx.new_page(); errs = []; res = {}
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def start(cpu=CPU):
            await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.phone && __photoMeta.state.items.length === {N} && document.querySelector("#grid .card")', timeout=120000)
            await pg.wait_for_timeout(800); await pg.evaluate(WATCH)
            await (await ctx.new_cdp_session(pg)).send('Emulation.setCPUThrottlingRate', {'rate': cpu})
        async def open_(label):
            res[label] = await pg.evaluate("""async () => { const t = performance.now(); __photoMeta.openPeople('todo');
              while (!document.querySelector('#facesdlg .card')) await new Promise(r => setTimeout(r, 20));
              await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return Math.round(performance.now() - t); }""")
            print(label, res[label])
            await pg.wait_for_function("[...document.querySelectorAll('#facesdlg .card img')].slice(0, 6).every(i => i.src)")
        async def name(label, k, who):
            res[label] = await pg.evaluate("""async ([k, who]) => { document.querySelectorAll('#facesdlg .card .chk')[k].click();
              document.querySelector('.ufbar input').value = who; const t = performance.now(); document.querySelector('.ufbar [data-k=name]').click();
              await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return Math.round(performance.now() - t); }""", [k, who])
            await pg.evaluate("window.__long = []"); await pg.wait_for_timeout(4000)
            res[label + ', afterwards'] = max(await pg.evaluate("window.__long") or [0]); print(label, res[label], res[label + ', afterwards'])
        await start(1); print('started'); assert await pg.evaluate(FILL, F) == F; print('filled'); await pg.wait_for_timeout(1500)
        await start(); await open_('first opening (older format)')
        head = await pg.inner_text('#facesdlg .appbar .stat'); print(head)
        await pg.screenshot(path='tests/output/faceperf.png')
        await pg.evaluate("__photoMeta.back()"); await open_('again, same session')
        await name('name a face', 2, 'Personne 3'); await name('name another', 5, 'Nouvelle')
        await pg.wait_for_timeout(75000 if CHECK else 1000)
        await start(); await open_('opening after a restart')
        # Named, not saved: they are to identify again; the learned faces remain
        await name('name after a restart', 1, 'Personne 7')
        # What was kept from the last session gives the same proposals as comparing everything again
        assert await pg.evaluate("""() => { const M = __photoMeta, all = () => M.unknownFaces().map(f => f.id + f.sugg + f.sure).join(), a = all();
          for (const it of M.state.items) for (const f of it.faceScan || []) f.near = f.gen = f.sg = f.sgv = undefined; return a === all(); }""")
        old = await pg.evaluate("""async () => { const db = await new Promise(r => { const q = indexedDB.open('photos-meta-faces'); q.onsuccess = () => r(q.result); });
          return new Promise(r => { const q = db.transaction('scan').objectStore('scan').getAll(); q.onsuccess = () => r(q.result.filter(v => v.f.some(f => f.thumb)).length); }); }""")
        print('older records left', old); assert not CHECK or not old
        # Left alone, the app gets the faces ready: Personnes opens at once
        await start(); await pg.wait_for_timeout(25000); await open_('opening, app started for a while')
        # All the faces grouped (as at night, by another page), taken by the page already open, kept after a restart
        night = await ctx.new_page(); night.on('pageerror', lambda e: errs.append(str(e)))
        await night.goto(URL + '?nuit=1&quoi=faces&fin=' + str(int(__import__('time').time() * 1000) + 400000))
        await night.wait_for_function('window.__mockNight', timeout=400000); n = await night.evaluate("[window.__mockNight, __photoMeta.like().full, __photoMeta.facePending().then(l => l.length)][1]"); await night.close()
        print('night: all grouped', n); assert n
        GROUPS = "(() => { const g = __photoMeta.facesModel().groups; return { n: g.length, all: g.reduce((a, x) => a + x.items.length, 0), first: g[0].items.length, rest: g.some(x => x.key === 'rest'), solo: (g.find(x => x.key === 'g0') || { items: [] }).items.length, mixed: g.filter(x => x.key !== 'g0' && x.key !== 'rest' && new Set(x.items.map(f => { const k = f.it.mid - 1, n = k + Math.ceil(k / 2) + f.i, w = n % 10; return w < 2 ? 'k' + n % 120 : w < 6 ? 'o' + n % 300 : 'x' + n; })).size > 1).length }; })()"
        await pg.evaluate("__photoMeta.back()"); await open_('opening after the night, page left open'); g = await pg.evaluate(GROUPS); print(g)
        assert g['all'] > F - 10 and not g['rest'] and g['first'] >= 30 and not g['mixed'], g
        await name('name a face, all grouped', 3, 'Personne 9')
        await start(); await open_('opening after a restart, all grouped'); g2 = await pg.evaluate(GROUPS); print(g2)
        assert g2['n'] == g['n'] and not g2['rest'], g2
        await pg.screenshot(path='tests/output/faceperf_all.png')
        for k, v in res.items(): print(f'{v:6d} ms  {k}')
        assert not errs, errs
        await b.close()
        if CHECK:
            slow = {k: v for k, v in res.items() if v > (8000 if 'restart' in k else 3500) and 'first' not in k}
            assert not slow, slow
        print('t_faceperf OK')
asyncio.run(main())
