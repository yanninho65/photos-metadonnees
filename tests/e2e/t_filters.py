"""Grid filters ("Filtres"): photos missing a value (people, keywords, place parts, time zone…),
combining criteria, edited photos leaving the list at once (still selected), and grouping
(keyword, city, time zone) with group headers that select and fold."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg', 'PXL_0007.MP.jpg']

def sec(title):
    return f'#panel section:has(h3:text-is("{title}"))'

async def shown(pg):
    return await pg.evaluate("[...new Set([...document.querySelectorAll('#grid .card .nm')].map(e => e.title))].sort()")

async def chip(pg, box, label):
    # chips by their label (box: '#facet-group' for the grouping sheet, else the missing values of the Filtres sheet)
    scope = '#groupdlg #facet-group' if box == '#facet-group' else '#filterdlg .fsec'
    await pg.locator(f'{scope} .fchip').filter(has=pg.locator(f'span:text-is("{label}")')).first.click()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 1000})
        logs = []
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.removeItem('pm.group')")
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('filt', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('filt', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('4 photos')", timeout=90000)
        # Known values: A has everything, B a person and a city without region, C keywords only, D nothing
        await pg.evaluate("""() => { const M = __photoMeta, by = n => M.state.items.find(i => i.name === n);
            const a = by('IMG_0001.heic'), b = by('IMG_0002.heic'), c = by('PHOTO_0003.jpg'), d = by('PXL_0007.MP.jpg');
            for (const it of [a, b, c, d]) { for (const f of ['tags', 'faces', 'place', 'offset', 'gps']) M.setEdit(it, f, f === 'tags' || f === 'faces' ? [] : f === 'place' ? { sublocation: '', city: '', state: '', country: '', countryCode: '' } : f === 'gps' ? null : ''); }
            M.setEdit(a, 'tags', ['Lieux/Paris', 'Personnes/Marine', 'Famille']); M.setEdit(a, 'offset', '+01:00');
            M.setEdit(a, 'place', { sublocation: 'Tour Eiffel', city: 'Paris', state: 'Île-de-France', country: 'France', countryCode: 'FR' });
            M.setEdit(b, 'tags', ['Personnes/Céleste']); M.setEdit(b, 'offset', '-05:00');
            M.setEdit(b, 'place', { sublocation: '', city: 'Washington', state: '', country: 'États-Unis', countryCode: 'US' });
            M.setEdit(c, 'tags', ['Famille']);
            M.afterEdit([a, b, c, d]); }""")
        assert await pg.inner_text('#btn-filter') == 'Filtrer'

        # --- Missing people
        await pg.click('#btn-filter')
        await pg.wait_for_selector('#filterdlg[open]')
        txt = await pg.inner_text('#filterdlg')
        print('dialog:', txt.replace('\n', ' | ')[:400])
        assert 'Personnes\n2' in txt and 'Fuseau horaire\n2' in txt and 'Région\n3' in txt, txt
        await chip(pg, '.fsec:first-of-type', 'Personnes')
        assert await shown(pg) == ['PHOTO_0003.jpg', 'PXL_0007.MP.jpg'], await shown(pg)
        # + missing keywords: both criteria
        await chip(pg, '.fsec:first-of-type', 'Mots-clés')
        assert await shown(pg) == ['PXL_0007.MP.jpg'], await shown(pg)
        # at least one
        await pg.click('#facet-any button:text-is("Au moins un")')
        assert await shown(pg) == ['IMG_0002.heic', 'PHOTO_0003.jpg', 'PXL_0007.MP.jpg'], await shown(pg)
        await pg.click('#filterdlg button:has-text("Tout effacer")')
        assert len(await shown(pg)) == 4
        # region only (place parts are separate): B has a city but no region
        await chip(pg, '.fsec:first-of-type', 'Région')
        assert await shown(pg) == ['IMG_0002.heic', 'PHOTO_0003.jpg', 'PXL_0007.MP.jpg'], await shown(pg)
        await chip(pg, '.fsec:first-of-type', 'Région')
        await chip(pg, '.fsec:first-of-type', 'Ville')
        assert await shown(pg) == ['PHOTO_0003.jpg', 'PXL_0007.MP.jpg'], await shown(pg)
        await chip(pg, '.fsec:first-of-type', 'Ville')
        # time zone
        await chip(pg, '.fsec:first-of-type', 'Fuseau horaire')
        assert await shown(pg) == ['PHOTO_0003.jpg', 'PXL_0007.MP.jpg'], await shown(pg)
        await pg.click('#filterdlg .frow button:has-text("Voir")')
        assert 'Sans : fuseau horaire · 2 photos' in await pg.inner_text('#facetbar'), await pg.inner_text('#facetbar')
        assert (await pg.inner_text('#btn-filter')).replace('\n', '') == 'Filtrer1'

        # Select all, set a time zone: the photos leave the list at once, still selected
        await pg.keyboard.press('Control+a')
        assert await pg.evaluate('__photoMeta.state.selected.size') == 2
        await pg.evaluate("""() => { const M = __photoMeta; const its = M.state.items.filter(i => M.state.selected.has(i.id));
            for (const it of its) M.setEdit(it, 'offset', '+02:00'); M.afterEdit(its); }""")
        assert await shown(pg) == [], await shown(pg)
        assert 'Actualiser' not in await pg.inner_text('#facetbar'), await pg.inner_text('#facetbar')
        assert await pg.evaluate('__photoMeta.state.selected.size') == 2
        assert '2 photos' in await pg.inner_text('#panel')
        assert 'Aucune photo ne correspond' in await pg.inner_text('#grid')
        await pg.click('#facetbar button[title="Retirer les filtres"]')
        assert len(await shown(pg)) == 4 and await pg.is_hidden('#facetbar')

        # --- Grouping by keyword: A in two groups, D in "Sans mot-clé"; people keywords are not keywords
        await pg.click('#btn-group')
        await chip(pg, '#facet-group', 'Mot-clé')
        assert 'Mot-clé' in await pg.inner_text('#btn-group')
        await pg.click('#groupdlg .frow button:has-text("Fermer")')
        heads = await pg.eval_on_selector_all('#grid .ghead', "es => es.map(e => e.querySelector('.gt').textContent + '=' + e.querySelector('.gn').textContent)")
        print('keyword groups:', heads)
        assert heads == ['Famille=2', 'Lieux › Paris=1', 'Sans mot-clé=2'], heads
        assert await pg.locator('#grid .card').count() == 5
        # select a group, then fold it
        await pg.click('#grid .ghead:has(.gt > span:text-is("Famille")) .gsel')
        sel = await pg.evaluate("__photoMeta.state.items.filter(i => __photoMeta.state.selected.has(i.id)).map(i => i.name).sort()")
        assert sel == ['IMG_0001.heic', 'PHOTO_0003.jpg'], sel
        assert await pg.get_attribute('#grid .ghead:has(.gt > span:text-is("Famille")) .gsel', 'aria-pressed') == 'true'
        assert (await pg.inner_text('#grid .ghead:has(.gt > span:text-is("Famille")) .gsel')).strip() == ''
        assert '2 photos' in await pg.inner_text('#panel')
        # a photo shown twice is selected on both cards
        assert await pg.locator('#grid .card.sel').count() == 3
        await pg.click('#grid .ghead:has(.gt > span:text-is("Famille")) .gt')
        assert await pg.locator('#grid .card').count() == 3
        assert await pg.eval_on_selector('#grid .ghead >> nth=0', 'e => e.classList.contains("folded")')
        await pg.click('#grid .ghead:has(.gt > span:text-is("Famille")) .gt')
        assert await pg.locator('#grid .card').count() == 5
        # edit a keyword: the photo moves to its new group at once
        await pg.evaluate("""() => { const M = __photoMeta, d = M.state.items.find(i => i.name === 'PXL_0007.MP.jpg');
            M.setEdit(d, 'tags', ['Famille']); M.afterEdit([d]); }""")
        assert 'Actualiser' not in await pg.inner_text('#facetbar')
        heads = await pg.eval_on_selector_all('#grid .ghead', "es => es.map(e => e.querySelector('.gt').textContent + '=' + e.querySelector('.gn').textContent)")
        assert heads == ['Famille=3', 'Lieux › Paris=1', 'Sans mot-clé=1'], heads
        # Shift+click range in display order
        await pg.click('#grid .card >> nth=0')
        await pg.click('#grid .card >> nth=2', modifiers=['Shift'])
        assert await pg.evaluate('__photoMeta.state.selected.size') == 3

        # --- City (with country), person, time zone
        await pg.evaluate("__photoMeta.setFacet({ group: 'city' })")
        heads = await pg.eval_on_selector_all('#grid .ghead .gt', "es => es.map(e => e.textContent)")
        assert heads == ['Paris, France', 'Washington, États-Unis', 'Sans ville'], heads
        await pg.evaluate("__photoMeta.setFacet({ group: 'person' })")
        heads = await pg.eval_on_selector_all('#grid .ghead .gt', "es => es.map(e => e.textContent)")
        assert heads == ['Céleste', 'Marine', 'Sans personne'], heads
        await pg.evaluate("__photoMeta.setFacet({ group: 'offset' })")
        heads = await pg.eval_on_selector_all('#grid .ghead .gt', "es => es.map(e => e.textContent)")
        print('zone groups:', heads)
        assert heads == ['UTC−5', 'UTC+1', 'UTC+2'], heads
        # filter + group together
        await pg.evaluate("__photoMeta.setFacet({ missing: ['people'] })")
        assert 'Sans : personnes · Regroupées par fuseau horaire · 2 photos' in await pg.inner_text('#facetbar')
        # grouping is remembered
        assert await pg.evaluate("localStorage.getItem('pm.group')") == 'offset'

        # Phone layout: bar and button fit
        await pg.set_viewport_size({'width': 400, 'height': 800})
        await pg.wait_for_timeout(200)
        assert await pg.is_visible('#btn-filter') and await pg.is_visible('#facetbar')
        box = await pg.locator('#fbar').bounding_box()
        assert box['width'] <= 400 and box['y'] + box['height'] <= 800, box
        await pg.screenshot(path='output/filters_phone.png')
        await pg.set_viewport_size({'width': 1400, 'height': 1000})
        await pg.click('#btn-filter'); await pg.wait_for_timeout(150)
        await pg.screenshot(path='output/filters_dialog.png')
        await pg.keyboard.press('Escape')
        await pg.screenshot(path='output/filters_grid.png')

        print('logs:', logs)
        assert not logs, logs
        print('OK')
        await b.close()

asyncio.run(main())
