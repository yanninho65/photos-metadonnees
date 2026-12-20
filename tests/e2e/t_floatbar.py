"""Floating bar over the thumbnails (search, Filtrer, Regrouper with the sort, select / deselect all) and the
Sous-dossiers switch of the header (remembered, reads the open folder again, asks first when edits are pending)."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'

async def names(pg):
    return await pg.evaluate("[...new Set([...document.querySelectorAll('#grid .card .nm')].map(e => e.title))].sort()")

async def wait_count(pg, n):
    await pg.wait_for_function(f"!__photoMeta.state.loading && __photoMeta.state.items.length === {n} && __photoMeta.state.items.every(i => i.meta)", timeout=90000)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 900})
        logs, dialogs = [], []
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        async def on_dialog(d):
            dialogs.append(d.message); await d.dismiss()
        pg.on('dialog', lambda d: asyncio.ensure_future(on_dialog(d)))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.removeItem('pm.recursive'); localStorage.removeItem('pm.sort'); localStorage.removeItem('pm.group')")
        await pg.reload(); await pg.wait_for_function('window.__photoMeta')
        assert await pg.is_hidden('#fbar'), 'no folder: no floating bar'
        assert await pg.is_visible('#subdirs') and not await pg.is_checked('#opt-recursive')
        await pg.evaluate("""async () => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('fb', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('fb', { create: true }), sub = await d.getDirectoryHandle('sous', { create: true });
            for (const [dir, n] of [[d, 'IMG_0001.heic'], [d, 'PHOTO_0003.jpg'], [sub, 'IMG_0002.heic']]) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await dir.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""")
        await wait_count(pg, 2)
        assert await pg.is_visible('#fbar')

        # --- Sous-dossiers: on → the folder is read again with its sub-folder, remembered; off → back to 2
        await pg.click('#subdirs')
        await wait_count(pg, 3)
        assert await names(pg) == ['IMG_0001.heic', 'PHOTO_0003.jpg', 'sous/IMG_0002.heic'], await names(pg)
        assert await pg.evaluate("localStorage.getItem('pm.recursive')") == '1'
        await pg.click('#subdirs')
        await wait_count(pg, 2)
        # pending edits: asks, and refusing keeps the folder, the edits and the switch as they were
        await pg.evaluate("() => { const M = __photoMeta, it = M.state.items[0]; M.setEdit(it, 'title', 'Essai'); M.afterEdit([it]); }")
        await pg.click('#subdirs'); await pg.wait_for_timeout(300)
        assert dialogs and 'ne sont pas enregistrées' in dialogs[-1], dialogs
        assert not await pg.is_checked('#opt-recursive')
        assert await pg.evaluate("__photoMeta.state.items.length") == 2
        assert await pg.evaluate("__photoMeta.state.items[0].edits.title") == 'Essai'
        await pg.evaluate("() => { const M = __photoMeta, it = M.state.items[0]; M.setEdit(it, 'title', it.meta.title); M.afterEdit([it]); }")
        await pg.click('#subdirs')
        await wait_count(pg, 3)

        # --- Search: opens a field in the bar, filters, Escape clears and closes
        assert await pg.is_hidden('#fsearch')
        await pg.click('#btn-search')
        assert await pg.is_visible('#fsearch') and await pg.evaluate("document.activeElement.id") == 'filter'
        await pg.keyboard.type('0003')
        assert await names(pg) == ['PHOTO_0003.jpg'], await names(pg)
        await pg.screenshot(path='output/floatbar_search.png')
        await pg.keyboard.press('Escape')
        assert await pg.is_hidden('#fsearch') and await pg.input_value('#filter') == ''
        assert len(await names(pg)) == 3

        # --- Select all / deselect all
        assert (await pg.inner_text('#btn-all')).strip() == 'Tout sélectionner'
        await pg.click('#btn-all')
        assert await pg.evaluate('__photoMeta.state.selected.size') == 3
        assert (await pg.inner_text('#btn-all')).strip() == 'Tout désélectionner'
        await pg.click('#btn-all')
        assert await pg.evaluate('__photoMeta.state.selected.size') == 0
        assert (await pg.inner_text('#btn-all')).strip() == 'Tout sélectionner'

        # --- Regrouper: grouping and sort, remembered
        await pg.click('#btn-group'); await pg.wait_for_selector('#groupdlg[open]')
        await pg.locator('#groupdlg #facet-group .fchip').filter(has=pg.locator('span:text-is("Dossier")')).click()
        heads = await pg.eval_on_selector_all('#grid .ghead .gt', "es => es.map(e => e.textContent)")
        assert heads == ['fb', 'sous'], heads
        await pg.click('#sort-seg button:text-is("Date")')
        assert await pg.evaluate("__photoMeta.state.sort") == 'date' and await pg.evaluate("localStorage.getItem('pm.sort')") == 'date'
        await pg.click('#groupdlg .frow button:has-text("Fermer")')
        assert 'Dossier' in await pg.inner_text('#btn-group')
        assert await pg.eval_on_selector('#btn-group', 'e => e.classList.contains("on")')
        # grouping is not counted as a filter
        assert (await pg.inner_text('#btn-filter')).strip() == 'Filtrer'
        await pg.screenshot(path='output/floatbar_desktop.png')

        # --- Hidden in the large view
        await pg.click('#grid .card >> nth=0')
        await pg.evaluate("__photoMeta.setView('big')")
        assert await pg.is_hidden('#fbar')
        await pg.evaluate("__photoMeta.setView('grid')")
        assert await pg.is_visible('#fbar')

        # --- Phone: the bar fits, buttons big enough, above the floating Save group when edits are pending
        await pg.set_viewport_size({'width': 380, 'height': 780})
        await pg.wait_for_timeout(200)
        box = await pg.locator('#fbar').bounding_box()
        assert box['x'] >= 0 and box['x'] + box['width'] <= 380 and box['y'] + box['height'] <= 780, box
        for bid in ['#btn-search', '#btn-filter', '#btn-group', '#btn-all']:
            bb = await pg.locator(bid).bounding_box()
            assert bb['width'] >= 70 and bb['height'] >= 48, (bid, bb)
        await pg.evaluate("() => { const M = __photoMeta, it = M.state.items[0]; M.setEdit(it, 'title', 'Essai'); M.afterEdit([it]); }")
        await pg.wait_for_timeout(100)
        fb, sg = await pg.locator('#fbar').bounding_box(), await pg.locator('#savegroup').bounding_box()
        assert fb['y'] + fb['height'] <= sg['y'] + 1, (fb, sg)
        await pg.screenshot(path='output/floatbar_phone.png')
        await pg.click('#btn-search')
        await pg.screenshot(path='output/floatbar_phone_search.png')

        print('logs:', logs)
        assert not logs, logs
        print('OK')
        await b.close()

asyncio.run(main())
