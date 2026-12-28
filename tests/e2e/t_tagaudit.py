"""« Analyser les mots-clés »: keywords without photo (phone only, deleted together), same name in several places (merge, delete),
branches never compared (from a card, by hand, kept after a rename); order of the sections by dragging with a finger.
Usage: python3 tests/e2e/t_tagaudit.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
TAGS = [['Personnes/Yann', 'Auteur/Yann', 'Ville/Paris'], ['Lieux/Paris', 'Auteur/Yann'], ['Ville/Paris', 'Noël'], ['Fêtes/noel', 'Lieux/New York/New York'], ['A/Mer/Plage', 'B/Mer/Plage'], ['Personnes/yann']]
rows = [[i + 1, f'mock:DCIM/P{i}.jpg', 'DCIM/', f'P{i}.jpg', 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i + 1, {'XMP-digiKam:TagsList': t}] for i, t in enumerate(TAGS)]
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': ['Prive/'], 'seq': len(rows)}) + ';'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: errs.append('dialog ' + d.message))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta && __photoMeta.state.items.length === 6')
        assert await pg.evaluate("__photoMeta.cur(__photoMeta.state.items.find(i => i.name === 'P0.jpg'), 'tags').length") == 3
        await pg.evaluate("""() => { const L = __photoMeta.lib(), t = Date.now(); for (const k of ['Vide', 'Brouillon/Un', 'Brouillon/Deux', 'Ville/Rome', 'Auto/Commune']) L.tags[k] = { t };
          L.autotags.city = { t, p: 'Auto/Commune' }; L.faces.yann = { t, d: [[1, 0, 0, 0]] }; L.faces.Yann = { t, d: [[0, 1, 0, 0]] };
          const it = __photoMeta.state.items.find(i => i.name === 'P5.jpg'); __photoMeta.setEdit(it, 'faces', [{ name: 'yann', x: .5, y: .5, w: .2, h: .2 }]); __photoMeta.afterEdit([it]); __photoMeta.openLibrary('tags'); }""")
        await pg.click('#btn-tagaudit'); D = '#tagauditdlg'; await pg.wait_for_selector(D + '[open]'); await pg.wait_for_timeout(300)
        A = "(() => { const a = __photoMeta.tagAudit(); return { unused: [...a.unused].sort(), dups: a.dups.map(g => [...g].sort()) }; })()"
        a = await pg.evaluate(A); print(a)
        assert a['unused'] == ['Brouillon', 'Brouillon/Deux', 'Brouillon/Un', 'Vide', 'Ville/Rome']
        assert sorted(a['dups']) == sorted([['A/Mer', 'B/Mer'], ['Lieux/New York', 'Lieux/New York/New York'], ['Fêtes/noel', 'Noël'], ['Lieux/Paris', 'Ville/Paris'], ['Auteur/Yann', 'Personnes/Yann', 'Personnes/yann']])
        assert 'Prive' in await pg.inner_text(D)
        assert await pg.evaluate(f"(() => {{ const d = document.querySelector('{D}'); return d.scrollWidth <= d.clientWidth + 1; }})()")
        await pg.screenshot(path='tests/output/tagaudit.png')
        # Search: every section, without case or accents; the field keeps the focus; only what is seen is ticked
        S = D + ' .frow .findline input'; heads = lambda: pg.evaluate(f"[...document.querySelectorAll('{D} .fsec > .flabel')].map(e => e.textContent)")
        names = lambda: pg.evaluate(f"[...document.querySelectorAll('{D} .tagdup')].map(e => e.dataset.n)")
        assert not await pg.is_visible(S); await pg.click(D + ' [data-k="find"]'); await pg.keyboard.type('NOEL'); assert await heads() == ['Même nom'] and len(await names()) == 1 and await pg.evaluate(f"document.activeElement === document.querySelector('{S}')")
        await pg.screenshot(path='tests/output/tagaudit_find.png')
        await pg.fill(S, 'ville'); assert await heads() == ['Sans photo', 'Même nom'] and await names() == ['Paris'], [await heads(), await names()]
        await pg.fill(S, 'deux'); assert await pg.locator(D + ' .node input').count() == 1
        await pg.click(D + ' [data-k="all"]'); assert '(1)' in await pg.inner_text(D + ' [data-k="delpicked"]')
        await pg.fill(S, 'vide'); await pg.click(D + ' [data-k="all"]'); assert '(2)' in await pg.inner_text(D + ' [data-k="delpicked"]')
        await pg.click(D + ' [data-k="all"]'); await pg.fill(S, 'deux'); await pg.click(D + ' [data-k="all"]'); assert not await pg.locator(D + ' [data-k="delpicked"]').count()
        await pg.fill(S, 'zzz'); assert 'Aucun résultat' in await pg.inner_text(D) and not await heads(); await pg.screenshot(path='tests/output/tagaudit_none.png')
        await pg.fill(S, 'noel'); await pg.click(D + ' .tagdup .use >> nth=0'); await pg.wait_for_selector(D, state='detached'); await pg.click('#pickbar button >> nth=0'); await pg.wait_for_selector(D + '[open]')
        assert await pg.input_value(S) == 'noel' and await heads() == ['Même nom']
        await pg.click(D + ' [data-k="find"]'); assert len(await heads()) == 4 and not await pg.is_visible(S)
        await pg.click(D + ' .frow button:has-text("Fermer")'); await pg.evaluate("__photoMeta.openLibrary('tags')"); await pg.click('#btn-tagaudit'); await pg.wait_for_selector(D + '[open]')
        assert await pg.input_value(S) == '' and len(await heads()) == 4
        await pg.evaluate(f"document.querySelector('{D}').scrollTop = 300"); await pg.screenshot(path='tests/output/tagaudit_stick.png')
        # Without photo: a parent takes its sub-keywords, one kept frees the parent
        await pg.check(D + ' .node:has-text("Brouillon") input'); assert '(3)' in await pg.inner_text(D + ' [data-k="delpicked"]')
        await pg.uncheck(D + ' .node .lbl[title="Brouillon/Un"] input'); assert '(1)' in await pg.inner_text(D + ' [data-k="delpicked"]')
        await pg.click(D + ' [data-k="all"]'); assert '(5)' in await pg.inner_text(D + ' [data-k="delpicked"]')
        await pg.uncheck(D + ' .node .lbl[title="Vide"] input'); await pg.click(D + ' [data-k="delpicked"]')
        await pg.screenshot(path='tests/output/tagaudit_del.png')
        await pg.click('dialog.sheet[open] .sheetbtn.danger'); await pg.wait_for_function(f"{A}.unused.join() === 'Vide'")
        assert await pg.evaluate("['Brouillon/Un', 'Ville/Rome'].every(k => __photoMeta.lib().tags[k].del) && !__photoMeta.lib().tags['Auto/Commune'].del")
        # Persons and authors not compared, from the card: the two persons stay together
        card = lambda n: f'{D} .tagdup[data-n="{n}"]'
        y = f'{D} .tagdup:has([data-p="Auteur/Yann"])'
        await pg.locator(y).scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/tagaudit_dup.png')
        await pg.click(y + ' [data-k="apart"]'); await pg.screenshot(path='tests/output/tagaudit_apart.png')
        await pg.click('dialog.sheet[open] .sheetbtn:has-text("Auteur »"):has-text("Personnes »")')
        await pg.wait_for_function(f"{A}.dups.some(g => g.join() === 'Personnes/Yann,Personnes/yann')"); assert 'Auteur/Yann' not in str((await pg.evaluate(A))['dups'])
        # Merge two persons: faces, learned faces and keywords follow; the change can be saved for later photos
        await pg.click(f'{D} .tagduprow[data-p="Personnes/Yann"] [data-k="merge"]'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Fusionner")')
        await pg.click('dialog.sheet[open] .sheetbtn:has-text("Enregistrer ce changement")')
        await pg.wait_for_timeout(200)
        r = await pg.evaluate("(() => { const m = __photoMeta, it = m.state.items.find(i => i.name === 'P5.jpg'), L = m.lib(); return [m.cur(it, 'tags'), m.cur(it, 'faces').map(f => f.name), !!L.faces.yann.del, L.faces.Yann.d.length, L.tags['Personnes/yann'].rule.to]; })()")
        assert r == [['Personnes/Yann'], ['Yann'], True, 2, 'Personnes/Yann'], r
        # Not into its own sub-keyword; not compared inside Lieux, by hand
        assert await pg.is_disabled(f'{D} .tagduprow[data-p="Lieux/New York/New York"] [data-k="merge"]')
        await pg.fill(D + ' [data-k="a"]', 'Lieux'); await pg.fill(D + ' [data-k="b"]', 'Lieux'); await pg.dispatch_event(D + ' [data-k="add"]', 'click')
        assert 'New York' not in str((await pg.evaluate(A))['dups'])
        # Merge Lieux/Paris into Ville/Paris, delete one Noël
        await pg.click(f'{D} .tagduprow[data-p="Ville/Paris"] [data-k="merge"]'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Fusionner")'); await pg.click('dialog.sheet[open] .sheetbtn.cancel')
        tags = lambda n: pg.evaluate("n => __photoMeta.cur(__photoMeta.state.items.find(i => i.name === n), 'tags')", n)
        assert await tags('P1.jpg') == ['Ville/Paris', 'Auteur/Yann']
        await pg.click(f'{D} .tagduprow[data-p="Fêtes/noel"] [data-k="del"]'); await pg.click('dialog.sheet[open] .sheetbtn.danger'); await pg.click('dialog.sheet[open] .sheetbtn.cancel')
        assert await tags('P3.jpg') == ['Lieux/New York/New York']
        a = await pg.evaluate(A); assert a['dups'] == [['A/Mer', 'B/Mer']], a
        assert 'Enregistrer (3)' in await pg.inner_text(D + ' .frow'), await pg.inner_text(D + ' .frow')
        await pg.evaluate(f"document.querySelector('{D}').scrollTop = 1e5"); await pg.screenshot(path='tests/output/tagaudit_end.png')
        # The choice follows a rename of the branch, and can be taken back
        await pg.click(D + ' .frow button:has-text("Fermer")')
        await pg.evaluate("(() => { window.confirm = () => true; })()")
        await pg.click('#libdlg .node:has(.lbl:text-is("Auteur")) .more'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Renommer")')
        await pg.fill('#libdlg .inline textarea', 'Photographe'); await pg.click('#libdlg .inline button:has-text("OK")'); await pg.click('dialog.ask .sheetbtn.cancel'); await pg.wait_for_selector('dialog.ask', state='detached'); await pg.click('dialog.sheet[open] .sheetbtn.cancel')
        assert 'Photographe' in str(await pg.evaluate("Object.values(__photoMeta.lib().autotags).filter(e => !e.del && e.a).map(e => e.p)"))
        await pg.click('#btn-tagaudit'); await pg.wait_for_selector(D + '[open]')
        await pg.click(D + ' .xrow:has-text("Photographe") button'); assert 'Photographe/Yann' in str((await pg.evaluate(A))['dups'])
        await pg.click(D + ' .frow button:has-text("Fermer")'); await pg.evaluate("document.querySelector('#libdlg').close()")
        # Old keywords still on photos: applied one by one or all together, forgotten; not counted as same name
        await pg.evaluate("""() => { const m = __photoMeta, L = m.lib(), t = Date.now() + 1e6, set = (n, l) => { const it = m.state.items.find(i => i.name === n); m.setEdit(it, 'tags', l); m.afterEdit([it]); };
          L.tags['Vieux'] = { t, del: 1, rule: { to: 'Neuf', kids: 'Neuf' } }; L.tags['Jeter'] = { t, del: 1, rule: { to: null, kids: null } }; L.tags['Z/Mont'] = { t, del: 1, rule: { to: 'Neuf/Mont', kids: 'Neuf/Mont' } }; L.tags['Garde'] = { t, del: 1, rule: { to: 'Autre', kids: 'Autre' } };
          set('P0.jpg', ['Vieux/Sous', 'Neuf/Mont']); set('P1.jpg', ['Vieux', 'Jeter']); set('P2.jpg', ['Z/Mont', 'Garde']); m.libPut('tags', 'Neuf/Mont', {}, true); m.openLibrary('tags'); }""")
        await pg.click('#btn-tagaudit'); await pg.wait_for_selector(D + '[open]'); old = lambda k: f'{D} [data-old="{k}"]'
        assert await pg.evaluate(f"[...document.querySelectorAll('{D} [data-old]')].map(e => e.dataset.old)") == ['Garde', 'Jeter', 'Vieux', 'Z/Mont']
        assert 'Z/Mont' not in str((await pg.evaluate(A))['dups']); assert 'Vieux/Sous → Neuf/Sous' in await pg.inner_text(old('Vieux'))
        await pg.screenshot(path='tests/output/tagaudit_old.png')
        await pg.click(old('Garde') + ' [data-k="oldno"]'); await pg.wait_for_selector(old('Garde'), state='detached'); assert await tags('P2.jpg') == ['Z/Mont', 'Garde']
        await pg.click(old('Vieux') + ' [data-k="oldok"]'); await pg.wait_for_selector(old('Vieux'), state='detached')
        assert await tags('P0.jpg') == ['Neuf/Sous', 'Neuf/Mont'] and await tags('P1.jpg') == ['Neuf', 'Jeter']
        await pg.click(D + ' [data-k="oldall"]'); await pg.wait_for_selector(D + ' [data-old]', state='detached')
        assert await tags('P1.jpg') == ['Neuf'] and await tags('P2.jpg') == ['Neuf/Mont', 'Garde']
        await pg.click(D + ' .frow button:has-text("Fermer")'); await pg.evaluate("document.querySelector('#libdlg').close()")
        # Order of the sections with a finger
        await pg.evaluate("document.querySelector('#btn-more').click()"); await pg.click('#moredlg [data-act="order-panel"]'); await pg.wait_for_selector('#orderdlg[open]'); await pg.wait_for_timeout(400)
        order = lambda: pg.evaluate("[...document.querySelectorAll('#orderdlg .orderrow')].map(r => r.dataset.t)")
        o = await order(); g = await pg.locator('#orderdlg .orderrow .grip').nth(1).bounding_box(); t = await pg.locator('#orderdlg .orderrow').nth(4).bounding_box()
        cdp = await ctx.new_cdp_session(pg); x = g['x'] + 20; y0 = g['y'] + 20; y1 = t['y'] + t['height'] - 5
        async def touch(k, y=None): await cdp.send('Input.dispatchTouchEvent', {'type': k, 'touchPoints': [] if y is None else [{'x': x, 'y': y}]})
        await touch('touchStart', y0)
        for i in range(1, 11): await touch('touchMove', y0 + (y1 - y0) * i / 10)
        await pg.screenshot(path='tests/output/order_drag.png'); await touch('touchEnd')
        n = await order(); assert n == [o[0], *o[2:5], o[1], *o[5:]], n
        assert json.loads(await pg.evaluate("localStorage.getItem('pm.order.panel')")) == n
        await pg.focus(f'#orderdlg .orderrow[data-t="{o[1]}"] .grip'); await pg.keyboard.press('ArrowUp'); assert (await order())[3] == o[1]
        assert not errs, errs
        # On a computer: same name and exclusions, never « Sans photo »; without a folder, then with one; the first exclusions (device) are taken in
        w = await b.new_page(viewport={'width': 1300, 'height': 900}); w.on('pageerror', lambda e: errs.append(str(e))); w.on('dialog', lambda d: errs.append('dialog ' + d.message))
        await w.goto(URL.replace('apk.html', 'Photos-metadonnees.html')); await w.wait_for_function('window.__photoMeta')
        await w.evaluate("""() => { localStorage.setItem('pm.tagApart', '[["Personnes","Auteur"]]'); const L = __photoMeta.lib(), t = Date.now(); for (const k of ['Personnes/Yann', 'Auteur/Yann', 'Lieux/Paris', 'Ville/Paris', 'X/Mer', 'Y/mer', 'Vide']) L.tags[k] = { t }; __photoMeta.openLibrary('tags'); }""")
        await w.click('#btn-tagaudit'); await w.wait_for_selector(D + '[open]'); txt = await w.inner_text(D); assert 'Sans photo' not in txt and '0 photo' not in txt and '« Personnes » et « Auteur »' in txt, txt
        assert await w.evaluate(A + '.dups') == [['X/Mer', 'Y/mer'], ['Lieux/Paris', 'Ville/Paris']] and await w.evaluate("localStorage.getItem('pm.tagApart')") is None
        assert 'Auteur' not in str(await w.evaluate("__photoMeta.findProblems([]).groups.map(g => g.k)"))
        await w.click(f'{D} .tagduprow[data-p="Y/mer"] [data-k="del"]'); await w.click('dialog.sheet[open] .sheetbtn.danger'); await w.click('dialog.sheet[open] .sheetbtn:has-text("Enregistrer ce changement")')
        await w.click(D + ' .frow button:has-text("Fermer")'); assert await w.evaluate("__photoMeta.lib().tags['Y/mer'].rule.to") is None
        await w.evaluate("""async () => { const root = await navigator.storage.getDirectory(), dir = await root.getDirectoryHandle('audit', { create: true });
          const f = await (await dir.getFileHandle('a.jpg', { create: true })).createWritable(); await f.write(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer()); await f.close(); await __photoMeta.loadFolder(dir); }""")
        await w.wait_for_function("!__photoMeta.state.loading && __photoMeta.state.items.length === 1 && __photoMeta.state.items[0].meta", timeout=90000)
        await w.evaluate("(() => { const it = __photoMeta.state.items[0]; __photoMeta.setEdit(it, 'tags', ['Lieux/Paris']); __photoMeta.afterEdit([it]); __photoMeta.openLibrary('tags'); })()")
        await w.click('#btn-tagaudit'); await w.wait_for_selector(D + '[open]'); await w.wait_for_timeout(300); await w.screenshot(path='tests/output/tagaudit_pc.png')
        await w.click(f'{D} .tagduprow[data-p="Ville/Paris"] [data-k="merge"]'); assert 'du dossier ouvert' in await w.inner_text('dialog.sheet[open] >> nth=-1')
        await w.click('dialog.sheet[open] .sheetbtn:has-text("Fusionner")'); await w.click('dialog.sheet[open] .sheetbtn:has-text("Enregistrer ce changement")')
        assert await w.evaluate("__photoMeta.cur(__photoMeta.state.items[0], 'tags')") == ['Ville/Paris']
        assert not errs, errs
        await b.close(); print('t_tagaudit OK')
asyncio.run(main())
