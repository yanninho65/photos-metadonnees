"""Quartier: keyword under the one of the city; field, change of city, filter, group, tree of the places; arrondissements of Paris written as
cities moved in one tap (photos and library); districts of a position (city = the city, the district offered), Roman figures as the user writes them."""
import asyncio, base64, io, sys
from PIL import Image
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
B = io.BytesIO(); Image.new('RGB', (300, 200), (90, 140, 180)).save(B, format='JPEG')
LOAD = """async (b) => { const root = await navigator.storage.getDirectory(); try { await root.removeEntry('dist', { recursive: true }); } catch {}
  const d = await root.getDirectoryHandle('dist', { create: true }), m = __photoMeta;
  for (const n of ['a', 'p9', 'p15', 'deep', 'dc']) { const w = await (await d.getFileHandle(n + '.jpg', { create: true })).createWritable(); await w.write(Uint8Array.from(atob(b), c => c.charCodeAt(0))); await w.close(); }
  await m.loadFolder(d); m.libPut('autotags', 'city', { p: 'Ville', s: 'Ville' });
  const put = (n, city, tags, gps, fr = true) => { const it = m.state.items.find(i => i.name === n + '.jpg'); m.setEdit(it, 'place', { sublocation: '', city, state: fr ? 'Île-de-France' : 'District de Columbia', country: fr ? 'France' : 'États-Unis', countryCode: fr ? 'FR' : 'US' }); m.setEdit(it, 'tags', tags); if (gps) m.setEdit(it, 'gps', gps); };
  put('p9', 'Paris 9', ['Ville/Paris 9', 'Vacances']); put('p15', 'Paris XV', ['Ville/Paris XV']); put('deep', 'Paris 15', ['Ville/Paris/Paris 15']); put('dc', 'Washington', ['Ville/Washington'], { lat: 38.922, lon: -77.077 }, false);
  m.learnPlaces(m.state.items); m.afterEdit(m.state.items); await m.saveAll(); }"""
