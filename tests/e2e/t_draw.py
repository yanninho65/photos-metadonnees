"""A person added on the photo: button under « Agrandir » and in the large view, frame drawn large (two fingers / wheel to zoom), frames turned
meanwhile, name asked at once; a face touched, small or large: floating « Modifier » / « Supprimer » (undone from the message).
Usage: python3 tests/e2e/t_draw.py [page]  (tests/fixtures/PHOTO_0003.jpg)"""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
OPEN = """async () => { const root = await navigator.storage.getDirectory(); try { await root.removeEntry('d1', { recursive: true }); } catch {}
  const d = await root.getDirectoryHandle('d1', { create: true }), buf = await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer();
  for (const n of ['a.jpg', 'b.jpg']) { const fh = await d.getFileHandle(n, { create: true }), w = await fh.createWritable(); await w.write(buf); await w.close(); }
  await __photoMeta.loadFolder(d); }"""
async def run(b, phone):
    ctx = await b.new_context(viewport={'width': 384, 'height': 832} if phone else {'width': 1400, 'height': 900}, is_mobile=phone, has_touch=phone)
    pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); tag = 'phone' if phone else 'pc'
    await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(OPEN); await pg.wait_for_function("__photoMeta.state.items.length === 2 && __photoMeta.state.items.every(i => i.meta)", timeout=60000)
    faces = lambda: pg.evaluate("(__photoMeta.cur(__photoMeta.state.items[0], 'faces') || []).map(f => [f.name, f.x, f.y, f.w, f.h])")
    shot = lambda n: pg.screenshot(path=f'tests/output/draw_{tag}_{n}.png'); cdp = await ctx.new_cdp_session(pg)
    M = '.facemenu'; inside = lambda: pg.evaluate("(() => { const r = document.querySelector('.facemenu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()")
    async def touch(kind, pts): await cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)]})
    async def draw(x0, y0, x1, y1):
        r = await pg.locator('#viewer .stage').bounding_box(); P = lambda u, v: (r['x'] + r['width'] * u, r['y'] + r['height'] * v)
        if phone: await touch('touchStart', [P(x0, y0)]); await touch('touchMove', [P((x0 + x1) / 2, (y0 + y1) / 2)]); await touch('touchMove', [P(x1, y1)]); await touch('touchEnd', [])
        else: await pg.mouse.move(*P(x0, y0)); await pg.mouse.down(); await pg.mouse.move(*P(x1, y1), steps=4); await pg.mouse.up()
    await pg.evaluate("(() => { const m = __photoMeta; m.state.selected.clear(); m.state.selected.add(m.state.items[0].id); m.state.anchor = m.state.items[0].id; m.setMobileTab(true); m.renderPanel(); })()"); await pg.wait_for_timeout(700)
    # Under « Agrandir », both small
    l = await pg.evaluate("[...document.querySelectorAll('#panel .pbtns button')].map(b => { const r = b.getBoundingClientRect(); return [b.innerText.trim(), Math.round(r.top), Math.round(r.height)]; })"); print(tag, l); await shot('panel')
    assert [x[0] for x in l] == ['Agrandir', 'Ajouter une personne'] and l[0][1] < l[1][1] and max(x[2] for x in l) <= 36 and await pg.locator('#panel [data-k=draw]').count() == 1
    # Opens large; zoom first, then the frame
    await pg.click('#panel [data-k=draw]'); await pg.wait_for_selector('#viewer .faces.draw'); await pg.wait_for_selector('#viewer .drawbar'); await pg.wait_for_function("document.querySelector('#viewer .stage img')?.naturalWidth > 200"); assert await pg.is_hidden('#viewer .vfoot'); await shot('mode')
    r = await pg.locator('#viewer .stage').bounding_box(); cx, cy = r['x'] + r['width'] / 2, r['y'] + r['height'] / 2; k = "Number(document.querySelector('#viewer .zin').style.getPropertyValue('--z'))"
    if phone:
        await touch('touchStart', [(cx - 30, cy)]); await touch('touchStart', [(cx - 30, cy), (cx + 30, cy)])
        for d in (50, 80, 110): await touch('touchMove', [(cx - d, cy), (cx + d, cy)])
        await touch('touchEnd', [])
    else: await pg.mouse.move(cx, cy); await pg.mouse.wheel(0, -500)
    await pg.wait_for_timeout(200); z = await pg.evaluate(k); print('zoom', z); assert z > 2.5 and await faces() == [] and not await pg.query_selector('dialog[open]')
    await draw(.45, .45, .55, .53); await pg.wait_for_selector('dialog.asktext[open]'); f = (await faces())[0]; print(f); assert f[3] < .06 or f[4] < .06; await shot('name')
    await pg.fill('dialog.asktext textarea', 'Marie Curie'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400)
    assert (await faces())[0][0] == 'Marie Curie' and 'Personnes/Marie Curie' in await pg.evaluate("__photoMeta.cur(__photoMeta.state.items[0], 'tags')") and await pg.evaluate("__photoMeta.state.view") == 'big' and await pg.evaluate(k) == z
    # From the large view: frames turned while adding; given up: no frame left
    box = lambda: pg.evaluate("(() => { const r = document.querySelector('#viewer .fwrap').getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); })()"); was = await box()
    await pg.click('#viewer .vacts [data-k=draw]'); await pg.wait_for_selector('#viewer .drawbar [data-rot]'); await pg.wait_for_timeout(300); assert await box() == was, (was, await box()) # the photo does not move
    assert await pg.locator('#viewer .drawbar [data-rot]').count() == 3; await shot('rotate')
    assert await pg.evaluate("(() => { const b = document.querySelector('.drawbar'); return b.scrollWidth <= b.clientWidth + 1; })()")
    a = (await faces())[0]; await pg.click('#viewer .drawbar [data-rot="3"]'); await pg.wait_for_timeout(200); c = (await faces())[0]; assert abs(c[1] - (1 - a[1] - a[3])) < .01, (a, c); await pg.click('#viewer .drawbar [data-rot="3"]'); await pg.wait_for_timeout(200)
    assert await pg.is_visible('#viewer .drawbar'); await draw(.2, .2, .3, .3); await pg.wait_for_selector('dialog.asktext[open]'); await pg.click('dialog.asktext .ghost'); await pg.wait_for_timeout(400); assert len(await faces()) == 1
    await pg.click('#viewer .vacts [data-k=draw]'); await pg.click('#viewer [data-k=enddraw]'); assert not await pg.query_selector('#viewer .drawbar')
    # A face touched in the large view: changed there
    await pg.click('#viewer .face'); await pg.wait_for_selector(M); await shot('menu'); assert await inside() and not await pg.query_selector('dialog[open]')
    await pg.click(M + ' [data-k=name]'); await pg.fill('dialog.asktext textarea', 'Pierre Curie'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400); assert [x[0] for x in await faces()] == ['Pierre Curie']
    # Back to the edit view it was asked from; small picture: the same buttons, no keyboard; removed, undone
    await pg.click('#viewer .face'); await pg.wait_for_selector(M); await pg.evaluate('__photoMeta.back()'); assert not await pg.query_selector(M) and await pg.evaluate("__photoMeta.state.view") == 'big'
    await pg.evaluate('__photoMeta.back()'); await pg.wait_for_timeout(400); assert await pg.is_visible('#panel .preview .face')
    await pg.locator('#panel .preview .face').click(force=True); await pg.wait_for_selector(M); await shot('small'); assert await inside() and await pg.evaluate("document.activeElement.tagName") != 'INPUT'
    await pg.click(M + ' [data-k=del]'); await pg.wait_for_timeout(200); assert await faces() == []; await pg.click('.toast .tact'); await pg.wait_for_timeout(200); assert [x[0] for x in await faces()] == ['Pierre Curie'] and 'Personnes/Pierre Curie' in await pg.evaluate("__photoMeta.cur(__photoMeta.state.items[0], 'tags')")
    # Recognized but not confirmed (« Ann ? »): on the picture, accepted there; names of the day proposed for a new frame, in one tap
    await pg.evaluate("""() => { const m = __photoMeta, it = m.state.items[0], o = m.state.items[1], N = 128, v = Array.from({ length: N }, (_, i) => Math.sin(i * 7.3)), l = Math.hypot(...v), a = v.map(x => x / l), near = (k) => a.map((x, i) => x + Math.sin(i * k) * 0.002);
      m.libPut('faces', 'Ann', { d: [near(1), near(2), near(3)] }); it.faceScan = [{ x: .1, y: .2, w: .15, h: .2, desc: Float32Array.from(near(5)), thumb: '' }, { x: .7, y: .2, w: .15, h: .2, desc: Float32Array.from(near(6)), thumb: '' }]; it.faceScanned = true;
      m.setEdit(o, 'date', m.cur(it, 'date')); m.setEdit(o, 'tags', ['Personnes/Zoé']); m.afterEdit([o]); m.renderPanel(); }""")
    S = '#panel .preview .sugg'; assert await pg.locator(S).count() == 2 and 'Ann ?' in await pg.locator(S).first.inner_text(); await pg.locator(S).nth(1).click(force=True); await pg.wait_for_selector(M); await shot('proposed'); assert await inside()
    await pg.click(M + ' [data-k=no]'); await pg.wait_for_timeout(200); assert await pg.locator(S).count() == 1
    await pg.click('#panel .pbtns button >> nth=0'); await pg.wait_for_selector('#viewer .sugg'); await pg.click('#viewer .sugg'); await pg.wait_for_selector(M); await shot('proposed_big'); await pg.click(M + ' [data-k=yes]'); await pg.wait_for_timeout(300)
    assert [x[0] for x in await faces()] == ['Pierre Curie', 'Ann'] and not await pg.locator('#viewer .sugg').count()
    await pg.click('#viewer .vacts [data-k=draw]'); await pg.wait_for_selector('#viewer .drawbar'); await draw(.3, .42, .4, .5); await pg.wait_for_selector('dialog.asktext [data-k=quick]'); await shot('quick')
    assert await pg.locator('dialog.asktext [data-k=quick] .fchip').all_inner_texts() == ['Zoé'] and (await pg.evaluate("document.activeElement.tagName") == 'TEXTAREA') != phone
    await pg.click('dialog.asktext [data-k="Zoé"]'); await pg.wait_for_timeout(300); assert [x[0] for x in await faces()] == ['Pierre Curie', 'Ann', 'Zoé'], await faces()
    assert not errs, errs; await ctx.close()
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for phone in (True, False): await run(b, phone)
        await b.close(); print('OK t_draw')
asyncio.run(main())
