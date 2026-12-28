"""Library: bar at the bottom of every list (search, add, view…), keywords selected by a long press and moved with the bar,
two lists side by side with drag and drop (computer), rename template form, persons and authors counted in one pass.
Usage: python3 tests/e2e/t_libbar.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
from t_groupmenu import hold
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
N = 36000
D, M = '#libdlg', '__photoMeta'
INIT = "window.__mockIndex = " + json.dumps({'rows': [[i + 1, f'mock:DCIM/P{i}.jpg', 'DCIM/', f'P{i}.jpg', 'image/jpeg', 5631, 1766000000 + i, 0, 4000, 3000, 0, i + 1,
    {'ExifIFD:DateTimeOriginal': '2025:12:24 10:00:00', 'XMP-digiKam:TagsList': [f'Personnes/P{i % 200:03}', f'Lieux/L{i % 60:02}'], 'XMP-dc:Creator': [f'Auteur {i % 40:02}'],
     'XMP-photoshop:City': f'Ville {i % 30:02}', 'XMP-photoshop:Country': 'France'}] for i in range(N)], 'gone': [], 'excl': [], 'seq': N}) + '; window.__mockAll = true;'
SEED = """() => { const m = __photoMeta; for (let i = 0; i < 200; i++) m.libPut('faces', 'P' + String(i).padStart(3, '0'), { d: [] }); m.libPut('tags', 'Fête/Noël', {}); m.libPut('tags', 'Divers', {});
  m.libPut('renames', 'Auteur', { p: '[AA] [MM] [JJ]-[hh] [mm] [ss] [titre]-[auteur]-[appareil]', n: 1 }); }"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        async def open_(**kw):
            ctx = await b.new_context(**kw); await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === {N}', timeout=120000); await pg.wait_for_timeout(1500); await pg.evaluate(SEED)
            return pg, errs
        pg, errs = await open_(viewport={'width': 390, 'height': 840}, has_touch=True, is_mobile=True, device_scale_factor=2)
        shot = lambda n: pg.screenshot(path=f'tests/output/libbar_{n}.png')
        inside = lambda: pg.evaluate("(() => { const r = [...document.querySelectorAll('#libdlg .dock button')].filter(x => x.offsetParent).map(x => x.getBoundingClientRect()); return r.every(q => q.left >= 0 && q.right <= innerWidth && q.bottom <= innerHeight) && document.querySelector('.dock .fbtns').scrollWidth <= document.querySelector('.dock .fbtns').clientWidth + 1; })()")
        # Persons: quick, search, add
        await pg.evaluate(f"{M}.openLibrary()")
        ms = await pg.evaluate("(() => { const t = performance.now(); [...document.querySelectorAll('#libdlg .libtile')].find(x => x.textContent.includes('Personnes')).click(); return performance.now() - t; })()")
        print('Personnes', round(ms), 'ms'); assert ms < 700, ms
        assert '180 photos' in await pg.inner_text(D + ' ul.flat li >> nth=0'); await shot('persons'); assert await inside()
        await pg.evaluate("document.querySelector('.libbody').scrollTop = 4000"); await pg.click(D + ' .dock [data-k=search]'); await pg.keyboard.type('p01'); await pg.wait_for_timeout(300)
        assert await pg.locator(D + ' ul.flat li').count() == 10; assert await pg.evaluate("document.activeElement.type") == 'search'; await shot('search')
        await pg.keyboard.press('Enter'); assert await pg.is_hidden(D + ' .fsearch') and await pg.is_visible(D + ' .facetbar'); await pg.click(D + ' .facetbar button.icon')
        assert await pg.locator(D + ' ul.flat li').count() == 200
        await pg.click(D + ' .dock [data-k=add]'); await pg.fill('.asktext textarea', 'Zoé ; Yann'); await pg.click('.asktext [data-k=ok]'); await pg.wait_for_timeout(200)
        assert await pg.evaluate(f"!!{M}.lib().faces['Zoé'] && !!{M}.lib().tags['Personnes/Yann']")
        # Every section: the bar holds on the screen
        for t in ['authors', 'renames', 'places', 'filters', 'tags']:
            await pg.evaluate(f"{M}.openLibrary('{t}')"); await pg.wait_for_timeout(150); assert await inside(), t; await shot(t)
        await pg.evaluate(f"{M}.openLibrary('authors')"); await pg.click(D + ' .dock [data-k=search]'); await pg.keyboard.type('auteur 3'); await pg.wait_for_timeout(300); assert await pg.locator(D + ' ul.flat li').count() == 10
        assert await pg.evaluate(f"{M}.back()") and await pg.is_hidden(D + ' .fsearch') and await pg.is_visible(D)
        # Places: view, add
        await pg.evaluate(f"{M}.openLibrary('places')"); await pg.click(D + ' .dock [data-k=view]'); await pg.wait_for_timeout(200); t = await pg.inner_text('dialog.sheet[open]'); assert 'Ville (30)' in t and '36000' in t.replace('\\u202f', '').replace(' ', '').replace('\u202f', ''), t; await shot('view')
        await pg.click('dialog.sheet[open] .sheetbtn:has-text("Pays (")'); await pg.wait_for_timeout(100); assert await pg.inner_text('#known-seg .on') == 'Pays (1)'
        await pg.click(D + ' .dock [data-k=add]'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Ville")'); await pg.wait_for_selector('#newplacedlg input >> nth=0'); await pg.fill('#newplacedlg input >> nth=0', 'Accra'); await pg.fill('#newplacedlg input >> nth=2', 'Ghana'); await pg.click('#newplacedlg [data-k=ok]')
        assert 'Accra' in await pg.inner_text('#knownplaces')
        await pg.click(D + ' .dock [data-k=add]'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Modèle de lieu")'); await pg.fill('.newform label:has-text("Nom") input', 'Maison'); await pg.click('.newform button:has-text("Enregistrer")'); assert await pg.evaluate(f"!!{M}.lib().places.Maison")
        # Rename template: the whole pattern is seen, elements inserted, example
        await pg.evaluate(f"{M}.openLibrary('renames')"); await pg.click(D + ' li .more'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Modifier")'); await pg.wait_for_timeout(250); await shot('template')
        assert await pg.evaluate("(() => { const e = document.querySelector('.tform .pattern'); return e.scrollHeight <= e.clientHeight + 2 && e.scrollWidth <= e.clientWidth + 1; })()"), 'pattern cut'
        await pg.evaluate("(() => { const e = document.querySelector('.tform .pattern'); e.focus(); e.setSelectionRange(0, 0); })()"); await pg.click('.tform .tok[data-t="[AAAA]"]')
        assert (await pg.input_value('.tform .pattern')).startswith('[AAAA][AA]') and '202525' in await pg.inner_text('.tform .prev'); await pg.click('.tform button:has-text("Enregistrer")')
        assert await pg.evaluate(f"{M}.lib().renames.Auteur.p.startsWith('[AAAA][AA]')")
        await pg.click(D + ' .dock [data-k=add]'); assert await pg.is_visible('.newform .pattern'); await pg.click('.newform button:has-text("Annuler")')
        # Keywords: long press selects, bar moves
        await pg.evaluate(f"{M}.openLibrary('tags')"); await hold(pg, D + ' .node[data-path="Divers"]'); await shot('hold'); await pg.wait_for_selector('.libpick', timeout=3000); await pg.click(D + ' .node[data-path="Fête"] label'); await pg.wait_for_timeout(100)
        assert '2 mots-clés' in await pg.inner_text('.libpick'); await shot('pick'); assert await inside()
        await pg.evaluate("document.body.classList.add('dirty')"); await shot('dirty'); await pg.evaluate("document.body.classList.remove('dirty')")
        await pg.click('.libpick button:has-text("Déplacer")'); await pg.wait_for_timeout(200); await shot('move'); await pg.click('#movetagdlg label[title="Lieux"]'); await pg.click('#movetagdlg [data-k=ok]'); await pg.wait_for_timeout(200)
        assert await pg.evaluate(f"!!{M}.lib().tags['Lieux/Divers'] && !!{M}.lib().tags['Lieux/Fête/Noël']"); assert not await pg.locator('.libpick').count()
        assert not errs, errs; await pg.context.close()

        # Computer: two lists
        pg, errs = await open_(viewport={'width': 1400, 'height': 850})
        await pg.evaluate(f"{M}.openLibrary('tags')"); await pg.click(D + ' .dock [data-k=split]'); await pg.wait_for_selector('#libright')
        await pg.fill('#libright input[type=search]', 'fête'); await pg.wait_for_timeout(100); L = D + ' .libcol >> nth=0'
        await pg.locator(L).locator('.node[data-path="Divers"]').drag_to(pg.locator('#libright .node[data-path="Fête"]')); await pg.wait_for_timeout(300); await shot('split')
        assert await pg.evaluate(f"!!{M}.lib().tags['Fête/Divers'] && {M}.lib().tags.Divers.del === 1")
        while await pg.locator('dialog.sheet[open] .sheetbtn.cancel').count(): await pg.click('dialog.sheet[open] .sheetbtn.cancel'); await pg.wait_for_timeout(150)
        assert await pg.locator('#libright .node[data-path="Fête/Divers"]').count() == 1, 'right list redrawn'
        await pg.evaluate(f"{M}.libPut('tags', 'A1', {{}}); {M}.libPut('tags', 'A2', {{}}); {M}.openLibrary('tags')"); await pg.click(D + ' .dock [data-k=pick]')
        for k in ['A1', 'A2']: await pg.locator(L).locator(f'.node[data-path="{k}"] input').check()
        await pg.locator(L).locator('.node[data-path="A1"]').drag_to(pg.locator('#libright .node[data-path="Fête"]')); await pg.wait_for_timeout(300)
        assert await pg.evaluate(f"!!{M}.lib().tags['Fête/A1'] && !!{M}.lib().tags['Fête/A2']"); await pg.click('dialog.sheet[open] .sheetbtn.cancel'); await shot('split2')
        await pg.click(D + ' .dock [data-k=split]'); assert not await pg.locator('#libright').count(); await shot('pc')
        assert not errs, errs; await b.close()
    print('OK t_libbar')
if __name__ == '__main__': asyncio.run(main())
