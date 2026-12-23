"""« Doublons » in the Android app (mock bridge): search told to the app (notification), pause / go / stop, gone on with
its window closed, result kept, taken over off screen (?nuit=1&quoi=dups) with its own scope, gone on with at the next opening.
Usage: python3 tests/e2e/t_dupjob.py http://localhost:8765/apk.html"""
import asyncio, io, json, random, sys, time
from urllib.parse import urlparse, parse_qs
from PIL import Image
from playwright.async_api import async_playwright
APK = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
random.seed(4); N = 40; M = '__photoMeta'
def pic(i):
    im = Image.new('RGB', (8, 6)); im.putdata([tuple(random.randrange(256) for _ in range(3)) for _ in range(48)])
    b = io.BytesIO(); im.resize((320, 240)).save(b, 'JPEG'); return b.getvalue()
data = [pic(i) for i in range(N)]; data[1] = data[0]; data[31] = data[30]
def rel(i): return 'DCIM/Camera/' if i < 25 else 'DCIM/Autre/'
rows = [[i + 1, f'mock:{rel(i)}{i}.jpg', rel(i), f'{i}.jpg', 'image/jpeg', len(d), 1766000000 + i, 0, 0, 0, 0, i + 1, {}] for i, d in enumerate(data)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []; seen = []
        async def phone(extra=''):
            ctx = await b.new_context(viewport={'width': 412, 'height': 900})
            await ctx.add_init_script(path='tests/e2e/mock_native.js')
            await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': N}) + ';' + extra)
            await ctx.add_init_script(script='''(async () => { if (!location.href.startsWith('http')) return; while (!window.__mockFs) await new Promise(r => setTimeout(r, 5));
              for (const [n, d] of %s) __mockFs.set(n, { data: Uint8Array.from(d), mtime: 1766000000000 }); })();''' % json.dumps([[r[2] + r[3], list(d)] for r, d in zip(rows, data)]))
            async def serve(r):
                n = parse_qs(urlparse(r.request.url).query)['u'][0].split('/')[-1]; seen.append(n); await asyncio.sleep(0.25)
                try: await r.fulfill(status=200, content_type='image/jpeg', body=data[int(n[:-4])])
                except Exception: pass # page left meanwhile
            await ctx.route('**/fs/thumb*', serve)
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await opened(pg); return ctx, pg
        async def opened(pg):
            await pg.goto(APK); await pg.wait_for_function(f'window.{M} && {M}.state.phone && {M}.state.items.length === {N}', timeout=30000)
        jobs = lambda pg: pg.evaluate("(window.__mockJobs || []).filter(j => j.kind === 'dups')")
        go = '#btn-dupgo'; done = f'!{M}.dup.run'; prints = "parseInt((document.querySelector('#duprun') || {textContent: ''}).textContent.replace('Analyse ', '')) || 0"
        ctx, pg = await phone()
        await pg.evaluate(f'{M}.openDups()'); await pg.click(go); await pg.wait_for_function(prints + ' >= 4')
        # paused, told in the window, going on
        await pg.evaluate("__photoMetaJob('pause', 'téléphone chaud')"); await pg.wait_for_timeout(1000)
        assert await pg.inner_text('#duprun') == 'En pause : téléphone chaud'; n = len(seen); await pg.wait_for_timeout(1000); assert len(seen) == n
        await pg.screenshot(path='tests/output/dupjob_pause.png')
        await pg.evaluate("__photoMetaJob('go')"); await pg.wait_for_function(prints + ' >= 8')
        # Arrêter in the notification
        await pg.evaluate("__photoMetaJob('stop')"); await pg.wait_for_function(done); j = await jobs(pg); print('stopped', j[0], j[-1])
        assert j[0]['total'] >= 10 and j[0]['phone'] and j[-1]['state'] == 'end' and 'note' not in j[-1] and await pg.query_selector(go), j
        # again, window closed: goes on, result told and kept
        await pg.click(go); await pg.wait_for_function(f'{M}.dup.run'); await pg.evaluate("document.querySelector('#dupdlg').close()")
        assert await pg.evaluate(f'!!{M}.dup.run && !{M}.dup.run.stop')
        await pg.wait_for_selector('.toast:has-text("Doublons : 2 groupes")', timeout=60000); j = await jobs(pg); print('closed', j[-1])
        assert j[-1]['note'] == '2 groupes' and j[-1]['done'] == N and any(x.get('step') for x in j), j
        assert await pg.evaluate("localStorage.getItem('pm.dup.scope')") is None
        await pg.click('.toast .tact'); await pg.wait_for_selector('#dupdlg .plist .card'); assert '2 groupes' in await pg.inner_text('#dupdlg')
        await pg.screenshot(path='tests/output/dupjob_result.png'); await pg.evaluate("document.querySelector('#dupdlg').close()")
        # everything known already: no notification; the next opening asks again
        await pg.wait_for_function(f'!{M}.dup.dlg'); k = len(await jobs(pg)); await pg.evaluate(f'{M}.openDups()'); await pg.click(go); await pg.wait_for_function(f'{M}.dup.pairs && {done}'); assert len(await jobs(pg)) == k
        await ctx.close()
        # app closed in the middle: only the folder searched is prepared off screen, whatever the night settings
        ctx, pg = await phone(); await pg.evaluate("localStorage.setItem('pm.dupAuto', '0')")
        await pg.evaluate(f"{M}.dup.folders = ['DCIM/Autre/*']; {M}.openDups()")
        await pg.click('#dupby [data-by=folder]'); assert '(15 photos)' in await pg.inner_text(go), await pg.inner_text(go)
        await pg.click(go); await pg.wait_for_function(prints + ' >= 2'); seen.clear()
        await pg.goto(f'{APK}?nuit=1&fin={int(time.time() * 1000) + 600000}&quoi=dups'); await pg.wait_for_function('window.__mockNight', timeout=60000)
        r = await pg.evaluate('window.__mockNight'); j = await jobs(pg); print('off screen', r, j[-1]); assert r['d'] == 15 and not r['more'] and 'prête' in j[-1]['note'], r
        assert all(int(n[:-4]) >= 25 for n in seen), seen; await ctx.close()
        # reopened before the end: the search goes on in the page
        ctx, pg = await phone("window.__mockResume = ['dups']; if (location.href.startsWith('http')) localStorage.setItem('pm.dup.scope', JSON.stringify({ by: 'folder', folders: ['DCIM/Autre/*'] }));")
        await pg.wait_for_selector('.toast:has-text("Doublons : 1 groupe")', timeout=60000)
        assert not errs, errs; await b.close(); print('OK dupjob')
asyncio.run(main())
