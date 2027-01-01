"""« Déplacer le dossier » where a folder of that name is already: merge, all at once or some sub-folders left. Usage: python3 tests/e2e/t_mergedir.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
DIRS = ['Commune/2026', 'Commune/2026/26-05-01 Lyon', 'Commune/2026/26-06-02 Rome', 'Commune/2026/26-07-03 Secret', 'Commune/2026/26-08-04 Seul', 'Normale/2026', 'Normale/2026/26-05-01 Lyon', 'Normale/2026/26-06-02 Rome', 'Normale/2026/26-07-03 Secret', 'Autre/2025', 'Commune/2024', 'Normale/2024']
rows = [[n + 1, f'mock:{r}/P{n}.jpg', r + '/', f'P{n}.jpg', 'image/jpeg', 5631, 1766000000 + n, 0, 64, 48, 0, n + 1, {}] for n, r in enumerate(DIRS)]
INIT = 'window.__mockAll = true; window.__mockHidden = ["Normale/2026/26-07-03 Secret"]; window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {len(rows)}')
        D = '#mergedlg'; rels = lambda: pg.evaluate('__photoMeta.state.items.map(i => i.rel).sort()'); was = await rels()
        async def move(rel, to):
            await pg.evaluate(f'void __photoMeta.openMoveFolder({json.dumps(rel)})'); await pg.wait_for_selector('#movedlg[open]')
            await pg.click(f'#movedlg label.lbl[title="{to}"]'); await pg.click('#movedlg .frow button:has-text("Déplacer")')
        # sub-folders of the same name listed, ticked but the one that would hide its photos; cancelled: nothing moves
        await move('Commune/2026', 'Normale'); await pg.wait_for_selector(D + '[open]')
        assert await pg.evaluate("[...document.querySelectorAll('#mergedlg [data-p]')].map(x => [x.dataset.p, x.querySelector('input').checked])") == [['26-05-01 Lyon', True], ['26-06-02 Rome', True], ['26-07-03 Secret', False]]
        assert await pg.inner_text(D + ' [data-k="ok"]') == 'Fusionner (2 / 3)' and 'masqué' in await pg.inner_text(D); await pg.screenshot(path='tests/output/mergedir.png')
        assert await pg.evaluate("(() => { const d = document.querySelector('#mergedlg'); return d.scrollWidth <= d.clientWidth + 1; })()")
        await pg.click(D + ' .frow .ghost'); await pg.wait_for_timeout(200); assert await rels() == was and await pg.evaluate('!window.__mockMerged')
        # one left where it is
        await move('Commune/2026', 'Normale'); await pg.click(D + ' [data-p="26-06-02 Rome"] input'); await pg.click(D + ' [data-k="ok"]')
        await pg.wait_for_selector('.toast:has-text("2 sous-dossiers laissés en place")'); assert '3 photos' in await pg.inner_text('.toast:has-text("laissés")')
        assert await pg.evaluate('__mockMerged') == [['Commune/2026', 'Normale/2026', ['26-07-03 Secret', '26-06-02 Rome']]]
        r = await rels(); assert len(r) == len(was) and [x for x in r if x.startswith('Commune/2026')] == ['Commune/2026/26-06-02 Rome', 'Commune/2026/26-07-03 Secret'], r
        # all at once
        await move('Commune/2026', 'Normale'); await pg.click(D + ' [data-k="all"]'); assert await pg.inner_text(D + ' [data-k="ok"]') == 'Tout fusionner'; await pg.click(D + ' [data-k="ok"]')
        await pg.wait_for_function("!__photoMeta.state.items.some(i => i.rel.startsWith('Commune/2026'))"); assert len(await rels()) == len(was)
        # no sub-folder in common: one question; no folder of that name: moved as before
        await move('Commune/2024', 'Normale'); await pg.click('dialog.ask .sheetbtn:has-text("Fusionner")'); await pg.wait_for_function("!__photoMeta.state.items.some(i => i.rel === 'Commune/2024')")
        n = await pg.evaluate('__mockMerged.length'); await move('Autre/2025', 'Normale'); await pg.wait_for_function("__photoMeta.state.items.some(i => i.rel === 'Normale/2025')"); assert await pg.evaluate('__mockMerged.length') == n

        assert not errs, errs
        print('OK t_mergedir'); await b.close()
asyncio.run(main())
