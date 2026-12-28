"""Photos of a proposal of « À traiter » (phone, then computer): ticked apart from the selection, a photo opened and left keeps
the ticks, accepted from the bar (list or photo), way back to the window where it was; same from « Voyages et événements ».
Usage: python3 tests/e2e/t_review.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from datetime import datetime, timedelta
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
now = datetime.now().replace(hour=10, minute=0, second=0, microsecond=0); rows = []
def add(name, d, gps=None, place=None, cam='Galaxy S26', author='Yann', tags=(), rel='DCIM/Camera/', off='-05:00', **more):
    m = {'IFD0:Model': cam} if cam else {}
    if d: m['ExifIFD:DateTimeOriginal'] = d.strftime('%Y:%m:%d %H:%M:%S')
    if off and d: m['ExifIFD:OffsetTimeOriginal'] = off
    if gps: m.update({'GPS:GPSLatitude': abs(gps[0]), 'GPS:GPSLatitudeRef': 'N', 'GPS:GPSLongitude': abs(gps[1]), 'GPS:GPSLongitudeRef': 'W'})
    if place: m.update({'XMP-photoshop:City': place[0], 'XMP-photoshop:State': place[1], 'XMP-photoshop:Country': place[2], 'XMP-iptcCore:CountryCode': place[3]})
    if author: m['XMP-dc:Creator'] = [author]; m['XMP-dc:Rights'] = f'© {d.year if d else 2026} {author}'
    if tags: m['XMP-digiKam:TagsList'] = list(tags)
    m.update(more); i = len(rows) + 1
    rows.append([i, 'mock:' + rel + name, rel, name, 'image/jpeg', 5631, int((d or now).timestamp()), 0, 64, 48, 0, i, m])
HOME, DC, LIS = (38.9072, -77.0369), ('Washington DC', 'District de Columbia', 'États-Unis', 'US'), (38.7223, -9.1393)
for k in range(1, 25):
    if 9 <= k <= 13: continue
    add(f'H{k}.jpg', now - timedelta(days=k), HOME, DC if k > 3 else None, tags=['Édifices/Église', 'Divers'] if k == 20 else ())
for k in range(15): add(f'L{k}.jpg', now - timedelta(days=12 - k // 6, minutes=k), LIS, off=None, author=None if k == 14 else 'Yann')
for k in range(22): add(f'E{k}.jpg', now - timedelta(days=5) + timedelta(hours=5, minutes=k), (38.95, -77.10), DC)
add('N1.jpg', now - timedelta(days=4) + timedelta(minutes=5))
wa = now - timedelta(days=2); add(wa.strftime('IMG-%Y%m%d-WA0001.jpg'), None, cam='', author=None, rel='Pictures/WhatsApp/')
rows[2][12]['XMP-mwg-rs:RegionInfo'] = rows[3][12]['XMP-mwg-rs:RegionInfo'] = rows[4][12]['XMP-mwg-rs:RegionInfo'] = {'RegionList': [{'Name': 'Marie', 'Type': 'Face', 'Area': {'X': .5, 'Y': .5, 'W': .2, 'H': .2, 'Unit': 'normalized'}}]}
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';'


async def run(b, phone):
    ctx = await (b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True) if phone else b.new_context(viewport={'width': 1300, 'height': 850}))
    await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
    pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e) + str(e.stack))); await auto_ask(pg)
    await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {len(rows)}', timeout=30000)
    M = '__photoMeta'; D = '#tododlg'; R = '#reviewbar'; w = 'phone' if phone else 'pc'
    shot = lambda n: pg.screenshot(path=f'tests/output/review_{w}_{n}.png')
    ticks = lambda: pg.locator('#grid .card.sel').count(); back = lambda: pg.evaluate(f'{M}.back()')
    # an album and a search open: the proposal shows all its photos all the same
    await pg.evaluate(f"{M}.phoneGo({{ view: 'albums', album: 'Pictures/WhatsApp' }}); {M}.facet.group = 'month'")
    await pg.evaluate(f'void {M}.openTodo()'); z = D + ' .todogrp[data-k=zone]'; await pg.wait_for_selector(z, timeout=60000); await pg.wait_for_timeout(1500)
    await pg.click(z + ' .strip button >> nth=0'); await pg.locator(z).scroll_into_view_if_needed(); y = await pg.evaluate(f"document.querySelector('{D}').scrollTop"); await pg.click(z + ' .use')
    await pg.wait_for_selector(R + ' [data-k=ok]'); await pg.wait_for_timeout(500); await shot('list')
    assert await pg.locator('#grid .card').count() == 15 and await ticks() == 14 and 'Accepter (14)' in await pg.inner_text(R), await pg.inner_text(R)
    assert not await pg.is_visible('#fbar') and not await pg.is_visible('#tab-edit')
    # circle = tick; picture = open; ticks kept on the way back
    await pg.click('#grid .card >> nth=3 >> .chk'); assert await ticks() == 13
    if phone:
        await pg.click('#grid .card >> nth=5 >> .cap'); await pg.wait_for_function("document.body.classList.contains('m-edit')"); await pg.wait_for_timeout(400); await shot('photo')
        assert await pg.evaluate(f'{M}.state.selected.size') == 1 and 'Cochée' in await pg.inner_text(R)
        await pg.click(R + ' [data-k=tick]'); assert 'Accepter (12)' in await pg.inner_text(R) and 'Cocher' in await pg.inner_text(R)
        await pg.click(R + ' [data-k=list]'); assert await ticks() == 12
        await pg.click('#grid .card >> nth=6 >> .cap'); await back(); assert await ticks() == 12 and await pg.is_visible('#grid') and await pg.is_visible(R)
    else:
        await pg.click('#grid .card >> nth=5 >> .cap'); await pg.wait_for_timeout(400); await shot('photo'); assert await ticks() == 13 and await pg.locator('#grid .card.look').count() == 1
        await pg.dblclick('#grid .card >> nth=5 >> .cap'); await pg.wait_for_timeout(400); await shot('big'); await pg.click(R + ' [data-k=tick]'); await pg.click(R + ' [data-k=list]'); assert await ticks() == 12
        await pg.click('#grid .card >> nth=4 >> .cap'); await pg.click('#grid .card >> nth=6 >> .cap', modifiers=['Shift']); assert await ticks() == 13; await pg.click('#grid .card >> nth=5 >> .chk'); assert await ticks() == 12
    # back to the window, at the same place, the same photos left out
    await back(); await pg.wait_for_selector(z); await pg.wait_for_timeout(600); await shot('back')
    assert 'Accepter (12)' in await pg.inner_text(z) and abs(await pg.evaluate(f"document.querySelector('{D}').scrollTop") - y) < 60 and not await pg.is_visible(R)
    await pg.click(z + ' .use'); await pg.click(R + ' [data-k=all]'); assert await ticks() == 15; await pg.click(R + ' [data-k=all]'); assert await ticks() == 0 and await pg.is_disabled(R + ' [data-k=ok]')
    await pg.click('#grid .card >> nth=0 >> .chk'); await pg.click('#grid .card >> nth=1 >> .chk'); await pg.click(R + ' [data-k=ok]')
    await pg.wait_for_selector(D + '[open]'); await pg.wait_for_selector('.toast:has-text("2 photos complétées")'); await pg.wait_for_selector(z)
    assert await pg.evaluate(f"{M}.state.items.filter(i => 'offset' in i.edits).length") == 2 and '13 photos' in await pg.inner_text(z)
    # left for good: everything as before
    await pg.click(z + ' .use'); await pg.click('#pickbar [data-k=all]'); assert not await pg.is_visible(R) and await pg.is_visible('#fbar') and not await pg.evaluate(f'{M}.state.pick')
    # trips: ticks and typed name kept
    await pg.evaluate(f'void {M}.openEvents()'); e = '#eventsdlg .todogrp[data-k=trip]'; await pg.wait_for_selector(e); await pg.fill(e + ' textarea', 'Voyages/Test'); await pg.click(e + ' .use')
    await pg.click('#grid .card >> nth=2 >> .chk'); await shot('trip'); await pg.click(R + ' [data-k=back]'); await pg.wait_for_selector(e); assert await pg.input_value(e + ' textarea') == 'Voyages/Test'
    await pg.click(e + ' [data-k=ok]'); assert await pg.evaluate(f"{M}.state.items.filter(i => ({M}.cur(i, 'tags') || []).includes('Voyages/Test')).length") == 14
    # every window that lists photos is found again: library, Personnes, Vérifier
    n = lambda: pg.evaluate(f'{M}.state.selected.size'); B = '#pickbar [data-k=back]'
    await pg.evaluate("[...document.querySelectorAll('dialog[open]')].forEach(d => d.close())"); await pg.evaluate(f"{M}.openLibrary('authors')"); await pg.click('#libdlg .use >> nth=0'); k = await n(); assert k > 20
    if phone: # a photo opened and left: all still selected
        await pg.click('#grid .card >> nth=2 >> .thumb'); assert await n() == 1; await shot('pick'); await back(); assert await n() == k and await pg.is_visible('#grid')
        await pg.click('#grid .card >> nth=2 >> .chk'); assert await n() == k - 1
    await shot('author'); await pg.click(B); await pg.wait_for_selector('#libdlg[open]'); assert 'Auteurs' in await pg.inner_text('#libdlg h2'); await pg.evaluate("document.querySelector('#libdlg').close()")
    await pg.evaluate(f"void {M}.openPeople('named')"); await pg.wait_for_selector('#facesdlg .card'); await pg.evaluate(f"{M}.viewFacePhotos({M}.namedFaces())"); assert await pg.locator('#grid .card').count() == 3
    await shot('people'); await back(); await pg.wait_for_selector('#facesdlg .card'); await pg.evaluate("document.querySelector('#facesdlg').close()")
    await pg.evaluate(f"{M}.phoneGo({{ view: 'gallery', album: null }})"); await pg.evaluate("(() => { const m = __photoMeta, it = m.state.items[0]; m.setEdit(it, 'date', '2035:01:01 10:00:00'); m.afterEdit([it]); })()")
    await pg.evaluate(f'void {M}.openCheck()'); await pg.click('#checkdlg .ckthumb >> nth=0'); await pg.wait_for_function(f'{M}.state.pick'); assert await n() == 1
    if phone: await pg.wait_for_function("document.body.classList.contains('m-edit')"); await back()
    else: await pg.keyboard.press('Escape')
    await pg.wait_for_timeout(1500); await pg.wait_for_selector('#checkdlg[open]'); assert not await pg.evaluate(f'{M}.state.pick')
    assert not errs, errs; await ctx.close(); print('OK review', w)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        await run(b, True); await run(b, False); await b.close()
asyncio.run(main())
