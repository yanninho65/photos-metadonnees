"""Large view: button that plays a motion photo (Samsung and Google JPEG, HEIC) over the picture, then the photo comes back; stops
on a second press, on the next photo and out of the view; no button on other photos."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['PHOTO_0003.jpg', 'MOTION_0006.jpg', 'PXL_0007.MP.jpg', 'MOTION_0008.heic']
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required']); errs = []
        for w in (411, 1400):
            pg = await b.new_page(viewport={'width': w, 'height': 855}); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
            await pg.evaluate("""async (names) => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('mplay', { create: true });
              for (const n of names) { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(await (await fetch('fixtures/' + n)).arrayBuffer()); await w.close(); } await __photoMeta.loadFolder(d); }""", NAMES)
            await pg.wait_for_function("__photoMeta.state.items.length === 4 && __photoMeta.state.items.every(i => i.meta)", timeout=90000)
            show = "n => { const P = __photoMeta, i = P.state.items.find(x => x.name === n); P.setView('grid'); P.state.selected.clear(); P.state.selected.add(i.id); P.state.anchor = i.id; P.setView('big'); }"
            btn, vid = '.vacts [data-k=motion]', '#viewer .motionv'
            await pg.evaluate(show, NAMES[0]); assert await pg.is_hidden(btn)
            for n in NAMES[1:]:
                await pg.evaluate(show, n); await pg.wait_for_timeout(800); await pg.click(btn); await pg.wait_for_function("(() => { const v = document.querySelector('#viewer .motionv'); return v && v.currentTime > 0; })()", timeout=15000)
                if n == NAMES[1]: await pg.screenshot(path=f'tests/output/motion_{w}.png')
                await pg.wait_for_selector(vid, state='detached', timeout=15000); assert not await pg.evaluate("document.querySelector('.vacts [data-k=motion]').classList.contains('on')"); print(w, n, 'played')
            await pg.evaluate("Object.defineProperty(HTMLMediaElement.prototype, 'loop', { get: () => true }); const p = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { this.setAttribute('loop', ''); return p.call(this); }")
            await pg.click(btn); await pg.wait_for_selector(vid); await pg.click(btn); assert await pg.locator(vid).count() == 0
            await pg.click(btn); await pg.wait_for_selector(vid); await pg.evaluate(show, NAMES[1]); assert await pg.locator(vid).count() == 0; await pg.close()
        assert not errs, errs; await b.close()
    print('OK motionplay')
asyncio.run(main())
