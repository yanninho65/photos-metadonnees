"""Rules that rename and move (Android app, mock bridge): made in the window (day they count from, patterns), proposed in « À traiter »,
applied without asking while the phone charges (?nuit=1); models (name + folder) under a renaming. Usage: python3 tests/e2e/t_filerules.py http://localhost:8765/apk.html"""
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
        do = R + '.sheetsec:has(.flabel:text-is("Faire")) '
        await pg.select_option(do + 'select[aria-label=Champ]', 'rename'); assert await pg.input_value(R + '[data-k=from]') # today by itself
        await pg.fill(R + '[data-f=rename] .pattern', '[AAAA][MM][JJ]_[hh][mm][ss]_[n]'); await pg.click(do + 'button:has-text("Action")')
        await pg.select_option(do + 'select[aria-label=Champ] >> nth=1', 'move'); await pg.fill(R + '[data-f=move] .pattern', 'Photo à ranger/YYYY/MM-DD')
        await pg.fill(R + '[data-k=from]', '2026-12-24'); await pg.dispatch_event(R + '[data-k=from]', 'change')
        await pg.click(R + '[data-k=save]'); await pg.wait_for_selector('.toast.error') # [n] refused
        await pg.fill(R + '[data-f=rename] .pattern', '[AAAA][MM][JJ]_[hh][mm][ss]')
        assert 'P1.jpg → 20261224_100000.jpg' in await pg.inner_text(R + '[data-f=rename] .prev') and 'P1.jpg → Photo à ranger/2026/12-24' in await pg.inner_text(R + '[data-f=move] .prev')
        await pg.screenshot(path='tests/output/filerules_form.png')
        await pg.click(R + '[data-k=save]'); await pg.wait_for_selector(R + 'li:has-text("à partir du 24/12/2026")'); assert '3 photos' in await pg.inner_text(R + 'li')
        await pg.click(R + 'li button.more'); await pg.click('dialog[open] .sheetbtn:has-text("Dupliquer")'); await pg.fill(R + '[data-k=from]', '2030-01-01'); await pg.dispatch_event(R + '[data-k=from]', 'change'); await pg.click(R + '[data-k=save]')
        await pg.wait_for_function("document.querySelectorAll('#autorulesdlg li').length === 2"); await pg.evaluate("(() => { const L = __photoMeta.lib().autotags; for (const [k, e] of Object.entries(L)) if (k.startsWith('regle|') && e.from === '2030-01-01') { e.del = 1; __photoMeta.libPut('autotags', 'x|y', {}); } })()")
        await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())"); await pg.evaluate("__photoMeta.openLibrary('renames')"); await pg.evaluate("__photoMeta.libPut('renames', 'Fête', { p: '[AAAA] fête', n: 1 })"); await pg.click('#libdlg li:has-text("Fête") button.more'); await pg.click('dialog[open] .sheetbtn:has-text("Dupliquer")')
        await pg.wait_for_function("__photoMeta.lib().renames['Fête (copie)'] && __photoMeta.lib().renames['Fête (copie)'].p === '[AAAA] fête'"); await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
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
        await pg.click(R + '[data-when=charge]'); await pg.click(R + '[data-k=save]'); await pg.click('dialog.ask[open] .sheetbtn:has-text("Enregistrer")') if await pg.locator('dialog.ask[open]').count() else None; await pg.wait_for_selector(R + 'li:has-text("Quand le téléphone charge")'); await pg.keyboard.press('Escape')
        await pg.wait_for_timeout(1500) # the library is kept
        # with the app open nothing moves; the page of the charge does it, once, and tells it at the next opening
        STATE = "() => ({ idx: __mockIndex, fs: [...__mockFs].filter(([k, f]) => f.data).map(([k, f]) => [k, [...f.data]]) })"
        await pg.evaluate("() => { for (const k of ['faceAuto', 'checkAuto', 'dupAuto']) localStorage.setItem('pm.' + k, '0'); }")
        keep = await pg.evaluate(STATE); assert not [r for r in keep['idx']['rows'] if r[3] == 'P4.jpg']
        for r in (row(4, '2026:12:26 08:00:00', 0), row(5, '2026:12:26 08:00:00', 0)): keep['idx']['seq'] += 1; r[11] = keep['idx']['seq']; keep['idx']['rows'].append(r)
        async def page(q='', all_='true'):
            g = await ctx.new_page(); g.on('pageerror', lambda e: errs.append(str(e)))
            await g.add_init_script(f"window.__mockIndex = {json.dumps(keep['idx'])}; window.__mockAll = {all_}; window.__mockNightSave = true; for (const [k, d] of {json.dumps(keep['fs'])}) __mockFs.set(k, {{ data: new Uint8Array(d), mtime: 1 }});")
            await g.goto(URL + q); return g
        async def charge(all_='true'):
            g = await page('?nuit=1&fin=99999999999999', all_); await g.wait_for_function('window.__mockNight', timeout=60000)
            x = await g.evaluate('__mockNight'); log = await g.evaluate("__mockLog.filter(l => /^(renameMedia|moveMedia)/.test(l)).length"); keep.update(await g.evaluate(STATE)); await g.close(); return x['s'], x['more'], log
        await pg.close(run_before_unload=False)
        assert await charge('false') == (0, False, 0) # no access any more: told, nothing lost
        x = await charge(); print('charge', x); assert x[0] == 4 and not x[1], x # 2 renamed, 2 moved
        x = await charge(); assert x == (0, False, 0), x # nothing more: a name with « _1 » is not taken again
        pg = await page(); await pg.wait_for_function('window.__photoMeta && __photoMeta.state.items.length === 6')
        m = await pg.inner_text('.toast:has-text("Automatisations")'); print(m); assert '2 photos renommées' in m and '2 photos rangées' in m and 'enregistrée' not in m
        w = await where(); print(w); assert w[0] == 'DCIM/Camera/P0.jpg' and w[-2:] == ['Photo à ranger/2026/12-26/20261226_080000.jpg', 'Photo à ranger/2026/12-26/20261226_080000_1.jpg'], w
        await pg.evaluate("document.querySelector('#btn-more').click()"); await pg.click('#btn-night'); await pg.wait_for_selector('#nightdlg [data-k=rules]'); await pg.screenshot(path='tests/output/filerules_charge.png'); await pg.keyboard.press('Escape'); await pg.keyboard.press('Escape'); await pg.keyboard.press('Escape')
        # under « Renommer »: models = name and folder in one tap; made, changed, deleted there; three at most
        one = lambda n: pg.evaluate(f"void {P}.renameFile({P}.state.items.find(i => i.name === '{n}'))"); C = '#combodlg '; A = '.asktext '
        await one('P0.jpg'); await pg.click(A + '[data-k=combo-new]')
        await pg.fill(C + '[aria-label="Nom du modèle"]', 'Tri'); await pg.fill(C + '.pattern[aria-label=Nom]', 'Noël [AAAA]'); await pg.fill(C + '.pattern[aria-label=Dossier]', 'Tri/YYYY')
        assert 'P0.jpg → Tri/2026' in await pg.inner_text(C); await pg.screenshot(path='tests/output/combo_form.png'); await pg.click(C + '[data-k=save]')
        await pg.wait_for_selector(A + '[data-k="combo-Tri"]:has-text("Tri/2026/Noël 2026.jpg")')
        for k in (2, 3):
            await pg.click(A + '[data-k=combo-new]'); await pg.click(C + '[data-k=save]'); await pg.wait_for_function(f"document.querySelectorAll('.asktext .comborow').length === {k}")
        assert await pg.locator(A + '[data-k=combo-new]').count() == 0
        await pg.screenshot(path='tests/output/filerules_rename.png')
        await pg.click(A + '[data-k="edit-Modèle 2"]'); await pg.click(C + '[data-k=del]'); await pg.click('dialog.ask[open] .sheetbtn:has-text("Supprimer")'); await pg.wait_for_function("document.querySelectorAll('.asktext .comborow').length === 2")
        # copied: a new one, the first unchanged; refused when there are three
        await pg.click(A + '[data-k="edit-Tri"]'); await pg.screenshot(path='tests/output/combo_edit.png'); await pg.click(C + '[data-k=copy]'); await pg.wait_for_function("document.querySelectorAll('#combodlg').length === 1 && document.querySelector('#combodlg input').value === 'Tri (copie)'"); assert await pg.input_value(C + '[aria-label="Nom du modèle"]') == 'Tri (copie)' and await pg.input_value(C + '.pattern[aria-label=Nom]') == 'Noël [AAAA]'
        await pg.click(C + '[data-k=save]'); await pg.wait_for_selector(A + '[data-k="combo-Tri (copie)"]'); assert await pg.locator(A + '[data-k="combo-Tri"]').count() == 1
        # same button on the line itself
        await pg.click(A + '[data-k="copy-Tri"]'); await pg.wait_for_selector('.toast.error:has-text("3 modèles au plus")'); await pg.screenshot(path='tests/output/filerules_rename.png'); await pg.wait_for_selector('.toast.error', state='detached', timeout=20000)
        await pg.evaluate("(() => { const L = __photoMeta.lib().autotags; const k = Object.keys(L).find(x => x.startsWith('combo|Modèle')); window.__kept = L[k]; window.__keptK = k; __photoMeta.libPut('autotags', k, { ...L[k] }); __photoMeta.lib().autotags[k].del = 1; })()")
        await pg.click(A + '[data-k="copy-Tri"]'); await pg.wait_for_function("document.querySelector('#combodlg input') && document.querySelector('#combodlg input').value === 'Tri (copie 2)'"); await pg.click(C + 'button:has-text("Annuler")')
        await pg.evaluate("delete __photoMeta.lib().autotags[window.__keptK].del")
        await pg.click(A + '[data-k="edit-Tri (copie)"]'); await pg.click(C + '[data-k=copy]'); await pg.wait_for_selector('.toast.error:has-text("3 modèles au plus")')
        await pg.click(C + '[data-k=del]'); await pg.click('dialog.ask[open] .sheetbtn:has-text("Supprimer")'); await pg.wait_for_function("document.querySelectorAll('.asktext .comborow').length === 2")
        await pg.click(A + '[data-k="edit-Tri"]'); await pg.fill(C + '[aria-label="Nom du modèle"]', 'Fêtes'); await pg.fill(C + '.pattern[aria-label=Dossier]', 'Fêtes/[AAAA]'); await pg.click(C + '[data-k=save]')
        await pg.click(A + '[data-k="combo-Fêtes"]'); await pg.wait_for_function(f"{P}.state.items.some(i => i.rel === 'Fêtes/2026' && i.name === 'Noël 2026.jpg')")
        # several at once, from the section Renommer
        await pg.evaluate(f"(() => {{ const m = {P}; m.state.items.filter(i => i.rel.endsWith('12-26')).forEach(i => m.state.selected.add(i.id)); m.renderPanel(); }})()")
        await pg.click('#act-rename'); assert await pg.locator('#editdlg :text("Exemples")').count() == 0; await pg.screenshot(path='tests/output/combo_several.png'); await pg.click('#editdlg [data-k="combo-Fêtes"]')
        await pg.wait_for_function(f"{P}.state.items.filter(i => i.rel === 'Fêtes/2026').length === 3"); print(await where())
        assert not errs, errs
        print('OK t_filerules'); await b.close()
asyncio.run(main())
