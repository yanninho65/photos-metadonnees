"""Outils, Voyages, Souvenirs, shortcuts of the icon, undo of a change, search in the windows and in Paramètres, keywords of a place
corrected from Localisation, keywords used last. Usage: python3 tests/e2e/t_newviews.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
rows = []
def add(name, d, tags=(), sub='', gps=None, rating=0):
    m = {'IFD0:Model': 'Galaxy S26', 'ExifIFD:DateTimeOriginal': d, 'XMP-digiKam:TagsList': list(tags), 'XMP-iptcCore:Location': sub}
    if rating: m['XMP-xmp:Rating'] = rating
    if gps: m.update({'GPS:GPSLatitude': gps[0], 'GPS:GPSLatitudeRef': 'N', 'GPS:GPSLongitude': gps[1], 'GPS:GPSLongitudeRef': 'W'})
    i = len(rows) + 1; rows.append([i, 'mock:DCIM/' + name, 'DCIM/', name, 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i, m])
add('A1.jpg', '2024:12:31 10:00:00'); add('A2.jpg', '2020:12:31 23:00:00'); add('W1.jpg', '2026:12:29 09:00:00'); add('M1.jpg', '2026:11:30 09:00:00'); add('M2.jpg', '2026:11:12 09:00:00')
for k in range(12): add(f'L{k}.jpg', f'2026:06:{11 + k // 4} 10:{k:02d}:00', ['Voyages/Lisbonne 2026'], 'Alfama', (38.71, 9.13), 5 if k == 3 else 0)
add('P1.jpg', '2025:03:01 10:00:00', ['Voyages/Porto/Ribeira']); add('P2.jpg', '2025:03:02 10:00:00', ['Voyages/Porto/Ribeira', 'Voyages/Porto'])
for k in range(22): add(f'E{k}.jpg', f'2026:07:20 15:{k:02d}:00')
rows.append([90, 'mock:DCIM/IMG_20261230_101010.jpg', 'DCIM/', 'IMG_20261230_101010.jpg', 'image/jpeg', 5631, 1798600000, 0, 64, 48, 0, 90, {}])
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True, locale='fr-FR')
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='if (!window.__mockIndex) window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': 99}) + ';')
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.clock.set_fixed_time('2026-12-31T15:00:00Z')
        await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {len(rows)}')
        M = '__photoMeta'; shot = lambda n: pg.screenshot(path=f'tests/output/nv_{n}.png')
        cur = lambda n, f: pg.evaluate("([n, f]) => __photoMeta.cur(__photoMeta.state.items.find(i => i.name === n), f)", [n, f])
        back = lambda: pg.evaluate('__photoMetaBack()')
        # Outils
        await pg.click('#btn-view'); assert await pg.locator('#place-chips .fchip').all_inner_texts() == ['Galerie', 'Albums', 'Dossiers', 'Personnes', 'Voyages', 'Souvenirs', 'Carte']; await shot('vue')
        await pg.click('#btn-tools'); await pg.wait_for_function("document.querySelector('#toolsdlg [data-k=check] .note').textContent", timeout=60000); await shot('tools'); print(await pg.inner_text('#toolsdlg')); await back()
        # Voyages
        await pg.click('#btn-view'); await pg.click('#place-chips [data-k=trips]'); await pg.wait_for_selector('#grid .album'); await shot('trips')
        assert await pg.inner_text('#appbar h1') == 'Voyages' and await pg.locator('#grid .album .an').all_inner_texts() == ['Lisbonne 2026', 'Porto']
        await pg.click('#grid .album >> nth=1'); assert await pg.evaluate(f'{M}.visibleItems().length') == 2 and await pg.evaluate(f'{M}.state.selected.size') == 0
        assert await pg.locator('#pickbar [data-k=map]').count() == 0; await back(); assert await pg.locator('#grid .album').count() == 2
        await pg.click('#grid .album >> nth=0'); assert '12' in await pg.inner_text('#pickbar .t') and 'juin 2026' in await pg.inner_text('#pickbar .t'); await shot('trip')
        await pg.click('#pickbar [data-k=map]'); await pg.wait_for_timeout(300); assert '12' in await pg.inner_text('#mapview .mvinfo'), await pg.inner_text('#mapview .mvinfo'); await back(); assert await pg.locator('#pickbar').is_visible()
        await back(); assert await pg.locator('#grid .album').count() == 2
        await pg.click('#btn-search'); await pg.keyboard.type('porto'); assert await pg.locator('#grid .album').count() == 1; await back(); await back()
        assert await pg.locator('#grid .album').count() == 2; await back(); assert await pg.locator('#grid .album').count() == 0 and await pg.inner_text('#appbar h1') == 'Photos'
        # Not a trip, one trip per sub-keyword, back
        await pg.click('#btn-view'); await pg.click('#place-chips [data-k=trips]'); names = lambda: pg.locator('#grid .album .an').all_inner_texts()
        async def menu(n, label): await pg.locator('#grid .album', has_text=n).dispatch_event('contextmenu'); await pg.wait_for_selector('dialog.sheet[open]'); await shot('tripmenu'); await pg.click(f'dialog.sheet[open] .sheetbtn:has-text("{label}")'); await pg.wait_for_timeout(200)
        await menu('Porto', "Ce n'est pas un voyage"); assert await names() == ['Lisbonne 2026']; await pg.click('.toast .tact:has-text("Annuler")'); assert await names() == ['Lisbonne 2026', 'Porto']
        await menu('Porto', 'Un voyage par sous-mot-clé'); assert await names() == ['Lisbonne 2026', 'Ribeira'], await names(); await menu('Lisbonne 2026', "Ce n'est pas un voyage"); assert await names() == ['Ribeira'] and await cur('L0.jpg', 'tags') == ['Voyages/Lisbonne 2026']
        await pg.click('#btn-view'); await pg.locator('#trips-off').scroll_into_view_if_needed(); await shot('tripsoff'); await pg.click('#trips-off .fchip >> nth=0'); await pg.click('#trips-off .fchip >> nth=0'); await back(); assert await names() == ['Lisbonne 2026', 'Porto']; await back()
        # Souvenirs
        await pg.click('#btn-view'); await pg.click('#place-chips [data-k=mems]'); D = '#memsdlg '; await pg.wait_for_selector(D + '.strip'); await shot('mems')
        K = "Object.fromEntries([...document.querySelectorAll('#memsdlg .fsec[data-k]')].map(s => [s.dataset.k, s.querySelector('.use').textContent]))"
        g = await pg.evaluate(K); print(g); assert g == {'today': '2 photos', 'week': '1 photo', 'lastmonth': '2 photos'}, g # no 31 November
        await pg.clock.set_fixed_time('2026-12-30T15:00:00Z'); await pg.click(D + '#mem-kinds [data-k=m6]'); g = await pg.evaluate(K); assert g['m1'] == '1 photo' and g['lastmonth'] == '2 photos', g; assert '30 novembre 2026' in await pg.inner_text(D + '[data-k=m1]')
        await pg.clock.set_fixed_time('2026-12-31T15:00:00Z'); await pg.click(D + '#mem-kinds [data-k=m6]'); assert 'm1' not in await pg.evaluate(K)
        await pg.click(D + '#mem-kinds [data-k=week]'); assert 'week' not in await pg.evaluate(K)
        await pg.fill(D + 'input[type=number]', '7'); await pg.select_option(D + 'select', 'm'); await pg.click(D + '[data-k=add]'); assert 'own:7m' not in await pg.evaluate(K)
        await pg.fill(D + 'input[type=number]', '29'); await pg.select_option(D + 'select', 's'); await pg.click(D + '[data-k=add]'); assert (await pg.evaluate(K)).get('own:29s') == '4 photos', await pg.evaluate(K)
        assert await pg.evaluate(f"(e => [e.on.includes('week'), e.own.length])({M}.lib().autotags.souvenirs)") == [False, 2]; await shot('mems2')
        await pg.click(D + '[data-k=today] .use'); assert await pg.evaluate(f"{M}.visibleItems().map(i => i.name).sort().join()") == 'A1.jpg,A2.jpg'; await back(); await pg.wait_for_selector(D + '.strip')
        await pg.click(D + '[data-k=lastmonth] .strip button >> nth=1'); assert await pg.evaluate(f"{M}.state.view") == 'big'; await back(); await back(); await pg.wait_for_selector(D); await back()
        # Shortcuts of the icon
        await pg.evaluate("window.__mockGo = 'today'; PhotosMetaApk.onGo()"); await pg.wait_for_selector('#pickbar .t:has-text("Ce jour-là")'); assert await pg.evaluate(f'{M}.visibleItems().length') == 2
        await pg.evaluate("window.__mockGo = 'search'; PhotosMetaApk.onGo()"); await pg.wait_for_function("document.activeElement.id === 'filter'"); await back(); await back()
        # Undo of a change: rating by the message, one after the other in a window
        sel = lambda *n: pg.evaluate("n => { const m = __photoMeta; m.state.selected.clear(); for (const i of m.state.items) if (n.includes(i.name)) m.state.selected.add(i.id); m.renderPanel(); }", list(n))
        await sel('A1.jpg', 'A2.jpg'); await pg.evaluate("document.activeElement.blur()"); await pg.keyboard.press('4'); assert await cur('A1.jpg', 'rating') == 4
        await pg.click('.toast:has-text("Note") .tact'); assert await cur('A1.jpg', 'rating') in (None, 0) and await pg.evaluate(f"{M}.state.items.filter(i => Object.keys(i.edits).length).length") == 0
        await pg.keyboard.press('3'); await pg.wait_for_timeout(50); await pg.keyboard.press('5'); await pg.wait_for_timeout(50); await pg.keyboard.press('Control+z'); assert await cur('A2.jpg', 'rating') == 3; await pg.keyboard.press('Control+z'); assert not await cur('A2.jpg', 'rating')
        # Keywords of a place, seen and changed from Localisation; photos follow
        await pg.evaluate(f"(() => {{ const m = {M}; m.lib().autotags['lien|sublocation|alfama'] = {{ t: 1, tag: 'Faux/Alfama', v: 'Alfama', s: 'x', p: 'x' }}; m.libBump(); for (const i of m.state.items) if (i.name[0] === 'L') m.setEdit(i, 'tags', ['Voyages/Lisbonne 2026', 'Faux/Alfama']); }})()")
        await sel('L0.jpg'); await pg.evaluate(f'{M}.setMobileTab(true)'); L = '#panel #placelinks '; await pg.locator(L).scroll_into_view_if_needed(); assert 'Faux/Alfama' in await pg.inner_text(L); await shot('links')
        await pg.click(L + '[data-k=editlink]'); E = '#linkdlg '; await pg.click(E + '.chip .x'); await pg.fill(E + 'textarea[aria-label="Mot-clé"]', 'Quartiers/Alfama'); await shot('link'); await pg.click(E + '[data-k=ok]')
        await pg.click('dialog.ask .sheetbtn:has-text("Changer aussi les photos")'); await pg.wait_for_timeout(150); assert await cur('L5.jpg', 'tags') == ['Voyages/Lisbonne 2026', 'Quartiers/Alfama']; assert 'Quartiers/Alfama' in await pg.inner_text(L)
        await pg.click(L + '[data-k=editlink]'); await pg.click(E + '[data-k=drop]'); await pg.click('dialog.ask .sheetbtn:has-text("Changer aussi les photos")'); await pg.wait_for_timeout(150); assert await cur('L5.jpg', 'tags') == ['Voyages/Lisbonne 2026']; assert 'aucun mot-clé' in await pg.inner_text(L)
        # Keywords used last
        await pg.evaluate(f"{M}.addTags([{M}.state.items.find(i => i.name === 'M1.jpg')], ['Divers/Chat'])"); await sel('M2.jpg'); C = '#panel .tagscale[data-f=last] [data-k="Divers/Chat"]'
        await pg.locator(C).scroll_into_view_if_needed(); await shot('last'); await pg.click(C); assert await cur('M2.jpg', 'tags') == ['Divers/Chat'] and await pg.locator(C).count() == 0
        await pg.evaluate(f'{M}.setMobileTab(false)')
        # Paramètres: folded, searched
        await pg.click('#btn-more'); S = '#moredlg '; await shot('settings'); assert await pg.locator(S + '> .fsec.foldable').count() >= 4
        await pg.click(S + '[data-k=find]'); await pg.keyboard.type('thème'); assert await pg.locator(S + '#theme-seg').is_visible() and not await pg.locator(S + '#btn-lib').is_visible(); await shot('settings_find')
        await back(); assert await pg.locator(S + '#btn-lib').is_visible(); await pg.click(S + '.flabel:has-text("Affichage")'); assert not await pg.locator(S + '#theme-seg').is_visible(); await pg.click(S + '.gfold'); assert await pg.locator(S + '#theme-seg').is_visible(); await pg.click(S + '[data-act=close]')
        # Search in Vérifier, À traiter, Voyages à nommer; undo in a window
        for k, w, q in (('todo', '#tododlg', 'zzz'), ('events', '#eventsdlg', 'juillet'), ('check', '#checkdlg', 'zzz')):
            await pg.click('#btn-view'); await pg.click('#btn-tools'); await pg.click(f'#toolsdlg [data-k={k}]'); await pg.wait_for_selector(w + ' [data-k=find]', timeout=60000); await pg.wait_for_timeout(500)
            await pg.click(w + ' [data-k=find]'); await pg.keyboard.type(q); await pg.wait_for_timeout(200); await shot('find_' + k)
            if k != 'events': assert 'Aucun résultat' in await pg.inner_text(w)
            else: assert 'juillet 2026' in await pg.inner_text(w), await pg.inner_text(w)
            await back(); await shot('win_' + k); await back(); await pg.wait_for_timeout(150); assert await pg.locator(w).count() == 0
        await pg.click('#btn-view'); await pg.click('#btn-tools'); await pg.click('#toolsdlg [data-k=todo]'); T = '#tododlg '; await pg.wait_for_selector(T + '#btn-todoall', timeout=60000); n0 = await pg.evaluate(f"JSON.stringify({M}.state.items.map(i => i.edits))")
        await pg.click(T + '#btn-todoall'); await pg.wait_for_selector(T + '[data-k=undostep]'); assert n0 != await pg.evaluate(f"JSON.stringify({M}.state.items.map(i => i.edits))"); await pg.wait_for_timeout(300)
        await pg.click(T + '[data-k=undostep]'); await pg.wait_for_timeout(300); assert n0 == await pg.evaluate(f"JSON.stringify({M}.state.items.map(i => i.edits))"); await shot('undone')
        assert not errs, errs; print('OK t_newviews'); await b.close()
asyncio.run(main())
