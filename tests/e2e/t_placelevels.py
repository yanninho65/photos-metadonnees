"""Menu of a place proposed in « Localisation », the same from the lieu to the country: photos, Renommer (every part from it up), Supprimer (photos too / proposals only);
quartier and département included, what was typed is kept. Usage: python3 tests/e2e/t_placelevels.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M = '__photoMeta'
def pl(sub, city, state, country, cc, tags=()): return {'XMP-iptcCore:Location': sub, 'XMP-photoshop:City': city, 'XMP-photoshop:State': state, 'XMP-photoshop:Country': country, 'XMP-iptcCore:CountryCode': cc, **({'XMP-digiKam:TagsList': list(tags)} if tags else {})}
NA, FR = 'Nouvelle-Aquitaine', ('France', 'FR'); G, B = 'Dép/Gironde', 'Ville/Bordeaux'
META = {1: pl('Quai', 'Bordeaux', NA, *FR, (B, B + '/Chartrons', G)), 2: pl('', 'Bordeaux', NA, *FR, (B, B + '/Chartrons', G)), 3: pl('', 'Arcachon', NA, *FR, ('Ville/Arcachon', G)), 4: pl('', 'Washington', 'District de Columbia', 'États-Unis', 'US', ('Ville/Washington', 'Ville/Washington/Burleith')), 6: pl('', 'Bordeaux', NA, *FR, (B, B + '/Bastide', G))}
rows = [[i, f'mock:DCIM/P{i}.jpg', 'DCIM/', f'P{i}.jpg', 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, META.get(i, {})] for i in range(1, 7)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True); errs = []
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': 9}) + ';'); await ctx.route('**/*openstreetmap.org/**', lambda r: r.abort())
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === 6'); cdp = await ctx.new_cdp_session(pg)
        await pg.evaluate(f"{M}.libPut('autotags', 'departements', {{ a: 'Dép' }}); {M}.libPut('autotags', 'city', {{ p: 'Ville', s: 'Ville' }}); (() => {{ const s = {M}.state; s.selected.clear(); s.selected.add(s.items.find(x => x.name === 'P5.jpg').id); {M}.renderPanel(); {M}.setMobileTab(true); }})()"); await pg.wait_for_timeout(300)
        await pg.evaluate("""() => { const s = document.querySelector('#panel section[data-title="Localisation"]'); if (s.classList.contains('closed')) s.querySelector('h3').click(); }""")
        F = {'sub': 'Lieu précis', 'quarter': 'Quartier', 'city': 'Ville', 'dept': 'Département', 'state': 'Région / État', 'country': 'Pays'}
        el = lambda f: f"[...document.querySelectorAll('#panel .grid2 textarea')].find(x => x.placeholder === '{F[f]}')"; val = lambda f: pg.evaluate(el(f) + '.value')
        place = lambda i: pg.evaluate(f"(() => {{ const x = {M}.cur({M}.state.items.find(x => x.name === 'P{i}.jpg'), 'place') || {{}}; return [x.city, x.state, x.country].map(v => v || ''); }})()")
        tags = lambda i: pg.evaluate(f"({M}.cur({M}.state.items.find(x => x.name === 'P{i}.jpg'), 'tags') || []).slice().sort()")
        async def type_(f, t): h = (await pg.evaluate_handle(el(f))).as_element(); await h.scroll_into_view_if_needed(); await h.tap(); await pg.wait_for_timeout(350); await h.fill(''); await h.type(t); await pg.wait_for_timeout(350)
        async def hold(t):
            r = await pg.locator(f'.sugglist .suggitem:has-text("{t}")').first.bounding_box(); q = {'x': r['x'] + r['width'] / 2, 'y': r['y'] + r['height'] / 2}
            await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [q]}); await pg.wait_for_timeout(600); await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); await pg.wait_for_timeout(250)
            return [x.split('\n')[0] for x in await pg.locator('dialog.sheet[open] .sheetbtn').all_inner_texts()], await pg.inner_text('dialog.sheet[open] .sheethead small')
        btn = lambda t: pg.locator(f'dialog.sheet[open] button:has-text("{t}")').last.tap()
        async def rename(fields, **new):
            await btn('Renommer'); await pg.wait_for_timeout(200); d = pg.locator('dialog.sheet[open]'); assert [x.strip() for x in await d.locator('label.fl').all_inner_texts()] == fields, await d.locator('label.fl').all_inner_texts()
            for k, v in new.items(): await d.locator(f'label.fl:has-text("{k}") input').fill(v)
            await pg.screenshot(path=f'tests/output/placelevel_{fields[0]}.png'); await d.locator('[data-k=ok]').tap(); await pg.wait_for_timeout(500)
        async def shut():
            for _ in range(12): await pg.evaluate("[...document.querySelectorAll('dialog.sheet[open]')].forEach(d => d.close())"); await pg.wait_for_timeout(120)
        ALL = ['Voir les photos', 'Renommer', 'Supprimer', 'Annuler']; TAG = [*ALL[:2], 'Mots-clés de ce lieu', *ALL[2:]]; UP = ['Quartier', 'Ville', 'Département', 'Région', 'Pays']
        # The same menu at every level
        for f, t, name, n in (('sub', 'qua', 'Quai', 1), ('city', 'bord', 'Bordeaux', 3), ('dept', 'giro', 'Gironde', 4), ('state', 'nouv', NA, 4), ('country', 'fran', 'France', 4)):
            await type_(f, t); m, s = await hold(name); print(f, m, s); assert m == (TAG if 'Mots-clés de ce lieu' in m else ALL) and ('Mots-clés de ce lieu' in m) == (f not in ('dept', 'quarter')) and f'{n} photo' in s, (f, m, s); await shut(); await type_(f, '')
        # Quartier: renamed, the city typed stays; its sub-parts as the others
        await type_('city', 'Bordeaux'); await pg.evaluate("document.activeElement.blur()"); await pg.wait_for_timeout(600); await type_('quarter', 'char'); m, s = await hold('Chartrons'); print(s); assert m == ALL and '2 photos' in s
        await rename(UP, Quartier='Les Chartrons'); await shut(); assert B + '/Les Chartrons' in await tags(1) and B + '/Les Chartrons' in await tags(2) and B + '/Chartrons' not in await tags(1), await tags(1); assert await val('city') == 'Bordeaux' and await val('quarter') == 'char'
        # Quartier put in another city: its photos alone
        await type_('quarter', 'bast'); await hold('Bastide'); await rename(UP, Ville='Cenon'); await shut(); assert (await place(6))[0] == 'Cenon' and 'Ville/Cenon/Bastide' in await tags(6) and (await place(2))[0] == 'Bordeaux', (await place(6), await tags(6))
        # Proposals only: the photos keep it; then typed again and photos too
        await type_('quarter', 'les'); await hold('Les Chartrons'); await btn('Supprimer'); await pg.wait_for_timeout(200); await btn('Seulement'); await pg.wait_for_timeout(300); assert B + '/Les Chartrons' in await tags(1) and await val('city') == 'Bordeaux'
        await type_('quarter', 'les'); assert not await pg.locator('.sugglist .suggitem:has-text("Chartrons")').count()
        # Département: renamed for all its cities, keyword too
        await type_('dept', 'giro'); await hold('Gironde'); await rename(UP[2:], **{'Département': 'Gironde (33)'}); await shut(); t = [await tags(i) for i in (1, 2, 3)]; print(t); assert all('Dép/Gironde (33)' in x and G not in x for x in t) and await val('city') == 'Bordeaux'
        await type_('dept', 'gironde (33'); await hold('Gironde (33)'); await rename(UP[2:], **{'Région': 'Aquitaine'}); await shut(); assert (await place(3))[1] == (await place(1))[1] == 'Aquitaine' and 'Dép/Gironde (33)' in await tags(3), (await place(3), await tags(3))
        # City: its département in the same window, a country without one
        await type_('city', 'arca'); await hold('Arcachon'); await rename(UP[1:], **{'Département': 'Landes'}); await shut(); assert 'Dép/Landes' in await tags(3) and 'Dép/Gironde (33)' in await tags(1), await tags(3)
        await type_('city', 'wash'); await hold('Washington'); await rename(['Ville', 'Région', 'Pays'], Ville='Washington DC'); await shut(); assert (await place(4))[0] == 'Washington DC' and any(x.endswith('/Burleith') for x in await tags(4)), await tags(4)
        # Département taken off the photos: not offered any more
        await type_('dept', 'land'); await hold('Landes'); await btn('Supprimer'); await pg.wait_for_timeout(200); await btn('Supprimer aussi des photos'); await pg.wait_for_timeout(400); await shut(); assert not any(x.startswith('Dép/') for x in await tags(3)) and (await place(3))[0] == 'Arcachon'
        await type_('dept', 'landes'); assert not await pg.locator('.sugglist .suggitem:has-text("Landes")').count()
        assert not errs, errs; await b.close(); print('OK')
asyncio.run(main())
