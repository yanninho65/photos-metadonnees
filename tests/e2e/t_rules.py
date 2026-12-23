"""Rules of the Filtres sheet (field + condition + value; all of them or at least one), saved with a filter
(and an older saved "keyword containing" filter turned into a rule), and the simple view (V): the editable
data of one photo on one screen, pending edits marked, previous / next."""
import asyncio, sys
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg', 'PXL_0007.MP.jpg']

async def shown(pg):
    return await pg.evaluate("[...new Set([...document.querySelectorAll('#grid .card .nm')].map(e => e.title))].sort()")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 1000})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await auto_ask(pg)
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.removeItem('pm.group')")
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('regles', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('regles', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('4 photos')", timeout=90000)
        # Two photos "taken with the S26", one of them already has a phone keyword
        await pg.evaluate("""() => { const M = __photoMeta, by = n => M.state.items.find(i => i.name === n);
            for (const it of M.state.items) it.meta.camera = 'Autre appareil';
            by('IMG_0001.heic').meta.camera = 'samsung SM-S947B Galaxy S26'; by('IMG_0002.heic').meta.camera = 'samsung SM-S947B Galaxy S26';
            M.setEdit(by('IMG_0001.heic'), 'tags', ['Téléphones/S26', 'Famille']);
            M.setEdit(by('IMG_0002.heic'), 'tags', ['Famille']);
            M.setEdit(by('PHOTO_0003.jpg'), 'rating', 4);
            M.afterEdit(M.state.items); }""")
        await pg.click('#btn-filter'); await pg.wait_for_selector('#filterdlg[open]')
        # Rule 1: Appareil contient « s26 »
        await pg.click('#facet-rules button:has-text("Ajouter une règle")')
        r = '#facet-rules .rule'
        await pg.locator(r).nth(0).locator('select').nth(0).select_option('camera')
        await pg.locator(r).nth(0).locator('input').fill('s26'); await pg.locator(r).nth(0).locator('input').press('Enter')
        assert await shown(pg) == ['IMG_0001.heic', 'IMG_0002.heic'], await shown(pg)
        # Rule 2: Mots-clés ne contient pas « telephone » (accents ignored)
        await pg.click('#facet-rules button:has-text("Ajouter une règle")')
        await pg.locator(r).nth(1).locator('select').nth(1).select_option('not')
        await pg.locator(r).nth(1).locator('input').fill('telephone'); await pg.locator(r).nth(1).locator('input').press('Enter')
        assert await shown(pg) == ['IMG_0002.heic'], await shown(pg)
        assert await pg.locator(f'{r} .cnt').nth(1).inner_text() == '3'
        # At least one
        await pg.click('#facet-rules .seg button:has-text("Au moins une")')
        assert len(await shown(pg)) == 4, await shown(pg)
        await pg.click('#facet-rules .seg button:has-text("Toutes les règles")')
        # Note au moins ★★★ (+ « n'a pas » on keywords: parent includes children)
        await pg.locator(r).nth(1).locator('select').nth(1).select_option('isnot')
        await pg.locator(r).nth(1).locator('input').fill('Téléphones'); await pg.locator(r).nth(1).locator('input').press('Enter')
        assert await shown(pg) == ['IMG_0002.heic'], await shown(pg)
        summary = await pg.inner_text('#facetbar')
        print('bar:', summary); assert 'Appareil contient « s26 » et Mots-clés n\'a pas « Téléphones »' in summary, summary
        # Save it, clear, apply again
        await pg.fill('#facet-saved input', 'S26 sans mot-clé'); await pg.click('#facet-saved button:has-text("Enregistrer ce filtre")')
        saved = await pg.evaluate("__photoMeta.lib().filters['S26 sans mot-clé']")
        assert saved['f']['rules']['list'] == [{'f': 'camera', 'op': 'has', 'v': 's26'}, {'f': 'tags', 'op': 'isnot', 'v': 'Téléphones'}], saved
        await pg.click('#filterdlg button:has-text("Tout effacer")')
        assert len(await shown(pg)) == 4 and await pg.locator(r).count() == 0
        await pg.locator('#facet-saved .fchip:has-text("S26 sans mot-clé")').click()
        assert await shown(pg) == ['IMG_0002.heic'], await shown(pg)
        # An older saved filter (keyword containing) becomes a rule
        await pg.evaluate("""() => { const L = __photoMeta.lib(); L.filters['Ancien'] = { t: Date.now(), f: { missing: [], any: false, group: '',
            has: { minRating: 0, from: '', to: '', tags: [], words: [{ q: 'famille', not: true }], camera: null, near: null } }, s: 'x' }; }""")
        await pg.click('#filterdlg button:has-text("Tout effacer")')
        await pg.locator('#facet-saved .fchip:has-text("Ancien")').click()
        assert await shown(pg) == ['PHOTO_0003.jpg', 'PXL_0007.MP.jpg'], await shown(pg)
        assert await pg.locator(f'{r} input').input_value() == 'famille'
        await pg.click('#filterdlg button:has-text("Tout effacer")')
        await pg.keyboard.press('Escape')

        # Simple view
        await pg.evaluate("() => { const M = __photoMeta; M.state.selected.clear(); M.state.selected.add(M.state.items.find(i => i.name === 'IMG_0001.heic').id); M.state.anchor = [...M.state.selected][0]; M.renderPanel(); }")
        await pg.click('#panel button[data-k="simple"]')
        await pg.wait_for_selector('#simpledlg[open]')
        txt = await pg.inner_text('#simpledlg')
        print('simple:', txt.replace('\n', ' | ')[:400])
        for k in ['Date et heure', 'Fuseau horaire', 'Appareil', 'Mots-clés', 'Ville', 'Position GPS', 'IMG_0001.heic', 'Téléphones › S26', 'Galaxy S26']:
            assert k in txt, k
        assert await pg.locator('#simpledlg .rawrow.dirty:has-text("Mots-clés")').count() == 1
        assert await pg.locator('#simpledlg .rawrow.dirty:has-text("Titre")').count() == 0
        await pg.keyboard.press('ArrowRight')
        assert 'IMG_0001.heic' not in await pg.inner_text('#simpledlg')
        await pg.keyboard.press('Escape')
        await pg.wait_for_function("!document.querySelector('#simpledlg')")
        await pg.keyboard.press('v')
        await pg.wait_for_selector('#simpledlg[open]')
        await pg.keyboard.press('Escape')
        # Phone width
        await pg.set_viewport_size({'width': 412, 'height': 900})
        await pg.evaluate("__photoMeta.openSimple()")
        await pg.wait_for_selector('#simpledlg[open]')
        w = await pg.evaluate("document.querySelector('#simpledlg').getBoundingClientRect().width")
        assert w <= 412, w
        assert not errs, errs
        print('t_rules OK')
        await b.close()

asyncio.run(main())
