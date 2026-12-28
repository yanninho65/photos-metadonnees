"""Files of the phone (Android app, mock bridge): share, open with, trash, rename, move, rename a folder; buttons left of
« Modifier » / « Photos » (on their own line when changes are pending), back-to-top first of them. Usage: python3 tests/e2e/t_files.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
FILES = [('Photos/2019/Paris/', f'P{i}.jpg') for i in range(4)] + [('DCIM/Camera/', 'C1.jpg'), ('DCIM/Camera/', 'C2.jpg')]
rows = [[i + 1, 'mock:' + r + n, r, n, 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i + 1, {}] for i, (r, n) in enumerate(FILES)]
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async (files) => { const d = new Uint8Array(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer());
          for (const [rel, n] of files) __mockFs.set(rel + n, { data: d.slice(), mtime: 1766000000000 }); }""", FILES)
        await pg.wait_for_function('__photoMeta.state.items.length === 6', timeout=30000)
        await pg.evaluate('window.__photoMeta.putIncomplete([], [])') # nothing expected of a photo here (« Incomplet »: t_incomplete)
        P = '__photoMeta'
        shown = lambda: pg.evaluate("[...document.querySelectorAll('#actions > button')].filter(b => b.offsetParent && getComputedStyle(b).display !== 'none').map(b => b.id)")
        names = lambda: pg.evaluate(f"Object.fromEntries({P}.state.items.map(i => [i.name, i.rel]))")
        item = lambda t: pg.click(f'dialog[open] .sheetbtn:has-text("{t}")')
        fits = lambda: pg.evaluate("[...document.querySelectorAll('#actions > *')].every(b => { const r = b.getBoundingClientRect(); return !r.width || (r.left >= 0 && r.right <= innerWidth + .5); })")
        assert await shown() == ['btn-all', 'tab-edit'], await shown()
        tick = lambda n: pg.dispatch_event(f'.card:has-text("{n}") .chk', 'click')
        await tick('P0.jpg'); await tick('P1.jpg')
        assert await shown() == ['act-check', 'btn-all', 'act-share', 'act-move', 'act-rename', 'act-trash', 'tab-edit'], await shown()
        assert await fits(); await pg.screenshot(path='tests/output/files_grid.png')
        await pg.click('#act-share'); await pg.wait_for_function('window.__mockShare')
        assert sorted(await pg.evaluate('__mockShare')) == ['mock:Photos/2019/Paris/P0.jpg', 'mock:Photos/2019/Paris/P1.jpg']
        # trash: refused, then accepted
        await pg.evaluate('window.__mockTrashOk = false'); await pg.click('#act-trash'); await pg.wait_for_timeout(200)
        assert len(await names()) == 6
        # with all-files access Android asks nothing: the page does (cancelled, then accepted)
        await pg.evaluate('window.__mockTrashOk = true; window.__mockAll = true'); await pg.click('#act-trash')
        await pg.wait_for_selector('dialog[open]:has-text("Mettre à la corbeille ?")'); await pg.screenshot(path='tests/output/files_trash.png')
        await item('Annuler'); await pg.wait_for_timeout(200); assert len(await names()) == 6
        await pg.click('#act-trash'); await item('Mettre à la corbeille'); await pg.wait_for_function(f'{P}.state.items.length === 4')
        await pg.evaluate('window.__mockAll = false')
        await pg.wait_for_function(f'{P}.state.items.length === 4'); assert await shown() == ['btn-all', 'tab-edit']
        # edit view on one photo: open with, menu alone when dirty, trash → next photo
        await tick('P2.jpg'); await pg.click('#tab-edit')
        assert await shown() == ['act-share', 'act-open', 'act-move', 'act-rename', 'act-trash', 'tab-edit'], await shown()
        await pg.screenshot(path='tests/output/files_edit.png')
        await pg.click('#act-open')
        await pg.wait_for_function("window.__mockOpen === 'mock:Photos/2019/Paris/P2.jpg'")
        await pg.evaluate(f"(() => {{ const it = {P}.state.items.find(i => i.name === 'P2.jpg'); {P}.setEdit(it, 'title', 'x'); {P}.afterEdit([it]); }})()")
        assert await shown() == ['act-share', 'act-open', 'act-move', 'act-rename', 'act-trash', 'tab-edit'] and await fits(), await shown()
        await pg.screenshot(path='tests/output/files_dirty.png')
        await pg.evaluate(f"{P}.setMobileTab(false)"); assert await shown() == ['act-check', 'btn-all', 'act-share', 'act-move', 'act-rename', 'act-trash', 'tab-edit'] and await fits()
        await pg.screenshot(path='tests/output/files_dirty_grid.png')
        # a folder with pending changes is not renamed
        await pg.evaluate(f"void {P}.renameFolder('Photos/2019')"); await pg.wait_for_selector('.toast.error')
        await pg.evaluate(f"{P}.setMobileTab(true)")
        await pg.click('#act-trash'); await pg.wait_for_function(f'{P}.state.items.length === 3')
        sel = await pg.evaluate(f"[...{P}.state.selected].map(i => {P}.state.byId.get(i).name)"); print('next', sel); assert len(sel) == 1
        assert not await pg.evaluate("document.body.classList.contains('dirty')")
        # rename one photo
        one = sel[0]
        await pg.click('#act-rename'); await pg.fill('dialog.asktext[open] textarea', 'Tour Eiffel'); await pg.click('dialog.asktext[open] [data-k=ok]'); await pg.wait_for_function(f"{P}.state.items.some(i => i.name === 'Tour Eiffel.jpg')")
        assert one not in await names()
        # several photos: the rename section alone; back to top first of the line, everything fits a narrow phone
        await pg.evaluate(f"{P}.setMobileTab(false)"); await pg.set_viewport_size({'width': 360, 'height': 640}); await pg.wait_for_timeout(300)
        await pg.evaluate(f"(() => {{ const m = {P}; m.state.items.forEach(i => m.state.selected.add(i.id)); m.renderPanel(); }})()")
        await pg.evaluate("(() => { const g = document.querySelector('#grid'); g.append(Object.assign(document.createElement('div'), { id: 'tall', style: 'height:2500px' })); g.scrollTop = 1200; })()"); await pg.wait_for_timeout(400)
        assert (await shown())[:4] == ['totop', 'act-check', 'btn-all', 'act-share'] and await fits(), await shown()
        assert await pg.evaluate("(() => { const r = [...document.querySelectorAll('#actions > button')].filter(b => b.offsetParent).map(b => b.getBoundingClientRect()); return r.every((x, i) => !i || x.left >= r[i - 1].right) && r.slice(0, 6).every(x => Math.abs(x.width - x.height) < 1 && x.width > 34); })()")
        await pg.screenshot(path='tests/output/files_totop.png')
        await pg.click('#totop'); await pg.wait_for_function("document.querySelector('#grid').scrollTop < 5")
        await pg.evaluate("document.querySelector('#tall').remove()"); await pg.set_viewport_size({'width': 412, 'height': 900})
        await pg.click('#act-rename'); await pg.wait_for_selector('#editdlg[open]'); await pg.screenshot(path='tests/output/files_rename.png')
        assert await pg.locator('#editdlg section').count() == 1 and '3 photos' in await pg.inner_text('#editdlg .sheethead')
        await pg.fill('#editdlg .pattern', 'Voyage [n]'); await pg.click('#editdlg button[title="Renommer la sélection"]')
        assert await pg.evaluate(f"{P}.state.items.every(i => i.rename === 'Voyage [n]')")
        await pg.click('#editdlg button:has-text("Ne pas renommer")'); await pg.keyboard.press('Escape')
        await pg.evaluate(f"(() => {{ const m = {P}; m.state.selected.clear(); m.state.selected.add(m.state.items[0].id); m.renderPanel(); }})()")
        # large view: the photo shown
        await pg.evaluate(f"{P}.setMobileTab(false); {P}.setView('big')"); assert await shown() == ['act-share', 'act-open', 'act-move', 'act-rename', 'act-trash', 'tab-edit'], await shown()
        await pg.screenshot(path='tests/output/files_big.png'); await pg.evaluate(f"{P}.setView('grid')")
        # move: all-files access asked once, tree, then a new folder inside the chosen one
        await pg.evaluate(f"{P}.state.selected.clear(); {P}.renderPanel()")
        await pg.evaluate(f"void {P}.openMove({P}.state.items.filter(i => i.rel === 'Photos/2019/Paris'))"); await item('Ouvrir le réglage')
        await pg.wait_for_selector('#movedlg'); assert await pg.evaluate('__mockAsked') == 1
        assert await pg.is_disabled('#movedlg .frow button:has-text("Déplacer")')
        await pg.click('#movedlg [data-k=find]'); await pg.fill('#movedlg input[type=search]', 'Cam'); await pg.click('#movedlg label:has-text("Camera")')
        await pg.fill('#movedlg input[type=search]', ''); await pg.screenshot(path='tests/output/files_move.png')
        await pg.click('#movedlg .frow button:has-text("Déplacer")')
        await pg.wait_for_function(f"{P}.state.items.every(i => i.rel === 'DCIM/Camera')")
        await pg.evaluate(f"void {P}.openMove({P}.state.items.slice(0, 1))"); await pg.wait_for_selector('#movedlg')
        await pg.click('#movedlg [data-k=add]'); await pg.fill('#movedlg input[type=search]', 'Photos/2020/Été'); await pg.click('#movedlg .frow button:has-text("Déplacer")')
        await pg.wait_for_function(f"{P}.state.items.some(i => i.rel === 'Photos/2020/Été')"); assert await pg.evaluate('__mockAsked') == 1
        # new folder inside the chosen location, then the photo goes there
        await pg.evaluate(f"void {P}.openMove({P}.state.items.filter(i => i.rel === 'Photos/2020/Été'))"); await pg.wait_for_selector('#movedlg')
        await pg.click('#movedlg label[title="DCIM"]'); assert await pg.inner_text('#movedlg .picksum') == 'DCIM'
        await pg.click('#movedlg [data-k=add]'); await pg.fill('#movedlg input[type=search]', 'Tri'); await pg.screenshot(path='tests/output/files_newdir.png'); await pg.click('#movedlg [data-k=make]')
        assert await pg.is_checked('#movedlg label[title="DCIM/Tri"] input'); await pg.screenshot(path='tests/output/files_newdir2.png')
        await pg.click('#movedlg .frow button:has-text("Déplacer")'); await pg.wait_for_function(f"{P}.state.items.some(i => i.rel === 'DCIM/Tri')")
        await pg.evaluate(f"void {P}.openMove({P}.state.items.filter(i => i.rel === 'DCIM/Tri'))"); await pg.wait_for_selector('#movedlg')
        await pg.click('#movedlg [data-k=add]'); await pg.fill('#movedlg input[type=search]', 'Photos/2020/Été'); await pg.click('#movedlg .frow button:has-text("Déplacer")'); await pg.wait_for_function(f"{P}.state.items.some(i => i.rel === 'Photos/2020/Été')")
        # a folder into a new folder, and back; never into itself
        await pg.evaluate(f"{P}.phoneGo({{ view: 'folders', path: 'Photos' }})"); await pg.wait_for_selector('.frow2'); await pg.click('.frow2 button.icon'); await item('Déplacer le dossier'); await pg.wait_for_selector('#movedlg')
        assert await pg.is_disabled('#movedlg label[title="Photos/2020"] input') and await pg.is_disabled('#movedlg label[title="Photos"] input')
        await pg.click('#movedlg label[title="DCIM"]'); await pg.click('#movedlg [data-k=add]'); await pg.fill('#movedlg input[type=search]', 'Vieux'); await pg.click('#movedlg .frow button:has-text("Déplacer")')
        await pg.wait_for_function(f"{P}.state.items.some(i => i.rel === 'DCIM/Vieux/2020/Été')")
        await pg.evaluate(f"void {P}.openMoveFolder('DCIM/Vieux/2020')"); await pg.wait_for_selector('#movedlg'); await pg.click('#movedlg label[title="Stockage interne"]'); await pg.click('#movedlg .frow button:has-text("Déplacer")')
        await pg.wait_for_function(f"{P}.state.items.some(i => i.rel === '2020/Été')")
        await pg.evaluate(f"void {P}.openMoveFolder('2020')"); await pg.wait_for_selector('#movedlg'); await pg.click('#movedlg [data-k=add]'); await pg.fill('#movedlg input[type=search]', 'Photos'); await pg.click('#movedlg .frow button:has-text("Déplacer")')
        await pg.wait_for_function(f"{P}.state.items.some(i => i.rel === 'Photos/2020/Été')")
        # rename a folder from the folder browser; system folders have no such entry
        await pg.evaluate(f"{P}.phoneGo({{ view: 'folders', path: 'Photos' }})"); await pg.wait_for_selector('.frow2')
        await pg.click('.frow2 button.icon'); await item('Renommer le dossier'); await pg.fill('.asktext textarea', 'Vacances'); await pg.click('.asktext [data-k="ok"]')
        await pg.wait_for_function(f"{P}.state.items.some(i => i.rel === 'Photos/Vacances/Été')")
        await pg.evaluate(f"{P}.phoneGo({{ path: '' }})"); await pg.wait_for_selector('.frow2:has-text("DCIM")')
        await pg.click('.frow2:has-text("DCIM") button.icon'); assert await pg.locator('dialog[open] .sheetbtn:has-text("Renommer")').count() == 0
        assert not errs, errs
        print('OK t_files'); await b.close()
asyncio.run(main())
