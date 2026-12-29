"""Saved keyword changes: a keyword renamed or deleted in the library can be saved ("Enregistrer ce
changement ?"); photos read later that still carry the old keyword get the same change proposed.
Flow: tag two photos and save; in the library rename "Animaux" to "Faune" and delete "Brouillon",
decline applying them to the open folder but save both changes; reopen the folder: the proposal
lists both, applying gives the new keywords as pending edits (sub-keywords follow), saving writes them.
Then: "Pas maintenant" is not asked again in the same folder; adding an old keyword again forgets
its saved change; "Ne pas enregistrer" saves nothing."""
import asyncio, sys
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'PHOTO_0003.jpg']

async def load(pg, fresh):
    await pg.evaluate("""async ([names, fresh]) => {
        const root = await navigator.storage.getDirectory();
        if (fresh) { try { await root.removeEntry('rules', { recursive: true }); } catch {} }
        const d = await root.getDirectoryHandle('rules', { create: true });
        if (fresh) for (const n of names) {
            const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
            const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
        }
        __photoMeta.loadFolder(d); }""", [NAMES, fresh])
    await pg.wait_for_function("!__photoMeta.state.loading && document.querySelector('#status').textContent.includes('2 photos')", timeout=90000)

def tags_js(name):
    return f"(() => {{ const it = __photoMeta.state.items.find(i => i.name === '{name}'); return (it.edits.tags || it.meta.tags).slice().sort(); }})()"

async def menu(pg, label, action):
    await pg.click(f'#libdlg .node:has(.lbl:text-is("{label}")) .more')
    await pg.click(f'dialog.sheet[open] .sheetbtn:has-text("{action}")')

