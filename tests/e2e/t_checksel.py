"""« Vérifier » of the photos selected (phone, computer; mock bridge): button on the line of « Modifier », no count, nothing searched before it is pressed;
same checks as one photo in the edit view. Usage: python3 tests/e2e/t_checksel.py http://localhost:8765/apk.html"""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
src = open('tests/e2e/t_photocheck.py').read(); exec(src[src.index('D = {'):src.index('async def main')])

async def run(p, phone):
    b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = await b.new_context(viewport={'width': 384, 'height': 832} if phone else {'width': 1300, 'height': 800}, is_mobile=phone, has_touch=phone)
    await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
    pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); await auto_ask(pg)
    await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
    await pg.evaluate("""async (names) => { const d = new Uint8Array(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer());
      for (const n of names) __mockFs.set('DCIM/Camera/' + n, { data: d.slice(), mtime: 1777818000000 }); }""", list(METAS))
    await pg.wait_for_function(f'__photoMeta.state.items.length === {len(rows)}', timeout=30000)
    await pg.evaluate('window.__photoMeta.putIncomplete([], [])') # nothing expected of a photo here (« Incomplet »: t_incomplete)
    await pg.evaluate("__photoMeta.state.items.forEach(i => { i.meta.light = false; })"); await pg.evaluate(FACES.replace('[near(ann), unit(), unit()]', '[unit(), near(ann), unit()]'))
    B, W, tag = '#act-check:not(.hidden)', '#checkdlg', 'phone' if phone else 'pc'
    async def pick(names):
        await pg.evaluate("(l) => { const m = __photoMeta; m.state.selected.clear(); for (const i of m.state.items) if (l.includes(i.name)) m.state.selected.add(i.id); m.renderPanel(); m.setMobileTab(false); }", names)
    secs = lambda: pg.evaluate("[...document.querySelectorAll('#checkdlg .fsec')].map(s => s.dataset.k)")
    sel = lambda: pg.evaluate("__photoMeta.state.items.filter(i => __photoMeta.state.selected.has(i.id)).map(i => i.name)")
    assert not await pg.locator(B).count()
    ALL = list(METAS); await pick(ALL[:-1]); await pg.wait_for_selector(B); await pg.wait_for_timeout(900)
    # no count, nothing searched
    assert await pg.inner_text(B) == '' and not await pg.evaluate('__photoMeta.state.items.some(i => i.pk)')
    line = lambda: pg.evaluate("""(() => { const l = [...document.querySelectorAll('#actions > *')].filter(b => b.offsetParent).map(b => { const r = b.getBoundingClientRect(); return [b.id, Math.round(r.top + r.height / 2), r.left, r.right, Math.round(r.width)]; });
      return { l, ok: l.every(x => x[2] >= 0 && x[3] <= innerWidth), y: Object.fromEntries(l.map(x => [x[0], x[1]])) }; })()""")
    x = await line(); print(tag, x['l']); assert x['ok']
    if phone: assert abs(x['y']['act-check'] - x['y']['tab-edit']) <= 1, x
    await pg.screenshot(path=f'tests/output/checksel_{tag}_button.png')
    await pg.click(B); await pg.wait_for_selector(W + ' .fsec'); await pg.wait_for_timeout(300); s = await secs(); print(s, await pg.inner_text(W + ' .sheethead')); await pg.screenshot(path=f'tests/output/checksel_{tag}.png')
    # the same as each photo alone (window of one photo)
    assert s == ['faces', 'c-tags', 'c-title', 'tags', 'todo-date'], s
    assert await pg.locator(W + ' .ckface').count() == 3 and '3 fichiers à revoir sur 5' in await pg.inner_text(W + ' .sheethead')
    # by person proposed, those without a proposition last
    x = await pg.evaluate("[...document.querySelectorAll('#checkdlg .ckgrp, #checkdlg .ckface')].map(e => e.className === 'ckgrp' ? e.innerText.replace(/\\s+/g, ' ').trim() : e.querySelector('[data-k=yes]') ? 'yes' : 'no')")
    print(x); assert [re.sub(r' ?\d+$', '', y) for y in x] == ['Peut-être Ann', 'yes', 'Sans proposition', 'no', 'no'], x
    # photo opened, back: same window, same selection
    await pg.click(W + ' [data-k="c-title"] [data-k="show"]'); await pg.wait_for_selector(W, state='detached'); await pg.evaluate('__photoMeta.setMobileTab(false)' if phone else '__photoMeta.back()')
    await pg.wait_for_selector(W + ' .fsec'); assert await secs() == s and sorted(await sel()) == sorted(ALL[:-1]), await sel()
    # corrected, accepted, ignored, named
    await pg.click(W + ' [data-k="tags"] [data-k="fix"]'); await pg.click(W + ' [data-k="todo-date"] button[title="Ignorer"]'); await pg.click(W + ' [data-k="c-title"] button[title="Ignorer"]')
    await pg.click(W + ' .ckface [data-k="yes"]'); await pg.wait_for_function("document.querySelectorAll('#checkdlg .ckface').length === 2")
    assert await secs() == ['faces'], await secs() # keywords corrected: written everywhere
    await pg.click(W + ' button:has-text("Réafficher les ignorés (2)")'); assert 'todo-date' in await secs()
    # look-alikes: a pair of selected photos told once
    await pg.click(W + ' .frow button:has-text("Fermer")'); assert sorted(await sel()) == sorted(ALL[:-1])
    x = await line(); print(tag, 'dirty', x['l']); assert x['ok']
    if phone: assert abs(x['y']['act-check'] - x['y']['tab-edit']) <= 1, x
    await pg.screenshot(path=f'tests/output/checksel_{tag}_dirty.png')
    await pg.evaluate("async () => { const m = __photoMeta; for (const n of ['T1.jpg', 'T2.jpg']) await m.dupTest(m.state.items.find(i => i.name === n)); }")
    await pick(['T1.jpg', 'T2.jpg']); await pg.click(B); await pg.wait_for_selector(W + ' [data-k="dups"]'); assert await pg.locator(W + ' [data-k="dups"] li').count() == 1
    await pg.click(W + ' .frow button:has-text("Fermer")')
    # one photo in the grid of a phone: the window of one photo; nothing selected: no button
    if phone:
        await pick(['BAD.jpg']); await pg.wait_for_timeout(600); assert await pg.inner_text(B) == ''; await pg.click(B); await pg.wait_for_selector(W + ' .preview'); await pg.click(W + ' .frow button:has-text("Fermer")')
    await pick([]); assert not await pg.locator(B).count()
    assert not errs, errs; await b.close()
async def main():
    async with async_playwright() as p:
        for phone in (True, False): await run(p, phone)
    print('OK t_checksel')
asyncio.run(main())
