"""« Déplacer » ▸ Par date (Android app, mock bridge): pattern of folders, patterns kept, night with the evening, photos without date,
stop. Usage: python3 tests/e2e/t_movedate.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
DATES = ['2026:12:24 21:00:00', '2026:12:24 23:30:00', '2026:12:25 01:10:00', '2026:12:25 05:55:00', '2026:12:25 12:00:00', '2027:01:01 00:20:00', '']
rows = [[i + 1, f'mock:DCIM/Camera/P{i}.jpg', 'DCIM/Camera/', f'P{i}.jpg', 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i + 1,
         {'ExifIFD:DateTimeOriginal': d} if d else {}] for i, d in enumerate(DATES)]
INIT = 'window.__mockAll = true; window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows), 'extraFolders': [['photo à ranger/', 0]]}) + ';'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta && __photoMeta.state.items.length === 7', timeout=30000)
        P = '__photoMeta'; D = '#movedatedlg '
        where = lambda: pg.evaluate(f"Object.fromEntries({P}.state.items.map(i => [i.name.slice(0, 2), i.rel]))")
        plan = lambda: pg.evaluate("[...document.querySelectorAll('#movedatedlg .moverow')].map(r => [...r.children].map(x => x.textContent).join(' = '))")
        opened = lambda f='true': pg.evaluate(f"void {P}.openMove({P}.state.items.filter(i => {f}))")
        async def pattern(t): await pg.fill(D + '.pattern', t); await pg.dispatch_event(D + '.pattern', 'change')
        # from the tree to « Par date »; what is typed is the whole path
        await opened(); await pg.click('#movedlg [data-move="1"]'); await pg.wait_for_selector(D)
        assert await pg.locator('#movedlg').count() == 0 and await pg.input_value(D + '.pattern') == 'Photos/[AAAA]/[MM]-[JJ]'
        l = await plan(); print(l)
        assert l[0] == 'Photos/2026/12-24 = 3 photos · nouveau' and l[-1] == 'Sans date : ne bougent pas = 1 photo', l
        # existing folder chosen: it takes the place of the beginning; bare letters understood; folder known under another case kept
        await pg.click(D + '[data-k=base]'); await pg.click('#movedlg label[title="DCIM"]'); await pg.click('#movedlg .frow button:has-text("Choisir")'); assert await pg.input_value(D + '.pattern') == 'DCIM/[AAAA]/[MM]-[JJ]'
        await pattern('Photo à ranger/YYYY/MM-DD'); assert await pg.input_value(D + '.pattern') == 'Photo à ranger/[YYYY]/[MM]-[DD]'
        l = await plan(); print(l)
        assert l[:4] == ['photo à ranger/2026/12-24 = 3 photos · nouveau', 'photo à ranger/2026/12-25 = 2 photos · nouveau', 'photo à ranger/2027/01-01 = 1 photo · nouveau', 'Sans date : ne bougent pas = 1 photo'], l
        # night by its own day
        assert await pg.locator(D + '[data-k=night]').count() == 0
        async def night(): # in the settings; the window is opened again
            await pg.click(D + '.frow button:has-text("Annuler")'); await pg.click('#btn-more'); await pg.click('#row-nighteve'); await pg.locator('#row-nighteve').scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/nighteve.png'); await pg.click('#moredlg [data-act=close]')
            await opened(); await pg.wait_for_selector(D); await pattern('Photo à ranger/[AAAA]/[MM]-[JJ]')
        await night(); assert (await plan())[0].endswith('12-24 = 2 photos · nouveau'), await plan()
        await night(); assert (await plan())[0].endswith('12-24 = 3 photos · nouveau'), await plan()
        # tokens, « / » included
        await pattern(''); assert await pg.is_disabled(D + '[data-k=ok]')
        for t in ['[AAAA]', '/', '[MM]']: await pg.click(D + f'[data-t="{t}"]')
        assert await pg.input_value(D + '.pattern') == '[AAAA]/[MM]' and (await plan())[0].startswith('2026/12 = 5'), await plan()
        # a folder of Android is refused
        await pattern('Android/[AAAA]'); assert await pg.is_disabled(D + '[data-k=ok]'); await pattern('Photo à ranger/[AAAA]/[MM]-[JJ]')
        # pattern kept, chosen again, deleted
        await pg.click(D + '[data-k=save]'); await pg.fill('.asktext textarea', 'À ranger'); await pg.click('.asktext [data-k=ok]')
        await pg.wait_for_selector(D + '[data-k="À ranger"].on'); await pg.screenshot(path='tests/output/movedate.png')
        await pattern('[AAAA]'); assert await pg.locator(D + '[data-k="À ranger"].on').count() == 0
        await pg.click(D + '[data-k="À ranger"]'); assert await pg.input_value(D + '.pattern') == 'Photo à ranger/[AAAA]/[MM]-[JJ]'
        assert await pg.evaluate("(() => { const r = document.querySelector('#movedatedlg').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && [...document.querySelectorAll('#movedatedlg button')].every(b => b.getBoundingClientRect().right <= innerWidth); })()")
        await pg.click(D + '[data-k=ok]'); await pg.wait_for_function(f"{P}.state.items.filter(i => i.rel !== 'DCIM/Camera').length === 6")
        w = await where(); print(w)
        assert w['P0'] == w['P1'] == w['P2'] == 'photo à ranger/2026/12-24' and w['P3'] == w['P4'] == 'photo à ranger/2026/12-25' and w['P5'] == 'photo à ranger/2027/01-01' and w['P6'] == 'DCIM/Camera', w
        await pg.wait_for_selector('.toast.ok:has-text("6 photos dans 3 dossiers · 1 photo sans date")')
        # comes back with its last choices; nothing left to move
        await opened("i.name !== 'P6.jpg'"); await pg.wait_for_selector(D); assert await plan() == ['Déjà à leur place = 6 photos'] and await pg.is_disabled(D + '[data-k=ok]')
        await pg.click(D + '[data-k=drop]'); await pg.click('dialog.ask .sheetbtn:has-text("Supprimer"), dialog[open] .sheetbtn:has-text("Supprimer")'); await pg.wait_for_selector(D + '[data-k=save]')
        assert await pg.locator(D + '[data-k="À ranger"]').count() == 0
        await pg.click(D + '[data-move="0"]'); await pg.wait_for_selector('#movedlg'); assert await pg.locator(D).count() == 0
        # stopped between two folders: the rest stays
        await pg.keyboard.press('Escape')
        await pg.evaluate("""() => { const m = PhotosMetaApk.moveMedia; PhotosMetaApk.moveMedia = async (...a) => { const r = await m(...a); document.querySelector('#btn-stop').click(); return r; }; }""")
        await opened("i.name !== 'P6.jpg'"); await pg.click('#movedlg [data-move="1"]'); await pattern('Tri/[AAAA]-[MM]-[JJ]'); await pg.click(D + '[data-k=ok]')
        await pg.wait_for_selector('.toast:has-text("Arrêté")'); w = await where(); print(w); assert sum(r.startswith('Tri/') for r in w.values()) == 3
        assert not errs, errs
        print('OK t_movedate'); await b.close()
asyncio.run(main())
