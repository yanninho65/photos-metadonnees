"""Keyword picker (« Choisir dans la liste… », L key): tree of known keywords with check boxes (ticked / mixed / not),
search, fold / unfold, create from the search, staged ticks applied together; cancel and close without applying;
then save and read the files back with ExifTool."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg']

def sec(title):
    return f'#panel section:has(h3:text-is("{title}"))'

def box(path):
    return f'#tagpickdlg label.lbl[title="{path}"] input'

async def state(pg, path):
    return await pg.eval_on_selector(box(path), "b => b.indeterminate ? 'mixed' : b.checked ? 'on' : 'off'")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 1000})
        logs = []
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.clear()")
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('tagpick', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('tagpick', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            window.__dir = d; await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('3 photos')", timeout=90000)
        orig = await pg.evaluate("Object.fromEntries(__photoMeta.state.items.map(i => [i.name, i.meta.tags || []]))")

        # First photo gets « Animaux/Chat »; the library knows « Lieux/France/Paris » and « Lieux/Italie/Rome »
        await pg.click('.card >> nth=0')
        await pg.fill(f'{sec("Mots-clés")} textarea', 'Animaux/Chat; Lieux/France/Paris; Lieux/Italie/Rome')
        await pg.press(f'{sec("Mots-clés")} textarea', 'Enter')
        await pg.click(f'{sec("Mots-clés")} .chip:has-text("Paris") .x')
        await pg.click(f'{sec("Mots-clés")} .chip:has-text("Rome") .x')

        # Select the three photos, open the picker from the button
        await pg.keyboard.press('Control+a')
        assert await pg.evaluate('__photoMeta.state.selected.size') == 3
        await pg.click(f'{sec("Mots-clés")} .pickbtn')
        await pg.wait_for_selector('#tagpickdlg[open]')
        # The selection's keywords are unfolded; « Chat » is on 1 photo of 3: mixed, with 1/3
        assert await state(pg, 'Animaux/Chat') == 'mixed'
        assert '1/3' in await pg.inner_text('#tagpickdlg label.lbl[title="Animaux/Chat"]')
        # Lieux is folded: Paris not shown until unfolded
        assert await pg.locator(box('Lieux/France/Paris')).count() == 0
        await pg.click('#tagpickdlg button[title="Tout déplier"]')
        assert await state(pg, 'Lieux/France/Paris') == 'off'
        await pg.click('#tagpickdlg button[title="Tout replier"]')
        assert await pg.locator(box('Lieux/France/Paris')).count() == 0
        # Unfold one level with its chevron
        await pg.click('#tagpickdlg li:has(> .node label[title="Lieux"]) > .node .tw')
        assert await pg.locator(box('Lieux/France')).count() == 1
        assert await pg.locator(box('Lieux/France/Paris')).count() == 0

        # Search finds it in a folded branch
        await pg.fill('#tagpickdlg input[type=search]', 'par')
        assert await pg.locator(box('Lieux/France/Paris')).count() == 1
        assert await pg.locator(box('Lieux/Italie/Rome')).count() == 0
        await pg.click(f'#tagpickdlg label.lbl[title="Lieux/France/Paris"]')
        assert await state(pg, 'Lieux/France/Paris') == 'on'
        # Mixed cycles: on, off, mixed, on (« Tout replier » folded Animaux: found by the search)
        await pg.fill('#tagpickdlg input[type=search]', 'chat')
        for want in ['on', 'off', 'mixed', 'on']:
            await pg.click(box('Animaux/Chat'))
            assert await state(pg, 'Animaux/Chat') == want, want
        # Searched and not found: Enter turns it into the keyword to add, under the one touched last unless put back at the root
        await pg.fill('#tagpickdlg input[type=search]', 'Fêtes / Noël')
        await pg.press('#tagpickdlg input[type=search]', 'Enter')
        assert await pg.inner_text('#tagpickdlg .picksum') == 'Animaux/Chat/Fêtes/Noël', await pg.inner_text('#tagpickdlg .picksum')
        await pg.click('#tagpickdlg [data-k=at]'); assert await pg.inner_text('#tagpickdlg .picksum') == 'Fêtes/Noël'
        await pg.press('#tagpickdlg input[type=search]', 'Enter')
        assert await state(pg, 'Fêtes/Noël') == 'on'
        assert await pg.input_value('#tagpickdlg input[type=search]') == ''
        # An existing keyword (case ignored) is not made twice
        await pg.click('#tagpickdlg [data-k=add]'); await pg.fill('#tagpickdlg input[type=search]', 'lieux/france/paris'); await pg.press('#tagpickdlg input[type=search]', 'Enter')
        # Under the keyword touched: the touch only says where, its own tick does not change
        await pg.click(box('Lieux/France')); assert await state(pg, 'Lieux/France') == 'on'
        await pg.click('#tagpickdlg [data-k=add]'); await pg.fill('#tagpickdlg input[type=search]', 'Nantes'); assert await pg.inner_text('#tagpickdlg .picksum') == 'Lieux/France/Nantes'
        await pg.screenshot(path='tests/output/tagpick_add.png'); await pg.click('#tagpickdlg [data-k=make]')
        assert await state(pg, 'Lieux/France/Nantes') == 'on' and await state(pg, 'Lieux/France') == 'off'
        await pg.click(box('Lieux/France/Nantes'))
        assert '3 à ajouter' in await pg.inner_text('#tagpickdlg .picksum')
        # Nothing applied yet
        assert await pg.evaluate("__photoMeta.state.items[1].edits.tags === undefined")
        await pg.screenshot(path='tests/output/tagpick.png')
        await pg.click('#tagpickdlg button:has-text("Appliquer")')
        await pg.wait_for_selector('#tagpickdlg', state='detached')
        tags = await pg.evaluate("Object.fromEntries(__photoMeta.state.items.map(i => [i.name, i.edits.tags]))")
        for n in NAMES:
            for t in ['Animaux/Chat', 'Lieux/France/Paris', 'Fêtes/Noël']:
                assert t in tags[n], (n, tags[n])
            assert set(tags[n]) == set(orig[n]) | {'Animaux/Chat', 'Lieux/France/Paris', 'Fêtes/Noël'}, (n, tags[n], orig[n])
        assert await pg.evaluate("(() => { const e = __photoMeta.lib().tags['Fêtes/Noël']; return !!e && !e.del; })()")

        # L key: untick Paris on every photo, then « Annuler » keeps everything
        await pg.click('#grid')  # focus out of fields
        await pg.keyboard.press('l')
        await pg.wait_for_selector('#tagpickdlg[open]')
        assert await state(pg, 'Lieux/France/Paris') == 'on'   # unfolded: on every photo
        await pg.click(box('Lieux/France/Paris'))
        assert '1 à retirer' in await pg.inner_text('#tagpickdlg .picksum')
        await pg.click('#tagpickdlg button:has-text("Annuler")')
        await pg.wait_for_selector('#tagpickdlg', state='detached')
        assert await pg.evaluate("__photoMeta.state.items.every(i => i.edits.tags.includes('Lieux/France/Paris'))")
        # Untick again and close with Escape: asked to apply, accepted
        await pg.keyboard.press('l')
        await pg.wait_for_selector('#tagpickdlg[open]')
        await pg.click(box('Lieux/France/Paris'))
        await pg.click('#tagpickdlg .sheethead')
        await pg.keyboard.press('Escape')
        await pg.click('dialog.ask .sheetbtn:has-text("Appliquer")'); await pg.wait_for_selector('dialog.ask', state='detached')
        assert await pg.evaluate("__photoMeta.state.items.every(i => !i.edits.tags.includes('Lieux/France/Paris'))")

        # Phone layout
        await pg.set_viewport_size({'width': 400, 'height': 860})
        await pg.keyboard.press('l')
        await pg.wait_for_selector('#tagpickdlg[open]')
        w = await pg.eval_on_selector('#tagpickdlg', 'd => d.getBoundingClientRect().width')
        assert w >= 398, w
        await pg.screenshot(path='tests/output/tagpick_phone.png')
        await pg.click('#tagpickdlg button:has-text("Annuler")')
        await pg.set_viewport_size({'width': 1400, 'height': 1000})

        # Save and read back
        await pg.click('#btn-save')
        await pg.wait_for_function("!__photoMeta.state.saving && document.querySelector('#status').textContent.includes('3 photos')", timeout=120000)
        raw = await pg.evaluate("""async () => {
            const files = [];
            for await (const [n, h] of window.__dir.entries()) if (h.kind === 'file')
              files.push({ key: n, ext: n.split('.').pop().toLowerCase(), file: await h.getFile() });
            const res = await __photoMeta.et().call({ type: 'read', files });
            return Object.fromEntries(res.map(r => [r.key, r.meta || {}])); }""")
        for n in NAMES:
            tl = raw[n].get('XMP-digiKam:TagsList', [])
            tl = tl if isinstance(tl, list) else [tl]
            assert 'Animaux/Chat' in tl and 'Fêtes/Noël' in tl and 'Lieux/France/Paris' not in tl, (n, tl)
        assert not logs, logs
        print('t_tagpick OK')
        await b.close()

asyncio.run(main())
