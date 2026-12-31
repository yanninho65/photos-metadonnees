"""« Auteurs et appareils »: camera of somebody else, several cameras the same day, photos without author, cameras told by the user,
kept in the library. Usage: python3 tests/e2e/t_cams.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from datetime import datetime, timedelta
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
rows = []; now = datetime.now().replace(hour=10, minute=0, second=0, microsecond=0)
def add(name, days, cam, author, rel='DCIM/Camera/'):
    i = len(rows) + 1; d = now - timedelta(days=days) + timedelta(minutes=i % 60)
    m = {'IFD0:Model': cam, 'ExifIFD:DateTimeOriginal': d.strftime('%Y:%m:%d %H:%M:%S')}
    if author: m['XMP-dc:Creator'] = [author]; m['XMP-dc:Rights'] = f'© {d.year} {author}'
    rows.append([i, 'mock:' + rel + name, rel, name, 'image/jpeg', 5631, int(d.timestamp()), 0, 64, 48, 0, i, m])
for k in range(30): add(f'Y{k}.jpg', k, 'S26', 'Yann')
for k in range(20): add(f'M{k}.jpg', 200 + k, 'iPhone 15', 'Marine')
add('BAD1.jpg', 205, 'iPhone 15', 'Yann'); add('BAD2.jpg', 206, 'iPhone 15', 'Yann')
for k in range(4): add(f'P{k}.jpg', 3 + k, 'EOS R6', 'Yann')
add('NONE1.jpg', 2, 'S26', None); add('NONE2.jpg', 2, 'S26', None, 'Pictures/WhatsApp/')
for k in range(12): add(f'OLD{k}.jpg', 1500 + k, 'S9', 'Yann')     # changed hands
for k in range(3): add(f'NEW{k}.jpg', 900 + k, 'S9', 'Marine')
for k in range(6): add(f'NEW{k + 3}.jpg', 905 + k, 'S9', 'Marine')
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: errs.append(d.message))
        await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {len(rows)}')
        ODD = "__photoMeta.camScan().odd.map(g => [g.k, g.c, g.a, g.to, g.items.map(i => i.name).sort().join()]).sort()"
        cur = lambda n, f: pg.evaluate("([n, f]) => __photoMeta.cur(__photoMeta.state.items.find(i => i.name === n), f)", [n, f])
        o = await pg.evaluate(ODD); print(o)
        assert o == [['cam', 'iPhone 15', 'Yann', 'Marine', 'BAD1.jpg,BAD2.jpg'], ['day', 'EOS R6', 'Yann', '', 'P0.jpg,P1.jpg,P2.jpg,P3.jpg']], o
        await pg.click('#btn-view'); await pg.click('#btn-tools'); await pg.click('#toolsdlg [data-k="cams"]'); D = '#camsdlg'; await pg.wait_for_selector(D + '[open]'); await pg.wait_for_timeout(300)
        assert await pg.evaluate(f"(() => {{ const d = document.querySelector('{D}'); return d.scrollWidth <= d.clientWidth + 1; }})()")
        await pg.screenshot(path='tests/output/cams.png')
        bad = f'{D} .todogrp[data-k="cam"]'; day = f'{D} .todogrp[data-k="day"]'; one = lambda c: f'{D} .todogrp[data-k="one"][data-c="{c}"]'
        # photos and back; one left out, the other corrected with its copyright
        await pg.click(bad + ' .use'); await pg.wait_for_function('__photoMeta.state.pick && __photoMeta.state.pick.ids.size === 2'); await pg.evaluate('__photoMeta.back()'); await pg.wait_for_selector(bad)
        i2 = await pg.evaluate("__photoMeta.state.items.find(i => i.name === 'BAD2.jpg').id"); await pg.click(f'{bad} .ckthumb[data-id="{i2}"]')
        await pg.click(bad + ' [data-k="set"]'); assert await cur('BAD1.jpg', 'author') == ['Marine'] and 'Marine' in await cur('BAD1.jpg', 'rights') and await cur('BAD2.jpg', 'author') == ['Yann']
        # the other one is right: remembered, in the library
        await pg.click(bad + ' [data-k="fine"]'); assert await pg.locator(bad).count() == 0
        # another author for the photos of the day, then undone; his own camera
        await pg.click(day + ' [data-k="other"]'); await pg.fill('.asktext textarea', 'Paul'); await pg.screenshot(path='tests/output/cams_other.png'); await pg.click('.asktext [data-k="ok"]')
        await pg.wait_for_function("__photoMeta.cur(__photoMeta.state.items.find(i => i.name === 'P0.jpg'), 'author')[0] === 'Paul'"); assert await pg.locator(day).count() == 0
        await pg.evaluate("(() => { const m = __photoMeta, l = m.state.items.filter(i => /^P\\d/.test(i.name)); for (const i of l) { m.setEdit(i, 'author', ['Yann']); } m.afterEdit(l); document.querySelector('#camsdlg').close(); m.openCams(); })()")
        await pg.click(day + ' [data-k="own"]'); assert await pg.locator(day).count() == 0
        # without author: proposed for the photo taken here, not for the one received
        assert await pg.locator(f'{D} .todogrp[data-k="none"] .ckthumb').count() == 1
        await pg.click(f'{D} .todogrp[data-k="none"] [data-k="ok"]'); assert await cur('NONE1.jpg', 'author') == ['Yann'] and not await cur('NONE2.jpg', 'author')
        # cameras: told by the user, several owners, the obvious ones together
        await pg.click(D + ' [data-k="allvalid"]'); await pg.click('dialog.ask .sheetbtn:not(.cancel)'); await pg.wait_for_function("__photoMeta.autoMem().cams.size === 3")
        await pg.click(one('S9') + ' [data-k="edit"]'); await pg.fill('.asktext textarea', 'Yann ; Marine'); await pg.click('.asktext [data-k="ok"]'); await pg.wait_for_function("__photoMeta.autoMem().cams.size === 4")
        await pg.locator(one('S9')).scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/cams_list.png')
        assert await pg.evaluate(ODD) == []
        # told: Marine's; the photos of Yann with it are then to check
        await pg.click(one('EOS R6') + ' [data-k="edit"]'); await pg.fill('.asktext textarea', 'Marine'); await pg.click('.asktext [data-k="ok"]'); await pg.wait_for_selector(bad)
        assert (await pg.evaluate(ODD))[0][:4] == ['cam', 'EOS R6', 'Yann', 'Marine']
        # library: read back; an author renamed is followed
        await pg.evaluate("document.querySelector('#camsdlg').close()"); await pg.wait_for_timeout(700)
        L = await pg.evaluate("__photoMeta.libStored().then(l => Object.entries(l.autotags).filter(([k, e]) => !e.del && /^(appar|okapp)/.test(k)).map(([k, e]) => [k, e.who || e.d.length]))"); print(L)
        assert dict(L)['appar|eos r6'] == ['Marine'] and dict(L)['okapp|iphone 15|yann'] == 1
        # « À traiter » has them too
        await pg.evaluate('__photoMeta.openTodo()'); await pg.wait_for_selector('#tododlg [data-k="cams"]'); await pg.click('#tododlg [data-k="cams"]'); await pg.wait_for_selector(D + '[open]')
        assert not errs, errs
        print('OK t_cams'); await b.close()
asyncio.run(main())
