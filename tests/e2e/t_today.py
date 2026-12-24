"""Filter « Ce jour-là »: today's day and month, any year; saved filters follow the date. Usage: python3 tests/e2e/t_today.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
D = ['2019:12:24', '2022:12:24', '2022:12:25', '2020:11:24', None]
rows = [[i + 1, f'mock:DCIM/P{i}.jpg', 'DCIM/', f'P{i}.jpg', 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i + 1, {'ExifIFD:DateTimeOriginal': d + ' 10:00:00'} if d else {}] for i, d in enumerate(D)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': 5}) + ';')
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.clock.set_fixed_time('2026-12-24T15:00:00Z')
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta && __photoMeta.state.items.length === 5')
        vis = lambda: pg.evaluate("__photoMeta.visibleItems().map(i => i.name).sort().join()")
        await pg.evaluate('__photoMeta.openFilters()'); C = '#facet-day .fchip'; await pg.wait_for_selector(C, state='attached')
        print(await pg.inner_text(C)); assert '24 décembre' in await pg.inner_text(C)
        await pg.locator(C).scroll_into_view_if_needed(); await pg.click(C); assert await vis() == 'P0.jpg,P1.jpg'
        await pg.locator(C).scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/today.png')
        await pg.evaluate("__photoMeta.saveFilter('Souvenirs')")
        assert await pg.evaluate("(() => { const h = __photoMeta.lib().filters.Souvenirs.f.has; return [h.today, h.day, h.month]; })()") == [1, 0, 0]
        # the next day: followed, and so does the saved filter
        await pg.clock.set_fixed_time('2026-12-25T15:00:00Z'); await pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); assert await vis() == 'P2.jpg'
        await pg.evaluate("__photoMeta.setFacet({ has: null })"); assert await vis() != 'P2.jpg'
        await pg.evaluate("__photoMeta.applySavedFilter('Souvenirs')"); assert await vis() == 'P2.jpg'
        # another day chosen: no longer today
        await pg.evaluate("__photoMeta.setFacet({ has: { month: 11, day: 24 } })"); assert await vis() == 'P3.jpg' and not await pg.evaluate('__photoMeta.facet.has.today')
        assert not errs, errs; print('OK t_today'); await b.close()
asyncio.run(main())
