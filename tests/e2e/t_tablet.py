"""Tablet and unfolded phone: photos on the whole width, edit panel beside them (isWide()); folding and unfolding keeps
the selection, the panel and the edits; nothing wider than its place. Screenshots in tests/output/tablet_*.png.
Usage: python3 tests/e2e/t_tablet.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
N = 60
rows = [[i + 1, f'mock:DCIM/Camera/P{i:03}.jpg', 'DCIM/Camera/', f'P{i:03}.jpg', 'image/jpeg', os.path.getsize('tests/fixtures/PHOTO_0003.jpg'), 1766000000 + i * 60, 0, 64, 48, 0, i + 1,
         {'EXIF:DateTimeOriginal': f'2026:12:{1 + i // 4:02} 10:{i % 60:02}:00', 'EXIF:Model': 'Galaxy S26'}] for i in range(N)]
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': N}) + ';'
SCREENS = {'fold': (673, 841), 'fold_wide': (841, 673), 'small': (600, 960), 'tablet': (800, 1280), 'tablet_wide': (1280, 800), 'sideways': (844, 390)}

COLS = "getComputedStyle(document.querySelector('#grid')).gridTemplateColumns.split(' ').length"
# Elements of the panel, the bar and the header that stick out of their place
OUT = """() => { const bad = [];
  for (const [host, all] of [['#panel', '#panel *'], ['#left', '#fbar .fb, #fbar'], ['body', '#appbar *, #actions > *']]) {
    const H = document.querySelector(host).getBoundingClientRect(); if (!H.width) continue;
    for (const e of document.querySelectorAll(all)) { const r = e.getBoundingClientRect(); if (!r.width || e.closest('.leaflet-container, .faces, .tabs, svg, .pimg')) continue;
      if (r.right > H.right + 1 || r.left < H.left - 1) bad.push([host, e.tagName, e.id || e.className, e.textContent.slice(0, 60), Math.round(r.left), Math.round(r.right), Math.round(H.right)]); } }
  const a = [...document.querySelectorAll('#actions > *')].map(e => e.getBoundingClientRect()).filter(r => r.width);
  a.forEach((x, i) => a.slice(i + 1).forEach(y => { if (x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1) bad.push(['overlap', x.left, y.left]); }));
  return bad; }"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for name, (w, hh) in SCREENS.items():
            ctx = await b.new_context(viewport={'width': w, 'height': hh}, is_mobile=True, has_touch=True, device_scale_factor=1)
            await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
            pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(URL)
            await pg.evaluate("""async (n) => { const d = new Uint8Array(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer());
              for (let i = 0; i < n; i++) __mockFs.set('DCIM/Camera/P' + String(i).padStart(3, '0') + '.jpg', { data: d.slice(), mtime: 1766000000000 }); }""", N)
            await pg.wait_for_function(f"window.__photoMeta && __photoMeta.state.items.length === {N}", timeout=60000)
            await pg.wait_for_selector('#grid .card'); await pg.wait_for_timeout(500)
            shot = lambda k: pg.screenshot(path=f'tests/output/tablet_{name}_{k}.png')
            assert await pg.is_hidden('#panel'), 'closed at first: the photos have the whole width'
            assert (await pg.locator('#grid').bounding_box())['width'] > w - 4
            full = await pg.evaluate(COLS); await shot('grid')
            # A tap opens the panel beside the photos, the photo touched stays in sight
            card = pg.locator('#grid .card >> nth=9'); await card.scroll_into_view_if_needed(); await card.tap(); await pg.wait_for_timeout(700)
            g, q = await pg.locator('#left').bounding_box(), await pg.locator('#panel').bounding_box()
            assert g['x'] + g['width'] <= q['x'] + 1 and q['x'] + q['width'] <= w + 1 and q['width'] >= 339, (name, g, q)
            assert await pg.evaluate(COLS) < full
            c = await pg.locator('#grid .card.sel').bounding_box(); f = await pg.locator('#fbar').bounding_box()
            assert 0 <= c['y'] and (c['y'] + c['height'] <= f['y'] + 1 or hh < 500), (c, f)
            assert await pg.is_visible('#btn-all') and await pg.is_visible('#fbar')
            print(name, 'columns', full, '→', await pg.evaluate(COLS), 'panel', q['width'], 'out', (await pg.evaluate(OUT))[:6]); await shot('edit')
            assert not await pg.evaluate(OUT), name
            # Another photo: the panel follows
            other = await pg.evaluate("[...document.querySelectorAll('#grid .card')].find(c => { const r = c.getBoundingClientRect(); return !c.classList.contains('sel') && r.top > 60 && r.bottom < innerHeight - 90; })?.dataset.id")
            if other:
                await pg.tap(f'#grid .card[data-id="{other}"] .thumb'); await pg.wait_for_timeout(500)
                assert await pg.is_visible('#panel') and str(await pg.evaluate('[...__photoMeta.state.selected][0]')) == other
            # Large view on the left, panel kept; back to the thumbnails, panel closed
            await pg.tap('#panel .pactions button'); await pg.wait_for_timeout(600)
            assert await pg.is_visible('#viewer') and await pg.is_visible('#panel') and await pg.is_hidden('#grid')
            await shot('big')
            assert await pg.evaluate('__photoMeta.back()') and await pg.is_visible('#grid') and await pg.is_visible('#panel')
            # Edits waiting
            assert not await pg.evaluate(OUT), (name, 'second photo', await pg.evaluate(OUT))
            await pg.evaluate("(() => { const s = __photoMeta.state, it = s.byId.get([...s.selected][0]); it.edits.title = 'x'; __photoMeta.afterEdit ? __photoMeta.afterEdit([it]) : 0; })()")
            await pg.evaluate("document.body.classList.add('dirty')"); await pg.wait_for_timeout(200); await shot('dirty')
            assert not await pg.evaluate(OUT), (name, 'dirty', await pg.evaluate(OUT))
            # Mosaic: twice the columns of a phone
            await pg.tap('#tab-edit'); assert await pg.is_hidden('#panel') and await pg.evaluate('__photoMeta.state.selected.size') == 1
            await pg.tap('#btn-view'); await shot('view'); await pg.tap('#layout-seg button[data-layout="mosaic"]')
            assert await pg.evaluate(COLS) == 8 and '8' in await pg.inner_text('#cols-seg button.on')
            await pg.tap('#layout-seg button[data-layout="list"]'); await pg.evaluate("document.querySelector('#viewdlg').close()"); await shot('list')
            # Fold: one view at a time again, same photo, same edits; unfold: beside again
            await pg.tap('#tab-edit')
            await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.wait_for_timeout(400)
            assert await pg.is_visible('#panel') and await pg.is_hidden('#left'); await shot('folded')
            assert await pg.get_attribute('#tab-edit', 'aria-label') == 'Revenir aux photos'
            assert (await pg.locator('#panel').bounding_box())['width'] == 390
            await pg.set_viewport_size({'width': w, 'height': hh}); await pg.wait_for_timeout(400)
            assert await pg.is_visible('#panel') and await pg.is_visible('#left') and await pg.evaluate('__photoMeta.state.selected.size') == 1
            assert await pg.get_attribute('#tab-edit', 'aria-label') == 'Fermer le volet'
            # Windows: centred, not wider than what they hold
            await pg.tap('#btn-more'); await pg.wait_for_timeout(300); await shot('settings')
            d = await pg.locator('#moredlg').bounding_box(); assert d['width'] < w - 40 and abs(d['x'] * 2 + d['width'] - w) < 3, d
            assert not errs, errs; await ctx.close()
        print('OK tablet'); await b.close()

if __name__ == '__main__': asyncio.run(main())
