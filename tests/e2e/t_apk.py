import asyncio, json
from playwright.async_api import async_playwright
import sys
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1400,'height':900}, user_agent='Mozilla/5.0 (Linux; Android 16; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36 PhotosMetaApk/1.0.0')
        await ctx.add_init_script(path='tests/e2e/mock_native.js')
        pg = await ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda d: (print('DIALOG:', d.message[:80]), asyncio.ensure_future(d.accept())))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
        print('apk', await pg.evaluate('JSON.stringify(window.PhotosMetaApk)'), 'install hidden', await pg.evaluate("document.querySelector('#btn-install')?.classList.contains('hidden')"))
        await pg.evaluate("""async () => { await __photoMeta.engines(); const fs = __mockFs;
          for (const n of ['PHOTO_0003.jpg','IMG_0001.heic','IMG_0002.heic']) fs.set('Camera/'+n, { data: new Uint8Array(await (await fetch('fixtures/'+n)).arrayBuffer()), mtime: 1766000000000 });
          fs.set('Camera', { dir: true }); }""")
        await pg.evaluate("document.querySelector('#opt-recursive') && (document.querySelector('#opt-recursive').checked = true)"); await pg.click('#btn-open');
        await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelector('#opt-recursive') && (document.querySelector('#opt-recursive').checked = true)")
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('photos')", timeout=60000)
        await pg.wait_for_timeout(3000)
        print('status', await pg.evaluate("document.querySelector('#status').textContent"))
        print('meta', await pg.evaluate("__photoMeta.state.items.map(i=>[i.rel,i.name,i.meta&&i.meta.gps,i.meta&&i.meta.gpsBlank])"))
        # edit title + rename D, save with backup
        await pg.evaluate("""() => { const {state,setEdit,afterEdit}=__photoMeta; for (const it of state.items) setEdit(it,'title','Test APK'); afterEdit(state.items); }""")
        await pg.evaluate("document.querySelector('#opt-backup') && (document.querySelector('#opt-backup').checked = true)")
        await pg.evaluate("__photoMeta.saveAll()"); await pg.wait_for_timeout(8000)
        print('status', await pg.evaluate("document.querySelector('#status').textContent"))
        files = await pg.evaluate("[...__mockFs.entries()].map(([k,v])=>[k, v.dir?'dir':v.data.length])")
        print(files)
        # read back D.heic title & GPS with ExifTool in page
        r = await pg.evaluate("""async () => { const d = __mockFs.get('Camera/IMG_0001.heic').data; const f = new File([d], 'IMG_0001.heic');
            const res = await __photoMeta.et().call({ type: 'read', files: [{ key: 1, ext: 'heic', file: f }] }).catch(e => 'ERR ' + e.message);
            const m = res[0].meta; return JSON.stringify(Object.fromEntries(Object.entries(m).filter(([k]) => /GPS|Title/.test(k)))); }""")
        print('readback', r)
        print('errs', errs[:3], 'log', (await pg.evaluate('__mockLog'))[:12])
        sizes = dict(files)
        assert all(sizes.get(f'Camera/_originaux/{n}', 0) > 400 for n in ['PHOTO_0003.jpg', 'IMG_0001.heic', 'IMG_0002.heic']), 'backups missing'
        assert '"XMP-dc:Title":"Test APK"' in r, 'title not written'
        assert not errs, errs
        print('t_apk OK')
        await b.close()
asyncio.run(main())
