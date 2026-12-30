"""Long lists: only the rows around what is on screen are drawn. Jump with the fast scroll, scroll up through what is not drawn
yet (nothing moves on screen, no photo missing), redraw in place, header of the group under way, back to the top.
Usage: python3 tests/e2e/t_longlist.py http://localhost:8765/apk.html"""
import asyncio, sys
from playwright.async_api import async_playwright
import perfdata
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
N = 9000
TOP = """() => { const g = document.querySelector('#grid'), r = g.getBoundingClientRect(); for (let y = 90; y < 400; y += 30) { const c = document.elementFromPoint(r.left + 40, r.top + y)?.closest('.card'); if (c) return { id: +c.dataset.id, pos: +c.dataset.pos, y: Math.round(c.getBoundingClientRect().top), n: g.querySelectorAll('.card').length, gap: !!g.querySelector('.gridgap') }; } return null; }"""
SOUND = """() => { const g = document.querySelector('#grid'), l = [...g.querySelectorAll('[data-row]')].map(x => +x.dataset.row), heads = [...g.querySelectorAll('.ghead')].length, gap = g.querySelector('.gridgap');
  const own = gap && gap.nextElementSibling.classList.contains('ghead') && +gap.nextElementSibling.nextElementSibling.dataset.row !== l[0] + 1 ? l.slice(1) : l; return own.every((x, i) => !i || x === own[i - 1] + 1); }"""

AT = """(id) => { const c = document.querySelector(`#grid .card[data-id="${id}"]`); return c && Math.round(c.getBoundingClientRect().top); }"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for view, layout in (((412, 900), 'grid'), ((412, 900), 'mosaic'), ((1300, 800), 'grid')):
            ctx = await b.new_context(viewport={'width': view[0], 'height': view[1]}, is_mobile=view[0] < 500, has_touch=view[0] < 500, user_agent=perfdata.UA)
            await ctx.add_init_script(f"localStorage.setItem('pm.layout', '{layout}')")
            pg = await perfdata.phone(ctx, URL, N, 0); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            for group in ('', 'month', 'folder'):
                await pg.evaluate(f"document.querySelector('#grid').scrollTop = 0; __photoMeta.setFacet({{ group: '{group}' }})"); await pg.wait_for_timeout(400)
                drag = """async (f) => { const b = document.querySelector('#fastscroll'), t = b.querySelector('.fs-thumb'); t.setPointerCapture = () => {}; const r = b.getBoundingClientRect(), e = (k, y) => t.dispatchEvent(new PointerEvent(k, { bubbles: true, pointerId: 1, clientX: r.left + 4, clientY: y }));
                  e('pointerdown', t.getBoundingClientRect().top + 5); for (let i = 1; i <= 8; i++) { e('pointermove', r.top + r.height * f * i / 8); await new Promise(q => requestAnimationFrame(q)); } e('pointerup', r.top + r.height * f); }"""
                await pg.evaluate("document.querySelector('#grid').scrollTop = 900"); await pg.wait_for_timeout(200)
                await pg.evaluate(drag, .6); await pg.wait_for_timeout(400)
                t = await pg.evaluate(TOP); at = (view, layout, group)
                assert t and t['n'] < 1500 and t['gap'], (at, t); assert await pg.evaluate(SOUND), at
                if group: assert await pg.evaluate("document.querySelector('.gridgap').nextElementSibling.classList.contains('ghead')"), at
                # Up by small steps through rows not drawn yet: each photo in its turn, at its place
                last = t['pos']
                for _ in range(40):
                    a = await pg.evaluate(TOP); y = await pg.evaluate("() => { const g = document.querySelector('#grid'), y = g.scrollTop; g.scrollTop -= 300; return y - g.scrollTop; }")
                    m = await pg.evaluate(AT, a['id'])
                    assert abs(m - a['y'] - y) <= 2, ('moved', at, a, y, m); await pg.wait_for_timeout(40)
                    m2 = await pg.evaluate(AT, a['id'])
                    assert abs(m2 - m) <= 2, ('moved when drawn', at, m, m2)
                    n = await pg.evaluate(TOP); assert n and n['pos'] <= last, (at, n, last); last = n['pos']
                assert await pg.evaluate(SOUND), at
                # Redraw: same photo at the same place, few cards
                a = await pg.evaluate(TOP); await pg.evaluate("__photoMeta.refreshFacet()"); await pg.wait_for_timeout(250)
                z = await pg.evaluate(TOP); assert z['id'] == a['id'] and abs(z['y'] - a['y']) <= 2 and z['n'] < 900, (at, a, z)
                # Far inside what is not drawn, then the very top, then the end
                await pg.evaluate("document.querySelector('#grid').scrollTop /= 3"); await pg.wait_for_timeout(300); z = await pg.evaluate(TOP); assert z and z['pos'] < a['pos'], (at, a, z); assert await pg.evaluate(SOUND), at
                await pg.evaluate("document.querySelector('#grid').scrollTop = 0"); await pg.wait_for_timeout(300); z = await pg.evaluate("[document.querySelector('#grid .card').dataset.pos, !!document.querySelector('.gridgap'), document.querySelector('#grid').scrollTop]"); assert z == ['0', False, 0], (at, z)
                await pg.evaluate("document.querySelector('#grid').scrollTop = 900"); await pg.wait_for_timeout(200); await pg.evaluate(drag, 1.05); await pg.wait_for_timeout(300)
                z = await pg.evaluate("(() => { const g = document.querySelector('#grid'), l = [...g.querySelectorAll('.card')]; return [+l.pop().dataset.pos, g.scrollTop + g.clientHeight >= g.scrollHeight - 4, !!g.querySelector('.gridend')]; })()"); assert z[0] >= N - 1 and z[1] and not z[2], (at, z)
            # The photo left in the large view is found in a list never drawn that far
            await pg.evaluate("(() => { const m = __photoMeta; document.querySelector('#grid').scrollTop = 0; m.setFacet({ group: '' }); const it = m.visibleItems()[6000]; m.state.selected.clear(); m.state.selected.add(it.id); m.state.anchor = it.id; m.setView('big'); m.setView('grid'); window.__id = it.id; })()"); await pg.wait_for_timeout(300)
            z = await pg.evaluate("""(() => { const r = document.querySelector(`#grid .card[data-id="${__id}"]`).getBoundingClientRect(); return [r.top, r.bottom, document.querySelectorAll('#grid .card').length]; })()"""); assert z[0] < view[1] and z[1] > 0 and z[2] < 900, z
            assert not errs, errs; print('ok', view, layout); await ctx.close()
        await b.close()
asyncio.run(main())
