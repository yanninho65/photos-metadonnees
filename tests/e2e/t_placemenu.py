"""Phone. Field touched: glides to the top of the panel, stays there once the keyboard is up, room taken back after. Place proposed, held: menu with its number of
photos, every part renamed, deleted (photos too, as pending edits); what was typed is kept. Usage: python3 tests/e2e/t_placemenu.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M = '__photoMeta'
def pl(sub, city, state, country, cc): return {'XMP-iptcCore:Location': sub, 'XMP-photoshop:City': city, 'XMP-photoshop:State': state, 'XMP-photoshop:Country': country, 'XMP-iptcCore:CountryCode': cc}
W = ('Washington', 'District de Columbia', 'États-Unis', 'US')
META = {1: pl('Maison', *W), 2: pl('Maison', *W), 3: pl('Bureau', *W), 4: pl('Maison', 'Paris', 'Île-de-France', 'France', 'FR')}
rows = [[i, f'mock:DCIM/P{i}.jpg', 'DCIM/', f'P{i}.jpg', 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, META.get(i, {})] for i in range(1, 7)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True); errs = []
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': 9}) + ';'); await ctx.route('**/*openstreetmap.org/**', lambda r: r.abort())
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === 6'); cdp = await ctx.new_cdp_session(pg)
        await pg.evaluate(f"(() => {{ const s = {M}.state; s.selected.clear(); s.selected.add(s.items.find(x => x.name === 'P5.jpg').id); {M}.renderPanel(); {M}.setMobileTab(true); }})()"); await pg.wait_for_timeout(300)
        await pg.evaluate("""() => { const s = document.querySelector('#panel section[data-title="Localisation"]'); if (s.classList.contains('closed')) s.querySelector('h3').click(); }""")
        F = {'sub': 'Lieu précis', 'city': 'Ville', 'state': 'Région / État', 'country': 'Pays'}
        el = lambda f: f"[...document.querySelectorAll('#panel .grid2 textarea')].find(x => x.placeholder === '{F[f]}')"
        top = lambda f: pg.evaluate(f"{el(f)}.getBoundingClientRect().top - document.querySelector('#panel').getBoundingClientRect().top")
        place = lambda i: pg.evaluate(f"(() => {{ const x = {M}.cur({M}.state.items.find(x => x.name === 'P{i}.jpg'), 'place') || {{}}; return [x.sublocation, x.city, x.state, x.country, x.countryCode].map(v => v || ''); }})()")
        async def type_(f, t):
            h = (await pg.evaluate_handle(el(f))).as_element(); await h.scroll_into_view_if_needed(); await h.tap()
            ys = []
            for _ in range(12): ys.append(round(await top(f))); await pg.wait_for_timeout(30)
            await pg.set_viewport_size({'width': 412, 'height': 520}); await pg.wait_for_timeout(450); await h.fill(''); await h.type(t); await pg.wait_for_timeout(400); return ys
        async def hold(n=0):
            r = await pg.locator('.sugglist .suggitem').nth(n).bounding_box(); q = {'x': r['x'] + r['width'] / 2, 'y': r['y'] + r['height'] / 2}
            await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [q]}); await pg.wait_for_timeout(600); await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); await pg.wait_for_timeout(250)
        sheet = lambda: pg.inner_text('dialog.sheet[open] >> nth=-1')
        btn = lambda t: pg.locator(f'dialog.sheet[open] button:has-text("{t}")').last.tap()
        async def shut(): # « Mot-clé du lieu ? », one after the other
            for _ in range(8): await pg.evaluate("[...document.querySelectorAll('dialog.sheet[open]')].forEach(d => d.close())"); await pg.wait_for_timeout(120)
        # The field glides up, step by step, and its proposals are in sight over the keyboard
        ys = await type_('sub', 'mai'); print(ys); assert 0 <= await top('sub') <= 40, await top('sub')
        assert ys[0] > 60 and len({y for y in ys}) > 4 and all(a >= b - 1 for a, b in zip(ys, ys[1:])), ys
        r = await pg.locator('#panel .sugglist').bounding_box(); assert r['y'] + r['height'] <= 520, r; await pg.screenshot(path='tests/output/placemenu_field.png')
        # Held: menu, number of photos; the click after is no choice, « Voir les photos » and back
        t = await pg.locator('.sugglist .suggitem').all_inner_texts(); print(t); k = next(i for i, x in enumerate(t) if 'Washington' in x)
        await hold(k); s = await sheet(); print(s); assert '2 photos' in s and 'Renommer' in s and 'Supprimer' in s; await pg.screenshot(path='tests/output/placemenu_menu.png')
        await btn('Voir les photos'); await pg.wait_for_timeout(300); assert await pg.evaluate(f'{M}.visibleItems().length') == 2
        await pg.locator('#pickbar [data-k=back]').tap(); await pg.wait_for_timeout(400); assert await pg.evaluate(f"[...{M}.state.selected].length") == 1 and await pg.evaluate(f"{el('sub')}.value") == 'mai'
        # Every part renamed: these photos alone
        await type_('sub', 'mai'); await hold(k); await btn('Renommer'); await pg.wait_for_timeout(200); d = pg.locator('#placedlg'); assert await d.locator('input').count() == 4
        await d.locator('input').nth(0).fill('Chez nous'); await d.locator('input').nth(1).fill('Burleith'); await pg.screenshot(path='tests/output/placemenu_rename.png'); await d.locator('[data-k=ok]').tap(); await pg.wait_for_timeout(700); await shut()
        assert await place(1) == ['Chez nous', 'Burleith', *W[1:]] == await place(2) and await place(3) == ['Bureau', *W] and await place(4) == ['Maison', 'Paris', 'Île-de-France', 'France', 'FR'] and await place(5) == [''] * 5, (await place(1), await place(3), await place(5))
        assert await pg.evaluate(f"{el('sub')}.value") == 'mai'
        await type_('sub', 'chez'); assert 'Burleith' in (await pg.locator('.sugglist .suggitem').all_inner_texts())[0]
        # Deleted: the photos too, or the list alone
        await hold(); await btn('Supprimer'); await pg.wait_for_timeout(200); await pg.screenshot(path='tests/output/placemenu_delete.png'); await btn('Supprimer aussi des photos'); await pg.wait_for_timeout(500); await shut(); assert (await place(1))[:2] == ['', 'Burleith']
        await type_('sub', 'chez'); assert not await pg.locator('.sugglist').count()
        await type_('sub', 'bure'); await hold(); await btn('Supprimer'); await pg.wait_for_timeout(200); await btn('Seulement'); await pg.wait_for_timeout(300); assert (await place(3))[0] == 'Bureau'; await type_('sub', 'bure'); assert not await pg.locator('.sugglist').count()
        # A country: its window of blocks
        await type_('country', 'fran'); assert 0 <= await top('country') <= 40; await hold(); assert '1 photo' in await sheet(); await btn('Renommer'); await pg.wait_for_timeout(200)
        await pg.locator('#blockdlg input').first.fill('Francia'); await pg.locator('#blockdlg [data-k=ok]').tap(); await pg.wait_for_timeout(600); await shut(); assert (await place(4))[3] == 'Francia'
        # Left: the room is taken back
        await pg.evaluate("document.activeElement.blur()"); await pg.set_viewport_size({'width': 412, 'height': 900}); await pg.wait_for_timeout(900); assert not await pg.locator('.lift').count()
        await pg.evaluate("document.querySelector('#panel').scrollTop = 1e6"); await pg.screenshot(path='tests/output/placemenu_end.png')
        assert not errs, errs; await b.close(); print('OK')
asyncio.run(main())
