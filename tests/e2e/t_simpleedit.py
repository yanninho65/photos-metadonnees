"""Simple view: a click on an editable row opens the matching panel section for that photo (edit window, map and
faces included), the view refreshes on close. Settings: order of the panel sections and of the simple-view rows."""
import asyncio, sys
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg']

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
        await pg.evaluate("localStorage.removeItem('pm.order.panel'); localStorage.removeItem('pm.order.simple'); localStorage.removeItem('pm.group')")
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('simpleedit', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('simpleedit', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('3 photos')", timeout=90000)
        # Select two photos: the edit window must change only the photo shown in the simple view
        await pg.evaluate("""() => { const M = __photoMeta; M.state.selected = new Set(M.state.items.slice(0, 2).map(i => i.id)); M.renderPanel(); }""")
        await pg.click('#panel button[data-k="simple"]')
        await pg.wait_for_selector('#simpledlg[open]')
        first = await pg.evaluate("__photoMeta.state.items[0].name")
        # Non-editable rows have no click
        assert await pg.locator('#simpledlg .rawrow[data-row="Dossier"].edit').count() == 0
        assert await pg.locator('#simpledlg .rawrow[data-row="Appareil"].edit').count() == 0
        # Title row → "Titre et légende" window
        await pg.click('#simpledlg .rawrow[data-row="Titre"]')
        await pg.wait_for_selector('#editdlg[open]')
        assert 'Titre et légende' in await pg.inner_text('#editdlg .sheethead')
        assert first in await pg.inner_text('#editdlg .sheethead')
        inp = pg.locator('#editdlg label.fl:has-text("Titre") textarea').first
        await inp.fill('Coucher de soleil'); await inp.dispatch_event('change')
        await pg.wait_for_function("document.querySelector('#simpledlg .rawrow.dirty[data-row=\"Titre\"]')")
        assert 'Coucher de soleil' in await pg.inner_text('#simpledlg .rawrow[data-row="Titre"]')
        await pg.click('#editdlg > .frow button')
        await pg.wait_for_function("!document.querySelector('#editdlg')")
        t = await pg.evaluate("__photoMeta.state.items.slice(0, 2).map(i => i.edits.title || null)")
        assert t == ['Coucher de soleil', None], t
        # Keywords row: add a keyword in the window
        await pg.click('#simpledlg .rawrow[data-row="Mots-clés"]')
        await pg.wait_for_selector('#editdlg[open] section.tags')
        await pg.fill('#editdlg section.tags textarea', 'Vacances/Plage')
        await pg.press('#editdlg section.tags textarea', 'Enter')
        await pg.wait_for_function("document.querySelector('#simpledlg .rawrow[data-row=\"Mots-clés\"]').textContent.includes('Plage')")
        await pg.wait_for_function("document.activeElement && document.activeElement.closest('#editdlg') != null", timeout=1000)
        await pg.keyboard.press('Escape')
        await pg.wait_for_function("!document.querySelector('#editdlg')")
        assert await pg.locator('#simpledlg[open]').count() == 1
        # Place row: the map lives in the window; the panel map comes back on close
        await pg.click('#simpledlg .rawrow[data-row="Ville"]')
        await pg.wait_for_selector('#editdlg[open] #map')
        await pg.wait_for_function("__photoMeta.map() && document.querySelector('#editdlg').contains(__photoMeta.map().getContainer())")
        await pg.keyboard.press('Escape')
        await pg.wait_for_function("!document.querySelector('#editdlg')")
        # People row: preview with faces layer
        await pg.click('#simpledlg .rawrow[data-row="Personnes"]')
        await pg.wait_for_selector('#editdlg[open] .faces')
        await pg.keyboard.press('Escape')
        await pg.wait_for_function("!document.querySelector('#editdlg')")
        await pg.keyboard.press('Escape')
        await pg.wait_for_function("!document.querySelector('#simpledlg')")
        assert await pg.evaluate("!!__photoMeta.map() && document.querySelector('#panel').contains(__photoMeta.map().getContainer())")
        # Settings: order of the simple-view rows
        await pg.click('#btn-more'); await pg.click('#moredlg [data-act="order-simple"]')
        await pg.wait_for_selector('#orderdlg[open]')
        async def drag_first(title): # by its handle, above the first row
            g = await pg.locator(f'#orderdlg .orderrow[data-t="{title}"] .grip').bounding_box(); f = await pg.locator('#orderdlg .orderrow').first.bounding_box()
            await pg.mouse.move(g['x'] + 20, g['y'] + 20); await pg.mouse.down(); await pg.mouse.move(g['x'] + 20, g['y'] - 60, steps=4); await pg.mouse.move(g['x'] + 20, f['y'] + 5, steps=8); await pg.mouse.up()
        await drag_first('Mots-clés')
        assert await pg.locator('#orderdlg .orderrow').first.get_attribute('data-t') == 'Mots-clés'
        await pg.click('#orderdlg > .frow button')
        await pg.evaluate("__photoMeta.openSimple()")
        await pg.wait_for_selector('#simpledlg[open]')
        assert await pg.locator('#simpledlg .rawrow').first.get_attribute('data-row') == 'Mots-clés'
        await pg.keyboard.press('Escape')
        # Settings: order of the panel sections
        await pg.click('#btn-more'); await pg.click('#moredlg [data-act="order-panel"]')
        await pg.wait_for_selector('#orderdlg[open]')
        await drag_first('Renommer')
        titles = await pg.evaluate("[...document.querySelectorAll('#panel section[data-title]')].map(s => s.dataset.title)")
        assert titles[0] == 'Renommer', titles
        await pg.click('#orderdlg button[data-k="reset"]')
        titles = await pg.evaluate("[...document.querySelectorAll('#panel section[data-title]')].map(s => s.dataset.title)")
        assert titles[-1] == 'Renommer' and titles[0] == 'Personnes', titles
        assert await pg.evaluate("localStorage.getItem('pm.order.panel')") == '[]'
        await pg.click('#orderdlg > .frow button')
        assert not errs, errs
        print('OK simple-view edit + order')
        await b.close()

asyncio.run(main())
