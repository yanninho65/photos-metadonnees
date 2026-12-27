"""Trees while searching: everything found is unfolded, and can be folded one by one or all at once; a new search starts
unfolded, the folds from before come back once it is cleared. Library (phone, computer, right list), keyword picker, parent picker.
Usage: python3 tests/e2e/t_treefind.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
M, D = '__photoMeta', '#libdlg'
TAGS = ['Lieux/France/Paris', 'Lieux/France/Lyon', 'Lieux/Ghana/Accra', 'Fête/France', 'Divers/Autre']
INIT = 'window.__mockIndex = ' + json.dumps({'rows': [[1, 'mock:DCIM/P.jpg', 'DCIM/', 'P.jpg', 'image/jpeg', 5631, 1766000000, 0, 4000, 3000, 0, 1,
    {'XMP-digiKam:TagsList': TAGS[:1]}]], 'gone': [], 'excl': [], 'seq': 1}) + '; window.__mockAll = true;'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for phone in (True, False):
            ctx = await b.new_context(**({'viewport': {'width': 390, 'height': 840}, 'has_touch': True, 'is_mobile': True} if phone else {'viewport': {'width': 1400, 'height': 850}}))
            await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === 1'); await pg.wait_for_timeout(800)
            await pg.evaluate(f"l => l.forEach(t => {M}.libPut('tags', t, {{}}))", TAGS)
            press = lambda s: pg.tap(s) if phone else pg.click(s)
            async def seen(box): return await pg.evaluate("s => [...document.querySelectorAll(s + ' .tree .node')].map(n => n.dataset.path || n.querySelector('.lbl').title)", box)
            tw = lambda box, t: f'{box} .node:has(> .lbl[title="{t}"]) > .tw'
            FR = ['Fête', 'Fête/France', 'Lieux', 'Lieux/France', 'Lieux/France/Lyon', 'Lieux/France/Paris']
            async def folds(box, all_):
                assert await seen(box) == FR, await seen(box)
                await press(tw(box, 'Lieux/France')); assert await seen(box) == FR[:4], await seen(box)
                await press(tw(box, 'Lieux')); assert await seen(box) == FR[:3]
                await press(tw(box, 'Lieux')); assert await seen(box) == FR[:4]
                await press(all_); assert await seen(box) == FR, 'unfold all'
                await press(all_); assert await seen(box) == ['Fête', 'Lieux'], 'fold all'
                await press(tw(box, 'Fête')); assert await seen(box) == FR[:3]

            # Library: field in use, then put away
            await pg.evaluate(f"{M}.openLibrary('tags')"); box = D + ' .libbody'; ALL = D + ' .dock [data-k=foldall]'
            assert await seen(box) == ['Divers', 'Fête', 'Lieux']; await press(tw(box, 'Divers'))
            await press(D + ' .dock [data-k=search]'); await pg.keyboard.type('france'); await pg.wait_for_timeout(300)
            assert await pg.get_attribute(ALL, 'title') == 'Tout replier', 'button follows the search'
            await press(ALL); assert await seen(box) == ['Fête', 'Lieux'], await seen(box)
            await press(ALL); await folds(box, ALL); await pg.screenshot(path=f'tests/output/treefind_{phone}.png')
            await press(box + ' .node[data-path="Lieux"] .lbl'); assert await seen(box) == FR[:4], 'touch on the name'
            await pg.evaluate(f"document.querySelector('{D} .facetbar button.icon').click()"); await pg.wait_for_timeout(100)
            assert await seen(box) == ['Divers', 'Divers/Autre', 'Fête', 'Lieux'], await seen(box)
            await press(D + ' .dock [data-k=search]'); await pg.keyboard.type('france'); await pg.wait_for_timeout(300); assert await seen(box) == FR, 'new search unfolded'
            await pg.evaluate(f"document.querySelector('{D} .facetbar button.icon').click()")
            # « Dans le dossier ouvert »: unfolded at first, can be folded
            await pg.evaluate(f"document.querySelectorAll('{D} .libbody .seg button')[1].click()"); assert await seen(box) == ['Lieux', 'Lieux/France', 'Lieux/France/Paris']
            await press(tw(box, 'Lieux')); assert await seen(box) == ['Lieux']; await pg.evaluate(f"document.querySelectorAll('{D} .libbody .seg button')[0].click()")
            if not phone: # right list
                await pg.click(D + ' .dock [data-k=split]'); await pg.fill('#libright input[type=search]', 'france'); await folds('#libright', '#libright .tfold button'); await pg.click(D + ' .dock [data-k=split]')
            # Parent picker
            await pg.click(D + ' .node[data-path="Divers"] .more'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Déplacer")'); await pg.wait_for_selector('#movetagdlg')
            if phone: await pg.click('#movetagdlg [data-k=find]')
            elif not await pg.is_visible('#movetagdlg .findline'): await pg.click('#movetagdlg [data-k=find]')
            await pg.fill('#movetagdlg .findline input', 'france'); await folds('#movetagdlg', '#movetagdlg .tfold button'); await pg.click('#movetagdlg [data-k=no]')
            assert not errs, errs; await ctx.close()
        await b.close(); print('OK')
asyncio.run(main())
