"""Motion photos: « Extraire la vidéo » (large view, panel for several) writes the video beside the photo with all its metadata, the photo
untouched; « Supprimer le mouvement » / « Garder » in the large view, then saved. Page (folder) and app (phone index).
Another photo to try (never committed): python3 tests/e2e/t_extract.py FILE (copied in tests/output/)."""
import asyncio, shutil, sys
from pathlib import Path
from playwright.async_api import async_playwright
BASE, S = 'http://localhost:8765/', '__photoMeta.state'
NAMES = ['fixtures/PHOTO_0003.jpg', 'fixtures/MOTION_0006.jpg', 'fixtures/PXL_0007.MP.jpg', 'fixtures/MOTION_0008.heic']
if len(sys.argv) > 1 and not sys.argv[1].startswith('http'): shutil.copy(sys.argv[1], 'tests/output/mine' + Path(sys.argv[1]).suffix); NAMES.append('output/mine' + Path(sys.argv[1]).suffix)
READ = "async (f, ext) => (await __photoMeta.et().call({ type: 'read', files: [{ key: 1, ext, file: f }] }))[0].meta"
SHOW = "n => { const P = __photoMeta, i = P.state.items.find(x => x.name === n); P.setView('grid'); P.state.selected.clear(); P.state.selected.add(i.id); P.state.anchor = i.id; P.setView('big'); }"
EDIT = "() => { const P = __photoMeta, l = P.state.items.filter(i => i.meta.motion); for (const it of l) { P.setEdit(it, 'title', 'Plage'); P.setEdit(it, 'author', ['Ann B']); P.setEdit(it, 'tags', ['Lieux/Mer']); P.setEdit(it, 'rating', 4); P.setEdit(it, 'gps', { lat: 38.9, lon: -77.03, alt: 12 }); P.setEdit(it, 'offset', '-05:00'); } P.afterEdit(l); }"

def held(m, n):
    print(n, {k: m.get(k) for k in ('XMP-dc:Title', 'XMP-dc:Creator', 'XMP-dc:Subject', 'Keys:CreationDate', 'QuickTime:CreateDate', 'Keys:Make', 'Keys:Model')})
    assert 'Plage' in str(m) and 'Ann B' in str(m) and 'Mer' in str(m) and '-05:00' in m['Keys:CreationDate'] and '38.9' in str(m), m

