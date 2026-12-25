"""Stopping what runs without the notification (Android app, mock bridge): « Arrêter » on the save button (photo in progress finished, the
rest pending), beside the title for the analyses, also while they are paused; questions asked before anything is read; photos read by lots;
notifications blocked → told once. Usage: python3 tests/e2e/t_stopbar.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
N = 60
rows = [[i + 1, f'mock:DCIM/P{i:02}.jpg', 'DCIM/', f'P{i:02}.jpg', 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i + 1, {}] for i in range(N)]
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': N}) + ';'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {N}')
        await pg.evaluate("""async () => { const d = new Uint8Array(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer()); for (const it of __photoMeta.state.items) __mockFs.set('DCIM/' + it.name, { data: d.slice(), mtime: 1766000000000 }); }""")
        edit = lambda t: pg.evaluate(f"(() => {{ const l = __photoMeta.state.items; for (const it of l) __photoMeta.setEdit(it, 'title', '{t}'); __photoMeta.afterEdit(l); }})()")
        left = lambda: pg.evaluate("__photoMeta.state.items.filter(i => Object.keys(i.edits).length).length")
        label = lambda: pg.inner_text('#btn-save')
        jobs = lambda: pg.evaluate("(window.__mockJobs || []).filter(j => j.kind === 'saves')")
        await edit('un'); assert await label() == f'Enregistrer ({N})', await label()
        # The question comes first: nothing read nor told to the app before the answer
        await pg.evaluate('window.__mockAll = true'); await pg.click('#btn-save'); await pg.wait_for_selector('dialog.ask[open]')
        assert not await jobs() and await pg.evaluate("__photoMeta.state.items.every(i => i.meta.light)")
        await pg.click('dialog.ask[open] .cancel'); await pg.wait_for_function('!__photoMeta.state.saving'); assert await left() == N and await label() == f'Enregistrer ({N})'
        # Stopped from its own button
        await pg.click('#btn-save'); await pg.click('dialog.ask[open] .sheetbtn:not(.cancel)')
        await pg.wait_for_function("/^Arrêter · [3-9]/.test(document.querySelector('#btn-save').innerText)", timeout=60000, polling=5); print(await label())
        assert await pg.locator('#btn-pending').is_visible() and await pg.locator('#btn-revert').is_hidden() and await pg.evaluate("__photoMeta.state.items.filter(i => i.meta.light).length") == N - 24
        await pg.screenshot(path='tests/output/stop_save.png'); await pg.click('#btn-save')
        await pg.wait_for_function('!__photoMeta.state.saving', timeout=60000); n = await left(); j = await jobs(); print('left', n, j[-1]); assert 0 < n < N - 2 and j[-1]['done'] == N - n and j[-1]['state'] == 'end'
        assert await label() == f'Enregistrer ({n})' and await pg.is_visible('#btn-pending') and await pg.is_enabled('#btn-save')
        t = ' '.join(await pg.eval_on_selector_all('.toast', 'l => l.map(x => x.innerText)')); assert f'{n} à enregistrer' in t, t
        # Then to its end
        await pg.click('#btn-save'); await pg.click('dialog.ask[open] .sheetbtn:not(.cancel)'); await pg.wait_for_function('!__photoMeta.state.saving && !document.body.classList.contains("dirty")', timeout=90000); assert await left() == 0
        assert not await pg.is_visible('#savegroup')
        # An analysis: beside the title, also while paused
        assert not await pg.is_visible('#btn-stop'); D = 'n => __photoMeta.state.items.forEach(i => { i.fp = null; })'
        await pg.evaluate(D, 0); await pg.evaluate("__photoMetaJob('pause', 'téléphone chaud'); window.__p = __photoMeta.checkFiles(__photoMeta.state.items); 0")
        await pg.wait_for_selector('#btn-stop:visible'); await pg.wait_for_timeout(500); assert 'téléphone chaud' in await pg.inner_text('#busy'), await pg.inner_text('#busy')
        await pg.screenshot(path='tests/output/stop_check.png'); await pg.click('#btn-stop'); print('checked', await pg.evaluate('__p')); assert not await pg.is_visible('#btn-stop') and await pg.inner_text('#busy') == ''
        await pg.evaluate("__photoMetaJob('go')")
        # Notifications blocked by Android
        await pg.evaluate('PhotosMetaApk.onNotif()'); await pg.click('.toast:has-text("Notifications bloquées") .tact')
        assert not errs, errs
        await b.close(); print('t_stopbar OK')
asyncio.run(main())
