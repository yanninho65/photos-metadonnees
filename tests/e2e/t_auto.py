"""Automations of a time of the day (Android app, mock bridge, page ?heure=1): video of a motion photo taken out, motion taken off, author, keyword, name
and folder in one run; the video goes with its photo; once only; a video that cannot be taken out leaves the photo as it is; not due, nothing else done.
« Lancer maintenant ». Window: time asked, told to the app (op autoAt). Usage: python3 tests/e2e/t_auto.py http://localhost:8765/apk.html"""
import asyncio, json, sys, time
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
F = ['MOTION_0006.jpg', 'MOTION_0008.heic', 'PHOTO_0003.jpg']; D = 'DCIM/Camera/'
STATE = "() => ({ idx: __mockIndex, fs: [...__mockFs].filter(([k, f]) => f.data).map(([k, f]) => [k, [...f.data]]) })"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True); errs = []; keep = {'idx': {'rows': [], 'gone': [], 'excl': [], 'seq': 0}, 'fs': []}
        async def page(q='', more=''):
            g = await ctx.new_page(); g.on('pageerror', lambda e: errs.append(str(e))); await g.add_init_script(path='tests/e2e/mock_native.js')
            await g.add_init_script(f"window.__mockIndex = {json.dumps(keep['idx'])}; window.__mockAll = true; window.__mockNightSave = true; window.__mockMid = {int(time.time())}; for (const [k, d] of {json.dumps(keep['fs'])}) __mockFs.set(k, {{ data: new Uint8Array(d), mtime: 1 }}); {more}")
            await g.goto(URL + q); return g
        async def run(more='', q='?heure=1&nuit=1'):
            g = await page(q + '&fin=99999999999999', more); await g.wait_for_function('window.__mockNight', timeout=90000); r = await g.evaluate('__mockNight')
            log = await g.evaluate("__mockLog.filter(l => /^(newEnd|writeEnd|renameMedia|moveMedia)/.test(l))"); keep.update(await g.evaluate(STATE)); await g.close(); return r, log
        rows = lambda: sorted(r[2] + r[3] for r in keep['idx']['rows'])
        pg = await page(); await pg.wait_for_function('window.__photoMeta')
        meta = await pg.evaluate("""async (F) => { const P = __photoMeta, o = {}; await P.engines(); for (const n of F) { const f = new File([await (await fetch('fixtures/' + n)).arrayBuffer()], n);
            o[n] = [(await P.et().call({ type: 'read', files: [{ key: 1, ext: n.split('.').pop(), file: f }] }))[0].meta, [...new Uint8Array(await f.arrayBuffer())]]; } for (const k of ['faceAuto', 'checkAuto', 'dupAuto']) localStorage.setItem('pm.' + k, '0'); return o; }""", F)
        for i, n in enumerate(F):
            m, d = meta[n]; m['ExifIFD:DateTimeOriginal'] = f'2026:12:27 10:00:0{i}'; m.pop('XMP-dc:Creator', None); m.pop('IFD0:Artist', None); m.pop('IPTC:By-line', None)
            keep['idx']['rows'].append([i + 1, 'mock:' + D + n, D, n, 'image/jpeg', len(d), 1766000000 + i, 0, 64, 48, 0, i + 1, m]); keep['fs'].append([D + n, d])
        keep['idx']['seq'] = 3; await pg.close()
        # made in the window
        pg = await page(); await pg.wait_for_function('window.__photoMeta && __photoMeta.state.items.length === 3'); R = '#autorulesdlg '
        await pg.evaluate("__photoMeta.putIncomplete([], [])")
        await pg.click('#btn-more'); await pg.click('[data-act=autorules]'); await pg.click(R + '[data-k=new]'); await pg.click(R + '[data-when=at]')
        await pg.select_option(R + 'select[aria-label=Champ] >> nth=0', 'folder'); await pg.fill(R + 'input[placeholder=Valeur] >> nth=0', 'DCIM/Camera'); await pg.keyboard.press('Tab')
        await pg.fill(R + '[data-k=from]', '2026-12-01'); await pg.dispatch_event(R + '[data-k=from]', 'change'); await pg.fill(R + '[data-k=at]', '07:05'); await pg.dispatch_event(R + '[data-k=at]', 'change')
        do = R + '.sheetsec:has(.flabel:text-is("Faire")) '
        for i, (f, v) in enumerate([('xvideo', None), ('still', None), ('author', 'Yann'), ('tags', 'Lieux/Ici'), ('rename', 'Auto [AAAA]-[MM]-[JJ]'), ('move', 'Tri/Fixe')]):
            if i: await pg.click(do + 'button:has-text("Action")')
            await pg.select_option(do + f'select[aria-label=Champ] >> nth={i}', f)
            if v: await pg.fill(R + f'[data-f={f}] .pattern' if f in ('rename', 'move') else do + '.rval input >> nth=-1', v); await pg.keyboard.press('Tab')
        await pg.screenshot(path='tests/output/auto_form.png'); await pg.evaluate("document.querySelector('#autorulesdlg').scrollTop = 1e6"); await pg.screenshot(path='tests/output/auto_form2.png')
        # order of the actions: dragged; the motion always after its video
        steps = lambda: pg.eval_on_selector_all(R + '.steps > .orderrow select[aria-label=Champ]', 'l => l.map(x => x.value)'); assert await steps() == ['xvideo', 'still', 'author', 'tags', 'rename', 'move'], await steps()
        async def key(i, k): await pg.focus(R + f'.steps > .orderrow >> nth={i} >> .grip'); await pg.keyboard.press(k); await pg.wait_for_timeout(100)
        await key(3, 'ArrowUp'); assert await steps() == ['xvideo', 'still', 'tags', 'author', 'rename', 'move']; await key(2, 'ArrowDown'); assert await steps() == ['xvideo', 'still', 'author', 'tags', 'rename', 'move']
        await key(1, 'ArrowUp'); assert await steps() == ['xvideo', 'still', 'author', 'tags', 'rename', 'move'], await steps(); await pg.wait_for_selector('.toast:has-text("après l\'extraction")')
        g = await pg.locator(R + '.steps > .orderrow >> nth=2 >> .grip').bounding_box(); y = await pg.locator(R + '.steps > .orderrow >> nth=3').bounding_box()
        await pg.mouse.move(g['x'] + 10, g['y'] + 10); await pg.mouse.down(); await pg.mouse.move(g['x'] + 10, y['y'] + y['height'], steps=8); await pg.mouse.up(); assert await steps() == ['xvideo', 'still', 'tags', 'author', 'rename', 'move'], await steps()
        assert await pg.evaluate("[...document.querySelectorAll('#autorulesdlg button, #autorulesdlg input')].every(b => b.getBoundingClientRect().right <= innerWidth)")
        await pg.screenshot(path='tests/output/auto_steps.png')
        await pg.click(R + '[data-k=save]'); await pg.click('dialog.ask[open] .sheetbtn:has-text("Enregistrer")'); await pg.wait_for_selector(R + '.autowhen:has-text("Tous les jours à 07:05")'); await pg.screenshot(path='tests/output/auto_list.png')
        await pg.wait_for_function("JSON.stringify(window.__mockAt) === '[\"07:05\"]'"); await pg.wait_for_timeout(1500)
        # not proposed: it is done by itself
        await pg.keyboard.press('Escape'); assert not await pg.evaluate("__photoMeta.askedRules().length"); await pg.close()
        r, log = await run(); print('not due', r['s'], log); assert r['s'] == 0 and not log # changed just now: from the next time on
        # time passed since. One video cannot be written: that photo stays as it is
        g = await page(); await g.wait_for_function('window.__photoMeta && __photoMeta.state.items.length === 3')
        await g.evaluate("async () => { const L = __photoMeta.lib(); for (const [k, e] of Object.entries(L.autotags)) if (k.startsWith('regle|')) e.t = 1; await __photoMeta.idb('readwrite', s => s.put(L, 'lib')); }"); await g.close()
        fail = "document.addEventListener('DOMContentLoaded', () => { const a = window.PhotosMetaApk, w = a.newVideo; a.newVideo = (u) => u.includes('0008') ? { ready: Promise.reject(new Error('plein')), put() {}, end() {}, cancel() {} } : w(u); });"
        size = dict((k, len(d)) for k, d in keep['fs']); r, log = await run(fail); print(r['s'], r['why'], log, rows())
        assert rows() == ['DCIM/Camera/MOTION_0008.heic', 'Tri/Fixe/Auto 2026-12-27.jpg', 'Tri/Fixe/Auto 2026-12-27_1.jpg', 'Tri/Fixe/MOTION_0006.mp4'] or 'DCIM/Camera/MOTION_0008.heic' in rows() and len(rows()) == 4, rows()
        fs = dict((k, bytes(d)) for k, d in keep['fs']); assert len(fs[D + 'MOTION_0008.heic']) == size[D + 'MOTION_0008.heic']
        one = [x for x in keep['idx']['rows'] if x[0] == 1][0]; mine = [v for k, v in fs.items() if b'Lieux/Ici' in v and not k.endswith(('.mp4', '.mov'))]; print(one[2:4], [len(x) for x in mine]); assert len(mine) == 2 and all(b'Yann' in x for x in mine)
        vid = [v for k, v in fs.items() if k.endswith(('.mp4', '.mov'))][0]; assert b'Yann' in vid and b'Lieux/Ici' in vid # taken out before these were added: it gets them too
        assert sum(k.endswith('.mp4') or k.endswith('.mov') for k in fs) == 1 and min(len(x) for x in mine) < size[D + 'MOTION_0006.jpg']
        r, log = await run(); print('same day', r['s'], log); assert r['s'] == 0 and not log
        # told at the opening
        pg = await page(); m = await pg.inner_text('.toast:has-text("Automatisations")'); print(m); assert '3 photos enregistrées' in m and '1 vidéo extraite' in m and 'erreur' in m
        # « Lancer maintenant »: the photo left aside, whatever the time; nothing left afterwards
        await pg.click('#btn-more'); await pg.click('[data-act=autorules]'); await pg.click(R + '[data-k=run]'); ASK = 'dialog.ask[open] '
        await pg.wait_for_selector(ASK + ':text("Lancer sur 1 photo ?")'); await pg.screenshot(path='tests/output/auto_now.png'); await pg.click(ASK + '.sheetbtn:has-text("Lancer maintenant")')
        await pg.wait_for_function("__photoMeta.state.items.filter(i => i.rel === 'Tri/Fixe').length === 5 && !__photoMeta.state.items.some(i => i.rel === 'DCIM/Camera')", timeout=60000)
        x = await pg.evaluate("__photoMeta.state.items.filter(i => i.name.endsWith('.heic')).map(i => i.name)"); print(x); assert len(x) == 1 and x[0].startswith('Auto 2026-12-'), x # date of the file, read again
        d = await pg.evaluate("[...__mockFs].filter(([k, f]) => f.data && k.endsWith('.heic')).map(([k, f]) => [k, new TextDecoder('latin1').decode(f.data)])"); assert len(d) == 1 and 'Yann' in d[0][1] and 'Lieux/Ici' in d[0][1] and len(d[0][1]) < size[D + 'MOTION_0008.heic']
        await pg.wait_for_function("!__photoMeta.state.saving"); await pg.click('#btn-more'); await pg.click('[data-act=autorules]'); await pg.click(R + '[data-k=run]'); await pg.wait_for_selector('.toast:has-text("Aucune photo ne correspond")')
        assert not errs, errs
        print('OK t_auto'); await b.close()
asyncio.run(main())
