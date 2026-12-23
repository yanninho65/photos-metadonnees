# Phone mode of the Android app (index of the whole phone) with the mock bridge (mock_native.js):
# rows carry the metadata read by the Kotlin reader (tests/kotlin, /tmp/readfiles.jar) from the fixtures.
# Galerie, Albums, Dossiers (navigation, checked folders, exclusion), search on the index, selection read in full
# by ExifTool, saving over the original and index update, Back key.
# Usage: python3 tests/e2e/t_phone.py http://localhost:8765/apk.html   (after tests/kotlin/run.sh)
import asyncio, json, subprocess, sys, shutil, os
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
shutil.copy('/tmp/kt-fixtures/rich.jpg', 'tests/output/rich.jpg')
FILES = [('DCIM/Camera/', 'PHOTO_0003.jpg', 'fixtures/PHOTO_0003.jpg', 'image/jpeg'), ('DCIM/Camera/', 'IMG_0001.heic', 'fixtures/IMG_0001.heic', 'image/heic'),
         ('DCIM/Camera/', 'rich.jpg', 'output/rich.jpg', 'image/jpeg'), ('DCIM/Camera/', 'MOTION_0006.jpg', 'fixtures/MOTION_0006.jpg', 'image/jpeg'),
         ('Pictures/Screenshots/', 'IMG_0002.heic', 'fixtures/IMG_0002.heic', 'image/heic'), ('Movies/', 'VID_0001.mp4', 'fixtures/VID_0001.mp4', 'video/mp4')]
out = subprocess.run(['java', '-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-jar', '/tmp/readfiles.jar'] + ['tests/' + f[2] for f in FILES],
                     capture_output=True, text=True, encoding='utf-8', check=True).stdout
