"""Filter « Avec des modifications »: photos with changes not written yet; a photo saved or undone leaves at once; phone: those to be saved apart from those
waiting for the next charge. Usage: python3 tests/e2e/t_waitfilter.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
IDX = {'rows': [[i + 1, f'mock:DCIM/{i + 1}', 'DCIM/', f'P{i:02}.jpg', 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i + 1, {}] for i in range(6)], 'gone': [], 'excl': [], 'seq': 6}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True); pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.add_init_script(path='tests/e2e/mock_native.js'); await pg.add_init_script(f"window.__mockIndex = {json.dumps(IDX)}; window.__mockAll = true; window.__mockNightSave = true;")
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta && __photoMeta.state.items.length === 6'); await pg.wait_for_timeout(700)
        await pg.evaluate("async () => { for (const k of ['faceAuto', 'checkAuto', 'dupAuto']) localStorage.setItem('pm.' + k, '0'); const d = new Uint8Array(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer()); for (let i = 1; i <= 6; i++) __mockFs.set('DCIM/' + i, { data: d, mtime: 1766000000000 }); }")
        edit = lambda i: pg.evaluate("(i) => { const l = __photoMeta.state.items.filter(x => i.includes(x.mid)); for (const it of l) __photoMeta.setEdit(it, 'title', 'x' + it.mid); __photoMeta.afterEdit(l); }", i)
        shown = lambda: pg.evaluate("__photoMeta.filteredItems().map(i => i.mid).sort()")
        chips = lambda: pg.locator('#facet-wait .fchip').all_inner_texts()
        async def opened(): await pg.evaluate('__photoMeta.openFilters()'); await pg.wait_for_selector('#facet-wait')
        async def closed(): await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
        await edit([1, 2]); await pg.click('#btn-save'); await pg.click('dialog.ask[open] .sheetbtn:has-text("prochaine charge")'); await pg.wait_for_function('__photoMeta.nq.items.size === 2'); await pg.wait_for_timeout(400)
        await edit([3, 4]); await opened(); c = await chips(); assert len(c) == 4, c
        await pg.click('#facet-wait .fchip:has-text("En attente")'); assert await shown() == [1, 2, 3, 4], await shown()
        await pg.locator('#facet-wait').scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/waitfilter.png')
        await pg.click('#facet-wait .fchip:has-text("prochaine charge")'); assert await shown() == [1, 2]
        await pg.click('#facet-wait .fchip:has-text("À enregistrer")'); assert await shown() == [3, 4]
        await closed(); assert 'Modifications à enregistrer' in await pg.inner_text('#facetbar')
        await edit([5]); assert await shown() == [3, 4, 5]
        await pg.evaluate("(() => { const m = __photoMeta, it = m.state.items.find(x => x.mid === 5); m.undoChange(it, { f: 'title' }); m.afterEdit([it]); })()"); assert await shown() == [3, 4]
        await pg.click('#btn-save'); await pg.click('dialog.ask[open] .sheetbtn:has-text("maintenant")'); await pg.wait_for_function('!__photoMeta.state.saving && !__photoMeta.filteredItems().length', timeout=60000)
        await opened(); await pg.click('#facet-wait .fchip:has-text("Toutes")'); assert len(await shown()) == 6
        assert not errs, errs
        await b.close(); print('t_waitfilter OK')
asyncio.run(main())
