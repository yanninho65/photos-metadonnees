"""« Lignes sous les photos »: the number of lines chosen is the number of lines drawn, in every view and size."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
KEYS = ['name', 'date', 'zone', 'tags', 'size', 'type', 'folder']
ROWS = """() => [...document.querySelectorAll('#grid .card .cap')].map(c => { const b = c.getBoundingClientRect(), k = c.parentElement.getBoundingClientRect();
  return { rows: [...c.children].map(e => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight))),
    cut: b.bottom > k.bottom + 1 || c.scrollHeight > c.clientHeight + 1 }; })"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        bad = []
        for name, o in {'pc': dict(viewport={'width': 1400, 'height': 900}), 'phone': dict(viewport={'width': 412, 'height': 900}, is_mobile=True, has_touch=True)}.items():
            ctx = await b.new_context(**o); pg = await ctx.new_page()
            await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
            await pg.evaluate("""async () => { const root = await navigator.storage.getDirectory(), d = await root.getDirectoryHandle('cl', { create: true });
                for (const n of ['IMG_0001.heic', 'PHOTO_0003.jpg']) { const w = await (await d.getFileHandle(n, { create: true })).createWritable();
                  await w.write(await (await fetch('fixtures/' + n)).arrayBuffer()); await w.close(); }
                await __photoMeta.loadFolder(d); }""")
            await pg.wait_for_function("!__photoMeta.state.loading && __photoMeta.state.items.length === 2 && __photoMeta.state.items.every(i => i.meta)", timeout=90000)
            await pg.evaluate("() => { const M = __photoMeta, l = M.state.items; for (const it of l) M.setEdit(it, 'tags', ['Un', 'Deux']); M.afterEdit(l); }")
            await pg.click('#btn-view')
            for k in await pg.eval_on_selector_all('#caps-chips [data-k]', 'l => l.map(e => e.dataset.k)'):
                on = await pg.eval_on_selector(f'#caps-chips [data-k={k}]', 'e => e.classList.contains("on")')
                if on != (k in KEYS): await pg.click(f'#caps-chips [data-k={k}]')
            opts = await pg.eval_on_selector_all('#caplines-seg [data-n]', 'l => l.map(e => Number(e.dataset.n))')
            for lay in ['grid', 'list']:
                await pg.click(f'#layout-seg [data-layout={lay}]')
                for size in 'sml':
                    await pg.evaluate("s => document.querySelector(`#viewdlg .sizesec [data-thumbs=${s}], #viewdlg .sizesec [data-size=${s}]`)?.click()", size)
                    assert await pg.evaluate('document.documentElement.dataset.thumbs') == size
                    for n in opts:
                        await pg.click(f'#caplines-seg [data-n="{n}"]')
                        for r in await pg.evaluate(ROWS):
                            ok = not r['cut'] and (sum(r['rows']) == n if n else all(r['rows']) and len(r['rows']) >= 6)
                            if not ok: bad.append((name, lay, size, n, r))
            # Keywords alone: they fill the lines chosen when long enough, no empty line when short
            await pg.click('#layout-seg [data-layout=grid]')
            for k in KEYS:
                if k != 'tags': await pg.click(f'#caps-chips [data-k={k}]')
            for tags, want in [([f'Mot-clé {i}' for i in range(60)], 6), (['Un'], 1)]:
                await pg.evaluate("t => { const M = __photoMeta, l = M.state.items; for (const it of l) M.setEdit(it, 'tags', t); M.afterEdit(l); }", tags)
                for n in (6, 0):
                    await pg.click(f'#caplines-seg [data-n="{n}"]')
                    got = [r['rows'] for r in await pg.evaluate(ROWS)]; print(name, 'tags', len(tags), n, got)
                    assert all(r == [want] if n or want == 1 else r[0] > 6 for r in got), got
                    cut = [r['cut'] for r in await pg.evaluate(ROWS)]; assert n or not any(cut), 'Auto: nothing cut'
            await pg.click('#caplines-seg [data-n="6"]')
            tops = await pg.eval_on_selector_all('#caplines-seg button', 'l => new Set(l.map(e => e.offsetTop)).size'); assert tops == 1, 'one line'
            await pg.screenshot(path=f'tests/output/caplines_{name}.png')
            await ctx.close()
        for x in bad: print(*x)
        assert not bad, len(bad)
        print('OK')
        await b.close()
asyncio.run(main())