metas = [json.loads(l)['meta'] for l in out.strip().split('\n')]
rows = []
for i, ((rel, name, src, mime), meta) in enumerate(zip(FILES, metas)):
    size = os.path.getsize('tests/' + src)
    rows.append([i + 1, 'mock:' + rel + name, rel, name, mime, size, 1766000000 + i, 0, 64, 48, 0, i + 1, meta])
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows), 'extraFolders': [['Android/media/com.whatsapp/', 12]]}) + ';'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True,
            user_agent='Mozilla/5.0 (Linux; Android 16; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36 PhotosMetaApk/1.0.0')
        await ctx.add_init_script(path='tests/e2e/mock_native.js')
        await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await auto_ask(pg)
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async () => { const fs = __mockFs; const files = %s;
          for (const [rel, n, src] of files) fs.set(rel + n, { data: new Uint8Array(await (await fetch(src)).arrayBuffer()), mtime: 1766000000000 }); }""" % json.dumps(FILES))
        await pg.wait_for_function('__photoMeta.state.phone && __photoMeta.state.items.length === 6', timeout=30000)
        P = '__photoMeta'
        # Galerie: every photo, newest first, grouped by month
        st = await pg.evaluate(f"({{ view: {P}.phone.view, sort: {P}.state.sort, group: {P}.facet.group, cards: document.querySelectorAll('#grid .card').length, light: {P}.state.items.every(i => i.meta.light), bar: [...document.querySelectorAll('#fbar .fb')].map(b => b.dataset.k).join() }})")
        print('gallery', st)
        assert st['view'] == 'gallery' and st['cards'] == 6 and st['light'] and st['sort'] == 'recent' and st['group'] == 'month', st
        rich = await pg.evaluate(f"(() => {{ const it = {P}.state.items.find(i => i.name === 'rich.jpg'); return {{ tags: it.meta.tags, title: it.meta.title, gps: it.meta.gps, faces: it.meta.faces.map(f => f.name), rating: it.meta.rating, zone: it.meta.offset, author: it.meta.author }}; }})()")
        print('rich', rich)
        assert 'Lieux/France/Paris' in rich['tags'] and rich['title'].startswith('Réunion') and rich['faces'] == ['Jean Dupont', 'Marine'] and rich['rating'] == 4, rich
        # Search the whole phone
        await pg.click('#btn-search'); await pg.fill('#filter', 'tour eiffel')
        n = await pg.evaluate("document.querySelectorAll('#grid .card').length")
        print('search', n); assert n == 1
        # Enter puts the search box away, results kept (summary bar); Back clears; a touch on the photos folds too
        shown = "!document.querySelector('#fsearch').classList.contains('hidden')"; cards = "document.querySelectorAll('#grid .card').length"
        await pg.press('#filter', 'Enter')
        assert not await pg.evaluate(shown) and await pg.evaluate(cards) == 1 and 'tour eiffel' in await pg.inner_text('#facetbar')
        await pg.click('#btn-search'); assert await pg.input_value('#filter') == 'tour eiffel'
        assert await pg.evaluate(f"{P}.back()") and not await pg.evaluate(shown) and await pg.evaluate(cards) == 1
        assert await pg.evaluate(f"{P}.back()") and await pg.evaluate(cards) == 6 and await pg.is_hidden('#facetbar')
        await pg.click('#btn-search'); await pg.fill('#filter', 'tour eiffel'); await pg.touchscreen.tap(380, 400)
        assert not await pg.evaluate(shown) and await pg.evaluate(cards) == 1
        await pg.click('#facetbar button.icon'); assert await pg.evaluate(cards) == 6
        # Albums
        await pg.click('#btn-view'); await pg.click('#place-chips [data-k=albums]')
        tiles = await pg.evaluate("[...document.querySelectorAll('.album .an')].map(e => e.textContent)")
        print('albums', tiles); assert sorted(tiles) == ['Camera', 'Movies', 'Screenshots'], tiles
        # Albums: search, filters and groups in the bar; the search filters the albums; the keyboard's Search key closes the keyboard
        assert await pg.is_visible('#fbar') and await pg.is_visible('#btn-search') and await pg.is_visible('#btn-filter') and await pg.is_visible('#btn-group')
        await pg.click('#btn-search'); await pg.fill('#filter', 'scr')
        tiles = await pg.evaluate("[...document.querySelectorAll('.album .an')].map(e => e.textContent)")
        assert tiles == ['Screenshots'], tiles
        await pg.press('#filter', 'Enter'); await pg.wait_for_timeout(100)
        assert await pg.evaluate("document.activeElement !== document.querySelector('#filter')"), 'keyboard not closed'
        await pg.screenshot(path='tests/output/phone_albums_search.png')
        await pg.click('.album:has-text("Screenshots")')
        assert await pg.evaluate(f"{P}.state.filter") == '' and await pg.evaluate("document.querySelectorAll('#grid .card').length") == 1
        assert await pg.evaluate(f"{P}.back()")
        assert await pg.evaluate("document.querySelectorAll('.album').length") == 3
        # Fast scroll over the albums (no dates): by scroll ratio, bubble = album name at the top
        await pg.evaluate("""() => { const box = document.querySelector('#grid'), t = [...box.querySelectorAll('.album')];
            for (let i = 0; i < 40; i++) for (const a of t) { const c = a.cloneNode(true); c.querySelector('.an').textContent = 'Album ' + String(i).padStart(2, '0'); box.append(c); } }""")
        await pg.evaluate("() => { const g = document.querySelector('#grid'); g.scrollTop = 300; }"); await pg.wait_for_timeout(150)
        assert await pg.evaluate("document.querySelector('#fastscroll').classList.contains('show')"), 'no fast scroll on albums'
        th = await pg.locator('#fastscroll .fs-thumb').bounding_box(); bx = await pg.locator('#fastscroll').bounding_box()
        await pg.mouse.move(th['x'] + 13, th['y'] + 26); await pg.mouse.down()
        await pg.mouse.move(th['x'] + 13, bx['y'] + bx['height'] + 10, steps=6)
        g = await pg.evaluate("(() => { const g = document.querySelector('#grid'); return [g.scrollTop + g.clientHeight, g.scrollHeight]; })()")
        assert g[0] >= g[1] - 4, g
        lab = (await pg.inner_text('#fastscroll .fs-label')).strip()
        assert lab.startswith('Album 3') or lab.startswith('Album 39'), lab
        assert await pg.is_hidden('#totop'), 'back-to-top arrow hides the bubble while dragging'
        await pg.screenshot(path='tests/output/phone_albums_fastscroll.png')
        await pg.mouse.up()
        await pg.click('#btn-view'); await pg.click('#place-chips [data-k=gallery]'); await pg.click('#btn-view'); await pg.click('#place-chips [data-k=albums]')
        await pg.click('.album:has-text("Camera")')
        n = await pg.evaluate("document.querySelectorAll('#grid .card').length"); print('album Camera', n); assert n == 4
        assert await pg.evaluate(f"{P}.back()") and await pg.evaluate("document.querySelectorAll('.album').length") == 3
        # Dossiers: tree, navigation, checked folders, exclusion
        await pg.click('#btn-view'); await pg.click('#place-chips [data-k=folders]')
        await pg.wait_for_selector('.frow2')
        rows_ = await pg.evaluate("[...document.querySelectorAll('.frow2 .fname .t')].map(e => e.textContent)")
        last = await pg.evaluate("(() => { const m = {}; for (const i of __photoMeta.state.items) { const k = i.rel.split('/')[0], d = i.edits.date || i.meta.date || i.fileDate || ''; if (!(m[k] >= d)) m[k] = d; } return m; })()")
        print('root folders', rows_, last); assert sorted(rows_) == ['Android', 'DCIM', 'Movies', 'Pictures'], rows_
        # Sorted by date: date of a folder = its latest photo (sub-folders included), without photo last; by name: A to Z
        with_date = [r for r in rows_ if last.get(r)]
        assert rows_[:len(with_date)] == with_date and [last[r] for r in with_date] == sorted((last[r] for r in with_date), reverse=True), rows_
        order = "[...document.querySelectorAll('.frow2 .fname .t')].map(e => e.textContent)"
        await pg.click('#btn-group'); await pg.click('#groupdlg #sortdir-seg [data-dir=asc]')
        up = await pg.evaluate(order); print('oldest first', up); assert [last[r] for r in up[:len(with_date)]] == sorted(last[r] for r in with_date), up
        grp = await pg.evaluate("__photoMeta.facet.group")
        await pg.click('#facet-group [data-k=folder]')
        dates = await pg.evaluate("[...document.querySelectorAll('#grid .ghead .gt')].map(e => e.textContent)"); print('groups', dates)
        await pg.evaluate("g => __photoMeta.setFacet({ group: g })", grp)
        await pg.click('#groupdlg #sort-seg button:text-is("Nom")'); await pg.click('#groupdlg #sortdir-seg [data-dir=asc]')
        assert await pg.evaluate(order) == ['Android', 'DCIM', 'Movies', 'Pictures']
        await pg.click('#groupdlg #sort-seg button:text-is("Date")'); await pg.click('#groupdlg #sortdir-seg [data-dir=desc]'); await pg.click('#groupdlg [data-k=close]')
        assert await pg.evaluate(order) == rows_
        await pg.click('.frow2 .fname:has-text("DCIM")'); await pg.wait_for_selector('.frow2 .fname:has-text("Camera")')
        await pg.click('.frow2 .fname:has-text("Camera")')
        n = await pg.evaluate("document.querySelectorAll('#grid .card').length"); print('DCIM/Camera', n); assert n == 4
        assert await pg.evaluate(f"{P}.back()"); assert await pg.evaluate(f"{P}.phone.path") == 'DCIM'
        assert await pg.evaluate(f"{P}.back()"); assert await pg.evaluate(f"{P}.phone.path") == ''
        await pg.check('.frow2:has-text("Movies") input'); await pg.check('.frow2:has-text("Pictures") input')
        await pg.click('.checkedbar button:has-text("Afficher")')
        names = await pg.evaluate("[...document.querySelectorAll('#grid .card .nm')].map(e => e.textContent).sort()")
        print('checked', names); assert names == ['IMG_0002.heic', 'VID_0001.mp4'], names
        await pg.click('#btn-search'); await pg.fill('#filter', 'vid_')
        assert await pg.evaluate("document.querySelectorAll('#grid .card').length") == 1
        await pg.click('#btn-search-close')
        assert await pg.evaluate(f"{P}.back()") and await pg.evaluate(f"{P}.phone.view") == 'folders'
        await pg.click('.frow2:has-text("Movies") button.icon'); await pg.click('dialog[open] .sheetbtn:has-text("Exclure")')
        await pg.wait_for_function(f"{P}.state.items.length === 5")
        await pg.wait_for_selector('.frow2.excl:has-text("Movies")')
        print('excluded Movies:', await pg.evaluate("__mockIndex.excl"))
        # The folder list folds (breadcrumb kept, choice remembered) and unfolds to check folders again
        await pg.click('.pfolders .ftoggle')
        assert await pg.is_hidden('.frows') and await pg.is_visible('.pfolders .crumbs')
        assert await pg.evaluate("localStorage.getItem('pm.phone.fhide')") == '1'
        await pg.screenshot(path='tests/output/phone_folders_folded.png')
        await pg.click('#btn-view'); await pg.click('#place-chips [data-k=gallery]'); await pg.click('#btn-view'); await pg.click('#place-chips [data-k=folders]')
        assert await pg.is_hidden('.frows')
        await pg.click('.pfolders .ftoggle'); assert await pg.is_visible('.frow2:has-text("DCIM")')
        # Selection is read in full by ExifTool, then saved over the original; the app reads it again
        await pg.click('#btn-view'); await pg.click('#place-chips [data-k=gallery]')
        await pg.evaluate("__photoMeta.engines()")
        await pg.evaluate(f"(() => {{ const it = {P}.state.items.find(i => i.name === 'PHOTO_0003.jpg'); {P}.state.selected.add(it.id); }})()")
        await pg.evaluate(f"{P}.hydrate({P}.state.items.filter(i => {P}.state.selected.has(i.id)))")
        hyd = await pg.evaluate(f"{P}.state.items.find(i => i.name === 'PHOTO_0003.jpg').meta.light")
        print('hydrated (light):', hyd); assert not hyd
        await pg.evaluate(f"(() => {{ const its = {P}.state.items.filter(i => ['PHOTO_0003.jpg', 'IMG_0001.heic'].includes(i.name)); for (const it of its) {P}.setEdit(it, 'title', 'Depuis la galerie'); {P}.afterEdit(its); }})()")
        await pg.evaluate(f"{P}.saveAll()")
        await pg.wait_for_function("window.__mockReindexed && __mockReindexed.length === 2", timeout=60000)
        await pg.wait_for_timeout(1500)
        r = await pg.evaluate("""async () => { const d = __mockFs.get('DCIM/Camera/IMG_0001.heic').data; const f = new File([d], 'x.heic');
            const res = await __photoMeta.et().call({ type: 'read', files: [{ key: 1, ext: 'heic', file: f }] }); return res[0].meta['XMP-dc:Title']; }""")
        print('written title', r, 'write asked', await pg.evaluate('window.__mockWriteAsked'), 'reindexed', await pg.evaluate('__mockReindexed'))
        assert r == 'Depuis la galerie' and await pg.evaluate('window.__mockWriteAsked') == 1
        assert await pg.evaluate(f"{P}.state.items.filter(i => i.edits && Object.keys(i.edits).length).length") == 0
        assert await pg.evaluate(f"{P}.state.items.find(i => i.name === 'IMG_0001.heic').meta.title") == 'Depuis la galerie'
        await pg.screenshot(path='tests/output/phone_gallery.png')
        await pg.click('#btn-view'); await pg.click('#place-chips [data-k=folders]'); await pg.screenshot(path='tests/output/phone_folders.png')
        await pg.click('#btn-view'); await pg.click('#place-chips [data-k=albums]'); await pg.screenshot(path='tests/output/phone_albums.png')
        print('errs', errs); assert not errs, errs
        print('t_phone OK')
        await b.close()
asyncio.run(main())
