"""Départements of France written as the region: found, replaced by the real region in the photos and the library; the département stays (city, keyword, or said for the city).
Usage: python3 tests/e2e/t_deptreg.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M, D = '__photoMeta', '#libdlg '; rows = []
for i, (c, r, l, t) in enumerate([('Boulogne-Billancourt', 'Hauts-de-Seine', 'France', []), ('', 'Finistère', 'France', []), ('Le Hameau', 'Loiret', 'France', ['Régions/Loiret']), ('Paris', 'Île-de-France', 'France', []), ('Fort-de-France', 'Martinique', 'France', []), ('Paris', 'Paris', 'France', []), ('Orne', 'Loiret', 'Belgique', [])], 1):
    rows.append([i, f'mock:DCIM/P{i}.jpg', 'DCIM/', f'P{i}.jpg', 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, {'ExifIFD:DateTimeOriginal': f'2026:03:0{i} 10:00:00', 'XMP-digiKam:TagsList': t, 'XMP-photoshop:State': r, 'XMP-photoshop:Country': l, **({'XMP-photoshop:City': c} if c else {})}])
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True); errs = []
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': 9}) + ';')
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === {len(rows)}')
        await pg.evaluate(f"""(() => {{ {M}.libPut('autotags', 'departements', {{ a: 'Dép' }}); {M}.putLink('state', 'Loiret', ['Régions/Loiret']); {M}.libPut('places', 'Maison', {{ city: 'Quimper', state: 'Finistère', country: 'France', countryCode: 'FR' }});
          {M}.libPut('autotags', 'vu|city|quimper|france', {{ s: 'x', p: 'Quimper', w: ['', 'Finistère', 'France', 'FR'] }}); {M}.libPut('autotags', 'vu|state|finistere|france', {{ s: 'x', p: 'Finistère', w: ['', '', 'France', 'FR'] }}); {M}.openLibrary('places'); }})()""")
        l = await pg.evaluate(f"{M}.deptRegions().map(e => [e.old, e.region, e.items.length])"); print(l); assert l == [['Finistère', 'Bretagne', 1], ['Hauts-de-Seine', 'Île-de-France', 1], ['Loiret', 'Centre-Val de Loire', 1], ['Paris', 'Île-de-France', 1]], l
        dep = lambda i: pg.evaluate(f"{M}.deptOn({M}.state.items.find(x => x.name === 'P{i}.jpg'))"); st = lambda i: pg.evaluate(f"{M}.cur({M}.state.items.find(x => x.name === 'P{i}.jpg'), 'place').state"); tags = lambda i: pg.evaluate(f"{M}.cur({M}.state.items.find(x => x.name === 'P{i}.jpg'), 'tags') || []")
        was = [await dep(i) for i in range(1, 8)]; print(was); assert was == ['Hauts-de-Seine', 'Finistère', 'Loiret', 'Paris', 'Martinique', 'Paris', '']
        assert 'Corriger 4 départements' in await pg.inner_text(D + '[data-k=deptreg]'); await pg.click(D + '[data-k=deptreg]'); await pg.wait_for_selector('#deptregdlg[open]'); await pg.screenshot(path='tests/output/deptreg.png'); await pg.click('#deptregdlg [data-key=paris]'); assert '(3 photos)' in await pg.inner_text('#deptregdlg [data-k=ok]'); await pg.click('#deptregdlg [data-k=ok]'); await pg.wait_for_timeout(300)
        r = [await st(i) for i in range(1, 8)]; print(r); assert r == ['Île-de-France', 'Bretagne', 'Centre-Val de Loire', 'Île-de-France', 'Martinique', 'Paris', 'Loiret'], r
        assert [await dep(i) for i in range(1, 8)] == was, [await dep(i) for i in range(1, 8)]
        assert await tags(1) == ['Dép/Hauts-de-Seine'] and await tags(2) == ['Dép/Finistère'] and set(await tags(3)) == {'Régions/Loiret', 'Dép/Loiret'}, [await tags(i) for i in (1, 2, 3)]
        assert await pg.evaluate(f"[{M}.lib().places.Maison.state, {M}.lib().autotags['vu|city|quimper|france'].w[1], !!{M}.lib().autotags['vu|state|finistere|france'].del]") == ['Bretagne', 'Bretagne', True]
        await pg.click(D + '[data-k=deptreg]'); await pg.click('#deptregdlg [data-k=ok]'); await pg.wait_for_timeout(300); assert not await pg.locator(D + '[data-k=deptreg]').count() and await st(6) == 'Île-de-France' and await dep(6) == 'Paris'
        assert not errs, errs; await b.close(); print('OK')
asyncio.run(main())
