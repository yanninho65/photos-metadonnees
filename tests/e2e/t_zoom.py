"""Large view (phone): pinch, double tap and drag of the picture; swipe to the next photo only when it is whole; a new photo is whole again.
Usage: python3 tests/e2e/t_zoom.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
rows = [[i + 1, f'mock:DCIM/Camera/{i}.jpg', 'DCIM/Camera/', f'{i}.jpg', 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i + 1, {'ExifIFD:DateTimeOriginal': f'2026:01:0{i + 1} 10:00:00', 'XMP-mwg-rs:RegionInfo': {'RegionList': [{'Name': 'Marie', 'Type': 'Face', 'Area': {'X': .5, 'Y': .5, 'W': .2, 'H': .2, 'Unit': 'normalized'}}]}}] for i in range(3)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []; M = '__photoMeta'
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': 3}) + ';')
        await ctx.add_init_script(script="(async () => { if (!location.href.startsWith('http')) return; while (!window.__mockFs) await new Promise(r => setTimeout(r, 5)); const d = new Uint8Array(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer()); for (let i = 0; i < 3; i++) __mockFs.set(`DCIM/Camera/${i}.jpg`, { data: d.slice(), mtime: 1766000000000 }); window.__f = 1; })();")
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.__f && window.{M} && {M}.state.items.length === 3')
        cdp = await ctx.new_cdp_session(pg)
        async def touch(*path): # path: list of touch points at each step
            for i, pts in enumerate(path): await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart' if not i else 'touchMove', 'touchPoints': [{'x': x, 'y': y, 'id': k} for k, (x, y) in enumerate(pts)]})
            await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); await pg.wait_for_timeout(150)
        z = lambda: pg.evaluate("(() => { const e = document.querySelector('#viewer .zin'), m = new DOMMatrix(getComputedStyle(e).transform); return [m.a, m.e, m.f]; })()"); name = lambda: pg.inner_text('#viewer .vname')
        await pg.evaluate(f"(() => {{ const m = {M}; m.state.selected.add(m.state.items.find(i => i.name === '1.jpg').id); m.setView('big'); }})()"); await pg.wait_for_selector('#viewer .fwrap img'); await pg.wait_for_timeout(600)
        assert (await z())[0] == 1
        await touch(*[[(200 - d, 450), (200 + d, 450)] for d in range(40, 130, 10)]); a = await z(); print('pinch', a); assert a[0] > 2 and await name() == '1.jpg'
        await pg.screenshot(path='tests/output/zoom.png')
        await touch(*[[(250 - d, 450)] for d in range(0, 120, 15)]); c = await z(); print('drag', c); assert c[0] == a[0] and c[1] < a[1] - 50 and await name() == '1.jpg'
        await pg.evaluate(f'{M}.renderPanel()'); assert (await z())[0] == a[0]
        await pg.evaluate("document.querySelector('#viewer .stage').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 200, clientY: 450 }))"); assert (await z())[0] == 1
        await touch(*[[(300 - d, 450)] for d in range(0, 160, 15)]); n = await name(); print('swipe', n); assert n != '1.jpg' and (await z())[0] == 1
        await pg.evaluate("document.querySelector('#viewer .stage').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 200, clientY: 450 }))"); assert (await z())[0] == 3
        await pg.dispatch_event('#viewer .navbtn:not([disabled])', 'click'); assert (await z())[0] == 1
        assert not errs, errs; await b.close(); print('OK zoom')
asyncio.run(main())
