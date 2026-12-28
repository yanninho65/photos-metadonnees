"""Suggestions under text fields (instead of the browser's datalist list, which covers the phone keyboard): nothing
before typing, a few matching chips under the row (start of word, accents ignored), tap or arrows + Enter picks,
« ; » completes the last part. Face names, keywords, authors."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'PHOTO_0003.jpg']

def sec(title):
    return f'#panel section:has(h3:text-is("{title}"))'

async def chips(pg, scope):
    return await pg.eval_on_selector_all(scope + ' .sugglist .suggitem', 'es => es.map(e => e.textContent)')

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 412, 'height': 900}, has_touch=True, is_mobile=True)
        field = lambda: pg.evaluate("document.activeElement.matches('input, textarea')")
        logs = []
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('sg', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('sg', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('2 photos')", timeout=90000)
        await pg.evaluate("""() => { const M = __photoMeta, a = M.state.items.find(i => i.name === 'IMG_0001.heic'), c = M.state.items.find(i => i.name === 'PHOTO_0003.jpg');
            M.setEdit(c, 'faces', [{ name: 'Adèle Grison', x: .1, y: .1, w: .1, h: .1 }, { name: 'Adrien Rose', x: .3, y: .1, w: .1, h: .1 }, { name: 'Marine', x: .5, y: .1, w: .1, h: .1 }]);
            M.setEdit(c, 'tags', ['Lieux/France/Paris', 'Lieux/Royaume-Uni/Londres']); M.setEdit(c, 'author', ['Yann Blanché']);
            M.setEdit(a, 'faces', [{ name: '', x: .2, y: .2, w: .2, h: .2 }]); M.afterEdit([a, c]);
            for (const t of ['Lieux/France/Paris', 'Lieux/Royaume-Uni/Londres', 'Famille']) M.libPut('tags', t, {}); M.libPut('authors', 'Yann Blanché', {});
            M.state.selected.clear(); M.state.selected.add(a.id); M.renderPanel(); M.setMobileTab(true); }""")
        S = sec('Personnes')
        await pg.evaluate("""() => { const s = document.querySelector('#panel section[data-title="Personnes"]'); if (s && s.classList.contains('closed')) s.querySelector('h3').click(); }""")
        inp = pg.locator(S + ' .facerow textarea').first
        assert await inp.get_attribute('list') is None and await inp.get_attribute('data-suggest') == 'dl-people'
        await inp.focus()
        assert await chips(pg, S) == [], 'nothing before typing'
        await inp.type('ad')
        c = await chips(pg, S); print('ad:', c)
        assert c == ['Adèle Grison', 'Adrien Rose'], c
        await pg.locator(S + ' .sugglist').scroll_into_view_if_needed()
        await pg.screenshot(path='tests/output/suggest_phone.png')
        await inp.fill(''); await inp.type('ros')   # start of a word
        c = await chips(pg, S); print('ros:', c)
        assert c == ['Adrien Rose'], c
        # the list sits under the row (not over the keyboard)
        row = await pg.locator(S + ' .facerow').first.bounding_box()
        lb = await pg.locator(S + ' .sugglist').bounding_box()
        assert lb['y'] >= row['y'] + row['height'] - 1, (row, lb)
        await pg.locator(S + ' .suggitem').first.tap()
        nm = await pg.evaluate("__photoMeta.state.items.find(i => i.name === 'IMG_0001.heic').edits.faces[0].name")
        assert nm == 'Adrien Rose', nm
        await pg.wait_for_timeout(300); assert not await field(), 'chosen: no keyboard'
        assert await pg.locator('.sugglist').count() == 0

        # keywords: paths shown with ›, arrows + Enter pick
        T = 'section.tags'
        await pg.evaluate("""() => { const s = document.querySelector('#panel section.tags'); if (s && s.classList.contains('closed')) s.querySelector('h3').click(); }""")
        ti = pg.locator(f'#panel {T} input[type=text]').first
        await ti.focus(); await ti.type('lon')
        c = await chips(pg, '#panel ' + T); print('lon:', c)
        assert c == ['Lieux › Royaume-Uni › Londres'], c
        await ti.press('ArrowDown'); await ti.press('Enter')
        assert await ti.input_value() == 'Lieux/Royaume-Uni/Londres', await ti.input_value()
        # « ; »: the last part is completed
        await ti.fill('Famille; par')
        await ti.press('End'); await ti.type('i')
        c = await chips(pg, '#panel ' + T); print('pari:', c)
        await pg.locator(f'#panel {T} .suggitem').first.click()
        assert await ti.input_value() == 'Famille; Lieux/France/Paris', await ti.input_value()
        assert not await field()
        await pg.locator(f'#panel {T} button:has-text("Ajouter")').first.tap(); await pg.wait_for_timeout(300); assert not await field(), 'added by its button: no keyboard'
        await ti.focus(); await ti.type('Encore'); await ti.press('Enter'); await pg.wait_for_timeout(300); assert await field(), 'typed and added by Enter: the next one'
        # A window opened from a field: none of its fields has the focus, nor the one left when it closes
        await pg.locator(f'#panel {T} .pickbtn').first.tap(); await pg.wait_for_selector('#tagpickdlg[open]'); assert not await field()
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300); assert not await pg.locator('#tagpickdlg').count() and not await field(), 'closed: no keyboard'

        # author
        A = sec('Auteur et droits')
        await pg.evaluate("""() => { const s = document.querySelector('#panel section[data-title="Auteur et droits"]'); if (s && s.classList.contains('closed')) s.querySelector('h3').click(); }""")
        ai = pg.locator(A + ' textarea').first
        await ai.fill(''); await ai.type('blan')
        assert await chips(pg, A) == ['Yann Blanché'], await chips(pg, A)
        await ai.press('Escape')
        assert await pg.locator(A + ' .sugglist').count() == 0
        assert not logs, logs
        print('OK suggest')
        await b.close()

asyncio.run(main())
