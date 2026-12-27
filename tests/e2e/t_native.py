"""What the Android app does itself (window.__mockNative): faces, pictures, files for the check; the page takes over what the
phone cannot do; a photo nobody can analyse no longer stays « to analyse » and is listed in « Vérifier » with « Réessayer »."""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
APK = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
SRC = ['faces/sample1.jpg', 'faces/sample2.jpg', 'faces/sample3.jpg', 'PHOTO_0003.jpg', 'MOTION_0006.jpg', 'bad.jpg', 'bad2.jpg']
for n in ('bad.jpg', 'bad2.jpg'): open('tests/fixtures/' + n, 'wb').write(b'\xff\xd8\xff\xe0not a picture at all' * 40)
def index():
    return 'window.__mockIndex = ' + json.dumps({'rows': [[i + 1, 'mock:DCIM/Camera/' + n.split('/')[-1], 'DCIM/Camera/', n.split('/')[-1], 'image/jpeg', os.path.getsize('tests/fixtures/' + n), 1766000000, 0, 0, 0, 0, i + 1, {}] for i, n in enumerate(SRC)], 'gone': [], 'excl': [], 'seq': len(SRC)}) + ';'
FILES = """(async () => { if (!location.href.startsWith('http')) return; while (!window.__mockFs) await new Promise(r => setTimeout(r, 10));
  for (const n of %s) __mockFs.set('DCIM/Camera/' + n.split('/').pop(), { data: new Uint8Array(await (await fetch('fixtures/' + n)).arrayBuffer()), mtime: 1766000000000 }); window.__mockFiles = true; })();""" % json.dumps(SRC)
FACE = "window.__mockFaces = async (p) => { if (window.__engineDown) return { error: 'x', engine: true }; return /sample[12]/.test(p) ? { w: 100, h: 50, hits: [{ box: { x: 10, y: 10, width: 20, height: 20 }, desc: Array(128).fill(0.05), thumb: 'data:image/jpeg;base64,/9j/' }] } : { error: 'illisible' }; };"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-gpu']); errs = []
        async def page(extra=''):
            ctx = await b.new_context(viewport={'width': 412, 'height': 900})
            await ctx.add_init_script(path='tests/e2e/mock_native.js')
            for s in (index(), FILES, FACE, extra): await ctx.add_init_script(script=s or ';')
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(APK); await pg.wait_for_function('window.__mockFiles && window.__photoMeta && __photoMeta.state.items.length === %d' % len(SRC), timeout=30000)
            return pg
        run = "(async () => { const q = await __photoMeta.facePending(); await __photoMeta.faceScanRun(q); return { asked: q.length, left: (await __photoMeta.facePending()).length, done: __photoMeta.faceRun.done, faces: Object.fromEntries(__photoMeta.state.items.map(i => [i.name, (i.faceScan || []).length])) }; })()"
        pg = await page('window.__mockNative = { faces: 3, picture: true, check: true };')
        r = await pg.evaluate(run); print('phone', r)
        assert r['asked'] == 7 and r['left'] == 0 and r['done'] == 7 and r['faces']['sample1.jpg'] == 1 and r['faces']['sample3.jpg'] > 1, r
        assert 'photos impossibles' in await pg.inner_text('#toasts')
        await pg.click('#toasts .tact'); await pg.wait_for_selector('#checkdlg [data-k="face"]')
        assert await pg.locator('#checkdlg [data-k="face"] li .ckname').count() == 2
        await pg.screenshot(path='tests/output/native_check.png')
        # Kept after a reload, tried again on request
        await pg.reload(); await pg.wait_for_function('window.__mockFiles && __photoMeta.state.items.length === 7'); assert await pg.evaluate('__photoMeta.facePending().then(l => l.length)') == 0
        await pg.evaluate("window.__mockFaces = async () => ({ w: 10, h: 10, hits: [] }); __photoMeta.openCheck('face')")
        await pg.click('#checkdlg [data-k="face"] [data-all="fix"]'); await pg.wait_for_function("!document.querySelector('#checkdlg [data-k=\"face\"]')", timeout=30000)
        assert await pg.evaluate('__photoMeta.facePending().then(l => l.length)') == 0
        # Its engine does not start: everything in the page
        pg = await page('window.__mockNative = { faces: 3 }; window.__engineDown = true;')
        r = await pg.evaluate(run); print('engine down', r); assert r['left'] == 0 and r['done'] == 7 and r['faces']['sample1.jpg'] > 1, r
        # File check: same answers prepared by the phone or read whole
        chk = "(async () => { await __photoMeta.checkRunAll(); return Object.fromEntries(__photoMeta.state.items.map(i => [i.name, i.fchk])); })()"
        scan = "window.__mockCheck = (p, d) => { const s = window.__scan(d); return { old: false, cut: !s, ...(s ? { gap: [s.from, 0, s.to] } : {}) }; };"
        js = open('src/motion.js').read(); js = js[js.index('export function jpegScan'):js.index('// End of the primary')].replace('export function', 'window.__scan = function')
        out = []
        for ex in ('', 'window.__mockNative = { check: true }; const ascii = (b, p, n) => String.fromCharCode(...b.subarray(p, p + n)); ' + js + scan):
            pg = await page(ex); out.append(await pg.evaluate(chk)); print('check asks', await pg.evaluate("(window.__mockAsks || []).length"))
        assert out[0] == out[1] and all(out[0].values()), out
        # Pictures of named faces (Identifiées): made by the phone, the same as those the page draws
        crop = """(async () => { const P = __photoMeta, it = P.state.items.find(i => i.name === 'sample1.jpg');
          P.setEdit(it, 'faces', [{ name: 'Ann', x: 0.3, y: 0.2, w: 0.2, h: 0.25 }]); P.afterEdit([it]); P.openPeople('named');
          for (let i = 0; i < 300; i++) { const im = document.querySelector('#facesdlg .card.fcard.named .thumb img[src^="data:"]');
            if (im) return { src: im.src, asks: (window.__mockAsks || []).filter(a => a.startsWith('crop')).length }; await new Promise(r => setTimeout(r, 100)); }
          return null; })()"""
        got = []
        for ex in ('', 'window.__mockNative = { crop: true };'): pg = await page(ex); got.append(await pg.evaluate(crop))
        import base64, io
        from PIL import Image, ImageChops, ImageStat
        a, c = (Image.open(io.BytesIO(base64.b64decode(g['src'].split(',')[1]))).convert('L') for g in got)
        diff = ImageStat.Stat(ImageChops.difference(a, c)).mean[0]; print('crop asks', got[0]['asks'], got[1]['asks'], 'difference', round(diff, 1))
        assert got[0]['asks'] == 0 and got[1]['asks'] >= 1 and a.size == c.size == (128, 128) and diff < 6, (got[0]['asks'], got[1]['asks'], diff)
        assert not errs, errs; await b.close()
    for n in ('bad.jpg', 'bad2.jpg'): os.remove('tests/fixtures/' + n)
    print('OK native')
asyncio.run(main())
