"""What the user puts aside and his settings: kept in the library by file name (old choices of the device taken in, renames
followed), online for what serves on the computer too, in the phone's file for everything; the file is restored on an
empty app. Usage: python3 tests/e2e/t_filebackup.py http://localhost:8765/apk.html"""
import asyncio, json, subprocess, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
PC = URL.replace('apk.html', 'Photos-metadonnees.html'); KEY = 'cle-test'; SCRIPT = 'https://script.google.com/macros/s/x/exec'
rows = [[n, f'mock:DCIM/P{n}.jpg', 'DCIM/A/' if n < 4 else 'DCIM/B/', f'P{n}.jpg', 'image/jpeg', 5631, 1766000000 + n, 0, 64, 48, 0, n, {}] for n in range(1, 7)]
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';'
FILE = "(() => { const f = __mockFs.get('Photos-meta sauvegarde.json'); return f ? new TextDecoder().decode(f.data) : null; })()"
OLD = """async () => { const db = await new Promise((r) => { const q = indexedDB.open('photos-meta', 1); q.onsuccess = () => r(q.result); });
  await new Promise((r) => { const t = db.transaction('kv', 'readwrite'), s = t.objectStore('kv'); s.put({ 'm:1': { tags: 'a|b' }, 'm:99': { tags: 'z' } }, 'checkOff'); s.put({ 'm:2': { place: 'Rome' } }, 'todoOff'); s.put(['m:3|m:4'], 'dupOff'); t.oncomplete = r; }); db.close(); }"""

