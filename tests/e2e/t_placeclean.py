"""Analyser ▸ Lieux sans photo (phone only): known places no photo carries, ticked and deleted; those of a photo not saved, a template or a correction stay.
Names of a city changed from « Dép. »; menu of the groups by département. Usage: python3 tests/e2e/t_placeclean.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M, C, D = '__photoMeta', '#placecleandlg ', '#libdlg '; rows = []
for i, (c, r, l, cc) in enumerate([('Le Hameau', 'Normandie', 'France', 'FR'), ('Accra', 'Grand Accra', 'Ghana', 'GH'), ('Porto', 'Nord', 'Portugal', 'PT')], 1):
    rows.append([i, f'mock:DCIM/P{i}.jpg', 'DCIM/', f'P{i}.jpg', 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, {'ExifIFD:DateTimeOriginal': f'2026:03:0{i} 10:00:00', 'XMP-photoshop:City': c, 'XMP-photoshop:State': r, 'XMP-photoshop:Country': l, 'XMP-iptcCore:CountryCode': cc}])
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True); errs = []
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': 3}) + ';')
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === 3')
        await pg.evaluate(f"""(() => {{ const vu = (f, v, w) => {M}.libPut('autotags', 'vu|' + f + '|' + v.toLowerCase() + (f === 'country' ? '' : '|' + w[2].toLowerCase()), {{ s: 'x', p: v, w }});
          {M}.libPut('autotags', 'vu|sublocation|musée|rome|italie', {{ s: 'x', p: 'Musée', w: ['Rome', 'Latium', 'Italie', 'IT'] }}); vu('city', 'Rome', ['', 'Latium', 'Italie', 'IT']); vu('city', 'Oslo', ['', '', 'Norvège', 'NO']); vu('state', 'Latium', ['', '', 'Italie', 'IT']); vu('country', 'Italie', ['', '', '', 'IT']); vu('country', 'Norvège', ['', '', '', 'NO']);
          {M}.libPut('places', 'Maison', {{ city: 'Oslo', country: 'Norvège', countryCode: 'NO' }}); {M}.learnPlaces ? {M}.learnPlaces({M}.state.items) : 0;
          const i = {M}.state.items[2]; {M}.setEdit(i, 'place', {{ sublocation: '', city: 'Accra', state: 'Grand Accra', country: 'Ghana', countryCode: 'GH' }}); {M}.afterEdit([i]); }})()""")
        U = f"(() => {{ const u = {M}.unusedPlaces(); return Object.fromEntries(Object.entries(u).map(([k, l]) => [k, l.map(x => x.v)])); }})()"; u = await pg.evaluate(U); print(u)
        assert u == {'sublocation': ['Musée'], 'city': ['Rome'], 'state': ['Latium'], 'country': ['Italie']}, u
        await pg.evaluate(f"{M}.openLibrary('places')"); await pg.click(D + '.dock [data-k=compare]'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Lieux sans photo")'); await pg.wait_for_selector(C + '.cleanrow')
        assert await pg.locator(C + '.cleanrow').count() == 4; await pg.click(C + '.cleanrow:has-text("Musée")'); assert '(1)' in await pg.inner_text(C + '[data-k=delpicked]'); await pg.click(C + '[data-all=all]'); await pg.screenshot(path='tests/output/placeclean.png'); await pg.click(C + '.cleanrow:has-text("Italie") >> nth=0')
        assert '(3)' in await pg.inner_text(C + '[data-k=delpicked]'); await pg.click(C + '[data-k=delpicked]'); await pg.click('dialog.ask[open] .sheetbtn.danger'); await pg.wait_for_timeout(300); u = await pg.evaluate(U); assert u == {'sublocation': ['Musée'], 'city': [], 'state': [], 'country': []} or sum(map(len, u.values())) == 1, u
        await pg.click(C + '[data-all]'); await pg.click(C + '[data-k=delpicked]'); await pg.click('dialog.ask[open] .sheetbtn.danger'); await pg.wait_for_timeout(300); assert 'Aucun' in await pg.inner_text(C); await pg.click(C + 'button:has-text("Fermer")')
        assert await pg.evaluate(f"!!{M}.lib().places.Maison && Object.keys({M}.lib().autotags).some(k => k.startsWith('vu|city|oslo') && !{M}.lib().autotags[k].del)")
        # « Dép. »: names of a city changed there; what was said of it follows, then the real name tells it
        await pg.click('#known-seg button:has-text("Dép.")'); await pg.click(D + '[data-k=filldepts]'); await pg.fill('.asktext[open] textarea', 'Orne'); await pg.click('.asktext[open] [data-k=ok]'); await pg.wait_for_timeout(300); dep = lambda: pg.evaluate(f"{M}.deptOn({M}.state.items[0])"); city = lambda: pg.evaluate(f"{M}.cur({M}.state.items[0], 'place').city"); assert await dep() == 'Orne'
        async def rename(old, new):
            if not await pg.locator(f'#placedepts .node[data-dept="Orne/{old}"]').count(): await pg.click('#placedepts .node[data-dept=Orne] .tw')
            await pg.click(f'#placedepts .node[data-dept="Orne/{old}"] .more'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Renommer")'); await pg.fill('#blockdlg input >> nth=0', new); await pg.click('#blockdlg [data-k=ok]'); await pg.wait_for_timeout(400)
            for _ in range(3): await pg.evaluate("[...document.querySelectorAll('dialog.sheet[open]:not(#libdlg)')].forEach(d => d.close())"); await pg.wait_for_timeout(120)
        await rename('Le Hameau', 'Hameau Perdu'); assert await city() == 'Hameau Perdu' and await dep() == 'Orne'; K = f"Object.entries({M}.lib().autotags).filter(([k, e]) => k.startsWith('departement|') && !e.del).length"; assert await pg.evaluate(K) == 1
        await rename('Hameau Perdu', 'Alençon'); assert await city() == 'Alençon' and await dep() == 'Orne' and await pg.evaluate(K) == 0
        # Groups of the grid by département
        await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())"); await pg.evaluate(f"{M}.setFacet({{ group: 'department' }})"); await pg.evaluate("document.querySelector('#grid .ghead.hasmenu').openMenu()"); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Modifier")'); await pg.fill('#deptdlg input[aria-label=Département]', 'Essai'); await pg.click('#deptdlg [data-k=ok]'); await pg.wait_for_timeout(300); assert await dep() == 'Essai'
        assert not errs, errs; await b.close(); print('OK')
asyncio.run(main())
