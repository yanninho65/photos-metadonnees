"""Night check of the files in the Android app (page ?nuit=1, mock bridge): done after the faces, kept on the device,
found again by « Vérifier » without another check, done again for a file that changed; computer: results kept after a reload."""
import asyncio, json, os, time
from playwright.async_api import async_playwright
NAMES = ['PHOTO_0003.jpg', 'MOTION_0006.jpg', 'IMG_0001.heic', 'cut.jpg']
d = open('tests/fixtures/PHOTO_0003.jpg', 'rb').read(); open('tests/fixtures/cut.jpg', 'wb').write(d[:-300])
APK = 'http://localhost:8765/apk.html'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-gpu'])
        def index(m0): return 'window.__mockIndex = ' + json.dumps({'rows': [[i + 1, 'mock:DCIM/Camera/' + n, 'DCIM/Camera/', n, 'image/heic' if n.endswith('heic') else 'image/jpeg', os.path.getsize('tests/fixtures/' + n), 1766000000 + (m0 if i == 0 else 0), 0, 0, 0, 0, i + 1, {}] for i, n in enumerate(NAMES)], 'gone': [], 'excl': [], 'seq': len(NAMES)}) + ';'
        files = """(async () => { if (!location.href.startsWith('http')) return; const names = %s; while (!window.__mockFs) await new Promise(r => setTimeout(r, 10));
          for (const n of names) __mockFs.set('DCIM/Camera/' + n, { data: new Uint8Array(await (await fetch('fixtures/' + n)).arrayBuffer()), mtime: 1766000000000 }); window.__mockFiles = true; })();""" % json.dumps(NAMES)
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}); errs = []
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=index(0)); await ctx.add_init_script(script=files)
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(APK); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.setItem('pm.faceAuto', '0'); localStorage.setItem('pm.checkAuto', '1')")
        async def night(ms):
            await pg.goto(f'{APK}?nuit=1&fin={int(time.time() * 1000) + ms}'); await pg.wait_for_function('window.__mockNight', timeout=200000)
            return await pg.evaluate('window.__mockNight')
        r = await night(30000); print('no time left', r); assert r['c'] == 0 and r['more'], r
        r = await night(600000); print('night', r); assert r['c'] == 4 and not r['more'] and r['why'] == 'ok', r
        r = await night(600000); print('next night', r); assert r['c'] == 0 and not r['more'], r
        await pg.goto(APK); await pg.wait_for_function('__photoMeta.state.phone && __photoMeta.state.items.length === 4', timeout=30000)
        await pg.evaluate('__photoMeta.openCheck()'); await pg.wait_for_selector('#checkdlg [data-k="cut"]', timeout=30000)
        assert not await pg.query_selector('#btn-ckfiles')
        await ctx.add_init_script(script=index(50)) # first file changed since
        r = await night(600000); print('one changed', r); assert r['c'] == 1, r
        # Computer
        ctx = await b.new_context(); pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        load = """async (names) => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('ckn', { create: true });
          for (const n of names) { try { await d.getFileHandle(n); } catch { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(await (await fetch('fixtures/' + n)).arrayBuffer()); await w.close(); } }
          await __photoMeta.loadFolder(d); await __photoMeta.openCheck(); }"""
        for turn in (0, 1):
            await pg.goto('http://localhost:8765/Photos-metadonnees.html'); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(load, NAMES)
            btn = await pg.query_selector('#btn-ckfiles'); assert bool(btn) == (turn == 0), turn
            if btn: await btn.click(); await pg.wait_for_function("!document.querySelector('#ckrun') && !document.querySelector('#btn-ckfiles')", timeout=60000)
            assert await pg.query_selector('#checkdlg [data-k="cut"]')
        assert not errs, errs
        await b.close(); os.remove('tests/fixtures/cut.jpg'); print('OK')
asyncio.run(main())
