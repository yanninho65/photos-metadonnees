"""Floating bar over the thumbnails (search, Filtrer, Regrouper with the sort, select / deselect all) and the
Sous-dossiers switch of the header (remembered, reads the open folder again, asks first when edits are pending)."""
import asyncio, sys
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'

async def names(pg):
    return await pg.evaluate("[...new Set([...document.querySelectorAll('#grid .card .nm')].map(e => e.title))].sort()")

async def wait_count(pg, n):
    await pg.wait_for_function(f"!__photoMeta.state.loading && __photoMeta.state.items.length === {n} && __photoMeta.state.items.every(i => i.meta)", timeout=90000)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 900})
        logs, dialogs = [], []
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        async def on_dialog(d):
            dialogs.append(d.message); await d.dismiss()
        pg.on('dialog', lambda d: asyncio.ensure_future(on_dialog(d)))
        await auto_ask(pg, lambda text: dialogs.append(text))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.removeItem('pm.recursive'); localStorage.removeItem('pm.sort'); localStorage.removeItem('pm.group')")
        await pg.reload(); await pg.wait_for_function('window.__photoMeta')
        assert await pg.is_visible('#btn-more') and await pg.is_hidden('#btn-search') and await pg.is_hidden('#btn-all'), 'no folder: Vue and Paramètres only'
        async def subdirs(want=None):
            await pg.click('#btn-view'); await pg.wait_for_selector('#viewdlg[open]')
            if want is not None: assert await pg.is_checked('#opt-recursive') == want
            else: await pg.click('#subdirs')
            await pg.click('#viewdlg .frow button')
        await subdirs(False)
        await pg.evaluate("""async () => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('fb', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('fb', { create: true }), sub = await d.getDirectoryHandle('sous', { create: true });
            for (const [dir, n] of [[d, 'IMG_0001.heic'], [d, 'PHOTO_0003.jpg'], [sub, 'IMG_0002.heic']]) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await dir.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""")
        await wait_count(pg, 2)
        assert await pg.is_visible('#fbar')

        # --- Sous-dossiers: on → the folder is read again with its sub-folder, remembered; off → back to 2
        await subdirs()
        await wait_count(pg, 3)
        assert await names(pg) == ['IMG_0001.heic', 'PHOTO_0003.jpg', 'sous/IMG_0002.heic'], await names(pg)
        assert await pg.evaluate("localStorage.getItem('pm.recursive')") == '1'
        await subdirs()
        await wait_count(pg, 2)
        # pending edits: asks, and refusing keeps the folder, the edits and the switch as they were
        await pg.evaluate("() => { const M = __photoMeta, it = M.state.items[0]; M.setEdit(it, 'title', 'Essai'); M.afterEdit([it]); }")
        await subdirs(); await pg.wait_for_timeout(300)
        assert dialogs and 'non enregistrée' in dialogs[-1], dialogs
        await subdirs(False)
        assert await pg.evaluate("__photoMeta.state.items.length") == 2
        assert await pg.evaluate("__photoMeta.state.items[0].edits.title") == 'Essai'
        await pg.evaluate("() => { const M = __photoMeta, it = M.state.items[0]; M.setEdit(it, 'title', it.meta.title); M.afterEdit([it]); }")
        await subdirs()
        await wait_count(pg, 3)

        # --- Search: opens a field in the bar, filters, Escape clears and closes
        assert await pg.is_hidden('#fsearch')
        await pg.click('#btn-search')
        assert await pg.is_visible('#fsearch') and await pg.evaluate("document.activeElement.id") == 'filter'
        await pg.keyboard.type('0003')
        assert await names(pg) == ['PHOTO_0003.jpg'], await names(pg)
        await pg.screenshot(path='output/floatbar_search.png')
        # Fields to search in (chips above the field, several at once, "Tout" = all, remembered)
        assert await pg.is_visible('#fscopes') and await pg.eval_on_selector('#fscopes [data-k=all]', 'e => e.classList.contains("on")')
        await pg.click('#fscopes [data-k=tags]')
        assert await names(pg) == [], await names(pg)
        await pg.click('#fscopes [data-k=name]')
        assert await names(pg) == ['PHOTO_0003.jpg'] and await pg.evaluate("JSON.parse(localStorage.getItem('pm.searchIn'))") == ['tags', 'name']
        await pg.fill('#filter', 'sous'); assert await names(pg) == []
        await pg.click('#fscopes [data-k=folder]'); assert await names(pg) == ['sous/IMG_0002.heic'], await names(pg)
        await pg.screenshot(path='output/floatbar_search_fields.png')
        await pg.click('#fscopes [data-k=all]')
        assert await pg.evaluate("localStorage.getItem('pm.searchIn')") == '[]'
        await pg.fill('#filter', '0003'); assert await names(pg) == ['PHOTO_0003.jpg']
        await pg.keyboard.press('Escape')
        assert await pg.is_hidden('#fsearch') and await pg.is_hidden('#fscopes') and await pg.input_value('#filter') == ''
        assert len(await names(pg)) == 3

        # --- Select all / deselect all
        assert (await pg.inner_text('#btn-all')).strip() == 'Tout sélectionner'
        await pg.click('#btn-all')
        assert await pg.evaluate('__photoMeta.state.selected.size') == 3
        assert (await pg.inner_text('#btn-all')).strip() == 'Annuler la sélection'
        await pg.click('#btn-all')
        assert await pg.evaluate('__photoMeta.state.selected.size') == 0
        assert (await pg.inner_text('#btn-all')).strip() == 'Tout sélectionner'

        # --- Regrouper: grouping and sort, remembered
        await pg.click('#btn-group'); await pg.wait_for_selector('#groupdlg[open]')
        await pg.locator('#groupdlg #facet-group .fchip').filter(has=pg.locator('span:text-is("Dossier")')).click()
        heads = await pg.eval_on_selector_all('#grid .ghead .gt', "es => es.map(e => e.textContent)")
        assert heads == ['fb', 'sous'], heads
        await pg.click('#sort-seg button:text-is("Date")')
        assert await pg.evaluate("__photoMeta.state.sort") == 'date' and await pg.evaluate("localStorage.getItem('pm.sort')") == 'date'
        # Folders by date: their latest photo, in the order chosen
        lasts = """() => { const M = __photoMeta, m = {}; for (const i of M.visibleItems()) { const k = i.rel || '', d = i.meta.date || i.fileDate || ''; if (!(m[k] >= d)) m[k] = d; }
            return [...document.querySelectorAll('#grid .ghead .gt')].map(e => m[e.textContent] ?? m['']); }"""
        await pg.evaluate("() => { const M = __photoMeta, it = M.state.items.find(i => i.rel === 'sous'); it.meta.keep = it.meta.date; it.meta.date = '2001:01:01 00:00:00'; M.afterEdit([it]); M.setFacet({}); }")
        for d in ['desc', 'asc']:
            await pg.click(f'#sortdir-seg [data-dir={d}]'); got = await pg.evaluate(lasts); print(d, got)
            assert len(got) == 2 and got == sorted(got, reverse=d == 'desc'), got
        await pg.evaluate("() => { const M = __photoMeta, it = M.state.items.find(i => i.rel === 'sous'); it.meta.date = it.meta.keep; M.afterEdit([it]); M.setFacet({}); }")
        await pg.click('#groupdlg .frow button:has-text("Fermer")')
        assert 'Dossier' in await pg.inner_text('#btn-group')
        assert await pg.eval_on_selector('#btn-group', 'e => e.classList.contains("on")')
        # grouping is not counted as a filter
        assert (await pg.inner_text('#btn-filter')).strip() == 'Filtrer'
        await pg.screenshot(path='output/floatbar_desktop.png')
        # Tout replier / Tout déplier (groups)
        await pg.click('#foldslot [data-k=foldall]')
        assert await pg.evaluate("document.querySelectorAll('#grid .card').length") == 0 and await pg.evaluate("document.querySelectorAll('#grid .ghead.folded').length") == 2
        assert 'Tout déplier' in await pg.inner_text('#foldslot [data-k=foldall]')
        await pg.click('#foldslot [data-k=foldall]')
        assert await pg.evaluate("document.querySelectorAll('#grid .card').length") == 3
        assert 'Tout replier' in await pg.inner_text('#foldslot [data-k=foldall]')
        # Filters: sections fold one by one (title) or all at once, remembered
        await pg.click('#btn-filter'); await pg.wait_for_selector('dialog[open] .frow .gfold')
        d = 'dialog[open]'
        nsec = await pg.evaluate(f"document.querySelectorAll('{d} .fsec.foldable').length"); assert nsec >= 3, nsec
        await pg.click(f'{d} #facet-rules > .flabel')
        assert await pg.is_hidden(f'{d} #facet-rules .rule, {d} #facet-rules button:not(.flabel)') or await pg.evaluate(f"document.querySelector('{d} #facet-rules').classList.contains('closed')")
        assert 'Tout déplier' in await pg.get_attribute(f'{d} .frow .gfold', 'title')  # one section folded: unfold all first
        await pg.click(f'{d} .frow .gfold')
        await pg.click(f'{d} .frow .gfold')
        assert await pg.evaluate(f"document.querySelectorAll('{d} .fsec.closed').length") == nsec
        assert 'Tout déplier' in await pg.get_attribute(f'{d} .frow .gfold', 'title')
        await pg.screenshot(path='output/filters_folded.png')
        await pg.click(f'{d} .frow .gfold')
        assert await pg.evaluate(f"document.querySelectorAll('{d} .fsec.closed').length") == 0
        await pg.keyboard.press('Escape')

        # --- Carte: folder map from the floating bar, same button goes back to the thumbnails
        await pg.click('#btn-view'); await pg.click('#place-chips [data-k=map]')
        assert await pg.evaluate("document.body.classList.contains('mapv')") and await pg.eval_on_selector('#btn-view', 'e => e.classList.contains("on")')
        await pg.click('#tab-photos')
        assert not await pg.evaluate("document.body.classList.contains('mapv')")

        # --- Size and type: sort, groups, filter, captions under the photos
        await pg.click('#btn-group'); await pg.click('#sort-seg button:text-is("Taille")'); await pg.click('#facet-group [data-k=type]'); await pg.click('#groupdlg [data-k=close]')
        sizes = await pg.evaluate("__photoMeta.visibleItems().map(i => i.size)")
        assert all(sizes) and sizes == sorted(sizes), sizes
        assert await pg.eval_on_selector_all('#grid .ghead .gt', "es => es.map(e => e.textContent)") == ['Photo']
        await pg.click('#btn-view'); await pg.click('#caps-chips [data-k=size]'); await pg.click('#caps-chips [data-k=type]'); await pg.click('#caps-chips [data-k=date]'); await pg.click('#viewdlg .frow button')
        assert await pg.evaluate("[...document.querySelectorAll('#grid .card')].every(c => / (Ko|Mo)$/.test(c.querySelector('[data-k=size]').textContent) && /^Photo · (JPG|HEIC)$/.test(c.querySelector('[data-k=type]').textContent) && !c.querySelector('.dt'))")
        # Lines under the photos: 1 to 6 in all, spare lines to the longest text
        await pg.evaluate("() => { const M = __photoMeta, it = M.visibleItems()[0]; M.setEdit(it, 'tags', Array.from({ length: 30 }, (_, i) => 'Mot-clé numéro ' + i)); M.afterEdit([it]); }")
        rows = """() => { const c = [...document.querySelectorAll('#grid .card')].find(c => c.dataset.id == __photoMeta.visibleItems()[0].id);
            return [...c.querySelectorAll('.cap > *')].map(e => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight))); }"""
        for lay in ['grid', 'list']:
            for n in range(1, 7):
                await pg.click('#btn-view'); await pg.click(f'#layout-seg [data-layout={lay}]'); await pg.click(f'#caplines-seg [data-n="{n}"]'); await pg.click('#viewdlg .frow button')
                got = await pg.evaluate(rows); print(lay, n, got)
                assert sum(got) == n, (lay, n, got)
        assert await pg.evaluate("localStorage.getItem('pm.capLines')") == '6'
        await pg.click('#btn-view'); await pg.click('#layout-seg [data-layout=grid]'); await pg.click('#caplines-seg [data-n="0"]'); await pg.click('#viewdlg .frow button')
        await pg.evaluate("() => { const M = __photoMeta, it = M.visibleItems()[0]; M.setEdit(it, 'tags', it.meta.tags || []); M.afterEdit([it]); }")
        await pg.evaluate("__photoMeta.setFacet({ has: { type: 'Vidéo' } })"); assert await pg.evaluate("__photoMeta.visibleItems().length") == 0
        await pg.evaluate("__photoMeta.setFacet({ has: { type: '' }, rules: { any: false, list: [{ f: 'size', op: 'gte', v: '1000' }] } })"); assert await pg.evaluate("__photoMeta.visibleItems().length") == 0
        await pg.click('#facetbar button[title="Retirer les filtres"]')
        assert await pg.evaluate("__photoMeta.visibleItems().length") == 3 and await pg.evaluate("__photoMeta.facet.group") == 'type'  # groups stay

        # --- Hidden in the large view
        await pg.click('#grid .card >> nth=0')
        await pg.evaluate("__photoMeta.setView('big')")
        assert await pg.is_hidden('#fbar')
        await pg.evaluate("__photoMeta.setView('grid')")
        assert await pg.is_visible('#fbar')

        # --- Phone: the bar fits, buttons big enough, above the floating Save group when edits are pending
        await pg.set_viewport_size({'width': 380, 'height': 780})
        await pg.wait_for_timeout(200)
        box = await pg.locator('#fbar').bounding_box()
        assert box['x'] >= 0 and box['x'] + box['width'] <= 380 and box['y'] + box['height'] <= 780, box
        for bid in ['#btn-search', '#btn-filter', '#btn-group', '#btn-view', '#tab-photos', '#btn-more', '#btn-all']:
            bb = await pg.locator(bid).bounding_box()
            assert bb['width'] >= 34 and bb['height'] >= 48, (bid, bb)
        await pg.evaluate("() => { const M = __photoMeta, it = M.state.items[0]; M.setEdit(it, 'title', 'Essai'); M.afterEdit([it]); }")
        await pg.wait_for_timeout(100)
        fb, sg = await pg.locator('#fbar').bounding_box(), await pg.locator('#savegroup').bounding_box()
        mb = await pg.locator('#tab-edit').bounding_box()
        assert sg['y'] + sg['height'] <= fb['y'] + 1 and mb['y'] + mb['height'] <= fb['y'] + 1, (fb, sg, mb)
        ab = await pg.locator('#btn-all').bounding_box()
        assert sg['x'] + sg['width'] <= ab['x'] and ab['x'] + ab['width'] <= mb['x'] and abs(ab['y'] - mb['y']) < 2, (sg, ab, mb)  # left of Modifier
        assert sg['x'] >= 0 and sg['x'] + sg['width'] <= mb['x'] and mb['x'] + mb['width'] <= 380, (sg, mb)
        await pg.screenshot(path='output/floatbar_phone.png')
        await pg.click('#btn-search')
        # Field chips wrap on several lines (no sideways scrolling), all visible
        sc = await pg.evaluate("(() => { const b = document.querySelector('#fscopes'), r = b.getBoundingClientRect(); return { sw: b.scrollWidth, cw: b.clientWidth, out: [...b.children].filter(c => { const q = c.getBoundingClientRect(); return q.right > r.right + 1 || q.left < r.left - 1; }).length, tops: new Set([...b.children].map(c => Math.round(c.getBoundingClientRect().top))).size }; })()")
        assert sc['sw'] <= sc['cw'] + 1 and sc['out'] == 0 and 2 <= sc['tops'] <= 3, sc
        await pg.screenshot(path='output/floatbar_phone_search.png')

        print('logs:', logs)
        assert not logs, logs
        print('OK')
        await b.close()

asyncio.run(main())
