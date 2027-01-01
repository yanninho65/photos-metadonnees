"""« Noms du GPS » on several photos: one place → the fields, no question; several places or photos without a position → a window says where
they differ: names for the photos of a place, for all, or each its own; positions never changed; what was typed is kept.
Usage: python3 tests/e2e/t_gpsmany.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M = '__photoMeta'; rows = []
def add(name, lat=None, lon=None):
    i = len(rows) + 1; m = {'IFD0:Model': 'Galaxy S26', 'ExifIFD:DateTimeOriginal': f'2026:03:0{i} 10:00:00'}
    if lat is not None: m.update({'GPS:GPSLatitude': abs(lat), 'GPS:GPSLatitudeRef': 'N' if lat > 0 else 'S', 'GPS:GPSLongitude': abs(lon), 'GPS:GPSLongitudeRef': 'E' if lon > 0 else 'W'})
    rows.append([i, 'mock:DCIM/Camera/' + name, 'DCIM/Camera/', name, 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, m])
add('a.jpg', 38.8881, -77.0199); add('b.jpg', 38.8879, -77.0203); add('c.jpg', 38.8883, -77.0197); add('l.jpg', 38.72, -9.14); add('n.jpg'); add('o.jpg')
S, D = '#panel section[data-title="Localisation"]', '#gpsplacesdlg'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for phone in (True, False):
            ctx = await b.new_context(**({'viewport': {'width': 384, 'height': 832}, 'is_mobile': True, 'has_touch': True} if phone else {'viewport': {'width': 1400, 'height': 850}})); errs = []
            await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';')
            await ctx.route('**/*openstreetmap.org/**', lambda r: r.abort())
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === {len(rows)}')
            await pg.evaluate(f"(async () => {{ await {M}.engines(); localStorage.setItem('pm.phone.sections', '1'); }})()")
            shot = lambda n: pg.screenshot(path=f'tests/output/gpsmany_{n}_{"phone" if phone else "pc"}.png')
            cities = lambda: pg.evaluate(f"Object.fromEntries({M}.state.items.map(i => [i.name[0], ({M}.cur(i, 'place') || {{}}).city || '']))")
            gps = lambda: pg.evaluate(f"JSON.stringify({M}.state.items.map(i => {M}.cur(i, 'gps')))"); at = await gps()
            async def pick(names):
                await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
                await pg.evaluate(f"(l) => {{ const m = {M}; for (const i of m.state.items) i.edits = {{}}; m.state.selected.clear(); for (const i of m.state.items) if (l.includes(i.name[0])) m.state.selected.add(i.id); m.afterEdit(m.state.items); if (!document.body.classList.contains('editing') && !document.querySelector('#panel')?.offsetParent) document.querySelector('#tab-edit')?.click(); }}", names); await pg.wait_for_timeout(300)
                await pg.evaluate(f"document.querySelector('{S}').classList.remove('closed')")
            ask = lambda: pg.click(S + ' button:has-text("Noms du GPS")')
            # Same place, three positions: no question
            await pick('abc'); await ask(); await pg.wait_for_selector(S + ' [data-k=geofix]', timeout=30000); assert not await pg.locator(D).count(); await shot('same')
            assert await pg.input_value(S + ' textarea >> nth=2') is not None
            await pg.click(S + ' button:has-text("Appliquer")'); await pg.wait_for_timeout(300); c = await cities(); print(c); W = c['a']; assert W and c['b'] == W and c['c'] == W and not c['l'] and not c['n']
            # Without position: the three alone, then all
            for k, want in (('only', ''), ('all', W)):
                await pick('abcn'); await ask(); await pg.wait_for_selector(D + '[open]'); t = await pg.inner_text(D); assert '1 photo sans position' in t and not await pg.locator(D + ' [data-k=each]').count(), t; await shot('none')
                await pg.click(f'{D} [data-k={k}]'); await pg.wait_for_timeout(300); c = await cities(); assert [c[x] for x in 'abcn'] == [W, W, W, want], (k, c)
            # Two places: each its own; what was typed is still in its field
            await pick('abcln'); await pg.fill(S + ' textarea >> nth=0', 'Musée'); await ask(); await pg.wait_for_selector(D + '[open]'); t = await pg.inner_text(D); print(t); assert '2 lieux différents' in t; await shot('two')
            assert await pg.evaluate("[...document.querySelectorAll('#gpsplacesdlg .row.one, #gpsplacesdlg .frow')].every(r => r.scrollWidth <= r.clientWidth + 1 && new Set([...r.children].map(x => Math.round(x.getBoundingClientRect().top))).size === 1)"), 'one line'
            await pg.click(D + ' [data-k=each]'); await pg.wait_for_timeout(300); c = await cities(); print(c); assert c['a'] == c['b'] == c['c'] == W and c['l'] == 'Lisbonne' and not c['n']
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())"); await pg.wait_for_timeout(300)
            assert await pg.input_value(S + ' textarea >> nth=0') == 'Musée'
            # Its photos, and back; closed: nothing changed
            await pick('abcln'); await ask(); await pg.wait_for_selector(D + '[open]'); await pg.click(D + ' .use >> nth=0'); await pg.wait_for_selector('#pickbar [data-k=back]'); await pg.click('#pickbar [data-k=back]'); await pg.wait_for_timeout(300)
            assert await pg.evaluate(f"{M}.state.selected.size") == 5 and not any((await cities()).values())
            # No position at all: the message as before
            await pick('no'); await ask(); await pg.wait_for_selector('text=Indiquez d\'abord des coordonnées'); assert not await pg.locator(D).count()
            assert await gps() == at, 'positions kept'; assert not errs, errs; await ctx.close()
        await b.close(); print('OK')
asyncio.run(main())
