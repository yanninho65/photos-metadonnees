"""Speed of « Vérifier » on a phone full of problems (36,000 photos), CPU slowed down like a phone. For each tap: time to the
next picture on screen, then the longest freeze in the seconds that follow.
Usage: python3 tests/e2e/t_checkperf.py http://localhost:8765/apk.html [photos] [cpu slowdown] [--measure] [--prof=label]"""
import asyncio, json, sys, functools
print = functools.partial(print, flush=True)
from playwright.async_api import async_playwright
import perfdata
A = [a for a in sys.argv[1:] if not a.startswith('--')]
URL = A[0] if A else 'http://localhost:8765/apk.html'
N = int(A[1]) if len(A) > 1 else 36000
CPU = float(A[2]) if len(A) > 2 else 4
PROF = [a[7:] for a in sys.argv if a.startswith('--prof=')]
LIMIT = 1500

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True, user_agent=perfdata.UA)
        pg = await perfdata.phone(ctx, URL, N); errs = []; res = {}
        pg.on('pageerror', lambda e: errs.append(str(e)))
        cdp = await ctx.new_cdp_session(pg); await cdp.send('Emulation.setCPUThrottlingRate', {'rate': CPU})
        await pg.evaluate("() => { window.__long = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.__long.push(Math.round(e.duration)))).observe({ type: 'longtask' }); }")
        async def tap(label, js, until='true', rest=1500):
            if label in PROF: await perfdata.prof_start(cdp)
            await pg.evaluate('window.__long = []')
            r = await pg.evaluate("""async ([js, until]) => { const two = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), t = performance.now();
                (0, eval)(js); await two(); const first = performance.now() - t; while (!(0, eval)(until)) { if (performance.now() - t > 120000) throw new Error('never: ' + until); await new Promise(r => setTimeout(r, 30)); } await two(); return [first, performance.now() - t].map(Math.round); }""", [js, until])
            await pg.wait_for_timeout(rest); long = await pg.evaluate('Math.max(0, ...window.__long)')
            res[label] = r + [long]; print(f'{r[0]:6d} ms first  {r[1]:6d} ms done  {long:6d} ms longest freeze   {label}')
            if label in PROF: await perfdata.prof_stop(cdp, label)
        D = "document.querySelector('#checkdlg')"
        full = f"!!{D} && {D}.open && {D}.querySelectorAll('.fsec').length > 3 && !/Vérification/.test({D}.querySelector('.sheethead').textContent) && !__photoMeta.checkBusy?.()"
        row = lambda k, n=1: f"{D}.querySelector('[data-k=\"{k}\"] li:nth-child({n}) .ckfix button')"
        await tap('open', "__photoMeta.openCheck()", full, 3000)
        print('   ', await pg.evaluate(f"[{D}.querySelector('.sheethead').innerText.replace(/\\n/g, ' '), ...[...{D}.querySelectorAll('.fsec')].map(s => s.dataset.k + ' ' + (s.querySelector('.cnt') || {{}}).textContent)].join(' | ')"))
        await tap('correct one', row('c-title') + '.click()')
        await tap('correct another', row('c-title') + '.click()')
        await tap('correct a keyword', row('auto-year') + '.click()')
        await tap('ignore one', f"{D}.querySelector('[data-k=\"auto-year\"] li .more').click()")
        await tap('more rows', f"[...{D}.querySelectorAll('[data-k=\"c-title\"] > button')].pop().click()")
        await tap('fold a kind', f"{D}.querySelector('[data-k=\"c-title\"] .flabel').click()")
        await tap('unfold it', f"{D}.querySelector('[data-k=\"c-title\"] .flabel').click()")
        await tap('fold all', f"{D}.querySelector('[data-k=foldall]').click()"); await tap('unfold all', f"{D}.querySelector('[data-k=foldall]').click()")
        await tap('minor shown', "document.querySelector('#btn-ckminor').click()")
        await tap('correct a whole kind', f"{D}.querySelector('[data-k=\"auto-year\"] [data-all=fix]').click()", rest=3000)
        await tap('ignore a whole kind', f"[...{D}.querySelectorAll('[data-k=\"c-title\"] .cktools button')].find(b => /ignorer/i.test(b.textContent)).click()")
        await tap('see a photo', f"{D}.querySelector('[data-k=\"auto-city\"] .ckthumb').click()", f"!{D}", 2500)
        await tap('back to Vérifier', "__photoMeta.back()", full, 2500)
        await tap('see all of a kind', f"[...{D}.querySelectorAll('[data-k=\"auto-city\"] .cktools button')].pop().click()", f"!{D}", 2500)
        await tap('back again', "__photoMeta.back()", full, 2500)
        await tap('close', f"{D}.close()"); await tap('open again', "__photoMeta.openCheck()", full, 2500); await pg.evaluate(f"{D}.close()")
        await tap('one photo', "__photoMeta.openCheck(null, __photoMeta.state.items[100])", f"!!{D}", 2500); await pg.evaluate(f"{D}.close()")
        await tap('ten selected', "__photoMeta.state.selected.clear(); __photoMeta.openCheck(null, null, __photoMeta.state.items.slice(200, 210))", f"!!{D} && !/Vérification/.test({D}.textContent)", 2500)
        await tap('ten: correct one', f"{D}.querySelector('li .ckfix button').click()"); await pg.evaluate(f"{D}.close()")
        await tap('all selected', "__photoMeta.openCheck(null, null, [...__photoMeta.state.items])", f"!!{D} && !/Vérification/.test({D}.textContent)", 4000)
        print('errors', errs); assert not errs, errs
        if '--measure' not in sys.argv:
            slow = {k: v for k, v in res.items() if v[0] > LIMIT * (3 if 'whole' in k else 1)}; assert not slow, f'too slow (> {LIMIT} ms): {slow}'
        await b.close()
asyncio.run(main())
