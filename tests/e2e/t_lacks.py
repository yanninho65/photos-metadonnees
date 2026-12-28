"""Renaming with an element the photo does not have (date, author, title, camera, short name of a camera): asked first; filled = in the photo and in the name,
« Ne rien mettre » = left out with its separators, « Annuler » = nothing done. Section Renommer and models. Usage: python3 tests/e2e/t_lacks.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
def row(i, name, m): return [i, f'mock:DCIM/Camera/{name}', 'DCIM/Camera/', name, 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i, m]
D = lambda n: {'ExifIFD:DateTimeOriginal': f'2026:12:2{n} 10:00:00'}
rows = [row(1, 'A.jpg', {**D(1), 'IFD0:Model': 'Galaxy S26', 'XMP-dc:Creator': 'Yann B'}), row(2, 'B.jpg', {'IFD0:Model': 'Galaxy S26'}), row(3, 'IMG_20261103_080910.jpg', {}), row(4, 'C.jpg', D(4)), row(5, 'E.jpg', {})]
INIT = 'window.__mockAll = true; window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': 5}) + ';'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta && __photoMeta.state.items.length === 5', timeout=30000)
        P = '__photoMeta'; L = '#lacksdlg '; E = '#editdlg '
        async def pick(*names):
            await pg.evaluate("(n) => { const m = __photoMeta; document.querySelectorAll('dialog[open]').forEach(d => d.close()); m.state.selected.clear(); m.state.items.filter(i => n.includes(i.name)).forEach(i => m.state.selected.add(i.id)); m.renderPanel(); }", list(names))
            await pg.click('#act-rename') if len(names) > 1 else await pg.evaluate("document.querySelector('#act-rename').click()")
        new = lambda: pg.evaluate(f"Object.fromEntries({P}.state.items.filter(i => i.rename != null).map(i => [i.name, {P}.plannedNames().get(i.id)]))")
        async def several(pat):
            await pg.fill(E + '.pattern', pat); await pg.click(E + 'button[title="Renommer la sélection"]')
        everyone = [r[3] for r in rows]
        # closed: nothing; nothing put: each photo without what it lacks, separators included
        await pick(*everyone); await several('[AAAA]-[MM]-[JJ] Noël [n] - [auteur]_[appareil]'); await pg.wait_for_selector(L)
        heads = await pg.eval_on_selector_all(L + '.flabel', 'l => l.map(x => x.textContent)'); print(heads)
        assert heads == ['Date (3 photos)', 'Auteur (4 photos)', 'Appareil (3 photos)', 'Abréviation de « Galaxy S26 »'], heads
        assert await pg.evaluate("(() => { const d = document.querySelector('#lacksdlg'); return d.scrollWidth <= d.clientWidth + 1 && [...d.querySelectorAll('button')].every(b => b.getBoundingClientRect().right <= innerWidth); })()")
        await pg.screenshot(path='tests/output/lacks.png'); await pg.click(L + '[data-k=cancel]'); assert await new() == {}
        await several('[AAAA]-[MM]-[JJ] Noël [n] - [auteur]_[appareil]'); await pg.click(L + '[data-k=none]'); await pg.wait_for_timeout(300); n = await new(); print(n)
        assert n == {'A.jpg': '2026-12-21 Noël 1 - YB.jpg', 'C.jpg': '2026-12-24 Noël 2.jpg', 'B.jpg': 'Noël 3.jpg', 'E.jpg': 'Noël 4.jpg', 'IMG_20261103_080910.jpg': 'Noël 5.jpg'}, n
        assert await pg.evaluate(f"{P}.state.items.every(i => !Object.keys(i.edits).length)")
        # filled: in the photos and in the names; the date of a name first, the one typed for the others; a field left empty = nothing
        await pick(*everyone); await several('[AAAA]-[MM]-[JJ] Noël [n] - [auteur]_[appareil]')
        await pg.fill(L + 'input[type=datetime-local]', '2026-12-25T09:30'); await pg.fill(L + '[aria-label=Auteur]', 'Ann C'); await pg.fill(L + '[aria-label="Galaxy S26"]', 'S26'); await pg.click(L + '[data-k=ok]'); await pg.wait_for_timeout(300); n = await new(); print(n)
        assert n == {'IMG_20261103_080910.jpg': '2026-11-03 Noël 1 - AC.jpg', 'A.jpg': '2026-12-21 Noël 2 - YB_S26.jpg', 'C.jpg': '2026-12-24 Noël 3 - AC.jpg', 'B.jpg': '2026-12-25 Noël 4 - AC_S26.jpg', 'E.jpg': '2026-12-25 Noël 5 - AC.jpg'}, n
        e = await pg.evaluate(f"Object.fromEntries({P}.state.items.map(i => [i.name, i.edits]))"); assert not e['A.jpg'] and e['IMG_20261103_080910.jpg']['date'] == '2026:11:03 08:09:10' and e['B.jpg']['author'] == ['Ann C'], e
        # nothing missing: not asked
        await pick('A.jpg', 'C.jpg'); await several('[AAAA] [n]'); await pg.wait_for_timeout(200); assert await pg.locator(L).count() == 0
        # a model on one photo: camera typed for the name only; then renamed and moved, the author still to save
        await pg.evaluate(f"(() => {{ const l = {P}.state.items; l.forEach(i => {{ i.edits = {{}}; i.rename = null; }}); {P}.afterEdit(l); document.querySelectorAll('dialog[open]').forEach(d => d.close()); {P}.libPut('autotags', 'combo|Tri', {{ r: '[AAAA]-[auteur]-[appareil]', f: 'Tri/[AAAA]' }}); }})()")
        one = lambda n: pg.evaluate(f"void {P}.renameFile({P}.state.items.find(i => i.name === '{n}'))")
        await one('IMG_20261103_080910.jpg'); await pg.click('.asktext [data-k="combo-Tri"]'); await pg.wait_for_selector(L); assert (await pg.input_value(L + 'input[type=datetime-local]')).startswith('2026-11-03T08:09')
        await pg.fill(L + '[aria-label=Auteur]', 'Ann C'); await pg.fill(L + '[aria-label=Appareil]', 'Scan'); await pg.click(L + '[data-k=ok]')
        await pg.wait_for_function(f"{P}.state.items.some(i => i.rel === 'Tri/2026' && i.name === '2026-AC-Scan.jpg' && i.edits.author && i.edits.date)")
        # refused: the name without them, the folder needs the date
        await one('E.jpg'); await pg.click('.asktext [data-k="combo-Tri"]'); await pg.click(L + '[data-k=none]'); await pg.wait_for_timeout(500); assert await pg.evaluate(f"{P}.state.items.some(i => i.rel === 'DCIM/Camera' && i.name === 'E.jpg')")
        assert not errs, errs
        print('OK t_lacks'); await b.close()
asyncio.run(main())
