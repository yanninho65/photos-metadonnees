"""Android app: photos shared from the Gallery are saved over their originals (no folder to choose).
The app asks Android once (writeAccess), writes the edited file to the photo's MediaStore address, renames it in its
folder when asked, copies the original to _originaux first with "Copie des originaux", and saves nothing if Android refuses.
A photo shared by an app that is not a file of the phone (no media address) still goes to the copies folder."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
PRE = """(() => { const load = (n) => { const x = new XMLHttpRequest(); x.open('GET', 'fixtures/' + n, false); x.overrideMimeType('text/plain; charset=x-user-defined'); x.send();
  const t = x.responseText, d = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) d[i] = t.charCodeAt(i) & 255; return d; };
  window.__mockFs.set('DCIM', { dir: true }); window.__mockFs.set('DCIM/Camera', { dir: true });
  for (const n of ['PHOTO_0003.jpg', 'IMG_0001.heic']) window.__mockFs.set('DCIM/Camera/' + n, { data: load(n), mtime: 1766000000000 });
  window.__mockMedia = true; window.__mockShared = ['DCIM/Camera/PHOTO_0003.jpg', 'DCIM/Camera/IMG_0001.heic']; })();"""

READ = """async (p) => { const d = __mockFs.get(p).data; const f = new File([d], p.split('/').pop());
  const res = await __photoMeta.et().call({ type: 'read', files: [{ key: 1, ext: p.split('.').pop().toLowerCase(), file: f }] });
  return res[0].meta['XMP-dc:Title'] || ''; }"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, user_agent='Mozilla/5.0 (Linux; Android 16; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36 PhotosMetaApk/1.0.0')
        await ctx.add_init_script(path='tests/e2e/mock_native.js')
        await ctx.add_init_script(script=PRE)
        await ctx.route('https://*.tile.openstreetmap.org/**', lambda r: r.abort())
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await pg.goto(URL)
        await pg.wait_for_function("__photoMeta.state.items.length === 2 && __photoMeta.state.items.every(i => i.meta)", timeout=90000)
        assert await pg.evaluate("__photoMeta.state.items.every(i => i.src && i.src.media)")
        assert await pg.evaluate("document.querySelector('#btn-dest').classList.contains('inplace')"), 'copies folder button still shown'
        assert not await pg.locator('#btn-dest').is_visible()

        # 1. Android refuses: nothing written, edits kept
        await pg.evaluate("window.__mockWriteOk = false")
        await pg.evaluate("() => { const {state,setEdit,afterEdit}=__photoMeta; for (const it of state.items) setEdit(it,'title','Sur place'); afterEdit(state.items); }")
        await pg.evaluate("__photoMeta.saveAll()"); await pg.wait_for_timeout(1500)
        assert await pg.evaluate(READ, 'DCIM/Camera/PHOTO_0003.jpg') != 'Sur place'
        assert await pg.evaluate("__photoMeta.state.items.every(i => Object.keys(i.edits).length)"), 'edits lost after refusal'

        # Thousands of photos: the setting for all files is proposed once, « Continuer sans » leaves the question to Android
        n = await pg.evaluate("window.__mockWriteAsked"); await pg.evaluate("window.__mockWriteOk = true; window.__mockAll = false; void __photoMeta.askWrite(Array(2001).fill('mock:x')).then(r => { window.__r = r; })")
        await pg.wait_for_selector('dialog[open]:has-text("Accès à tous les fichiers")'); assert '2 fois' in await pg.inner_text('dialog[open]'); await pg.screenshot(path='tests/output/inplace_many.png')
        await pg.click('dialog[open] .sheetbtn:has-text("Continuer sans")'); await pg.wait_for_function('window.__r === true'); assert await pg.evaluate("window.__mockWriteAsked") == n + 1
        await pg.evaluate(f"window.__mockWriteAsked = {n}")

        # 2. Allowed, with backup and a rename of the JPEG: written over the originals, no folder picker
        await pg.evaluate("window.__mockWriteOk = true")
        await pg.evaluate("document.querySelector('#opt-backup').checked = true")
        await pg.evaluate("() => { const it = __photoMeta.state.items.find(i => i.ext === 'jpg'); it.rename = 'Vacances'; __photoMeta.afterEdit([it]); }")
        # with all-files access Android asks nothing: the page does (cancelled, then accepted)
        await pg.evaluate("window.__mockAll = true; void __photoMeta.saveAll()")
        await pg.wait_for_selector('dialog[open]:has-text("Enregistrer les modifications ?")'); await pg.screenshot(path='tests/output/inplace_confirm.png')
        await pg.click('dialog[open] .sheetbtn.cancel'); await pg.wait_for_timeout(300)
        assert await pg.evaluate("window.__mockWriteAsked") == 1 and not await pg.evaluate("__photoMeta.state.saving")
        assert await pg.evaluate("__photoMeta.state.items.every(i => Object.keys(i.edits).length)"), 'edits lost after cancel'
        await pg.evaluate("void __photoMeta.saveAll()"); await pg.click('dialog[open] .sheetbtn:has-text("Enregistrer")')
        await pg.wait_for_function("!__photoMeta.state.saving && !__photoMeta.state.items.some(i => Object.keys(i.edits).length)", timeout=60000)
        await pg.wait_for_timeout(1500)
        log = await pg.evaluate("__mockLog")
        assert not any(l.startswith('pickDir') for l in log), 'folder picker opened'
        assert await pg.evaluate("window.__mockWriteAsked") == 2
        heic = await pg.evaluate(READ, 'DCIM/Camera/IMG_0001.heic')
        print('heic title:', heic); assert heic == 'Sur place'
        files = await pg.evaluate("[...__mockFs.keys()]")
        print(files)
        assert 'DCIM/Camera/_originaux/IMG_0001.heic' in files and 'DCIM/Camera/_originaux/PHOTO_0003.jpg' in files, 'backups missing'
        assert await pg.evaluate(READ, 'DCIM/Camera/_originaux/IMG_0001.heic') != 'Sur place', 'backup is not the original'
        renamed = await pg.evaluate("window.__mockRenamed")
        print('renamed:', renamed); assert renamed == 'DCIM/Camera/Vacances.jpg'
        assert await pg.evaluate(READ, 'DCIM/Camera/Vacances.jpg') == 'Sur place'
        toast = await pg.evaluate("[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')")
        print('toast:', toast)
        assert '2 photo' in toast, toast
        # Kept originals: found beside their photo (renamed too), compared, deleted to the phone's trash
        await pg.evaluate("void __photoMeta.openCheck()"); O = '#checkdlg [data-k="orig"]'; await pg.wait_for_selector(O)
        t = await pg.inner_text(O); print(t); assert 'Vacances.jpg' in t and 'IMG_0001.heic' in t and '_originaux/PHOTO_0003.jpg' in t
        await pg.click(O + ' button[data-k="compare"]'); await pg.wait_for_selector('#origdlg .duptable', timeout=60000); await pg.wait_for_timeout(800)
        t = await pg.inner_text('#origdlg'); print(t[:1200]); assert '1 / 2' in t and 'Sur place' in t and 'identique dans les deux' in t; await pg.screenshot(path='tests/output/orig_phone.png')
        assert await pg.evaluate("(() => { const d = document.querySelector('#origdlg'); return d.scrollWidth <= d.clientWidth + 1; })()"), 'overflow'
        for left in (1, 0):
            await pg.click('#origdlg button[data-k="del"]'); await pg.click('dialog.ask[open] .sheetbtn:not(.cancel)')
            await pg.wait_for_function("(n) => __mockFs && [...__mockFs.keys()].filter(k => k.includes('_originaux/')).length === n", arg=left); await pg.wait_for_timeout(800)
        assert not await pg.locator('#origdlg').count() and not await pg.locator(O).count()
        assert await pg.evaluate("__mockFs.has('DCIM/Camera/Vacances.jpg') && __mockFs.has('DCIM/Camera/IMG_0001.heic') && __photoMeta.state.items.length === 2")
        assert not errs, errs
        print('t_apk_inplace OK')
        await b.close()

asyncio.run(main())
