"""« Doublons »: search by date or by folder, levels, groups, comparison (delete, ignore, take data over), undo of a deletion on a
computer, phone's trash in the app. Usage: python3 tests/e2e/t_dups.py [page] [apk page]"""
import asyncio, base64, io, json, os, sys
import numpy as np
from PIL import Image
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
APK = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)

def scene(seed, w=1200, h=900, shift=0):
    r = np.random.default_rng(seed); y, x = np.mgrid[0:h, 0:w].astype(np.float32); im = np.full((h, w, 3), 90, np.float32)
    for _ in range(14):
        cx, cy, s, c = r.random() * w - shift, r.random() * h, 60 + r.random() * 200, r.random(3) * 255
        k = np.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (s * s))[..., None]; im += (c - im) * k
    return Image.fromarray(im.clip(0, 255).astype(np.uint8))
def jpg(im, date, q=90, desc=None):
    e = Image.Exif(); e.get_ifd(0x8769)[0x9003] = date
    if desc: e[0x010E] = desc
    b = io.BytesIO(); im.save(b, 'JPEG', quality=q, exif=e.tobytes()); return b.getvalue()
A, B = scene(1), scene(2, 900, 1200)
FILES = {
    'Ete/A.jpg': jpg(A, '2026:07:01 10:00:00'),
    'Ete/A copie.jpg': jpg(A, '2026:07:01 10:00:00', desc='Une belle legende'),      # same picture, other metadata
    'WhatsApp/IMG-WA1.jpg': jpg(A.resize((600, 450)), '2026:07:02 09:00:00', 50),    # reduced
    'Ete/A2.jpg': jpg(scene(1, shift=75), '2026:07:01 10:00:02'),                    # burst
    'Hiver/B.jpg': jpg(B, '2026:12:01 10:00:00'), 'Hiver/B2.jpg': jpg(B, '2026:12:01 10:00:00', 60),
    'Hiver/C.jpg': jpg(scene(3), '2026:12:05 10:00:00')}
B64 = {k: base64.b64encode(v).decode() for k, v in FILES.items()}
LOAD = """async (files) => { const root = await navigator.storage.getDirectory(); try { await root.removeEntry('dups', { recursive: true }); } catch {}
  const d = await root.getDirectoryHandle('dups', { create: true });
  for (const [p, b] of Object.entries(files)) { const [dir, n] = p.split('/'), s = await d.getDirectoryHandle(dir, { create: true });
    const w = await (await s.getFileHandle(n, { create: true })).createWritable(); await w.write(Uint8Array.from(atob(b), c => c.charCodeAt(0))); await w.close(); }
  window.__dir = d; __photoMeta.state.recursive = true; await __photoMeta.loadFolder(d); }"""
GROUPS = "() => __photoMeta.dup.groups.map(g => g.items.map(i => i.name))"
M = '__photoMeta'

async def open_(pg):
    await pg.click('#btn-view'); await pg.click('#btn-tools'); await pg.click('#toolsdlg [data-k="dups"]'); await pg.wait_for_selector('#dupdlg[open] #btn-dupgo')
async def go(pg):
    await pg.click('#btn-dupgo'); await pg.wait_for_function(f'!{M}.dup.run && {M}.dup.pairs', timeout=60000)
async def level(pg, k): await pg.click(f'#dupdlg #duplevel button[data-level="{k}"]')
fits = "() => { const d = [...document.querySelectorAll('dialog[open]')].pop(), W = innerWidth; return [...d.querySelectorAll('button, .ufpic, .seg')].filter(b => { const r = b.getBoundingClientRect(); return r.width && (r.left < -.5 || r.right > W + .5); }).map(b => b.textContent || b.className) }"

