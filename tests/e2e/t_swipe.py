"""One photo selected: previous / next by dragging the picture (panel on a phone and a computer, large view) and with
the arrow keys; a drop-down list that is open is not closed when the panel is redrawn. Page served on 8765."""
import asyncio, sys
from playwright.async_api import async_playwright
sys.argv = sys.argv[:1] + (sys.argv[1:] or ['http://localhost:8765/Photos-metadonnees.html'])
sys.path.insert(0, 'tests/e2e')
from t_layout import open_page

NAME = "() => { const s = __photoMeta.state; return [...s.selected].map(i => s.byId.get(i).name).join(); }"
PIC = '#panel .preview .pimg'

async def touch(pg, sel, dx, dy=0):
    b = await pg.locator(sel).bounding_box()
    x, y = b['x'] + b['width'] / 2, b['y'] + b['height'] / 2
    cdp = await pg.context.new_cdp_session(pg)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    for i in range(1, 9):
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x + dx * i / 8, 'y': y + dy * i / 8}]})
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    await pg.wait_for_timeout(300)

async def mouse(pg, sel, dx):
    b = await pg.locator(sel).bounding_box()
    x, y = b['x'] + b['width'] / 2, b['y'] + b['height'] / 2
    await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.move(x + dx, y, steps=6); await pg.mouse.up()
    await pg.wait_for_timeout(300)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        A, B, C = 'IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg'
        async def at(pg, n, why):
            got = await pg.evaluate(NAME); assert got == n, (why, got, n)

        pg, errs = await open_page(b, viewport={'width': 1400, 'height': 900})
        await pg.click('.card >> nth=0'); await pg.wait_for_timeout(1500)
        await mouse(pg, PIC, -120); await at(pg, B, 'mouse left')
        await mouse(pg, PIC, 120); await at(pg, A, 'mouse right')
        await mouse(pg, PIC, 120); await at(pg, A, 'first photo')
        await mouse(pg, PIC, -20); await at(pg, A, 'too short')
        await pg.keyboard.press('ArrowRight'); await pg.keyboard.press('ArrowRight'); await at(pg, C, 'arrows')
        await pg.keyboard.press('ArrowRight'); await at(pg, C, 'last photo')
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
        await mouse(pg, '#viewer .stage', 200); await at(pg, B, 'large view, mouse')
        await pg.keyboard.press('Escape')
        # Several photos: no picture to drag, the arrows leave the selection alone
        await pg.keyboard.press('Control+a'); await pg.keyboard.press('ArrowRight')
        assert await pg.evaluate('__photoMeta.state.selected.size') == 3

        # Time zone list open while the panel is redrawn
        await pg.click('.card >> nth=0'); await pg.wait_for_timeout(2500)
        S = '#panel section:has(h3:text-is("Fuseau horaire")) select >> nth=0'
        if not await pg.locator(S).is_visible(): await pg.click('#panel h3:text-is("Fuseau horaire")')
        await pg.locator(S).scroll_into_view_if_needed()
        await pg.evaluate("s => { window.__sel = [...document.querySelectorAll('#panel section')].find(x => x.textContent.startsWith('Fuseau')).querySelector('select'); }", 0)
        await pg.click(S); await pg.wait_for_timeout(300)
        assert await pg.evaluate("__sel.matches(':open')"), 'list not open'
        await pg.evaluate("__photoMeta.renderPanel()")
        await pg.wait_for_timeout(500)
        assert await pg.evaluate("__sel.isConnected && __sel.matches(':open')"), 'list closed by the redraw'
        await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
        z = await pg.evaluate('__sel.value')
        assert not await pg.evaluate('__sel.isConnected'), 'panel never redrawn'
        assert await pg.locator(S).input_value() == z, 'zone picked lost'
        print('zone kept', z, errs); assert not errs

        pg, errs = await open_page(b, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
        await pg.tap('.card >> nth=0'); await pg.wait_for_timeout(1500)
        await touch(pg, PIC, -150); await at(pg, B, 'finger left')
        assert await pg.is_visible('#panel')
        await touch(pg, PIC, -150); await at(pg, C, 'finger left again')
        await touch(pg, PIC, 10, -200); await at(pg, C, 'scroll')
        await pg.evaluate("document.querySelector('#panel').scrollTop = 0")
        await touch(pg, PIC, 150); await at(pg, B, 'finger right')
        await pg.keyboard.press('ArrowLeft'); await at(pg, A, 'keyboard on a phone')
        await pg.tap('#panel .pactions button'); await pg.wait_for_timeout(800)
        await touch(pg, '#viewer .stage', -150); await at(pg, B, 'large view, finger')
        # Messages: dragged away left or right, from the button too; kept when the drag is short; a tap still runs the button
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        TELL = "() => { document.querySelectorAll('.toast').forEach(t => t.remove()); window.__ran = 0; __photoMeta.toast('Un message assez long pour être glissé', 'ok', { label: 'Annuler', run: () => { window.__ran++; } }); }"
        for sel, dx, left, ran in [('.toast > span', 150, 0, 0), ('.toast > span', -150, 0, 0), ('.toast .tact', -150, 0, 0), ('.toast > span', 25, 1, 0)]:
            await pg.evaluate(TELL); await touch(pg, sel, dx)
            got = await pg.evaluate("[document.querySelectorAll('.toast').length, __ran]"); assert got == [left, ran], (sel, dx, got)
        assert await pg.evaluate("document.querySelector('.toast').style.transform") == '', 'message not put back'
        await pg.tap('.toast .tact'); assert await pg.evaluate("[document.querySelectorAll('.toast').length, __ran]") == [0, 1], 'button'
        print('phone', errs); assert not errs
        print('OK swipe')
        await b.close()

if __name__ == "__main__": asyncio.run(main())
