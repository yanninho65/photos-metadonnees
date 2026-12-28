"""Speed of the keyword picker with a large library (2,500 keywords, 36,000 photos, CPU slowed down like a phone): open,
unfold, tick, add a name, search. Prints each time, fails when a touch is slow."""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
N, CPU, LIMIT = 36000, 4, 300
TAGS = [f'{a}/{a} {i}/{a} {i} {j}' for a in ['Lieu', 'Personnes', 'Téléphone', 'Événement', 'Animaux'] for i in range(25) for j in range(19)] + [f'Année/{y}' for y in range(1990, 2027)]
rows = [[i + 1, f'mock:DCIM/Camera/IMG_{i:05d}.jpg', 'DCIM/Camera/', f'IMG_{i:05d}.jpg', 'image/jpeg', 2000000, 1700000000 + i, 0, 4000, 3000, 0, i + 1,
    {'ExifIFD:DateTimeOriginal': f'{2015 + i % 11}:{1 + i % 12:02d}:{1 + i % 28:02d} 10:00:00', 'XMP-digiKam:TagsList': [TAGS[i % len(TAGS)], TAGS[i * 7 % len(TAGS)]]}] for i in range(N)]
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': N}) + ';'
D = '#tagpickdlg '
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True,
            user_agent='Mozilla/5.0 (Linux; Android 16; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36 PhotosMetaApk/1.0.0')
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        await ctx.route('**/fs/thumb*', lambda r: r.fulfill(status=200, content_type='image/gif', body=b'GIF89a\x01\x00\x01\x00\x00\x00\x00;'))
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
        await pg.wait_for_function(f'__photoMeta.state.items.length === {N} && document.querySelector("#grid .card")', timeout=120000)
        await pg.evaluate("t => { const M = __photoMeta; for (const x of t) M.libPut('tags', x, {}); }", TAGS); await pg.wait_for_timeout(3000)
        cdp = await ctx.new_cdp_session(pg); await cdp.send('Emulation.setCPUThrottlingRate', {'rate': CPU})
        prof = '--prof' in sys.argv; res = {}
        async def tap(label, js):
            if prof: await cdp.send('Profiler.enable'); await cdp.send('Profiler.start')
            res[label] = round(await pg.evaluate("""async (js) => { const t = performance.now(); (0, eval)(js);
                await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return performance.now() - t; }""", js)); print(label, res[label], flush=True)
            if prof:
                P = (await cdp.send('Profiler.stop'))['profile']; nodes = {n['id']: n for n in P['nodes']}; par = {c: n['id'] for n in P['nodes'] for c in n.get('children', [])}; self_, tot = {}, {}
                for s, dt in zip(P['samples'], P['timeDeltas']):
                    seen = set(); x = s; f = nodes[s]['callFrame']['functionName']; self_[f] = self_.get(f, 0) + dt
                    while x:
                        f = nodes[x]['callFrame']['functionName']
                        if f not in seen: seen.add(f); tot[f] = tot.get(f, 0) + dt
                        x = par.get(x)
                print('   self', [(k, round(v / 1000)) for k, v in sorted(self_.items(), key=lambda x: -x[1])[:7]]); print('   total', [(k, round(v / 1000)) for k, v in sorted(tot.items(), key=lambda x: -x[1])[:14]])
            await pg.wait_for_timeout(500)
        await pg.evaluate("localStorage.setItem('pm.pickOpen', JSON.stringify([]))")
        await tap('photo', "document.querySelectorAll('#grid .card')[3].click()")
        await pg.evaluate("__photoMeta.setMobileTab(true)"); await pg.wait_for_timeout(1500)
        await tap('open', "document.querySelector('#panel .pickbtn[title*=\"mots-clés\"], #panel .pickbtn[title*=\"liste des mots\"]').click()")
        q = lambda s: f"document.querySelector('{D}{s}')"
        await tap('unfold all', q('.tfold button') + '.click()')
        node = lambda t: f"[...document.querySelectorAll('{D}.node')].find(n => n.querySelector('.lbl').title === '{t}')"
        await tap('fold one', node('Lieu/Lieu 3') + ".querySelector('.tw').click()")
        await tap('unfold one', node('Lieu/Lieu 3') + ".querySelector('.tw').click()")
        await tap('tick', node('Lieu/Lieu 3/Lieu 3 5') + ".querySelector('input').click()")
        await tap('tick 2', node('Lieu/Lieu 3/Lieu 3 6') + ".querySelector('input').click()")
        await tap('add', q('[data-k=add]') + '.click()')
        for c in ['N', 'No']: await tap('type ' + c, f"(() => {{ const i = {q('.findline input')}; i.value = '{c}'; i.dispatchEvent(new Event('input')); }})()")
        await tap('create', q('[data-k=make]') + '.click()')
        await tap('search', q('[data-k=find]') + '.click()')
        await tap('type search', f"(() => {{ const i = {q('.findline input')}; i.value = '18'; i.dispatchEvent(new Event('input')); }})()")
        assert not errs, errs
        slow = {k: v for k, v in res.items() if v > (2500 if k in ('photo', 'open', 'unfold all', 'create') else LIMIT)}  # these draw everything
        assert not slow, slow
        print('OK'); await b.close()
asyncio.run(main())
