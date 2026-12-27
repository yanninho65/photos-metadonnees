"""Long analyses in the Android app (mock bridge): progress told to the app (notification of AnalysisService.kt), pause, go
and stop asked by the app, faces and file check, taken over off screen (?nuit=1&quoi=), gone on with at the next opening.
Needs tests/fixtures/faces/sample*.jpg. Usage: python3 tests/e2e/t_jobs.py http://localhost:8765/apk.html"""
import asyncio, glob, json, os, sys, time
from playwright.async_api import async_playwright
APK = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
SRC = [os.path.basename(p) for p in sorted(glob.glob('tests/fixtures/faces/sample*.jpg'))][:4]; N = 16
NAMES = [f'P{i:02}_{SRC[i % len(SRC)]}' for i in range(N)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-gpu'])
        rows = [[i + 1, 'mock:DCIM/Camera/' + n, 'DCIM/Camera/', n, 'image/jpeg', os.path.getsize('tests/fixtures/faces/' + SRC[i % len(SRC)]), 1766000000 + i, 0, 0, 0, 0, i + 1, {}] for i, n in enumerate(NAMES)]
        files = """(async () => { if (!location.href.startsWith('http')) return; const names = %s; while (!window.__mockFs) await new Promise(r => setTimeout(r, 10));
          for (const n of names) __mockFs.set('DCIM/Camera/' + n, { data: new Uint8Array(await (await fetch('fixtures/faces/' + n.slice(4))).arrayBuffer()), mtime: 1766000000000 }); window.__mockFiles = true; })();""" % json.dumps(NAMES)
        errs = []
        async def phone(extra=''):
            ctx = await b.new_context(viewport={'width': 412, 'height': 900})
            await ctx.add_init_script(path='tests/e2e/mock_native.js')
            await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': N, 'battery': False}) + ';' + extra); await ctx.add_init_script(script=files)
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e) + str(e.stack))); await opened(pg); return ctx, pg
        async def opened(pg):
            await pg.goto(APK); await pg.wait_for_function(f'window.__mockFiles && window.__photoMeta && __photoMeta.state.phone && __photoMeta.state.items.length === {N}', timeout=30000)
        jobs = lambda pg, k: pg.evaluate("k => (window.__mockJobs || []).filter(j => j.kind === k)", k)
        pend = lambda pg: pg.evaluate("__photoMeta.facePending().then(l => l.length)")
        ctx, pg = await phone()
        # faces: told, paused, going on, stopped
        await pg.evaluate("void __photoMeta.facePending().then(l => __photoMeta.faceScanRun(l))")
        await pg.wait_for_function("__photoMeta.faceRun.done >= 2", timeout=120000)
        await pg.evaluate("__photoMetaJob('pause', 'téléphone chaud')"); await pg.wait_for_timeout(2500)
        a = await pg.evaluate("__photoMeta.faceRun.done"); await pg.wait_for_timeout(2500)
        assert a == await pg.evaluate("__photoMeta.faceRun.done") < N and 'téléphone chaud' in await pg.inner_text('#busy')
        await pg.evaluate("__photoMetaJob('go')"); await pg.wait_for_function(f"__photoMeta.faceRun.done > {a}", timeout=30000)
        await pg.evaluate("__photoMetaJob('stop')"); await pg.wait_for_function("!__photoMeta.faceRun.on", timeout=30000)
        j = await jobs(pg, 'faces'); left = await pend(pg); print('faces', j[0], j[-1], 'left', left)
        assert j[0]['total'] == N and j[0]['phone'] and j[-1]['state'] == 'end' and 0 < left < N, j
        # stopped while paused
        await pg.evaluate("void __photoMeta.facePending().then(l => __photoMeta.faceScanRun(l.concat(l, l, l)))"); await pg.wait_for_function("__photoMeta.faceRun.on")
        await pg.evaluate("__photoMetaJob('pause', 'x'); __photoMetaJob('stop')"); await pg.wait_for_function("!__photoMeta.faceRun.on", timeout=60000)
        # file check: goes on with its window closed
        await pg.evaluate("__photoMeta.openCheck()"); await pg.click('#btn-ckfiles'); await pg.evaluate("document.querySelector('#checkdlg').close()")
        await pg.wait_for_function("(window.__mockJobs || []).some(j => j.kind === 'checks' && j.state === 'end')", timeout=120000)
        j = await jobs(pg, 'checks'); print('checks', j[0], j[-1]); assert j[-1]['done'] == N, j
        # settings
        await pg.click('#btn-more'); await pg.wait_for_selector('#phone-todo [data-k="faces"]:has-text("photo")'); T = '#phone-todo > [data-k="%s"]'
        assert f'{left} photo' in await pg.inner_text(T % 'faces') and '0 photo' in await pg.inner_text(T % 'checks') and await pg.is_disabled(T % 'checks' + ' button'), await pg.inner_text('#phone-todo')
        assert 'null' not in await pg.inner_text('#phone-set'); await pg.screenshot(path='tests/output/jobs_settings.png')
        await pg.click('#btn-night'); await pg.wait_for_selector('#nightdlg #btn-battery'); assert not await pg.query_selector('#btn-notif') and await pg.locator('#nightdlg .switch input').count() == 4
        await pg.screenshot(path='tests/output/jobs_night.png'); await pg.keyboard.press('Escape')
        # app closed in the middle: the rest off screen, whatever the night settings; then found by the app
        await pg.evaluate("localStorage.setItem('pm.faceAuto', '0'); localStorage.setItem('pm.checkAuto', '0')")
        left = await pend(pg)
        await pg.goto(f'{APK}?nuit=1&fin={int(time.time() * 1000) + 600000}&quoi=faces%7Cchecks'); await pg.wait_for_function('window.__mockNight', timeout=200000)
        r = await pg.evaluate('window.__mockNight'); print('off screen', r); assert r['n'] == left and r['c'] == 0 and not r['more'], r
        assert (await jobs(pg, 'faces'))[-1]['state'] == 'end'
        await opened(pg); assert await pend(pg) == 0
        # reopened before the end: the page goes on
        ctx, pg = await phone("window.__mockResume = ['faces', 'checks'];")
        await pg.wait_for_function("(window.__mockJobs || []).some(j => j.kind === 'checks' && j.state === 'end')", timeout=200000)
        assert await pend(pg) == 0
        # what another page stored is taken when coming back
        ctx, pg = await phone(); assert await pend(pg) == N
        other = await ctx.new_page(); await opened(other)
        await other.evaluate("__photoMeta.facePending().then(l => __photoMeta.faceScanRun(l))"); await other.close()
        assert await pend(pg) == N
        await pg.evaluate("__mockIndex.facesAt = 1; document.dispatchEvent(new Event('visibilitychange'))")
        await pg.wait_for_function("__photoMeta.unknownFaces().length > 0", timeout=20000); assert await pend(pg) == 0
        assert not errs, errs
        await b.close(); print('OK jobs')
asyncio.run(main())
