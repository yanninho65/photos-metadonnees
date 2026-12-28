"""Bibliothèque ▸ Mots-clés: « Épingler » puts a keyword first with its sub-keywords, follows a rename, taken off. « Voir la photo » of Vérifier,
then Agrandir: the photo stays large; Back → edit view → Vérifier. Usage: python3 tests/e2e/t_pins.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M, D, P = '__photoMeta', '#libdlg', '#pinnedtags'
INIT = 'window.__mockIndex = ' + json.dumps({'rows': [[i, f'mock:DCIM/P{i}.jpg', 'DCIM/', f'P{i}.jpg', 'image/jpeg', 5631, 1766000000, 0, 4000, 3000, 0, i,
    {'ExifIFD:DateTimeOriginal': '2025:12:24 10:00:00', 'XMP-digiKam:TagsList': ['Lieux/France/Paris']}] for i in (1, 2, 3)], 'gone': [], 'excl': [], 'seq': 3}) + '; window.__mockAll = true;'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 840}, has_touch=True, is_mobile=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === 3'); await pg.wait_for_timeout(800)
        await pg.evaluate(f"['Fête/Noël', 'Divers'].forEach(t => {M}.libPut('tags', t, {{}}))"); await pg.evaluate(f"{M}.openLibrary('tags')")
        nodes = lambda s: pg.evaluate("s => [...document.querySelectorAll(s + ' .node')].map(n => n.dataset.path)", s)
        async def menu(sel, label): await pg.click(sel + ' .more'); await pg.click(f'dialog.sheet[open] .sheetbtn:has-text("{label}")'); await pg.wait_for_timeout(200)
        assert not await pg.locator(P).count(); await pg.click(D + ' [data-k=foldall]'); await menu(D + ' .node[data-path="Lieux/France"]', 'Épingler')
        assert await nodes(P) == ['Lieux/France'] and 'Lieux' in await pg.inner_text(P + ' .node')
        await menu(D + ' .node[data-path="Fête"]', 'Épingler'); assert await nodes(P) == ['Fête', 'Lieux/France']
        low = '#libdlg #pinnedtags ~ .card2:not(.rules)'; await pg.click(D + ' [data-k=foldall]') if await pg.get_attribute(D + ' [data-k=foldall]', 'title') == 'Tout déplier' else None
        assert await nodes(low) == ['Divers'], await nodes(low) # « Lieux » held only « France »
        assert await nodes(P) == ['Fête', 'Fête/Noël', 'Lieux/France', 'Lieux/France/Paris']; await pg.click(D + ' [data-k=foldall]')
        assert await pg.evaluate("document.querySelector('#pinnedtags').getBoundingClientRect().bottom <= document.querySelector('#pinnedtags').nextElementSibling.getBoundingClientRect().top")
        await pg.tap(P + ' .node[data-path="Lieux/France"] .tw'); assert await nodes(P) == ['Fête', 'Lieux/France', 'Lieux/France/Paris']; await pg.screenshot(path='tests/output/pins.png')
        await pg.click(D + ' [data-k=foldall]'); await pg.click(D + ' [data-k=foldall]'); assert await nodes(P) == ['Fête', 'Lieux/France'], 'folded with the tree'
        await menu(P + ' .node[data-path="Fête"]', 'Renommer'); await pg.fill(P + ' .inline textarea', 'Fêtes'); await pg.keyboard.press('Enter'); await pg.click('dialog.sheet[open] .cancel'); await pg.wait_for_timeout(300); assert await nodes(P) == ['Fêtes', 'Lieux/France'], await nodes(P)
        await pg.click(D + ' .dock [data-k=search]'); await pg.keyboard.type('noel'); await pg.wait_for_timeout(300); assert not await pg.locator(P).count(); await pg.evaluate(f"{M}.back()"); await pg.click(D + ' .facetbar button.icon')
        # A pinned keyword inside another one: shown once
        await pg.evaluate(f"{M}.libPut('tags', 'Lieux/Ghana', {{}})"); await menu(low + ' .node[data-path="Lieux"]', 'Épingler'); await pg.tap(P + ' .node[data-path="Lieux"] .tw'); assert await nodes(P) == ['Fêtes', 'Lieux/France', 'Lieux', 'Lieux/Ghana'], await nodes(P)
        assert await nodes(low) == ['Divers']
        # Several at once: unpinned, then pinned
        async def pick(l):
            await pg.click(D + ' .dock [data-k=pick]')
            for t in l: await pg.click(f'{D} .node[data-path="{t}"] label')
        await pick(['Lieux', 'Fêtes']); assert await pg.inner_text('.libpick [data-k=pin]') == 'Désépingler'; await pg.screenshot(path='tests/output/pins_pick.png')
        assert await pg.evaluate("(() => { const l = [...document.querySelectorAll('.libpick .acts button')].map(b => b.getBoundingClientRect()); return new Set(l.map(r => Math.round(r.top + r.height / 2))).size === 1 && l.every(r => r.right <= innerWidth); })()"), 'one line'
        await pg.click('.libpick [data-k=pin]'); await pg.wait_for_timeout(200); assert await nodes(P) == ['Lieux/France'] and not await pg.locator('.libpick').count(), await nodes(P)
        await pick(['Divers', 'Fêtes']); await pg.click('.libpick [data-k=pin]'); await pg.wait_for_timeout(200); assert await nodes(P) == ['Divers', 'Fêtes', 'Lieux/France'], await nodes(P); assert 'Lieux' in await nodes(low) and 'Divers' not in await nodes(low)
        await menu(P + ' .node[data-path="Divers"]', 'Désépingler')
        await menu(P + ' .node[data-path="Fêtes"]', 'Désépingler'); await menu(P + ' .node[data-path="Lieux/France"]', 'Désépingler'); assert not await pg.locator(P).count()
        # « Changements enregistrés »: own fold, kept, apart from the button of the bar
        await pg.evaluate(f"{M}.lib().tags['Vieux'] = {{ t: Date.now(), del: 1, rule: {{ to: 'Neuf', kids: 'Neuf' }} }}; {M}.openLibrary('tags')"); R = D + ' .card2.rules'; assert await pg.locator(R + ' li').count() >= 1
        await pg.click(R + ' .pfold'); assert await pg.locator(R + ' li').count() == 0 and 'Changements enregistrés (' in await pg.inner_text(R); await pg.locator(R).scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/pins_rules.png')
        for _ in range(2): await pg.click(D + ' [data-k=foldall]'); assert await pg.locator(R + ' li').count() == 0
        await pg.evaluate(f"{M}.openLibrary('authors'); {M}.openLibrary('tags')"); assert await pg.locator(R + ' li').count() == 0; await pg.click(R + ' .phead b'); assert await pg.locator(R + ' li').count() >= 1
        for _ in range(2): await pg.click(D + ' [data-k=foldall]'); assert await pg.locator(R + ' li').count() >= 1
        await pg.evaluate("document.querySelector('#libdlg').close()")
        # Vérifier → photo → Agrandir
        big = lambda: pg.evaluate(f"{M}.state.view === 'big' && !document.body.classList.contains('m-edit') && !document.querySelector('dialog[open]')")
        await pg.evaluate(f"(() => {{ const i = {M}.state.items[1]; {M}.setEdit(i, 'title', 'Ã©tÃ©'); {M}.afterEdit([i]); }})()")
        await pg.evaluate(f"{M}.openCheck()"); await pg.wait_for_selector('#checkdlg .ckthumb'); await pg.locator('#checkdlg .ckthumb').first.click(); await pg.wait_for_timeout(300)
        await pg.click('#panel button:has-text("Agrandir")'); await pg.wait_for_timeout(500); assert await big(), 'large'; await pg.screenshot(path='tests/output/pins_big.png')
        await pg.click('#tab-edit'); await pg.wait_for_timeout(200); await pg.click('#tab-edit'); await pg.wait_for_timeout(300); assert await big(), 'large again after the edit view'
        await pg.evaluate(f"{M}.back()"); await pg.wait_for_timeout(300); assert await pg.evaluate(f"{M}.state.view") == 'grid' and not await pg.locator('#checkdlg').count(); await pg.evaluate(f"{M}.back()"); await pg.wait_for_selector('#checkdlg .ckthumb')
        assert not errs, errs; await b.close(); print('OK')
asyncio.run(main())
