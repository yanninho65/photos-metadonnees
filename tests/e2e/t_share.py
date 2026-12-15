"""Online version: photos shared from another app (Android Share menu → Web Share Target).
Submits a multipart form to ./partage the way Android does, checks that the service worker hands the
photos to the page, edits them, saves the copies into a destination folder (OPFS stands in for the
folder picker), replaces a file of the same name, and reuses the remembered folder on a second share.
Needs the site laid out as on GitHub Pages plus the fixtures, e.g.:
  mkdir -p /tmp/site && cp dist/Photos-metadonnees.html /tmp/site/index.html && cp web/* /tmp/site/
  cp -r tests/fixtures /tmp/site/ && (cd /tmp/site && python3 -m http.server 8766 &) ; python3 tests/e2e/t_share.py"""
import asyncio, sys, tempfile
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8766/'
TITLE = 'Partagé depuis la Galerie'

SHARE = """async (names) => {
    const dt = new DataTransfer();
    for (const n of names) {
        const blob = await (await fetch('fixtures/' + n)).blob();
        dt.items.add(new File([blob], n, { type: n.endsWith('.jpg') ? 'image/jpeg' : 'image/heic' }));
    }
    const f = document.createElement('form');
    f.method = 'POST'; f.enctype = 'multipart/form-data'; f.action = 'partage';
    const inp = document.createElement('input'); inp.type = 'file'; inp.name = 'photos'; inp.multiple = true;
    inp.files = dt.files; f.append(inp); document.body.append(f); f.submit();
}"""

async def main():
    async with async_playwright() as p:
        ctx = await p.chromium.launch_persistent_context(tempfile.mkdtemp(), executable_path='/usr/bin/google-chrome',
                                                         args=['--no-sandbox'], viewport={'width': 412, 'height': 900})
        pg = await ctx.new_page()
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        dialogs = []
        async def on_dialog(d): dialogs.append(d.message); await d.accept()
        pg.on('dialog', on_dialog)
        await pg.goto(URL)
        await pg.wait_for_function("navigator.serviceWorker.ready.then(() => true)", timeout=60000)
        await pg.reload(); await pg.wait_for_function('window.__photoMeta && !!navigator.serviceWorker.controller')
        cdp = await ctx.new_cdp_session(pg)
        man = await cdp.send('Page.getAppManifest')
        assert man.get('errors') == [], man.get('errors')
        assert '"share_target"' in man['data']

        # Destination folder: an OPFS folder that already holds PHOTO_0003.jpg (as DCIM/Camera would).
        await pg.evaluate("""async () => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('copies', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('copies', { create: true });
            const fh = await d.getFileHandle('PHOTO_0003.jpg', { create: true });
            const w = await fh.createWritable(); await w.write(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer()); await w.close();
        }""")

        # 1. Share two photos
        async with pg.expect_navigation():
            await pg.evaluate(SHARE, ['IMG_0001.heic', 'PHOTO_0003.jpg'])
        await pg.wait_for_function('window.__photoMeta')
        assert '?partage' not in pg.url, pg.url
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('2 photos')", timeout=90000)
        assert await pg.text_content('#folder-name') == 'Photos partagées (2)'
        assert await pg.is_visible('#btn-dest') and not await pg.is_visible('#opt-backup')
        await pg.evaluate("""() => { window.__picks = 0; window.showDirectoryPicker = async () => {
            window.__picks++; return (await navigator.storage.getDirectory()).getDirectoryHandle('copies'); }; }""")
        await pg.click('#btn-more')                       # phone: "Tout sélectionner" is in the Plus menu
        await pg.click('#moredlg [data-act=all]')
        await pg.click('#tab-edit')
        sel = '#panel section:has(h3:text-is("Titre et légende")) input[type=text]'
        await pg.fill(sel, TITLE); await pg.press(sel, 'Tab')
        await pg.click('#btn-save')
        await pg.wait_for_function("!__photoMeta.state.saving && !__photoMeta.state.items.some(i => Object.keys(i.edits).length)", timeout=120000)
        await pg.wait_for_timeout(500)
        assert await pg.evaluate('window.__picks') == 1, await pg.evaluate('window.__picks')
        assert any('existent déjà' in d for d in dialogs), dialogs
        assert await pg.text_content('#btn-dest') == 'Copies dans : copies'

        async def read_dest():
            return await pg.evaluate("""async () => {
                const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('copies');
                const files = [];
                for await (const [n, h] of d.entries()) files.push({ key: n, ext: n.split('.').pop().toLowerCase(), file: await h.getFile() });
                const res = await __photoMeta.et().call({ type: 'read', files });
                return Object.fromEntries(res.map(r => [r.key, (r.meta || {})['XMP-dc:Title'] || null])); }""")
        got = await read_dest()
        assert got == {'PHOTO_0003.jpg': TITLE, 'IMG_0001.heic': TITLE}, got

        # 2. Second share: the folder is remembered (no picker), "Annuler" keeps both files.
        async with pg.expect_navigation():
            await pg.evaluate(SHARE, ['IMG_0001.heic'])
        await pg.wait_for_function("window.__photoMeta && document.querySelector('#status').textContent.includes('1 photo')", timeout=90000)
        await pg.evaluate("() => { window.showDirectoryPicker = async () => { throw new Error('picker should not open'); }; }")
        pg.remove_listener('dialog', on_dialog)
        async def dismiss(d): dialogs.append(d.message); await d.dismiss()
        pg.on('dialog', dismiss)
        await pg.click('#tab-edit')   # the only photo is already selected
        await pg.fill(sel, 'Deuxième'); await pg.press(sel, 'Tab')
        await pg.click('#btn-save')
        await pg.wait_for_function("!__photoMeta.state.saving && !__photoMeta.state.items.some(i => Object.keys(i.edits).length)", timeout=120000)
        await pg.wait_for_timeout(500)
        got = await read_dest()
        assert got == {'PHOTO_0003.jpg': TITLE, 'IMG_0001.heic': TITLE, 'IMG_0001_1.heic': 'Deuxième'}, got
        assert not errs, errs
        print('OK share target (service worker hand-off, edit, save copies, replace / keep both, remembered folder)')
        await ctx.close()
asyncio.run(main())
