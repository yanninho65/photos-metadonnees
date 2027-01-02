"""Android app: photos shared to the app (Samsung's file explorer, Gallery) are opened in the phone mode itself, apart (arrow = all the photos;
pending changes kept when the app was open); one of an excluded folder in the shared mode. Both have the models « renommer et ranger » under « Renommer », one or
several photos; a photo of the night goes with the evening known by the index. Usage: python3 tests/e2e/t_sharearrange.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
row = lambda i, n, d: [i, f'mock:DCIM/Camera/{n}', 'DCIM/Camera/', n, 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i, {'ExifIFD:DateTimeOriginal': d}]
P = '__photoMeta'; A = '.asktext '
MODEL = f"{P}.libPut('autotags', 'combo|Tri', {{ r: '[AAAA][MM][JJ] essai [n]', f: 'Tri/[AAAA]-[MM]-[JJ]' }})"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        async def shared(names, rows, indexed):
            ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True)
            await ctx.add_init_script(path='tests/e2e/mock_native.js')
            await ctx.add_init_script(script="(() => { const x = new XMLHttpRequest(); x.open('GET', 'fixtures/PHOTO_0003.jpg', false); x.overrideMimeType('text/plain; charset=x-user-defined'); x.send(); const d = Uint8Array.from(x.responseText, c => c.charCodeAt(0) & 255);"
                f"window.__mockAll = true; window.__mockMedia = true; window.__mockIndex = {json.dumps({'rows': rows if indexed else [], 'hidden': [] if indexed else rows, 'gone': [], 'excl': [], 'seq': 50})}; window.__mockShared = {json.dumps(['DCIM/Camera/' + n for n in names])};"
                "for (const r of __mockIndex.rows.concat(__mockIndex.hidden)) __mockFs.set(r[2] + r[3], { data: d.slice(), mtime: 1766000000000 }); })();")
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(URL); await pg.wait_for_function(f"window.__photoMeta && {P}.visibleItems().length === {len(names)} && {P}.state.items.length === {len(rows) if indexed else len(names)} && {P}.state.items.every(i => i.meta)", timeout=90000)
            assert await pg.evaluate(f"{P}.state.{'phone' if indexed else 'shared'} && !{P}.state.{'shared' if indexed else 'phone'}"); await pg.evaluate(MODEL); return pg
        errs = []; files = lambda pg: pg.evaluate("__mockIndex.rows.concat(__mockIndex.hidden).map(r => r[2] + r[3]).sort()")
        D = '2026:12:01 10:20:30'
        for ix in (True, False):
            # one photo, button « Renommer »
            pg = await shared(['A.jpg'], [row(1, 'A.jpg', D), row(2, 'B.jpg', D)], ix)
            day = (await pg.evaluate(f"{P}.state.items.find(i => i.name === 'A.jpg').meta.date"))[:10].replace(':', '-'); flat = day.replace('-', '')
            await pg.click('#act-rename'); await pg.wait_for_selector(A + f'[data-k="combo-Tri"]:has-text("Tri/{day}/{flat} essai 1.jpg")'); await pg.screenshot(path='tests/output/share_one.png')
            await pg.click(A + '[data-k="combo-Tri"]'); await pg.wait_for_function("__mockIndex.rows.concat(__mockIndex.hidden).some(r => r[2].startsWith('Tri/'))"); print(await files(pg))
            assert await files(pg) == ['DCIM/Camera/B.jpg', f'Tri/{day}/{flat} essai 1.jpg']
            # the folder of a model can be chosen in the tree
            await pg.click('#act-rename'); await pg.click(A + '[data-k="edit-Tri"]'); assert await pg.locator('#combodlg [data-k=base]').count() == 1
            # several, section « Renommer »
            pg = await shared(['A.jpg', 'B.jpg'], [row(1, 'A.jpg', D), row(2, 'B.jpg', D)], ix)
            await pg.evaluate(f"(() => {{ const m = {P}; m.state.items.forEach(i => m.state.selected.add(i.id)); m.syncSelection ? m.syncSelection() : m.renderPanel(); }})()"); await pg.evaluate("document.querySelector('#act-rename').click()")
            await pg.wait_for_selector('#editdlg [data-k="combo-Tri"]'); await pg.screenshot(path='tests/output/share_several.png'); await pg.click('#editdlg [data-k="combo-Tri"]')
            await pg.wait_for_function("__mockIndex.rows.concat(__mockIndex.hidden).every(r => r[2].startsWith('Tri/'))"); print(await files(pg)); assert await files(pg) == [f'Tri/{day}/{flat} essai {n}.jpg' for n in (1, 2)]
            # a photo of the night, shared alone: with the evening before when the phone has photos of it, else its own day
            for eve, want in (('2026:12:24 23:50:00', '2026-12-24'), ('2026:12:24 15:00:00', '2026-12-25')):
                pg = await shared(['A.jpg'], [row(1, 'A.jpg', '2026:12:25 01:30:00'), row(2, 'B.jpg', eve)], ix); await pg.evaluate("() => { const I = __mockIndex, i = I.hidden.findIndex(r => r[3] === 'B.jpg'); if (i >= 0) I.rows.push(...I.hidden.splice(i, 1)); }")
                await pg.evaluate(f"(() => {{ const i = {P}.state.items.find(i => i.name === 'A.jpg'); i.meta.date = '2026:12:25 01:30:00'; {P}.afterEdit([i]); }})()")
                await pg.click('#act-rename'); await pg.wait_for_selector(A + f'[data-k="combo-Tri"]:has-text("Tri/{want}/")')
                await pg.click(A + '[data-k="combo-Tri"]'); await pg.wait_for_function(f"__mockIndex.rows.concat(__mockIndex.hidden).some(r => r[0] === 1 && r[2] === 'Tri/{want}/')"); print(want)
        # opened as from the app: shown apart, arrow = all the photos; received while the app is open: pending changes kept
        pg = await shared(['A.jpg'], [row(1, 'A.jpg', D), row(2, 'B.jpg', D), row(3, 'C.jpg', D)], True)
        assert await pg.locator('#grid .card').count() == 1 and 'Photo partagée' in await pg.inner_text('#pickbar') and await pg.evaluate(f"{P}.state.selected.size") == 1; await pg.screenshot(path='tests/output/share_phone.png')
        await pg.click('#pickbar [data-k=back]'); await pg.wait_for_function("document.querySelectorAll('#grid .card').length === 3"); assert not await pg.evaluate(f"{P}.state.selected.size")
        await pg.evaluate(f"(() => {{ const i = {P}.state.items.find(i => i.name === 'C.jpg'); {P}.setEdit(i, 'title', 'Gardé'); {P}.afterEdit([i]); }})()")
        await pg.evaluate(f"(() => {{ const f = document.querySelector('#filter'); f.value = 'C.jpg'; f.dispatchEvent(new Event('input', {{ bubbles: true }})); }})()"); await pg.wait_for_timeout(600)
        assert await pg.evaluate(f"{P}.openFromPhone([{{ media: 'mock:DCIM/Camera/B.jpg' }}, {{ media: 'mock:DCIM/Camera/A.jpg' }}])"); await pg.wait_for_timeout(600)
        assert await pg.locator('#grid .card').count() == 2 and await pg.evaluate(f"{P}.state.items.length === 3 && {P}.state.items.find(i => i.name === 'C.jpg').edits.title === 'Gardé'")
        assert not errs, errs
        print('OK t_sharearrange'); await b.close()
asyncio.run(main())
