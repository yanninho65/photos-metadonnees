"""Bibliothèque ▸ Lieux ▸ Blocs: country > region > city; a block changed changes its photos, the corrections of the GPS and the templates that lead
to it; indicator and list of these, changed or taken off. Usage: python3 tests/e2e/t_blocks.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M, D, T, B = '__photoMeta', '#libdlg', '#placeblocks', '#blockdlg'; rows = []
def add(name, lat, lon, *place):
    i = len(rows) + 1
    rows.append([i, 'mock:DCIM/Camera/' + name, 'DCIM/Camera/', name, 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, {'ExifIFD:DateTimeOriginal': f'2026:03:0{i} 10:00:00', 'GPS:GPSLatitude': abs(lat), 'GPS:GPSLatitudeRef': 'N',
        'GPS:GPSLongitude': abs(lon), 'GPS:GPSLongitudeRef': 'E' if lon > 0 else 'W', **{k: v for k, v in zip(['XMP-photoshop:City', 'XMP-photoshop:State', 'XMP-photoshop:Country', 'XMP-iptcCore:CountryCode'], place) if v}}])
add('a.jpg', 38.72, -9.14, 'Lisbonne', 'Alentejo', 'Portugal', 'PT'); add('b.jpg', 38.72, -9.14, 'Lisbonne', 'Alentejo', 'Portugal', 'PT'); add('c.jpg', 38.72, -9.14, 'Lisbonne', 'Lisbonne', 'Portugal', 'PT')
add('d.jpg', 38.57, -7.91, 'Évora', 'Alentejo', 'Portugal', 'PT'); add('e.jpg', 48.85, 2.35, 'Paris', '', 'France', 'FR'); add('f.jpg', 48.85, 2.35, '', '', 'France', 'FR'); add('g.jpg', 38.72, -9.14)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for phone in (True, False):
            ctx = await b.new_context(**({'viewport': {'width': 384, 'height': 832}, 'is_mobile': True, 'has_touch': True} if phone else {'viewport': {'width': 1400, 'height': 850}})); errs = []
            await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';')
            await ctx.route('**/*openstreetmap.org/**', lambda r: r.abort())
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === {len(rows)}')
            await pg.evaluate(f"(async () => {{ await {M}.engines(); await {M}.loadGpsZones({M}.state.items); {M}.libPut('places', 'Bureau', {{ city: 'Lisbonne', state: 'Alentejo', country: 'Portugal', countryCode: 'PT' }}); }})()")
            shot = lambda n: pg.screenshot(path=f'tests/output/blocks_{n}_{"phone" if phone else "pc"}.png')
            place = lambda n: pg.evaluate(f"(() => {{ const p = {M}.cur({M}.state.items.find(i => i.name === '{n}.jpg'), 'place') || {{}}; return [p.city, p.state, p.country, p.countryCode]; }})()")
            nodes = lambda: pg.evaluate("[...document.querySelectorAll('#placeblocks .node[data-path]')].map(n => n.dataset.path)"); node = lambda t: f'{T} .node[data-path="{t}"]'
            fold = D + ' .dock [data-k=foldall]'
            async def menu(t, l): await pg.click(node(t) + ' .more'); await pg.click(f'dialog.sheet[open] .sheetbtn:has-text("{l}")'); await pg.wait_for_timeout(200)
            async def quiet(): # keywords of the places: not now
                for _ in range(8):
                    await pg.wait_for_timeout(150)
                    if not await pg.locator('dialog.sheet[open]').count(): return
                    await pg.evaluate("[...document.querySelectorAll('dialog.sheet[open]')].pop().close()")
            await pg.evaluate(f"{M}.openLibrary('places')"); assert await nodes() == ['France', 'Portugal'], await nodes()
            assert await pg.evaluate("(() => { const l = [...document.querySelectorAll('#known-seg button')]; return new Set(l.map(e => e.offsetTop)).size === 1 && l.every(e => e.scrollWidth <= e.clientWidth + 1 && e.offsetHeight < 45); })()"), 'one line'
            await pg.click(fold); l = await nodes(); print(l)
            assert l == ['France', 'France/Sans région', 'France/Sans région/Paris', 'France/Sans région/Sans ville', 'Portugal', 'Portugal/Alentejo', 'Portugal/Alentejo/Évora', 'Portugal/Alentejo/Lisbonne', 'Portugal/Lisbonne', 'Portugal/Lisbonne/Lisbonne'], l
            assert '3 photos' in await pg.inner_text(node('Portugal/Alentejo')) and await pg.locator(node('Portugal/Alentejo/Lisbonne') + ' .lead').count() == 1; await pg.locator(T).scroll_into_view_if_needed(); await shot('tree')
            # Search, folded in it, without accents
            await pg.click(D + ' .dock [data-k=search]'); await pg.keyboard.type('evora'); await pg.wait_for_timeout(300); assert await nodes() == ['Portugal', 'Portugal/Alentejo', 'Portugal/Alentejo/Évora']; await pg.click(node('Portugal') + ' .tw'); assert await nodes() == ['Portugal']; await pg.evaluate(f"document.querySelector('{D} .facetbar button.icon').click()"); await pg.wait_for_timeout(100)
            # Wrong region of a city: photos and template follow, always from the GPS
            await menu('Portugal/Alentejo/Lisbonne', 'Modifier'); assert await pg.input_value(B + ' input >> nth=1') == 'Alentejo'; await pg.fill(B + ' input >> nth=1', 'Estremadura'); await pg.click(B + ' label:has([data-k=always])'); await shot('edit'); await pg.click(B + ' [data-k=ok]'); await quiet()
            assert await place('a') == ['Lisbonne', 'Estremadura', 'Portugal', 'PT'] and await place('b') == await place('a') and (await place('c'))[1] == 'Lisbonne' and (await place('d'))[1] == 'Alentejo'
            assert await pg.evaluate(f"{M}.lib().places.Bureau.state") == 'Estremadura' and await pg.evaluate(f"{M}.namesOf({M}.gpsZoneOf({M}.state.items.find(i => i.name === 'g.jpg'))).state") == 'Estremadura'
            assert 'Portugal/Alentejo/Lisbonne' not in await nodes() and 'Portugal/Estremadura/Lisbonne' in await nodes(), await nodes()
            # What leads there: the correction and the template
            assert (await pg.inner_text(node('Portugal/Estremadura/Lisbonne') + ' .lead')).strip() == '2'; await pg.click(node('Portugal/Estremadura/Lisbonne') + ' .lead'); t = await pg.inner_text('dialog.sheet[open]'); print(t.replace('\n', ' | ')); assert 'correction' in t and 'Bureau' in t; await shot('leads')
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(100)
            # A country renamed: its regions and cities stay, the correction follows
            await menu('Portugal', 'Modifier'); assert await pg.locator(B + ' input[type=text]').count() == 1; await pg.fill(B + ' input >> nth=0', 'République portugaise'); await pg.click(B + ' [data-k=ok]'); await quiet()
            assert await place('d') == ['Évora', 'Alentejo', 'République portugaise', 'PT'], await place('d'); l = await nodes(); assert 'Portugal' not in l and 'République portugaise/Estremadura/Lisbonne' in l, l
            assert await pg.evaluate(f"{M}.namesOf({M}.gpsZoneOf({M}.state.items.find(i => i.name === 'g.jpg'))).country") == 'République portugaise'
            # Region given to all the cities without one
            await menu('France/Sans région', 'Modifier'); await pg.fill(B + ' input >> nth=0', 'Île-de-France'); await pg.click(B + ' [data-k=ok]'); await quiet(); assert await place('e') == ['Paris', 'Île-de-France', 'France', 'FR'] and (await place('f'))[1] == 'Île-de-France'
            # Correction, then template, taken off from the block; the block without photos nor lead leaves the list
            L = 'République portugaise/Estremadura/Lisbonne'
            await menu(L, 'Ce qui y mène'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("correction")'); await pg.wait_for_timeout(100); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Retirer")'); await pg.wait_for_timeout(200); assert (await pg.inner_text(node(L) + ' .lead')).strip() == '1'
            await pg.click(node(L) + ' .lead'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Bureau")'); await pg.wait_for_timeout(100); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Modifier")'); await pg.wait_for_timeout(200); assert await pg.is_visible(D + ' .tform'); await pg.click(D + ' .tform button:has-text("Annuler")')
            await pg.click(node(L) + ' .lead'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Bureau")'); await pg.wait_for_timeout(100); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Supprimer")'); await pg.wait_for_timeout(100); await pg.click('dialog.sheet[open] .sheetbtn.danger'); await pg.wait_for_timeout(300); assert not await pg.locator(node(L) + ' .lead').count()
            await pg.evaluate(f"{M}.libPut('autotags', 'vu|city|tema|ghana', {{ s: 'Ville connue', p: 'Tema', w: ['', 'Grand Accra', 'Ghana', 'GH'] }}); {M}.openLibrary('places')"); await menu('Ghana', 'Retirer de la liste'); assert 'Ghana' not in await nodes()
            await pg.click(node(L) + ' .use'); await pg.wait_for_timeout(200); assert await pg.evaluate(f"{M}.state.pick.ids.size") == 2
            assert not errs, errs; await ctx.close()
        await b.close(); print('OK')
asyncio.run(main())
