"""Raw metadata view (button « Brut » in the panel, « Métadonnées brutes » in the large view, key I): tabs per
ExifTool family-0 group, search in tag names and values across all tabs, numerical values, next photo, phone layout;
and group headers of the grid wrapping long titles instead of cutting them with an ellipsis."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'PHOTO_0003.jpg']
LONG = 'Voyages/Une très longue catégorie de mots-clés pour vérifier le retour à la ligne des titres de groupe'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1400, 'height': 1000})
        await ctx.route('https://*.tile.openstreetmap.org/**', lambda r: r.abort())
        pg = await ctx.new_page()
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.removeItem('pm.rawTab'); localStorage.removeItem('pm.group')")
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('raw', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('raw', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('2 photos')", timeout=90000)

        # Write a keyword into the JPEG, so the search can find it in the values
        await pg.evaluate("""(t) => { const it = __photoMeta.state.items.find(i => i.name === 'PHOTO_0003.jpg');
            __photoMeta.setEdit(it, 'tags', [...it.meta.tags, 'Animaux/Chat', t]); __photoMeta.afterEdit([it]); }""", LONG)
        await pg.evaluate("__photoMeta.saveAll()")
        await pg.wait_for_function("!__photoMeta.state.items.some(i => Object.keys(i.edits).length)", timeout=60000)

        # Group headers wrap instead of ending with "…"
        await pg.evaluate("__photoMeta.setFacet({ group: 'tag' })")
        head = pg.locator('#grid .ghead', has_text='longue catégorie').first
        await head.wait_for()
        span = head.locator('.gt > span:not(.ic)')
        st = await span.evaluate("e => { const c = getComputedStyle(e); return { ws: c.whiteSpace, to: c.textOverflow, h: e.getBoundingClientRect().height, sw: e.scrollWidth, cw: e.clientWidth }; }")
        print('group head:', st)
        assert st['ws'] == 'normal' and st['sw'] <= st['cw'] + 1, st
        await pg.set_viewport_size({'width': 900, 'height': 1000})
        h2 = await span.evaluate("e => e.getBoundingClientRect().height")
        print('narrow head height:', h2); assert h2 > 30, h2
        await pg.screenshot(path='tests/output/raw_groups.png')
        await pg.set_viewport_size({'width': 1400, 'height': 1000})
        await pg.evaluate("__photoMeta.setFacet({ group: '' })")

        # Panel button « Brut » on one photo
        await pg.click('.card:has-text("PHOTO_0003.jpg")')
        await pg.click('#panel .secttools [data-k=raw]')
        d = '#rawdlg'
        await pg.wait_for_selector(f'{d} .rawrow', timeout=60000)
        tabs = await pg.locator(f'{d} .rawtabs button').all_inner_texts()
        print('tabs:', tabs)
        names = [t.split('\n')[0].strip() for t in tabs]
        assert names[:4] == ['Tout', 'EXIF', 'IPTC', 'XMP'], names
        assert 'on' in (await pg.get_attribute(f'{d} .rawtabs [data-tab=EXIF]', 'class'))
        assert await pg.locator(f'{d} .rawname').inner_text() == 'PHOTO_0003.jpg'
        await pg.click(f'{d} .rawtabs [data-tab=XMP]')
        txt = await pg.locator(f'{d} .rawlist').inner_text()
        assert 'XMP-digiKam' in txt and 'Animaux/Chat' in txt, txt[:500]
        await pg.screenshot(path='tests/output/raw_xmp.png')

        # Search: a tag name ("date") and a value ("chat") at once, in every tab
        await pg.fill(f'{d} input[type=search]', 'chat')
        assert 'on' in (await pg.get_attribute(f'{d} .rawtabs [data-tab="*"]', 'class')), 'search should switch to « Tout »'
        txt = await pg.locator(f'{d} .rawlist').inner_text()
        print('search chat:', txt.replace('\n', ' | ')[:300])
        assert 'Tags List' in txt and 'Animaux/Chat' in txt and 'IPTC' in txt, txt
        assert await pg.locator(f'{d} .rawlist mark').count() >= 3
        await pg.fill(f'{d} input[type=search]', 'modify date')
        txt = await pg.locator(f'{d} .rawlist').inner_text()
        assert 'Modify Date' in txt and 'Chat' not in txt, txt
        shown = [t.split('\n')[0].strip() for t in await pg.locator(f'{d} .rawtabs button').all_inner_texts()]
        print('tabs with matches:', shown); assert 'EXIF' in shown and 'IPTC' not in shown, shown
        await pg.screenshot(path='tests/output/raw_search.png')
        await pg.fill(f'{d} input[type=search]', 'zzzz-rien')
        assert 'Rien ne correspond' in await pg.locator(f'{d} .rawlist').inner_text()
        await pg.fill(f'{d} input[type=search]', '')

        # Numerical values (exiftool -n)
        await pg.fill(f'{d} input[type=search]', 'File Size')
        conv = await pg.locator(f'{d} .rawrow .v').first.inner_text()
        await pg.check(f'{d} .rawnum input')
        numv = await pg.locator(f'{d} .rawrow .v').first.inner_text()
        print('file size:', conv.replace('\n', ' '), '→', numv)
        assert 'kB' in conv and numv.strip().isdigit(), (conv, numv)
        await pg.uncheck(f'{d} .rawnum input'); await pg.fill(f'{d} input[type=search]', '')

        # Pending edit note
        await pg.keyboard.press('Escape')
        await pg.wait_for_selector(d, state='detached')
        await pg.evaluate("() => { const it = __photoMeta.state.items.find(i => i.name === 'PHOTO_0003.jpg'); __photoMeta.setEdit(it, 'title', 'Essai'); __photoMeta.afterEdit([it]); }")
        await pg.keyboard.press('i')
        await pg.wait_for_selector(f'{d} .rawrow', timeout=60000)
        assert await pg.locator(f'{d} .rawnote').count() == 1

        # Previous / next photo (the selection follows)
        before = await pg.locator(f'{d} .rawname').inner_text()
        await pg.click(f'{d} .rawlist')
        await pg.keyboard.press('ArrowLeft')
        await pg.wait_for_function(f"document.querySelector('{d} .rawname').textContent !== {before!r}")
        other = await pg.locator(f'{d} .rawname').inner_text()
        await pg.wait_for_selector(f'{d} .rawrow', timeout=60000)
        print('step:', before, '→', other)
        assert other == 'IMG_0001.heic', other
        sel = await pg.evaluate("[...__photoMeta.state.selected].map(id => __photoMeta.state.byId.get(id).name)")
        assert sel == ['IMG_0001.heic'], sel
        await pg.keyboard.press('Escape')

        # Large view button
        await pg.evaluate("__photoMeta.setView('big')")
        await pg.click('#viewer .vacts [data-k=raw]')
        await pg.wait_for_selector(f'{d} .rawrow', timeout=60000)
        assert await pg.locator(f'{d} .rawname').inner_text() == 'IMG_0001.heic'
        tabs = [t.split('\n')[0].strip() for t in await pg.locator(f'{d} .rawtabs button').all_inner_texts()]
        print('heic tabs:', tabs); assert 'File' in tabs and 'IPTC' not in tabs, tabs  # HEIC holds no IPTC: no empty tab
        await pg.keyboard.press('Escape')
        await pg.evaluate("__photoMeta.setView('grid')")

        # Phone layout
        await pg.set_viewport_size({'width': 412, 'height': 900})
        await pg.evaluate("__photoMeta.openRaw(__photoMeta.state.items.find(i => i.name === 'PHOTO_0003.jpg'))")
        await pg.wait_for_selector(f'{d} .rawrow', timeout=60000)
        box = await pg.locator(d).bounding_box()
        print('phone dialog:', box); assert box['width'] >= 395, box
        sw = await pg.eval_on_selector(f'{d} .rawlist', 'e => e.scrollWidth <= e.clientWidth + 1')
        assert sw, 'horizontal overflow in the list'
        await pg.screenshot(path='tests/output/raw_phone.png')
        # Choosing a tab keeps the strip where it is (no jump back to the left)
        strip = f'{d} .rawtabs'
        await pg.eval_on_selector(strip, 'e => { e.scrollLeft = e.scrollWidth; }')
        x0 = await pg.eval_on_selector(strip, 'e => e.scrollLeft')
        last = pg.locator(f'{strip} button').last
        name = (await last.inner_text()).split('\n')[0].strip()
        await last.click()
        x1 = await pg.eval_on_selector(strip, 'e => e.scrollLeft')
        print('tab strip scroll:', x0, '→', x1, name)
        assert x0 > 0 and abs(x1 - x0) < 2, (x0, x1)
        assert 'on' in (await pg.get_attribute(f'{strip} [data-tab="{name}"]', 'class'))

        assert not errors, errors
        print('t_raw OK')
        await b.close()

asyncio.run(main())
