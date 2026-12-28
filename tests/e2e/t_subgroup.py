"""Grouping inside the groups (Regrouper ▸ Puis par): headers, order, fold, select, menu, search bubble, kept, saved filters.
Usage: python3 tests/e2e/t_subgroup.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M = '__photoMeta'; rows = []
for i, (c, d, t) in enumerate([('Ghana', '2024:05:01', ['A', 'B']), ('France', '2025:01:02', []), ('Ghana', '2025:03:04', ['A']), ('France', '2024:06:07', ['B']), ('', '2025:08:09', []), ('Ghana', '2024:05:20', [])], 1):
    rows.append([i, f'mock:DCIM/P{i}.jpg', 'DCIM/', f'P{i}.jpg', 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, {'ExifIFD:DateTimeOriginal': d + ' 10:00:00', 'XMP-digiKam:TagsList': t, **({'XMP-photoshop:Country': c} if c else {})}])
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for phone in (True, False):
            ctx = await b.new_context(**({'viewport': {'width': 384, 'height': 832}, 'is_mobile': True, 'has_touch': True} if phone else {'viewport': {'width': 1400, 'height': 850}})); errs = []
            await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';')
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); ready = lambda: pg.wait_for_function(f'window.{M} && {M}.state.items.length === {len(rows)}'); await pg.goto(URL); await ready()
            grid = lambda: pg.evaluate("[...document.querySelectorAll('#grid .ghead, #grid .card')].map(e => e.matches('.card') ? __photoMeta.state.byId.get(+e.dataset.id).name.slice(0, 2) : (e.matches('.sub') ? '- ' : '# ') + e.querySelector('.gt').innerText.trim() + ' ' + e.querySelector('.gn').innerText)")
            pick = lambda box, k: pg.click(f'#groupdlg #{box} [data-k="{k}"]'); shot = lambda n: pg.screenshot(path=f'tests/output/sub_{n}_{"phone" if phone else "pc"}.png')
            await pg.click('#btn-group'); await pick('facet-group', 'country'); assert await pg.locator('#facet-sub [data-k=country]').count() == 0; await pick('facet-sub', 'year'); await pg.click('#sort-seg [data-v=date]'); await pg.click('#sortdir-seg [data-dir=asc]'); await shot('sheet'); await pg.click('#groupdlg [data-k=close]')
            g = await grid(); print(g); assert g == ['# France 2', '- 2024 1', 'P4', '- 2025 1', 'P2', '# Ghana 3', '- 2024 2', 'P1', 'P6', '- 2025 1', 'P3', '# Sans pays 1', '- 2025 1', 'P5'], g; await shot('grid')
            assert await pg.evaluate(f"{M}.state.byId.size && [...document.querySelectorAll('#grid .card')].map(c => +c.dataset.pos).join()") == '0,1,2,3,4,5'
            # Fold a sub-group, a group, everything; select a sub-group
            await pg.click('.ghead.sub >> nth=2'); assert (await grid())[5:9] == ['# Ghana 3', '- 2024 2', '- 2025 1', 'P3']; await pg.click('.ghead:not(.sub) >> nth=1'); assert (await grid())[5:7] == ['# Ghana 3', '# Sans pays 1']
            await pg.click('#foldslot [data-k=foldall]'); assert await grid() == g; await pg.click('#foldslot [data-k=foldall]'); assert await grid() == ['# France 2', '# Ghana 3', '# Sans pays 1']; await pg.click('#foldslot [data-k=foldall]')
            await pg.click('.ghead.sub >> nth=2 >> .gsel'); assert await pg.evaluate(f"[...{M}.state.selected].map(i => {M}.state.byId.get(i).name).sort()") == ['P1.jpg', 'P6.jpg']
            assert await pg.evaluate("[...document.querySelectorAll('.ghead')].map(h => h.querySelector('.gsel').classList.contains('on')).indexOf(true)") == 4; await pg.evaluate("document.querySelector('.gsel.on').click()"); await pg.evaluate(f"{M}.state.selected.clear()")
            # Keywords inside: a photo in two sub-groups counts once in its group
            await pg.reload(); await ready(); assert await grid() == g, 'kept'
            await pg.click('#btn-group'); await pick('facet-sub', 'tag'); assert await pg.is_visible('#facet-grouptags'); await pg.click('#groupdlg [data-k=close]'); x = await grid(); print(x); i = x.index('# Ghana 3'); assert x[i + 1] == '- A 2' and '- B 1' in x[i:] and '- Sans mot-clé 1' in x[i:]
            # The category inside chosen as the group: nothing inside any more; ungrouped: none
            await pg.click('#btn-group'); await pick('facet-group', 'tag'); assert await pg.evaluate("document.querySelector('#facet-sub .fchip.on').innerText.trim()") == 'Aucun'; await pick('facet-sub', 'month'); await pg.click('#groupdlg [data-k=ungroup]'); assert await pg.locator('#facet-sub').count() == 0; await pg.click('#groupdlg [data-k=close]'); assert not any(l[0] in '#-' for l in await grid())
            assert not errs, errs; await ctx.close()
        await b.close(); print('OK')
asyncio.run(main())
