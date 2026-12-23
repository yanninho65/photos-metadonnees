import asyncio, base64, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 900})
        logs = []
        pg.on('console', lambda m: logs.append(m.type + ': ' + m.text))
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        t = await pg.evaluate("""async () => { const t0 = performance.now(); await __photoMeta.engines(); return performance.now() - t0; }""")
        print('engine ready ms', round(t))
        # Put fixtures in OPFS and open as the folder
        await pg.evaluate("""async () => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('photos', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('photos', { create: true });
            for (const n of ['IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg']) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            window.__dir = d;
            await __photoMeta.loadFolder(d);
        }""")
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('3 photos')", timeout=60000)
        st = await pg.evaluate("__photoMeta.state.items.map(i => ({name: i.name, meta: {...i.meta, thumb: i.meta.thumb ? 'yes' : null}}))")
        print(json.dumps(st, ensure_ascii=False, indent=1))
        await pg.wait_for_timeout(2500)
        await pg.screenshot(path='tests/output/s1.png')
        # UI: select all, set title, tags, rename
        await pg.click('#btn-all')
        await pg.fill('#panel section:has(h3:text-is("Titre et légende")) input[type=text]', 'Conseil permanent OEA')
        await pg.press('#panel section:has(h3:text-is("Titre et légende")) input[type=text]', 'Tab')
        await pg.fill('#panel section.tags input', 'Lieux/États-Unis/Washington; Événements/OEA')
        await pg.press('#panel section.tags input', 'Enter')
        # remove the old tag from all
        await pg.evaluate("""() => { const {state, setEdit, afterEdit} = __photoMeta; const items = state.items;
            for (const it of items) setEdit(it, 'tags', it.edits.tags ? it.edits.tags.filter(t => t !== 'Ancien/Tag' && t !== 'Vieux') : []);
            afterEdit(items); }""")
        # date for the photo without EXIF, and time zone conversion for all
        await pg.evaluate("""() => { const {state, setEdit, afterEdit} = __photoMeta;
            const it2 = state.items.find(i => i.name === 'IMG_0002.heic'); setEdit(it2, 'date', '2026:12:01 10:20:30'); setEdit(it2, 'offset', '+01:00');
            afterEdit(state.items); }""")
        # convert all to America/New_York keeping instant
        await pg.select_option('#panel section:has(h3:text-is("Fuseau horaire")) select >> nth=0', 'America/New_York')
        await pg.check('#panel input[value=conv]')
        await pg.click('#panel section:has(h3:text-is("Fuseau horaire")) button:has-text("Appliquer le fuseau")')
        # location: offline search
        await pg.fill('#panel input[type=search]', 'Washington, district of columbia')
        await pg.press('#panel input[type=search]', 'Enter')
        await pg.wait_for_selector('#panel .results .res', timeout=30000)
        print('search results:', await pg.eval_on_selector_all('#panel .results .res', 'els => els.slice(0,4).map(e => e.textContent)'))
        await pg.click('#panel .results .res >> nth=0')
        await pg.fill('#panel .grid2 input >> nth=0', 'Siège de l\'OEA')
        await pg.click('#panel button[title="Appliquer la localisation"]')
        await pg.wait_for_timeout(200)
        while await pg.locator('dialog.sheet[open] .sheetbtn:has-text("Pas maintenant")').count(): await pg.click('dialog.sheet[open] .sheetbtn:has-text("Pas maintenant")'); await pg.wait_for_timeout(200)
        # rename
        await pg.click('#panel button[title="Renommer la sélection"]')
        await pg.wait_for_timeout(500)
        await pg.screenshot(path='tests/output/s2.png', full_page=False)
        args = await pg.evaluate("__photoMeta.state.items.map(i => ({n: i.name, args: __photoMeta.buildArgs(i), plan: __photoMeta.plannedNames().get(i.id)}))")
        print(json.dumps(args, ensure_ascii=False, indent=1))
        await pg.click('#btn-save')
        await pg.wait_for_function("!__photoMeta.state.saving && document.querySelector('#status').textContent.includes('photos')", timeout=90000)
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path='tests/output/s3.png')
        files = await pg.evaluate("""async () => { const out = {}; 
            async function walk(d, pre) { for await (const [n, h] of d.entries()) {
              if (h.kind === 'directory') await walk(h, pre + n + '/');
              else { const b = new Uint8Array(await (await h.getFile()).arrayBuffer()); let s=''; for (let i=0;i<b.length;i++) s+=String.fromCharCode(b[i]); out[pre + n] = btoa(s); } } }
            await walk(window.__dir, ''); return out; }""")
        import os
        os.makedirs('tests/output/result', exist_ok=True)
        for k, v in files.items():
            path = 'tests/output/result/' + k
            os.makedirs(os.path.dirname(path), exist_ok=True)
            open(path, 'wb').write(base64.b64decode(v))
        print('files:', sorted(files))
        print('toasts:', await pg.eval_on_selector_all('.toast', 'els => els.map(e => e.textContent)'))
        print('\n'.join(l for l in logs if 'ERR_TUNNEL' not in l and 'Failed to load resource' not in l)[-3000:])
        await b.close()
asyncio.run(main())
