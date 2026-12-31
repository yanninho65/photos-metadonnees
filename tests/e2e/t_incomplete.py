"""« Incomplet »: view grouped by what is missing, categories with the usual filters and groups, expected keywords (« Continent »), definition in
Paramètres, block in « Vérifier » (proposals, Ajouter, Ignorer). « Mots-clés automatiques »: search, change, several keywords for a place.
Usage: python3 tests/e2e/t_incomplete.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; rows = []
def add(name, folder='DCIM/Camera/', date=None, gps=True, author=True, tags=(), city='', off='+01:00'):
    m = {'IFD0:Model': 'Galaxy S26'}
    if date: m.update({'ExifIFD:DateTimeOriginal': date, 'ExifIFD:OffsetTimeOriginal': off})
    if gps: m.update({'GPS:GPSLatitude': 48.86, 'GPS:GPSLatitudeRef': 'N', 'GPS:GPSLongitude': 2.34, 'GPS:GPSLongitudeRef': 'E'})
    if author: m['XMP-dc:Creator'] = ['Yann']
    if tags: m['XMP-digiKam:TagsList'] = list(tags)
    if city: m['XMP-photoshop:City'] = city
    i = len(rows) + 1; rows.append([i, 'mock:' + folder + name, folder, name, 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i, m])
D = '2026:03:11 10:00:00'
add('ok.jpg', date=D, tags=['Continent/Asie'])
add('IMG_20260403_102000.jpg', tags=['Continent/Europe'])                 # date in the name
add('nogps.jpg', 'DCIM/A/', '2026:05:02 10:00:00', gps=False, tags=['Continent'])
add('noauthor.jpg', 'DCIM/A/', '2026:06:02 10:00:00', author=False)
add('both.jpg', 'DCIM/B/', '2026:06:03 10:00:00', gps=False, author=False, city='Lyon', tags=['Lieux/Lyon'])
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True); errs = []; M = '__photoMeta'
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';')
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && {M}.state.items.length === {len(rows)}')
        await pg.evaluate(f"{M}.state.items.forEach(i => {{ i.meta.light = false; }})")
        shot = lambda n: pg.screenshot(path=f'tests/output/inc_{n}.png')
        shown = lambda: pg.evaluate(f"{M}.visibleItems().map(i => i.name).sort()")
        heads = lambda: pg.evaluate("[...document.querySelectorAll('#grid .ghead')].map(x => x.innerText.replace(/\\s+/g, ' ').trim())")
        chips = lambda: pg.evaluate("[...document.querySelectorAll('#incbar .fchip')].map(x => x.innerText.replace(/\\s+/g, ' ').trim())")
        cur = lambda n, f: pg.evaluate("([n, f]) => __photoMeta.cur(__photoMeta.state.items.find(i => i.name === n), f)", [n, f])
        fits = lambda s: pg.evaluate(f"(() => {{ const d = document.querySelector('{s}'); return d.scrollWidth <= d.clientWidth + 1; }})()")
        group0 = await pg.evaluate(f"{M}.facet.group")
        # The view, from Vue
        await pg.click('#btn-view'); await pg.click('#btn-tools'); await pg.click('#toolsdlg [data-k=inc]'); await pg.wait_for_selector('#incbar .fchip')
        assert len(await shown()) == 4 and 'ok.jpg' not in await shown(); print(await heads(), await chips())
        assert [x.split(' ')[0:2] for x in await heads()] == [['Sans', 'GPS'], ['Sans', 'date'], ['Sans', 'auteur']] and await chips() == ['Toutes 4', 'GPS 2', 'Date 1', 'Auteur 2'], (await heads(), await chips()); await shot('all')
        # A category without photo is left out, « Toutes » and the one looked at stay; the cross closes the view, filters and groups kept
        await pg.evaluate(f"{M}.setFacet({{ has: {{ folder: ['DCIM/Camera'] }} }})"); assert await chips() == ['Toutes 1', 'Date 1'], await chips()
        await pg.click('#incbar [data-k=date]'); await pg.evaluate(f"{M}.setFacet({{ group: 'folder', has: {{ folder: ['DCIM/A'] }} }})"); assert await chips() == ['Toutes 2', 'GPS 1', 'Date 0', 'Auteur 1'], await chips(); await shot('close')
        await pg.click('#incbar [data-k=close]'); assert not await pg.is_visible('#incbar') and await shown() == ['noauthor.jpg', 'nogps.jpg'] and await pg.evaluate(f"{M}.facet.group") == 'folder', await shown()
        await pg.click('#facetbar button.icon'); await pg.evaluate(f"{M}.setFacet({{ group: '{group0}' }})"); await pg.click('#btn-view'); await pg.click('#btn-tools'); await pg.click('#toolsdlg [data-k=inc]'); await pg.wait_for_selector('#incbar .fchip'); await pg.click('#incbar [data-k=close]'); assert await pg.evaluate(f"{M}.facet.group") == group0
        await pg.click('#btn-view'); await pg.click('#btn-tools'); await pg.click('#toolsdlg [data-k=inc]'); await pg.wait_for_selector('#incbar .fchip')
        # A keyword expected, one of its sub-keywords is enough
        await pg.click('#incbar [data-k=set]'); await pg.wait_for_selector('#incdlg[open]'); assert await fits('#incdlg'); await pg.click('#incdlg [data-k=addtag]'); await pg.click('#newtagdlg label[title="Continent"]'); await pg.click('#newtagdlg [data-k=ok]')
        await pg.wait_for_selector('#incdlg .xrow[data-tag="Continent"]'); await shot('set'); await pg.click('#incdlg .frow button:has-text("Fermer")')
        await pg.wait_for_timeout(300); assert (await chips())[-1] == 'Continent 3', await chips()
        await pg.click('#incbar [data-k="tag:Continent"]'); assert await shown() == ['both.jpg', 'noauthor.jpg', 'nogps.jpg']; assert await pg.evaluate(f"{M}.facet.group") == group0; await shot('one')
        # The usual groups and filters inside a category; the category is no filter to clear
        await pg.evaluate(f"{M}.setFacet({{ group: 'folder', has: {{ folder: ['DCIM/A'] }} }})"); assert await shown() == ['noauthor.jpg', 'nogps.jpg'] and len(await heads()) == 1 and (await chips())[0] == 'Toutes 2', (await shown(), await heads(), await chips())
        await pg.click('#facetbar button.icon'); assert len(await shown()) == 3 and len(await heads()) == 2
        # « Compléter » in the bar: the section of what is missing alone, for the photos selected
        E = '#editdlg'; pick = lambda l: pg.evaluate(f"(l) => {{ const m = {M}; m.state.selected.clear(); m.state.items.filter(i => l.includes(i.name)).forEach(i => m.state.selected.add(i.id)); m.renderPanel(); }}", l)
        for w in (384, 344):
            await pg.set_viewport_size({'width': w, 'height': 832}); await pg.wait_for_timeout(200)
            assert await pg.evaluate("[...document.querySelectorAll('#fbar .fbtns > *')].filter(b => b.offsetParent).every(b => { const r = b.getBoundingClientRect(), f = document.querySelector('#fbar').getBoundingClientRect(); return r.left >= f.left && r.right <= f.right; })"), w
            await shot(f'bar{w}')
        await pg.set_viewport_size({'width': 384, 'height': 832})
        await pg.click('#incbar [data-k=author]'); assert await shown() == ['both.jpg', 'noauthor.jpg']; await pick(['noauthor.jpg']); await pg.click('#btn-fill'); await pg.wait_for_selector(E + '[open]')
        assert await pg.locator(E + ' section').count() == 1 and await pg.inner_text(E + ' .sheethead') and 'Auteur' in await pg.inner_text(E + ' .sheethead'); await shot('fill')
        await pg.locator(E + ' textarea').first.fill('Zoé'); await pg.locator(E + ' textarea').first.dispatch_event('change'); await pg.click(E + ' .frow button'); await pg.wait_for_timeout(300)
        assert await cur('noauthor.jpg', 'author') == ['Zoé'] and await shown() == ['both.jpg'] and not await pg.evaluate(f"{M}.state.selected.size")
        await pg.click('#incbar [data-k="*"]'); await pick(['both.jpg']); await pg.click('#btn-fill'); await pg.wait_for_selector('dialog.sheet[open]:has-text("Compléter")'); await shot('fillwhich')
        await pg.click('dialog.sheet[open] .sheetbtn:has-text("GPS")'); await pg.wait_for_selector(E + '[open]'); assert 'Localisation' in await pg.inner_text(E + ' .sheethead'); await pg.click(E + ' .frow button'); await pg.wait_for_timeout(300)
        await pick([]); await pg.click('#incbar [data-k="tag:Continent"]')
        # An edit takes the photo away; Back: everything, then the view is left with its groups
        await pg.evaluate(f"(() => {{ const m = {M}, it = m.state.items.find(i => i.name === 'nogps.jpg'); m.setEdit(it, 'tags', ['Continent/Afrique']); m.afterEdit([it]); }})()"); assert await shown() == ['both.jpg', 'noauthor.jpg']
        await pg.evaluate(f"{M}.back()"); assert await pg.evaluate(f"{M}.facet.inc") == '*' and await pg.evaluate(f"{M}.facet.group") == 'missing'
        await pg.evaluate(f"{M}.back()"); assert await pg.evaluate(f"[{M}.facet.inc, {M}.facet.group]") == ['', 'folder'] and len(await shown()) == 5 and not await pg.is_visible('#incbar') and not await pg.is_visible('#btn-fill')
        # Vérifier, one photo: what is missing, the proposal that fills it once only
        async def check(names):
            await pg.wait_for_selector('#checkdlg', state='detached')
            await pg.evaluate(f"(l) => {{ const m = {M}; m.openCheck(null, l.length === 1 ? m.state.items.find(i => i.name === l[0]) : null, l.length > 1 ? m.state.items.filter(i => l.includes(i.name)) : null); }}", names); await pg.wait_for_selector('#checkdlg [data-k^=inc]')
        secs = lambda: pg.evaluate("[...document.querySelectorAll('#checkdlg .fsec')].map(s => s.dataset.k)"); W = '#checkdlg'
        await check(['IMG_20260403_102000.jpg']); await shot('check'); assert (await secs())[0] == 'inc' and 'todo-date' not in await secs() and 'Manque : date' in await pg.inner_text(W + ' [data-k=inc]'), await secs()
        await pg.click(W + ' [data-k=inc] [data-k=fix]'); assert await cur('IMG_20260403_102000.jpg', 'date') == '2026:04:03 10:20:00' and 'inc' not in await secs(); await pg.keyboard.press('Escape')
        await check(['both.jpg']); assert await pg.locator(W + ' [data-k=inc] li').count() == 3
        await pg.locator(W + ' [data-k=inc] li:has-text("auteur") [data-k=edit]').click(); await pg.wait_for_selector('#editdlg[open]'); await pg.locator('#editdlg textarea').first.fill('Marine'); await pg.locator('#editdlg textarea').first.dispatch_event('change'); await pg.click('#editdlg .frow button'); await pg.wait_for_timeout(300); assert await cur('both.jpg', 'author') == ['Marine'] and await pg.locator(W + ' [data-k=inc] li').count() == 2
        # Ignored: complete everywhere, until shown again
        await pg.locator(W + ' [data-k=inc] li:has-text("GPS") button[title=Ignorer]').click(); assert await pg.evaluate(f"{M}.incLacks({M}.state.items.find(i => i.name === 'both.jpg')).map(d => d.k)") == ['tag:Continent']
        await pg.click(W + ' button:has-text("Réafficher les ignorés (1)")'); assert await pg.locator(W + ' [data-k=inc] li').count() == 2; await pg.keyboard.press('Escape')
        # Several photos: one block per section, « Ajouter » for all of them
        await check(['nogps.jpg', 'both.jpg', 'noauthor.jpg']); await shot('several'); l = await secs(); print(l); assert 'inc-Mots-clés' in l and 'inc-Localisation' in l; await pg.click(W + ' [data-k="inc-Localisation"] [data-k=addall]'); await pg.wait_for_selector('#editdlg[open]'); assert '2' in await pg.inner_text('#editdlg .sheethead'); await pg.click('#editdlg .frow button'); await pg.wait_for_timeout(300); await pg.keyboard.press('Escape')
        # Automatic keywords: several for one place, the photos follow if agreed; search; change
        A = '#autotagdlg'; L = '#linkdlg'
        await pg.evaluate(f"void {M}.openAutoTags()"); await pg.wait_for_selector(A + '[open]'); await pg.click(A + ' [data-k=addlink]'); await pg.select_option(L + ' select', 'city'); await pg.fill(L + ' textarea[aria-label="Nom du lieu"]', 'Lyon')
        await pg.fill(L + ' textarea[aria-label="Mot-clé"]', 'Lieux/Lyon ; Fêtes/Lumières'); await pg.click(L + ' [data-k=add]'); assert await pg.locator(L + ' .chip').count() == 2; await shot('link'); assert await fits(L); await pg.click(L + ' [data-k=ok]')
        await pg.click('dialog.ask[open] .sheetbtn:has-text("Changer aussi")'); await pg.wait_for_timeout(200); assert await cur('both.jpg', 'tags') == ['Lieux/Lyon', 'Fêtes/Lumières'], await cur('both.jpg', 'tags')
        await pg.evaluate(f"{M}.libPut('autotags', 'lien|city|nice', {{ tag: 'Lieux/Nice', s: 'x', p: 'Nice → Lieux/Nice' }})") # as kept before
        await pg.click(A + ' [data-k=find]'); await pg.fill(A + ' input[type=search]', 'lumieres'); await pg.wait_for_timeout(100); assert await pg.locator(A + ' .xrow').count() == 1 and not await pg.locator(A + ' [data-k=starts]').count(); await shot('search')
        await pg.click(A + ' [data-k=editlink]'); await pg.locator(L + ' .chip:has-text("Lyon") .x').click(); await pg.click(L + ' [data-k=ok]'); await pg.click('dialog.ask[open] .sheetbtn:has-text("Changer aussi")'); await pg.wait_for_timeout(200); assert await cur('both.jpg', 'tags') == ['Fêtes/Lumières'], await cur('both.jpg', 'tags')
        await pg.fill(A + ' input[type=search]', 'nice'); await pg.click(A + ' [data-k=editlink]'); assert await pg.input_value(L + ' textarea[aria-label="Nom du lieu"]') == 'Nice'; await pg.click(L + ' .frow .ghost'); await pg.fill(A + ' input[type=search]', ''); await shot('auto'); assert await fits(A)
        await pg.click(A + ' .frow button:has-text("Fermer")')
        assert not errs, errs; await b.close(); print('t_incomplete OK')
asyncio.run(main())
