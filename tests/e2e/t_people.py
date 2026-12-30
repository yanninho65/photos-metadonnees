"""Personnes tab: faces to identify / identified faces (by person, head crops, rename, remove name, viewer),
bottom bar (Personnes, Paramètres), Grande photo in the Vue sheet, ascending/descending sorts."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
FILES = [('IMG_0001.heic', 'A.heic'), ('IMG_0002.heic', 'B.heic'), ('PHOTO_0003.jpg', 'C.jpg'), ('PXL_0007.MP.jpg', 'D.jpg')]

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width': 1400, 'height': 1000})).new_page()
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.clear()")
        await pg.evaluate("""async (files) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('people', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('people', { create: true });
            for (const [src, name] of files) {
                const buf = await (await fetch('fixtures/' + src)).arrayBuffer();
                const fh = await d.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""", FILES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('4 photos')", timeout=90000)
        by = "n => __photoMeta.state.items.find(i => i.name === n)"
        names = lambda: pg.evaluate("[...document.querySelectorAll('#grid .card .nm')].map(e => e.textContent)")

        # --- One bar at the bottom
        tabs = await pg.evaluate("[...document.querySelectorAll('#fbar .fb')].filter(t => getComputedStyle(t).display !== 'none').map(t => t.querySelector('.lg') ? t.querySelector('.lg').textContent : t.innerText.trim())")
        print('tabs:', tabs)
        assert tabs == ['Photos', 'Rechercher', 'Filtrer', 'Regrouper', 'Vue', 'Sélectionner', 'Tout sélectionner', 'Paramètres'], tabs
        await pg.click('#btn-more')
        assert (await pg.inner_text('#moredlg .sheethead')).strip() == 'Paramètres'
        assert await pg.locator('#moredlg [data-act=faces], #moredlg [data-act=big]').count() == 0
        await pg.click('#moredlg [data-act=close]')

        # --- Grande photo from the Vue sheet
        await pg.click('.card >> nth=0')
        await pg.click('#btn-view')
        await pg.click('#layout-seg button[data-layout="big"]')
        await pg.wait_for_timeout(300)
        assert await pg.evaluate("document.body.classList.contains('big')")
        assert not await pg.locator('#viewdlg[open]').count()
        await pg.keyboard.press('Escape')

        # --- Sort: name / date, ascending / descending
        await pg.click('#btn-group')
        await pg.click('#sort-seg button:text-is("Nom")')
        await pg.click('#sortdir-seg button[data-dir="asc"]')
        asc = await names()
        await pg.click('#sortdir-seg button[data-dir="desc"]')
        desc = await names()
        print('name asc/desc:', asc, desc)
        assert asc == ['A.heic', 'B.heic', 'C.jpg', 'D.jpg'] and desc == asc[::-1], (asc, desc)
        assert await pg.evaluate("__photoMeta.state.sort") == 'namez'
        await pg.click('#sort-seg button:text-is("Date")')
        assert await pg.evaluate("__photoMeta.state.sort") == 'recent'
        d_desc = await names()
        await pg.click('#sortdir-seg button[data-dir="asc"]')
        assert await pg.evaluate("__photoMeta.state.sort") == 'date'
        d_asc = await names()
        print('date asc/desc:', d_asc, d_desc)
        # B.heic has no date: last both ways
        assert d_asc[:3] == d_desc[:3][::-1] and d_asc[3] == d_desc[3] == 'B.heic', (d_asc, d_desc)
        await pg.click('#groupdlg .frow [data-k=close]')

        # --- Identified faces: three people on three photos
        await pg.evaluate(f"""() => {{ const M = __photoMeta, by = {by};
            M.setFaces(by('A.heic'), [{{ name: 'Marine', x: 0.1, y: 0.2, w: 0.15, h: 0.2 }}, {{ name: 'Céleste', x: 0.5, y: 0.3, w: 0.1, h: 0.15 }}]);
            M.setFaces(by('B.heic'), [{{ name: 'Céleste', x: 0.3, y: 0.3, w: 0.2, h: 0.25 }}]);
            M.setFaces(by('C.jpg'), [{{ name: 'Yann', x: 0.4, y: 0.1, w: 0.2, h: 0.3 }}]);
            M.afterEdit(M.state.items); }}""")
        await pg.click('#btn-view'); assert not await pg.locator('#people-seg, #ufby-seg').count()  # only in Personnes
        await pg.click('#place-chips [data-k=people]')
        await pg.wait_for_selector('#facesdlg[open]')
        assert (await pg.inner_text('#facesdlg .appbar')).startswith('Personnes')
        # Whole window
        size = await pg.evaluate("(() => { const r = document.querySelector('#facesdlg').getBoundingClientRect(); return [r.width, r.height, innerWidth, innerHeight]; })()")
        assert size[0] == size[2] and size[1] == size[3], size
        await pg.click('#facesdlg .fbar [data-k="view"]'); await pg.click('#people-seg button[data-mode="named"]')
        await pg.wait_for_selector('#facesdlg .card.fcard.named')
        heads = await pg.evaluate("[...document.querySelectorAll('#facesdlg .ghead .gt > span')].map(s => s.textContent)")
        print('people:', heads, await pg.inner_text('#facesdlg .appbar'))
        assert heads == ['Céleste', 'Marine', 'Yann'], heads
        await pg.click('#facesdlg .fbar [data-k="group"]')
        await pg.click('#ugroupdlg #gsort-chips [data-k="namez"]')
        heads = await pg.evaluate("[...document.querySelectorAll('#facesdlg .ghead .gt > span')].map(s => s.textContent)")
        assert heads == ['Yann', 'Marine', 'Céleste'], heads
        await pg.click('#ugroupdlg #gsort-chips [data-k="count"]')
        await pg.click('#ugroupdlg .frow [data-k=close]')
        heads = await pg.evaluate("[...document.querySelectorAll('#facesdlg .ghead .gt > span')].map(s => s.textContent)")
        assert heads[0] == 'Céleste', heads
        # Crops drawn from the large pictures (tiles seen), kept in the store
        await pg.wait_for_function("[...document.querySelectorAll('#facesdlg .card.fcard.named .thumb img')].every(i => i.src.startsWith('data:image/jpeg'))", timeout=60000)
        stored = await pg.evaluate("""async () => { const db = await new Promise(r => { const q = indexedDB.open('photos-meta-faces'); q.onsuccess = () => r(q.result); });
            return await new Promise(r => { const q = db.transaction('crop').objectStore('crop').count(); q.onsuccess = () => r(q.result); }); }""")
        print('crops stored:', stored)
        # Search: Enter folds the box, results kept, × of the summary clears
        await pg.click('#facesdlg [data-k=search]'); await pg.type('#facesdlg .fsearch input', 'marine'); await pg.press('#facesdlg .fsearch input', 'Enter')
        nf = await pg.evaluate("document.querySelectorAll('#facesdlg .card').length")
        assert await pg.is_hidden('#facesdlg .fsearch') and 'marine' in await pg.inner_text('#facesdlg .facetbar') and 0 < nf < 4, nf
        await pg.click('#facesdlg .facetbar button.icon'); assert await pg.evaluate("document.querySelectorAll('#facesdlg .card').length") > nf and await pg.is_hidden('#facesdlg .facetbar')
        assert stored == 4, stored
        await pg.screenshot(path='tests/output/people_named.png')
        # One person only
        await pg.click('#facesdlg .fbar [data-k="filter"]')
        await pg.click('#ufilterdlg #uf-who [data-k="Céleste"]')
        await pg.click('#ufilterdlg .frow button')
        assert await pg.locator('#facesdlg .card.fcard.named').count() == 2
        assert 'Céleste' in await pg.inner_text('#facesdlg .facetbar')
        await pg.click('#facesdlg .fbar [data-k="filter"]')
        await pg.click('#ufilterdlg #uf-who [data-k=""]')
        await pg.click('#ufilterdlg .frow button')
        # Phone: select / deselect all over the bar, back in the bar on a computer
        await pg.set_viewport_size({'width': 360, 'height': 780}); await pg.wait_for_timeout(200)
        await pg.screenshot(path='tests/output/people_phone.png')
        await pg.click('#facesdlg .dock > [data-k="all"]')
        assert await pg.locator('#facesdlg .card.sel').count() == 4
        await pg.wait_for_timeout(300); await pg.screenshot(path='tests/output/people_phone_all.png')
        await pg.click('#facesdlg .dock > [data-k="all"]')
        assert await pg.locator('#facesdlg .card.sel').count() == 0
        await pg.click('#facesdlg .fbar [data-k="view"]'); await pg.wait_for_timeout(400); await pg.screenshot(path='tests/output/people_phone_view.png')
        assert await pg.locator('#place-chips .on').get_attribute('data-k') == 'people'
        await pg.click('#uviewdlg .frow button')
        await pg.set_viewport_size({'width': 1280, 'height': 860}); await pg.wait_for_timeout(200)
        assert await pg.locator('#facesdlg .fbtns [data-k="all"]').count() == 1
        # Search
        await pg.click('#facesdlg .fbar [data-k="search"]')
        await pg.fill('#facesdlg .fsearch input', 'mari')
        assert await pg.locator('#facesdlg .card.fcard.named').count() == 1
        await pg.click('#facesdlg .fsearch button')
        assert await pg.locator('#facesdlg .card.fcard.named').count() == 4
        # Photos view
        await pg.click('#facesdlg .fbar [data-k="view"]')
        await pg.click('#uviewdlg #ufby-seg button[data-by="photo"]')
        await pg.click('#uviewdlg .frow button')
        assert await pg.locator('#facesdlg .card.fphoto').count() == 4  # Céleste ×2, Marine, Yann
        await pg.click('#facesdlg .fbar [data-k="view"]')
        await pg.click('#uviewdlg #ufby-seg button[data-by="face"]')
        await pg.click('#uviewdlg .frow button')
        # Rename a selection (B.heic's Céleste → Lucie)
        fid = await pg.evaluate(f"() => {{ const by = {by}; return by('B.heic').id + ':n0'; }}")
        await pg.click(f'#facesdlg .card[data-id="{fid}"] .chk')
        await pg.fill('#facesdlg .ufbar input', 'Lucie')
        await pg.click('#facesdlg .ufbar [data-k=name]')
        tags = await pg.evaluate(f"() => {{ const by = {by}; return by('B.heic').edits.tags; }}")
        print('B tags:', tags)
        assert 'Personnes/Lucie' in tags and 'Personnes/Céleste' not in tags, tags
        heads = await pg.evaluate("[...document.querySelectorAll('#facesdlg .ghead .gt > span')].map(s => s.textContent)")
        assert sorted(heads) == ['Céleste', 'Lucie', 'Marine', 'Yann'], heads
        # Viewer: rename, then remove the name
        await pg.click('#facesdlg .fbar [data-k="filter"]')
        await pg.click('#ufilterdlg #uf-who [data-k="Yann"]')
        await pg.click('#ufilterdlg .frow button')
        await pg.click('#facesdlg .card.fcard.named >> nth=0')
        await pg.wait_for_selector('#faceviewdlg[open] .ufact input')
        assert await pg.input_value('#faceviewdlg .ufact input') == 'Yann'
        await pg.fill('#faceviewdlg .ufact input', 'Yannick')
        await pg.click('#faceviewdlg .ufact button:text-is("Renommer")')
        assert await pg.evaluate(f"() => {{ const by = {by}; return by('C.jpg').edits.faces[0].name; }}") == 'Yannick'
        await pg.click('#faceviewdlg button[data-k="unname"]')
        left = await pg.evaluate(f"() => {{ const by = {by}; const c = by('C.jpg'); return [(c.edits.faces ?? c.meta.faces ?? []).length, c.edits.tags ?? c.meta.tags]; }}")
        print('C after removal:', left)
        assert left[0] == 0 and not any(t.startswith('Personnes/') for t in (left[1] or [])), left
        await pg.wait_for_timeout(200)  # the last face of the person chosen: the viewer closes by itself
        assert not await pg.locator('#faceviewdlg[open]').count()
        assert 'null' not in await pg.inner_text('#facesdlg')
        # Tab remembered; the panel button opens « À identifier »
        await pg.click('#facesdlg .fbar [data-k="photos"]')
        assert await pg.evaluate("localStorage.getItem('pm.uf.mode')") == 'named'
        await pg.evaluate("__photoMeta.openPeople()")
        await pg.wait_for_selector('#facesdlg .plist .card.named')
        await pg.click('#facesdlg .fbar [data-k="photos"]')
        # Faces to identify: sort options both ways
        await pg.evaluate("__photoMeta.openUnknownFaces()")
        await pg.wait_for_function("document.querySelector('#facesdlg .stat').textContent.includes('identifier')")
        await pg.click('#facesdlg .fbar [data-k="group"]')
        opts = await pg.evaluate("[...document.querySelectorAll('#ugroupdlg #sort-seg button, #ugroupdlg #sortdir-seg button')].map(b => b.textContent)")
        assert opts == ['Nom', 'Date', 'Taille', 'Croissant', 'Décroissant'], opts
        await pg.click('#ugroupdlg #sort-seg button:text-is("Nom")')
        assert await pg.evaluate("localStorage.getItem('pm.uf.sort')") == 'namez'
        await pg.click('#ugroupdlg .frow [data-k=close]')
        await pg.click('#facesdlg .fbar [data-k="photos"]')
        # Face frames: hidden / shown on every photo at once
        aid = await pg.evaluate(f"() => {{ const by = {by}; return by('A.heic').id; }}")
        await pg.click(f'#grid .card[data-id="{aid}"]')
        await pg.wait_for_selector('#panel .faces .face')
        # The button does not move when the picture's size changes (thumbnail, then large picture; drag)
        moved = await pg.evaluate("""() => { const b = document.querySelector('#panel .fbtoggle'), w = document.querySelector('#panel .pimg .fwrap'), i = w.querySelector('img'), at = () => { const r = b.getBoundingClientRect(); return [r.left, r.top].join(); }, a = at();
          i.style.width = '60px'; const c = at(); i.style.width = ''; w.style.transform = 'translateX(80px)'; const d = at(); w.style.transform = ''; return [a, c, d]; }""")
        assert len(set(moved)) == 1, moved
        await pg.click('#panel .fbtoggle')
        assert await pg.evaluate("document.documentElement.dataset.faceboxes") == 'off'
        assert not await pg.is_visible('#panel .faces .face >> nth=0')
        assert await pg.evaluate("localStorage.getItem('pm.faceBoxes')") == '0'
        await pg.click('#panel .fbtoggle')
        assert await pg.is_visible('#panel .faces .face >> nth=0')
        print('errors:', errors)
        assert not errors, errors
        print('OK people')
        await b.close()

asyncio.run(main())
