"""Rules that rename and move (Android app, mock bridge): made in the window (day they count from, patterns), proposed in « À traiter »,
applied without asking; « Ranger » under a renaming. Usage: python3 tests/e2e/t_filerules.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
DATES = ['2026:12:20 10:00:00', '2026:12:24 10:00:00', '2026:12:24 10:00:00', '2026:12:25 10:00:00']
row = lambda i, d, seq: [i + 1, f'mock:DCIM/Camera/P{i}.jpg', 'DCIM/Camera/', f'P{i}.jpg', 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, seq, {'ExifIFD:DateTimeOriginal': d, 'IFD0:Model': 'Galaxy S26'}]
rows = [row(i, d, i + 1) for i, d in enumerate(DATES)]
INIT = 'window.__mockAll = true; window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta && __photoMeta.state.items.length === 4', timeout=30000)
        P = '__photoMeta'; R = '#autorulesdlg '
        await pg.evaluate("async () => { const d = new Uint8Array(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer()); for (let i = 0; i < 6; i++) __mockFs.set(`DCIM/Camera/P${i}.jpg`, { data: d.slice(), mtime: 1 }); }")
        await pg.evaluate(f"{P}.putIncomplete([], [])")
        where = lambda: pg.evaluate(f"{P}.state.items.map(i => i.rel + '/' + i.name).sort()")
        # rule made in the window
        await pg.evaluate("document.querySelector('[data-act=autorules]').click()"); await pg.click(R + '[data-k=new]')
        await pg.select_option(R + '.rule select[aria-label=Champ] >> nth=0', 'folder')
        await pg.fill(R + '.rule input[placeholder=Valeur] >> nth=0', 'DCIM/Camera'); await pg.keyboard.press('Tab')
        do = R + '.sheetsec:has(.flabel:text-matches("^(Remplir|Faire)")) '
        await pg.select_option(do + 'select[aria-label=Champ]', 'rename'); assert await pg.input_value(R + '[data-k=from]') # today by itself
        await pg.fill(R + '[data-f=rename] .pattern', '[AAAA][MM][JJ]_[hh][mm][ss]_[n]'); await pg.click(do + 'button:has-text("Valeur")')
        await pg.select_option(do + 'select[aria-label=Champ] >> nth=1', 'move'); await pg.fill(R + '[data-f=move] .pattern', 'Photo à ranger/YYYY/MM-DD')
        await pg.fill(R + '[data-k=from]', '2026-12-24'); await pg.dispatch_event(R + '[data-k=from]', 'change')
        await pg.click(R + '[data-k=save]'); await pg.wait_for_selector('.toast.error') # [n] refused
        await pg.fill(R + '[data-f=rename] .pattern', '[AAAA][MM][JJ]_[hh][mm][ss]')
        assert 'P1.jpg → 20261224_100000.jpg' in await pg.inner_text(R + '[data-f=rename] .prev') and 'P1.jpg → Photo à ranger/2026/12-24' in await pg.inner_text(R + '[data-f=move] .prev')
        await pg.screenshot(path='tests/output/filerules_form.png')
        await pg.click(R + '[data-k=save]'); await pg.wait_for_selector(R + 'li:has-text("à partir du 24/12/2026")'); assert '3 photos' in await pg.inner_text(R + 'li')
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(2500); assert all('DCIM' in w for w in await where()) # nothing without asking
        # proposed: the name is a pending edit, the move is done at once
        await pg.evaluate("document.querySelector('#btn-view').click()"); await pg.click('#place-chips [data-k=todo]')
        await pg.wait_for_selector('#tododlg .todogrp[data-k=move]'); await pg.evaluate("document.querySelector('#tododlg .todogrp[data-k=move]').scrollIntoView()"); await pg.screenshot(path='tests/output/filerules_todo.png')
        await pg.click('#btn-todoall'); await pg.wait_for_function(f"{P}.state.items.filter(i => i.rel.startsWith('Photo à ranger/2026/12-2')).length === 3")
        w = await where(); print(w); assert w[0] == 'DCIM/Camera/P0.jpg' and w[-1] == 'Photo à ranger/2026/12-25/P3.jpg'
        assert await pg.evaluate(f"{P}.state.items.filter(i => i.rename).length") == 3
        await pg.keyboard.press('Escape'); await pg.evaluate(f"(() => {{ const l = {P}.state.items; l.forEach(i => {{ i.rename = null; }}); {P}.afterEdit(l); }})()")
        # without asking: confirmed with the number, then the new photos by themselves; those with edits, before the day or put elsewhere stay
        await pg.evaluate("document.querySelector('[data-act=autorules]').click()"); await pg.click(R + 'li button.more'); await pg.click('dialog[open] .sheetbtn:has-text("Modifier")')
        await pg.click(R + '[data-k=auto]'); await pg.click(R + '[data-k=save]'); await pg.wait_for_selector(R + 'li:has-text("sans demander")'); await pg.keyboard.press('Escape')
        await pg.evaluate("([a, b]) => { const I = __mockIndex; for (const r of [a, b]) { r[11] = ++I.seq; I.rows.push(r); } PhotosMetaApk.onIndex && 0; __photoMeta.phonePull ? __photoMeta.phonePull() : PhotosMetaNative.onmessage({ data: JSON.stringify({ event: 'idx', running: false }) }); }",
            [row(4, '2026:12:26 08:00:00', 0), row(5, '2026:12:26 08:00:00', 0)])
        await pg.wait_for_function(f"{P}.state.items.filter(i => i.rel === 'Photo à ranger/2026/12-26').length === 2", timeout=10000)
        w = await where(); print(w); assert w[0] == 'DCIM/Camera/P0.jpg' and w[-2:] == ['Photo à ranger/2026/12-26/20261226_080000.jpg', 'Photo à ranger/2026/12-26/20261226_080000_1.jpg'], w
        # nothing more to do: names with « _1 » are not taken again
        n = await pg.evaluate("__mockLog.length"); await pg.evaluate(f"{P}.autoFiles()"); assert not [x for x in await pg.evaluate(f"__mockLog.slice({n})") if x.startswith(('renameMedia', 'moveMedia'))]
        # renaming one file: « Ranger » below, with the pattern kept
        await pg.evaluate(f"{P}.libPut('autotags', 'rang|Tri', {{ b: 'Tri', f: '[AAAA]' }}); void {P}.renameFile({P}.state.items.find(i => i.name === 'P0.jpg'))")
        await pg.wait_for_selector('.asktext [data-k="rank-Tri"]:has-text("Tri/2026")'); await pg.screenshot(path='tests/output/filerules_rename.png')
        await pg.fill('.asktext input', 'Noël'); await pg.click('.asktext [data-k="rank-Tri"]'); await pg.wait_for_function(f"{P}.state.items.some(i => i.rel === 'Tri/2026' && i.name === 'Noël.jpg')")
        # several: same button in the section Renommer
        await pg.evaluate(f"(() => {{ const m = {P}; m.state.items.filter(i => i.rel.endsWith('12-26')).forEach(i => m.state.selected.add(i.id)); m.renderPanel(); }})()")
        await pg.click('#act-rename'); await pg.click('#editdlg [data-k="rank-Tri"]'); await pg.wait_for_function(f"{P}.state.items.filter(i => i.rel === 'Tri/2026').length === 3")
        assert not errs, errs
        print('OK t_filerules'); await b.close()
asyncio.run(main())
