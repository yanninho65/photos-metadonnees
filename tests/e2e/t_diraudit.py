"""« Noms de dossiers » (Vue, app): same name, close names, merge, rename, ignore. Usage: python3 tests/e2e/t_diraudit.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
DIRS = ['DCIM/Camera', 'DCIM/Noël 2019', 'Photos/noel_2019', 'Photos/noel_2019/Soir', '2019/Été', '2020/Été', '2019/07', '2020/07', 'Voyages/Vacances Rome', 'Voyages/Vacances Paris', 'Voyages/vacances-Oslo',
  'Tri/2021-07-14 Feu', 'Tri/20210714_120000', 'Tri/2021-08 Mer', 'Seul', 'Bali', 'Bali/Bali plage', 'A/Mer/Plage', 'B/Mer/Plage', 'Prive/Seul', 'C/Seul Noël', 'D/seul_noel', 'D/seul_noel', 'E/Mars', 'E/Mars/Prive', 'F/Mars', 'Tours/Tours',
  'Voyages/Vacance à Rome', 'Voyages/Rome (1)', 'Tri/Week-end Lyon', 'Divers/Weekend Lyon', 'Divers/Noël 2020', 'Divers/Lyon 2018', 'Divers/2018 Lyon', 'X/Anniversaire/Matin', 'Y/Anniversiare/Matin',
  'J/19-08-12 Naples', 'J/19-08-13 Naples', 'K/2019-08-12 Naple', 'J/21-08-12 Naples', 'J/22-12-24 Réveillon', 'J/23-12-24 Réveillon', 'J/20-03-01 Zoo', 'J/20-03-01 Zoo Vincennes', 'J/20-03-02 Musée', 'K/2020-03-02 Restaurant',
  *[f'J/18-05-{d:02} Balade' for d in range(1, 13)], 'K/18-05-03 Balades']
rows = []
for i, r in enumerate(DIRS):
    for j in range(3 if r == 'DCIM/Noël 2019' else 1):
        n = len(rows) + 1; rows.append([n, f'mock:{r}/P{n}.jpg', r + '/', f'P{n}.jpg', 'image/jpeg', 5631, 1766000000 + n, 0, 64, 48, 0, n, {}])
INIT = 'window.__mockIndex = ' + json.dumps({'rows': [r for r in rows if 'Prive/' not in r[2]], 'gone': [], 'excl': ['Prive/', 'E/Mars/Prive/'], 'seq': len(rows)}) + ';'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: errs.append('dialog ' + d.message))
        await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {len(rows) - 2}')
        A = "(() => { const a = __photoMeta.folderAudit(), f = (l) => l.map(g => [g.k, [...g.l].sort()]); return { same: f(a.same), near: f(a.near), dated: f(a.dated) }; })()"
        await pg.click('#fbar [data-k="view"], #btn-view') if await pg.locator('#btn-view').count() else await pg.click('#fbar button:has-text("Vue")')
        await pg.click('#btn-tools'); await pg.click('#toolsdlg [data-k="dirs"]'); D = '#dirauditdlg'; await pg.wait_for_selector(D + '[open]'); await pg.wait_for_timeout(300)
        a = await pg.evaluate(A); print(json.dumps(a, ensure_ascii=False, indent=1))
        same = {k: l for k, l in a['same']}; near = [l for k, l in a['near']]
        assert set(same) == {'ete', 'plage', 'matin', 'seul noel'}, same.keys() # last folders only: not Mer (holds Plage), Tours, Noël 2019 (holds Soir)
        # not Rome / Paris / Oslo, not another year, not other dates, not Bali / Bali plage
        ROME = ['Voyages/Vacance à Rome', 'Voyages/Vacances Rome']
        assert sorted(near) == sorted([ROME, ['Divers/Weekend Lyon', 'Tri/Week-end Lyon'], ['Divers/2018 Lyon', 'Divers/Lyon 2018'],
          ['A/Mer/Plage', 'B/Mer/Plage', 'Bali/Bali plage'], ['Voyages/Rome (1)', *ROME], ['C/Seul Noël', 'D/seul_noel', 'Seul'],
          # names starting with a date (year of 2 digits): same title some days apart, not another year; a usual title: same day only
          ['J/19-08-12 Naples', 'J/19-08-13 Naples', 'K/2019-08-12 Naple'], ]), near # a name found in a longer one
        # same date at the start of the name, whatever the title: not again in « Noms proches »
        assert {k: l for k, l in a['dated']} == {'2020-03-01': ['J/20-03-01 Zoo', 'J/20-03-01 Zoo Vincennes'], '2018-05-03': ['J/18-05-03 Balade', 'K/18-05-03 Balades'], '2019-08-12': ['J/19-08-12 Naples', 'K/2019-08-12 Naple'], '2020-03-02': ['J/20-03-02 Musée', 'K/2020-03-02 Restaurant'], '2021-07-14': ['Tri/2021-07-14 Feu', 'Tri/20210714_120000']}, a['dated']
        assert await pg.locator('#dirauditdlg [data-g="date|2020-03-02"] input:checked').count() == 2
        assert await pg.evaluate("[...document.querySelectorAll('#dirauditdlg .flabel')].map(x => x.textContent.trim()).slice(0, 3)") == ['Même nom', 'Même date', 'Noms proches']
        N = 'near|' + next(k for k, l in a['near'] if l == ROME)
        assert await pg.evaluate(f"(() => {{ const d = document.querySelector('{D}'); return d.scrollWidth <= d.clientWidth + 1; }})()")
        await pg.screenshot(path='tests/output/diraudit.png')
        g = lambda k: f'{D} [data-g="{k}"]'; r = lambda k, q: f'{g(k)} [data-p="{q}"]'
        # search: every section, kept on return from the photos
        S = D + ' .frow .findline input'; ids = lambda: pg.evaluate("[...document.querySelectorAll('#dirauditdlg [data-g]')].map(x => x.dataset.g)"); every = await ids()
        await pg.click(D + ' [data-k="find"]'); await pg.keyboard.type('NAPLES'); assert await pg.evaluate(f"document.activeElement === document.querySelector('{S}')")
        assert all('J/19-08-1' in str(x) for x in await pg.evaluate("[...document.querySelectorAll('#dirauditdlg [data-g]')].map(x => [...x.querySelectorAll('[data-p]')].map(y => y.dataset.p).join())")) and len(await ids()) == 2, await ids()
        assert not await pg.locator('#dir-last').count() and not await pg.locator(D + ' .frow .gfold').count(); await pg.screenshot(path='tests/output/diraudit_find.png')
        await pg.click(D + ' .use >> nth=0'); await pg.wait_for_selector(D, state='detached'); await pg.evaluate('__photoMeta.back()'); await pg.wait_for_selector(D + '[open]'); assert await pg.input_value(S) == 'NAPLES' and len(await ids()) == 2
        await pg.fill(S, 'zzz'); assert 'Aucun résultat' in await pg.inner_text(D)
        await pg.evaluate('__photoMeta.back()'); assert await ids() == every and not await pg.is_visible(S) and await pg.locator(D + ' .frow .gfold').count() == 1
        await pg.click(D + ' [data-k="find"]'); await pg.keyboard.type('zzz'); await pg.keyboard.press('Escape'); assert await ids() == every and not await pg.is_visible(S)
        # only a part in common, more than two folders: nothing ticked
        assert await pg.locator(g('near|rome 1…') + ' input:checked').count() == 0 and await pg.locator(g(N) + ' input:checked').count() == 2
        # option off: every folder; what is in two folders already together is settled with them
        await pg.click(D + ' label.switch:has(#dir-last)'); await pg.wait_for_selector(g('same|noel 2019'))
        a = await pg.evaluate(A); same = {k: l for k, l in a['same']}
        assert set(same) == {'noel 2019', 'ete', 'mer', 'mars', 'tours', 'seul noel'}, same.keys()
        assert ['X/Anniversaire', 'Y/Anniversiare'] in [l for k, l in a['near']]
        assert await pg.is_disabled(r('same|tours', 'Tours/Tours') + ' [data-k="merge"]') and await pg.is_enabled(r('same|tours', 'Tours') + ' [data-k="merge"]')
        await pg.click(D + ' label.switch:has(#dir-last)'); await pg.wait_for_selector(g('same|noel 2019'), state='detached')
        # photos of a folder, and back
        await pg.click(r('same|seul noel', 'D/seul_noel') + ' .use'); await pg.wait_for_function('__photoMeta.state.pick && __photoMeta.state.pick.ids.size === 2')
        await pg.evaluate('__photoMeta.back()'); await pg.wait_for_selector(D + '[open]')
        # merge: cancelled, then done
        M = r('same|seul noel', 'D/seul_noel') + ' [data-k="merge"]'
        assert '(1)' in await pg.inner_text(M); await pg.click(M); await pg.click('dialog[open] .sheetbtn:has-text("Ouvrir le réglage")'); await pg.wait_for_selector('dialog.ask[open] .sheetbtn:has-text("Fusionner")'); await pg.screenshot(path='tests/output/diraudit_ask.png')
        await pg.click('dialog.ask .sheetbtn.cancel'); await pg.wait_for_timeout(200); assert await pg.evaluate('!window.__mockMerged')
        await pg.click(M); await pg.click('dialog.ask .sheetbtn:has-text("Fusionner")')
        await pg.wait_for_function("window.__mockMerged && !__photoMeta.state.items.some(i => i.rel === 'C/Seul Noël')")
        assert await pg.evaluate('__mockMerged') == [['C/Seul Noël', 'D/seul_noel']]
        await pg.wait_for_function(f"!document.querySelector('{g('same|seul noel')}')"); assert await pg.locator(D + '[open]').count() == 1
        # no name proposed; renamed by hand
        assert not await pg.locator(D + ' [data-k="wish"]').count()
        await pg.click(r('same|ete', '2019/Été') + ' [data-k="ren"]'); assert await pg.input_value('.asktext textarea') == 'Été'
        await pg.fill('.asktext textarea', 'Plein été'); await pg.click('.asktext [data-k="ok"]'); await pg.wait_for_function(f"!document.querySelector('{g('same|ete')}')")
        # an error is told, nothing moves
        await pg.evaluate("window.__mockMergeError = 'refus'"); await pg.click(r(N, 'Voyages/Vacances Rome') + ' [data-k="merge"]'); await pg.click('dialog.ask .sheetbtn:has-text("Fusionner")')
        await pg.wait_for_selector('.toast.error:has-text("refus")'); assert await pg.evaluate("__photoMeta.state.items.some(i => i.rel === 'Voyages/Vacance à Rome')")
        # pending changes: no merge
        await pg.evaluate("window.__mockMergeError = null; (() => { const m = __photoMeta, it = m.state.items.find(i => i.rel === 'B/Mer/Plage'); m.setEdit(it, 'title', 'x'); m.afterEdit([it]); })()")
        n = await pg.evaluate('__mockMerged.length'); await pg.click(r('same|plage', 'A/Mer/Plage') + ' [data-k="merge"]'); await pg.wait_for_timeout(200); assert await pg.evaluate('__mockMerged.length') == n and not await pg.locator('dialog.ask[open]').count()
        await pg.evaluate("(() => { const m = __photoMeta, it = m.state.items.find(i => i.rel === 'B/Mer/Plage'); m.setEdit(it, 'title', ''); m.afterEdit([it]); })()")
        # ignored: kept when a folder above is renamed; taken back
        await pg.click(g(N) + ' [data-k="no"]'); await pg.click(g('same|plage') + ' [data-k="no"]')
        assert await pg.locator(g(N)).count() == 0 and await pg.locator(g('same|plage')).count() == 0
        await pg.evaluate("void __photoMeta.renameFolder('A')"); await pg.fill('.asktext textarea', 'Atlantique'); await pg.click('.asktext [data-k="ok"]'); await pg.wait_for_function("__photoMeta.state.items.some(i => i.rel === 'Atlantique/Mer/Plage')")
        assert 'plage' not in [x[0] for x in (await pg.evaluate(A))['same']]
        await pg.locator(D + ' .xrow').first.scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/diraudit_end.png')
        await pg.click(D + ' .xrow:has-text("Rome") button'); await pg.wait_for_selector(g(N))
        assert not errs, errs
        print('OK t_diraudit'); await b.close()
asyncio.run(main())
