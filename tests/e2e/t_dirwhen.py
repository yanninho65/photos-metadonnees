"""« Noms de dossiers » ▸ Date différente du nom (app): date in the name against the photos or the album. Usage: python3 tests/e2e/t_dirwhen.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
DIRS = {  # folder: days of its photos (None: no date), hour if not noon
  'A/19-08-12 Naples': ['2019-08-12', '2019-08-20'], 'A/20-03-02 Zoo': ['2021-06-03', '2021-06-05'], 'A/20-05-10 Marais': ['2020-05-10', '2024-01-02'],
  'N/19-09-01 Veille': ['2019-08-31 23:50'], 'N/19-09-02 Lendemain': ['2019-09-02', '2019-09-03'],
  # the night goes on with the evening; not after a break, not without the evening, not past 6 o'clock
  'N/19-10-05 Fête': ['2019-10-05 21:30', '2019-10-06 00:10', '2019-10-06 02:40', '2019-10-06 05:30'], 'N/19-10-12 Coupure': ['2019-10-12 18:00', '2019-10-13 01:30'],
  'N/19-10-19 Seule': ['2019-10-20 01:00'], 'N/19-10-26 Matin': ['2019-10-26 23:00', '2019-10-27 01:55', '2019-10-27 04:50', '2019-10-27 06:10'], 'N/Réveillon 2018': ['2018-12-31 23:00', '2019-01-01 00:05'],
  'A/20-06-01 Vide': [None], 'B/Bretagne août 2019': ['2019-08-30'], 'B/Alpes août 2018': ['2019-08-30'], 'B/Ski 2019-20': ['2020-02-03'], 'B/Gala 12-08-2017': ['2017-08-12'], 'B/Match 2016-04': ['2016-06-20'],
  'B/Sans rien': ['2019-01-01'], 'B/Lot 1234567 Rouen': ['2019-01-01'], 'C/22-01-05 Album': ['2023-01-01'], 'C/22-02-05 Loin': ['2022-02-05']}
WRONG = ['A/19-08-12 Naples', 'N/19-09-01 Veille', 'N/19-09-02 Lendemain', 'N/19-10-12 Coupure', 'N/19-10-19 Seule', 'N/19-10-26 Matin', 'A/20-03-02 Zoo', 'A/20-05-10 Marais', 'B/Alpes août 2018', 'B/Match 2016-04', 'C/22-02-05 Loin']
rows = []
for r, l in DIRS.items():
    for d in l:
        n = len(rows) + 1; rows.append([n, f'mock:{r}/P{n}.jpg', r + '/', f'P{n}.jpg', 'image/jpeg', 5631, 1766000000 + n, 0, 64, 48, 0, n, {'ExifIFD:DateTimeOriginal': (d if ' ' in d else d + ' 12:00').replace('-', ':') + ':00'} if d else {}])
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ";\nif (!localStorage.getItem('pm.alb.dates')) localStorage.setItem('pm.alb.dates', JSON.stringify({ 'C/22-01-05 Album': '2022-01-05', 'C/22-02-05 Loin': '2022-02-06' }));"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {len(rows)}')
        when = lambda: pg.evaluate("__photoMeta.folderAudit().when.map(e => [e.p, e.bad.length])")
        await pg.evaluate("void __photoMeta.openFolderAudit()"); D = '#dirauditdlg'; await pg.wait_for_selector(D + ' [data-g^="when|"]')
        w = dict(await when()); print(w); assert sorted(w) == sorted(WRONG), w
        assert w['A/20-03-02 Zoo'] == 2 and w['A/20-05-10 Marais'] == 1 and w['C/22-02-05 Loin'] == 0 and w['N/19-10-26 Matin'] == 1 and w['N/19-10-12 Coupure'] == 1
        g = lambda r: f'{D} [data-g="when|{r}"]'
        print(await pg.inner_text(g('A/20-03-02 Zoo'))); print(await pg.inner_text(g('A/20-05-10 Marais'))); print(await pg.inner_text(g('C/22-02-05 Loin')))
        assert await pg.evaluate(f"(() => {{ const d = document.querySelector('{D}'); return d.scrollWidth <= d.clientWidth + 1; }})()")
        await pg.locator(g('A/20-05-10 Marais')).scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/dirwhen.png')
        # only the photos far from the name, and back
        await pg.click(g('A/20-05-10 Marais') + ' .use'); await pg.wait_for_function('__photoMeta.state.pick && __photoMeta.state.pick.ids.size === 1'); await pg.evaluate('__photoMeta.back()'); await pg.wait_for_selector(D + '[open]')
        # date of the album put to the one of the name; photos untouched
        await pg.click(g('A/20-05-10 Marais') + ' [data-k="take"]'); await pg.wait_for_selector(g('A/20-05-10 Marais'), state='detached')
        assert json.loads(await pg.evaluate("localStorage.getItem('pm.alb.dates')"))['A/20-05-10 Marais'] == '2020-05-10' and not await pg.evaluate('__photoMeta.state.items.some(i => __photoMeta.isDirty(i))')
        assert await pg.locator(g('B/Match 2016-04') + ' [data-k="date"]').count() == 1
        # ignored, taken back
        await pg.click(g('B/Match 2016-04') + ' [data-k="no"]'); await pg.wait_for_selector(g('B/Match 2016-04'), state='detached')
        await pg.click(D + ' .xrow:has-text("Match") button'); await pg.wait_for_selector(g('B/Match 2016-04'))
        # « Nuit avec la veille » off (settings): the photos of the night are of another day
        await pg.evaluate("(() => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); document.querySelector('#btn-more').click(); document.querySelector('#opt-nighteve').click(); })()")
        w2 = dict(await when()); print(w2); assert w2['N/19-10-05 Fête'] == 3 and w2['N/Réveillon 2018'] == 1 and w2['N/19-10-26 Matin'] == 3
        assert not errs, errs
        print('OK t_dirwhen'); await b.close()
asyncio.run(main())
