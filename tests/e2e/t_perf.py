# Speed of the phone mode with a large index (40,000 photos by default), CPU slowed down like a phone.
# Prints the time of each tap (handler + layout + paint) and fails if one is far too slow.
# --rich: the photos, library, faces and problems of perfdata.py, and the windows opened on them; --prof=label: where the time of a tap goes.
# Usage: python3 tests/e2e/t_perf.py http://localhost:8765/apk.html [count] [cpu slowdown] [limit ms] [--rich] [--prof=label]
import asyncio, json, sys, random
import perfdata
RICH = '--rich' in sys.argv; PROF = [a[7:] for a in sys.argv if a.startswith('--prof=')]; sys.argv = [a for a in sys.argv if not a.startswith('--')]
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
N = int(sys.argv[2]) if len(sys.argv) > 2 else 40000
CPU = float(sys.argv[3]) if len(sys.argv) > 3 else 4
LIMIT = float(sys.argv[4]) if len(sys.argv) > 4 else 1500  # ms, per tap, at that slowdown (before: up to 7 s)

HEAVY = ('correct one', 'edit all', 'folder map', 'todo: accept a group')  # tens of thousands of photos read, changed or drawn

random.seed(1)
FOLDERS = ['DCIM/Camera/', 'Pictures/Screenshots/', 'Pictures/WhatsApp/', 'DCIM/Camera/Vacances/', 'Download/', 'Movies/'] + [f'Pictures/Album {i}/' for i in range(40)]
TAGS = ['Lieux/France/Paris', 'Lieux/France/Lyon', 'Lieux/Chili/Santiago', 'Famille', 'Travail/OEA', 'Fêtes/Noël', 'Personnes/Marine', 'Personnes/Céleste'] + [f'Divers/Sujet {i}' for i in range(60)]
rows = []
for i in range(N):
    y, mo, d = 2015 + i % 11, 1 + i % 12, 1 + i % 28
    dt = f'{y}:{mo:02d}:{d:02d} {i % 24:02d}:{i % 60:02d}:00'
    meta = {'ExifIFD:DateTimeOriginal': dt, 'ExifIFD:OffsetTimeOriginal': '+01:00', 'IFD0:Model': 'SM-S948B', 'IFD0:Make': 'samsung'}
    if i % 3: meta['XMP-digiKam:TagsList'] = random.sample(TAGS, 1 + i % 3)
    if i % 5000 == 1: meta['XMP-digiKam:TagsList'] = ['famille']
    if i % 7 == 0: meta['XMP-dc:Title'] = f'Titre {i}'
    if i % 3 == 1: meta.update({'GPS:GPSLatitude': round(random.uniform(43, 49), 5), 'GPS:GPSLatitudeRef': 'N', 'GPS:GPSLongitude': round(random.uniform(0, 7), 5), 'GPS:GPSLongitudeRef': 'E'})
    if i % 6 == 1: meta.update({'XMP-photoshop:City': f'Ville {i % 40}', 'XMP-photoshop:Country': 'France'})
    rel = FOLDERS[i % len(FOLDERS)]
    rows.append([i + 1, f'mock:{rel}IMG_{i:05d}.jpg', rel, f'IMG_{i:05d}.jpg', 'image/jpeg', 2000000, 1700000000 + i, 0, 4000, 3000, 0, i + 1, meta])
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True,
            user_agent='Mozilla/5.0 (Linux; Android 16; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36 PhotosMetaApk/1.0.0')
        if not RICH:
            await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        # No thumbnails (the mock has no /fs/thumb): an empty image, so that only the page's work is measured
        await ctx.route('**/fs/thumb*', lambda r: r.fulfill(status=200, content_type='image/gif', body=b'GIF89a\x01\x00\x01\x00\x00\x00\x00;'))
        pg = await (perfdata.phone(ctx, URL, N) if RICH else ctx.new_page()); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        if not RICH: await pg.goto(URL)
        else: await pg.evaluate("() => { window.__long = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.__long.push(Math.round(e.duration)))).observe({ type: 'longtask' }); }")
        await pg.wait_for_function('window.__photoMeta')
        await pg.wait_for_function(f'__photoMeta.state.phone && __photoMeta.state.items.length === {N} && document.querySelector("#grid .card")', timeout=120000)
        await pg.wait_for_timeout(500)
        cdp = await ctx.new_cdp_session(pg)
        await cdp.send('Emulation.setCPUThrottlingRate', {'rate': CPU})
        res = {}; freeze = {}

        async def tap(label, js):
            # js: synchronous code that taps (handlers run at once); then two frames (layout + paint)
            if label in PROF: await perfdata.prof_start(cdp)
            if RICH: await pg.evaluate('window.__long = []')
            ms = await pg.evaluate("""async (js) => { const t = performance.now(); (0, eval)(js);
                await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return performance.now() - t; }""", js)
            res[label] = round(ms)
            await pg.wait_for_timeout(1200 if RICH else 350)
            if RICH: freeze[label] = await pg.evaluate('Math.max(0, ...window.__long)')
            if label in PROF: await perfdata.prof_stop(cdp, label)

        await tap('tap photo (edit view)', "document.querySelectorAll('#grid .card')[3].click()")
        await tap('back to photos', "__photoMeta.back() || document.querySelector('#tab-photos, .tab-photos, [data-tab=photos]')?.click()")
        await pg.evaluate("document.querySelector('body').classList.remove('m-edit')")
        await tap('check box', "document.querySelectorAll('#grid .card .chk')[5].click()")
        await tap('check box 2', "document.querySelectorAll('#grid .card .chk')[6].click()")
        await tap('select all', "document.querySelector('#btn-all').click()")
        await tap('deselect all', "document.querySelector('#btn-all').click()")
        await tap('open Regrouper', "document.querySelector('#btn-group').click()")
        await pg.evaluate("document.querySelector('dialog[open]')?.close()")
        await tap('open Filtrer', "document.querySelector('#btn-filter').click()")
        await tap('a filter (window open)', "document.querySelector('#facet-type .fchip:nth-child(2)').click()")
        await tap('filter off', "document.querySelector('#facet-type .fchip:nth-child(1)').click()")
        await pg.evaluate("document.querySelector('dialog[open]')?.close()")
        await tap('open Vue', "document.querySelector('#btn-view')?.click()")
        await pg.evaluate("document.querySelector('dialog[open]')?.close()")
        await tap('fold a group', "document.querySelector('#grid .ghead').click()")
        await tap('unfold it', "document.querySelector('#grid .ghead').click()")
        await tap('search open', "document.querySelector('#btn-search').click()")
        await tap('type a letter', "const f = document.querySelector('#filter'); f.value = 'p'; f.dispatchEvent(new Event('input'))")
        await pg.wait_for_timeout(600)
        await tap('a second letter', "const f = document.querySelector('#filter'); f.value = 'pa'; f.dispatchEvent(new Event('input'))")
        await tap('clear search', "const f = document.querySelector('#filter'); f.value = ''; f.dispatchEvent(new Event('input'))")
        if RICH:  # texts not ready (names of the library changed): the page must not freeze while they are made
            await pg.evaluate("(() => { const m = __photoMeta; m.libPut('autotags', 'abr|camera|sm-s948b', { v: 'S26', s: 'x', p: 'x' }); })()")
            await tap('a letter, texts not ready', "const f = document.querySelector('#filter'); f.value = 'n'; f.dispatchEvent(new Event('input'))"); await pg.wait_for_timeout(2500)
            await pg.evaluate("const f = document.querySelector('#filter'); f.value = ''; f.dispatchEvent(new Event('input'))")
        await tap('close search', "document.querySelector('#btn-search-close').click()")
        await tap('Albums', "(document.querySelector('#btn-view').click(), document.querySelector('#place-chips [data-k=albums]').click())")
        await tap('open album', "document.querySelector('.album').click()")
        await tap('Galerie', "(document.querySelector('#btn-view').click(), document.querySelector('#place-chips [data-k=gallery]').click())")
        await tap('Dossiers', "(document.querySelector('#btn-view').click(), document.querySelector('#place-chips [data-k=folders]').click())")
        await tap('Galerie again', "(document.querySelector('#btn-view').click(), document.querySelector('#place-chips [data-k=gallery]').click())")
        # A photo read in full (as when opened): the next taps recompute the lists once
        hyd = "const P = __photoMeta, it = P.state.items[7]; P.setEdit(it, 'rating', it.meta.rating);"
        await tap('tap photo after a read', hyd + "document.querySelectorAll('#grid .card')[8].click()")
        await tap('back after a read', hyd + "__photoMeta.back()")
        await tap('check box after a read', hyd + "document.querySelectorAll('#grid .card .chk')[9].click()")
        await tap('Vérifier', "(document.querySelector('#btn-view').click(), document.querySelector('#btn-tools').click(), document.querySelector('#toolsdlg [data-k=check]').click())")
        await pg.wait_for_selector('#checkdlg[open] .ckfix button', timeout=60000); await pg.wait_for_timeout(2500)
        await tap('correct one', "document.querySelector('#checkdlg [data-k=ext] button, #checkdlg .ckfix button').click()")
        await pg.evaluate("document.querySelector('#checkdlg').close()")
        await tap('scroll', "const g = document.querySelector('#grid'); g.scrollTop += 4000; g.dispatchEvent(new Event('scroll'))")
        await tap('incomplete', "__photoMeta.setInc('*')"); await tap('incomplete: category', "__photoMeta.setInc('gps')"); await tap('incomplete: left', "__photoMeta.setInc('')")
        # All the photos at once: panel (map, neighbours in time), folder map, « À traiter »
        await pg.evaluate("__photoMeta.state.selected.clear()"); await tap('select all again', "document.querySelector('#btn-all').click()")
        await tap('edit all', "document.querySelector('#tab-edit').click()"); await pg.wait_for_timeout(3000)
        await tap('back from all', "__photoMeta.back()"); await tap('deselect', "document.querySelector('#btn-all').click()")
        await tap('folder map', "__photoMeta.setView('map')"); await pg.wait_for_timeout(2000); await tap('grid', "__photoMeta.setView('grid')")
        await pg.evaluate("localStorage.setItem('pm.todoDays', 'all'); __photoMeta.openTodo()"); await pg.wait_for_selector('#todo-days', timeout=120000); await pg.wait_for_timeout(6000)
        await tap('todo: leave a photo out', "document.querySelector('#tododlg .todogrp:not(.corner) .ckthumb').click()")
        await tap('todo: accept a group', "document.querySelector('#tododlg .todogrp:not(.corner) [data-k=ok]').click()")
        if RICH:
            M = '__photoMeta'; shut = f"document.querySelectorAll('dialog[open]').forEach(d => d.close()); {M}.state.selected.clear();"
            await pg.evaluate(shut)
            async def win(label, js, ready):  # window: until it shows its contents
                if label in PROF: await perfdata.prof_start(cdp)
                await pg.evaluate('window.__long = []')
                ms = await pg.evaluate("""async ([js, ready]) => { const t = performance.now(); (0, eval)(js); while (!(0, eval)(ready)) { if (performance.now() - t > 60000) return -1; await new Promise(r => setTimeout(r, 20)); } await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return Math.round(performance.now() - t); }""", [js, ready])
                res[label] = ms; await pg.wait_for_timeout(1500);
                if label in PROF: await perfdata.prof_stop(cdp, label)
                freeze[label] = await pg.evaluate('Math.max(0, ...window.__long)'); await pg.evaluate(shut)
            for g in ('month', 'tag', 'city', 'person', 'folder', 'author'): await tap('group by ' + g, f"{M}.setFacet({{ group: '{g}' }})")
            await pg.evaluate(f"{M}.setFacet({{ group: '' }})")
            for n in (1, 300, 5000):
                await pg.evaluate(f"(() => {{ const s = {M}.state; s.selected.clear(); s.items.slice(1000, 1000 + {n}).forEach(i => s.selected.add(i.id)); }})()")
                await tap(f'edit {n}', f"{M}.setMobileTab(true)"); await pg.wait_for_timeout(1500)
                on = f"const l = [...{M}.state.selected].map(i => {M}.state.byId.get(i));"
                await tap(f'title, {n}', f"(() => {{ {on} l.forEach(i => {M}.setEdit(i, 'title', 'Essai')); {M}.afterEdit(l); }})()")
                await tap(f'keyword, {n}', f"(() => {{ {on} l.forEach(i => {M}.setEdit(i, 'tags', [...({M}.cur(i, 'tags') || []), 'Divers/Sujet 5'])); {M}.afterEdit(l); }})()")
                await tap(f'city, {n}', f"(() => {{ {on} l.forEach(i => {M}.setEdit(i, 'place', {{ sublocation: '', city: 'Nice', state: '', country: 'France', countryCode: 'FR' }})); {M}.afterEdit(l); }})()")
                await tap(f'back, {n}', f"{M}.back()")
            await win('pending changes', f"{M}.openPending()", "document.querySelector('dialog[open] li, dialog[open] .prow, dialog[open] .sheetsec')")
            await tap('large view', f"{M}.state.selected.clear(); {M}.state.selected.add({M}.state.items[50].id); {M}.setView('big')")
            await tap('next photo', "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))"); await tap('leave large view', f"{M}.setView('grid')"); await pg.evaluate(shut)
            for k in ('tags', 'places', 'authors', 'faces'): await win('library ' + k, f"{M}.openLibrary('{k}')", "document.querySelector('#libdlg[open] .libbody')?.children.length")
            await win('À traiter', f"{M}.openTodo()", "document.querySelector('#tododlg[open] .todogrp')")
            await win('Appareils', f"{M}.openCams()", "document.querySelector('dialog[open] .sheetsec')")
            await win('Analyser les mots-clés', f"{M}.openTagAudit()", "document.querySelector('#tagauditdlg[open] .sheetsec')")
            await win('Noms de dossiers', f"{M}.openFolderAudit()", "document.querySelector('dialog[open] .sheetsec')")
            for k, d in (('mems', "document.querySelector('#memsdlg .fsec')"), ('trips', "document.querySelector('#grid .album, #grid .empty')")):
                await win(k, f"(document.querySelector('#btn-view').click(), document.querySelector('#place-chips [data-k={k}]').click())", d)
            await pg.evaluate("document.querySelector('#btn-view').click(), document.querySelector('#place-chips [data-k=gallery]').click()"); await pg.wait_for_timeout(1500)
            await win('Personnes', f"{M}.openPeople('todo')", "document.querySelector('#facesdlg .card')")
        for k, v in res.items(): print(f'{v:6d} ms  {k}' + (f'   (longest freeze {freeze[k]} ms)' if freeze.get(k, 0) > max(300, v + 50) else ''))
        print('errors', errs)
        assert not errs, errs
        slow = {k: v for k, v in res.items() if v > LIMIT * (7 if k in HEAVY else 1)}
        assert not slow, f'too slow (> {LIMIT} ms): {slow}'
        await b.close()
asyncio.run(main())
