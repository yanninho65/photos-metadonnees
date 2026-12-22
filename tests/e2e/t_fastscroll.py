"""Fast scroll handle on the right of a long grid: hidden for short grids, shown while scrolling, dragging it jumps
through the photos (grid drawn down to the position) with a bubble (first letter when sorted by name), fades after."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
N = 90

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1000, 'height': 700})
        logs = []
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.setItem('pm.sort', 'name'); localStorage.removeItem('pm.group'); localStorage.setItem('pm.thumbs', 'm'); localStorage.setItem('pm.layout', 'grid')")
        await pg.reload(); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async (n) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('fs', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('fs', { create: true });
            const buf = await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer();
            for (let i = 0; i < n; i++) {
                const name = 'ABCDEFGHI'[Math.floor(i / 10)] + '_' + String(i % 10) + '.jpg';
                const fh = await d.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""", N)
        await pg.wait_for_function(f"!__photoMeta.state.loading && __photoMeta.state.items.length === {N} && __photoMeta.state.items.every(i => i.meta)", timeout=180000)
        await pg.wait_for_timeout(300)
        assert await pg.is_hidden('#fastscroll .fs-thumb') or not await pg.evaluate("document.querySelector('#fastscroll').classList.contains('show')")
        await pg.evaluate("() => { const g = document.querySelector('#grid'); g.scrollTop = 400; }")
        await pg.wait_for_timeout(150)
        assert await pg.evaluate("document.querySelector('#fastscroll').classList.contains('show')"), 'handle not shown while scrolling'
        th = await pg.locator('#fastscroll .fs-thumb').bounding_box()
        box = await pg.locator('#fastscroll').bounding_box()
        gb = await pg.locator('#grid').bounding_box()
        fb0 = await pg.locator('#fbar').bounding_box()
        assert th['x'] + th['width'] <= gb['x'] + gb['width'] + 1 and box['height'] > gb['height'] / 2 and box['y'] + box['height'] <= fb0['y'], (th, box, gb, fb0)
        # Drag to the bottom: last photo reached, bubble "I"
        await pg.mouse.move(th['x'] + th['width'] / 2, th['y'] + th['height'] / 2); await pg.mouse.down()
        await pg.mouse.move(th['x'] + th['width'] / 2, box['y'] + box['height'] + 20, steps=8)
        assert (await pg.inner_text('#fastscroll .fs-label')).strip() == 'I'
        assert await pg.is_visible('#fastscroll .fs-label')
        last = await pg.locator(f'#grid .card[data-pos="{N - 1}"]').bounding_box()
        assert last and last['y'] < gb['y'] + gb['height'], last
        await pg.screenshot(path='tests/output/fastscroll_drag.png')
        # Middle: around "E"
        await pg.mouse.move(th['x'] + th['width'] / 2, box['y'] + box['height'] / 2, steps=5)
        lab = (await pg.inner_text('#fastscroll .fs-label')).strip()
        assert lab in 'DEF', lab
        await pg.mouse.up()
        await pg.wait_for_timeout(1900)
        assert not await pg.evaluate("document.querySelector('#fastscroll').classList.contains('show')"), 'handle should fade'
        # "Remonter" arrow once scrolled down, back to the top
        await pg.evaluate("() => { const g = document.querySelector('#grid'); g.scrollTop = g.clientHeight * 2; }"); await pg.wait_for_timeout(150)
        assert await pg.is_visible('#totop')
        tb = await pg.locator('#totop').bounding_box(); fbb = await pg.locator('#fbar').bounding_box()
        assert tb['y'] + tb['height'] <= fbb['y'] + 1 and tb['x'] + tb['width'] <= gb['x'] + gb['width'], (tb, fbb, gb)
        await pg.screenshot(path='tests/output/totop.png')
        await pg.click('#totop'); await pg.wait_for_timeout(900)
        assert await pg.evaluate("document.querySelector('#grid').scrollTop") < 5 and await pg.is_hidden('#totop')
        # List view: still there
        await pg.evaluate("localStorage.setItem('pm.layout', 'list')"); await pg.click('#btn-view'); await pg.click('#layout-seg button[data-layout="list"]'); await pg.click('#viewdlg .frow button')
        await pg.evaluate("() => { const g = document.querySelector('#grid'); g.scrollTop = 200; }"); await pg.wait_for_timeout(150)
        assert await pg.evaluate("document.querySelector('#fastscroll').classList.contains('show')")
        await pg.screenshot(path='tests/output/fastscroll_list.png')
        await pg.evaluate("localStorage.setItem('pm.layout', 'grid')")
        # Grouped: folded groups (many by row, few by scroll ratio) and unfolded ones keep the handle
        for n_groups in (60, 16):
            await pg.evaluate("""(n) => { const m = __photoMeta, f = m.facet; f.folded.clear();
                m.state.items.forEach((it, i) => { it.edits.author = ['Auteur ' + String(i % n).padStart(2, '0')]; it.v = (it.v || 0) + 1; });
                m.setFacet({ group: '' }); m.setFacet({ group: 'author' }); }""", n_groups)
            for folded in (False, True):
                if folded: await pg.click('#foldslot button')
                await pg.wait_for_timeout(150)
                heads = await pg.locator('#grid .ghead').count(); cards = await pg.locator('#grid .card').count()
                assert (cards == 0) == folded and (not folded or heads == n_groups), (n_groups, folded, heads, cards)
                if folded: await pg.set_viewport_size({'width': 1000, 'height': 700 if n_groups > 40 else 560})
                await pg.evaluate("() => { const g = document.querySelector('#grid'); g.scrollTop = 0; }"); await pg.wait_for_timeout(60)
                await pg.evaluate("() => { const g = document.querySelector('#grid'); g.scrollTop = 90; }"); await pg.wait_for_timeout(150)
                assert await pg.evaluate("document.querySelector('#fastscroll').matches('.show:not(.hidden)')"), ('no handle', n_groups, folded)
                th = await pg.locator('#fastscroll .fs-thumb').bounding_box(); box = await pg.locator('#fastscroll').bounding_box()
                x = th['x'] + 13; lab = lambda: pg.inner_text('#fastscroll .fs-label')
                top = "document.querySelector('#grid').scrollTop"
                await pg.mouse.move(x, th['y'] + 26); await pg.mouse.down()
                await pg.mouse.move(x, box['y'] + box['height'] + 20, steps=6)
                end = await pg.evaluate(top); l1 = await lab()
                assert await pg.evaluate("(() => { const g = document.querySelector('#grid'); return g.scrollTop + g.clientHeight >= g.scrollHeight - 4; })()")
                await pg.mouse.move(x, box['y'] + box['height'] / 2, steps=6)
                mid = await pg.evaluate(top); l2 = await lab()
                await pg.screenshot(path=f'tests/output/fastscroll_group_{n_groups}_{folded}.png')
                await pg.mouse.move(x, box['y'], steps=6)
                up = await pg.evaluate(top); l3 = await lab(); await pg.mouse.up()
                print(n_groups, folded, (end, mid, up), (l1, l2, l3))
                assert end > mid > up and up < 10, 'dragging back up is stuck'
                assert l1.startswith('Auteur') and l2.startswith('Auteur') and l3.startswith('Auteur 00'), (l1, l2, l3)
        print('logs:', logs); assert not logs, logs
        print('OK fastscroll')
        await b.close()

asyncio.run(main())
