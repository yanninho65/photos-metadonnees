"""Layout: large photo view on a desktop (photo in place of the thumbnails, panel kept on the right,
arrows, Escape, drawing a face on the large photo) and the phone layout (grid visible, tab bar,
tap opens the edit panel, large view from the panel). Screenshots go to tests/output/."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg']

LOAD = """async (names) => {
    const root = await navigator.storage.getDirectory();
    try { await root.removeEntry('layout', { recursive: true }); } catch {}
    const d = await root.getDirectoryHandle('layout', { create: true });
    for (const n of names) {
        const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
        const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
    }
    await __photoMeta.loadFolder(d); }"""

async def open_page(b, **ctx):
    c = await b.new_context(**ctx)
    pg = await c.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL)
    await pg.wait_for_function('window.__photoMeta')
    await pg.evaluate(LOAD, NAMES)
    await pg.wait_for_function("document.querySelector('#status').textContent.includes('3 photos')", timeout=90000)
    return pg, errs

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

        # --- Desktop: large view
        pg, errs = await open_page(b, viewport={'width': 1400, 'height': 900})
        await pg.click('.card >> nth=0')
        await pg.click('#btn-view'); await pg.click('#layout-seg button[data-layout="big"]')
        await pg.wait_for_function("(() => { const i = document.querySelector('#viewer .stage img'); return i && i.naturalWidth > 400; })()", timeout=30000)
        assert await pg.is_hidden('#grid')
        assert await pg.is_visible('#panel')
        assert await pg.is_hidden('#panel .preview .pimg'), 'panel preview should be hidden in large view'
        vb = await pg.locator('#viewer .stage img').bounding_box()
        print('desktop large image', vb)
        assert vb['width'] > 600 or vb['height'] > 600
        assert '1 / 3' in await pg.inner_text('#viewer .vbar')
        await pg.screenshot(path='tests/output/layout_desktop_big.png')
        await pg.keyboard.press('ArrowRight')
        await pg.wait_for_timeout(300)
        assert '2 / 3' in await pg.inner_text('#viewer .vbar')
        assert await pg.evaluate('__photoMeta.state.selected.size') == 1
        name2 = await pg.inner_text('#viewer .vname')
        assert name2 in await pg.inner_text('#panel .pinfo'), 'panel follows the large view'
        # Draw a face on the large photo
        await pg.click('#panel button[data-k=draw]')
        box = await pg.locator('#viewer .faces').bounding_box()
        x0, y0 = box['x'] + box['width'] * 0.3, box['y'] + box['height'] * 0.3
        await pg.mouse.move(x0, y0); await pg.mouse.down()
        await pg.mouse.move(x0 + box['width'] * 0.15, y0 + box['height'] * 0.2, steps=5); await pg.mouse.up()
        await pg.wait_for_timeout(300)
        await pg.wait_for_selector('dialog.asktext[open]')
        await pg.keyboard.type('Test Person'); await pg.keyboard.press('Enter')
        await pg.wait_for_timeout(300)
        tags = await pg.evaluate("__photoMeta.state.items.find(i => i.name === %r).edits.tags" % name2)
        assert 'Personnes/Test Person' in tags, tags
        assert await pg.locator('#viewer .face').count() == 1
        # Batch selection: arrows browse the selection only
        await pg.keyboard.press('Escape')
        assert await pg.is_visible('#grid')
        await pg.keyboard.press('Control+a')
        await pg.click('#btn-view'); await pg.click('#layout-seg button[data-layout="big"]')
        await pg.wait_for_timeout(300)
        assert 'sélectionnées' in await pg.inner_text('#viewer .vbar')
        await pg.dispatch_event('#viewer .navbtn.nxt', 'click')
        assert await pg.evaluate('__photoMeta.state.selected.size') == 3
        await pg.screenshot(path='tests/output/layout_desktop_batch.png')
        print('desktop errors', errs); assert not errs

        # --- Phone
        pg, errs = await open_page(b, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
        await pg.wait_for_timeout(1500)
        gb = await pg.locator('#grid').bounding_box()
        cb = await pg.locator('.card >> nth=0').bounding_box()
        print('phone grid', gb, 'card', cb)
        assert gb['width'] > 350 and cb['width'] > 120
        assert await pg.is_visible('#fbar') and await pg.is_hidden('#panel')
        # Many cards (more than the screen holds) must keep their height: thumbnail + name, not squeezed to fit the grid
        squeezed = await pg.evaluate("""() => { const g = document.querySelector('#grid'), c = g.querySelector('.card');
            const extra = Array.from({ length: 40 }, () => g.appendChild(c.cloneNode(true)));
            const r = [c.offsetHeight, c.querySelector('.thumb').offsetHeight, c.querySelector('.nm').offsetHeight];
            extra.forEach(e => e.remove()); return r; }""")
        print('card / thumb / name heights with 43 cards', squeezed)
        assert squeezed[0] > squeezed[1] + squeezed[2], 'cards squeezed by the grid'
        # Thumbnail size (Vue, floating bar): 3 columns, 2, 1
        for size, cols in (('s', 3), ('m', 2), ('l', 1)):
            await pg.click('#btn-view'); await pg.click(f'#thumbs-seg button[data-thumbs="{size}"]'); await pg.click('#viewdlg .frow button')
            n = await pg.evaluate("getComputedStyle(document.querySelector('#grid')).gridTemplateColumns.split(' ').length")
            assert n == cols, (size, n)
        assert await pg.evaluate("localStorage.getItem('pm.thumbs')") == 'l'
        # List: one column, small thumbnail on the left, text on its right; the size sets the thumbnail width
        await pg.click('#btn-view'); await pg.click('#layout-seg button[data-layout="list"]')
        widths = []
        for size in ('s', 'm', 'l'):
            await pg.click(f'#thumbs-seg button[data-thumbs="{size}"]')
            n = await pg.evaluate("getComputedStyle(document.querySelector('#grid')).gridTemplateColumns.split(' ').length")
            assert n == 1, (size, n)
            tb = await pg.locator('.card >> nth=0 >> .thumb').bounding_box()
            cp = await pg.locator('.card >> nth=0 >> .cap').bounding_box()
            assert cp['x'] >= tb['x'] + tb['width'] - 1 and abs((cp['y'] + cp['height'] / 2) - (tb['y'] + tb['height'] / 2)) < tb['height'], (size, tb, cp)
            widths.append(tb['width'])
        assert widths[0] < widths[1] < widths[2] < 160, widths
        await pg.click('#thumbs-seg button[data-thumbs="m"]')
        await pg.screenshot(path='tests/output/layout_phone_list.png')
        await pg.click('#viewdlg .frow button')
        await pg.screenshot(path='tests/output/layout_phone_list_grid.png')
        assert await pg.evaluate("localStorage.getItem('pm.layout')") == 'list'
        await pg.click('#btn-view'); await pg.click('#layout-seg button[data-layout="grid"]'); await pg.click('#viewdlg .frow button')
        # Menu ⋮: no Ouvrir un dossier (already at the top) nor Carte (floating bar)
        await pg.click('#btn-more')
        assert await pg.locator('#moredlg [data-act=open], #moredlg [data-act=map], #moredlg [data-act=big], #moredlg [data-act=faces]').count() == 0
        assert (await pg.inner_text('#btn-more')).strip() == 'Paramètres'
        await pg.click('#moredlg [data-act=close]')
        await pg.screenshot(path='tests/output/layout_phone_grid.png')
        # Check box selects without leaving the grid
        await pg.dispatch_event('.card >> nth=1 >> .chk', 'click')
        assert await pg.is_hidden('#panel')
        assert (await pg.inner_text('#tab-edit')).split() == ['1']
        # Tapping a photo opens the edit panel
        await pg.tap('.card >> nth=0')
        await pg.wait_for_timeout(800)
        assert await pg.is_visible('#panel') and await pg.is_hidden('#left')
        assert (await pg.inner_text('#tab-edit')).strip() == '' and await pg.get_attribute('#tab-edit', 'aria-label') == 'Revenir aux photos'
        await pg.tap('#tab-edit'); assert await pg.is_visible('#left') and await pg.is_hidden('#panel')
        await pg.tap('#tab-edit'); assert await pg.is_visible('#panel')
        pb = await pg.locator('#panel').bounding_box()
        assert pb['width'] > 380, pb
        await pg.screenshot(path='tests/output/layout_phone_edit.png')
        # Large view from the panel
        await pg.tap('#panel .pactions button')
        await pg.wait_for_function("(() => { const i = document.querySelector('#viewer .stage img'); return i && i.naturalWidth > 400; })()", timeout=30000)
        assert await pg.is_visible('#viewer') and await pg.is_hidden('#panel')
        vb = await pg.locator('#viewer .stage img').bounding_box()
        print('phone large image', vb)
        assert vb['width'] > 350
        await pg.screenshot(path='tests/output/layout_phone_big.png')
        await pg.tap('#tab-edit')
        assert await pg.is_visible('#panel')
        print('phone errors', errs); assert not errs
        print('OK layout')
        await b.close()

if __name__ == "__main__": asyncio.run(main())