async def main():
    logs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 1000})
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        answers = []  # confirm() answers, in order
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept() if answers.pop(0) else d.dismiss()))
        await auto_ask(pg, lambda text: answers.pop(0))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await load(pg, True)
        await pg.evaluate("""() => { const f = (n) => __photoMeta.state.items.find(i => i.name === n); const a = f('IMG_0001.heic'), c = f('PHOTO_0003.jpg');
            __photoMeta.setEdit(a, 'tags', ['Animaux/Chat', 'Vacances']);
            __photoMeta.setEdit(c, 'tags', ['Animaux/Chien', 'Brouillon']);
            __photoMeta.afterEdit([a, c]); return __photoMeta.saveAll(); }""")
        await pg.wait_for_function("!__photoMeta.state.saving && !__photoMeta.state.loading", timeout=60000)
        assert not await pg.is_visible('#rulesdlg'), 'no proposal without saved changes'

        # ---- Library: rename "Animaux" -> "Faune", decline the open folder, save the change
        await pg.evaluate("__photoMeta.openLibrary('tags')")
        await menu(pg, 'Animaux', 'Renommer')
        await pg.fill('#libdlg .inline textarea', 'Faune')
        answers.append(False)  # not in the open folder
        await pg.click('#libdlg .inline button:has-text("OK")')
        await pg.wait_for_selector('dialog.sheet[open] .sheethead:has-text("Enregistrer ce changement ?")')
        assert 'Animaux' in await pg.inner_text('dialog.sheet[open] .sheethead small')
        await pg.screenshot(path='tests/output/tagrules_ask.png')
        await pg.click('dialog.sheet[open] .sheetbtn:has-text("Enregistrer ce changement")')
        await pg.wait_for_function("__photoMeta.lib().tags['Animaux'] && __photoMeta.lib().tags['Animaux'].rule")
        assert await pg.evaluate("JSON.stringify(__photoMeta.lib().tags['Animaux'].rule)") == '{"to":"Faune","kids":"Faune"}'
        got = await pg.evaluate("__photoMeta.state.items.map(i => [i.name, i.meta && i.meta.tags, i.edits.tags])")
        assert await pg.evaluate(tags_js('IMG_0001.heic')) == ['Animaux/Chat', 'Vacances'], got

        # ---- Delete "Brouillon": confirm, decline the folder, save
        answers.extend([True, False])
        await menu(pg, 'Brouillon', 'Supprimer')
        await pg.wait_for_selector('dialog.sheet[open] .sheethead:has-text("Enregistrer ce changement ?")')
        await pg.click('dialog.sheet[open] .sheetbtn:has-text("Enregistrer ce changement")')
        await pg.wait_for_function("__photoMeta.lib().tags['Brouillon'].rule")
        # ---- Delete "Vacances" but do not save the change
        answers.extend([True, False])
        await menu(pg, 'Vacances', 'Supprimer')
        await pg.wait_for_selector('dialog.sheet[open] .sheethead:has-text("Enregistrer ce changement ?")')
        await pg.click('dialog.sheet[open] .sheetbtn.cancel:has-text("Ne pas enregistrer")')
        await pg.wait_for_timeout(300)
        assert not await pg.evaluate("!!__photoMeta.lib().tags['Vacances'].rule"), 'not saved'
        assert await pg.evaluate("__photoMeta.lib().tags['Vacances'].del") == 1
        txt = await pg.inner_text('#libdlg .card2.rules')
        assert 'Changements enregistrés (2)' in txt and 'Renommer « Animaux » en « Faune »' in txt and 'Supprimer « Brouillon »' in txt, txt
        await pg.screenshot(path='tests/output/tagrules_library.png')
        await pg.click('#libdlg .libhead button[title="Fermer"]')

        # ---- Reopen the folder: both changes are proposed
        await load(pg, False)
        await pg.wait_for_selector('#rulesdlg[open]')
        await pg.screenshot(path='tests/output/tagrules_propose.png')
        assert await pg.locator('#rulesdlg .card2.rule').count() == 2
        t = await pg.inner_text('#rulesdlg')
        assert 'Renommer « Animaux » en « Faune »' in t and 'Animaux/Chat → Faune/Chat' in t and 'Supprimer « Brouillon »' in t, t
        assert 'Vacances' not in t, 'unsaved change not proposed'
        assert await pg.evaluate("!('Animaux/Chat' in __photoMeta.lib().tags) || !!__photoMeta.lib().tags['Animaux/Chat'].del"), 'old keyword not brought back into the library'
        await pg.click('#rulesdlg button.save')
        await pg.wait_for_selector('#rulesdlg', state='detached')
        assert await pg.evaluate(tags_js('IMG_0001.heic')) == ['Faune/Chat', 'Vacances']
        assert await pg.evaluate(tags_js('PHOTO_0003.jpg')) == ['Faune/Chien']
        await pg.evaluate("__photoMeta.saveAll()")
        await pg.wait_for_function("!__photoMeta.state.saving && !__photoMeta.state.loading && __photoMeta.state.items.every(i => !Object.keys(i.edits).length)", timeout=60000)
        assert await pg.evaluate("__photoMeta.state.items.find(i => i.name === 'PHOTO_0003.jpg').meta.tags.slice().sort()") == ['Faune/Chien']
        assert not await pg.is_visible('#rulesdlg')

        # ---- "Pas maintenant": put the old keyword back on a photo (without reviving it), reopen
        await pg.evaluate("""() => { const it = __photoMeta.state.items[0];
            __photoMeta.setEdit(it, 'tags', ['Brouillon']); __photoMeta.afterEdit([it]); return __photoMeta.saveAll(); }""")
        await pg.wait_for_function("!__photoMeta.state.saving && !__photoMeta.state.loading", timeout=60000)
        assert not await pg.is_visible('#rulesdlg'), 'no proposal after saving'
        await load(pg, False)
        await pg.wait_for_selector('#rulesdlg[open]')
        await pg.click('#rulesdlg button:has-text("Pas maintenant")')
        await pg.wait_for_selector('#rulesdlg', state='detached')
        await pg.evaluate("__photoMeta.renderPanel()")
        assert await pg.evaluate("__photoMeta.state.rulesSkipped.has('Brouillon')")
        # ---- Adding the old keyword again (typed) forgets its saved change
        await pg.evaluate("""() => { __photoMeta.state.selected.clear(); __photoMeta.state.selected.add(__photoMeta.state.items[1].id); __photoMeta.renderPanel(); }""")
        await pg.fill('#panel section.tags textarea', 'Brouillon')
        await pg.press('#panel section.tags textarea', 'Enter')
        await pg.wait_for_function("!__photoMeta.lib().tags['Brouillon'].del")
        await pg.evaluate("__photoMeta.state.items.forEach(i => { i.edits = {}; })")
        await load(pg, False)
        await pg.wait_for_timeout(500)
        assert not await pg.is_visible('#rulesdlg'), 'forgotten change not proposed'

        # ---- Library list: "Oublier"
        await pg.evaluate("__photoMeta.openLibrary('tags')")
        t = await pg.inner_text('#libdlg .card2.rules')
        assert 'Changements enregistrés (1)' in t, t
        await pg.click('#libdlg .card2.rules button:has-text("Oublier")')
        await pg.wait_for_function("!document.querySelector('#libdlg .card2.rules')")
        assert not await pg.evaluate("!!__photoMeta.lib().tags['Animaux'].rule")

        await b.close()
    errs = [l for l in logs if 'PAGEERROR' in l]
    assert not errs, errs
    print('t_tagrules OK')

asyncio.run(main())
