"""Long names are never cut (Yann's rule): suggestions, chips, bars, captions, large view, windows. Phone and computer.
Any visible text cut by its own box (ellipsis, clamp) or running out of the screen is reported."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
L = 'Téléphone/Samsung Galaxy/Samsung Galaxy S23 Ultra édition spéciale anniversaire de Washington'
WHO = 'Marie-Antoinette de la Rochefoucauld-Montmorency'
CUT = """() => { const out = [];
  for (const e of document.querySelectorAll('body *')) {
    if (e.closest('svg, select, [aria-hidden=true], .strip, .vstrip, .leaflet-control-attribution') || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const field = e.matches('textarea, input[type=text]'), text = field ? e.value : [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join('').trim();
    if (!text) continue;
    const r = e.getBoundingClientRect(), s = getComputedStyle(e); if (!r.width || !r.height) continue;
    const top = document.querySelector('dialog:modal'); if (top && !top.contains(e)) continue;
    let why = '';
    if ((s.overflowX !== 'visible' || field) && e.scrollWidth > e.clientWidth + 1) why = 'width';
    else if (s.overflowY !== 'visible' && e.scrollHeight > e.clientHeight + 3 && s.display !== 'inline' && !/auto|scroll/.test(s.overflowY)) why = 'height';
    else if (s.display !== 'inline' && !e.closest('#incbar') && (r.right > innerWidth + 1 || r.left < -1)) why = 'screen';
    if (why) out.push(`${why}: ${e.tagName}#${e.id}.${e.className} « ${text.slice(0, 70)} »`);
  }
  return [...new Set(out)]; }"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        bad = []
        for name, o in {'phone': dict(viewport={'width': 390, 'height': 860}, is_mobile=True, has_touch=True), 'pc': dict(viewport={'width': 1300, 'height': 900})}.items():
            ctx = await b.new_context(**o); pg = await ctx.new_page(); logs = []
            pg.on('pageerror', lambda e: logs.append(str(e)))
            async def look(what):
                await pg.wait_for_timeout(350); l = await pg.evaluate(CUT)
                await pg.screenshot(path=f'tests/output/long_{name}_{what}.png')
                bad.extend(f'{name} {what} {x}' for x in l)
            await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
            await pg.evaluate("""async ([L, WHO]) => { const root = await navigator.storage.getDirectory(), N = '26-12-28 Promenade en famille autour du Lincoln Memorial et du bassin';
                try { await root.removeEntry(N, { recursive: true }); } catch {}
                const d = await root.getDirectoryHandle(N, { create: true });
                for (const [n, to] of [['PHOTO_0003.jpg', '20261228_184512_Washington_Lincoln_Memorial_reflecting_pool_Marine_et_Celeste.jpg'], ['PHOTO_0003.jpg', 'b.jpg'], ['PHOTO_0003.jpg', 'c.jpg']]) { const w = await (await d.getFileHandle(to, { create: true })).createWritable();
                  await w.write(await (await fetch('fixtures/' + n)).arrayBuffer()); await w.close(); }
                await __photoMeta.loadFolder(d); }""", [L, WHO])
            await pg.wait_for_function("!__photoMeta.state.loading && __photoMeta.state.items.length === 3 && __photoMeta.state.items.every(i => i.meta)", timeout=90000)
            await pg.evaluate("""([L, WHO]) => { const M = __photoMeta, l = M.state.items, a = l.find(i => i.name.length > 20);
                localStorage.setItem('pm.caps', JSON.stringify(['name', 'date', 'title', 'tags', 'people', 'folder']));
                for (const it of l.filter(x => x !== a)) { M.setEdit(it, 'tags', [L]); M.setEdit(it, 'author', [WHO]); }
                M.setEdit(a, 'title', 'Coucher de soleil sur le bassin du Lincoln Memorial avec toute la famille réunie');
                M.setEdit(a, 'faces', [{ name: WHO, x: .8, y: .6, w: .18, h: .38 }, { name: WHO, x: .02, y: .1, w: .15, h: .2 }]);
                M.libPut('tags', L, {}); M.libPut('authors', WHO, {}); M.afterEdit(l);
                M.state.selected.clear(); M.state.selected.add(a.id); M.renderPanel(); }""", [L, WHO])
            await look('grid')
            await pg.evaluate("__photoMeta.setMobileTab(true)")
            await pg.evaluate("document.querySelectorAll('#panel section.closed h3').forEach(h => h.click())")
            await look('panel')
            f = pg.locator('#panel section:has(h3:text-is("Mots-clés")) input[type=text]').first
            await f.fill(''); await f.type('S23'); await pg.wait_for_selector('.suggitem')
            await pg.locator('.sugglist').scroll_into_view_if_needed(); await look('suggest')
            got = await pg.evaluate("[...document.querySelectorAll('.suggitem')].map(e => [e.innerText, e.offsetHeight])"); print(got)
            assert any(L in t.replace(' › ', '/') and (name == 'pc' or y > 40) for t, y in got), got
            await f.fill('')
            # Enter in a wrapping field = change, no new line
            t = pg.locator('#panel section:has(h3:text-is("Titre et légende")) textarea').first
            await t.fill('Un titre'); await t.press('Enter'); await pg.wait_for_timeout(100)
            assert await pg.evaluate("__photoMeta.state.items.find(i => i.name.length > 20).edits.title") == 'Un titre'
            await pg.evaluate("__photoMeta.setMobileTab(false); __photoMeta.setView('big')"); await pg.wait_for_timeout(500); await look('large')
            await pg.evaluate("document.documentElement.dataset.faceboxes = 'on'"); await pg.screenshot(path=f'tests/output/long_{name}_large.png'); r = await pg.evaluate("""() => { const s = document.querySelector('#viewer .stage').getBoundingClientRect(); return [...document.querySelectorAll('#viewer .face span')].map(e => { const b = e.getBoundingClientRect(); return b.left >= s.left - 1 && b.right <= s.right + 1 && b.bottom <= s.bottom + 1; }); }""")
            assert r and all(r), r
            await pg.locator('#viewer .face').first.click(); await look('facemenu'); await pg.keyboard.press('Escape')
            await pg.evaluate("__photoMeta.setView('grid'); __photoMeta.setMobileTab(false)")
            await pg.click('#btn-filters' if await pg.locator('#btn-filters').count() else '#fbar [data-k=filter]'); await look('filters')
            chip = pg.locator('dialog[open] .fchip', has_text=WHO).first
            if await chip.count(): await chip.click(); await look('filters2')
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200); await look('filtered')
            for tab in ['tags', 'authors', 'faces']:
                await pg.evaluate(f"__photoMeta.openLibrary ? void __photoMeta.openLibrary('{tab}') : 0"); await look('lib_' + tab)
            assert not logs, logs
            await ctx.close()
        for x in bad: print(x)
        assert not bad, len(bad)
        print('OK'); await b.close()
asyncio.run(main())
