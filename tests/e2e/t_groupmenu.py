"""Menu of a group (long press on a phone, right click on a computer): folder, keyword, person, place, author; albums and
folder rows; edit view: the picture keeps its place from one photo to the next.
Usage: python3 tests/e2e/t_groupmenu.py http://localhost:8765/apk.html"""
import asyncio, io, json, os, sys
from PIL import Image
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
SIZES = [(400, 300), (300, 400), (400, 300), (300, 400), (400, 225), (400, 300)]
def meta(i):
    w, h = SIZES[i]
    m = {'File:ImageWidth': w * 10, 'File:ImageHeight': h * 10, 'ExifIFD:DateTimeOriginal': f'2025:12:2{i} 10:00:00',
         'XMP-digiKam:TagsList': ['Lieux/Accra', 'Personnes/Zoé'] if i < 3 else ['Lieux/Accra/Plage'] if i == 3 else ['Fête'],
         'XMP-photoshop:City': 'Acra' if i < 4 else 'Paris', 'XMP-photoshop:Country': 'Ghana' if i < 4 else 'France', 'XMP-dc:Creator': ['Yann'] if i % 2 else ['Marine']}
    return m
FILES = [('Photos/2025/Noël/' if i < 4 else 'Photos/2025/Été/', f'P{i}.jpg') for i in range(6)]
rows = [[i + 1, 'mock:' + r + n, r, n, 'image/jpeg', 5631, 1766000000 + i, 0, SIZES[i][0] * 10, SIZES[i][1] * 10, 0, i + 1, meta(i)] for i, (r, n) in enumerate(FILES)]
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + '; window.__mockAll = true;'
P = '__photoMeta'

