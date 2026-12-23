"""Faces to identify with real detection (photos with faces in tests/fixtures/faces/sample*.jpg, e.g. face-api's demo
samples): automatic analysis of a folder, results kept on the device (IndexedDB) and found again after a reload,
kept after a save; night analysis of the Android app (page ?nuit=1 with the mock bridge).
Usage: python3 tests/e2e/t_facescan.py   (server on 8765 serving tests/, apk.html built for the night part)"""
import asyncio, glob, json, os
from playwright.async_api import async_playwright
from ask import auto_ask
NAMES = sorted(os.path.basename(p) for p in glob.glob('tests/fixtures/faces/sample*.jpg'))[:4]
assert NAMES, 'photos with faces needed in tests/fixtures/faces/'
LOAD = """async (names) => {
  const root = await navigator.storage.getDirectory();
  const d = await root.getDirectoryHandle('scan', { create: true });
  for (const n of names) { try { await d.getFileHandle(n); continue; } catch {}
    const buf = await (await fetch('fixtures/faces/' + n)).arrayBuffer();
    const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close(); }
  await __photoMeta.loadFolder(d); }"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-gpu'])
        ctx = await b.new_context(viewport={'width': 1300, 'height': 950})
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await auto_ask(pg)
        pg.on('console', lambda m: errs.append(m.text) if 'face workers' in m.text else None)  # the analysis must not fall back to the page
        await pg.goto('http://localhost:8765/Photos-metadonnees.html'); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.setItem('pm.faceAuto', '1'); localStorage.setItem('pm.faceMax', '800')")
        await pg.evaluate(LOAD, NAMES)
        # automatic analysis once the folder is read
        await pg.wait_for_function("__photoMeta.faceRun.on", timeout=60000)
        await pg.wait_for_function("!__photoMeta.faceRun.on", timeout=600000)
        st = await pg.evaluate("({ done: __photoMeta.faceRun.done, found: __photoMeta.unknownFaces().length, pending: 0 })")
        st['pending'] = len(await pg.evaluate("__photoMeta.facePending().then(l => l.map(i => i.name))"))
        print('auto analysis', st)
        assert st['done'] == len(NAMES) and st['found'] >= 3 and st['pending'] == 0, st
        found = st['found']
        # name one face in the viewer, save
        await pg.evaluate("__photoMeta.openUnknownFaces()")
        await pg.wait_for_selector('#facesdlg .plist .card')
        await pg.screenshot(path='tests/output/facescan_list.png')
        await pg.click('#facesdlg .plist .card >> nth=0')
        await pg.wait_for_selector('#faceviewdlg .ufnav')
        await pg.wait_for_timeout(800)
        await pg.screenshot(path='tests/output/facescan_viewer.png')
        await pg.fill('#faceviewdlg .ufact input', 'Test Personne')
        await pg.click('#faceviewdlg .ufact button:text-is("Nommer")')
        assert 'Visage 1 /' in await pg.inner_text('#faceviewdlg .ufnav')  # next face shown
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        await pg.click('#facesdlg .fbar [data-k="view"]'); await pg.click('#uviewdlg #ufby-seg button[data-by="photo"]'); await pg.click('#uviewdlg .frow button')
        await pg.click('#facesdlg .card.fphoto >> nth=0'); await pg.wait_for_timeout(800)
        await pg.screenshot(path='tests/output/facescan_photo.png')
        await pg.keyboard.press('Escape')
        await pg.click('#facesdlg .fbar [data-k="view"]'); await pg.click('#uviewdlg #ufby-seg button[data-by="face"]'); await pg.click('#uviewdlg .frow button')
        await pg.click('#facesdlg .fbar [data-k="photos"]')
        await pg.click('#btn-save')
        await pg.wait_for_function("[...document.querySelectorAll('.toast')].some(t => /enregistrée/.test(t.textContent))", timeout=120000)
        await pg.wait_for_function("!__photoMeta.state.loading", timeout=60000)
        # reload: the analysis is found again (nothing to analyse, the saved photo included)
        await pg.goto('http://localhost:8765/Photos-metadonnees.html'); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.setItem('pm.faceAuto', '0')")
        await pg.evaluate(LOAD, NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('photos') && !__photoMeta.state.loading", timeout=60000)
        await pg.evaluate("__photoMeta.faceLoad()")
        again = await pg.evaluate("({ found: __photoMeta.unknownFaces().length, named: __photoMeta.state.items.flatMap(i => (i.meta.faces || []).map(f => f.name)) })")
        again['pending'] = len(await pg.evaluate("__photoMeta.facePending().then(l => l.map(i => i.name))"))
        print('after reload', again)
        assert again['pending'] == 0 and again['found'] == found - 1 and 'Test Personne' in again['named'], again
        # « Réanalyser »: an analysis of an older version (named faces left out) is done once more, and only that one
        redo = await pg.evaluate("""async () => { const M = __photoMeta, it = M.state.items.find(i => (i.meta.faces || []).some(f => f.name)), n = it.meta.faces[0];
          it.faceFull = false; it.faceScan = it.faceScan.filter(f => Math.abs(f.x - n.x) > 0.02 || Math.abs(f.y - n.y) > 0.02); delete M.lib().faces['Test Personne'];
          const done = await M.faceReview(); return { done, full: it.faceFull, learned: (M.lib().faces['Test Personne'] || { d: [] }).d.length, again: await M.faceReview(), found: M.unknownFaces().length }; }""")
        print('review', redo); assert redo == { 'done': 1, 'full': True, 'learned': 1, 'again': 0, 'found': found - 1 }, redo
        # its button becomes « Arrêter » and stops it
        await pg.evaluate("() => { const M = __photoMeta; for (const it of M.state.items) { it.faceFull = false; it.meta.faces = [{ name: 'Z', x: 0, y: 0, w: 0.01, h: 0.01 }]; } return M.openUnknownFaces(); }")
        await pg.click('#facesdlg .ufrun[data-k="review"]')
        await pg.click('#facesdlg .ufrun:has-text("Arrêter")', timeout=5000)
        await pg.wait_for_function("!__photoMeta.faceRun.on", timeout=60000)
        stopped = await pg.evaluate("[__photoMeta.faceRun.done, __photoMeta.faceRun.total]"); print('stopped', stopped)
        assert stopped[0] < stopped[1], stopped
        await pg.close()

        # Night analysis in the Android app (mock bridge): rows of the index, files served by the mock
        if os.path.exists('tests/apk.html'):
            rows = [[i + 1, 'mock:DCIM/Camera/' + n, 'DCIM/Camera/', n, 'image/jpeg', os.path.getsize('tests/fixtures/faces/' + n), 1766000000 + i, 0, 0, 0, 0, i + 1, {}]
                    for i, n in enumerate(NAMES)]
            init = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';'
            files = """(async () => { if (!location.href.startsWith('http')) return; const names = %s; while (!window.__mockFs) await new Promise(r => setTimeout(r, 10));
              for (const n of names) __mockFs.set('DCIM/Camera/' + n, { data: new Uint8Array(await (await fetch('fixtures/faces/' + n)).arrayBuffer()), mtime: 1766000000000 }); window.__mockFiles = true; })();""" % json.dumps(NAMES)
            ctx2 = await b.new_context(viewport={'width': 412, 'height': 900})
            await ctx2.add_init_script(path='tests/e2e/mock_native.js'); await ctx2.add_init_script(script=init); await ctx2.add_init_script(script=files)
            pg = await ctx2.new_page(); pg.on('console', lambda m: errs.append(m.text) if 'face workers' in m.text else None); pg.on('pageerror', lambda e: errs.append(str(e) + ' ' + str(e.stack)))
            await pg.goto('http://localhost:8765/apk.html'); await pg.wait_for_function('window.__photoMeta')
            await pg.evaluate("localStorage.setItem('pm.faceAuto', '1'); localStorage.setItem('pm.faceMax', '800')")
            await pg.goto('http://localhost:8765/apk.html?nuit=1&fin=%d' % (int(__import__('time').time() * 1000) + 600000))
            await pg.wait_for_function('window.__mockNight', timeout=600000)
            night = await pg.evaluate('window.__mockNight')
            print('night', night)
            assert night['n'] == len(NAMES) and night['why'] == 'ok', night
            # nights after: nothing new = nothing done
            NIGHT = 'http://localhost:8765/apk.html?nuit=1&fin=%d' % (int(__import__('time').time() * 1000) + 600000)
            rev = await pg.evaluate("localStorage.getItem('pm.faceRev')"); assert rev
            await pg.goto(NIGHT); await pg.wait_for_function('window.__mockNight', timeout=600000)
            again = await pg.evaluate("({ ...window.__mockNight, rev: localStorage.getItem('pm.faceRev') })")
            print('second night', again); assert again['n'] == 0 and not again['more'] and again['rev'] == rev, again
            await pg.goto('http://localhost:8765/apk.html')
            await pg.wait_for_function('__photoMeta.state.phone && __photoMeta.state.items.length === %d' % len(NAMES), timeout=30000)
            await pg.evaluate("__photoMeta.openUnknownFaces()")
            await pg.wait_for_selector('#facesdlg .plist .card', timeout=30000)
            n = await pg.evaluate("document.querySelectorAll('#facesdlg .plist .card').length")
            pend = len(await pg.evaluate("__photoMeta.facePending().then(l => l.map(i => i.name))"))
            print('phone after night', n, 'pending', pend)
            assert n >= 3 and pend == 0, (n, pend)
            await pg.screenshot(path='tests/output/facescan_phone.png')
        assert not errs, errs
        print('OK facescan')
        await b.close()

asyncio.run(main())
