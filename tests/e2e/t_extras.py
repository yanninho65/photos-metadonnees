"""Date from the file name, GPS proposed from neighbouring photos, camera grouping and clock sync,
"Afficher seulement" filters, copy/paste of metadata, keyboard shortcuts, folder map, CSV export,
unknown faces grouped by likeness (synthetic descriptors: no face model needed)."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
# (fixture, name in the test folder)
FILES = [('IMG_0001.heic', 'A.heic'), ('IMG_0002.heic', 'B.heic'), ('PHOTO_0003.jpg', 'IMG-20251225-WA0001.jpg'),
         ('PXL_0007.MP.jpg', 'D.jpg'), ('20261120_184512.heic', '20261120_184512.heic')]

def sec(title):
    return f'#panel section:has(h3:text-is("{title}"))'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1400, 'height': 1000}, accept_downloads=True)
        pg = await ctx.new_page()
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.removeItem('pm.group'); localStorage.removeItem('pm.collapsed'); localStorage.removeItem('pm.pasteFields')")

        # --- dateFromName (pure function)
        cases = await pg.evaluate("""() => ['IMG_20231225_143022.jpg', 'PXL_20231225_143022123.MP.jpg', 'Screenshot_2023-12-25-14-30-22.png',
            '2023-12-25 14.30.22.jpg', 'IMG-20231225-WA0001.jpg', 'IMG_1234.jpg', 'DSC_20231340_101010.jpg', 'signal-2023-12-25-143022.jpg']
            .map(n => { const r = __photoMeta.dateFromName(n); return r ? r.date + (r.dayOnly ? ' D' : '') : null; })""")
        print('dateFromName:', cases)
        assert cases == ['2023:12:25 14:30:22', '2023:12:25 14:30:22', '2023:12:25 14:30:22', '2023:12:25 14:30:22',
                         '2023:12:25 12:00:00 D', None, None, '2023:12:25 14:30:22'], cases
        ts = await pg.evaluate("__photoMeta.dateFromName('1703512345678.jpg')")
        assert ts and ts['offset'] and ts['date'].startswith('2023:12:25'), ts

        await pg.evaluate("""async (files) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('extras', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('extras', { create: true });
            for (const [src, name] of files) {
                const buf = await (await fetch('fixtures/' + src)).arrayBuffer();
                const fh = await d.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""", FILES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('5 photos')", timeout=90000)
        by = "n => __photoMeta.state.items.find(i => i.name === n)"

        async def select(*names):
            await pg.evaluate(f"""(names) => {{ const M = __photoMeta, by = {by};
                M.state.selected.clear(); for (const n of names) M.state.selected.add(by(n).id); M.state.anchor = by(names[0]).id; M.renderPanel(); }}""", list(names))

        # --- Date from the file name
        await select('IMG-20251225-WA0001.jpg', '20261120_184512.heic')
        blk = f'{sec("Date et heure de prise de vue")} .subblock:has-text("autre source")'
        txt = await pg.inner_text(blk)
        assert '2 fichiers sur 2 ont une date dans le nom' in txt, txt
        await pg.uncheck(f'{blk} input[type=checkbox]')
        await pg.click(f'{blk} button:text-is("Appliquer")')
        await pg.wait_for_timeout(300)
        dates = await pg.evaluate(f"() => {{ const by = {by}; return [by('IMG-20251225-WA0001.jpg').edits.date, by('20261120_184512.heic').edits.date ?? by('20261120_184512.heic').meta.date]; }}")
        print('dates from names:', dates)
        assert dates == ['2025:12:25 12:00:00', '2026:11:20 18:45:12'], dates

        # Known values for the rest: dates, GPS, cameras, ratings, keywords
        await pg.evaluate(f"""() => {{ const M = __photoMeta, by = {by};
            const A = by('A.heic'), B = by('B.heic'), C = by('IMG-20251225-WA0001.jpg'), D = by('D.jpg'), E = by('20261120_184512.heic');
            const all = [A, B, C, D, E];
            for (const it of all) {{ M.setEdit(it, 'gps', null); M.setEdit(it, 'offset', ''); M.setEdit(it, 'rating', 0); M.setEdit(it, 'tags', []); M.setEdit(it, 'title', '');
              M.setEdit(it, 'place', {{ sublocation: '', city: '', state: '', country: '', countryCode: '' }}); }}
            M.setEdit(A, 'date', '2026:07:14 10:00:00'); M.setEdit(A, 'gps', {{ lat: 48.8584, lon: 2.2945, alt: null }});
            M.setEdit(A, 'place', {{ sublocation: 'Tour Eiffel', city: 'Paris', state: 'Île-de-France', country: 'France', countryCode: 'FR' }});
            M.setEdit(B, 'date', '2026:07:14 10:20:00');            // 20 min after A, no GPS
            M.setEdit(D, 'date', '2026:07:14 15:00:00');            // 5 h after A, no GPS
            A.meta.camera = 'Samsung SM-S931B'; B.meta.camera = 'Canon EOS 80D'; D.meta.camera = 'Canon EOS 80D'; C.meta.camera = ''; E.meta.camera = 'Samsung SM-S931B';
            M.setEdit(A, 'rating', 4); M.setEdit(B, 'rating', 2); M.setEdit(D, 'rating', 5);
            M.setEdit(A, 'tags', ['Lieux/France/Paris', 'Personnes/Marine']); M.setEdit(D, 'tags', ['Famille']);
            M.setEdit(A, 'title', 'Tour Eiffel'); M.setEdit(A, 'author', ['Yann Blanché']);
            M.afterEdit(all); }}""")

        # --- GPS proposed from a neighbouring photo
        await select('B.heic')
        sug = f'{sec("Localisation")} .gpssugg'
        txt = await pg.inner_text(sug)
        print('gps proposal:', txt.replace('\n', ' | '))
        assert 'Tour Eiffel, Paris, France — A.heic, prise 20 min avant' in txt, txt
        await pg.click(f'{sug} button:has-text("Reprendre cette position")')
        g = await pg.evaluate(f"() => {{ const it = ({by})('B.heic'); return [it.edits.gps, it.edits.place && it.edits.place.city]; }}")
        assert g[0]['lat'] == 48.8584 and g[1] == 'Paris', g
        # D is 5 h away: nothing within 1 h, found with 12 h
        await select('D.jpg')
        txt = await pg.inner_text(sug)
        assert 'Aucune photo avec position prise à moins de 1 h' in txt, txt
        await pg.select_option(f'{sug} select', '720')
        txt = await pg.inner_text(sug)
        assert 'B.heic, prise 4 h 40 avant' in txt, txt  # nearest is B (it has the GPS now), 4 h 40 earlier
        print('gps proposal 12 h:', txt.replace('\n', ' | '))

        # --- Camera clock sync: B (Canon) and A (Samsung) taken at the same moment → Canon photos shifted by -20 min
        await select('A.heic', 'B.heic')
        cam = f'{sec("Date et heure de prise de vue")} .subblock:has-text("Recaler")'
        await pg.click(f'{cam} label.radio:has-text("A.heic") input')
        txt = await pg.inner_text(cam)
        assert 'Décaler les 2 photos du dossier prises avec « Canon EOS 80D » de −20 min' in txt, txt
        await pg.click(f'{cam} button:has-text("Recaler cet appareil")')
        d = await pg.evaluate(f"() => {{ const by = {by}; return [by('B.heic').edits.date, by('D.jpg').edits.date, by('A.heic').edits.date]; }}")
        assert d == ['2026:07:14 10:00:00', '2026:07:14 14:40:00', '2026:07:14 10:00:00'], d

        # --- Grouping by camera
        await pg.evaluate("__photoMeta.setFacet({ group: 'camera' })")
        heads = await pg.evaluate("[...document.querySelectorAll('#grid .ghead .gt > span:not(.ic)')].map(e => e.textContent)")
        assert heads == ['Canon EOS 80D', 'Samsung SM-S931B', 'Appareil inconnu'], heads
        await pg.evaluate("__photoMeta.setFacet({ group: '' })")

        # --- "Afficher seulement": rating, keyword/person, camera, dates, around a photo
        shown = "() => [...new Set([...document.querySelectorAll('#grid .card .nm')].map(e => e.title))].sort()"
        await pg.click('#btn-filter')
        await pg.wait_for_selector('#filterdlg[open]')
        await pg.click('#facet-rating .fchip:has-text("★★★★")>> nth=0')
        assert await pg.evaluate(shown) == ['A.heic', 'D.jpg'], await pg.evaluate(shown)
        await pg.fill('#facet-tags input', 'Marine')
        await pg.press('#facet-tags input', 'Enter')
        assert await pg.evaluate(shown) == ['A.heic'], await pg.evaluate(shown)
        assert 'Avec : Marine' in await pg.inner_text('#facetbar')
        await pg.click('#filterdlg button:has-text("Tout effacer")')
        await pg.click('#facet-camera .fchip:has-text("Canon EOS 80D")')
        assert await pg.evaluate(shown) == ['B.heic', 'D.jpg'], await pg.evaluate(shown)
        await pg.click('#filterdlg button:has-text("Tout effacer")')
        # brand: chips, camera list reduced to it, summary, grouping
        await pg.click('#facet-brand .fchip:has-text("Samsung")')
        assert await pg.evaluate(shown) == ['20261120_184512.heic', 'A.heic'] and 'Marque : Samsung' in await pg.inner_text('#facetbar'), await pg.evaluate(shown)
        assert await pg.locator('#facet-camera .fchip:has-text("Canon")').count() == 0
        await pg.click('#filterdlg button:has-text("Tout effacer")')
        # a day of every year, a month, a year
        pick = lambda k, v: pg.select_option(f'#facet-day select[data-k={k}]', v)
        await pick('day', '14'); await pick('month', '7')
        assert await pg.evaluate(shown) == ['A.heic', 'B.heic', 'D.jpg'] and 'Le 14 juillet' in await pg.inner_text('#facetbar'), await pg.evaluate(shown)
        await pick('year', '2025'); assert await pg.evaluate(shown) == []
        await pick('day', '0'); await pick('month', '0'); assert await pg.evaluate(shown) == ['IMG-20251225-WA0001.jpg'] and 'En 2025' in await pg.inner_text('#facetbar')
        await pg.click('#filterdlg button:has-text("Tout effacer")')
        # many cameras: six chips, the others in « Plus » (several can be chosen)
        await pg.evaluate("() => { const l = __photoMeta.state.items; window.__cams = l.map(i => i.meta.camera); const b = l[0]; for (let i = 0; i < 9; i++) { const n = { ...b, id: 9000 + i, name: 'X' + i + '.jpg', edits: {}, meta: { ...b.meta, camera: 'NIKON CORPORATION D' + i } }; l.push(n); __photoMeta.state.byId.set(n.id, n); } __photoMeta.afterEdit([b]); }")
        await pg.keyboard.press('Escape'); await pg.click('#btn-filter')
        assert await pg.locator('#facet-camera .fchip').count() == 8, await pg.inner_text('#facet-camera')
        assert await pg.locator('#facet-brand .fchip:has-text("Nikon")').count() == 1
        await pg.click('#facet-camera .fchip.plus'); await pg.fill('#valuesdlg input[type=search]', 'nikon')
        await pg.screenshot(path='output/filter_values.png')
        for k in ('D7', 'D8'): await pg.click(f'#valuesdlg label:has-text("{k}")')
        await pg.click('#valuesdlg .frow button:has-text("Appliquer")')
        assert await pg.evaluate(shown) == ['X7.jpg', 'X8.jpg'] and await pg.locator('#facet-camera .fchip.on').count() == 2, await pg.evaluate(shown)
        await pg.set_viewport_size({'width': 412, 'height': 900}); await pg.locator('#facet-day').scroll_into_view_if_needed(); await pg.eval_on_selector('#filterdlg', "d => { d.scrollTop = d.querySelector('#facet-type').offsetTop - 60; }")
        await pg.screenshot(path='output/filter_more.png'); await pg.set_viewport_size({'width': 1400, 'height': 1000})
        saved = await pg.evaluate("() => { const M = __photoMeta; M.saveFilter('N'); M.setFacet({ has: null }); M.applySavedFilter('N'); return [M.facet.has.camera, M.libDel && M.lib().filters.N.f.has.camera]; }")
        assert saved[0] == saved[1] == ['NIKON CORPORATION D7', 'NIKON CORPORATION D8'], saved
        await pg.evaluate("() => { const M = __photoMeta; M.lib().filters.OLD = { t: 1, f: { has: { camera: 'NIKON CORPORATION D3' } } }; M.applySavedFilter('OLD'); }")
        assert await pg.evaluate(shown) == ['X3.jpg']
        await pg.click('#filterdlg button:has-text("Tout effacer")')
        await pg.evaluate("() => { const M = __photoMeta; M.setFacet({ group: 'brand' }); }")
        heads = await pg.evaluate("[...document.querySelectorAll('#grid .ghead .gt > span:not(.ic)')].map(e => e.textContent)"); assert heads == ['Canon', 'Nikon', 'Samsung', 'Marque inconnue'], heads
        await pg.evaluate("() => { const M = __photoMeta, S = M.state; for (const i of S.items.filter(i => i.id >= 9000)) S.byId.delete(i.id); S.items = S.items.filter(i => i.id < 9000); M.setFacet({ group: '' }); M.afterEdit([S.items[0]]); delete M.lib().filters.OLD; }")
        await pg.eval_on_selector('#facet-dates input >> nth=0', "e => { e.value = '2025-12-01'; e.dispatchEvent(new Event('change')); }")
        await pg.eval_on_selector('#facet-dates input >> nth=1', "e => { e.value = '2025-12-31'; e.dispatchEvent(new Event('change')); }")
        assert await pg.evaluate(shown) == ['IMG-20251225-WA0001.jpg'], await pg.evaluate(shown)
        assert 'Du 01/12/2025 au 31/12/2025' in await pg.inner_text('#facetbar'), await pg.inner_text('#facetbar')
        await pg.click('#filterdlg button:has-text("Tout effacer")')
        await pg.keyboard.press('Escape')
        await select('A.heic')
        await pg.click('#btn-filter')
        await pg.click('#filterdlg button:has-text("Autour de la photo sélectionnée")')
        assert await pg.evaluate(shown) == ['A.heic', 'B.heic'], await pg.evaluate(shown)
        await pg.click('#filterdlg button:has-text("Tout effacer")')
        await pg.keyboard.press('Escape')

        # --- Copy / paste
        await select('A.heic')
        await pg.click('#panel .secttools button[data-k=copy]')
        await select('D.jpg', 'IMG-20251225-WA0001.jpg')
        await pg.click('#panel .secttools button[data-k=paste]')
        await pg.wait_for_selector('#pastedlg[open]')
        labels = await pg.evaluate("[...document.querySelectorAll('#pastedlg .pasterow b')].map(e => e.textContent)")
        print('paste fields:', labels)
        for k in await pg.evaluate("[...document.querySelectorAll('#pastedlg input[data-k]')].map(e => e.dataset.k)"):
            await pg.set_checked(f'#pastedlg input[data-k={k}]', k in ('title', 'tags', 'author'))
        await pg.click('#pastedlg button:has-text("Coller sur 2 photos")')
        r = await pg.evaluate(f"() => {{ const it = ({by})('D.jpg'); return [it.edits.title, it.edits.tags, it.edits.author, it.edits.rating]; }}")
        assert r[0] == 'Tour Eiffel' and r[1] == ['Famille', 'Lieux/France/Paris'] and r[2] == ['Yann Blanché'] and r[3] == 5, r

        # --- Keyboard shortcuts
        await select('B.heic')
        await pg.focus('#grid')
        await pg.keyboard.press('3')
        assert await pg.evaluate(f"() => ({by})('B.heic').edits.rating") == 3
        await pg.keyboard.press('ArrowRight')
        nxt = await pg.evaluate("[...__photoMeta.state.selected].map(id => __photoMeta.state.byId.get(id).name)")
        print('after →:', nxt)
        assert nxt == ['D.jpg'], nxt
        await pg.keyboard.press('Enter')
        assert await pg.evaluate("document.body.classList.contains('big')")
        await pg.keyboard.press('Escape')
        await pg.keyboard.press('?')
        await pg.wait_for_selector('#keysdlg[open]')
        await pg.keyboard.press('Escape')

        # --- Folder map
        await pg.keyboard.press('m')
        await pg.wait_for_selector('#fmap')
        assert await pg.evaluate("document.body.classList.contains('mapv')")
        info = await pg.inner_text('#mapview .mvinfo')
        print('map:', info)
        assert info.startswith('2 photos sur la carte · 3 sans position'), info
        # place the selected photo (D) by tapping the map
        await select('D.jpg')
        await pg.click('#mapview [data-k=place]')
        box = await pg.locator('#fmap').bounding_box()
        await pg.mouse.click(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        gd = await pg.evaluate(f"() => ({by})('D.jpg').edits.gps")
        assert gd and abs(gd['lat'] - 48.858) < 0.05, gd
        assert (await pg.inner_text('#mapview .mvinfo')).startswith('3 photos sur la carte'), await pg.inner_text('#mapview .mvinfo')
        # zone: a rectangle around the centre selects the three placed photos
        await pg.evaluate("__photoMeta.state.selected.clear()")
        await pg.click('#mapview [data-k=zone]')
        cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        await pg.mouse.move(cx - 150, cy - 120); await pg.mouse.down(); await pg.mouse.move(cx + 150, cy + 120, steps=5); await pg.mouse.up()
        zsel = await pg.evaluate("[...__photoMeta.state.selected].map(id => __photoMeta.state.byId.get(id).name).sort()")
        print('zone selection:', zsel)
        assert zsel == ['A.heic', 'B.heic', 'D.jpg'], zsel
        # drag a loose photo from the strip onto the map
        await pg.evaluate("__photoMeta.state.selected.clear()")
        await pg.evaluate("__photoMeta.refreshFolderMap()")
        await pg.locator('#mapview .mvthumbs .mt').first.drag_to(pg.locator('#fmap'))
        assert (await pg.inner_text('#mapview .mvinfo')).startswith('4 photos sur la carte'), await pg.inner_text('#mapview .mvinfo')
        # recentre button: hidden without a positioned photo, else back to the selected one
        await pg.evaluate("__photoMeta.state.selected.clear(); __photoMeta.refreshFolderMap()")
        assert not await pg.is_visible('#fmap .mapcenter')
        await select('D.jpg'); await pg.evaluate("__photoMeta.refreshFolderMap()")
        near = '''(el) => { const b = document.querySelector(el).getBoundingClientRect();
            return [...document.querySelectorAll(el + ' path.leaflet-interactive')].some(p => { const r = p.getBoundingClientRect();
                return r.width && Math.hypot(r.x + r.width / 2 - b.x - b.width / 2, r.y + r.height / 2 - b.y - b.height / 2) < 4; }); }'''
        async def pan(el):
            b = await pg.locator(el).bounding_box(); x, y = b['x'] + b['width'] - 40, b['y'] + 60
            await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x - 150, y + 90, steps=6); await pg.wait_for_timeout(200); await pg.mouse.up()
            await pg.wait_for_timeout(500)
        await pan('#fmap')
        assert not await pg.evaluate(near, '#fmap')
        await pg.click('#fmap .mapcenter')
        assert await pg.evaluate(near, '#fmap'), 'folder map not centred'
        await pg.screenshot(path='tests/output/center_fmap.png')
        await pg.keyboard.press('Escape')
        assert not await pg.evaluate("document.body.classList.contains('mapv')")
        # same button on the panel's map; it does not move the photo
        await select('A.heic')
        await pg.evaluate("() => { const s = [...document.querySelectorAll('#panel .sec, #panel section, #panel details')].find(e => e.querySelector('#map')); if (s && 'open' in s) s.open = true; }")
        await pg.locator('#map').scroll_into_view_if_needed()
        await pg.wait_for_function("!!__photoMeta.map()")
        await pg.wait_for_timeout(300)
        g0 = await pg.evaluate(f"() => JSON.stringify(({by})('A.heic').edits.gps)")
        await pan('#map')
        assert not await pg.evaluate(near, '#map')
        await pg.screenshot(path='tests/output/center_before.png')
        await pg.click('#map .mapcenter')
        assert await pg.evaluate(near, '#map'), 'panel map not centred'
        assert await pg.locator('#map path.leaflet-interactive').count() == 1, 'the button must not pick a position'
        assert g0 == await pg.evaluate(f"() => JSON.stringify(({by})('A.heic').edits.gps)")
        await pg.screenshot(path='tests/output/center_panel.png')
        print('recentre: ok')

        # --- CSV export
        async with pg.expect_download() as dl:
            await pg.evaluate("__photoMeta.state.selected.clear(); __photoMeta.exportCsv()")
        path = await (await dl.value).path()
        csv = open(path, encoding='utf-8-sig').read().splitlines()
        print('csv:', (await dl.value).suggested_filename, csv[0][:80])
        assert csv[0].startswith('Dossier;Fichier;Date;Fuseau horaire;Titre'), csv[0]
        rowA = next(l for l in csv if ';A.heic;' in l)
        assert '2026-07-14 10:00:00' in rowA and 'Lieux/France/Paris' in rowA and 'Marine' in rowA and 'Samsung SM-S931B' in rowA, rowA
        assert len(csv) == 6, len(csv)

        # --- Unknown faces: synthetic scans (two people), grouped, named a group at once
        await pg.evaluate(f"""() => {{ const M = __photoMeta, by = {by};
            const thumb = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';
            const vec = (base, j) => Array.from({{ length: 128 }}, (_, i) => (i % 2 ? base : -base) * 0.08 + Math.sin(i + j) * 0.004);
            const P = (x, base, j) => ({{ x, y: 0.2, w: 0.1, h: 0.12, desc: vec(base, j), thumb }});
            by('A.heic').faceScan = [P(0.1, 1, 1), P(0.5, -1, 2)];
            by('B.heic').faceScan = [P(0.2, 1, 3)];
            by('D.jpg').faceScan = [P(0.3, -1, 4), P(0.7, 1, 5)];
            for (const n of ['A.heic', 'B.heic', 'D.jpg', 'IMG-20251225-WA0001.jpg', '20261120_184512.heic']) by(n).faceScanned = true; }}""")
        await pg.evaluate("__photoMeta.openUnknownFaces()")
        # Personnes window: the grid's list engine (cards after their group header), sheets of the floating bar
        SIZES = "(() => { const out = []; for (const el of document.querySelector('#facesdlg .plist').children) { if (el.classList.contains('ghead')) out.push(0); else if (el.classList.contains('card') && out.length) out[out.length - 1]++; } return out; })()"
        HEADS = "[...document.querySelectorAll('#facesdlg .ghead .gt > span')].map(s => s.textContent)"
        COUNT = "document.querySelectorAll('#facesdlg .plist .card').length"
        async def sheet(btn, dlg, sel):
            await pg.click(f'#facesdlg .fbar [data-k="{btn}"]')
            await pg.click(f'#{dlg} {sel}')
            await pg.click(f'#{dlg} .frow button >> nth=-1')
        await pg.wait_for_selector('#facesdlg[open] .plist .ghead')
        sizes = await pg.evaluate(SIZES)
        print('face groups:', sizes)
        assert sizes == [3, 2], sizes
        # fold all / unfold all, one group by its header
        await pg.click('#facesdlg .appbar button[data-k="foldall"]')
        assert await pg.evaluate("document.querySelectorAll('#facesdlg .ghead.folded').length") == 2
        assert 'Tout déplier' in await pg.get_attribute('#facesdlg .appbar button[data-k="foldall"]', 'title')
        await pg.click('#facesdlg .appbar button[data-k="foldall"]')
        await pg.click('#facesdlg .ghead >> nth=1')
        assert await pg.evaluate("[...document.querySelectorAll('#facesdlg .ghead')].map(g => g.classList.contains('folded'))") == [False, True]
        await pg.click('#facesdlg .ghead >> nth=1')
        # viewer, one face at a time: the people already on the photo, warning for a name already there
        await pg.click('#facesdlg .plist .card >> nth=0')
        assert 'Visage 1 / 5' in await pg.inner_text('#faceviewdlg .ufnav'), await pg.inner_text('#faceviewdlg .ufnav')
        await pg.click('#faceviewdlg .zbtn')
        z = await pg.evaluate("(() => { const p = document.querySelector('#faceviewdlg .ufpic').getBoundingClientRect(), f = document.querySelector('#faceviewdlg .face.sel').getBoundingClientRect(); return [f.width / p.width, (f.left + f.width / 2 - p.left) / p.width]; })()")
        assert z[0] > 0.3 and 0 < z[1] < 1, z
        await pg.click('#faceviewdlg .zbtn'); assert await pg.locator('#faceviewdlg .ufpic.zoomed').count() == 0
        for _ in range(5):
            if 'A.heic' in await pg.inner_text('#faceviewdlg .ufinfo'): break
            await pg.click('#faceviewdlg .ufnav button[title="Suivant"]')
        assert 'Marine' in await pg.inner_text('#faceviewdlg .ufpeople'), await pg.inner_text('#faceviewdlg .ufpeople')
        await pg.fill('#faceviewdlg .ufact input', 'marine')
        assert 'déjà' in await pg.inner_text('#faceviewdlg .ufwarn')
        await pg.click('#faceviewdlg .ufnav button:has-text("Fermer")')
        # photos view: whole photos with their faces (same frames as on the photos)
        await sheet('view', 'uviewdlg', '#ufby-seg button[data-by="photo"]')
        assert await pg.evaluate("document.querySelectorAll('#facesdlg .card.fphoto').length") == 3
        await pg.click('#facesdlg .card.fphoto >> nth=0')
        assert 'Photo 1 / 3' in await pg.inner_text('#faceviewdlg .ufnav')
        boxes = await pg.evaluate("document.querySelectorAll('#faceviewdlg .faces .face.unnamed, #faceviewdlg .faces .face.sel').length")
        assert boxes in (1, 2), boxes
        await pg.click('#faceviewdlg .ufnav button:has-text("Fermer")')
        await sheet('view', 'uviewdlg', '#ufby-seg button[data-by="face"]')
        # two faces of the first group (Shift range from the first), named from the selection bar
        await pg.click('#facesdlg .plist .card >> nth=0 >> .chk')
        await pg.click('#facesdlg .plist .card >> nth=1', modifiers=['Shift'])
        assert '(2)' in await pg.inner_text('#facesdlg .ufbar'), await pg.inner_text('#facesdlg .ufbar')
        await pg.fill('#facesdlg .ufbar input', 'Céleste')
        await pg.click('#facesdlg .ufbar [data-k=name]')
        named = await pg.evaluate(f"""() => {{ const by = {by}; return ['A.heic', 'B.heic', 'D.jpg'].map(n => [(by(n).edits.faces || []).filter(f => f.name).map(f => f.name), (by(n).edits.tags || by(n).meta.tags).filter(t => t.startsWith('Personnes/'))]); }}""")
        print('named:', named)
        assert sum(len(x[0]) for x in named) == 2 and all(('Personnes/Céleste' in x[1]) == ('Céleste' in x[0]) for x in named), named
        assert sum(await pg.evaluate(SIZES)) == 3
        # the third face of that person now has a proposition
        heads = await pg.evaluate(HEADS)
        print('heads:', heads)
        assert 'Ressemble à Céleste' in heads, heads
        # by proposed person: every face thought to be Céleste
        await sheet('group', 'ugroupdlg', '#facet-group [data-k="sugg"]')
        heads = await pg.evaluate(HEADS)
        print('by proposed person:', heads)
        assert heads[0] == 'Peut-être Céleste' and heads[-1] == 'Sans proposition', heads
        # order of the groups: by name and by latest photo keep "Sans proposition" last
        for o in ('name', 'recent', 'count'):
            await sheet('group', 'ugroupdlg', f'#gsort-chips [data-k="{o}"]')
            heads = await pg.evaluate(HEADS)
            assert heads[0] == 'Peut-être Céleste' and heads[-1] == 'Sans proposition', (o, heads)
        assert await pg.locator('#facesdlg .ufgact').count() == 0  # no buttons under the group title
        # Accepter / Ignorer / Pas un visage / Ouvrir hold on one line of a narrow phone
        await pg.click('#facesdlg .ghead + .card .chk')
        await pg.set_viewport_size({'width': 360, 'height': 780}); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('#facesdlg .ufbar [data-k=accept] span:last-child').textContent = 'Accepter (128)'")
        rows = await pg.evaluate("[...document.querySelectorAll('#facesdlg .ufbar .acts button')].map(b => { const r = b.getBoundingClientRect(), p = b.closest('.ufbar').getBoundingClientRect(); return [Math.round(r.top), b.scrollWidth <= b.clientWidth + 1, r.right <= p.right - 7]; })")
        assert len(rows) == 4 and len({r[0] for r in rows}) == 1 and all(r[1] and r[2] for r in rows), rows
        await pg.screenshot(path='tests/output/bar4.png')
        await pg.set_viewport_size({'width': 1400, 'height': 1000}); await pg.click('#facesdlg .ghead + .card .chk')
        # "Ce n'est pas Céleste": the proposal goes (kept with the analysis), then the face is named from the bar
        fid = await pg.evaluate("document.querySelector('#facesdlg .ghead + .card').dataset.id")
        await pg.click(f'#facesdlg .card[data-id="{fid}"]'); await pg.click('#faceviewdlg .ufnot'); await pg.keyboard.press('Escape')
        assert await pg.is_visible('#facesdlg')
        heads = await pg.evaluate(HEADS)
        assert 'Peut-être Céleste' not in heads, heads
        no = await pg.evaluate(f"(() => {{ const [id, i] = '{fid}'.split(':').map(Number); return __photoMeta.state.byId.get(id).faceScan[i].no; }})()")
        assert no == ['Céleste'], no
        await pg.click(f'#facesdlg .card[data-id="{fid}"] .chk')
        await pg.fill('#facesdlg .ufbar input', 'Céleste')
        await pg.click('#facesdlg .ufbar [data-k=name]')
        named = await pg.evaluate(f"() => {{ const by = {by}; return ['A.heic', 'B.heic', 'D.jpg'].reduce((n, x) => n + (by(x).edits.faces || []).filter(f => f.name === 'Céleste').length, 0); }}")
        assert named == 3, named
        # by month, then ignore one face and bring it back
        await sheet('group', 'ugroupdlg', '#facet-group [data-k="month"]')
        heads = await pg.evaluate(HEADS)
        print('by month:', heads)
        assert len(heads) >= 1 and all(h for h in heads), heads
        await pg.click('#facesdlg .plist .card >> nth=0 >> .chk')
        await pg.click('#facesdlg .ufbar button:has-text("Ignorer")')
        left = await pg.evaluate(COUNT)
        assert left == 1, left
        assert len(await pg.evaluate("__photoMeta.lib().nofaces ? Object.keys(__photoMeta.lib().nofaces) : []")) == 1
        await sheet('filter', 'ufilterdlg', '#uf-show [data-k="ign"]')
        assert await pg.evaluate(COUNT) == 1
        await pg.click('#facesdlg .plist .card >> nth=0 >> .chk')
        await pg.click('#facesdlg .ufbar button:has-text("Rétablir")')
        await sheet('filter', 'ufilterdlg', '#uf-show [data-k="todo"]')
        assert await pg.evaluate(COUNT) == 2
        # "Pas un visage" (not an ignored person): its own list, back from there; from the viewer too
        NO = "Object.values(__photoMeta.lib().nofaces).filter(e => !e.del).map(e => e.no || 0)"
        first = await pg.evaluate("document.querySelector('#facesdlg .plist .card').dataset.id")
        await pg.click('#facesdlg .plist .card >> nth=0 >> .chk')
        await pg.set_viewport_size({'width': 360, 'height': 780})
        await pg.wait_for_timeout(300)
        rows = await pg.evaluate("[...document.querySelectorAll('#facesdlg .ufbar .acts button')].map(b => [Math.round(b.getBoundingClientRect().top), b.scrollWidth <= b.clientWidth + 1, b.getBoundingClientRect().right <= innerWidth])")
        assert len({r[0] for r in rows}) == 1 and all(r[1] and r[2] for r in rows), rows
        await pg.screenshot(path='tests/output/bar.png')
        await pg.set_viewport_size({'width': 1400, 'height': 1000})
        await pg.click('#facesdlg .ufbar [data-k="notface"]')
        assert await pg.evaluate(COUNT) == 1 and await pg.evaluate(NO) == [1]
        await sheet('filter', 'ufilterdlg', '#uf-show [data-k="ign"]'); assert await pg.evaluate(COUNT) == 0
        await sheet('filter', 'ufilterdlg', '#uf-show [data-k="not"]'); assert await pg.evaluate(COUNT) == 1
        await pg.click('#facesdlg .plist .card >> nth=0'); await pg.click('#faceviewdlg [data-k="restore"]')
        assert await pg.evaluate(NO) == []
        await sheet('filter', 'ufilterdlg', '#uf-show [data-k="todo"]'); assert await pg.evaluate(COUNT) == 2
        # Viewer: the faces put aside on the photo are counted, shown on demand, and can be named or put back
        ida, idd = [await pg.evaluate(f"(() => {{ const by = {by}; return by('{n}').id; }})()") for n in ('A.heic', 'D.jpg')]
        for i in (ida, idd):  # both people of A and D: one left to identify each; a second face put aside on A
            assert await pg.locator(f'#facesdlg .card[data-id^="{i}:"]').count() == 1
        await pg.evaluate(f"(() => {{ const it = __photoMeta.state.byId.get({ida}), f = it.faceScan[1]; it.faceScan.push({{ ...f, x: 0.8, y: 0.6 }}, {{ ...f, x: 0.3, y: 0.7 }}); __photoMeta.openPeople('named'); __photoMeta.openPeople('todo'); }})()")
        await pg.wait_for_selector(f'#facesdlg .card[data-id="{ida}:3"]')
        await pg.click(f'#facesdlg .card[data-id="{ida}:2"]'); await pg.click('#faceviewdlg [data-k="ignore"]'); await pg.keyboard.press('Escape')
        await pg.click(f'#facesdlg .card[data-id="{ida}:3"]'); await pg.click('#faceviewdlg [data-k="notface"]'); await pg.keyboard.press('Escape')
        await pg.click(f'#facesdlg .card[data-id="{ida}:1"]')
        OFF = "document.querySelectorAll('#faceviewdlg .face.off').length"
        assert '1 ignoré' in await pg.inner_text('#faceviewdlg [data-k="off-ign"]')
        assert 'as un visage' not in await pg.inner_text('#faceviewdlg .ufpeople')  # an error: never mentioned on the photo
        assert await pg.evaluate(OFF) == 0
        await pg.click('#faceviewdlg [data-k="off-ign"]')
        assert await pg.evaluate(OFF) == 1
        await pg.click('#faceviewdlg .face.off[title="Ignoré"]')
        assert await pg.locator('#faceviewdlg [data-k="restore"]').count() == 1 and await pg.locator('#faceviewdlg .ufact input').count() == 1
        await pg.set_viewport_size({'width': 360, 'height': 780}); await pg.wait_for_timeout(300)
        await pg.screenshot(path='tests/output/viewer.png')
        await pg.set_viewport_size({'width': 1400, 'height': 1000})
        await pg.click('#faceviewdlg [data-k="restore"]')
        assert await pg.evaluate(OFF) == 0 and await pg.locator('#faceviewdlg [data-k="off-ign"]').count() == 0
        assert await pg.evaluate(NO) == [1]
        await pg.click('#faceviewdlg [data-k="ignore"]'); await pg.keyboard.press('Escape')
        assert sorted(await pg.evaluate(NO)) == [0, 1]
        # Panel of the photo: same chips, a line per face; named from there
        await pg.click('#facesdlg .fbar [data-k="photos"]')
        await pg.evaluate(f"__photoMeta.state.selected.clear(); __photoMeta.state.selected.add({ida}); __photoMeta.renderPanel ? __photoMeta.renderPanel() : 0")
        await pg.click(f'#grid .card[data-id="{ida}"] .nm') if not await pg.locator('#panel .offbox .offrow').count() else None
        await pg.wait_for_selector('#panel .offbox .offrow')
        assert await pg.locator('#panel .offbox .offrow').count() == 1 and await pg.locator('#panel .face.off').count() == 1
        await pg.locator('#panel .offbox').scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/panel.png')
        await pg.fill('#panel .offrow input', 'Zoé'); await pg.keyboard.press('Enter')
        await pg.wait_for_function(f"__photoMeta.state.byId.get({ida}).edits.faces.some(f => f.name === 'Zoé')")
        assert await pg.evaluate(NO) == [1] and await pg.locator('#panel .offbox *').count() == 0
        await pg.evaluate("__photoMeta.openUnknownFaces()"); await pg.wait_for_selector('#facesdlg .plist .card')
        await sheet('group', 'ugroupdlg', '#facet-group [data-k="like"]')
        await pg.click('#facesdlg .fbar [data-k="photos"]')

        # --- Save everything and read back a couple of values
        await pg.click('#btn-save')
        await pg.wait_for_function("[...document.querySelectorAll('.toast')].some(t => /enregistrée|erreur/.test(t.textContent))", timeout=120000)
        await pg.wait_for_function("!__photoMeta.state.loading", timeout=60000)
        print('toasts:', await pg.evaluate("[...document.querySelectorAll('.toast')].map(t => t.textContent).slice(-2)"))
        back = await pg.evaluate(f"() => {{ const by = {by}; return [by('IMG-20251225-WA0001.jpg').meta.date, by('D.jpg').meta.title, by('D.jpg').meta.rating, !!by('B.heic').meta.gps]; }}")
        print('read back:', back)
        assert back == ['2025:12:25 12:00:00', 'Tour Eiffel', 5, True], back
        assert not [e for e in errors if 'fetching the script' not in e], errors
        print('OK extras')
        await b.close()

asyncio.run(main())
