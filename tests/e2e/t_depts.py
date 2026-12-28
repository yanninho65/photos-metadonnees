"""Département of a city (France: list of the communes; the position between communes of the same name; or given by the user; France only): start of its keyword chosen in
Bibliothèque ▸ Lieux ▸ Dép., given with the city; tree, groups, filters, « Vérifier », automations. Usage: python3 tests/e2e/t_depts.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M, T = '__photoMeta', '#placedepts'; rows = []
def add(name, lat, lon, *place):
    i = len(rows) + 1
    rows.append([i, 'mock:DCIM/Camera/' + name, 'DCIM/Camera/', name, 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, {'IFD0:Model': 'Galaxy S26', 'ExifIFD:DateTimeOriginal': f'2026:03:0{i} 10:00:00', **({'GPS:GPSLatitude': abs(lat), 'GPS:GPSLatitudeRef': 'N' if lat > 0 else 'S',
        'GPS:GPSLongitude': abs(lon), 'GPS:GPSLongitudeRef': 'E' if lon > 0 else 'W'} if lat else {}), **{k: v for k, v in zip(['XMP-photoshop:City', 'XMP-photoshop:State', 'XMP-photoshop:Country', 'XMP-iptcCore:CountryCode'], place) if v}}])
add('bdx.jpg', 0, 0, 'Bordeaux', 'Nouvelle-Aquitaine', 'France', 'FR'); add('arr.jpg', 0, 0, 'Paris 15e Arrondissement', 'Île-de-France', 'France', 'FR'); add('dc.jpg', 38.9, -77.04, 'Washington', 'District de Columbia', 'États-Unis', 'US')
add('mart.jpg', 0, 0, 'Fort-de-France', 'Martinique', 'France', 'FR'); add('gps.jpg', 44.84, -0.58); add('denis.jpg', 48.936, 2.357, 'Saint-Denis', '', 'France', 'FR'); add('st.jpg', 0, 0, 'St-Denis', 'La Réunion', 'France', 'FR')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for phone in (True, False):
            ctx = await b.new_context(**({'viewport': {'width': 384, 'height': 832}, 'is_mobile': True, 'has_touch': True} if phone else {'viewport': {'width': 1400, 'height': 850}})); errs = []
            await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';')
            await ctx.route('**/*openstreetmap.org/**', lambda r: r.abort())
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === {len(rows)}')
            shot = lambda n: pg.screenshot(path=f'tests/output/dept_{n}_{"phone" if phone else "pc"}.png'); it = lambda n: f"{M}.state.items.find(i => i.name === '{n}.jpg')"; tags = lambda n: pg.evaluate(f"{M}.cur({it(n)}, 'tags') || []")
            of = lambda c, r='', l='France', cc='FR': pg.evaluate(f"{M}.deptOf({{ city: `{c}`, state: `{r}`, country: `{l}`, countryCode: '{cc}' }})"); yes = lambda: pg.click('dialog.ask[open] .sheetbtn:has-text("Changer aussi")')
            got = [await of(*x) for x in (('Bordeaux',), ('SAINT-EMILION',), ('Lyon 3e',), ('Marseille',), ("L'Haÿ-les-Roses",), ('Saint-Denis', 'Île-de-France'), ('Saint-Denis',), ('Nulle-Part',), ('Pau', 'Pyrénées-Atlantiques'), ('Lisbonne', '', 'Portugal', 'PT'), ('Pointe-à-Pitre', '', 'Guadeloupe', 'GP'), ('Ajaccio',))]; print(got)
            assert got == ['Gironde', 'Gironde', 'Rhône', 'Bouches-du-Rhône', 'Val-de-Marne', 'Seine-Saint-Denis', '', '', 'Pyrénées-Atlantiques', '', 'Guadeloupe', 'Corse-du-Sud'], got
            await pg.evaluate(f"{M}.libPut('tags', 'Départements', {{}}); {M}.openLibrary('places')"); await pg.click('#known-seg button:has-text("Dép.")')
            assert await pg.evaluate("(() => { const l = [...document.querySelectorAll('#known-seg button')]; return l.length === 8 && new Set(l.map(e => e.offsetTop)).size === 1 && l.every(e => e.scrollWidth <= e.clientWidth + 1); })()")
            nodes = lambda: pg.evaluate("[...document.querySelectorAll('#placedepts .node')].map(n => n.dataset.dept)"); l = await nodes(); print(l); assert 'Gironde' in l and 'La Réunion' in l and 'Martinique' in l and 'Paris' in l
            assert await tags('bdx') == []; await pg.fill('#deptcfg [data-k=dept-a]', 'Départements'); await shot('page'); await pg.click('#deptcfg [data-k=deptsave]'); await yes(); await pg.wait_for_timeout(300)
            x = {n: await tags(n) for n in ('bdx', 'arr', 'dc', 'mart', 'gps', 'denis', 'st')}; print(x)
            assert x == {'bdx': ['Départements/Gironde'], 'arr': ['Départements/Paris'], 'dc': [], 'mart': ['Départements/Martinique'], 'gps': [], 'denis': ['Départements/Seine-Saint-Denis'], 'st': ['Départements/La Réunion']}, x
            # A city given, changed, taken off: the keyword follows
            put = lambda n, c, r: pg.evaluate(f"(() => {{ const i = {it(n)}; {M}.setEdit(i, 'place', {{ sublocation: '', city: '{c}', state: '{r}', country: 'France', countryCode: 'FR' }}); {M}.afterEdit([i]); }})()")
            await put('gps', 'Bordeaux', ''); assert await tags('gps') == ['Départements/Gironde']; await put('gps', 'Marseille', ''); assert await tags('gps') == ['Départements/Bouches-du-Rhône']; await pg.evaluate(f"(() => {{ const i = {it('gps')}; i.edits = {{}}; {M}.afterEdit([i]); }})()")
            # Another country: none. A new city of France not in the list: asked, kept, given; then changed, taken off
            assert await of('Washington', '', 'États-Unis', 'US') == '' and not await pg.evaluate("[...document.querySelectorAll('#placedepts .node')].some(n => n.dataset.dept.includes('Washington'))")
            ask = lambda n, c: pg.evaluate(f"(() => {{ const i = {it('gps')}; {M}.setEdit(i, 'gps', null); {M}.setEdit(i, 'place', {{ sublocation: '', city: '{c}', state: '', country: 'France', countryCode: 'FR' }}); {M}.afterEdit([i]); void {M}.askPlaceLinks([i]); }})()")
            await ask('gps', 'Le Hameau Perdu'); await pg.wait_for_selector('.asktext[open]'); assert 'Le Hameau Perdu' in await pg.inner_text('.asktext[open]'); await shot('ask'); await pg.fill('.asktext[open] textarea', 'gironde'); await pg.click('.asktext[open] [data-k=ok]'); await pg.wait_for_timeout(400)
            assert await tags('gps') == ['Départements/Gironde'], await tags('gps'); assert await of('Le Hameau Perdu') == 'Gironde'
            for _ in range(5): await pg.evaluate("[...document.querySelectorAll('dialog.sheet[open]:not(#libdlg)')].forEach(d => d.close())"); await pg.wait_for_timeout(120)
            await ask('gps', 'Biarritz'); await pg.wait_for_timeout(500); assert not await pg.locator('.asktext[open]:has-text("Département de")').count(); assert await tags('gps') == ['Départements/Pyrénées-Atlantiques'], await tags('gps')
            for _ in range(5): await pg.evaluate("[...document.querySelectorAll('dialog.sheet[open]:not(#libdlg)')].forEach(d => d.close())"); await pg.wait_for_timeout(120)
            await pg.evaluate(f"(() => {{ const i = {it('gps')}; i.edits = {{}}; {M}.afterEdit([i]); }})()")
            await pg.click('#deptcfg [data-k=newdept]'); await pg.fill('#deptdlg input[aria-label=Département]', 'Essai'); await pg.fill('#deptdlg input[aria-label="Chercher une ville"]', 'bordea'); await pg.click('#deptdlg .partlands label'); await shot('new'); await pg.click('#deptdlg [data-k=ok]'); await yes(); await pg.wait_for_timeout(300); assert await tags('bdx') == ['Départements/Essai']
            await pg.click(f'{T} .node[data-dept=Essai] .more'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Modifier")'); await pg.fill('#deptdlg input[aria-label=Département]', 'Gironde'); await pg.click('#deptdlg [data-k=ok]'); await yes(); await pg.wait_for_timeout(300); assert await tags('bdx') == ['Départements/Gironde']
            # Known cities without: asked one after the other, the position proposes
            assert 'Sans département/Saint-Denis' not in await nodes() and 'Compléter 1 ville ' in await pg.inner_text('#libdlg [data-k=filldepts]'); await shot('fill'); await pg.click('#libdlg [data-k=filldepts]'); await pg.wait_for_selector('.asktext[open]'); assert await pg.input_value('.asktext[open] textarea') == 'Seine-Saint-Denis'; await pg.click('.asktext[open] [data-k=ok]'); await pg.wait_for_timeout(400)
            assert await of('Saint-Denis') == 'Seine-Saint-Denis' and not await pg.locator('#libdlg [data-k=filldepts]').count() and not await pg.locator('dialog.ask[open]').count()
            # Between the region and the city in « Blocs »
            await pg.click('#known-seg button:has-text("Blocs")'); await pg.click('#libdlg .dock [data-k=foldall]'); l = await pg.evaluate("[...document.querySelectorAll('#placeblocks .node')].map(n => n.dataset.cont || '> ' + n.dataset.path)"); print(l)
            i = l.index('> France/Nouvelle-Aquitaine'); assert l[i + 1] == 'Europe/France/Nouvelle-Aquitaine/Gironde' and l[i + 2] == '> France/Nouvelle-Aquitaine/Bordeaux'; await pg.locator('#placeblocks .node[data-path="France/Nouvelle-Aquitaine"]').scroll_into_view_if_needed(); await shot('blocs')
            await pg.click('#placeblocks .node[data-path="France/Nouvelle-Aquitaine/Bordeaux"] .more'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Département")'); assert await pg.input_value('#deptdlg input[aria-label=Département]') == 'Gironde'; await pg.keyboard.press('Escape')
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            # Filters, groups, « Vérifier », automations
            assert await pg.evaluate(f"[{M}.ruleTest({it('bdx')}, {{ f: 'department', op: 'is', v: 'gironde' }}), {M}.ruleTest({it('arr')}, {{ f: 'department', op: 'is', v: 'Gironde' }})]") == [True, False]
            await pg.evaluate(f"(() => {{ const i = {it('bdx')}; {M}.setEdit(i, 'tags', ['x', 'Départements/Paris']); {M}.afterEdit([i]); {M}.setFacet({{ group: 'department' }}); }})()"); g = await pg.locator('#grid .ghead .gt').all_inner_texts(); print(g); assert 'Gironde' in [t.strip() for t in g]
            await pg.evaluate(f"void {M}.openCheck('dept')"); f = '#checkdlg [data-k=dept] li:has-text("bdx.jpg") button[data-k=fix]'; await pg.click(f); assert await tags('bdx') == ['x', 'Départements/Gironde']; await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            await pg.evaluate(f"(async () => {{ await {M}.loadGpsZones({M}.state.items); }})()"); assert await pg.evaluate(f"{M}.doValue({it('gps')}, {{ f: 'tags', v: 'Lieux/[département]' }})") == 'Lieux/Gironde'
            assert not errs, errs; await ctx.close()
        await b.close(); print('OK')
asyncio.run(main())
