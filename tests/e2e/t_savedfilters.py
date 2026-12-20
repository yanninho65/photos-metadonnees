"""Saved filters and "keyword containing": a text matched in any keyword level or person (case and accents
ignored), with or without; the filters saved under a name in the library ('filters', synchronized online),
applied again from the Filtres sheet or the library, renamed and deleted. Grouping by folder shows the folder's name."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg']

async def shown(pg):
    return await pg.evaluate("[...new Set([...document.querySelectorAll('#grid .card .nm')].map(e => e.title))].sort()")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 1000})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.removeItem('pm.group'); localStorage.removeItem('pm.lib')")
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('Vacances 2026', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('Vacances 2026', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('3 photos')", timeout=90000)
        await pg.evaluate("""() => { const M = __photoMeta, by = n => M.state.items.find(i => i.name === n);
            M.setEdit(by('IMG_0001.heic'), 'tags', ['Auteurs/Yann', 'Famille']);
            M.setEdit(by('IMG_0002.heic'), 'tags', ['Lieux/Paris']);
            M.setEdit(by('PHOTO_0003.jpg'), 'tags', ['Coauteur']);
            M.afterEdit(M.state.items); }""")

        # Grouping by folder: the folder's name, not "(dossier ouvert)"
        await pg.evaluate("__photoMeta.setFacet({ group: 'folder' })")
        heads = await pg.evaluate("[...document.querySelectorAll('#grid .ghead')].map(h => h.textContent)")
        print('heads:', heads); assert any('Vacances 2026' in h for h in heads) and not any('dossier ouvert' in h for h in heads), heads
        await pg.evaluate("__photoMeta.setFacet({ group: '' })")

        # Keyword containing « auteur » (case and accents ignored)
        await pg.click('#btn-filter'); await pg.wait_for_selector('#filterdlg[open]')
        assert await pg.locator("#facet-saved").count() == 0 and "null" not in await pg.inner_text("#filterdlg")  # nothing saved, no filter: no section
        await pg.fill('#facet-words input', 'AUTÉUR'); await pg.click('#facet-words button:text-is("Avec")')
        assert await shown(pg) == ['IMG_0001.heic', 'PHOTO_0003.jpg'], await shown(pg)
        # Save it
        await pg.fill('#facet-saved input', 'Avec auteur'); await pg.click('#facet-saved button:has-text("Enregistrer ce filtre")')
        lib = await pg.evaluate("__photoMeta.lib().filters")
        print('saved:', lib); assert lib['Avec auteur']['f']['has']['words'] == [{'q': 'AUTÉUR', 'not': False}] and 'contenant' in lib['Avec auteur']['s']
        assert await pg.locator('#facet-saved .fchip.on:has-text("Avec auteur")').count() == 1
        # "Sans": replaces the same text
        await pg.fill('#facet-words input', 'auteur'); await pg.click('#facet-words button:text-is("Sans")')
        assert await shown(pg) == ['IMG_0002.heic'], await shown(pg)
        await pg.fill('#facet-saved input', 'Sans auteur'); await pg.click('#facet-saved button:has-text("Enregistrer ce filtre")')
        # Clear, then apply the saved one from its chip
        await pg.click('#filterdlg button:has-text("Tout effacer")')
        assert len(await shown(pg)) == 3
        await pg.locator('#facet-saved .fchip:has-text("Avec auteur")').click()
        assert await shown(pg) == ['IMG_0001.heic', 'PHOTO_0003.jpg'], await shown(pg)
        await pg.keyboard.press('Escape')

        # Library ▸ Filtres: list, apply, rename, delete
        await pg.evaluate("__photoMeta.setFacet({ missing: [], any: false, has: null, group: '' })")
        await pg.evaluate("__photoMeta.openLibrary('filters')")
        txt = await pg.inner_text('#libdlg')
        print('library:', txt.replace('\n', ' | ')[:300]); assert 'Avec auteur' in txt and 'Sans auteur' in txt
        await pg.locator('#libdlg li:has-text("Sans auteur") button.more').click()
        await pg.locator('dialog[open] button:has-text("Appliquer")').click()
        await pg.wait_for_timeout(300)
        assert await shown(pg) == ['IMG_0002.heic'], await shown(pg)
        await pg.evaluate("__photoMeta.openLibrary('filters')")
        await pg.locator('#libdlg li:has-text("Sans auteur") button.more').click()
        await pg.locator('dialog[open] button:has-text("Renommer")').click()
        await pg.fill('#libdlg li input', 'Sans auteur connu'); await pg.keyboard.press('Enter')
        await pg.wait_for_timeout(200)
        names = await pg.evaluate("Object.entries(__photoMeta.lib().filters).filter(([k, v]) => !v.del).map(([k]) => k).sort()")
        print('names:', names); assert names == ['Avec auteur', 'Sans auteur connu'], names
        await pg.locator('#libdlg li:has-text("Avec auteur") button.more').click()
        await pg.locator('dialog[open] button:has-text("Supprimer")').click()
        await pg.wait_for_timeout(200)
        names = await pg.evaluate("Object.entries(__photoMeta.lib().filters).filter(([k, v]) => !v.del).map(([k]) => k)")
        assert names == ['Sans auteur connu'], names
        assert not errs, errs
        print('t_savedfilters OK')
        await b.close()

asyncio.run(main())
