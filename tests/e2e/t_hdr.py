"""Large view in the app: a photo with HDR is drawn by the phone under the page (hdrPlace), exactly where its picture stands, also
zoomed and swiped; the photos around are read ahead and shown without going back to the page's picture; the page is opaque everywhere else, for other photos, out of the large view and in the edit view."""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
APK = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
SRC = ['PHOTO_0003.jpg', 'MOTION_0006.jpg', 'PXL_0007.MP.jpg']
IDX = 'window.__mockIndex = ' + json.dumps({'rows': [[i + 1, 'mock:DCIM/Camera/' + n, 'DCIM/Camera/', n, 'image/jpeg', os.path.getsize('tests/fixtures/' + n), 1766000000 - i, 0, 0, 0, 0, i + 1, {}] for i, n in enumerate(SRC)], 'gone': [], 'excl': [], 'seq': 3}) + ';'
FILES = """(async () => { if (!location.href.startsWith('http')) return; while (!window.__mockFs) await new Promise(r => setTimeout(r, 10));
  for (const n of %s) __mockFs.set('DCIM/Camera/' + n, { data: new Uint8Array(await (await fetch('fixtures/' + n)).arrayBuffer()), mtime: 1766000000000 }); window.__mockFiles = true; })();""" % json.dumps(SRC)
SAME = """() => { const k = devicePixelRatio, b = document.querySelector('#viewer .fwrap img').getBoundingClientRect(), l = __mockPlaces.at(-1).pic;
  return [b.left, b.top, b.right, b.bottom].every((v, i) => Math.abs(v * k - l[i]) < 1); }"""
on = "document.documentElement.classList.contains('hdr')"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-gpu']); errs = []
        for w, hgt in ((412, 900), (1000, 800)):
            async def page(extra):
                ctx = await b.new_context(viewport={'width': w, 'height': hgt}, device_scale_factor=2.5, has_touch=True)
                await ctx.add_init_script(path='tests/e2e/mock_native.js')
                for s in (IDX, FILES, extra): await ctx.add_init_script(script=s)
                pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
                await pg.goto(APK); await pg.wait_for_function('window.__mockFiles && window.__photoMeta && __photoMeta.state.items.length === 3', timeout=30000)
                return pg
            show = "n => { const P = __photoMeta, i = P.state.items.find(x => x.name === n); P.state.selected.clear(); P.state.selected.add(i.id); P.state.anchor = i.id; P.setView('grid'); P.setView('big'); }"
            pg = await page("window.__mockNative = { hdr: true }; window.__mockHdr = ['PHOTO_0003.jpg', 'MOTION_0006.jpg'];")
            await pg.evaluate(show, SRC[0]); await pg.wait_for_function(on); assert await pg.evaluate(SAME)
            assert await pg.evaluate("[document.body, document.querySelector('#viewer'), document.querySelector('.stage'), document.querySelector('#left'), document.querySelector('main')].every(e => getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)')")
            assert await pg.evaluate("__mockPlaces.at(-1).paper.join()") == '243,243,245'
            await pg.evaluate("document.querySelector('[data-theme=dark]').click()"); assert await pg.evaluate("__mockPlaces.at(-1).paper.join()") == '0,0,0'
            await pg.wait_for_timeout(300); await pg.screenshot(path=f'tests/output/hdr_{w}.png')
            # Read ahead: the next photo is shown at once, never through the page's own picture
            await pg.wait_for_function("__mockHdrAsks.length === 3"); assert await pg.evaluate("__photoMeta.state.items.every(i => !i.bigUrl)") or w > 600
            r = await pg.evaluate('''async () => { const seen = [], k = async (key) => { document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); await null; await null; seen.push(document.documentElement.classList.contains('hdr'), __mockPlaces.at(-1).key); };
              const a = __mockPlaces.at(-1).key; await k('ArrowRight'); await new Promise(r => setTimeout(r, 200)); await k('ArrowLeft'); return [a, ...seen]; }'''); print(w, r)
            assert r[1] and r[3] and r[2] != r[0] and r[4] == r[0], r
            assert not await pg.evaluate("__mockHdrAsks.some(a => a[1])")
            # Zoom, then drag sideways: followed
            box = await pg.locator('#viewer .stage').bounding_box(); cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
            n = await pg.evaluate('__mockPlaces.length')
            await pg.mouse.dblclick(cx, cy); await pg.wait_for_timeout(100); assert await pg.evaluate('__mockPlaces.length') > n and await pg.evaluate(SAME) and await pg.evaluate("__mockHdrAsks.filter(a => a[1]).length") == 1 # whole picture
            await pg.mouse.move(cx, cy); await pg.mouse.down(); await pg.mouse.move(cx + 60, cy + 30, steps=4); await pg.wait_for_timeout(60); assert await pg.evaluate(SAME); await pg.mouse.up()
            await pg.mouse.dblclick(cx, cy); await pg.mouse.move(cx, cy); await pg.mouse.down(); await pg.mouse.move(cx + 30, cy, steps=4); await pg.wait_for_timeout(60); assert await pg.evaluate(SAME)
            await pg.mouse.up(); await pg.wait_for_timeout(60); assert await pg.evaluate(SAME)
            if w < 600: # edit view: the photo is hidden, the page opaque
                await pg.evaluate("document.body.classList.add('m-edit')"); await pg.wait_for_function('!' + on)
                await pg.evaluate("document.body.classList.remove('m-edit')"); await pg.wait_for_function(on)
            await pg.evaluate(show, SRC[2]); await pg.wait_for_timeout(500); assert not await pg.evaluate(on) # unreadable for the phone: the page's picture
            assert await pg.evaluate("document.querySelector('#viewer .fwrap img').src.startsWith('blob:')")
            await pg.evaluate(show, SRC[0]); await pg.wait_for_function(on)
            await pg.evaluate("__photoMeta.setView('grid')"); assert not await pg.evaluate(on) and await pg.evaluate('__mockHdrHides') >= 1
            pg = await page("window.__mockNative = {}; window.__mockHdr = ['PHOTO_0003.jpg'];") # older app
            await pg.evaluate(show, SRC[0]); await pg.wait_for_timeout(400); assert not await pg.evaluate(on) and not await pg.evaluate('window.__mockPlaces')
        assert not errs, errs; await b.close()
    print('OK hdr')
asyncio.run(main())
