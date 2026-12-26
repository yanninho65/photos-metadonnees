"""Camcorder videos (.mts): shown with a preview, not editable, converted to MP4 beside them (page: folder; app: phone index),
the .mts put in _originaux or left; found in « Vérifier »; nothing kept when the MP4 does not read back as written."""
import asyncio, sys
from playwright.async_api import async_playwright
BASE = 'http://localhost:8765/'
S = '__photoMeta.state'
READ = """async (f) => { const r = await __photoMeta.et().call({ type: 'read', files: [{ key: 1, ext: 'mp4', file: f }] }); return r[0].meta; }"""

async def page_mode(b):
    pg = await b.new_page(viewport={'width': 1400, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(BASE + 'Photos-metadonnees.html'); await pg.wait_for_function('window.__photoMeta')
    await pg.evaluate("""async () => { const root = await navigator.storage.getDirectory(); try { await root.removeEntry('cam', { recursive: true }); } catch {}
        const d = window.__d = await root.getDirectoryHandle('cam', { create: true });
        for (const n of ['CAM_0009.MTS', 'PHOTO_0003.jpg']) { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(await (await fetch('fixtures/' + n)).blob()); await w.close(); }
        await __photoMeta.loadFolder(d); }""")
    await pg.wait_for_function(f"{S}.items.length === 2 && {S}.items.every(i => i.meta)", timeout=90000)
    m = await pg.evaluate(f"{S}.items.find(i => i.ext === 'mts').meta"); print({k: m[k] for k in ('date', 'offset', 'camera', 'gps', 'width', 'duration')})
    assert m['date'] == '2022:12:17 11:16:52' and m['offset'] == '+01:00' and m['camera'] == 'Sony HDR-CX115E' and m['gps'] and m['video']
    await pg.wait_for_function("document.querySelectorAll('#grid .card img').length === 2", timeout=30000)
    await pg.click('.card:has-text("CAM_0009.MTS")'); await pg.wait_for_selector('#btn-convert')
    await pg.wait_for_function("(() => { const v = document.querySelector('#panel video'); return v && v.videoWidth === 1920 && v.duration > 3.8; })()", timeout=30000)
    t = await pg.inner_text('#panel'); assert 'Renommer' in t and 'Fuseau horaire' not in t, t
    await pg.screenshot(path='tests/output/mts_panel.png')
    assert not await pg.evaluate(f"(() => {{ const it = {S}.items.find(i => i.ext === 'mts'); __photoMeta.setEdit(it, 'title', 'x'); return Object.keys(it.edits).length; }})()")
    # Vérifier: only the conversion is offered
    await pg.evaluate("void __photoMeta.openCheck()"); await pg.wait_for_selector('#checkdlg [data-k="mts"]'); await pg.screenshot(path='tests/output/mts_check.png')
    n = await pg.evaluate("[...document.querySelectorAll('#checkdlg')].map(d => d.innerText.split('CAM_0009').length - 1)[0]"); assert n == 1, n
    await pg.click('#checkdlg [data-k="mts"] button[data-k="fix"]'); await pg.wait_for_selector('dialog[open] .sheetbtn:has-text("_originaux")'); await pg.screenshot(path='tests/output/mts_ask.png')
    await pg.evaluate("document.querySelector('#checkdlg').close()")
    await pg.click('dialog[open] .sheetbtn:has-text("_originaux")')
    await pg.wait_for_function(f"!{S}.saving && {S}.items.some(i => i.ext === 'mp4' && i.meta)", timeout=60000); await pg.wait_for_timeout(500)
    names = await pg.evaluate("""async () => { const l = []; for await (const [n, h] of __d.entries()) { l.push(n); if (h.kind === 'directory') for await (const [k, f] of h.entries()) l.push(n + '/' + k + ' ' + (await f.getFile()).size); } return l.sort(); }""")
    print(names); assert 'CAM_0009.mp4' in names and 'CAM_0009.MTS' not in names and any(x.startswith('_originaux/CAM_0009.MTS ') for x in names)
    print(await pg.evaluate("[...document.querySelectorAll('.toast')].map(t => t.textContent)"))
    m = await pg.evaluate(f"{S}.items.find(i => i.ext === 'mp4').meta"); assert m['date'] == '2022:12:17 11:16:52' and m['offset'] == '+01:00' and m['camera'] == 'Sony HDR-CX115E' and abs(m['gps']['lat'] - 0.213056) < 1e-4, m
    r = await pg.evaluate("async () => (" + READ + ")(await (await __d.getFileHandle('CAM_0009.mp4')).getFile())"); print(r); assert r['QuickTime:CreateDate'] == '2022:12:17 10:16:52'
    # The MP4 is an ordinary video: checked without a remark, edited, saved
    await pg.evaluate(f"(() => {{ const it = {S}.items.find(i => i.ext === 'mp4'); __photoMeta.setEdit(it, 'title', 'Boca'); __photoMeta.afterEdit([it]); void __photoMeta.saveAll(); }})()")
    await pg.wait_for_function(f"!{S}.saving && {S}.items.find(i => i.ext === 'mp4').meta.title === 'Boca'", timeout=60000)
    assert not errs, errs; await pg.close()

PRE = """(() => { const load = (n) => { const x = new XMLHttpRequest(); x.open('GET', 'fixtures/' + n, false); x.overrideMimeType('text/plain; charset=x-user-defined'); x.send();
  const t = x.responseText, d = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) d[i] = t.charCodeAt(i) & 255; return d; };
  const F = window.__mockFs; F.set('Photos', { dir: true }); F.set('Photos/2022', { dir: true }); const d = load('CAM_0009.MTS'); F.set('Photos/2022/CAM_0009.MTS', { data: d, mtime: 1766000000000 });
  window.__mockIndex = { rows: [[1, 'mock:Photos/2022/CAM_0009.MTS', 'Photos/2022/', 'CAM_0009.MTS', 'video/mp2t', d.length, 1766000000, 0, 0, 0, 0, 1, { 'File:FileType': 'M2TS', 'Keys:CreationDate': '2022:12:17 11:16:52+01:00', 'Keys:Make': 'Sony', 'QuickTime:Duration': 3.96 }]], gone: [], excl: [], seq: 1 };
  window.__mockMedia = true; window.__mockAll = false; })();"""
async def app_mode(b):
    ctx = await b.new_context(viewport={'width': 384, 'height': 830}, has_touch=True, is_mobile=True, user_agent='Mozilla/5.0 (Linux; Android 16; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36 PhotosMetaApk/1.0.0')
    await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=PRE)
    pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(BASE + 'apk.html'); await pg.wait_for_function(f"{S}.phone && {S}.items.length === 1", timeout=60000); await pg.wait_for_timeout(800)
    await pg.evaluate(f"(() => {{ const it = {S}.items[0]; {S}.selected.add(it.id); __photoMeta.setMobileTab(true); __photoMeta.renderPanel(); }})()")
    await pg.wait_for_selector('#btn-convert', state='visible'); await pg.wait_for_timeout(1500); await pg.screenshot(path='tests/output/mts_phone.png')
    # A copy that does not read back: removed, the .mts untouched
    await pg.evaluate("window.__mockBadCopy = true"); await pg.click('#btn-convert'); await pg.wait_for_timeout(300); await pg.screenshot(path='tests/output/mts_phone_ask.png')
    await pg.click('dialog[open] .sheetbtn:has-text("_originaux")'); await pg.click('dialog[open] .sheetbtn:has-text("Ouvrir le réglage")') # all-files access asked once
    await pg.wait_for_selector('.toast:has-text("ne correspond pas")', timeout=60000)
    assert await pg.evaluate("[...__mockFs.keys()].join()") == ',Photos,Photos/2022,Photos/2022/CAM_0009.MTS'
    await pg.evaluate("window.__mockBadCopy = false"); await pg.click('#btn-convert'); await pg.click('dialog[open] .sheetbtn:has-text("_originaux")')
    await pg.wait_for_function(f"!{S}.saving && {S}.items.some(i => i.ext === 'mp4')", timeout=60000)
    rows = await pg.evaluate("__mockIndex.rows.map(r => r[2] + r[3])"); print(rows); assert rows == ['Photos/2022/_originaux/CAM_0009.MTS', 'Photos/2022/CAM_0009.mp4']
    r = await pg.evaluate("async () => (" + READ + ")(new File([__mockFs.get('Photos/2022/CAM_0009.mp4').data], 'a.mp4'))"); assert r['Keys:CreationDate'] == '2022:12:17 11:16:52+01:00', r
    jobs = await pg.evaluate("__mockJobs.map(j => j.kind + ' ' + j.state)"); assert 'conv run' in jobs and jobs[-1] == 'conv end', jobs
    assert not errs, errs; await ctx.close()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
        await page_mode(b); await app_mode(b); await b.close(); print('OK mts')
asyncio.run(main())
