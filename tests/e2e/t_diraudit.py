"""« Noms de dossiers » (Vue, app): same name, close names, merge, rename, ignore. Usage: python3 tests/e2e/t_diraudit.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
DIRS = ['DCIM/Camera', 'DCIM/Noël 2019', 'Photos/noel_2019', 'Photos/noel_2019/Soir', '2019/Été', '2020/Été', '2019/07', '2020/07', 'Voyages/Vacances Rome', 'Voyages/Vacances Paris', 'Voyages/vacances-Oslo',
  'Tri/2021-07-14 Feu', 'Tri/20210714_120000', 'Tri/2021-08 Mer', 'Seul', 'Bali', 'Bali/Bali plage', 'A/Mer/Plage', 'B/Mer/Plage', 'Prive/Seul', 'Tours/Tours',
  'Voyages/Vacance à Rome', 'Voyages/Rome (1)', 'Tri/Week-end Lyon', 'Divers/Weekend Lyon', 'Divers/Noël 2020', 'Divers/Lyon 2018', 'Divers/2018 Lyon', 'X/Anniversaire/Matin', 'Y/Anniversiare/Matin']
rows = []
for i, r in enumerate(DIRS):
    for j in range(3 if r == 'DCIM/Noël 2019' else 1):
        n = len(rows) + 1; rows.append([n, f'mock:{r}/P{n}.jpg', r + '/', f'P{n}.jpg', 'image/jpeg', 5631, 1766000000 + n, 0, 64, 48, 0, n, {}])
INIT = 'window.__mockIndex = ' + json.dumps({'rows': [r for r in rows if not r[2].startswith('Prive')], 'gone': [], 'excl': ['Prive/'], 'seq': len(rows)}) + ';'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: errs.append('dialog ' + d.message))
        await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {len(rows) - 1}')
        A = "(() => { const a = __photoMeta.folderAudit(), f = (l) => l.map(g => [g.k, [...g.l].sort()]); return { same: f(a.same), near: f(a.near) }; })()"
        a = await pg.evaluate(A); print(json.dumps(a, ensure_ascii=False, indent=1))
        same = {k: l for k, l in a['same']}; near = [l for k, l in a['near']]
        assert set(same) == {'noel 2019', 'ete', 'mer', 'tours'}, same.keys() # « Matin »: settled with the folders they are in
        # not Rome / Paris / Oslo, not another year, not other dates, not Bali / Bali plage
        ROME = ['Voyages/Vacance à Rome', 'Voyages/Vacances Rome']
        assert sorted(near) == sorted([ROME, ['Divers/Weekend Lyon', 'Tri/Week-end Lyon'], ['Divers/2018 Lyon', 'Divers/Lyon 2018'], ['X/Anniversaire', 'Y/Anniversiare']]), near
        N = 'near|' + next(k for k, l in a['near'] if l == ROME)
        await pg.click('#fbar [data-k="view"], #btn-view') if await pg.locator('#btn-view').count() else await pg.click('#fbar button:has-text("Vue")')
        await pg.click('#place-chips [data-k="dirs"]'); D = '#dirauditdlg'; await pg.wait_for_selector(D + '[open]'); await pg.wait_for_timeout(300)
        assert await pg.evaluate(f"(() => {{ const d = document.querySelector('{D}'); return d.scrollWidth <= d.clientWidth + 1; }})()")
        await pg.screenshot(path='tests/output/diraudit.png')
        g = lambda k: f'{D} [data-g="{k}"]'; r = lambda k, q: f'{g(k)} [data-p="{q}"]'
        # photos of a folder, and back
        await pg.click(r('same|noel 2019', 'DCIM/Noël 2019') + ' .use'); await pg.wait_for_function('__photoMeta.state.pick && __photoMeta.state.pick.ids.size === 3')
        await pg.evaluate('__photoMeta.back()'); await pg.wait_for_selector(D + '[open]')
        # merge: cancelled, then done (sub-folders follow)
        M = r('same|noel 2019', 'DCIM/Noël 2019') + ' [data-k="merge"]'
        assert '(1)' in await pg.inner_text(M); await pg.click(M); await pg.wait_for_selector('dialog.ask[open]'); await pg.screenshot(path='tests/output/diraudit_ask.png')
        await pg.click('dialog.ask .sheetbtn.cancel'); await pg.wait_for_timeout(200); assert await pg.evaluate('!window.__mockMerged')
        await pg.click(M); await pg.click('dialog.ask .sheetbtn:has-text("Fusionner")')
        await pg.click('dialog[open] .sheetbtn:has-text("Ouvrir le réglage")')
        await pg.wait_for_function("window.__mockMerged && __photoMeta.state.items.some(i => i.rel === 'DCIM/Noël 2019/Soir')")
        assert await pg.evaluate('__mockMerged') == [['Photos/noel_2019', 'DCIM/Noël 2019']]
        await pg.wait_for_function(f"!document.querySelector('{g('same|noel 2019')}')"); assert await pg.locator(D + '[open]').count() == 1
        # a folder inside the other: only upwards
        assert await pg.is_disabled(r('same|tours', 'Tours/Tours') + ' [data-k="merge"]') and await pg.is_enabled(r('same|tours', 'Tours') + ' [data-k="merge"]')
        # no name proposed; renamed by hand
        assert not await pg.locator(D + ' [data-k="wish"]').count()
        await pg.click(r('same|ete', '2019/Été') + ' [data-k="ren"]'); assert await pg.input_value('.asktext input') == 'Été'
        await pg.fill('.asktext input', 'Plein été'); await pg.click('.asktext [data-k="ok"]'); await pg.wait_for_function(f"!document.querySelector('{g('same|ete')}')")
        # an error is told, nothing moves
        await pg.evaluate("window.__mockMergeError = 'refus'"); await pg.click(r(N, 'Voyages/Vacances Rome') + ' [data-k="merge"]'); await pg.click('dialog.ask .sheetbtn:has-text("Fusionner")')
        await pg.wait_for_selector('.toast.error:has-text("refus")'); assert await pg.evaluate("__photoMeta.state.items.some(i => i.rel === 'Voyages/Vacance à Rome')")
        # pending changes: no merge
        await pg.evaluate("window.__mockMergeError = null; (() => { const m = __photoMeta, it = m.state.items.find(i => i.rel === 'B/Mer/Plage'); m.setEdit(it, 'title', 'x'); m.afterEdit([it]); })()")
        n = await pg.evaluate('__mockMerged.length'); await pg.click(r('same|mer', 'A/Mer') + ' [data-k="merge"]'); await pg.wait_for_timeout(200); assert await pg.evaluate('__mockMerged.length') == n and not await pg.locator('dialog.ask[open]').count()
        await pg.evaluate("(() => { const m = __photoMeta, it = m.state.items.find(i => i.rel === 'B/Mer/Plage'); m.setEdit(it, 'title', ''); m.afterEdit([it]); })()")
        # ignored: kept when a folder above is renamed; taken back
        await pg.click(g(N) + ' [data-k="no"]'); await pg.click(g('same|mer') + ' [data-k="no"]')
        assert await pg.locator(g(N)).count() == 0 and await pg.locator(g('same|mer')).count() == 0
        await pg.evaluate("void __photoMeta.renameFolder('A')"); await pg.fill('.asktext input', 'Atlantique'); await pg.click('.asktext [data-k="ok"]'); await pg.wait_for_function("__photoMeta.state.items.some(i => i.rel === 'Atlantique/Mer/Plage')")
        assert 'mer' not in [x[0] for x in (await pg.evaluate(A))['same']]
        await pg.locator(D + ' .xrow').first.scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/diraudit_end.png')
        await pg.click(D + ' .xrow:has-text("Rome") button'); await pg.wait_for_selector(g(N))
        assert not errs, errs
        print('OK t_diraudit'); await b.close()
asyncio.run(main())
