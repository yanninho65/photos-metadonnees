"""Android app: one photo shared from the Gallery (or "Open with") at start-up is read and shown.
A single shared photo is selected before its metadata are read; drawing the panel then must not fail
(it used to throw on meta.gpsBlank and the reading never started: "Lecture des métadonnées…" forever)."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
PRE = """(() => { const load = (n) => { const x = new XMLHttpRequest(); x.open('GET', 'fixtures/' + n, false); x.overrideMimeType('text/plain; charset=x-user-defined'); x.send();
  const t = x.responseText, d = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) d[i] = t.charCodeAt(i) & 255; return d; };
  window.__mockFs.set('Share', { dir: true });
  window.__mockFs.set('Share/PHOTO_0003.jpg', { data: load('PHOTO_0003.jpg'), mtime: 1766000000000 });
  window.__mockShared = ['Share/PHOTO_0003.jpg']; })();"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, user_agent='Mozilla/5.0 (Linux; Android 16; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36 PhotosMetaApk/1.0.0')
        await ctx.add_init_script(path='tests/e2e/mock_native.js')
        await ctx.add_init_script(script=PRE)
        await ctx.route('https://*.tile.openstreetmap.org/**', lambda r: r.abort())
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL)
        await pg.wait_for_function("__photoMeta.state.items.length === 1 && __photoMeta.state.items[0].meta", timeout=90000)
        st = await pg.evaluate("document.querySelector('#status').textContent")
        print('status:', st); assert 'Lecture' not in st, st
        assert await pg.locator('#panel .warn:has-text("Lecture des métadonnées")').count() == 0
        cam = await pg.evaluate("__photoMeta.state.items[0].meta.camera")
        print('camera:', cam); assert cam
        assert not errs, errs
        print('t_apk_share OK')
        await b.close()

asyncio.run(main())
