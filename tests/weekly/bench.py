# Speed of the analyses (files of tests/output/bench, make_files.py), nothing else running: faces (faceScanRun, workers must start: no
# « face workers » in the console), file check (checkRun, healthy files and files with warnings), folder read (first, again).
# Keeps faces (frames, descriptors) and check results to compare two versions.
# Usage (repo root, tests/ served on 8765): python3 tests/weekly/bench.py PAGE_URL OUT.json
#        python3 tests/weekly/bench.py --compare BEFORE.json AFTER.json   → times side by side; exit status 1 if the results differ
import asyncio, json, os, sys, time
if sys.argv[1] == '--compare':
    a, b = (json.load(open(f)) for f in sys.argv[2:4]); diff = []
    print(f"faces  {a['faces']['ms'] / a['faces']['n']:.0f} → {b['faces']['ms'] / b['faces']['n']:.0f} ms a photo")
    for k in ('check_ok', 'check_warn'): print(f"{k}  {a[k]['ms'] / a[k]['n']:.0f} → {b[k]['ms'] / b[k]['n']:.0f} ms a file")
    print(f"read  first {a['read']['first']:.2f} → {b['read']['first']:.2f} s, again {a['read']['again']:.2f} → {b['read']['again']:.2f} s")
    for n, l in a['faces']['faces'].items():
        m = b['faces']['faces'].get(n) or []
        if [f['box'] for f in l] != [f['box'] for f in m] or any(max(abs(x - y) for x, y in zip(f['d'] or [0], g['d'] or [0])) > 0.002 for f, g in zip(l, m)): diff.append('faces ' + n)
    for k in ('check_ok', 'check_warn'):
        for n, r in a[k]['fchk'].items():
            if json.dumps({**(r or {}), 'h': 0}, sort_keys=True) != json.dumps({**(b[k]['fchk'].get(n) or {}), 'h': 0}, sort_keys=True): diff.append(k + ' ' + n)
    print('results', 'SAME' if not diff else 'DIFFERENT ' + ', '.join(diff)); sys.exit(bool(diff))
from playwright.async_api import async_playwright
URL, OUT = sys.argv[1], sys.argv[2]
B = 'tests/output/bench/'
LOAD = """async ([dir, names]) => {
  const root = await navigator.storage.getDirectory();
  const d = await root.getDirectoryHandle(dir.replace('/', '_'), { create: true });
  for (const n of names) { const buf = await (await fetch('output/bench/' + dir + '/' + n)).arrayBuffer();
    const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close(); }
  window.__d = d; }"""
async def page(b, logs):
    ctx = await b.new_context(viewport={'width': 1300, 'height': 900})
    pg = await ctx.new_page()
    pg.on('console', lambda m: logs.append(m.text))
    pg.on('pageerror', lambda e: logs.append('PAGEERROR ' + str(e)))
    await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
    await pg.evaluate("localStorage.setItem('pm.faceAuto', '0'); localStorage.setItem('pm.checkAuto', '0')")
    await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
    await pg.evaluate("__photoMeta.engines()")
    return ctx, pg
async def opened(pg, d, names):
    await pg.evaluate(LOAD, [d, names])
    t = time.time()
    await pg.evaluate("__photoMeta.loadFolder(window.__d)")
    await pg.wait_for_function(f"__photoMeta.state.items.length === {len(names)} && __photoMeta.state.items.every(i => i.meta) && !__photoMeta.state.loading", timeout=600000, polling=50)
    return time.time() - t
async def main():
    res = {}; logs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-gpu'])
        # faces
        names = sorted(os.listdir(B + 'faces'))
        ctx, pg = await page(b, logs); await opened(pg, 'faces', names)
        r = await pg.evaluate("""async () => { const m = __photoMeta, l = await m.facePending(), t0 = performance.now(); await m.faceScanRun(l);
            const ms = performance.now() - t0;
            return { n: l.length, ms, faces: Object.fromEntries(m.state.items.map(it => [it.name, (it.faceScan || []).map(f => ({ box: [f.x, f.y, f.w, f.h].map(v => Math.round(v * 1e4) / 1e4), d: f.desc ? Array.from(f.desc).slice(0, 128).map(v => Math.round(v * 1e3) / 1e3) : null }))])) }; }""")
        res['faces'] = r; print('faces', r['n'], 'photos', round(r['ms']), 'ms', round(r['ms'] / r['n']), 'ms/photo', sum(len(v) for v in r['faces'].values()), 'faces')
        await ctx.close()
        # check
        for d in ('ok', 'warn'):
            names = sorted(os.listdir(B + d))
            ctx, pg = await page(b, logs); await opened(pg, d, names)
            r = await pg.evaluate("""async () => { const m = __photoMeta, t0 = performance.now(); await m.checkRunAll(); const ms = performance.now() - t0;
                return { n: m.state.items.length, ms, fchk: Object.fromEntries(m.state.items.map(it => [it.name, it.fchk || null])) }; }""")
            res['check_' + d] = r; print('check', d, r['n'], 'files', round(r['ms']), 'ms', round(r['ms'] / r['n']), 'ms/file')
            await ctx.close()
        # folder read, first and again
        names = sorted(os.listdir(B + 'read'))
        ctx, pg = await page(b, logs); t1 = await opened(pg, 'read', names)
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate("__photoMeta.engines()")
        await pg.evaluate("async () => { const root = await navigator.storage.getDirectory(); window.__d = await root.getDirectoryHandle('read'); }")
        t = time.time(); await pg.evaluate("__photoMeta.loadFolder(window.__d)")
        await pg.wait_for_function(f"__photoMeta.state.items.length === {len(names)} && __photoMeta.state.items.every(i => i.meta) && !__photoMeta.state.loading", timeout=600000, polling=50)
        t2 = time.time() - t
        res['read'] = {'n': len(names), 'first': t1, 'again': t2}; print('read', len(names), 'files first', round(t1, 2), 's again', round(t2, 2), 's')
        await ctx.close(); await b.close()
    res['logs'] = [l for l in logs if 'face workers' in l or 'PAGEERROR' in l or 'rror' in l][:50]
    print('logs', res['logs'][:10])
    json.dump(res, open(OUT, 'w'))
asyncio.run(main())
