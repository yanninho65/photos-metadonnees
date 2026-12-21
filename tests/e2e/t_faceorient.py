"""Face regions and orientation: MWG regions are relative to the stored image, so a HEIC turned by its
orientation (iPhone upside down: Orientation 3) shows its frames turned too; Microsoft regions are relative to
the image as shown (read and written that way); "Pivoter les cadres" turns the frames of the selection."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'PHOTO_0003.jpg']

def sec(title):
    return f'#panel section:has(h3:text-is("{title}"))'

async def boxes(pg):
    return await pg.eval_on_selector_all('.faces .face', """es => es.map(e => [e.style.left, e.style.top].map(v => Math.round(parseFloat(v))))""")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 1000})
        logs = []
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('fo', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('fo', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('2 photos')", timeout=90000)

        # Reading: MWG as stored; Microsoft regions alone are taken as shown and turned back to stored
        r = await pg.evaluate("""() => {
            const M = __photoMeta, base = { 'IFD0:Orientation': 3 };
            const mwg = M.parseMeta({ ...base, 'XMP-mwg-rs:RegionInfo': { RegionList: [{ Area: { X: 0.5, Y: 0.4, W: 0.1, H: 0.2, Unit: 'normalized' }, Type: 'Face', Name: 'A' }] } }).faces[0];
            const mp = M.parseMeta({ ...base, 'XMP-MP:RegionInfoMP': { Regions: [{ Rectangle: '0.1, 0.2, 0.3, 0.4', PersonDisplayName: 'B' }] } }).faces[0];
            return [mwg.x, mwg.y, mp.x, mp.y, mp.w, mp.h].map(v => Math.round(v * 100) / 100); }""")
        print('read:', r)
        assert r == [0.45, 0.3, 0.6, 0.4, 0.3, 0.4], r

        # HEIC upside down: a frame stored top-left is shown bottom-right
        await pg.evaluate("""() => { const M = __photoMeta, it = M.state.items.find(i => i.name === 'IMG_0001.heic');
            it.meta.orientation = 3; M.setEdit(it, 'faces', [{ name: 'Céleste', x: 0.1, y: 0.2, w: 0.2, h: 0.2 }]); M.afterEdit([it]); }""")
        await pg.click('#grid .card[data-id] .nm[title="IMG_0001.heic"]')
        await pg.wait_for_selector('.faces .face')
        bx = await boxes(pg); print('shown:', bx)
        assert bx and bx[0] == [70, 60], bx
        # Microsoft regions written as shown
        args = await pg.evaluate("""() => { const M = __photoMeta, it = M.state.items.find(i => i.name === 'IMG_0001.heic'); return M.buildArgs(it).filter(a => a.includes('Region')); }""")
        print('args:', args)
        assert any('X=0.2,Y=0.3,' in a for a in args if 'mwg-rs' in a), args
        assert any('Rectangle=0.7|, 0.6|, 0.2|, 0.2' in a for a in args if 'XMP-MP' in a), args

        # "Pivoter les cadres" 180°: back to top-left as shown, stored bottom-right; ↻ then ↺ come back
        assert await pg.locator(sec('Personnes') + ' .facerot').count() == 1
        await pg.click(sec('Personnes') + ' .facerot button:has-text("180°")')
        bx = await boxes(pg); print('180:', bx)
        assert bx[0] == [10, 20], bx
        await pg.click(sec('Personnes') + ' .facerot button:has-text("↻ 90°")')
        bx = await boxes(pg); print('cw:', bx)
        assert bx[0] == [60, 10], bx   # (u,v) -> (1-v-h, u)
        await pg.click(sec('Personnes') + ' .facerot button:has-text("↺ 90°")')
        assert (await boxes(pg))[0] == [10, 20]
        f = await pg.evaluate("""() => { const M = __photoMeta, it = M.state.items.find(i => i.name === 'IMG_0001.heic'); return M.state.items.length && it.edits.faces; }""")
        assert f and abs(f[0]['x'] - 0.7) < 1e-6 and abs(f[0]['y'] - 0.6) < 1e-6 and f[0]['name'] == 'Céleste', f
        # several photos: the row is there and turns each one
        await pg.evaluate("""() => { const M = __photoMeta, it = M.state.items.find(i => i.name === 'PHOTO_0003.jpg');
            M.setEdit(it, 'faces', [{ name: 'Marine', x: 0, y: 0, w: 0.5, h: 0.25 }]); M.afterEdit([it]);
            M.rotateFaces(M.state.items, 6); }""")
        f = await pg.evaluate("""() => __photoMeta.state.items.find(i => i.name === 'PHOTO_0003.jpg').edits.faces[0]""")
        print('jpg cw:', f)
        o = await pg.evaluate("__photoMeta.state.items.find(i => i.name === 'PHOTO_0003.jpg').meta.orientation")
        if o == 1:
            assert [round(f[k], 3) for k in 'xywh'] == [0.75, 0, 0.25, 0.5], f
        assert not logs, logs
        print('OK faceorient')
        await b.close()

asyncio.run(main())
