"""Keywords that come with their sub-keywords (Bibliothèque ▸ ⋮): field, picker, rename, photos already there;
chip « En commun » of the section Mots-clés (several photos)."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg']
SEC = '#panel section:has(h3:text-is("Mots-clés"))'
box = lambda p: f'#tagpickdlg label.lbl[title="{p}"] input'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 1000}); logs = []
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate("localStorage.clear()")
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory(); try { await root.removeEntry('uptags', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('uptags', { create: true });
            for (const n of names) { const buf = await (await fetch('fixtures/' + n)).arrayBuffer(); const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(buf); await w.close(); }
            await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('3 photos')", timeout=90000)
        tags = lambda i: pg.evaluate("i => __photoMeta.cur(__photoMeta.state.byId.get(+document.querySelectorAll('#grid .card')[i].dataset.id), 'tags') || []", i)
        async def add(t): await pg.fill(f'{SEC} textarea', t); await pg.press(f'{SEC} textarea', 'Enter')
        async def menu(path, label):
            await pg.click(f'#libdlg .node[data-path="{path}"] .more'); await pg.click(f'dialog .sheetbtn:has-text("{label}")')
        async def library():
            await pg.evaluate("__photoMeta.openLibrary('tags')"); await pg.wait_for_selector('#libdlg .node')

        # A photo already has a sub-keyword: marked, then asked for the photos
        await pg.click('.card >> nth=0'); await add('Restaurant/McDo')
        assert 'Restaurant' not in await tags(0)
        assert await pg.locator(f'{SEC} [data-k=shared]').count() == 0  # one photo
        await library(); await menu('Restaurant', 'Ajouter avec ses sous-mots-clés')
        await pg.click('dialog.ask .sheetbtn:has-text("Changer aussi")'); await pg.wait_for_selector('dialog.ask', state='detached'); await pg.wait_for_timeout(200)
        assert {'Restaurant', 'Restaurant/McDo'} <= set(await tags(0)), [await tags(i) for i in range(3)]
        assert await pg.locator('#libdlg .lbl.uptag').all_inner_texts() == ['Restaurant 1']
        await pg.screenshot(path='tests/output/uptags_lib.png')
        await pg.evaluate("__photoMeta.closeLibrary && __photoMeta.closeLibrary()")
        if await pg.locator('#libdlg[open]').count(): await pg.keyboard.press('Escape')

        # Typed on another photo; the parent alone can be taken off, and stays off
        await pg.click('.card >> nth=1'); await add('Restaurant/Quick/Lyon')
        t = await tags(1); assert 'Restaurant' in t and 'Restaurant/Quick' not in t, t
        await pg.click(f'{SEC} .chip[title="Restaurant"] .x'); assert 'Restaurant' not in await tags(1)
        await add('Fleur'); assert 'Restaurant' not in await tags(1)

        # Picker: the parent follows the tick, and goes with it
        await pg.click('.card >> nth=2'); await pg.click(f'{SEC} .pickbtn'); await pg.click('#tagpickdlg button[title="Tout déplier"]')
        assert 'uptag' in await pg.get_attribute('#tagpickdlg label.lbl[title="Restaurant"]', 'class')
        await pg.click(box('Restaurant/McDo')); assert await pg.is_checked(box('Restaurant'))
        await pg.click(box('Restaurant')); assert await pg.is_checked(box('Restaurant'))
        assert '2 à ajouter' in await pg.inner_text('#tagpickdlg .picksum')
        await pg.click(box('Restaurant/McDo')); assert not await pg.is_checked(box('Restaurant'))
        await pg.click(box('Restaurant/McDo')); await pg.screenshot(path='tests/output/uptags_pick.png')
        await pg.click('#tagpickdlg button:has-text("Appliquer")'); await pg.wait_for_selector('#tagpickdlg', state='detached')
        assert {'Restaurant', 'Restaurant/McDo'} <= set(await tags(2))

        # A sub-keyword taken off: the parent too, if agreed, only when no other sub-keyword is left
        async def ask(label): await pg.click(f'dialog.ask button:has-text("{label}")'); await pg.wait_for_selector('dialog.ask', state='detached'); await pg.wait_for_timeout(200)
        x = lambda t: pg.click(f'{SEC} .chip[title="{t}"] .x')
        await add('Restaurant/KFC'); await x('Restaurant/KFC'); await pg.wait_for_timeout(300)
        assert await pg.locator('dialog.ask').count() == 0 and 'Restaurant' in await tags(2)
        await x('Restaurant/McDo'); await pg.wait_for_selector('dialog.ask'); await pg.screenshot(path='tests/output/uptags_ask.png')
        await ask('Garder'); assert 'Restaurant' in await tags(2)
        await add('Restaurant/McDo'); await x('Restaurant/McDo'); await ask('Retirer aussi'); assert not [t for t in await tags(2) if 'Resto' in t or 'Restaurant' in t]
        await add('Restaurant/McDo'); await pg.click(f'{SEC} .pickbtn'); await pg.click(box('Restaurant/McDo')); await pg.click('#tagpickdlg button:has-text("Appliquer")')
        await ask('Retirer aussi'); assert 'Restaurant' not in await tags(2) and await pg.locator('#tagpickdlg').count() == 0
        await add('Restaurant/McDo')

        # En commun
        await pg.click('.card >> nth=1'); await add('Commun'); await pg.keyboard.press('Escape')
        await pg.evaluate("document.activeElement.blur()"); await pg.keyboard.press('Control+a')
        for x in ['Commun']: await add(x)
        n = await pg.locator(f'{SEC} .chip').count(); assert await pg.locator(f'{SEC} .chip.partial').count() > 0
        await pg.screenshot(path='tests/output/uptags_all.png')
        await pg.click(f'{SEC} [data-k=shared]')
        assert await pg.locator(f'{SEC} .chip.partial').count() == 0 and 0 < await pg.locator(f'{SEC} .chip').count() < n
        assert 'closed' not in (await pg.get_attribute(SEC, 'class') or '')
        await pg.screenshot(path='tests/output/uptags_shared.png')
        await pg.set_viewport_size({'width': 400, 'height': 860}); await pg.evaluate("document.querySelector('#tab-edit').click()"); await pg.wait_for_timeout(400)
        await pg.locator(SEC).scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/uptags_phone.png')
        await pg.set_viewport_size({'width': 1400, 'height': 1000})
        await pg.click(f'{SEC} [data-k=shared]'); assert await pg.locator(f'{SEC} .chip').count() == n

        # The mark follows a rename; taken off, nothing is added any more
        await pg.evaluate("__photoMeta.relocateTag ? __photoMeta.relocateTag('Restaurant', 'Resto') : 0")
        if await pg.evaluate("!__photoMeta.relocateTag"):
            await library(); await pg.click('#libdlg .node[data-path="Restaurant"] .more'); await pg.click('dialog .sheetbtn:has-text("Renommer")')
            await pg.fill('#libdlg .inline textarea', 'Resto'); await pg.press('#libdlg .inline textarea', 'Enter')
        await pg.click('dialog.ask .sheetbtn:has-text("Changer aussi")')
        await pg.click('dialog button:has-text("Ne pas enregistrer")')
        assert await pg.evaluate("[...__photoMeta.autoMem().up]") == ['Resto']
        # Sub-keyword deleted in the library: asked too
        await library(); await pg.click('#libdlg [title="Tout déplier"]') if await pg.locator('#libdlg .node[data-path="Resto/McDo"]').count() == 0 else None
        await menu('Resto/McDo', 'Supprimer'); await pg.click('dialog.ask .sheetbtn:has-text("Supprimer")'); await pg.click('dialog.ask .sheetbtn:has-text("Changer aussi")')
        await ask('Retirer aussi'); await pg.click('dialog button:has-text("Ne pas enregistrer")')
        assert 'Resto' not in await tags(0) and 'Resto' not in await tags(2)
        await library(); await menu('Resto', 'Ne plus ajouter')
        assert await pg.locator('#libdlg .lbl.uptag').count() == 0 and await pg.evaluate("__photoMeta.autoMem().up.size") == 0
        assert not logs, logs
        print('t_uptags OK'); await b.close()
asyncio.run(main())
