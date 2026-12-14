import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 1000})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/Photos-metadonnees.html')
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async () => { const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('d1', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('d1', { create: true });
            for (const n of ['D_tourne.jpg']) { const buf = await (await fetch('fixtures/faces/' + n)).arrayBuffer();
              const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close(); }
            await __photoMeta.loadFolder(d); }""")
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('1 photo')", timeout=60000)
        await pg.click('.card')
        await pg.wait_for_timeout(1500)
        await pg.click('#panel button:has-text("Ajouter un visage")')
        box = await pg.locator('.preview .faces').bounding_box()
        x0, y0 = box['x'] + box['width'] * 0.30, box['y'] + box['height'] * 0.24
        await pg.mouse.move(x0, y0); await pg.mouse.down()
        await pg.mouse.move(x0 + box['width'] * 0.10, y0 + box['height'] * 0.2, steps=5); await pg.mouse.up()
        await pg.wait_for_timeout(300)
        await pg.keyboard.type('Marie Curie'); await pg.keyboard.press('Enter')
        await pg.wait_for_timeout(300)
        st = await pg.evaluate("(() => { const it = __photoMeta.state.items[0]; return {faces: it.edits.faces, tags: it.edits.tags}; })()")
        print(json.dumps(st, ensure_ascii=False))
        await pg.screenshot(path='tests/output/f2.png')
        print(errs)
        await b.close()
asyncio.run(main())
