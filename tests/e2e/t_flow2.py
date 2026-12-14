import pathlib, asyncio, base64, json, os, time
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        # 1) file:// : engines start inside blob workers
        pg = await b.new_page()
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto((pathlib.Path(__file__).resolve().parents[2] / 'dist' / 'Photos-metadonnees.html').as_uri())
        await pg.wait_for_function('window.__photoMeta')
        r = await pg.evaluate("""async () => { await __photoMeta.engines();
            const g = await __photoMeta.et().call({type:'geoReverse', lat: 48.85, lon: 2.35}); return g && g.GeolocationCity; }""")
        print('file:// engine + geo:', r, errs)
        await pg.close()
        # 2) http + OPFS with a full-size HEIC
        pg = await b.new_page(viewport={'width': 1400, 'height': 900})
        logs = []; pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        await pg.goto('http://localhost:8765/Photos-metadonnees.html')
        await pg.wait_for_function('window.__photoMeta')
        t0 = time.time()
        await pg.evaluate("""async () => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('p2', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('p2', { create: true });
            for (const n of ['20261120_184512.heic', 'PHOTO_0003.jpg']) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            window.__dir = d; await __photoMeta.loadFolder(d); }""")
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('2 photos')", timeout=60000)
        print('load s', round(time.time() - t0, 1))
        t0 = time.time()
        await pg.click('.card >> nth=0')
        await pg.wait_for_function("(document.querySelector('.preview .pimg img') || {}).naturalWidth > 320", timeout=60000)
        print('big preview s', round(time.time() - t0, 1))
        await pg.screenshot(path='tests/output/s4.png')
        # keep-local mode with DST: July date in Europe/Paris -> +02:00 ; description with line breaks; clear title
        await pg.evaluate("""() => { const {state, setEdit, afterEdit} = __photoMeta;
            const a = state.items.find(i => i.name.endsWith('.heic')); const j = state.items.find(i => i.name.endsWith('.jpg'));
            setEdit(a, 'date', '2026:07:14 21:30:00'); setEdit(a, 'desc', 'Ligne 1\\nLigne 2 avec \\\\ antislash');
            setEdit(j, 'title', ''); setEdit(j, 'gps', null);
            afterEdit(state.items); }""")
        await pg.click('.card >> nth=0')
        await pg.select_option('#panel section:has(h3:text-is("Fuseau horaire")) select >> nth=0', 'Europe/Paris')
        await pg.click('#panel section:has(h3:text-is("Fuseau horaire")) button:has-text("Appliquer le fuseau")')
        off = await pg.evaluate("__photoMeta.state.items.find(i => i.name.endsWith('.heic')).edits.offset")
        print('offset July Paris:', off)
        t0 = time.time()
        await pg.click('#btn-save')
        await pg.wait_for_function("!__photoMeta.state.saving && document.querySelector('#status').textContent.includes('photos')", timeout=120000)
        print('save s', round(time.time() - t0, 1))
        files = await pg.evaluate("""async () => { const out = {};
            for await (const [n, h] of window.__dir.entries()) if (h.kind === 'file') {
              const b = new Uint8Array(await (await h.getFile()).arrayBuffer()); let s = ''; const CH = 0x8000;
              for (let i = 0; i < b.length; i += CH) s += String.fromCharCode.apply(null, b.subarray(i, i + CH)); out[n] = btoa(s); }
            return out; }""")
        os.makedirs('tests/output/result2', exist_ok=True)
        for k, v in files.items(): open('tests/output/result2/' + k, 'wb').write(base64.b64decode(v))
        print('files', {k: len(base64.b64decode(v)) for k, v in files.items()})
        print('toasts:', await pg.eval_on_selector_all('.toast', 'els => els.map(e => e.textContent)'))
        print(logs)
        await b.close()
asyncio.run(main())