async def computer(b):
    ctx = await b.new_context(viewport={'width': 1400, 'height': 950}); pg = await ctx.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(LOAD, B64)
    assert await pg.evaluate(f'{M}.state.items.length') == 7
    await open_(pg); await pg.screenshot(path='tests/output/dups_ask.png')
    # every date, levels
    await go(pg); await level(pg, 'same')
    assert await pg.evaluate(GROUPS) == [['A copie.jpg', 'A.jpg']], await pg.evaluate(GROUPS)
    await level(pg, 'near'); g = await pg.evaluate(GROUPS)
    assert g == [['B.jpg', 'B2.jpg'], ['A copie.jpg', 'A.jpg', 'IMG-WA1.jpg']], g
    await level(pg, 'wide'); g = await pg.evaluate(GROUPS); assert sorted(g[1]) == ['A copie.jpg', 'A.jpg', 'A2.jpg', 'IMG-WA1.jpg'], g
    await pg.wait_for_timeout(300); await pg.screenshot(path='tests/output/dups_list.png')
    # by date
    await pg.click('#dupdlg [data-k="back"]')
    await pg.fill('#dupdlg input[data-k="from"]', '2026-12-01'); await pg.dispatch_event('#dupdlg input[data-k="from"]', 'change')
    assert '(3 photos)' in await pg.inner_text('#btn-dupgo'); await go(pg); assert await pg.evaluate(GROUPS) == [['B.jpg', 'B2.jpg']]
    # by folder: tree with search
    await pg.click('#dupdlg [data-k="back"]'); await pg.click('#dupby button[data-by="folder"]')
    await pg.fill('#dupdlg input[type=search]', 'ete'); await pg.screenshot(path='tests/output/dups_folder.png')
    assert await pg.locator('#dupdlg .picktree .node').count() == 1
    await pg.click('#dupdlg .picktree label[data-p="Ete"] input'); await pg.click('#dupdlg .fchip:has-text("Tous les dossiers")'); await pg.fill('#dupdlg input[type=search]', '')
    await pg.click('#dupdlg .picktree label[data-p="Ete"] input'); await pg.click('#dupdlg .picktree label[data-p="WhatsApp"] input')
    assert '(4 photos)' in await pg.inner_text('#btn-dupgo'); await go(pg)
    # comparison: ignore, then the pair is not proposed again
    await level(pg, 'near'); await pg.click('#dupdlg .card:has-text("IMG-WA1")'); await pg.wait_for_selector('#dupviewdlg[open]')
    await pg.wait_for_function("document.querySelectorAll('#dupviewdlg .ufpic img[src^=blob]').length === 2"); await pg.wait_for_timeout(300)
    await pg.screenshot(path='tests/output/dups_view.png'); assert await pg.evaluate(fits) == []
    # zoomed together
    box = await pg.locator('#dupviewdlg .ufpic').first.bounding_box(); await pg.mouse.move(box['x'] + 60, box['y'] + 60); await pg.mouse.wheel(0, -400)
    t = await pg.evaluate("[...document.querySelectorAll('#dupviewdlg .zin')].map(z => z.style.transform)"); assert t[0] and t[0] == t[1], t
    assert 'Dimensions' not in await pg.inner_text('#dupviewdlg') and 'WhatsApp' in await pg.inner_text('.duptable')
    # large: tap on the picture or button; the other photo at the same zoom; Escape closes that view only
    await pg.wait_for_timeout(300); await pg.click('#dupviewdlg .ufpic >> nth=0', position={'x': 80, 'y': 80}); await pg.wait_for_selector('#dupbigdlg[open]'); await pg.wait_for_timeout(300)
    assert await pg.evaluate(fits) == []; await pg.screenshot(path='tests/output/dups_big.png'); await pg.mouse.move(400, 300); await pg.mouse.wheel(0, -500)
    z = "document.querySelector('#dupbigdlg .zin').style.transform"; t = await pg.evaluate(z); assert 'scale' in t
    await pg.keyboard.press('ArrowRight'); assert await pg.evaluate(z) == t and 'IMG-WA1' in await pg.inner_text('#dupbigdlg .bigname'); assert await pg.locator('#dupbigdlg .bigpic.off').count() == 1
    await pg.keyboard.press('Escape'); await pg.wait_for_function("!document.querySelector('#dupbigdlg')"); assert await pg.locator('#dupviewdlg').count() == 1
    await pg.click('#dupviewdlg [data-k="off"]')
    assert await pg.evaluate(GROUPS) == [['A copie.jpg', 'A.jpg']]
    # data taken over, deletion, undo
    await pg.click('#dupviewdlg [data-k="take-a"]'); assert await pg.evaluate(f"{M}.cur({M}.state.items.find(i => i.name === 'A.jpg'), 'desc')") == 'Une belle legende'
    await pg.click('#dupviewdlg .duppane:has-text("A.jpg") .danger >> nth=0'); await pg.click('dialog[open] .sheetbtn.danger')
    await pg.wait_for_function(f'{M}.state.items.length === 6'); await pg.wait_for_function("!document.querySelector('#dupviewdlg')")
    names = "async () => { const o = []; for await (const [d, h] of __dir.entries()) if (h.kind === 'directory') for await (const n of h.keys()) o.push(d + '/' + n); return o.sort(); }"
    assert len(await pg.evaluate(names)) == 6, await pg.evaluate(names)
    await pg.click('#dupdlg [data-k="undo"]'); await pg.click('dialog[open] .sheetbtn:has-text("Remettre")')
    await pg.wait_for_function(f'{M}.state.items.length === 7 && !{M}.dup.run && {M}.dup.groups.length === 1', timeout=60000)
    assert await pg.evaluate(names) == sorted(FILES)
    back = await pg.evaluate("async () => [...new Uint8Array(await (await (await (await __dir.getDirectoryHandle('Ete')).getFileHandle('A.jpg')).getFile()).arrayBuffer())]")
    back2 = await pg.evaluate("async () => [...new Uint8Array(await (await (await (await __dir.getDirectoryHandle('Ete')).getFileHandle('A copie.jpg')).getFile()).arrayBuffer())]")
    assert bytes(back) == FILES['Ete/A.jpg'] and bytes(back2) == FILES['Ete/A copie.jpg']
    # ignored pairs shown again; copies ticked and deleted, data of the deleted photo proposed
    await pg.click('#dupdlg [data-k="unhide"]'); assert len((await pg.evaluate(GROUPS))[0]) == 3
    await pg.click('#dupdlg .card:has-text("A copie.jpg") .chk'); assert not await pg.evaluate("document.querySelector('#dupviewdlg')")
    await pg.click('#dupdlg [data-k="del"]'); await pg.wait_for_selector('dialog[open]:has-text("absentes de la photo gardée")'); await pg.screenshot(path='tests/output/dups_data.png')
    await pg.click('dialog[open] .sheetbtn:has-text("Reprendre")'); await pg.wait_for_function(f'{M}.state.items.length === 6')
    await pg.wait_for_function(f"{M}.cur({M}.state.items.find(i => i.name === 'A.jpg'), 'desc') === 'Une belle legende'")
    # fields compared: chosen in Paramètres, remembered
    await pg.keyboard.press('Escape'); await pg.click('#btn-more'); await pg.click('[data-act="dupfields"]'); await pg.click('#dupfields [data-k="dims"]'); await pg.click('#dupfields [data-k="folder"]'); await pg.screenshot(path='tests/output/dups_fields.png'); await pg.click('#dupfieldsdlg .frow button')
    await open_(pg); await pg.click('#dupby button[data-by="date"]'); await pg.click('#dupdlg .fchip:has-text("Toutes les dates")'); await go(pg); await pg.click('#dupdlg .card:has-text("IMG-WA1")'); await pg.wait_for_selector('.duptable')
    t = await pg.inner_text('.duptable'); assert '600 × 450' in t and 'Dossier' not in t, t
    assert not errs, errs; await ctx.close()

