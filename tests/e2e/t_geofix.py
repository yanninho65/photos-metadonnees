"""« Corriger » the names of a position: from Localisation (Noms du GPS), À traiter and the library; written in the library (online, file of
the phone), used by every later proposal, never an error for « Vérifier », followed by a rename, taken off.
Usage: python3 tests/e2e/t_geofix.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M = '__photoMeta'; rows = []
def add(name, lat, lon):
    i = len(rows) + 1
    rows.append([i, 'mock:DCIM/Camera/' + name, 'DCIM/Camera/', name, 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, {'IFD0:Model': 'Galaxy S26', 'ExifIFD:DateTimeOriginal': f'2026:03:0{i} 10:00:00',
        'GPS:GPSLatitude': abs(lat), 'GPS:GPSLatitudeRef': 'N' if lat > 0 else 'S', 'GPS:GPSLongitude': abs(lon), 'GPS:GPSLongitudeRef': 'E' if lon > 0 else 'W'}])
add('a.jpg', 5.556, -0.1969); add('b.jpg', 5.556, -0.1969); add('c.jpg', 38.72, -9.14); add('d.jpg', 5.6698, -0.0166); add('e.jpg', 30.0, -40.0)
S, F = '#panel section[data-title="Localisation"]', '#geofixdlg'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for phone in (True, False):
            ctx = await b.new_context(**({'viewport': {'width': 384, 'height': 832}, 'is_mobile': True, 'has_touch': True} if phone else {'viewport': {'width': 1400, 'height': 850}})); errs = []
            await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';')
            await ctx.route('**/*openstreetmap.org/**', lambda r: r.abort())
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === 5')
            await pg.evaluate(f"(async () => {{ await {M}.engines(); await {M}.loadGpsZones({M}.state.items); localStorage.setItem('pm.todoDays', 'all'); localStorage.setItem('pm.phone.sections', '1'); }})()")
            it = lambda n: f"{M}.state.items.find(i => i.name === '{n}.jpg')"
            names = lambda n: pg.evaluate(f"(() => {{ const n = {M}.namesOf({M}.gpsZoneOf({it(n)})); return [n.city, n.state, n.country, n.countryCode]; }})()")
            fixes = lambda: pg.evaluate(f"Object.entries({M}.lib().autotags).filter(([k, e]) => k.startsWith('geo|') && !e.del).map(([, e]) => e.p)")
            was = await names('a'); print(was); shot = lambda n: pg.screenshot(path=f'tests/output/geofix_{n}_{"phone" if phone else "pc"}.png')
            async def fill(city, state, country):
                for i, v in enumerate((city, state, country)): await pg.fill(f'{F} input >> nth={i}', v)
            # Localisation
            await pg.evaluate(f"{M}.state.selected.clear(); {M}.state.selected.add({it('a')}.id); {M}.renderPanel(); document.querySelector('#tab-edit')?.click()"); await pg.wait_for_timeout(300)
            await pg.evaluate(f"document.querySelector('{S}').classList.remove('closed')")
            await pg.click(S + ' button:has-text("Noms du GPS")'); await pg.wait_for_selector(S + ' [data-k=geofix]', timeout=20000); await shot('found')
            assert was[0] in await pg.inner_text(S + ' #gpsnames')
            await pg.click(S + ' [data-k=geofix]'); assert await pg.input_value(F + ' input >> nth=0') == was[0]; await shot('dialog')
            if phone: assert await pg.evaluate("document.activeElement.tagName") != 'INPUT', 'keyboard'
            await fill('Accra', 'Grand Accra', 'Ghana'); await pg.click(F + ' [data-k=ok]'); await pg.wait_for_selector(F, state='detached')
            assert await pg.input_value(S + ' textarea[placeholder^="Région"]') == 'Grand Accra', 'fields follow'
            l = await fixes(); print(l); assert len(l) == 1 and '→ Accra, Grand Accra, Ghana' in l[0]
            assert await names('b') == ['Accra', 'Grand Accra', 'Ghana', 'GH'] and (await names('c'))[0] == 'Lisbonne'
            # Again: corrected at once; no region at all
            await pg.click(S + ' button:has-text("Noms du GPS")'); await pg.wait_for_timeout(1500); assert 'Grand Accra' in await pg.inner_text(S + ' #gpsnames')
            await pg.click(S + ' [data-k=geofix]'); assert was[1] in await pg.inner_text(F + ' .sheethead'), 'names of the GPS kept'; await fill('Accraville', '', 'Ghana'); await pg.click(F + ' [data-k=ok]'); await pg.wait_for_selector(F, state='detached')
            assert await names('b') == ['Accraville', '', 'Ghana', 'GH'] and await pg.input_value(S + ' textarea[placeholder^="Région"]') == '' and len(await fixes()) == 1
            await pg.evaluate("document.querySelector('#tab-edit')?.click()") if phone else None
            # À traiter
            await pg.evaluate(f"{M}.openTodo()"); G = '#tododlg .todogrp[data-k=place]'; await pg.wait_for_selector(G); t = await pg.locator(G).all_inner_texts(); print(t); assert any('Accraville, Ghana' in x for x in t)
            await pg.locator(G + ':has-text("Lisbonne") [data-k=geofix]').click(); await fill('Lisboa', 'Lisboa', 'Portugal'); await shot('todo'); await pg.click(F + ' [data-k=ok]'); await pg.wait_for_selector(G + ':has-text("Lisboa, Lisboa, Portugal")')
            await pg.locator(G + ':has-text("Accraville") [data-k=ok]').click(); await pg.wait_for_timeout(200); assert await pg.evaluate(f"{M}.cur({it('b')}, 'place').city") == 'Accraville'; await shot('todo2')
            assert await pg.evaluate("[...document.querySelectorAll('#tododlg .todogrp .row.one')].every(r => r.scrollWidth <= r.clientWidth + 1 && new Set([...r.children].map(x => Math.round(x.getBoundingClientRect().top))).size === 1)"), 'one line'
            await pg.evaluate("document.querySelector('#tododlg').close()")
            # « Vérifier »: a chosen name is right, even that of another city; not one that was not chosen
            bad = lambda c: pg.evaluate(f"(async () => {{ const it = {it('c')}; {M}.setEdit(it, 'place', {{ sublocation: '', city: '{c}', state: '', country: 'Portugal', countryCode: 'PT' }}); await {M}.loadPlaces([it]); return {M}.findBadPlaces([it]).map(x => x.to[0].text); }})()")
            assert await bad('Madrid') == ['Lisboa, Portugal'], await bad('Madrid')
            await pg.evaluate(f"{M}.openLibrary('places')"); L = '#libdlg #geofixes'; assert await pg.locator(L + ' li').count() == 2; await shot('library')
            await pg.click(L + ' li:has-text("Lisboa") .more'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Corriger")'); await fill('Madrid', '', 'Portugal'); await pg.click(F + ' [data-k=ok]'); await pg.wait_for_timeout(200); assert await bad('Madrid') == []
            # A known place renamed: the correction follows; taken off: names of the GPS again
            await pg.evaluate(f"{M}.renamePlace('city', {M}.autoMem().seen.city.filter(x => x.v === 'Accraville'), 'Accra Ville', [])"); assert (await names('b'))[0] == 'Accra Ville'
            await pg.evaluate(f"{M}.openLibrary('places')"); await pg.click(L + ' li:has-text("Accra Ville") .more'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Retirer")'); await pg.wait_for_timeout(200); assert len(await fixes()) == 1
            await pg.click(L + ' li .more'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Corriger")'); await pg.click(F + ' [data-k=back]'); await pg.wait_for_timeout(200); assert await fixes() == [] and not await pg.locator(L).count()
            # Region and country for all their cities: Tema follows Accra; a city's own correction comes first; kept on opening again
            await pg.evaluate("document.querySelector('#libdlg').close()"); await pg.evaluate(f"{M}.setEdit({it('a')}, 'place', null); {M}.setEdit({it('b')}, 'place', null); {M}.setEdit({it('c')}, 'place', null); {M}.touch && {M}.touch(null)")
            d0 = await names('d'); print(d0); assert d0[1] == 'Greater Accra', d0; e0 = await names('e'); print('far', e0)
            ask = lambda n, far='false': pg.evaluate(f"{M}.askGeoFix([{M}.gpsZoneOf({it(n)})], {M}.namesOf({M}.gpsZoneOf({it(n)})), () => {{}}, {far})")
            await ask('b'); await pg.fill(F + ' input >> nth=1', 'Grand Accra'); await pg.click(F + ' label:has([data-k=all-state])'); await shot('wide'); await pg.click(F + ' [data-k=ok]')
            l = await fixes(); print(l); assert l == ['Greater Accra (toutes les villes) → Grand Accra']; assert (await names('d'))[:3] == [d0[0], 'Grand Accra', 'Ghana'] and (await names('b'))[:3] == ['Accra', 'Grand Accra', 'Ghana']
            await ask('d'); assert await pg.is_checked(F + ' [data-k=all-state]'); await pg.fill(F + ' input >> nth=0', 'Temaville'); await pg.click(F + ' label:has([data-k=all-country])'); await pg.fill(F + ' input >> nth=2', 'Le Ghana'); await pg.click(F + ' [data-k=ok]')
            assert (await names('d'))[:3] == ['Temaville', 'Grand Accra', 'Le Ghana'] and (await names('b'))[:3] == ['Accra', 'Grand Accra', 'Le Ghana'] and len(await fixes()) == 3
            await pg.evaluate(f"{M}.openLibrary('places')"); assert await pg.locator(L + ' li').count() == 3; await shot('library2')
            await pg.click(L + ' li:has-text("Greater Accra · toutes") .more'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Corriger")'); await pg.fill('.asktext textarea', 'GAR'); await pg.click('.asktext [data-k=ok]'); await pg.wait_for_timeout(200)
            assert (await names('d'))[1] == 'GAR' and (await names('b'))[1] == 'GAR', 'the city keeps only what was corrected for it'
            await pg.evaluate("document.querySelector('#libdlg').close()")
            # Unticked: for this city alone from now on; then back to the names of the GPS
            await ask('b'); await pg.click(F + ' label:has([data-k=all-state])'); await pg.click(F + ' [data-k=ok]'); assert (await names('b'))[1] == 'GAR' and (await names('d'))[1] == 'Greater Accra'
            for n in 'bd': await ask(n); await pg.click(F + ' [data-k=back]')
            assert await fixes() == [] and await names('d') == d0
            if e0[0] is None: # far from any city: the country alone
                await ask('e', 'true'); assert await pg.locator(F + '[open] input[type=text]').count() == 1; await pg.fill(F + ' input >> nth=0', 'Au large'); await pg.click(F + ' [data-k=ok]'); assert (await names('e'))[2] == 'Au large'
            assert not errs, errs; await ctx.close()
        await b.close(); print('OK')
asyncio.run(main())