async def main():
    srv = subprocess.Popen(['node', 'tests/e2e/mock_apps_script.mjs', KEY, '8767'], stdout=subprocess.PIPE); srv.stdout.readline()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []
            async def relay(route):
                r = await route.fetch(url='http://localhost:8767/', method=route.request.method, post_data=route.request.post_data); await route.fulfill(response=r)
            async def phone():
                ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
                await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT); await ctx.route(SCRIPT, relay)
                pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await opened(pg, True); return pg
            async def opened(pg, go=False):
                if go: await pg.goto(URL)
                await pg.wait_for_function('window.__photoMeta && __photoMeta.state.items.length === 6')
            has = lambda pg, kind, n, k, sig: pg.evaluate("([a, n, k, s]) => __photoMeta.ignHas(a, { name: n }, k, s)", [kind, n, k, sig])
            pg = await phone()
            # choices of an earlier version, by number of the photo: taken in by file name
            await pg.evaluate(OLD); await pg.reload(); await opened(pg); await pg.evaluate('__photoMeta.ignTake()')
            assert await has(pg, 'c', 'p1.jpg', 'tags', 'a|b') and not await has(pg, 'c', 'P1.jpg', 'tags', 'autre') and await has(pg, 't', 'P2.jpg', 'place', 'Rome')
            assert await pg.evaluate("__photoMeta.ignGet('d', 'p3.jpg|p4.jpg')") == 1
            # renamed: the choices follow
            await pg.evaluate("(() => { const m = __photoMeta, f = (n) => m.state.items.find(i => i.name === n); m.setName(f('P1.jpg'), 'Rome.jpg'); m.setName(f('P3.jpg'), 'Lyon.jpg'); })()"); await pg.wait_for_timeout(100)
            assert await has(pg, 'c', 'Rome.jpg', 'tags', 'a|b') and await pg.evaluate("__photoMeta.ignGet('d', 'lyon.jpg|p4.jpg')") == 1
            # folder chosen: written at once; settings and excluded folders in it, not the key of the online backup
            await pg.evaluate("""() => { localStorage.setItem('pm.syncKey', 'SECRET'); localStorage.setItem('pm.theme', 'dark'); localStorage.setItem('pm.alb.dates', '{"DCIM/A":"2020-01-02","DCIM/B":"2021-01-02"}'); __mockIndex.excl.push('DCIM/Prive/');
              const m = __photoMeta; m.libPut('autotags', 'dossier|same|x', { k: 'x', l: ['a', 'b'] }); m.libPut('tags', 'Lieu/Rome'); m.putIncomplete(['date'], ['Continent']); m.putLink('city', 'Lyon', ['Lieux/Lyon', 'Fêtes/Lumières']); m.ignAdd('m', [[{ name: 'P5.jpg' }, 'date', 'date']]); }""")
            await pg.click('#btn-more'); await pg.click('#file-row [data-k="dir"]'); await pg.wait_for_selector('.toast.ok:has-text("Sauvegarde enregistrée")')
            await pg.wait_for_selector('#file-row [data-k="back"]'); await pg.locator('#file-row').scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/filebackup.png')
            text = await pg.evaluate(FILE); j = json.loads(text)
            assert 'SECRET' not in text and j['settings']['v']['pm.theme'] == 'dark' and j['settings']['x'] == ['DCIM/Prive'] and j['lib']['autotags']['dossier|same|x']['l'] == ['a', 'b'] and any(k.startswith('ign|d|') for k in j['lib']['autotags']), j['settings']
            NEW = lambda a: a['incomplet']['on'] == ['date'] and a['incomplet']['tags'] == ['Continent'] and a['lien|city|lyon']['more'] == ['Fêtes/Lumières'] and any(k.startswith('ign|m|') for k in a)
            assert NEW(j['lib']['autotags']) # « Incomplet » and the places with several keywords: in the file
            # once a day, only when something changed; one file
            assert await pg.evaluate('__photoMeta.fileBackup()') is False
            await pg.evaluate("localStorage.setItem('pm.fileAt', '1')"); n = await pg.evaluate("__mockLog.filter(x => x.startsWith('writeEnd')).length")
            assert await pg.evaluate('__photoMeta.fileBackup()') and await pg.evaluate("__mockLog.filter(x => x.startsWith('writeEnd')).length") == n
            await pg.evaluate("localStorage.setItem('pm.fileAt', '1'); __photoMeta.libPut('tags', 'Lieu/Oslo')"); assert await pg.evaluate('__photoMeta.fileBackup()')
            text = await pg.evaluate(FILE); assert 'Lieu/Oslo' in text and await pg.evaluate("[...__mockFs.keys()].filter(k => /sauvegarde/.test(k)).length") == 1
            # online: Vérifier and À traiter, not what only serves on the phone; what an earlier version sent goes away
            sent = lambda q: q.evaluate("Object.keys(__photoMeta.libForSync().autotags)")
            await pg.evaluate("([u, k]) => { localStorage.setItem('pm.syncUrl', u); localStorage.setItem('pm.syncKey', k); }", [SCRIPT, KEY])
            await pg.evaluate("""([u, k]) => fetch(u, { method: 'POST', body: JSON.stringify({ key: k, action: 'sync', lib: { autotags: { 'dossier|same|x': { t: 5, k: 'x', l: ['a'] } } } }) })""", [SCRIPT, KEY])
            await pg.evaluate('__photoMeta.syncNow({ quiet: true })'); await pg.wait_for_timeout(2500)
            on = await pg.evaluate("([u, k]) => fetch(u, { method: 'POST', body: JSON.stringify({ key: k, action: 'get' }) }).then(r => r.json()).then(j => j.lib.autotags)", [SCRIPT, KEY])
            assert any(k.startswith('ign|c|') for k in on) and any(k.startswith('ign|t|') for k in on) and not any(k.startswith('ign|d|') or k == 'reglages|tel' for k in on) and on['dossier|same|x'].get('del') == 1, on
            sheet = await pg.evaluate("fetch('http://localhost:8767/sheet?name=' + encodeURIComponent('Mots-clés automatiques')).then(r => r.json())"); print([x for x in sheet if 'Lyon' in str(x) or 'Continent' in str(x)])
            assert NEW(on) and ['Photo incomplète sans', 'Date ; Continent'] in [x[:2] for x in sheet] # online and readable in the sheet
            assert (await pg.evaluate("__photoMeta.lib().autotags['dossier|same|x'].l")) == ['a', 'b']
            # computer: finds them, sends its settings; a second one is offered them, does not write over
            async def pc():
                ctx = await b.new_context(viewport={'width': 1300, 'height': 900}); await ctx.route(SCRIPT, relay); q = await ctx.new_page(); q.on('pageerror', lambda e: errs.append(str(e)))
                await q.goto(PC); await q.wait_for_function('window.__photoMeta'); return q
            join = "([u, k]) => { localStorage.setItem('pm.syncUrl', u); localStorage.setItem('pm.syncKey', k); return __photoMeta.syncNow({ quiet: true }); }"
            q = await pc(); await q.evaluate("localStorage.setItem('pm.theme', 'light')"); await q.evaluate(join, [SCRIPT, KEY]); await q.wait_for_timeout(3500)
            assert await has(q, 'c', 'rome.jpg', 'tags', 'a|b') and (await q.evaluate("__photoMeta.lib().autotags['reglages|pc'].v['pm.theme']")) == 'light'
            q2 = await pc(); await q2.evaluate(join, [SCRIPT, KEY]); await q2.wait_for_selector('.toast:has-text("réglages")'); await q2.wait_for_timeout(1500)
            assert (await q2.evaluate("__photoMeta.lib().autotags['reglages|pc'].v['pm.theme']")) == 'light'
            await q2.evaluate('window.__old = 1'); await q2.click('.toast .tact'); await q2.screenshot(path='tests/output/filebackup_pc.png')
            await q2.click('.sheetbtn:has-text("Reprendre les réglages")'); await q2.click('dialog.ask .sheetbtn:has-text("Reprendre")'); await q2.wait_for_function("!window.__old && window.__photoMeta")
            assert await q2.evaluate("localStorage.getItem('pm.theme')") == 'light'
            # both sides put something aside before meeting: nothing is lost
            await pg.evaluate("__photoMeta.ignAdd('c', [[{ name: 'Rome.jpg' }, 'gps', 'tel']])"); await q.wait_for_timeout(1100); await q.evaluate("__photoMeta.ignAdd('c', [[{ name: 'x.jpg' }, 'gps', 'pc']])")
            for x in (pg, q, pg, q): await x.evaluate('__photoMeta.syncNow({ quiet: true })'); await x.wait_for_timeout(1800)
            for x in (pg, q): assert await has(x, 'c', 'x.jpg', 'gps', 'pc') and await has(x, 'c', 'rome.jpg', 'gps', 'tel') and await has(x, 'c', 'rome.jpg', 'tags', 'a|b')
            # empty app (installed again): the file is found in the folder, not written over; restored
            async def again():
                x = await phone(); await x.evaluate("(t) => __mockFs.set('Photos-meta sauvegarde.json', { data: new TextEncoder().encode(t), mtime: 1 })", text)
                await x.click('#btn-more'); await x.click('#file-row [data-k="dir"]'); await x.wait_for_selector('dialog[open]:has-text("Une sauvegarde existe")'); await x.evaluate('window.__old = 1'); return x
            r = await again(); await r.evaluate("localStorage.setItem('pm.alb.dates', '{\"DCIM/B\":\"2022-01-02\"}')"); await r.screenshot(path='tests/output/filebackup_found.png')
            assert await r.evaluate(FILE) == text and await r.evaluate('__photoMeta.fileBackup()') is False
            await r.click('dialog[open] .sheetbtn:has-text("Compléter")'); await r.wait_for_function("!window.__old && window.__photoMeta"); assert await r.evaluate("localStorage.getItem('pm.theme')") == 'dark'; await opened(r)
            assert json.loads(await r.evaluate("localStorage.getItem('pm.alb.dates')")) == {'DCIM/A': '2020-01-02', 'DCIM/B': '2022-01-02'}
            assert NEW(await r.evaluate('__photoMeta.lib().autotags')); assert await has(r, 'c', 'rome.jpg', 'tags', 'a|b') and await r.evaluate("[!!__photoMeta.lib().tags['Lieu/Oslo'], __photoMeta.ignGet('d', 'lyon.jpg|p4.jpg'), __photoMeta.lib().autotags['dossier|same|x'].k]") == [True, 1, 'x']
            # all replaced: what was added since goes
            r = await again(); await r.evaluate("__photoMeta.libPut('tags', 'Lieu/Nouveau'); localStorage.setItem('pm.theme', 'light')")
            await r.click('dialog[open] .sheetbtn:has-text("Tout remplacer")'); await r.click('dialog.ask .sheetbtn:has-text("Tout remplacer")'); await r.wait_for_function("!window.__old && window.__photoMeta"); assert await r.evaluate("localStorage.getItem('pm.theme')") == 'dark'; await opened(r)
            assert await r.evaluate("[__photoMeta.lib().tags['Lieu/Nouveau'].del, !!__photoMeta.lib().tags['Lieu/Oslo'].del]") == [1, False]
            assert not errs, errs
            print('OK t_filebackup'); await b.close()
    finally: srv.kill()
asyncio.run(main())