async def phone(b):
    names = list(FILES); rows = []
    for i, n in enumerate(names):
        d, f = n.split('/'); w, h = Image.open(io.BytesIO(FILES[n])).size; date = Image.open(io.BytesIO(FILES[n])).getexif().get_ifd(0x8769)[0x9003]
        rows.append([i + 1, 'mock:DCIM/' + n, 'DCIM/' + d + '/', f, 'image/jpeg', len(FILES[n]), 1766000000 + i, 0, w, h, 0, i + 1, {'ExifIFD:DateTimeOriginal': date}])
    ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
    await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';')
    pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(APK); await pg.wait_for_function('window.__photoMeta')
    await pg.evaluate("(f) => { for (const [n, b] of Object.entries(f)) __mockFs.set('DCIM/' + n, { data: Uint8Array.from(atob(b), c => c.charCodeAt(0)), mtime: 1766000000000 }); }", B64)
    await pg.wait_for_function(f'{M}.state.items.length === 7')
    await open_(pg); assert await pg.evaluate(fits) == []; await pg.screenshot(path='tests/output/dups_p_ask.png')
    await pg.click('#dupby button[data-by="folder"]'); await pg.wait_for_timeout(200); assert await pg.evaluate(fits) == []; await pg.screenshot(path='tests/output/dups_p_folder.png')
    await go(pg); await level(pg, 'wide'); assert [len(g) for g in await pg.evaluate(GROUPS)] == [2, 4], await pg.evaluate(GROUPS)
    await pg.wait_for_timeout(400); assert await pg.evaluate(fits) == []; await pg.screenshot(path='tests/output/dups_p_list.png')
    await pg.click('#dupdlg .card:has-text("B2.jpg")'); await pg.wait_for_selector('#dupviewdlg[open]'); await pg.wait_for_timeout(500)
    assert await pg.evaluate(fits) == []; await pg.screenshot(path='tests/output/dups_p_view1.png')
    await pg.click('#dupviewdlg [data-k="next"]'); await pg.wait_for_timeout(500); await pg.screenshot(path="tests/output/dups_p_view2.png"); assert await pg.evaluate(fits) == [], await pg.evaluate(fits)
    await pg.tap('#dupviewdlg [data-k="big"] >> nth=0'); await pg.wait_for_selector('#dupbigdlg[open]'); await pg.wait_for_timeout(400); assert await pg.evaluate(fits) == []; await pg.screenshot(path='tests/output/dups_p_big.png')
    assert await pg.evaluate(f'{M}.back()'); await pg.wait_for_function("!document.querySelector('#dupbigdlg')")
    # trash refused, then accepted (Android asks); the next pair is shown
    await pg.click('#dupviewdlg [data-k="prev"]'); await pg.evaluate('window.__mockTrashOk = false'); await pg.click('#dupviewdlg .duppane:has-text("B2.jpg") .danger'); await pg.wait_for_timeout(300)
    assert await pg.evaluate(f'{M}.state.items.length') == 7
    await pg.evaluate('window.__mockTrashOk = true'); await pg.click('#dupviewdlg .duppane:has-text("B2.jpg") .danger'); await pg.wait_for_function(f'{M}.state.items.length === 6')
    assert await pg.locator('#dupviewdlg').count() == 1
    await pg.click('#dupviewdlg [data-k="offall"]'); await pg.wait_for_function("!document.querySelector('#dupviewdlg')"); assert await pg.evaluate(GROUPS) == []
    # Back closes the window; a second search reads the fingerprints kept
    assert await pg.evaluate(f'{M}.back()'); await pg.wait_for_function("!document.querySelector('#dupdlg')")
    n = await pg.evaluate("async () => { const db = await new Promise(r => { const q = indexedDB.open('photos-meta-dups'); q.onsuccess = () => r(q.result); }); return new Promise(r => { const q = db.transaction('fp').objectStore('fp').count(); q.onsuccess = () => r(q.result); }); }"); assert n == 7, n
    assert not errs, errs; await ctx.close()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        await computer(b); await phone(b); await b.close(); print('OK')
asyncio.run(main())
