"""Collapsible panel sections (state kept across selections and reloads, pending-change dot, fold/unfold all)
and the address search of the Localisation section (Nominatim mocked; Photon fallback; offline cities)."""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'PHOTO_0003.jpg']

def sec(title):
    return f'#panel section:has(h3:text-is("{title}"))'

NOMINATIM = [{
    'lat': '48.8606', 'lon': '2.3376', 'name': 'Musée du Louvre', 'category': 'tourism', 'type': 'museum',
    'address': {'tourism': 'Musée du Louvre', 'house_number': '99', 'road': 'Rue de Rivoli', 'suburb': 'Quartier Saint-Germain-l\'Auxerrois',
                'city': 'Paris', 'state': 'Île-de-France', 'country': 'France', 'country_code': 'fr'}}]
PHOTON = {'features': [{'geometry': {'coordinates': [-77.0365, 38.8977]}, 'properties': {
    'name': 'White House', 'housenumber': '1600', 'street': 'Pennsylvania Avenue Northwest', 'city': 'Washington',
    'state': 'District of Columbia', 'country': 'États-Unis', 'countrycode': 'US'}}]}

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1400, 'height': 1000})
        mode = {'nominatim': 'ok'}
        async def nominatim(route):
            if mode['nominatim'] == 'fail': await route.fulfill(status=503, body='busy')
            else: await route.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps(NOMINATIM))
        await ctx.route('https://nominatim.openstreetmap.org/**', nominatim)
        await ctx.route('https://photon.komoot.io/**', lambda r: r.fulfill(status=200, content_type='application/json',
            headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps(PHOTON)))
        await ctx.route('https://*.tile.openstreetmap.org/**', lambda r: r.abort())
        pg = await ctx.new_page()
        logs = []
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))

        async def load():
            await pg.goto(URL)
            await pg.wait_for_function('window.__photoMeta')
            await pg.evaluate("""async (names) => {
                const root = await navigator.storage.getDirectory();
                try { await root.removeEntry('sect', { recursive: true }); } catch {}
                const d = await root.getDirectoryHandle('sect', { create: true });
                for (const n of names) {
                    const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                    const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
                }
                await __photoMeta.loadFolder(d); }""", NAMES)
            await pg.wait_for_function("document.querySelector('#status').textContent.includes('2 photos')", timeout=90000)

        await pg.goto(URL); await pg.evaluate("localStorage.removeItem('pm.collapsed')")
        await load()
        await pg.click('.card >> nth=0')
        await pg.wait_for_selector(sec('Mots-clés'))
        assert await pg.is_visible(f'{sec("Mots-clés")} textarea')

        # Collapse one section by touching its title
        await pg.click(f'{sec("Mots-clés")} h3')
        assert not await pg.is_visible(f'{sec("Mots-clés")} textarea')
        assert await pg.get_attribute(f'{sec("Mots-clés")} h3', 'aria-expanded') == 'false'
        h = await pg.eval_on_selector(sec('Mots-clés'), 'e => e.getBoundingClientRect().height')
        print('collapsed height:', h); assert h < 70, h

        # Stays collapsed when another photo is selected, and after a reload
        await pg.click('.card >> nth=1')
        assert not await pg.is_visible(f'{sec("Mots-clés")} textarea')
        await load()
        await pg.click('.card >> nth=0')
        await pg.wait_for_selector(sec('Mots-clés'))
        assert not await pg.is_visible(f'{sec("Mots-clés")} textarea'), 'collapsed state not kept after reload'

        # A pending change in a collapsed section shows the dot
        assert not await pg.is_visible(f'{sec("Mots-clés")} .sdot')
        await pg.evaluate("() => { const it = __photoMeta.state.items.find(i => i.name === 'IMG_0001.heic'); __photoMeta.setEdit(it, 'tags', ['Test']); }")
        await pg.click('.card >> nth=1'); await pg.click('.card >> nth=0')
        assert await pg.is_visible(f'{sec("Mots-clés")} .sdot'), 'pending dot missing'
        # Keyboard toggles too
        await pg.focus(f'{sec("Mots-clés")} h3'); await pg.keyboard.press('Enter')
        assert await pg.is_visible(f'{sec("Mots-clés")} textarea')
        assert not await pg.is_visible(f'{sec("Mots-clés")} .sdot')

        # Fold all: the last section (Renommer) comes close to the top; unfold all
        await pg.click('#panel .secttools button[title="Tout replier"]')
        n_open = await pg.evaluate("[...document.querySelectorAll('#panel section[data-title]')].filter(s => !s.classList.contains('closed')).length")
        assert n_open == 0, n_open
        assert await pg.locator('#panel .secttools [data-k=foldall]').count() == 1 and await pg.get_attribute('#panel .secttools [data-k=foldall]', 'title') == 'Tout déplier'
        top = await pg.eval_on_selector(sec('Renommer'), 'e => e.getBoundingClientRect().top')
        print('Renommer top when all folded:', top); assert top < 1000
        await pg.click(f'{sec("Mots-clés")} h3')
        await pg.wait_for_timeout(600); await pg.screenshot(path='tests/output/sections_folded.png')
        await pg.click(f'{sec("Mots-clés")} h3')
        await pg.click(f'{sec("Renommer")} h3')
        assert await pg.is_visible(f'{sec("Renommer")} textarea >> nth=0')
        await pg.click('#panel .secttools button[title="Tout déplier"]')
        n_closed = await pg.evaluate("document.querySelectorAll('#panel section.closed').length")
        assert n_closed == 0, n_closed

        # Address search (Nominatim)
        loc = sec('Localisation')
        await pg.fill(f'{loc} input[type=search]', '99 rue de Rivoli, Paris')
        await pg.press(f'{loc} input[type=search]', 'Enter')
        await pg.wait_for_selector(f'{loc} .results .res')
        txt = await pg.inner_text(f'{loc} .results')
        print('results:', txt.replace('\n', ' | '))
        assert 'Adresses et lieux' in txt and 'Musée du Louvre, 99 Rue de Rivoli' in txt
        await pg.click(f'{loc} .results .res >> nth=0')
        vals = await pg.eval_on_selector_all(f'{loc} .grid3 input, {loc} .grid2 textarea', 'els => els.map(e => e.value)')
        print('fields:', vals)
        assert vals[0] == '48.8606' and vals[1] == '2.3376'
        assert vals[3:] == ['Musée du Louvre, 99 Rue de Rivoli', '', 'Paris', 'Paris', 'Île-de-France', 'France', 'FR'], vals
        await pg.click(f'{loc} button[title="Appliquer la localisation"]')
        ed = await pg.evaluate("__photoMeta.state.items.find(i => i.name === 'IMG_0001.heic').edits")
        print('edits:', ed.get('gps'), ed.get('place'))
        assert ed['gps']['lat'] == 48.8606 and ed['place']['sublocation'] == 'Musée du Louvre, 99 Rue de Rivoli'

        await pg.wait_for_timeout(300)
        while await pg.locator('dialog.sheet[open] .cancel').count(): await pg.click('dialog.sheet[open] .cancel'); await pg.wait_for_timeout(200) # new names: no keyword wanted
        # Nominatim unavailable: Photon answers
        mode['nominatim'] = 'fail'
        await pg.fill(f'{loc} input[type=search]', '1600 Pennsylvania Avenue, Washington')
        await pg.press(f'{loc} input[type=search]', 'Enter')
        await pg.wait_for_selector(f'{loc} .results .res:has-text("White House")')
        await pg.click(f'{loc} .results .res >> nth=0')
        vals = await pg.eval_on_selector_all(f'{loc} .grid2 textarea', 'els => els.map(e => e.value)')
        print('photon fields:', vals)
        assert vals == ['White House, 1600 Pennsylvania Avenue Northwest', '', 'Washington', '', 'District of Columbia', 'États-Unis', 'US'], vals

        # A city name still lists the offline cities
        await pg.fill(f'{loc} input[type=search]', 'Lyon')
        await pg.press(f'{loc} input[type=search]', 'Enter')
        await pg.wait_for_selector(f'{loc} .results .rhead:text-is("Villes")', timeout=60000)

        # No Internet at all: offline cities only, with a note
        await ctx.unroute('https://photon.komoot.io/**')
        await ctx.route('https://photon.komoot.io/**', lambda r: r.abort())
        await pg.fill(f'{loc} input[type=search]', 'Marseille')
        await pg.press(f'{loc} input[type=search]', 'Enter')
        await pg.wait_for_selector(f'{loc} .results :text("seules les villes")', timeout=60000)
        assert await pg.locator(f'{loc} .results .res:has-text("Marseille")').count() >= 1
        await pg.screenshot(path='tests/output/sections.png')

        assert not logs, logs
        print('OK')
        await b.close()

asyncio.run(main())
