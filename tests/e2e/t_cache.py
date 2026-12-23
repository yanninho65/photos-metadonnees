# Metadata cache of folders (IndexedDB): a folder opened again is read with ExifTool only for the files changed since.
# Uses the Android folder mock (mock_native.js, no phone index). Usage: python3 tests/e2e/t_cache.py http://localhost:8765/apk.html
import asyncio, sys
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1400, 'height': 900})
        await ctx.add_init_script(path='tests/e2e/mock_native.js')
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await auto_ask(pg)
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async () => { await __photoMeta.engines(); const fs = __mockFs;
          for (const n of ['PHOTO_0003.jpg', 'IMG_0001.heic', 'IMG_0002.heic', 'VID_0001.mp4']) fs.set(n, { data: new Uint8Array(await (await fetch('fixtures/' + n)).arrayBuffer()), mtime: 1766000000000 });
          const et = __photoMeta.et(), call = et.call.bind(et); window.__reads = 0;
          et.call = (m) => { if (m.type === 'read') window.__reads += m.files.length; return call(m); }; }""")
        snap = "JSON.stringify(__photoMeta.state.items.map(i => [i.name, i.meta && i.meta.date, i.meta && i.meta.camera, i.meta && i.meta.offset]).sort())"
        async def open_folder():
            await pg.evaluate("window.__photoMeta.state.items.length = 0")
            await pg.click('#btn-open')
            await pg.wait_for_function("__photoMeta.state.items.length === 4 && __photoMeta.state.items.every(i => i.meta) && !__photoMeta.state.loading", timeout=60000)
            await pg.wait_for_timeout(500)
        await open_folder(); first = await pg.evaluate(snap); r1 = await pg.evaluate('__reads')
        await open_folder(); second = await pg.evaluate(snap); r2 = await pg.evaluate('__reads')
        print('reads', r1, r2 - r1); assert r1 == 4 and r2 == r1, (r1, r2)
        assert first == second, (first, second)
        # One file changed: only it is read again
        await pg.evaluate("__mockFs.get('IMG_0002.heic').mtime = 1766000099000")
        await open_folder(); r3 = await pg.evaluate('__reads')
        print('after change', r3 - r2); assert r3 - r2 == 1
        print('errs', errs); assert not errs
        print('t_cache OK')
        await b.close()
asyncio.run(main())
