"""Night preparation of the duplicates (page ?nuit=1, mock bridge): fingerprints and copies kept on the device, nothing
done again the next night, and « Doublons » finds them in the morning without reading a single file.
Usage: python3 tests/e2e/t_dupnight.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys, time
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright
APK = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
SRC = {'a.jpg': 'PHOTO_0003.jpg', 'b.jpg': 'PHOTO_0003.jpg', 'c.jpg': 'faces/sample1.jpg', 'bad.jpg': None}
data = {n: open('tests/fixtures/' + f, 'rb').read() if f else b'not a picture' for n, f in SRC.items()}
rows = [[i + 1, 'mock:DCIM/Camera/' + n, 'DCIM/Camera/', n, 'image/jpeg', len(data[n]), 1766000000 + i, 0, 0, 0, 0, i + 1, {}] for i, n in enumerate(SRC)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []
        ctx = await b.new_context(viewport={'width': 412, 'height': 900})
        await ctx.add_init_script(path='tests/e2e/mock_native.js')
        await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';')
        async def serve(r):
            q = urlparse(r.request.url); n = parse_qs(q.query)['u'][0].split('/')[-1]
            if n == 'bad.jpg': return await r.fulfill(status=500, body='')
            await r.fulfill(status=200, content_type='image/jpeg', body=data[n])
        await ctx.route('**/fs/thumb*', serve)
        # Files read (/fs/read) are answered by the mock itself: given to it, and counted by its fetch
        await ctx.add_init_script(script='''(async () => { if (!location.href.startsWith('http')) return; while (!window.__mockFs) await new Promise(r => setTimeout(r, 5)); window.__reads = 0;
          const src = %s; for (const n in src) __mockFs.set('DCIM/Camera/' + n, { get data() { window.__reads++; return this.d; }, d: src[n] ? new Uint8Array(await (await fetch('fixtures/' + src[n])).arrayBuffer()) : new Uint8Array(20), mtime: 1766000000000 }); window.__mockFiles = true; })();''' % json.dumps(SRC))
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(APK); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.setItem('pm.faceAuto', '0'); localStorage.setItem('pm.checkAuto', '0'); localStorage.setItem('pm.dupAuto', '1')")
        async def night(ms):
            await pg.goto(f'{APK}?nuit=1&fin={int(time.time() * 1000) + ms}'); await pg.wait_for_function('window.__mockNight', timeout=100000)
            return await pg.evaluate('window.__mockNight')
        r = await night(30000); print('no time', r); assert r['d'] == 0 and r['more'], r
        r = await night(600000); print('night', r); assert r['d'] == 3 and not r['more'] and r['why'] == 'ok', r
        assert await pg.evaluate("localStorage.getItem('pm.dupReady')") == '1'
        r = await night(600000); print('next night', r); assert r['d'] == 0 and not r['more'], r
        await pg.goto(APK); await pg.wait_for_function('__photoMeta.state.phone && __photoMeta.state.items.length === 4', timeout=30000)
        await pg.wait_for_timeout(1500); await pg.evaluate("__photoMeta.state.items.find(i => i.name === 'bad.jpg').meta = null; window.__reads = 0")
        await pg.evaluate("__photoMeta.openDups()"); await pg.click('#dupdlg .frow button:has-text("Chercher")')
        await pg.wait_for_function("__photoMeta.dup.pairs && !__photoMeta.dup.run", timeout=30000)
        g = await pg.evaluate("__photoMeta.dup.groups.map(g => [g.items.map(i => i.name).sort(), [...g.of.values()]])"); reads = await pg.evaluate('window.__reads'); print(g, reads)
        assert g == [[['a.jpg', 'b.jpg'], [1.01]]] and not reads, (g, reads)
        # Setting
        await pg.evaluate("document.querySelector('#dupdlg').close(); document.querySelector('#btn-more').click()")
        # what is left, launched from there
        D = '#phone-todo > [data-k="dups"]'; await pg.evaluate("__photoMeta.state.items.find(i => i.name === 'bad.jpg').meta = {}; __photoMeta.phone.pulling = false"); await pg.keyboard.press('Escape'); await pg.evaluate("document.querySelector('#btn-more').click()")
        await pg.wait_for_selector(D + ':has-text("1 photo")'); await pg.screenshot(path='tests/output/dupnight_settings.png')
        await pg.evaluate("window.fetch = ((f) => async (u, o) => String(u).includes('bad.jpg') ? f('fixtures/PHOTO_0003.jpg') : f(u, o))(window.fetch)")
        await pg.click(D + ' [data-k="go"]'); await pg.wait_for_selector(D + ':has-text("0 photo")', timeout=30000)
        await pg.click('#btn-night'); await pg.wait_for_selector('#nightdlg:has-text("Préparation des doublons")')
        assert not errs, errs; await b.close(); print('OK')
asyncio.run(main())
