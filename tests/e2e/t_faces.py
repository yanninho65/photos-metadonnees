import asyncio, base64, json, os, time
from playwright.async_api import async_playwright
NAMES = ['A_groupe.jpg', 'B_photo.heic', 'C_droit.jpg', 'D_tourne.jpg']
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-gpu', '--disable-webgl'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 1000})
        logs = []; pg.on('pageerror', lambda e: logs.append('PAGEERROR ' + str(e)))
        pg.on('console', lambda m: logs.append(m.type + ' ' + m.text) if m.type in ('error', 'warning') else None)
        await pg.goto('http://localhost:8765/Photos-metadonnees.html')
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.setItem('pm.faceMax', '480'); localStorage.removeItem('pm.faceLib')")
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('f1', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('f1', { create: true });
            for (const n of names) { const buf = await (await fetch('fixtures/faces/' + n)).arrayBuffer();
              const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close(); }
            window.__dir = d; await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('4 photos')", timeout=60000)
        t0 = time.time()
        await pg.evaluate("() => __photoMeta.detectFacesFor(__photoMeta.state.items)")
        print('detect 4 photos s', round(time.time() - t0, 1))
        faces = await pg.evaluate("__photoMeta.state.items.map(i => ({n: i.name, o: i.meta.orientation, faces: (i.edits.faces||[]).map(f => [f.x,f.y,f.w,f.h].map(v=>+v.toFixed(3)))}))")
        print(json.dumps(faces))
        fc = {f['n']: f['faces'] for f in faces}
        def disp6(r):  # stored -> display for orientation 6, as rectangles
            x, y, w, h = r; xs = [1 - y, 1 - (y + h)]; ys = [x, x + w]
            return [round(min(xs), 3), round(min(ys), 3), round(h, 3), round(w, 3)]
        print('C (upright):', sorted(fc['C_droit.jpg']))
        print('D mapped   :', sorted(disp6(r) for r in fc['D_tourne.jpg']))
        # name faces on A and C/D
        await pg.evaluate("""() => { const {state, setFaces, afterEdit} = __photoMeta;
            for (const it of state.items) { const f = (it.edits.faces || []).map(x => ({...x}));
              f.forEach((x, i) => { x.name = it.name[0] + ' Personne ' + (i + 1); }); setFaces(it, f); }
            afterEdit(state.items); }""")
        # UI check: select A and screenshot
        await pg.click('.card >> nth=0')
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path='tests/output/f1.png')
        tags = await pg.evaluate("__photoMeta.state.items.map(i => [i.name, i.edits.tags])")
        print('tags', json.dumps(tags, ensure_ascii=False)[:400])
        await pg.click('#btn-save')
        await pg.wait_for_function("!__photoMeta.state.saving && document.querySelector('#status').textContent.includes('photos')", timeout=120000)
        print('toasts', await pg.eval_on_selector_all('.toast', 'els => els.map(e => e.textContent)'))
        # learning + recognition: learn from folder, then remove faces of C and re-detect -> suggestions expected
        await pg.evaluate("() => __photoMeta.learnFromFolder()")
        lib = await pg.evaluate("Object.fromEntries(Object.entries(__photoMeta.faceLib()).map(([k,v]) => [k, v.length]))")
        print('lib', lib)
        sugg = await pg.evaluate("""async () => { const {state, setFaces, detectFacesFor} = __photoMeta;
            const c = state.items.find(i => i.name === 'C_droit.jpg'); setFaces(c, []);
            await detectFacesFor([c]); return (c.edits.faces || []).map(f => f.suggest || null); }""")
        print('suggestions on C after learning:', sugg)
        files = await pg.evaluate("""async () => { const out = {};
            for await (const [n, h] of window.__dir.entries()) if (h.kind === 'file') {
              const b = new Uint8Array(await (await h.getFile()).arrayBuffer()); let s = ''; const CH = 0x8000;
              for (let i = 0; i < b.length; i += CH) s += String.fromCharCode.apply(null, b.subarray(i, i + CH)); out[n] = btoa(s); }
            return out; }""")
        os.makedirs('tests/output/result3', exist_ok=True)
        for k, v in files.items(): open('tests/output/result3/' + k, 'wb').write(base64.b64decode(v))
        print('\n'.join(logs[-15:]))
        await b.close()
asyncio.run(main())
