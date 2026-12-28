import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 900})
        logs = []; pg.on('pageerror', lambda e: logs.append(str(e)))
        await pg.goto('http://localhost:8765/Photos-metadonnees.html')
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async () => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('p3', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('p3', { create: true });
            for (const n of ['IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg', '20261120_184512.heic']) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            window.__dir = d; await __photoMeta.loadFolder(d); }""")
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('4 photos')", timeout=60000)
        await pg.click('#btn-all')
        inp = '#panel section:last-of-type .row .pattern'
        await pg.fill(inp, 'OEA ')
        await pg.click('#panel .tok:has-text("Année")')
        await pg.type(inp, '-')
        await pg.click('#panel .tok:has-text("Mois")')
        await pg.type(inp, ' visite ')
        await pg.click('#panel .tok[data-t="[n]"]')
        await pg.fill('#panel section:last-of-type input.n', '5')
        await pg.dispatch_event('#panel section:last-of-type input.n', 'input')
        print('pattern:', await pg.input_value(inp))
        print('preview:', await pg.text_content('#panel .prev'))
        await pg.click('#panel button[title="Renommer la sélection"]')
        await pg.wait_for_selector('#lacksdlg'); print('asked:', await pg.eval_on_selector_all('#lacksdlg .flabel', 'l => l.map(x => x.textContent)')); await pg.click('#lacksdlg [data-k=none]')
        await pg.wait_for_timeout(300)
        await pg.screenshot(path='tests/output/s5.png')
        await pg.click('#btn-save')
        await pg.wait_for_function("!__photoMeta.state.saving && document.querySelector('#status').textContent.includes('photos')", timeout=90000)
        names = await pg.evaluate("""async () => { const o = []; for await (const [n, h] of window.__dir.entries()) o.push(n); return o.sort(); }""")
        print('files:', names)
        print('toasts:', await pg.eval_on_selector_all('.toast', 'els => els.map(e => e.textContent)'))
        print(logs)
        await b.close()
asyncio.run(main())