IT = "const m = __photoMeta, it = m.state.items.find(i => i.name === n + '.jpg');"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1300, 'height': 1000}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(LOAD, base64.b64encode(B.getvalue()).decode())
        await pg.wait_for_function("__photoMeta.state.items.every(i => !Object.keys(i.edits).length) && !__photoMeta.state.loading && !__photoMeta.state.saving", timeout=90000)
        tags = lambda n: pg.evaluate("n => {" + IT + " return m.cur(it, 'tags') || []; }", n)
        city = lambda n: pg.evaluate("n => {" + IT + " return m.cur(it, 'place')?.city || ''; }", n)
        quarter = lambda n: pg.evaluate("n => {" + IT + " return m.quarterOn(it); }", n)
        # Arrondissements written as cities: offered, moved in one tap
        await pg.evaluate("void __photoMeta.districtOffer(true)"); await pg.wait_for_selector('dialog[open] >> text=3 photos avec un arrondissement'); await pg.screenshot(path='tests/output/district_offer.png')
        await pg.click('dialog[open] >> text=Passer en quartiers de Paris'); await pg.wait_for_timeout(500)
        got = {n: [await city(n), await quarter(n), sorted(await tags(n))] for n in ('p9', 'p15', 'deep')}
        assert got == {'p9': ['Paris', 'Paris IX', ['Vacances', 'Ville/Paris', 'Ville/Paris/Paris IX']], 'p15': ['Paris', 'Paris XV', ['Ville/Paris', 'Ville/Paris/Paris XV']], 'deep': ['Paris', 'Paris XV', ['Ville/Paris', 'Ville/Paris/Paris XV']]}, got
        assert await pg.evaluate("__photoMeta.autoMem().seen.city.map(e => e.v).sort()") == ['Paris', 'Washington']
        assert not [t for t in await pg.evaluate("Object.entries(__photoMeta.lib().tags).filter(([k, e]) => !e.del).map(e => e[0])") if t in ('Ville/Paris 9', 'Ville/Paris XV', 'Ville/Paris/Paris 15')]
        assert await pg.evaluate("__photoMeta.findProblems(__photoMeta.state.items).groups.filter(g => g.k === 'auto-city').length") == 0
        await pg.evaluate("void __photoMeta.saveAll()"); await pg.wait_for_function("__photoMeta.state.items.every(i => !Object.keys(i.edits).length) && !__photoMeta.state.saving", timeout=90000)
        await pg.wait_for_selector('dialog[open] >> text=Enregistrer ces changements'); await pg.click('dialog[open] button:has-text("Enregistrer ces changements")'); await pg.wait_for_timeout(300)
        await pg.evaluate("void __photoMeta.districtOffer(true)"); await pg.wait_for_timeout(200); assert not await pg.query_selector('dialog[open]'), await pg.inner_text('dialog[open]')
        # A city of the list put as a quarter of another; the button of the arrondissements
        await pg.evaluate("n => {" + IT + " m.setEdit(it, 'place', { ...m.cur(it, 'place'), city: 'Glover Park' }); m.learnPlaces([it]); m.afterEdit([it]); void m.openLibrary('places'); }", 'dc'); await pg.click('#libdlg .dock [data-k=foldall]')
        await pg.locator('#placeblocks .node[data-path$="/Glover Park"] .more').click(); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Mettre en quartier")'); await pg.fill('.asktext[open] textarea', 'Washington'); await pg.click('.asktext[open] button:has-text("Déplacer")'); await pg.wait_for_timeout(400)
        assert [await city('dc'), await quarter('dc'), sorted(await tags('dc'))] == ['Washington', 'Glover Park', ['Ville/Washington', 'Ville/Washington/Glover Park']], await tags('dc'); assert not await pg.query_selector('#libdlg [data-k=districts]')
        await pg.evaluate("n => {" + IT + " m.setEdit(it, 'place', { ...m.cur(it, 'place'), city: 'Paris IX' }); m.learnPlaces([it]); m.afterEdit([it]); m.openLibrary('places'); }", 'p9'); await pg.wait_for_selector('#libdlg [data-k=districts]'); await pg.screenshot(path='tests/output/district_btn.png')
        await pg.click('#libdlg [data-k=districts]'); await pg.wait_for_timeout(500); assert [await city('p9'), await quarter('p9')] == ['Paris', 'Paris IX']; assert not await pg.query_selector('#libdlg [data-k=districts]')
        await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close()); __photoMeta.state.items.forEach(i => { i.edits = {}; }); __photoMeta.afterEdit(__photoMeta.state.items); __photoMeta.libPut('tags', 'Ville/Washington/Glover Park', {}, true); __photoMeta.libDel('tags', 'Ville/Washington/Glover Park'); __photoMeta.state.knownTags.delete('Ville/Washington/Glover Park')")
        # Field: Washington from the position, its district offered, another written; taken off; city changed
        pick = lambda n: pg.evaluate("n => {" + IT + " m.state.selected.clear(); m.state.selected.add(it.id); m.renderPanel(); }", n)
        await pick('dc'); f = pg.locator('#panel section[data-title="Localisation"]'); q = f.locator('textarea[data-k=quarter]')
        await f.locator('button:has-text("Noms du GPS")').click(); await pg.wait_for_function("document.querySelector('#panel textarea[data-k=quarter]').value")
        assert [await q.input_value(), await f.locator('textarea[placeholder="Ville"]').input_value()] == ['Glover Park', 'Washington']
        await f.screenshot(path='tests/output/quarter_field.png')
        await q.fill('Burleith'); await f.locator('button:has-text("Appliquer")').first.click(); await pg.wait_for_timeout(300)
        assert [await quarter('dc'), sorted(await tags('dc'))] == ['Burleith', ['Ville/Washington', 'Ville/Washington/Burleith']], await tags('dc')
        await pg.evaluate("__photoMeta.loadGpsZones(__photoMeta.state.items)")
        assert await pg.evaluate("__photoMeta.quarterName(__photoMeta.gpsZoneOf(__photoMeta.state.items.find(i => i.name === 'dc.jpg')))") == 'Burleith' # learnt
        await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())"); await pick('dc'); await q.focus(); await pg.wait_for_selector('.sugglist >> text=Georgetown'); await pg.keyboard.press('Escape')
        # Filter, group, tree of the places
        lab = lambda k, on: pg.evaluate("([k, on]) => { const m = __photoMeta; localStorage.setItem('pm.fullPath.place', on ? '1' : '0'); m.setFacet({ group: k }); return m.groupsOf(m.state.items, k, 'gk').map(g => g.label); }", [k, on])
        assert await lab('city', False) == ['Paris, France', 'Washington, États-Unis', 'Sans ville'], await lab('city', False)
        assert await lab('city', True) == ['Amérique › États-Unis › District of Columbia › Washington', 'Europe › France › Île-de-France › Paris › Paris', 'Sans ville'], await lab('city', True)
        assert await lab('quarter', False) == ['Burleith, Washington', 'Paris IX, Paris', 'Paris XV, Paris', 'Sans quartier'], await lab('quarter', False)
        assert (await lab('quarter', True))[1] == 'Europe › France › Île-de-France › Paris › Paris › Paris IX'
        await pg.evaluate("__photoMeta.setFacet({ group: 'city' })"); await pg.wait_for_timeout(300); await pg.screenshot(path='tests/output/quarter_tree.png')
        n = await pg.evaluate("() => { const m = __photoMeta; m.setFacet({ rules: { any: false, list: [{ f: 'quarter', op: 'has', v: 'xv' }] } }); const l = m.visibleItems().map(i => i.name).sort(); m.setFacet({ rules: null, group: '' }); return l; }")
        assert n == ['deep.jpg', 'p15.jpg'], n
        await pg.evaluate("localStorage.removeItem('pm.fullPath.place')")
        # Several quarters: typed with « ; », one group each, one renamed or taken off alone
        await pick('p9'); await q.fill('Paris IX ; Montmartre'); await f.locator('button:has-text("Appliquer")').first.click(); await pg.wait_for_timeout(300)
        assert sorted(await tags('p9')) == ['Vacances', 'Ville/Paris', 'Ville/Paris/Montmartre', 'Ville/Paris/Paris IX'], await tags('p9')
        await pick('p9'); assert await q.input_value() == 'Paris IX ; Montmartre'; await q.click(); await q.press('End'); await q.type(' ; xv'); await pg.click('.sugglist >> text=Paris XV'); assert await q.input_value() == 'Paris IX ; Montmartre ; Paris XV', await q.input_value()
        assert await lab('quarter', False) == ['Burleith, Washington', 'Montmartre, Paris', 'Paris IX, Paris', 'Paris XV, Paris', 'Sans quartier'], await lab('quarter', False)
        assert (await lab('quarter', True))[1] == 'Europe › France › Île-de-France › Paris › Paris › Montmartre'; await pg.evaluate("localStorage.removeItem('pm.fullPath.place')")
        await pg.evaluate("n => {" + IT + " m.setFacet({ group: '' }); m.putQuarter(it, 'Paris IX'); m.afterEdit([it]); }", 'p9'); assert sorted(await tags('p9')) == ['Vacances', 'Ville/Paris', 'Ville/Paris/Paris IX']
        # Bibliothèque ▸ Lieux: view « Quartier », under the city in « Blocs », one added, renamed, deleted; a city renamed keeps its quarters
        D = '#libdlg '; await pg.evaluate("void __photoMeta.openLibrary('places')"); await pg.wait_for_selector(D + '#placeblocks'); await pg.click(D + '.dock [data-k=foldall]')
        tree = lambda: pg.evaluate("[...document.querySelectorAll('#placeblocks .node .lbl')].map(e => e.textContent)"); l = await tree()
        assert l[l.index('Washington') + 1] == 'Burleith' and l[-4:] == ['Paris', 'Montmartre', 'Paris IX', 'Paris XV'], l
        await pg.locator(D + '#placeblocks .node[data-path$="/Washington"] .more').click(); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Ajouter un quartier")'); await pg.fill('.asktext[open] textarea', 'Shaw ; Georgetown'); await pg.click('.asktext[open] button:has-text("Ajouter")'); await pg.wait_for_timeout(300)
        l = await tree(); assert l[l.index('Washington') + 1:l.index('Washington') + 4] == ['Burleith', 'Georgetown', 'Shaw'], l
        await pg.click('#known-seg button:has-text("Quartier")'); names = lambda: pg.evaluate("[...document.querySelectorAll('#knownquarters li b')].map(e => e.textContent)")
        assert await names() == ['Burleith', 'Georgetown', 'Montmartre', 'Paris IX', 'Paris XV', 'Shaw'], await names(); await pg.screenshot(path='tests/output/quarter_lib.png')
        assert await pg.evaluate("(() => { const l = [...document.querySelectorAll('#known-seg button')]; return new Set(l.map(e => e.offsetTop)).size === 1; })()")
        async def rest(): # « Enregistrer ce changement ? » (photos opened later)
            for _ in range(3):
                b = pg.locator('dialog[open]:not(#libdlg) button').first
                if await b.count(): await b.click(); await pg.wait_for_timeout(350)
        more = lambda n: pg.locator(f'#knownquarters li:has(b:text-is("{n}")) .more').click()
        await more('Shaw'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Supprimer")'); await pg.wait_for_timeout(300); await pg.locator('dialog.sheet[open]:not(#libdlg) button:has-text("Supprimer")').last.click(timeout=4000); await pg.wait_for_timeout(300); await pg.screenshot(path='tests/output/quarter_del.png'); await rest(); assert 'Shaw' not in await names()
        await more('Burleith'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Renommer")'); await pg.fill('.asktext[open] textarea', 'Burleith-Hillandale'); await pg.click('.asktext[open] button:has-text("Renommer")'); await pg.wait_for_timeout(300); await pg.screenshot(path='tests/output/quarter_ren.png')
        await rest(); assert await quarter('dc') == 'Burleith-Hillandale', await quarter('dc')
        await pg.click('#known-seg button:has-text("Blocs")'); await pg.locator(D + '#placeblocks .node[data-path$="/Washington"] .more').click(); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Modifier")'); await pg.fill('#blockdlg input >> nth=0', 'Washington DC'); await pg.click('#blockdlg [data-k=ok]'); await pg.wait_for_timeout(400)
        assert [await city('dc'), await quarter('dc')] == ['Washington DC', 'Burleith-Hillandale'], await tags('dc')
        await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
        # Another city: the quarter goes; undone: comes back; emptied: only the city is left
        await pg.evaluate("n => {" + IT + " m.setEdit(it, 'place', { ...m.cur(it, 'place'), city: 'Nantes' }); m.afterEdit([it]); }", 'p9'); assert sorted(await tags('p9')) == ['Vacances', 'Ville/Nantes']
        await pg.evaluate("n => {" + IT + " m.undoChange(it, { f: 'place' }); m.afterEdit([it]); }", 'p9'); assert await quarter('p9') == 'Paris IX'
        await pg.evaluate("n => {" + IT + " m.putQuarter(it, ''); }", 'p9'); assert sorted(await tags('p9')) == ['Vacances', 'Ville/Paris']
        # An arrondissement typed as the city
        await pick('a'); await f.locator('textarea[placeholder="Ville"]').fill('Paris XVIIIe'); await f.locator('button:has-text("Appliquer")').first.click(); await pg.wait_for_timeout(500)
        assert [await city('a'), await quarter('a')] == ['Paris', 'Paris XVIIIe']; await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
        # A keyword put deeper by the user is used for the next photos
        await pg.evaluate("__photoMeta.libPut('tags', 'Ville/New York/Brooklyn', {}, true)"); await pg.evaluate("n => {" + IT + " m.setEdit(it, 'place', { ...m.cur(it, 'place'), city: 'Brooklyn' }); }", 'a'); assert await tags('a') == ['Ville/New York/Brooklyn'], await tags('a')
        # Names of a position
        pts = {'glover': (38.922, -77.077), 'tenleytown': (38.948, -77.08), 'bethesda': (38.984, -77.094), 'lyon': (45.7597, 4.8499), 'marseille': (43.25, 5.38), 'flatbush': (40.65, -73.96), 'osu': (5.558, -0.182), 'accra': (5.57, -0.18),
               'p9': (48.8771, 2.3374), 'p15': (48.84, 2.2928), 'p1': (48.8626, 2.3363), 'bercy': (48.8383, 2.3820), 'saint-mande': (48.842, 2.4186), 'neuilly': (48.884, 2.268), 'arlington': (38.88, -77.1)}
        z = dict(zip(pts, await pg.evaluate("p => __photoMeta.etGeo({ type: 'geoZones', points: p })", list(map(list, pts.values()))))); print({k: (v['city'], v.get('part')) for k, v in z.items()})
        assert [z[k]['city'] for k in pts] == ['Washington', 'Washington', 'Bethesda', 'Lyon', 'Marseille', 'Brooklyn', 'Accra', 'Accra', 'Paris', 'Paris', 'Paris', 'Paris', 'Saint-Mandé', 'Neuilly-sur-Seine', 'Arlington']
        assert z['osu']['part'] == 'Osu' and z['p1']['part'].startswith('Paris 01 ') and z['bercy']['part'].startswith('Paris 12 ')
        assert 'Osu' in await pg.evaluate("__photoMeta.etGeo({ type: 'geoParts', lat: 5.57, lon: -0.18 })")
        assert await pg.evaluate("c => __photoMeta.geoName('FR', c)", z['p1']['part']) in ('Paris I', 'Paris Ier')
        assert await pg.evaluate("['Paris XV', 'Paris 15 Vaugirard'].map(c => __photoMeta.deptOf({ city: c, state: '', country: 'France', countryCode: 'FR' }))") == ['Paris', 'Paris']
        assert not errs, errs
        await b.close(); print('t_district OK')
asyncio.run(main())