async def hold(pg, sel, ms=650):
    b = await pg.locator(sel).first.bounding_box(); x, y = b['x'] + 60, b['y'] + b['height'] / 2
    cdp = await pg.context.new_cdp_session(pg)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); await pg.wait_for_timeout(ms)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); await pg.wait_for_timeout(250)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        async def open_(**kw):
            ctx = await b.new_context(**kw)
            await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            async def thumb(route):
                n = next(i for i in range(6) if f'P{i}.jpg' in route.request.url); w, h = SIZES[n]; o = io.BytesIO()
                Image.new('RGB', (w // 2, h // 2), (40 * n, 90, 160)).save(o, 'JPEG'); await asyncio.sleep(.15)
                await route.fulfill(body=o.getvalue(), content_type='image/jpeg')
            await pg.route('**/fs/thumb*', thumb)
            await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
            data = []
            for i, (r, n) in enumerate(FILES):
                o = io.BytesIO(); Image.new('RGB', (SIZES[i][0] * 10, SIZES[i][1] * 10), (40 * i, 90, 160)).save(o, 'JPEG'); data.append([r + n, list(o.getvalue())])
            await pg.evaluate("(l) => { for (const [k, d] of l) __mockFs.set(k, { data: new Uint8Array(d), mtime: 1766000000000 }); }", data)
            await pg.wait_for_function(f'{P}.state.items.length === 6', timeout=30000)
            return pg, errs
        item = lambda pg, t: pg.click(f'dialog[open] .sheetbtn:has-text("{t}")')
        group = lambda pg, g: pg.evaluate(f"{P}.setFacet({{ group: '{g}' }})")
        G = lambda t: f'#grid .ghead:has-text("{t}")'
        heads = lambda pg: pg.evaluate("[...document.querySelectorAll('#grid .ghead .gt')].map(x => x.textContent)")
        vals = lambda pg, f: pg.evaluate(f"{P}.state.items.map(i => JSON.stringify({P}.cur(i, '{f}')))")

        # ---- phone
        pg, errs = await open_(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True)
        await group(pg, 'folder'); await pg.wait_for_selector(G('Noël'))
        await pg.tap(G('Noël')); assert await pg.locator('#grid .ghead.folded').count() == 1, 'a tap folds'
        await hold(pg, G('Noël')); await pg.wait_for_selector('dialog[open] .sheetbtn:has-text("Déplacer le dossier")')
        await pg.wait_for_timeout(300); assert await pg.locator('dialog[open]').count() == 1, 'closed by the finger'
        await pg.screenshot(path='tests/output/groupmenu_folder.png')
        await item(pg, 'Renommer le dossier'); await pg.wait_for_selector('.asktext'); await pg.screenshot(path='tests/output/groupmenu_ask.png')
        await pg.fill('.asktext textarea', 'Noël 2025'); await pg.tap('.asktext [data-k="ok"]')
        await pg.wait_for_function(f"{P}.state.items.filter(i => i.rel === 'Photos/2025/Noël 2025').length === 4")
        await pg.wait_for_selector(G('Noël 2025')); assert await pg.locator('#grid .ghead.folded:has-text("Noël 2025")').count() == 1, 'stays folded'
        await pg.tap(G('Noël 2025'))
        await hold(pg, G('Été')); await item(pg, 'Déplacer le dossier'); await pg.wait_for_selector('#movedlg'); await pg.keyboard.press('Escape')
        await hold(pg, G('Été')); await item(pg, 'Exclure'); await pg.wait_for_function(f'{P}.state.items.length === 4')
        await pg.click('.toast .tact'); await pg.wait_for_function(f"{P}.phone.excluded.length === 0")
        # albums and folder rows: same menu
        await pg.evaluate(f"{P}.phoneGo({{ view: 'albums', album: null }})"); await hold(pg, '.card.album'); assert await pg.locator('dialog[open] .sheetbtn:has-text("Renommer le dossier")').count() == 1
        await pg.keyboard.press('Escape')
        await pg.evaluate(f"{P}.phoneGo({{ view: 'folders', path: 'Photos' }})"); await hold(pg, '.frow2'); assert await pg.locator('dialog[open] .sheetbtn:has-text("Renommer le dossier")').count() == 1
        await pg.keyboard.press('Escape'); assert not errs, errs
        await pg.context.close()

        # date of an album: chosen by hand, shown, sorts and groups; follows its folder; in the phone's file; taken off
        pg, errs = await open_(locale='fr-FR', viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True); await pg.evaluate(f"{P}.phoneGo({{ view: 'albums', album: null }})")
        first = lambda: pg.evaluate("[...document.querySelectorAll('.album')].map(e => [e.querySelector('.an').textContent, e.querySelector('.ac').lastChild.textContent])")
        kept = lambda: pg.evaluate("JSON.parse(localStorage.getItem('pm.alb.dates') || '{}')")
        assert [x[0] for x in await first()] == ['Été', 'Noël'], await first()
        await hold(pg, '.card.album:has-text("Noël")'); await pg.screenshot(path='tests/output/album_menu.png'); await item(pg, 'Modifier la date'); await pg.wait_for_selector('.dayfield')
        # typed in the format of the phone, separators by themselves; not a day: refused; calendar
        F = '.dayfield input[type=text]'; val = lambda: pg.input_value(F)
        assert await val() == '23/12/2025' and await pg.evaluate("document.activeElement.tagName") == 'DIALOG'; await pg.tap(F); await pg.keyboard.type('31022026')
        assert await val() == '31/02/2026', await val()
        await pg.tap('.asktext [data-k="ok"]'); await pg.wait_for_selector('.toast.error'); assert await pg.locator('.asktext').count() == 1
        for _ in range(8): await pg.keyboard.press('Backspace')
        assert await val() == '31', await val()
        for t, w in (('5/3/26', '5/3/26'), ('050326', '05/03/26')):
            await pg.fill(F, ''); await pg.focus(F); await pg.keyboard.type(t); assert await val() == w, await val()
        await pg.evaluate("(() => { const c = document.querySelector('.daypick'); c.showPicker = () => { window.__cal = c.value; c.value = '2026-03-06'; c.dispatchEvent(new Event('change')); }; })()")
        await pg.tap('.dayfield button'); assert await pg.evaluate('__cal') == '2026-03-05' and await val() == '06/03/2026'; await pg.screenshot(path='tests/output/album_date.png')
        await pg.fill(F, '5/3/26'); await pg.tap('.asktext [data-k="ok"]'); await pg.wait_for_timeout(200)
        assert await first() == [['Noël', '5 mars 2026'], ['Été', 'déc. 2025']], await first()
        await pg.screenshot(path='tests/output/album_dated.png')
        assert (await pg.evaluate(f"{P}.settingsNow()"))['v']['pm.alb.dates'] == '{"Photos/2025/Noël":"2026-03-05"}'
        await pg.reload(); await pg.wait_for_function(f'window.__photoMeta && {P}.state.items.length === 6'); await pg.wait_for_selector('.album:has-text("Noël")'); await pg.wait_for_timeout(300); assert (await first())[0] == ['Noël', '5 mars 2026']
        await hold(pg, '.card.album:has-text("Noël")'); await item(pg, 'Renommer le dossier'); await pg.wait_for_selector('.asktext'); await pg.fill('.asktext textarea', 'Hiver'); await pg.tap('.asktext [data-k="ok"]')
        await pg.wait_for_selector('.album:has-text("Hiver")'); assert await kept() == {'Photos/2025/Hiver': '2026-03-05'}, await kept()
        await hold(pg, '.card.album:has-text("Hiver")'); await item(pg, 'Reprendre la date des photos'); await pg.wait_for_timeout(200)
        assert [x[0] for x in await first()] == ['Été', 'Hiver'] and await kept() == {}
        assert not errs, errs; await pg.context.close()

        pg, errs = await open_(locale='en-US', viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True); await pg.evaluate(f"{P}.phoneGo({{ view: 'albums', album: null }})")
        await hold(pg, '.card.album:has-text("Noël")'); await item(pg, 'Modifier la date'); await pg.wait_for_selector('.dayfield'); assert await pg.input_value('.dayfield input') == '12/23/2025'
        await pg.tap('.dayfield input[type=text]'); await pg.keyboard.type('03052026'); await pg.keyboard.press('Enter'); await pg.wait_for_selector('.album:has-text("5 mars 2026")'); assert not errs, errs; await pg.context.close()

        # edit view: nothing moves while the pictures come, nor from one photo to the next once a tall one was seen
        pg, errs = await open_(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True)
        await pg.evaluate(f"{P}.setFacet({{ group: '' }}); {P}.state.selected.clear(); {P}.state.selected.add({P}.state.items.find(i => i.name === 'P1.jpg').id); {P}.setMobileTab(true); {P}.renderPanel()")
        await pg.evaluate("""() => { window.__tops = []; const f = () => { const s = document.querySelector('#panel .secttools'), i = document.querySelector('#panel .fwrap');
          if (s) __tops.push([Math.round(s.getBoundingClientRect().top), i && Math.round(i.offsetHeight)]); requestAnimationFrame(f); }; f(); }""")
        await pg.wait_for_timeout(1500); box = await pg.evaluate("(() => { const a = document.querySelector('#panel .pimg').getBoundingClientRect(), b = document.querySelector('#panel .pimg img').getBoundingClientRect(); return [a.top <= b.top + 1, a.bottom >= b.bottom - 1, b.width / b.height]; })()")
        assert box[0] and box[1] and abs(box[2] - .75) < .02, box
        for _ in range(3): await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(700)
        tops = await pg.evaluate("[...new Set(__tops.map(t => t[0]))]"); print('tops', tops, await pg.evaluate("[...new Set(__tops.map(t => t[1]))]"))
        assert len(tops) == 1, tops
        await pg.evaluate("document.querySelector('#panel').scrollTop = 60"); await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(500)
        assert await pg.evaluate("document.querySelector('#panel').scrollTop") == 60, 'scroll lost'
        await pg.screenshot(path='tests/output/groupmenu_edit.png'); assert not errs, errs
        await pg.context.close()

        # ---- computer: right click
        pg, errs = await open_(viewport={'width': 1300, 'height': 900})
        right = lambda t: pg.click(G(t), button='right', position={'x': 60, 'y': 15})
        await group(pg, 'tag'); await right('Fête'); await item(pg, 'Renommer')
        assert await pg.locator('.asktext .seg').count() == 0
        await pg.fill('.asktext textarea', 'Fêtes'); await pg.keyboard.press('Enter'); await pg.wait_for_selector(G('Fêtes'))
        await pg.wait_for_selector('dialog[open]:has-text("Enregistrer ce changement")'); await pg.keyboard.press('Escape')
        # part of the photos shown: only these, or all of them; sub-keywords follow
        await pg.evaluate(f"{P}.state.filter = 'P0'; {P}.setFacet({{ group: 'tag' }})")
        await right('Accra'); await item(pg, 'Renommer'); assert 'Toutes les photos (4)' in await pg.inner_text('.asktext .seg'); await pg.screenshot(path='tests/output/groupmenu_scope.png')
        await pg.click('.asktext [data-scope="here"]'); await pg.fill('.asktext textarea', 'Tema'); await pg.click('.asktext [data-k="ok"]'); await pg.wait_for_timeout(200)
        t = await vals(pg, 'tags'); assert 'Lieux/Tema' in t[0] and all('Accra' in x for x in t[1:4]), t
        await pg.evaluate(f"{P}.state.filter = ''; {P}.setFacet({{ group: 'tag' }})")
        await pg.click('#grid .ghead:has-text("Accra"):not(:has-text("Plage"))', button='right', position={'x': 60, 'y': 15}); await item(pg, 'Déplacer sous'); await pg.click('#movetagdlg [data-k=add]'); await pg.click('#movetagdlg [data-k=at]'); await pg.fill('#movetagdlg input[type=search]', 'Afrique'); await pg.screenshot(path='tests/output/groupmenu_move.png'); await pg.click('#movetagdlg [data-k="ok"]')
        await pg.wait_for_selector('dialog[open]:has-text("Enregistrer ce changement")'); await pg.keyboard.press('Escape')
        t = await vals(pg, 'tags'); assert 'Afrique/Accra/Plage' in t[3] and '"Afrique/Accra"' in t[1] and 'Lieux/Tema' in t[0], t
        await right('Tema'); await item(pg, 'Retirer des photos'); await item(pg, 'De cette photo'); await pg.wait_for_timeout(200)
        t = await vals(pg, 'tags'); assert 'Tema' not in t[0] and 'Zoé' in t[0], t
        await pg.click('#grid .ghead:has-text("Accra"):not(:has-text("Plage"))', button='right', position={'x': 60, 'y': 15}); await item(pg, 'Retirer des photos'); await item(pg, 'Partout'); await pg.wait_for_timeout(300)
        t = await vals(pg, 'tags'); assert '"Afrique/Accra"' not in t[1] and 'Afrique/Accra/Plage' in t[3], t
        # person, city, author
        await group(pg, 'person'); await right('Zoé'); await item(pg, 'Renommer'); await pg.fill('.asktext textarea', 'Zoé B'); await pg.keyboard.press('Enter'); await pg.wait_for_selector(G('Zoé B'))
        t = await vals(pg, 'tags'); assert all('Personnes/Zoé B' in x for x in t[:3]), t; assert set(await vals(pg, 'faces')) <= {'[]', 'null', 'undefined', None}
        await group(pg, 'city'); await right('Acra'); await item(pg, 'Renommer'); await pg.fill('.asktext textarea', 'Accra'); await pg.keyboard.press('Enter'); await pg.wait_for_selector(G('Accra, Ghana'))
        t = await vals(pg, 'place'); assert all('"city":"Accra"' in x and 'Ghana' in x for x in t[:4]), t
        seen = await pg.evaluate(f"{P}.autoMem().seen.city.map(x => x.v)"); assert 'Accra' in seen and 'Acra' not in seen, seen
        await right('Paris'); await item(pg, 'Retirer des photos'); await item(pg, 'Retirer'); await pg.wait_for_selector(G('Sans ville'))
        await group(pg, 'author'); await right('Yann'); await item(pg, 'Renommer'); await pg.fill('.asktext textarea', 'Yann B'); await pg.keyboard.press('Enter'); await pg.wait_for_selector(G('Yann B'))
        # no menu: photos without value, dates
        await group(pg, 'city'); assert not await pg.evaluate("document.querySelector('#grid .ghead.none').classList.contains('hasmenu')")
        await group(pg, 'month'); assert await pg.locator('#grid .ghead.hasmenu').count() == 0
        assert not errs, errs
        print('OK t_groupmenu'); await b.close()
if __name__ == "__main__": asyncio.run(main())
