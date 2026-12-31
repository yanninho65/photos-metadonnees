"""Selection mode (long press on a phone, button on a computer), mosaic and pinch, short dates, albums, groups by day,
proposed keywords, undo of the last save (phone and folder), phone's trash. Usage: python3 tests/e2e/t_select.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
CAM, TRIP = 'DCIM/Camera/', 'Pictures/Voyage/'
def meta(d, off='-05:00', tags=None, gps=None):
    m = {'ExifIFD:DateTimeOriginal': d, 'ExifIFD:OffsetTimeOriginal': off}
    if tags: m['XMP-digiKam:TagsList'] = tags
    if gps: m.update({'GPS:GPSLatitude': gps[0], 'GPS:GPSLongitude': gps[1]})
    return m
F = [(CAM, 'a.jpg', meta('2026:12:25 11:30:00')), (CAM, 'b.jpg', meta('2026:12:25 18:05:09', tags=['Fêtes/Noël'])), (CAM, 'c.jpg', meta('2026:12:24 09:00:00', gps=(14.6, -61.07))),
     (TRIP, 'd.jpg', meta('2026:10:02 09:00:00', tags=['Voyages/Martinique'], gps=(14.601, -61.071))), (TRIP, 'e.jpg', meta('2019:05:02 09:00:00', tags=['Voyages/Loin'], gps=(48.8, 2.3)))]
F += [(CAM, f'z{i:02d}.jpg', meta(f'2025:01:{i + 1:02d} 08:00:00')) for i in range(28)]
row = lambda i, f: [i + 1, 'mock:' + f[0] + f[1], f[0], f[1], 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i + 1, f[2]]
rows = [row(i, f) for i, f in enumerate(F)]
gone = row(99, (CAM, 'old.jpg', meta('2026:12:20 08:00:00')))
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [[100, 1]], 'excl': [], 'seq': len(rows)}) + ';window.__mockTrash = ' + json.dumps(
    [{'uri': gone[1], 'name': 'old.jpg', 'rel': CAM, 'mime': 'image/jpeg', 'size': 5631, 'expires': 4102444800, 'row': gone}]) + ';'
P = '__photoMeta'

async def phone(b):
    ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True)
    await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
    pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
    await pg.evaluate("""async (files) => { const d = new Uint8Array(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer());
      for (const [rel, n] of files) __mockFs.set(rel + n, { data: d.slice(), mtime: 1766000000000 }); }""", F + [(CAM, 'old.jpg', 0)])
    await pg.wait_for_function(f'{P}.state.items.length === {len(F)}', timeout=30000)
    await pg.evaluate(f'{P}.state.items.forEach(i => {{ i.meta.light = false; }})')  # rows richer than the file served: not read again
    cdp = await ctx.new_cdp_session(pg)
    card = lambda n: f'#grid .card:has-text("{n}")'
    sel = lambda: pg.evaluate(f"[...{P}.state.selected].map(i => {P}.state.byId.get(i).name).sort()")
    async def center(s): r = await pg.locator(s).first.bounding_box(); return r['x'] + r['width'] / 2, r['y'] + r['height'] / 2
    async def hold(s, ms=600):
        x, y = await center(s)
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); await pg.wait_for_timeout(ms)
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); await pg.wait_for_timeout(150)
    async def pinch(a, z):
        t = lambda g: [{'x': 200 - g / 2, 'y': 400, 'id': 1}, {'x': 200 + g / 2, 'y': 400, 'id': 2}]
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': t(a)})
        for i in range(1, 9): await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': t(a + (z - a) * i / 8)})
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); await pg.wait_for_timeout(200)
    # dates, zone on demand
    cap = await pg.inner_text(card('b.jpg') + ' .dt'); print('date', cap); assert cap == '25/12/26 18:05'
    await pg.click('#btn-view'); await pg.click('#caps-chips [data-k=zone]'); await pg.click('#viewdlg .frow button')
    assert await pg.inner_text(card('b.jpg') + ' [data-k=zone]') == 'UTC−5'
    # no circle until a long press; then the whole photo is the target
    op = lambda n: pg.eval_on_selector(card(n) + ' .chk', 'e => getComputedStyle(e).opacity')
    assert await op('a.jpg') == '0'; await hold(card('a.jpg')); assert await sel() == ['a.jpg'] and await op('b.jpg') == '1' and await pg.is_hidden('#panel')
    await pg.tap(card('b.jpg')); assert await sel() == ['a.jpg', 'b.jpg'] and await pg.is_hidden('#panel')
    await pg.screenshot(path='tests/output/sel_phone.png')
    await pg.tap(card('b.jpg')); await pg.tap(card('a.jpg')); assert await sel() == [] and not await pg.evaluate(f'{P}.state.picking')
    await hold(card('a.jpg')); assert await pg.evaluate(f'{P}.back()') and await sel() == []
    await pg.tap(card('a.jpg')); assert await pg.is_visible('#panel')  # plain tap: edit view, as before
    # proposed keywords: same day (b), one tap adds it
    props = lambda: pg.evaluate("[...document.querySelectorAll('.tagprops .fchip')].map(e => e.dataset.k)")
    assert await props() == ['Fêtes/Noël'], await props()
    await pg.click('.tagprops .fchip'); assert await pg.evaluate(f"{P}.cur({P}.state.items.find(i => i.name === 'a.jpg'), 'tags')") == ['Fêtes/Noël'] and await props() == []
    assert await pg.evaluate(f"{P}.proposedTags([{P}.state.items.find(i => i.name === 'c.jpg')]).map(e => e.t)") == ['Voyages/Martinique']
    # menu of the Personnes section
    await pg.click('#panel section[data-title="Personnes"] .more'); assert 'Apprendre les visages déjà nommés' in await pg.inner_text('dialog[open]'); await pg.click('dialog[open] .cancel')
    # save, then undo: exactly the bytes from before
    digest = f"(async () => [...new Uint8Array(await crypto.subtle.digest('SHA-256', __mockFs.get('{CAM}a.jpg').data))].join())()"
    before = await pg.evaluate(digest)
    await pg.evaluate(f"void {P}.saveAll()"); await pg.wait_for_selector('.toast .tact', timeout=90000); assert await pg.evaluate(digest) != before
    # kept for it: only what changed, no copy of a whole file; dropped once too old, the page still open
    kept = await pg.evaluate(f"{P}.idb('readonly', s => s.getAll(IDBKeyRange.bound('undo:0', 'undo:9'))).then(l => l.map(v => v.parts ? v.parts.reduce((n, x) => n + (x.byteLength || 0), 0) / v.size : 9))")
    assert len(kept) == 1 and kept[0] < 0.9 and not await pg.evaluate(f"{P}.idb('readonly', s => s.get('cut:file'))"), kept; print('undo', kept)
    await pg.evaluate(f'{P}.undoOld()'); assert await pg.evaluate(f'!!{P}.undo.last')
    await pg.click('.toast .tact'); await pg.click('dialog[open] .sheetbtn:has-text("Remettre")'); await pg.wait_for_selector('.toast:has-text("Enregistrement annulé")', timeout=60000)
    assert await pg.evaluate(digest) == before and not await pg.evaluate(f'{P}.undo.last'); await pg.evaluate(f'{P}.setMobileTab(false)')
    await pg.evaluate(f"{P}.idb('readwrite', s => {{ s.put({{ t: 1, list: [] }}, 'undo'); s.put('x', 'undo:0'); }})"); await pg.evaluate(f'{P}.undoOld()')
    assert await pg.evaluate(f"{P}.idb('readonly', s => s.count(IDBKeyRange.bound('undo', 'undo:z')))") == 0
    # groups by day, newest first
    await pg.click('#btn-group'); await pg.click('#facet-group [data-k=day]'); await pg.click('#groupdlg [data-k=close]')
    g = await pg.evaluate("[...document.querySelectorAll('#grid .ghead .gt')].map(e => e.textContent).slice(0, 3)"); print(g)
    assert g == ['Vendredi 25 décembre 2026', 'Jeudi 24 décembre 2026', 'Mardi 1 décembre 2026'], g  # a.jpg: the date of the file served, read back after the save
    # mosaic and pinch
    await pg.click('#btn-group'); await pg.click('#groupdlg [data-k=ungroup]'); await pg.click('#groupdlg [data-k=close]')
    await pg.click('#btn-view'); await pg.click('#layout-seg [data-layout=mosaic]')
    assert await pg.is_visible('#cols-seg') and await pg.is_hidden('#thumbs-seg') and await pg.is_hidden('#caps-chips')
    await pg.screenshot(path='tests/output/sel_view.png'); await pg.click('#viewdlg .frow button')
    cols = lambda: pg.evaluate("getComputedStyle(document.querySelector('#grid')).gridTemplateColumns.split(' ').length")
    assert await cols() == 4; await pinch(100, 150); assert await cols() == 3, await cols(); await pinch(300, 100); assert await cols() >= 5, await cols()
    assert await sel() in ([], ['a.jpg']); assert not await pg.evaluate(f'{P}.state.picking')
    await hold('#grid .card >> nth=2'); await pg.wait_for_timeout(300); await pg.screenshot(path='tests/output/sel_mosaic.png'); await pg.evaluate(f'{P}.back()')
    # albums
    await pg.click('#btn-view'); await pg.click('#place-chips [data-k=albums]')
    ac = await pg.evaluate("[...document.querySelectorAll('.album .ac')].map(e => [...e.children].map(c => c.textContent).join(' · '))"); print(ac, await pg.inner_text('#appbar h1'), await pg.inner_text('#status'))
    assert ac == ['31 éléments · 2025 – 2026', '2 éléments · 2019 – 2026'] and await pg.inner_text('#appbar h1') == 'Albums' and (await pg.inner_text('#status')).startswith('2 albums · 33 photos')
    await pg.screenshot(path='tests/output/sel_albums.png')
    # albums: infos, groups, fold, search by date, filters (dates, folder), bar, columns
    alb = lambda: pg.evaluate("[...document.querySelectorAll('.album .an')].map(e => e.textContent)"); fil = lambda c: pg.evaluate(f"{P}.setFacet({{ has: {json.dumps(c)} }})")
    await pg.click('#btn-view'); await pg.click('#albcaps-chips [data-k=size]'); await pg.click('#layout-seg [data-layout=grid]'); await pg.click('#viewdlg .frow button')
    assert 'Ko' in await pg.inner_text('.album .ac'); await pg.click('#btn-group')
    for k, g in (('day', ['Jeudi 24 décembre 2026', 'Vendredi 2 octobre 2026']), ('year', ['2026']), ('month', ['Décembre 2026', 'Octobre 2026'])):
        await pg.click(f'#facet-group [data-k={k}]'); h = await pg.evaluate("[...document.querySelectorAll('#grid .ghead .gt')].map(e => e.textContent)")
        print(h); assert len(h) == len(g) and (k != 'month' or h == g) and (k != 'year' or h == g), h
    await pg.click('#groupdlg [data-k=close]'); assert await pg.locator('#grid .gsel').count() == 0 and (await pg.inner_text('#btn-group')).strip() == 'Mois'
    await pg.screenshot(path='tests/output/alb_month.png')
    await pg.click('#foldslot button'); assert await alb() == []; await pg.click('#foldslot button'); assert await alb() == ['Camera', 'Voyage']
    await pg.click('#btn-search')
    for q, w in (('mai 2019', ['Voyage']), ('oct 2026', ['Voyage']), ('24/12', ['Camera']), ('2026', ['Camera', 'Voyage']), ('voy', ['Voyage']), ('1999', [])):
        await pg.fill('#filter', q); assert await alb() == w, (q, await alb())
    await pg.fill('#filter', ''); await pg.press('#filter', 'Enter')
    await fil({'year': 2019}); assert await alb() == ['Voyage'] and (await pg.inner_text('.album .ac')).startswith('1 élément'); assert '1 album' in await pg.inner_text('#facetbar')
    await pg.click('.album'); assert await pg.locator('#grid .card').count() == 1; await pg.evaluate(f'{P}.back()'); await fil({'year': 0})
    await pg.click('#btn-filter'); await pg.click('#facet-folder .tw[title="Déplier"]:near(:text("Pictures"))') if await pg.locator('#facet-folder [data-p="Pictures/Voyage"]').count() == 0 else None
    # Folders as a tree: with sub-folders, the folder alone, off
    fold = lambda p: pg.click(f'#facet-folder [data-p="{p}"]'); has = lambda: pg.evaluate("__photoMeta.facet.has.folder")
    await fold('Pictures'); assert await has() == ['Pictures/*'] and 'Voir 1 album' in await pg.inner_text('#filterdlg .frow'); await pg.locator('#facet-folder').scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/folder_tree.png')
    assert await pg.is_disabled('#facet-folder [data-p="Pictures/Voyage"] input')
    await fold('Pictures'); assert await has() == ['Pictures'] and await pg.evaluate("document.querySelector('#facet-folder [data-p=Pictures] input').indeterminate"); await pg.screenshot(path='tests/output/folder_tree2.png')
    await fold('Pictures'); assert await has() is None
    await fold('Pictures/Voyage'); assert await has() == ['Pictures/Voyage']; assert 'Voir 1 album' in await pg.inner_text('#filterdlg .frow'); await pg.screenshot(path='tests/output/alb_filter.png'); await pg.click('#filterdlg .frow button:has-text("Voir")')
    assert await alb() == ['Voyage']; await pg.click('#btn-view'); await pg.click('#place-chips [data-k=gallery]'); assert await pg.locator('#grid .card').count() == 2
    await fil({'folder': None}); await pg.click('#btn-search'); await pg.click('#fscopes [data-k=date]'); await pg.fill('#filter', 'mai 2019'); assert await pg.locator('#grid .card').count() == 1; await pg.click('#fscopes [data-k=all]'); await pg.click('#btn-search-close')
    await pg.click('#btn-view'); await pg.click('#place-chips [data-k=albums]'); await pg.click('#btn-view'); await pg.click('#layout-seg [data-layout=mosaic]'); await pg.click('#cols-seg [data-cols="2"]'); await pg.screenshot(path='tests/output/alb_view.png'); await pg.click('#viewdlg .frow button')
    assert await cols() == 2; await pg.screenshot(path='tests/output/alb_mosaic.png'); await pinch(300, 100); assert await cols() > 2; await pg.screenshot(path='tests/output/alb_mosaic4.png')
    # trash
    await pg.click('#btn-view'); await pg.click('#btn-tools'); await pg.click('#toolsdlg [data-k=trash]'); await pg.wait_for_selector('#trashdlg .card'); await pg.click('#trashdlg .card'); await pg.wait_for_timeout(300)
    await pg.screenshot(path='tests/output/sel_trash.png'); await pg.click('#trashdlg button:has-text("Restaurer")')
    await pg.wait_for_selector('.toast:has-text("restauré")'); await pg.evaluate("PhotosMetaApk.onIndex({ running: false })"); await pg.wait_for_function(f"{P}.state.items.some(i => i.name === 'old.jpg')")
    assert not errs, errs

async def desk(b):
    ctx = await b.new_context(viewport={'width': 1300, 'height': 860}); pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL.replace('apk.html', 'Photos-metadonnees.html')); await pg.wait_for_function('window.__photoMeta')
    await pg.evaluate("""async () => { const r = await navigator.storage.getDirectory(), d = await r.getDirectoryHandle('sel', { create: true }), b = await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer();
      for (const n of ['1.jpg', '2.jpg', '3.jpg']) { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(b); await w.close(); } window.__dir = d; await __photoMeta.loadFolder(d); }""")
    await pg.wait_for_function(f'{P}.state.items.every(i => i.meta) && !{P}.state.loading', timeout=90000)
    n = lambda: pg.evaluate(f'{P}.state.selected.size'); c = '#grid .card >> nth='
    await pg.click(c + '0'); await pg.click(c + '1'); assert await n() == 1
    await pg.click('#btn-pick'); await pg.click(c + '0'); await pg.click(c + '2'); assert await n() == 3; await pg.click(c + '2'); assert await n() == 2
    await pg.screenshot(path='tests/output/sel_desk.png')
    await pg.click('#btn-pick'); assert await n() == 2; await pg.click(c + '2'); assert await n() == 1
    await pg.click('#btn-pick'); await pg.keyboard.press('Escape'); assert await n() == 0 and not await pg.evaluate(f'{P}.state.picking')
    files = lambda: pg.evaluate("(async () => { const o = {}; for await (const [n, h] of __dir.entries()) o[n] = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await (await h.getFile()).arrayBuffer()))].slice(0, 6).join(); return o; })()")
    was = await files()
    # title on two photos, one also renamed, one only renamed; one changed by something else after the save
    await pg.evaluate(f"(() => {{ const [a, b, c] = {P}.state.items; {P}.setEdit(a, 'title', 'A'); a.rename = 'neuf'; {P}.setEdit(b, 'title', 'B'); c.rename = 'autre'; {P}.afterEdit([a, b, c]); }})()")
    names = await pg.evaluate(f'[...{P}.state.items].map(i => i.rename)'); await pg.evaluate(f'{P}.saveAll()'); now = await files(); print(names, list(now)); assert len(now) == 3 and now != was
    await pg.reload(); await pg.wait_for_function('window.__photoMeta')
    await pg.evaluate("(async () => { __dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('sel'); const w = await (await __dir.getFileHandle('2.jpg')).createWritable({ keepExistingData: true }); await w.seek((await (await __dir.getFileHandle('2.jpg')).getFile()).size); await w.write('x'); await w.close(); await __photoMeta.loadFolder(__dir); })()")
    await pg.wait_for_function(f'{P}.state.items.every(i => i.meta) && !{P}.state.loading', timeout=90000)
    other = (await files())['2.jpg']
    await pg.keyboard.press('Control+z'); await pg.click('dialog[open] .sheetbtn:has-text("Remettre")'); await pg.wait_for_selector('.toast.error:has-text("modifié depuis")', timeout=60000)
    end = await files(); print(end); assert end == {'1.jpg': was['1.jpg'], '3.jpg': was['3.jpg'], '2.jpg': other}, (was, end)
    assert not errs, errs

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        await phone(b); await desk(b); await b.close(); print('OK')
asyncio.run(main())
