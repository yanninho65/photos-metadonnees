"""Folder map with thousands of points (one canvas, manyPins()): points drawn, name under the mouse, click = photo selected, also after a zoom and a drag.
Usage: python3 tests/e2e/t_manypins.py http://localhost:8765/apk.html"""
import asyncio, sys
from playwright.async_api import async_playwright
import perfdata
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
AT = "(() => { const m = __photoMeta, f = m.fmap(), it = m.visibleItems().find(i => { const g = m.cur(i, 'gps'); return g && Math.abs(g.lat - 48.88) < .01 && Math.abs(g.lon - 2.37) < .012; }), g = m.cur(it, 'gps'), c = f.latLngToContainerPoint([g.lat, g.lon]), r = f.getContainer().getBoundingClientRect(); return [r.left + c.x, r.top + c.y, `${g.lat},${g.lon}`]; })()"
SEL = "(() => { const m = __photoMeta; return [...m.state.selected].map(i => { const it = m.state.byId.get(i), g = m.cur(it, 'gps'); return [it.name, `${g.lat},${g.lon}`]; }); })()"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1200, 'height': 800}, user_agent=perfdata.UA)
        pg = await perfdata.phone(ctx, URL, 6000, 0); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.evaluate("__photoMeta.setView('map')"); await pg.wait_for_timeout(800)
        await pg.evaluate("__photoMeta.fmap().setView([48.88, 2.37], 12, { animate: false }), 0"); await pg.wait_for_timeout(400)
        for step in ('first', 'zoomed', 'dragged'):
            if step == 'zoomed': await pg.evaluate("__photoMeta.fmap().zoomIn(), 0"); await pg.wait_for_timeout(900)
            if step == 'dragged': await pg.mouse.move(400, 300); await pg.mouse.down(); await pg.mouse.move(460, 330, steps=5); await pg.mouse.up(); await pg.wait_for_timeout(900)
            x, y, at = await pg.evaluate(AT)
            ink = await pg.evaluate("([x, y]) => { const c = document.querySelector('#fmap .leaflet-overlay-pane canvas'), r = c.getBoundingClientRect(), k = c.width / r.width; return [...c.getContext('2d').getImageData((x - r.left) * k, (y - r.top) * k, 1, 1).data]; }", [x, y])
            assert ink[3] > 100, (step, 'nothing drawn there', ink)
            await pg.mouse.move(x, y); await pg.wait_for_timeout(250); tip = await pg.evaluate("document.querySelector('#fmap .leaflet-tooltip')?.innerText")
            await pg.mouse.click(x, y); await pg.wait_for_timeout(400); s = await pg.evaluate(SEL)
            assert len(s) == 1 and s[0][1] == at and tip and s[0][0] in tip, (step, at, tip, s)
            await pg.mouse.move(5, 5); await pg.wait_for_timeout(500); assert await pg.locator('#fmap .leaflet-tooltip').count() == 0, step
        assert not errs, errs; print('OK'); await b.close()
asyncio.run(main())
