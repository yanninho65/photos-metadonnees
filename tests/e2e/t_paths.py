"""Vue: whole path or last name of the folders and keywords (groups, captions, Personnes).
Usage: python3 tests/e2e/t_paths.py http://localhost:8765/apk.html"""
import asyncio, io, json, os, sys
from PIL import Image
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
DIRS = ['Photos/2025/25-03-02 Rome/', 'Photos/2024/24-05-01 Accra/', 'DCIM/Camera/', 'Archives/Camera/', '']
TAGS = ['Lieux/Paris', 'Activités/Plage', 'Vacances/Paris', 'Fête', 'Lieux/Accra']
rows = [[i + 1, f'mock:{r}P{i}.jpg', r, f'P{i}.jpg', 'image/jpeg', 5631, 1766000000 + i, 0, 400, 300, 0, i + 1,
         {'File:ImageWidth': 400, 'File:ImageHeight': 300, 'ExifIFD:DateTimeOriginal': f'2025:12:2{i} 10:00:00', 'XMP-digiKam:TagsList': [TAGS[i]]}] for i, r in enumerate(DIRS)]
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + '; window.__mockAll = true;'
P = '__photoMeta'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        o = io.BytesIO(); Image.new('RGB', (200, 150), (40, 90, 160)).save(o, 'JPEG')
        await pg.route('**/fs/thumb*', lambda r: r.fulfill(body=o.getvalue(), content_type='image/jpeg'))
        async def start():
            await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && {P}.state.items.length === 5', timeout=30000)
        heads = lambda: pg.evaluate("[...document.querySelectorAll('#grid .ghead .gt')].map(x => x.textContent)")
        group = lambda k: pg.evaluate(f"{P}.setFacet({{ group: '{k}' }})")
        async def flip(kind):
            await pg.tap('#btn-view'); await pg.wait_for_selector(f'#viewdlg [data-path={kind}]')
            await pg.screenshot(path=f'tests/output/paths_{kind}.png')
            await pg.tap(f'#viewdlg [data-path={kind}]'); await pg.click('#viewdlg .frow button, #viewdlg .cancel')
            await pg.wait_for_selector('#viewdlg', state='detached')
        await start()
        await pg.evaluate("document.querySelector('#btn-view').click()"); assert await pg.locator('#viewdlg [data-path]').count() == 0, 'nothing to choose'
        await pg.tap('#viewdlg [data-k=folder]'); await pg.wait_for_selector('#viewdlg [data-path=folder]')
        await pg.click('#viewdlg .frow button, #viewdlg .cancel')
        # folders
        await group('folder'); full = await heads(); print(full); assert 'Photos/2025/25-03-02 Rome' in full
        await flip('folder'); short = await heads(); print(short)
        by_date = sorted(short); assert by_date == sorted(['24-05-01 Accra', '25-03-02 Rome', 'Archives/Camera', 'DCIM/Camera', full[[f for f in range(5) if '/' not in full[f]][0]]]), short
        t = await pg.evaluate("[...document.querySelectorAll('#grid .ghead .gt')].map(x => x.title)"); assert sorted(t) == sorted(full), t
        cap = await pg.evaluate("[...document.querySelectorAll('#grid .cap [data-k=folder]')].map(x => [x.textContent, x.title])"); print(cap)
        assert ['25-03-02 Rome', 'Photos/2025/25-03-02 Rome'] in cap
        await pg.screenshot(path='tests/output/paths_short.png')
        # keywords: a choice of their own
        await group('tag'); assert 'Lieux › Accra' in await heads()
        await flip('tag'); h = await heads(); print(h); assert h == ['Accra', 'Fête', 'Lieux › Paris', 'Plage', 'Vacances › Paris'], h
        # kept, and back
        await start(); await group('folder'); assert await heads() == short
        await flip('folder'); assert await heads() == full
        # Personnes
        await pg.evaluate("localStorage.setItem('pm.fullPath.folder', '0'); localStorage.setItem('pm.uf.group', 'folder')")
        await pg.evaluate("""() => { const M = __photoMeta; for (const it of M.state.items) it.faceScan = null; }""")
        await pg.evaluate("document.querySelector('#btn-view').click()"); await pg.tap('#viewdlg [data-k=people]'); await pg.wait_for_selector('#facesdlg[open]')
        await pg.click('#facesdlg button[title^="À identifier ou identifiées"]')
        await pg.wait_for_selector('#uviewdlg [data-path=folder]'); assert not await pg.is_checked('#uviewdlg [data-path=folder]')
        await pg.tap('#uviewdlg [data-path=folder]'); assert await pg.evaluate("localStorage.getItem('pm.fullPath.folder')") == '1'
        assert not errs, errs
        await b.close(); print('OK')
asyncio.run(main())