async def page_mode(b):
    for w in (384, 1400):
        pg = await b.new_page(viewport={'width': w, 'height': 830}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(BASE + 'Photos-metadonnees.html'); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async (names) => { const root = await navigator.storage.getDirectory(); try { await root.removeEntry('extr', { recursive: true }); } catch {}
            const d = window.__d = await root.getDirectoryHandle('extr', { create: true });
            for (const n of names) { const w = await (await d.getFileHandle(n.split('/').pop(), { create: true })).createWritable(); await w.write(await (await fetch(n)).arrayBuffer()); await w.close(); } await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function(f"{S}.items.length === {len(NAMES)} && {S}.items.every(i => i.meta)", timeout=90000)
        await pg.evaluate(SHOW, 'PHOTO_0003.jpg'); assert await pg.is_hidden('.vacts [data-k=extract]') and await pg.is_hidden('.vacts [data-k=still]')
        await pg.evaluate(EDIT); sums = "async () => { const o = {}; for (const i of __photoMeta.state.items) o[i.name] = (await i.fileHandle.getFile()).size; return o; }"; was = await pg.evaluate(sums)
        for n in [x.split('/')[-1] for x in NAMES[1:]]:
            await pg.evaluate(SHOW, n); await pg.wait_for_selector('.vacts [data-k=extract]', state='visible'); await pg.wait_for_timeout(300)
            box = await pg.evaluate("[...document.querySelectorAll('.vacts button')].map(b => b.getBoundingClientRect()).map(r => [r.left, r.right, r.top, r.width, r.height])"); assert all(x[0] >= 0 and x[1] <= w and x[2] == box[0][2] and abs(x[3] - x[4]) < 1 and x[3] >= 38 for x in box), box
            await pg.screenshot(path=f'tests/output/extract_{w}.png'); k = await pg.evaluate(f"{S}.items.length"); await pg.click('.vacts [data-k=extract]')
            await pg.wait_for_function(f"!{S}.saving && {S}.items.length === {k + 1} && {S}.items.at(-1).meta", timeout=60000)
            name, ext = await pg.evaluate(f"[{S}.items.at(-1).name, {S}.items.at(-1).ext]"); assert name.rsplit('.', 1)[0] == n.rsplit('.', 1)[0], name
            held(await pg.evaluate(f"async () => ({READ})(await (await __d.getFileHandle('{name}')).getFile(), '{ext}')"), name)
            if 'mine' in name: await save(pg, name)
        now = await pg.evaluate(sums); assert all(now[k] == v for k, v in was.items())
        # Remove, keep, remove, save
        await pg.evaluate(SHOW, NAMES[-1].split('/')[-1]); b1 = '.vacts [data-k=still]'; mo = f"{S}.items.find(i => i.name === '{NAMES[-1].split('/')[-1]}')"
        await pg.click(b1); assert await pg.evaluate(f"{mo}.edits.motion") is False and await pg.get_attribute(b1, 'title') == 'Garder le mouvement'
        await pg.click(b1); assert await pg.evaluate(f"!('motion' in {mo}.edits)")
        await pg.click(b1); await pg.screenshot(path=f'tests/output/extract_off_{w}.png'); await pg.uncheck('#opt-backup') if await pg.locator('#opt-backup').is_checked() else None
        await pg.evaluate("void __photoMeta.saveAll()"); await pg.wait_for_function(f"!{S}.saving && {mo}.meta && {mo}.meta.motion === false && {mo}.meta.title === 'Plage'", timeout=90000)
        assert await pg.is_hidden('.vacts [data-k=motion]') and await pg.is_hidden(b1) and (await pg.evaluate(sums))[NAMES[-1].split('/')[-1]] < was[NAMES[-1].split('/')[-1]]
        if 'mine' in NAMES[-1]: await save(pg, NAMES[-1].split('/')[-1])
        # Several, from the panel; a name taken gets _1
        await pg.evaluate(f"(() => {{ const P = __photoMeta; P.setView('grid'); P.state.selected.clear(); for (const i of P.state.items) if (i.meta.motion) P.state.selected.add(i.id); P.setMobileTab && P.setMobileTab(true); P.renderPanel(); }})()"); k = await pg.evaluate(f"{S}.items.length")
        await pg.click('#btn-extract'); await pg.wait_for_function(f"!{S}.saving && {S}.items.length === {k + len(NAMES) - 2}", timeout=60000); assert await pg.evaluate(f"{S}.items.some(i => i.name === 'MOTION_0006_1.mp4')")
        assert not errs, errs; await pg.close()

async def save(pg, name):
    import base64
    d = await pg.evaluate("async (n) => { const b = new Uint8Array(await (await (await __d.getFileHandle(n)).getFile()).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); }", name)
    Path('tests/output/out_' + name).write_bytes(base64.b64decode(d))

PRE = """(() => { const x = new XMLHttpRequest(); x.open('GET', 'fixtures/MOTION_0006.jpg', false); x.overrideMimeType('text/plain; charset=x-user-defined'); x.send();
  const t = x.responseText, d = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) d[i] = t.charCodeAt(i) & 255;
  const F = window.__mockFs; F.set('Photos', { dir: true }); F.set('Photos/MOTION_0006.jpg', { data: d, mtime: 1766000000000 });
  window.__mockIndex = { rows: [[1, 'mock:Photos/MOTION_0006.jpg', 'Photos/', 'MOTION_0006.jpg', 'image/jpeg', d.length, 1766000000, 0, 0, 0, 0, 1, { 'File:FileType': 'JPEG', 'ExifIFD:DateTimeOriginal': '2026:12:01 10:20:30', 'XMP-GCamera:MotionPhoto': 1 }]], gone: [], excl: [], seq: 1 };
  window.__mockMedia = true; window.__mockAll = true; })();"""
async def app_mode(b):
    ctx = await b.new_context(viewport={'width': 384, 'height': 830}, has_touch=True, is_mobile=True, user_agent='Mozilla/5.0 (Linux; Android 16; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36 PhotosMetaApk/1.0.0')
    await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=PRE)
    pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(BASE + 'apk.html'); await pg.wait_for_function(f"{S}.phone && {S}.items.length === 1", timeout=60000); await pg.wait_for_timeout(800)
    # changes of the photo not saved yet go in the video too; the rest comes from the file itself, not from the index
    await pg.evaluate("(() => { const P = __photoMeta, it = P.state.items[0]; P.setEdit(it, 'title', 'Plage'); P.setEdit(it, 'date', '2026:07:14 10:00:00'); P.setEdit(it, 'author', ['Ann B']); P.setEdit(it, 'tags', ['Lieux/Mer']); P.afterEdit([it]); })()")
    await pg.evaluate(SHOW, 'MOTION_0006.jpg'); await pg.click('.vacts [data-k=extract]')
    await pg.wait_for_function(f"!{S}.saving && __mockFs.has('Photos/MOTION_0006.mp4') && {S}.items.length === 2", timeout=60000); await pg.wait_for_selector('.toast:has-text("extraite")'); await pg.screenshot(path='tests/output/extract_app.png')
    m = await pg.evaluate(f"async () => ({READ})(new File([__mockFs.get('Photos/MOTION_0006.mp4').data], 'a.mp4'), 'mp4')"); assert m['XMP-dc:Title'] == 'Plage' and 'Ann B' in str(m) and 'Mer' in str(m) and m['Keys:CreationDate'].startswith('2026:07:14 10:00:00'), m
    assert await pg.evaluate("document.body.classList.contains('big') && document.querySelector('.vname').textContent") == 'MOTION_0006.jpg'
    assert not errs, errs; await ctx.close()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        await page_mode(b); await app_mode(b); await b.close(); print('OK extract')
asyncio.run(main())
