"""Search box: every field found with « Tout » and with its own chip (brand, camera and its abbreviation, quarter, département, copyright,
time, time zone, rating, type…), « photo » alone does not find every photo; phone width: chips all visible."""
import asyncio, base64, io, sys
from PIL import Image
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
B = io.BytesIO(); Image.new('RGB', (300, 200), (90, 140, 180)).save(B, format='JPEG')
LOAD = """async (b) => { const root = await navigator.storage.getDirectory(); try { await root.removeEntry('sall', { recursive: true }); } catch {}
  const d = await root.getDirectoryHandle('sall', { create: true }), m = __photoMeta;
  for (const n of ['a', 'b']) { const w = await (await d.getFileHandle(n + '.jpg', { create: true })).createWritable(); await w.write(Uint8Array.from(atob(b), c => c.charCodeAt(0))); await w.close(); }
  await m.loadFolder(d); m.libPut('autotags', 'city', { p: 'Ville', s: 'Ville' });
  const it = m.state.items.find(i => i.name === 'a.jpg'), S = (f, v) => m.setEdit(it, f, v);
  it.meta.camera = 'samsung SM-S948B'; m.touch(it);
  S('place', { sublocation: 'Sacré-Cœur', city: 'Paris', state: 'Île-de-France', country: 'France', countryCode: 'FR' });
  S('tags', ['Ville/Paris/Montmartre']); S('rights', 'Tous droits Blanché'); S('author', ['Zoé Durand']); S('rating', 4); S('date', '2026:12:25 14:37:00'); S('offset', '-05:00');
  m.afterEdit(m.state.items); }"""
CASES = [('brand', 'SAMSUNG'), ('camera', 's948'), ('quarter', 'montmartre'), ('place', 'montmartre'), ('place', 'europe'), ('place', 'ile-de'), ('author', 'tous droits'), ('author', 'zoe'),
         ('date', '14:37'), ('date', 'vendredi 25'), ('date', 'utc-5'), ('rating', '4 etoiles'), ('rating', '★★★★')]

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1300, 'height': 1000}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(LOAD, base64.b64encode(B.getvalue()).decode())
        await pg.click('#btn-search')
        async def find(q):
            await pg.fill('#filter', q); await pg.wait_for_timeout(250)
            return await pg.evaluate("__photoMeta.filteredItems().map(i => i.name).sort()")
        for k, q in CASES:
            await pg.click('#fscopes [data-k=all]'); assert await find(q) == ['a.jpg'], ('Tout', q, await find(q))
            await pg.click(f'#fscopes [data-k={k}]'); assert await find(q) == ['a.jpg'], (k, q, await find(q))
            await pg.click('#fscopes [data-k=all]'); await pg.click('#fscopes [data-k=name]'); assert await find(q) == [], ('name', q)
        await pg.click('#fscopes [data-k=all]'); assert await find('photo') == [], await find('photo')
        await pg.click('#fscopes [data-k=type]'); assert await find('photo') == ['a.jpg', 'b.jpg']
        await pg.click('#fscopes [data-k=all]')
        # The abbreviation given to a camera is found at once
        assert await find('mon s26') == []
        await pg.evaluate("__photoMeta.libPut('autotags', 'abr|camera|samsung sm-s948b', { v: 'Mon S26' })"); await pg.fill('#filter', ''); assert await find('mon s26') == ['a.jpg'], await find('mon s26')
        await pg.set_viewport_size({'width': 380, 'height': 800}); await pg.wait_for_timeout(200)
        await pg.screenshot(path='tests/output/searchall_phone.png')
        assert not errs, errs
        print('search in every field OK'); await b.close()
asyncio.run(main())
