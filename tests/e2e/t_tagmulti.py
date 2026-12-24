"""Library keywords: several keywords selected at once, then moved under one parent or deleted.
Photos carry 2018, 2019/Noël, Année/2018 and Brouillon/A, Brouillon/B, Vieux. "Sélectionner" in the tree toolbar,
check 2018 and 2019 (its sub-keyword is checked and greyed), move them under "Année": 2018 merges with the existing
Année/2018 (one keyword per photo, no duplicate), 2019/Noël becomes Année/2019/Noël, applied to the open folder,
both changes saved at once. Then from the ⋮ menu "Sélectionner plusieurs" on Brouillon, add Vieux, delete:
everything below them disappears. A keyword cannot go under itself. Annuler leaves the mode."""
import asyncio, sys
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'PHOTO_0003.jpg']

def tags_js(name):
    return f"(() => {{ const it = __photoMeta.state.items.find(i => i.name === '{name}'); return (it.edits.tags || it.meta.tags).slice().sort(); }})()"

def box(label):
    return f'#libdlg .node:has(.nm:text-is("{label}")) input[type=checkbox]'

async def main():
    logs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 1000})
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        answers = []
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept() if answers.pop(0) else d.dismiss()))
        await auto_ask(pg, lambda text: answers.pop(0))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('multi', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('multi', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("!__photoMeta.state.loading && document.querySelector('#status').textContent.includes('2 photos')", timeout=90000)
        await pg.evaluate("""() => { const f = (n) => __photoMeta.state.items.find(i => i.name === n); const a = f('IMG_0001.heic'), c = f('PHOTO_0003.jpg');
            __photoMeta.setEdit(a, 'tags', ['2018', 'Année/2018', 'Brouillon/A']);
            __photoMeta.setEdit(c, 'tags', ['2019/Noël', '2018', 'Vieux', 'Garder']);
            __photoMeta.afterEdit([a, c]); }""")

        await pg.evaluate("__photoMeta.openLibrary('tags')")
        await pg.click('#libdlg button[title="Tout déplier"]')
        await pg.click('#libdlg .dock button[title="Sélectionner plusieurs mots-clés"]')
        await pg.wait_for_selector('#libdlg .libpick')
        assert await pg.locator('#libdlg .node .more').count() == 0, 'no ⋮ while selecting'
        assert await pg.is_disabled('#libdlg .libpick button:has-text("Déplacer")')
        await pg.check(box('2018') + ' >> nth=0')
        await pg.check(box('2019'))
        assert await pg.is_checked(box('Noël')) and await pg.is_disabled(box('Noël')), 'sub-keyword follows its parent'
        assert '2 mots-clés sélectionnés' in await pg.inner_text('#libdlg .libpick')
        await pg.screenshot(path='tests/output/tagmulti_pick.png')

        # the window to choose the place offers neither them nor what is under them; closed: still selecting
        await pg.click('#libdlg .libpick button:has-text("Déplacer")')
        await pg.wait_for_selector('#movetagdlg [title="Année"]')
        assert await pg.locator('#movetagdlg [title="2019"], #movetagdlg [title="2018"]').count() == 0
        await pg.click('#movetagdlg [data-k=no]')
        assert await pg.locator('#libdlg .libpick').count() == 1, 'still selecting after a refusal'

        # move under Année: apply to the folder, save both changes
        await pg.click('#libdlg .libpick button:has-text("Déplacer")')
        answers.append(True)  # also in the open folder
        await pg.click('#movetagdlg label[title="Année"]'); await pg.click('#movetagdlg [data-k=ok]')
        await pg.wait_for_selector('dialog.sheet[open] .sheethead:has-text("Enregistrer ces changements ?")')
        await pg.click('dialog.sheet[open] .sheetbtn:has-text("Enregistrer ces changements")')
        await pg.wait_for_function("__photoMeta.lib().tags['2019'] && __photoMeta.lib().tags['2019'].rule")
        assert await pg.evaluate("JSON.stringify(__photoMeta.lib().tags['2018'].rule)") == '{"to":"Année/2018","kids":"Année/2018"}'
        assert await pg.evaluate(tags_js('IMG_0001.heic')) == ['Année/2018', 'Brouillon/A']
        assert await pg.evaluate(tags_js('PHOTO_0003.jpg')) == ['Année/2018', 'Année/2019/Noël', 'Garder', 'Vieux']
        assert await pg.locator('#libdlg .libpick').count() == 0, 'selection ends after the move'
        keys = await pg.evaluate("Object.keys(__photoMeta.lib().tags).filter(k => !__photoMeta.lib().tags[k].del).sort()")
        assert '2018' not in keys and 'Année/2019/Noël' in keys, keys

        # ⋮ > Sélectionner plusieurs on Brouillon, add Vieux, delete
        await pg.click('#libdlg .node:has(.lbl:text-is("Brouillon")) .more')
        await pg.click('dialog.sheet[open] .sheetbtn:has-text("Sélectionner plusieurs")')
        assert await pg.is_checked(box('Brouillon'))
        await pg.check(box('Vieux'))
        answers.extend([True, True])  # delete, also in the open folder
        await pg.click('#libdlg .libpick button:has-text("Supprimer")')
        await pg.wait_for_selector('dialog.sheet[open] .sheethead:has-text("Enregistrer ces changements ?")')
        await pg.click('dialog.sheet[open] .sheetbtn.cancel')
        assert await pg.evaluate(tags_js('IMG_0001.heic')) == ['Année/2018']
        assert await pg.evaluate(tags_js('PHOTO_0003.jpg')) == ['Année/2018', 'Année/2019/Noël', 'Garder']
        assert not await pg.evaluate("Object.values(__photoMeta.lib().tags).some(e => e.rule && !e.rule.to)"), 'deletions not saved'

        # Annuler leaves the mode
        await pg.click('#libdlg .dock button[title="Sélectionner plusieurs mots-clés"]')
        await pg.check(box('Garder'))
        await pg.click('#libdlg .libpick button:has-text("Annuler")')
        assert await pg.locator('#libdlg .libpick').count() == 0 and await pg.locator('#libdlg .node .more').count() > 0
        await pg.screenshot(path='tests/output/tagmulti_done.png')
        assert not logs, logs
        await b.close()
    print('OK t_tagmulti')

asyncio.run(main())
