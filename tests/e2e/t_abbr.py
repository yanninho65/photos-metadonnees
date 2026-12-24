"""File names with the author's initials [auteur] and the camera's short name [appareil]: initials automatic, camera names only chosen by the user (library), those missing counted,
the camera in place of an author's initials, no dash left without a value. Usage: python3 tests/e2e/t_abbr.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
P = [('samsung', 'Galaxy S26', 'Yann Blanché'), ('samsung', 'SM-S926B', 'Yann Blanché'), ('Apple', 'iPhone 15 Pro', 'Marine Le-Goff'), ('NIKON CORPORATION', 'NIKON D90', ''), ('Canon', 'Canon EOS 80D', 'Marine Le-Goff; Yann Blanché')]
rows = [[i + 1, f'mock:DCIM/P{i}.jpg', 'DCIM/', f'P{i}.jpg', 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i + 1, {'IFD0:Make': a, 'IFD0:Model': m, 'ExifIFD:DateTimeOriginal': f'2026:12:0{i + 1} 10:00:00', **({'XMP-dc:Creator': w.split('; ')} if w else {})}] for i, (a, m, w) in enumerate(P)]
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta && __photoMeta.state.items.length === 5')
        await pg.evaluate("(() => { const m = __photoMeta; m.state.items.forEach(i => m.state.selected.add(i.id)); m.setMobileTab(true); m.renderPanel(); })()")
        S = '#panel section[data-title="Renommer"]'; inp = S + ' .pattern'
        await pg.fill(inp, '[JJ]-'); await pg.locator(inp).scroll_into_view_if_needed(); assert await pg.is_hidden(S + ' [data-k=abbr]')
        await pg.click(S + ' .tok[data-t="[auteur]"]'); assert await pg.input_value(inp) == '[JJ]-[auteur]'
        names = lambda pat: pg.evaluate("""async p => { const m = __photoMeta; for (const i of m.state.items) i.rename = p; const n = m.plannedNames(), r = [...m.state.items].sort((a, b) => a.mid - b.mid).map(i => n.get(i.id).split('.')[0]); for (const i of m.state.items) i.rename = null; return r; }""", pat)
        assert await names('[JJ]-[auteur]') == ['01-YB', '02-YB', '03-MLG', '04', '05-MLGYB'], await names('[JJ]-[auteur]')
        assert (await names('[JJ][auteur]'))[0] == '01YB'
        assert await names('[JJ]-[appareil]') == ['01', '02', '03', '04', '05'], await names('[JJ]-[appareil]')
        await pg.fill(inp, '[JJ]-[appareil]'); assert await pg.inner_text(S + ' [data-k=toname]') == '5 appareils sans abréviation'
        await pg.fill(inp, '[JJ]-[auteur]'); assert await pg.inner_text(S + ' [data-k=toname]') == ''
        await pg.click(S + ' [data-k=abbr]'); D = '#abbrdlg'; await pg.wait_for_selector(D + '[open]'); await pg.wait_for_timeout(200)
        r = lambda n: f'{D} .abbrow[data-n="{n}"]'
        assert await pg.input_value(r('samsung Galaxy S26') + ' input') == ''
        await pg.click(r('Yann Blanché') + ' [data-k=cam]'); await pg.fill(r('samsung Galaxy S26') + ' input', 'S26'); await pg.press(r('samsung Galaxy S26') + ' input', 'Tab')
        await pg.fill(r('Apple iPhone 15 Pro') + ' input', 'iP15'); await pg.press(r('Apple iPhone 15 Pro') + ' input', 'Tab'); await pg.fill(r('Marine Le-Goff') + ' input', 'ML'); await pg.press(r('Marine Le-Goff') + ' input', 'Tab')
        assert await pg.evaluate(f"(() => {{ const d = document.querySelector('{D}'); return d.scrollWidth <= d.clientWidth + 1; }})()"); await pg.screenshot(path='tests/output/abbr.png')
        await pg.click(D + ' .frow button:not(.gfold)'); await pg.wait_for_timeout(400); assert '01-S26' in await pg.inner_text(S + ' .prev'), await pg.inner_text(S + ' .prev')
        assert await pg.inner_text(S + ' [data-k=toname]') == '2 appareils sans abréviation'
        await pg.locator(S + ' .prev').scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/abbr_panel.png')
        assert await names('[JJ]-[auteur]') == ['01-S26', '02', '03-ML', '04', '05-ML'] and await names('[JJ] [appareil]') == ['01 S26', '02', '03 iP15', '04', '05']
        k = await pg.evaluate("Object.entries(__photoMeta.lib().autotags).filter(([k, e]) => k.startsWith('abr|') && !e.del).map(([k, e]) => e.p).sort()"); assert k == ['Apple iPhone 15 Pro → iP15', 'Marine Le-Goff → ML', 'Yann Blanché → [appareil]', 'samsung Galaxy S26 → S26'], k
        await pg.evaluate("__photoMeta.openLibrary('renames')"); await pg.click('#libdlg [data-k=abbr]'); await pg.wait_for_selector(D + '[open]')
        assert not errs, errs
        await b.close(); print('t_abbr OK')
asyncio.run(main())
