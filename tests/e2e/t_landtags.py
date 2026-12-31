"""Starts of the keywords by country (« Ville ghanéenne/Accra »), quarters under them, Vérifier both ways, keywords already there moved;
blocks of keywords (shown together, never written)."""
import asyncio, base64, io, sys
from PIL import Image
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
B = io.BytesIO(); Image.new('RGB', (300, 200), (90, 140, 180)).save(B, format='JPEG')
LOAD = """async (b) => { const root = await navigator.storage.getDirectory(); try { await root.removeEntry('land', { recursive: true }); } catch {}
  const d = await root.getDirectoryHandle('land', { create: true });
  for (const n of ['a', 'b', 'c', 'd']) { const w = await (await d.getFileHandle(n + '.jpg', { create: true })).createWritable(); await w.write(Uint8Array.from(atob(b), c => c.charCodeAt(0))); await w.close(); }
  await __photoMeta.loadFolder(d); }"""
JS = "const m = __photoMeta, by = n => m.state.items.find(i => i.name === n + '.jpg'), L = m.lib().autotags, pl = (city, country = '', state = '', countryCode = '') => ({ sublocation: '', city, state, country, countryCode });"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []
        for phone in (False, True):
            k = 'phone' if phone else 'pc'
            c = await b.new_context(viewport={'width': 380, 'height': 800}, is_mobile=True, has_touch=True) if phone else await b.new_context(viewport={'width': 1300, 'height': 900})
            pg = await c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
            run = lambda js: pg.evaluate("(() => { " + JS + js + " })()")
            shot = lambda n: pg.screenshot(path=f'tests/output/land_{n}_{k}.png')
            await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(LOAD, base64.b64encode(B.getvalue()).decode())
            await pg.wait_for_function("__photoMeta.state.items.length === 4 && __photoMeta.state.items.every(i => i.meta)")
            tags = lambda n: run(f"return m.cur(by('{n}'), 'tags') || [];")
            async def is_tags(n, l): t = await tags(n); assert sorted(t) == sorted(l), (n, t, l)
            place = lambda n: run(f"const o = m.cur(by('{n}'), 'place') || {{}}; return [o.city || '', o.state || '', o.country || ''];")
            probs = lambda f='auto-': run(f"return m.findProblems(m.state.items).groups.filter(g => g.k.startsWith('{f}')).flatMap(g => g.list.map(e => [g.k, e.it.name[0], e.add, e.bad, e.to.map(t => t.k)]));")
            fix = lambda n, to, g='auto-city': run(f"m.findProblems(m.state.items).groups.find(g => g.k === '{g}').list.find(e => e.it.name[0] === '{n}').to.find(t => t.k === '{to}').run();")
            # General start first, as before
            await run("m.libPut('autotags', 'city', { p: 'Ville', s: 'Ville' }); m.setEdit(by('a'), 'place', pl('Accra', 'Ghana', 'Greater Accra')); m.setEdit(by('b'), 'place', pl('Rome', 'Italie', 'Latium')); m.putQuarter(by('a'), 'Osu'); m.afterEdit(m.state.items); m.learnPlaces(m.state.items, true);")
            await is_tags('a', ['Ville/Accra', 'Ville/Accra/Osu']); await is_tags('b', ['Ville/Rome'])
            # Ghana associated in the window: what is there follows, the quarter with it
            await pg.evaluate('void __photoMeta.openAutoTags()'); await pg.wait_for_selector('#autotagdlg[open]')
            none = await pg.locator('#landnone .fchip').all_inner_texts(); assert none == ['Ghana', 'Italie'], none
            await pg.click('#landnone .fchip:has-text("Ghana")'); await pg.wait_for_selector('#landdlg[open]')
            await pg.fill('#landdlg [data-k=suffix]', 'ghanéenne')
            assert [await pg.input_value(f'#landdlg [data-k={x}]') for x in ('land', 'city', 'state')] == ['Ghana', 'Ville ghanéenne', 'Région ghanéenne']
            await shot('edit'); await pg.wait_for_timeout(400); await pg.click('#landdlg [data-k=ok]'); await pg.wait_for_selector('dialog.ask[open]')
            assert 'Ville/Accra → Ville ghanéenne/Accra' in await pg.inner_text('dialog.ask[open]')
            await pg.click('dialog.ask[open] button:has-text("Déplacer") >> nth=0'); await pg.wait_for_timeout(500)
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.id !== 'autotagdlg' && d.close())")
            await is_tags('a', ['Ville ghanéenne/Accra', 'Ville ghanéenne/Accra/Osu']); await is_tags('b', ['Ville/Rome'])
            assert await pg.locator('#landlist .xrow').count() == 1; assert await pg.locator('[data-k=lateland]').count() == 0; await pg.locator('#landlist').scroll_into_view_if_needed(); await shot('window')
            assert await pg.evaluate("(() => { const d = document.querySelector('#autotagdlg'); return d.scrollWidth <= d.clientWidth + 1; })()")
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            r = await probs(); assert r == [['auto-state', 'a', ['Région ghanéenne/Greater Accra'], [], ['fix']]], r
            await fix('a', 'fix', 'auto-state'); assert await probs() == []
            # A country given afterwards, changed, taken off: city and quarter move
            await run("m.setEdit(by('c'), 'place', pl('Kumasi')); m.putQuarter(by('c'), 'Bantama');"); await is_tags('c', ['Ville/Kumasi', 'Ville/Kumasi/Bantama'])
            await run("m.setEdit(by('c'), 'place', pl('Kumasi', 'Ghana', '', 'GH'));"); await is_tags('c', ['Ville ghanéenne/Kumasi', 'Ville ghanéenne/Kumasi/Bantama'])
            assert await run("return m.quartersOn(by('c'));") == ['Bantama']
            await run("m.setEdit(by('c'), 'place', pl('Kumasi', 'Togo'));"); await is_tags('c', ['Ville/Kumasi', 'Ville/Kumasi/Bantama'])
            await run("m.setEdit(by('c'), 'place', null); m.setEdit(by('c'), 'tags', []);")
            # Vérifier: place → keyword (absent, under another start, quarter beside its city)
            await run("m.setEdit(by('c'), 'place', pl('Accra', 'Ghana')); m.setEdit(by('c'), 'tags', ['Vacances']);")
            r = await probs(); assert r == [['auto-city', 'c', ['Ville ghanéenne/Accra'], [], ['fix']]], r
            await run("m.setEdit(by('c'), 'tags', ['Ville/Accra', 'Ville/Accra/Osu']);")
            r = await probs(); assert r[0][2] == ['Ville ghanéenne/Accra', 'Ville ghanéenne/Accra/Osu'] and r[0][3] == ['Ville/Accra', 'Ville/Accra/Osu'], r
            await fix('c', 'fix'); await is_tags('c', ['Ville ghanéenne/Accra', 'Ville ghanéenne/Accra/Osu'])
            await run("m.setEdit(by('c'), 'tags', ['Ville ghanéenne/Accra', 'Ville ghanéenne/Osu', 'Vacances']);") # Osu: known quarter of Accra
            r = await probs(); assert r == [['auto-city', 'c', ['Ville ghanéenne/Accra/Osu'], ['Ville ghanéenne/Osu'], ['fix']]], r
            await fix('c', 'fix'); await is_tags('c', ['Ville ghanéenne/Accra', 'Ville ghanéenne/Accra/Osu', 'Vacances'])
            await run("m.setEdit(by('c'), 'tags', ['Ville ghanéenne/Accra', 'Ville ghanéenne/Labone']);") # not known: offered
            r = await probs(); assert r[0][4][:2] == ['fix', 'quarter'], r
            await fix('c', 'quarter'); await is_tags('c', ['Ville ghanéenne/Accra', 'Ville ghanéenne/Accra/Labone'])
            # A city of Ghana on a photo elsewhere: keyword or place
            await run("m.setEdit(by('b'), 'tags', ['Ville/Rome', 'Ville ghanéenne/Accra']);")
            r = await probs(); assert r == [['auto-city', 'b', [], ['Ville ghanéenne/Accra'], ['fix', 'field']]], r
            await fix('b', 'fix'); await is_tags('b', ['Ville/Rome'])
            # Keyword → place: empty, then without its country
            await run("m.setEdit(by('d'), 'tags', ['Ville ghanéenne/Accra', 'Ville ghanéenne/Accra/Osu']);")
            r = await probs(); assert r == [['auto-city', 'd', [], [], ['field', 'untag']]], r
            await fix('d', 'field'); assert await place('d') == ['Accra', 'Greater Accra', 'Ghana'], await place('d')
            t = await tags('d'); assert {'Ville ghanéenne/Accra', 'Ville ghanéenne/Accra/Osu'} <= set(t), t
            await run("m.setEdit(by('d'), 'place', null); m.setEdit(by('d'), 'tags', ['Ville ghanéenne/Tamale']);")
            await fix('d', 'field'); assert await place('d') == ['Tamale', '', 'Ghana']; assert await probs() == []
            # Read from the keywords already there: « Tout associer »
            await run("for (const t of ['Ville italienne/Rome', 'Région italienne/Latium']) m.libPut('tags', t); m.state.knownTags.add('Ville italienne/Rome').add('Région italienne/Latium'); m.libBump(); m.setEdit(by('b'), 'tags', ['Ville italienne/Rome', 'Région italienne/Latium']);")
            await pg.evaluate('void __photoMeta.openAutoTags()'); await pg.wait_for_selector('#landseen .xrow')
            assert 'Ville italienne · Région italienne' in await pg.inner_text('#landseen'); await pg.click('#landseen [data-k=takeland]'); await pg.wait_for_selector('#landdlg[open]')
            assert await pg.input_value('#landdlg [data-k=suffix]') == 'italienne'; await pg.wait_for_timeout(400); await pg.click('#landdlg [data-k=ok]'); await pg.wait_for_timeout(500)
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())"); assert await probs() == [], await probs()
            # --- Blocks
            await run("m.putBloc('Régions', ['Région italienne', 'Région ghanéenne']); m.openLibraryTags();"); await pg.wait_for_selector('#libdlg .node[data-bloc="Régions"]')
            await pg.click('#libdlg .node[data-bloc="Régions"] .lbl'); await pg.wait_for_selector('#libdlg li:has(> .node.isbloc) > ul > li > .node[data-path="Région italienne"]')
            assert await pg.locator('#libdlg .node[data-path="Région italienne"]').count() == 1; await shot('bloc')
            assert await run("return ![...m.state.knownTags].some(t => /Régions/.test(t)) && m.state.items.every(i => !(m.cur(i, 'tags') || []).some(t => /Régions|\\u0002/.test(t)));")
            # Blocks in a block: made from the menu, moved, renamed, taken off
            bloc = lambda n: f'#libdlg .node[data-bloc="{n}"]'
            async def menu(n, label):
                await pg.click(bloc(n) + ' .more'); await pg.wait_for_timeout(300); await pg.click(f'dialog[open] button:has-text("{label}")'); await pg.wait_for_selector('dialog.asktext[open]')
            async def say(v): await pg.fill('dialog.asktext textarea', v); await pg.click('dialog.asktext [data-k=ok]'); await pg.wait_for_timeout(300)
            await menu('Régions', 'Déplacer dans un bloc'); await say('Lieux'); await pg.wait_for_selector(f'#libdlg li:has(> .node[data-bloc="Lieux"]) {bloc("Lieux/Régions").replace("#libdlg ", "")}')
            await menu('Lieux', 'Ajouter un sous-bloc'); await say('Villes'); assert await pg.locator(bloc('Lieux/Villes')).count() == 1 # empty: shown here
            await run("m.putBloc('Lieux/Villes', ['Ville italienne', 'Ville ghanéenne']); m.openLibraryTags();"); await pg.wait_for_timeout(300); await shot('nested')
            assert await run("return m.blocNames();") == ['Lieux', 'Lieux/Régions', 'Lieux/Villes']
            await menu('Lieux', 'Renommer'); await say('Endroits'); assert await run("return m.blocNames();") == ['Endroits', 'Endroits/Régions', 'Endroits/Villes']
            await run("m.moveBloc('Endroits', 'Endroits/Villes/X');"); assert await run("return m.blocNames();") == ['Endroits', 'Endroits/Régions', 'Endroits/Villes'] # never in itself
            await pg.click(bloc('Endroits') + ' .more'); await pg.wait_for_timeout(300); await pg.click('dialog[open] button:has-text("Supprimer le bloc")'); await pg.wait_for_timeout(300)
            assert await run("return m.blocNames();") == ['Régions', 'Villes']; assert sorted(await run("return L['bloc|Régions'].l;")) == ['Région ghanéenne', 'Région italienne']
            # « Déplacer »: an empty sub-block is offered; the keyword itself does not change; back to the root = out of the block
            await run("m.dropBloc('Villes'); m.libPut('autotags', 'bloc|Lieux/Vide', { l: [] }); m.openLibraryTags();"); await pg.wait_for_timeout(300)
            async def move(where):
                await pg.click('#libdlg .node[data-path="Ville italienne"] .more'); await pg.wait_for_timeout(300); await pg.click('dialog[open] button:has-text("Déplacer / ranger")'); await pg.wait_for_selector('#movetagdlg[open]'); await pg.wait_for_timeout(300)
                if where == 'Vide' and await pg.locator('#movetagdlg .lbl.bloc:has-text("Vide")').count() == 0: await pg.click('#movetagdlg .node:has(.lbl.bloc:has-text("Lieux")) .tw')
                await pg.click(f'#movetagdlg .lbl:has-text("{where}")'); await shot('move'); await pg.click('#movetagdlg [data-k=ok]'); await pg.wait_for_timeout(300)
            await move('Vide'); assert await run("return L['bloc|Lieux/Vide'].l;") == ['Ville italienne']; assert 'Ville italienne/Rome' in await tags('b')
            assert await pg.locator('#libdlg li:has(> .node[data-bloc="Lieux/Vide"]) .node[data-path="Ville italienne"]').count() == 1
            await move('À la racine'); assert await run("return L['bloc|Lieux/Vide'].l;") == []; assert 'Ville italienne/Rome' in await tags('b')
            # « Ajouter »: keyword or block, asked on validating; at the root, in a block
            async def add(name, kind, at=''):
                await pg.evaluate("[...document.querySelectorAll('#libdlg button')].find(b => /Ajouter/.test(b.textContent)).click()"); await pg.wait_for_selector('#addtagdlg[open]'); await pg.wait_for_timeout(300)
                if at: await pg.click(f'#addtagdlg .lbl.bloc:has-text("{at}")')
                await pg.fill('#addtagdlg input[type=search]', name); await pg.click('#addtagdlg [data-k=ok]'); await pg.wait_for_timeout(300); await shot('kind')
                await pg.click(f'dialog[open] .sheetbtn:has-text("{kind}")'); await pg.wait_for_timeout(300); assert await pg.locator('#addtagdlg[open]').count() == 0
            await add('Sorties', 'Bloc'); await add('Musées', 'Bloc', 'Sorties'); await add('Louvre', 'Mot-clé', 'Sorties')
            assert await run("return [m.blocNames().filter(x => x.startsWith('Sorties')), L['bloc|Sorties'].l, m.state.knownTags.has('Louvre') || !!m.lib().tags.Louvre, !!m.lib().tags.Sorties];") == [['Sorties', 'Sorties/Musées'], ['Louvre'], True, False]
            await add('Opéra', 'Mot-clé'); assert await run("return !!m.lib().tags['Opéra'];")
            await run("for (const b of ['Sorties', 'Musées', 'Lieux', 'Vide']) m.dropBloc(b); m.libDel('tags', 'Louvre'); m.libDel('tags', 'Opéra'); m.state.knownTags.delete('Louvre'); m.state.knownTags.delete('Opéra'); m.putBloc('Villes', ['Ville italienne', 'Ville ghanéenne']);")
            # Pinned: a keyword stays in its block as well; a block goes to the top, with its name when renamed
            shown = lambda sel: pg.locator('#libdlg ' + sel).count()
            await run("m.pinTags(['Ville italienne', 'Ville ghanéenne'], true); m.openLibraryTags();"); await pg.wait_for_timeout(300)
            assert await shown('#pinnedtags .node[data-path="Ville italienne"]') == 1 and await shown('.card2:not(#pinnedtags) .node[data-bloc="Villes"]') == 1
            if await shown('.card2:not(#pinnedtags) .node[data-path="Ville italienne"]') == 0: await pg.click('#libdlg .card2:not(#pinnedtags) .node[data-bloc="Villes"] .lbl')
            assert await shown('.card2:not(#pinnedtags) .node[data-path="Ville italienne"]') == 1
            await run("m.pinTags(['Ville italienne', 'Ville ghanéenne'], false); m.openLibraryTags();"); await pg.wait_for_timeout(300)
            await pg.click(bloc('Villes') + ' .more'); await pg.wait_for_timeout(300); await pg.click('dialog[open] button:has-text("Épingler en haut")'); await pg.wait_for_timeout(300)
            assert await shown('#pinnedtags .node[data-bloc="Villes"]') == 1 and await shown('.node[data-bloc="Villes"]') == 1
            await pg.click('#libdlg #pinnedtags .node[data-bloc="Villes"] .lbl'); await pg.wait_for_timeout(200); assert await shown('#pinnedtags .node[data-path="Ville italienne"]') == 1; await shot('pinned')
            await run("m.moveBloc('Villes', 'Mes lieux/Cités'); m.openLibraryTags();"); await pg.wait_for_timeout(300); assert await shown('#pinnedtags .node[data-bloc="Mes lieux/Cités"]') == 1
            await run("m.dropBloc('Mes lieux'); m.dropBloc('Cités');"); assert await run("return m.autoMem().pins.size;") == 0
            # Start renamed: the block and the association follow
            await pg.click('#libdlg .node[data-bloc="Régions"] .more'); await pg.wait_for_timeout(400); await shot('blocmenu'); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
            # A country associated later joins the block of the regions
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            await run("m.setEdit(by('c'), 'place', pl('Lomé', 'Togo', 'Maritime')); m.learnPlaces([by('c')], true);")
            await pg.evaluate('void __photoMeta.openAutoTags()'); await pg.click('#landnone .fchip:has-text("Togo")'); await pg.fill('#landdlg [data-k=suffix]', 'togolaise'); await pg.wait_for_timeout(400); await pg.click('#landdlg [data-k=ok]'); await pg.wait_for_timeout(500)
            assert 'Région togolaise' in await run("return L['bloc|Régions'].l;")
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            # Written keyword made a block: gone from the photos, its sub-keywords stay
            await run("m.setEdit(by('d'), 'place', null); m.setEdit(by('d'), 'tags', ['Animaux/Chat', 'Animaux/Chien/Rex', 'Animaux']); m.state.knownTags.add('Animaux').add('Animaux/Chat').add('Animaux/Chien').add('Animaux/Chien/Rex'); m.afterEdit([by('d')]); m.openLibraryTags();")
            await pg.click('#libdlg .node[data-path="Animaux"] .more'); await pg.click('dialog[open] button:has-text("Transformer en bloc")'); await pg.wait_for_timeout(400)
            await pg.click('dialog.ask[open] button:has-text("Transformer")'); await pg.wait_for_timeout(400); await pg.click('dialog.ask[open] button:has-text("Changer aussi")'); await pg.wait_for_timeout(500)
            await is_tags('d', ['Chat', 'Chien/Rex']); assert sorted(await run("return L['bloc|Animaux'].l;")) == ['Chat', 'Chien']
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            # Picker of a photo and choice of a parent: the block is a title
            await run("m.state.selected.clear(); m.state.selected.add(by('d').id); m.renderPanel(); m.moveBloc('Animaux', 'Régions/Animaux');")
            if phone: await run("m.setMobileTab(true);")
            await pg.keyboard.press('l'); 
            if not phone:
                await pg.wait_for_selector('#tagpickdlg[open]'); assert await pg.locator('#tagpickdlg .lbl.bloc').count() == 2 and await pg.locator('#tagpickdlg .lbl.bloc input').count() == 0; await shot('pick')
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            # Saved then read again: nothing of the blocks in the files
            await run("m.setEdit(by('a'), 'tags', ['Ville ghanéenne/Accra', 'Région ghanéenne/Greater Accra']);")
            await pg.evaluate("void __photoMeta.saveAll()"); await pg.wait_for_function("__photoMeta.state.items.every(i => !__photoMeta.isDirty(i))", timeout=60000)
            got = await pg.evaluate("Promise.all(__photoMeta.state.items.map(async i => [i.name, i.meta.tags, new TextDecoder('latin1').decode(await (await i.fileHandle.getFile()).arrayBuffer())])).then(l => l.map(([n, t, s]) => [n, t, s.includes('Animaux') || /R.{1,2}gions/.test(s), s.includes('Accra')]))")
            assert all(not x[2] for x in got), got; assert next(x for x in got if x[0] == 'a.jpg')[3]
            # Association taken off: back under the general start
            await pg.evaluate('void __photoMeta.openAutoTags()'); await pg.click('#landlist [data-land=GH] [data-k=dropland]'); await pg.wait_for_timeout(300)
            await pg.click('dialog.ask[open] button:has-text("Déplacer") >> nth=0'); await pg.wait_for_timeout(500); assert 'Ville/Accra' in await tags('a'), await tags('a')
            await c.close(); print('ok', k)
        assert not errs, errs
        await b.close()
asyncio.run(main())
