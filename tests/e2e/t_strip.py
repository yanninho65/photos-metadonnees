"""Large view: name and rank alone at the top (no header), under the picture the strip of photos (tap, slide, wheel, 40,000 photos)
and the buttons of the view, nothing covered by the floating buttons; phone, tablet, computer."""
import asyncio, json, sys
from playwright.async_api import async_playwright
APK = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
N = 40000
IDX = "window.__mockIndex = { rows: Array.from({ length: %d }, (_, i) => [i + 1, 'mock:DCIM/Camera/p' + i + '.jpg', 'DCIM/Camera/', 'p' + i + '.jpg', 'image/jpeg', 1000, 1766000000 - i * 60, 0, 4000, 3000, 0, i + 1, {}]), gone: [], excl: [], seq: %d };" % (N, N)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-gpu']); errs = []
        import io; from PIL import Image
        o = io.BytesIO(); Image.effect_mandelbrot((300, 400), (-2, -1.5, 1, 1.5), 60).convert('RGB').save(o, 'JPEG'); jpg = o.getvalue()
        for w, hgt, touch in ((411, 855, True), (860, 900, True), (1400, 900, False)):
            ctx = await b.new_context(viewport={'width': w, 'height': hgt}, has_touch=touch, is_mobile=touch, device_scale_factor=2, color_scheme='dark')
            await ctx.add_init_script(path='tests/e2e/mock_native.js')
            await ctx.add_init_script(script=IDX); await ctx.add_init_script(script="window.__mockNative = {};")
            await ctx.route('**/fs/**', lambda r: r.fulfill(body=jpg, content_type='image/jpeg'))
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(APK); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {N}', timeout=60000)
            await pg.evaluate("(() => { const P = __photoMeta, i = P.visibleItems()[20000]; P.state.selected.add(i.id); P.state.anchor = i.id; P.setView('big'); })()")
            await pg.wait_for_selector('.vstrip button.on img'); await pg.wait_for_timeout(700)
            await pg.screenshot(path=f'tests/output/strip_{w}.png')
            rank = lambda: pg.evaluate("parseInt(document.querySelector('.vcount').textContent.replace(/\\s/g, ''))")
            mid = lambda: pg.evaluate("(() => { const s = document.querySelector('.vstrip').getBoundingClientRect(), b = document.querySelector('.vstrip .on').getBoundingClientRect(); return Math.abs((s.left + s.right - b.left - b.right) / 2); })()")
            assert await rank() == 20001 and await mid() < 2, (await rank(), await mid())
            assert await pg.is_hidden('#appbar') and await pg.locator('.vbar button').count() == 0 and await pg.locator('.vstrip button').count() < 60
            assert await pg.evaluate("""(() => { const r = (e) => e.getBoundingClientRect(), a = [...document.querySelectorAll('.vstrip, .vacts button')].map(r), o = [...document.querySelectorAll('#actions > *')].map(r).filter(x => x.height);
              return a.every(x => x.bottom <= innerHeight && o.every(y => x.bottom <= y.top || y.bottom <= x.top || x.right <= y.left || y.right <= x.left)) && r(document.querySelector('.stage')).bottom <= a[0].top + 1; })()"""), 'covered'
            await pg.click('.vstrip [data-i="20002"]'); await pg.wait_for_timeout(600); assert await rank() == 20003 and await mid() < 2
            t = await pg.evaluate("(() => { const t = performance.now(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); return performance.now() - t; })()")
            await pg.wait_for_timeout(600); r = await rank(); print(w, 'after key', r, round(t), 'ms'); assert await mid() < 2
            bx = await pg.locator('.vstrip').bounding_box(); x, y = bx['x'] + bx['width'] / 2, bx['y'] + 20
            if touch:
                c = await ctx.new_cdp_session(pg)
                await c.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
                for k in range(1, 16): await c.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x - 9 * k, 'y': y}]}); await pg.wait_for_timeout(16)
                await pg.wait_for_timeout(200); await c.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
            else: await pg.mouse.move(x, y); await pg.mouse.wheel(0, 120)
            await pg.wait_for_timeout(1000); q = await rank(); print('slid to', q); assert q in (r + 2, r + 3) and await mid() < 2
            # Infos under the name, chosen by the user, kept
            assert await pg.locator('.vinfo').count() == 0
            await pg.click('.vacts [data-k=info]'); await pg.click('#viewinfodlg [data-n="1"]'); await pg.click('#viewinfo-chips [data-k="Taille"]'); await pg.click('#viewinfo-chips [data-k="Dossier"]')
            v = await pg.inner_text('.vinfo'); print(v); assert 'DCIM/Camera' in v and '1 Ko' in v and '×' not in v # Taille = room taken, Dimensions apart
            await pg.click('#viewinfo-chips [data-k="Dimensions"]'); assert '4000 × 3000' in await pg.inner_text('.vinfo')
            await pg.wait_for_timeout(200); await pg.screenshot(path=f'tests/output/info_dlg_{w}.png'); await pg.evaluate("document.querySelector('#viewinfodlg').close()"); await pg.wait_for_timeout(200); await pg.screenshot(path=f'tests/output/info_{w}.png')
            assert await pg.evaluate("document.querySelector('.stage').getBoundingClientRect().top >= document.querySelector('.vinfo').getBoundingClientRect().bottom - 1")
            # Order (dragged), title, new line; kept in the library (online, phone's file)
            await pg.click('.vacts [data-k=info]'); row = lambda k: f'#viewinfodlg .orderrow[data-t="{k}"]'
            await pg.click(row('Taille') + ' [data-k=title]'); await pg.click(row('Dossier') + ' [data-k=line]')
            assert await pg.evaluate("[...document.querySelectorAll('.vinfo > div')].map(e => e.innerText)") == ['Taille : 1 Ko', 'DCIM/Camera4000 × 3000'], await pg.inner_text('.vinfo')
            for _ in range(2): await pg.focus(row('Dimensions') + ' .grip'); await pg.keyboard.press('ArrowUp')
            await pg.wait_for_timeout(200); await pg.screenshot(path=f'tests/output/info_order_{w}.png')
            assert await pg.evaluate("[...document.querySelectorAll('.vinfo > div')].map(e => e.innerText)") == ['4000 × 3000Taille : 1 Ko', 'DCIM/Camera'], await pg.inner_text('.vinfo')
            e = await pg.evaluate("__photoMeta.libForSync().autotags.infos"); assert e['on'] == 1 and [r['k'] for r in e['rows']][-3:] == ['Dimensions', 'Taille', 'Dossier'] and e['rows'][-2] == {'k': 'Taille', 't': 1}, e
            await pg.evaluate("document.querySelector('#viewinfodlg').close()")
            await pg.click('.vacts [data-k=info]'); await pg.click('#viewinfodlg [data-n="0"]'); assert await pg.locator('.vinfo').count() == 0; await pg.evaluate("document.querySelector('#viewinfodlg').close()")
            # Every window centred, on a phone on the whole width
            for op, sel in (("document.querySelector('.vacts [data-k=simple]').click()", '#simpledlg'), ("document.querySelector('.vacts [data-k=raw]').click()", '#rawdlg'), ("__photoMeta.openRowEdit([__photoMeta.state.items[0]], 'Renommer')", '#editdlg'), ("__photoMeta.openPending()", '#pendlg')):
                await pg.evaluate('{ ' + op + ' }'); await pg.wait_for_timeout(150)
                if not await pg.locator(sel).count(): print('not opened', sel); continue
                g = await pg.evaluate("s => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, innerWidth - b.right]; }", sel); print(w, sel, g)
                assert abs(g[0] - g[1]) < 1.5 and (w > 600 or g[0] < 1), (sel, g)
                await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            await pg.evaluate("__photoMeta.setView('grid')"); assert await pg.is_visible('#appbar'); await ctx.close()
        assert not errs, errs; await b.close()
    print('OK strip')
asyncio.run(main())
