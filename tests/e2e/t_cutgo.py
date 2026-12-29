"""A save whose page Android ended (memory): goes on by itself off screen (?nuit=1&quoi=saves), or in the app opened again, without a question;
the photo cut is put back, a photo that ends the page each time does not stop the others, what « Arrêter » left is not touched.
Usage: python3 tests/e2e/t_cutgo.py http://localhost:8765/apk.html"""
import asyncio, json, sys, time
from playwright.async_api import async_playwright
from t_cutsave import INIT, DUMP, LOAD, CUT, Q, N, URL

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT); errs, fs = [], [None]
        async def page(q='', init=''):
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.on('console', lambda m: print('  ', m.text[:200]) if m.type == 'warning' else None)
            if fs[0]: await pg.add_init_script(f'({LOAD})({json.dumps(fs[0])})')
            if init: await pg.add_init_script(init)
            await pg.goto(URL + q)
            if not q: await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {N}')
            return pg
        async def closed(pg): fs[0] = await pg.evaluate(DUMP); await pg.close(run_before_unload=False)
        off = lambda init='': page(f'?nuit=1&quoi=saves&fin={int(time.time() * 1000) + 300000}', init)
        edit = lambda pg, t, a=0, z=N: pg.evaluate("([t, a, z]) => { const l = __photoMeta.state.items.filter(i => { const n = +i.name.slice(1, 3); return n >= a && n < z; }); for (const it of l) __photoMeta.setEdit(it, 'title', t); __photoMeta.afterEdit(l); }", [t, a, z])
        async def save(pg): await pg.click('#btn-save'); await pg.click('dialog.ask[open] .sheetbtn:not(.cancel)')
        titles = lambda pg, t: pg.evaluate("t => { const e = new TextEncoder().encode(t).toString(); return [...__mockFs].filter(([k, f]) => f.data && k.startsWith('DCIM/') && [...f.data].join().includes(e)).length; }", t)
        async def night(pg): await pg.wait_for_function('window.__mockNight', timeout=90000); return await pg.evaluate('__mockNight')
        cut = lambda pg: pg.wait_for_function('window.__cut', timeout=60000)
        pg = await page()
        await pg.evaluate("""async () => { const d = new Uint8Array(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer()); for (const it of __photoMeta.state.items) __mockFs.set('DCIM/' + it.name, { data: d.slice(), mtime: 1766000000000 }); }""")
        start = await pg.evaluate(DUMP)
        # Cut in the middle of the 5th photo: the rest off screen, then nothing asked, all of it undone at once
        await pg.evaluate(CUT, [5, False]); await edit(pg, 'premier'); await save(pg); await cut(pg); await closed(pg)
        pg = await off(); r = await night(pg); print(r); assert r['s'] == N - 4 and not r['more'], r
        assert await titles(pg, 'premier') == N; await closed(pg)
        pg = await page(); await pg.wait_for_timeout(1000); assert not await pg.locator(Q).count()
        assert f'{N} fichiers' in await pg.evaluate('__photoMeta.undoText()'), await pg.evaluate('__photoMeta.undoText()')
        await pg.evaluate('__photoMeta.undoLast(); 0'); await pg.click('dialog.ask[open] .sheetbtn:not(.cancel)'); await pg.wait_for_selector('.toast:has-text("Enregistrement annulé")', timeout=60000)
        assert sorted(await pg.evaluate(DUMP)) == sorted(start)
        # The same photo ends the page each time: the others are written, it is left to the app in the end
        await pg.evaluate(CUT, [3, False]); await edit(pg, 'second'); await save(pg); await cut(pg); await closed(pg)
        bad = """(() => { const t = setInterval(() => { const a = window.PhotosMetaApk; if (!a) return; clearInterval(t); const w = a.writeMedia.bind(a);
          a.writeMedia = (m, b) => { if (!m.endsWith('P07.jpg')) return w(m, b); if (b.size !== %d) { window.__cut = 1; return new Promise(() => {}); } return w(m, b); }; }, 1); })()""" % len(start[0][1])
        for i in range(3): pg = await off(bad); await cut(pg); print('page ended', i, await titles(pg, 'second')); await closed(pg)
        pg = await off(bad); r = await night(pg); print(r); assert r['s'] == 0 and not r['more'] and await titles(pg, 'second') == N - 1; await closed(pg)
        pg = await page(); await pg.wait_for_selector(Q); t = await pg.inner_text(Q); assert '1 photo ' in t, t
        await pg.click(Q + ' .sheetbtn.danger'); await pg.wait_for_timeout(300)
        # Opened again while it goes on without the app: the page takes over, no question; what « Arrêter » had left waits
        await edit(pg, 'arret', 0, 4); await save(pg); await pg.wait_for_function("/^Arrêter · [1-9]/.test(document.querySelector('#btn-save').innerText)", timeout=60000, polling=5); await pg.click('#btn-save')
        await pg.wait_for_function('!__photoMeta.state.saving', timeout=60000); await closed(pg); pg = await page(); await pg.wait_for_selector(Q); await pg.click(Q + ' .cancel'); a = await titles(pg, 'arret'); assert 0 < a < 4, a
        await pg.evaluate(CUT, [3, True]); await edit(pg, 'reprise', 4); await save(pg); await cut(pg); await closed(pg)
        pg = await page(init="window.__mockResume = ['saves'];"); await pg.wait_for_function("__photoMeta.state.saving", timeout=20000)
        assert not await pg.locator('dialog.ask[open]').count(); await pg.wait_for_function('!__photoMeta.state.saving', timeout=60000)
        assert await titles(pg, 'reprise') == N - 4 and await titles(pg, 'arret') == a
        await closed(pg); pg = await page(); await pg.wait_for_selector(Q); t = await pg.inner_text(Q); assert f'{4 - a} photo' in t, t
        # Not allowed to write without the app: nothing done, nothing lost
        await closed(pg); pg = await off('window.__mockAll = false;'); r = await night(pg); assert r['s'] == 0 and not r['more'], r
        assert not errs, errs; await b.close(); print('OK')
asyncio.run(main())
