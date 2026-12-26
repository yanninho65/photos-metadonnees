"""Android app: from a photo received from another app (« Partager », « Ouvrir avec »), the arrow of the header goes back to all the
photos of the phone; unsaved changes are asked about first. A photo received again shows the arrow again."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
PRE = """(() => { const load = (n) => { const x = new XMLHttpRequest(); x.open('GET', 'fixtures/' + n, false); x.overrideMimeType('text/plain; charset=x-user-defined'); x.send();
  const t = x.responseText, d = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) d[i] = t.charCodeAt(i) & 255; return d; };
  window.__mockFs.set('DCIM', { dir: true }); window.__mockFs.set('DCIM/Camera', { dir: true });
  const d = load('PHOTO_0003.jpg'); for (const n of ['PHOTO_0003.jpg', 'B.jpg', 'C.jpg']) window.__mockFs.set('DCIM/Camera/' + n, { data: d, mtime: 1766000000000 });
  window.__mockIndex = { rows: ['PHOTO_0003.jpg', 'B.jpg', 'C.jpg'].map((n, i) => [i + 1, 'content://mock/' + encodeURIComponent('DCIM/Camera/' + n), 'DCIM/Camera/', n, 'image/jpeg', d.length, 1766000000000, 1766000000000 + i, 1000, 800, 0, i + 1, { 'File:FileType': 'JPEG' }]), gone: [], excl: [], seq: 3 };
  window.__mockMedia = true; window.__mockShared = ['DCIM/Camera/PHOTO_0003.jpg']; })();"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 830}, has_touch=True, is_mobile=True, user_agent='Mozilla/5.0 (Linux; Android 16; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36 PhotosMetaApk/1.0.0')
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=PRE)
        await ctx.route('https://*.tile.openstreetmap.org/**', lambda r: r.abort())
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL)
        S = '__photoMeta.state'
        await pg.wait_for_function(f"{S}.shared && {S}.items.length === 1 && {S}.items[0].meta", timeout=90000)
        await pg.wait_for_selector('#btn-back', state='visible'); await pg.wait_for_timeout(500); await pg.screenshot(path='tests/output/shareback.png')
        # unsaved change: asked, cancelled → stays; accepted → all the photos
        await pg.evaluate(f"() => {{ const it = {S}.items[0]; __photoMeta.setEdit(it, 'title', 'X'); __photoMeta.afterEdit([it]); }}")
        await pg.click('#btn-back'); await pg.wait_for_selector('dialog[open]'); await pg.click('dialog[open] .sheetbtn.cancel'); await pg.wait_for_timeout(300)
        assert await pg.evaluate(f"{S}.shared && Object.keys({S}.items[0].edits).length === 1")
        await pg.click('#btn-back'); await pg.click('dialog[open] .sheetbtn:not(.cancel)')
        await pg.wait_for_function(f"{S}.phone && !{S}.shared && {S}.items.length === 3", timeout=20000); await pg.wait_for_timeout(500)
        assert not await pg.locator('#btn-back').is_visible() and not await pg.locator('dialog[open]').count()
        assert await pg.locator('#grid .card').count() == 3 and not await pg.evaluate(f"{S}.selected.size")
        await pg.screenshot(path='tests/output/shareback_all.png')
        # « Tout » searches the folder and the date too
        for q, n in [('dcim/cam', 3), ('zzz', 0), ('2025', 3), ('b.jpg', 1)]:
            await pg.evaluate("(q) => { const f = document.querySelector('#filter'); f.value = q; f.dispatchEvent(new Event('input', { bubbles: true })); }", q); await pg.wait_for_timeout(700)
            got = await pg.locator('#grid .card').count(); print(q, got); assert got == n, (q, got)
        await pg.evaluate("() => { const f = document.querySelector('#filter'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); }"); await pg.wait_for_timeout(500)
        # another photo received while the app is open, seen large and edited: the arrow is still found
        await pg.evaluate("async () => { const f = new File([__mockFs.get('DCIM/Camera/B.jpg').data], 'B.jpg', { type: 'image/jpeg' }); __photoMeta.loadShared([f]); }")
        await pg.wait_for_function(f"{S}.shared && {S}.items[0].meta", timeout=60000)
        await pg.click('#tab-edit'); await pg.wait_for_timeout(300); await pg.click('#tab-edit'); await pg.wait_for_timeout(300)
        await pg.click('#btn-back'); await pg.wait_for_function(f"{S}.phone && {S}.items.length === 3", timeout=20000)
        assert not errs, errs
        print('OK shareback'); await b.close()
asyncio.run(main())
