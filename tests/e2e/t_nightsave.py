"""Saves put off to the next charge (Android app): the choice at « Enregistrer », the list (added to, changed, one photo saved at once, taken back), kept
when the app is closed or updated; the night's page writes them: photo deleted since, changed since, one in error, MediaStore made anew; result told, undone.
Usage: python3 tests/e2e/t_nightsave.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
N = 10
IDX = {'rows': [[i + 1, f'mock:DCIM/{i + 1}', 'DCIM/', f'P{i:02}.jpg', 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i + 1, {}] for i in range(N)], 'gone': [], 'excl': [], 'seq': N}
ASK = 'dialog.ask[open] .sheetbtn:has-text("%s")'
STATE = "() => ({ idx: __mockIndex, fs: [...__mockFs].filter(([k, f]) => f.data).map(([k, f]) => [k, [...f.data]]) })"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True); errs = []
        keep = {'idx': IDX, 'fs': []}
        async def page(q='', more=''):
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.add_init_script(path='tests/e2e/mock_native.js')
            await pg.add_init_script(f"window.__mockIndex = {json.dumps(keep['idx'])}; window.__mockAll = true; window.__mockNightSave = true; for (const [k, d] of {json.dumps(keep['fs'])}) __mockFs.set(k, {{ data: new Uint8Array(d), mtime: 1766000000000 }}); {more}")
            await pg.goto(URL + q); return pg
        async def opened(n=N, more=''):
            pg = await page('', more); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {n}'); await pg.wait_for_timeout(700); return pg
        async def closed(pg): keep.update(await pg.evaluate(STATE)); await pg.close(run_before_unload=False)
        async def night(more='', later=1):
            # The clock of the page: tomorrow at 23:00
            pg = await page(f'?nuit=1&fin={int(time.time() * 1000) + later * 864e5 * 2 + 6e8:.0f}', "{ const D = Date, d = new D(); d.setDate(d.getDate() + %d); d.setHours(23, 0, 0, 0); const o = d - D.now(); window.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(D.now() + o); } static now() { return D.now() + o; } }; }" % later + more)
            await pg.wait_for_function('window.__mockNight', timeout=120000); r = await pg.evaluate('({ ...__mockNight, at: window.__mockSavesAt })'); await closed(pg); return r
        edit = lambda pg, i, f, v: pg.evaluate("([i, f, v]) => { const l = __photoMeta.state.items.filter(x => i.includes(x.mid)); for (const it of l) __photoMeta.setEdit(it, f, v); __photoMeta.afterEdit(l); }", [i, f, v])
        async def save(pg, how): await pg.click('#btn-save'); await pg.click(ASK % how); await pg.wait_for_function('!__photoMeta.state.saving', timeout=60000)
        entries = lambda pg: pg.evaluate("__photoMeta.nqAll().then(l => l.map(e => [e.k, e.edits, e.err || '', !!e.gone]))")
        has = lambda i, t: t.encode() in bytes(dict(keep['fs'])[f'DCIM/{i}'])
        pg = await opened()
        await pg.evaluate("async () => { localStorage.setItem('pm.faceAuto', '0'); localStorage.setItem('pm.checkAuto', '0'); localStorage.setItem('pm.dupAuto', '0'); const d = new Uint8Array(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer()); for (const r of __mockIndex.rows) __mockFs.set(r[1].slice(5), { data: d.slice(), mtime: 1766000000000 }); }")
        first = [d for k, d in (await pg.evaluate(STATE))['fs']][0]
        # Tonight: 1-6; nothing written, nothing left to validate
        await edit(pg, [1, 2, 3, 4, 5, 6], 'title', 'titre-nuit'); await pg.click('#btn-save'); await pg.wait_for_selector(ASK % 'prochaine charge'); await pg.screenshot(path='tests/output/night_ask.png')
        await pg.click(ASK % 'prochaine charge'); await pg.wait_for_function('__photoMeta.nq.items.size === 6'); await pg.wait_for_timeout(500)
        assert not await pg.evaluate("document.body.classList.contains('dirty')"); assert await pg.is_visible('#act-night') and await pg.inner_text('#act-night .n') == '6'
        at = await pg.evaluate('window.__mockSavesAt'); print('planned', time.ctime(at / 1000)); assert at
        assert not await pg.evaluate("__mockLog.some(l => l.startsWith('writeBegin'))")
        await pg.screenshot(path='tests/output/night_grid.png')
        # One saved at once meanwhile, another photo added later
        await edit(pg, [7], 'title', 'titre-jour'); await save(pg, 'maintenant'); await pg.wait_for_function("__mockLog.some(l => l.startsWith('writeEnd'))"); assert len(await entries(pg)) == 6
        await edit(pg, [8], 'tags', ['Lieux/Ici']); await save(pg, 'prochaine charge'); assert len(await entries(pg)) == 7
        # Entries of an older version (due at 22:00, no « late »): same list, to write at once; battery level kept
        assert await pg.evaluate('__mockSavesAt <= Date.now()')
        await pg.evaluate('''async () => { const l = await __photoMeta.nqAll(), t = Date.now() + 5 * 864e5; await __photoMeta.idb('readwrite', s => { for (const e of l) s.put({ ...e, due: t }, 'night:' + e.k); }); }''')
        await pg.evaluate("document.querySelector('#btn-more').click()"); await pg.click('#btn-night'); assert await pg.input_value('#charge-level') == '50'
        await pg.select_option('#charge-level', '70'); await pg.wait_for_function('__mockIndex.level === 70'); await pg.screenshot(path='tests/output/night_level.png')
        assert (await pg.evaluate('__photoMeta.settingsNow()'))['level'] == 70; await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        # App closed (or updated): found again; a change is validated again, given up = back to the night's
        await closed(pg); assert has(7, 'titre-jour') and not has(1, 'titre-nuit'); pg = await opened(); await pg.wait_for_function('__photoMeta.nq.items.size === 7'); await pg.wait_for_timeout(500); assert await pg.evaluate('__mockSavesAt > 0 && __mockSavesAt <= Date.now()')
        assert not await pg.evaluate("document.body.classList.contains('dirty')")
        await edit(pg, [1], 'desc', 'encore'); assert await pg.evaluate("__photoMeta.state.items.filter(__photoMeta.isDirty).length") == 1
        await pg.click('#btn-revert'); await pg.click('dialog.ask[open] .sheetbtn:not(.cancel)'); await pg.wait_for_timeout(300)
        assert await pg.evaluate("JSON.stringify(__photoMeta.state.items.find(i => i.mid === 1).edits)") == '{"title":"titre-nuit"}'
        await edit(pg, [1], 'desc', 'encore'); await save(pg, 'prochaine charge'); assert dict((k, e) for k, e, *_ in await entries(pg))[1] == {'title': 'titre-nuit', 'desc': 'encore'}
        # The list: one change taken back, one photo saved now
        await pg.wait_for_timeout(300); await pg.click('#act-night'); await pg.wait_for_selector('#pendnight'); await pg.screenshot(path='tests/output/night_list.png'); print(await pg.inner_text('#pendnight'))
        await pg.click('#pendlg .card2:has-text("P01.jpg") button:has-text("Tout annuler")'); await pg.wait_for_function('__photoMeta.nq.items.size === 6')
        await pg.click('#pendlg .card2:has-text("P00.jpg") li:has-text("encore") button.more'); await pg.wait_for_timeout(400); assert dict((k, e) for k, e, *_ in await entries(pg))[1] == {'title': 'titre-nuit'}
        await pg.click('#pendlg .card2:has-text("P02.jpg") button[title="Enregistrer cette photo maintenant"]'); await pg.wait_for_function('!__photoMeta.state.saving && __photoMeta.nq.items.size === 5', timeout=60000)
        await pg.click('#pendlg .frow >> text=Fermer')
        # Left for the night: 1 4 5 6 8. 4 deleted by the gallery, 8 got a keyword from another app
        await closed(pg); assert has(3, 'titre-nuit') and not has(2, 'titre-nuit')
        r = [x for x in keep['idx']['rows'] if x[0] == 4][0]; keep['idx']['rows'].remove(r); keep['fs'] = [x for x in keep['fs'] if x[0] != 'DCIM/4']
        pg = await page(); await pg.wait_for_function('window.__photoMeta && __photoMeta.state.items.length === 9')
        other = await pg.evaluate("""async () => { const x = window.PhotosMetaApk, h = x.mediaHandle({ uri: 'mock:DCIM/8', name: 'P07.jpg' }); await __photoMeta.engines();
          const r = await __photoMeta.et().call({ type: 'write', file: await h.getFile(), ext: 'jpg', args: ['-XMP-digiKam:TagsList=Autre/Ailleurs', '-XMP-lr:HierarchicalSubject=Autre|Ailleurs', '-XMP-dc:Subject=Ailleurs'] }); return [...new Uint8Array(r.buf)]; }""")
        await pg.close(); keep['fs'] = [[k, other if k == 'DCIM/8' else d] for k, d in keep['fs']]
        r = await night('', 0)
        BAD = "document.addEventListener('DOMContentLoaded', () => { const a = window.PhotosMetaApk, w = a.writeMedia; a.writeMedia = (m, b) => m.endsWith('/5') && !window.__fine ? Promise.reject(new Error('refusé')) : w(m, b); });"
        print('night', r); assert r['s'] == 4 and not r['more'], r
        assert has(1, 'titre-nuit') and has(5, 'titre-nuit') and has(6, 'titre-nuit') and has(8, 'Autre/Ailleurs') and has(8, 'Lieux/Ici'); assert r['at'] == 0, r
        # In the morning: told, undone at once
        pg = await opened(9); t = await pg.inner_text('.toast:has-text("Pendant la charge")'); print(t); assert '4 photos enregistrées' in t and '1 photo introuvable' in t
        assert not await pg.evaluate('__photoMeta.nq.items.size'); assert not await pg.is_visible('#act-night')
        await pg.click('.toast:has-text("Pendant la charge") button'); await pg.click(ASK % 'Remettre'); await pg.wait_for_selector('.toast:has-text("Enregistrement annulé")', timeout=60000)
        await closed(pg); assert not has(1, 'titre-nuit') and dict(keep['fs'])['DCIM/1'] == first
        # One in error: kept with its reason for the next night; ids changed by a new MediaStore; time over in the middle; not due
        pg = await opened(9); await edit(pg, [1, 5, 6], 'title', 'seconde'); await save(pg, 'prochaine charge'); await closed(pg)
        r = await night(BAD, 0); print('error', r); assert r['s'] == 2 and r['at'] > 0 and not r['more'], r
        pg = await opened(9); t = await pg.inner_text('.toast:has-text("Pendant la charge")'); assert '1 en erreur' in t, t; await pg.click('.toast:has-text("Pendant la charge") button'); await pg.wait_for_selector('.perr'); print(await pg.inner_text('.perr')); await pg.screenshot(path='tests/output/night_err.png')
        await closed(pg); r = await night('', 0); assert r['s'] == 0, r # a while later only
        keep['idx']['media'] = 'v2'
        for x in keep['idx']['rows']: x[0] += 100; x[1] = f"mock:DCIM/{x[0]}"
        keep['fs'] = [[f"DCIM/{int(k.split('/')[1]) + 100}", d] for k, d in keep['fs']]
        r = await night('', 1); print('new ids', r); assert r['s'] == 1 and has(105, 'seconde') and not has(108, 'seconde'), r
        # The app in the background all night: its page follows; a new change made on top stays
        pg = await opened(9); await edit(pg, [101, 106], 'title', 'troisieme'); await save(pg, 'prochaine charge'); await edit(pg, [106], 'desc', 'apres')
        keep.update(await pg.evaluate(STATE)); r = await night('', 0); assert r['s'] == 2, r
        await pg.evaluate("__photoMeta.nqLoad()"); await pg.wait_for_function('!__photoMeta.nq.items.size')
        assert await pg.evaluate("JSON.stringify(__photoMeta.state.items.filter(i => Object.keys(i.edits).length).map(i => [i.mid, i.edits]))") == '[[106,{"desc":"apres"}]]'
        # No access any more: nothing lost
        await pg.click('#btn-save'); await pg.click(ASK % 'prochaine charge'); await pg.wait_for_function('__photoMeta.nq.items.size === 1'); await pg.wait_for_timeout(300); await closed(pg)
        r = await night('window.__mockAll = false;', 0); assert r['s'] == 0 and r['at'] > 0, r
        pg = await opened(9); assert 'impossible' in await pg.inner_text('.toast.error'); assert await pg.evaluate('__photoMeta.nq.items.size') == 1
        # Trash, then restored: its changes come back
        await pg.evaluate("window.__row = __mockIndex.rows.find(r => r[0] === 106); window.__file = __mockFs.get('DCIM/106'); __photoMeta.trashItems(__photoMeta.state.items.filter(i => i.mid === 106), true)"); await pg.wait_for_function('!__photoMeta.nq.items.size'); await pg.wait_for_timeout(500); assert await pg.evaluate('__mockSavesAt') == 0
        await pg.evaluate("__mockFs.set('DCIM/106', __file); __row[11] = ++__mockIndex.seq; __mockIndex.gone = []; __mockIndex.rows.push(__row); window.PhotosMetaApk.onIndex({ running: false })"); await pg.wait_for_function('__photoMeta.nq.items.size === 1')
        # A save stopped in the middle: its rest asked for tonight; « Non » leaves it pending
        await edit(pg, [101, 102, 103, 105, 107, 108, 109, 110], 'title', 'arret')
        for how in ('Non', 'prochaine charge'):
            await pg.click('#btn-save'); await pg.click(ASK % 'maintenant'); await pg.wait_for_function("/^Arrêter · [1-9]/.test(document.querySelector('#btn-save').innerText)", timeout=60000, polling=5); await pg.click('#btn-save')
            await pg.wait_for_selector('dialog.ask[open]:has-text("Garder le reste")', timeout=60000); await pg.screenshot(path='tests/output/night_stop.png'); n = await pg.evaluate("__photoMeta.state.items.filter(__photoMeta.isDirty).length"); print('stopped, left', n); assert n
            await pg.click(ASK % how); await pg.wait_for_timeout(600)
            assert await pg.evaluate("[__photoMeta.state.items.filter(__photoMeta.isDirty).length, __photoMeta.nq.items.size]") == ([n, 1] if how == 'Non' else [0, n + 1])
        # An analysis stopped: tonight although the setting is off, or not at all
        plan = lambda: pg.evaluate("JSON.parse(localStorage.getItem('pm.nightPlan') || '{}')")
        async def stop(how):
            await pg.evaluate("{ const w = window.fetch; window.fetch = async (u, o) => { if (String(u).includes('/fs/read')) await new Promise(r => setTimeout(r, 1500)); return w(u, o); }; for (const it of __photoMeta.state.items) it.fchk = null; void __photoMeta.checkRunAll(); }")
            await pg.wait_for_selector('#btn-stop:not(.hidden)'); await pg.click('#btn-stop'); await pg.click(ASK % how); await pg.wait_for_timeout(500); return await plan()
        m = await stop('Non'); print(m); assert m['checks']['on'] is False
        await pg.wait_for_selector('#btn-stop.hidden', state='attached', timeout=60000)
        m = await stop('prochaine charge'); assert m['checks']['on'] is True and await pg.evaluate('__mockSavesAt') > 0
        await closed(pg); r = await night('', 0); print('kept for tonight', r); pg = await opened(9); assert not await plan(); await closed(pg); assert r['why'] == 'ok' and r['s'] == 4 and not r['more'], r
        r = await night('', 0); assert r['why'] == 'off', r
        assert not errs, errs
        await b.close(); print('t_nightsave OK')
asyncio.run(main())
