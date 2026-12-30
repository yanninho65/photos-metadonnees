"""Phone, « Vérifier »: field « Nom » of a face touched: the face stays in sight over the keyboard, names offered before anything is typed (looks like, same day,
same folder, most frequent; not those already there nor refused), only once touched. Usage: python3 tests/e2e/t_firstnames.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M = '__photoMeta'
DIR = 'Photos/Photos communes à trier/2026/26 Avec un long nom Washington/26-11 Un autre long nom de dossier/'
def meta(day, *who): return {'ExifIFD:DateTimeOriginal': f'2026:11:{day:02d} 10:00:00', 'XMP-dc:Subject': list(who), 'XMP-digiKam:TagsList': ['Personnes/' + w for w in who]}
SPEC = [(DIR, 9, []), (DIR, 9, ['Déjà']), (DIR, 9, []), (DIR, 12, ['Dossier']), ('Autre/', 9, ['Jour'])] + [('Autre/', 20, ['Souvent'])] * 3 + [('Autre/', 21, ['Refusée'])] * 4 + [('Autre/', 22, ['Rare'])]
rows = [[i, f'mock:{d}P{i}.jpg', d, f'P{i}.jpg', 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, meta(day, *who)] for i, (d, day, who) in enumerate(SPEC, 1)]
FACES = """() => { const m = __photoMeta, N = 128; let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5;
  const unit = () => { const v = Array.from({ length: N }, rnd), l = Math.hypot(...v); return v.map(x => x / l); };
  const a = unit(), u = unit(), far = a.map((x, i) => x + u[i] * 0.52); // like Proche, too far to be proposed
  m.libPut('faces', 'Proche', { d: [a, a, a] });
  for (const n of ['P1.jpg', 'P2.jpg', 'P3.jpg']) { const it = m.state.items.find(i => i.name === n);
    it.faceScan = [{ x: 0.1, y: 0.2, w: 0.2, h: 0.3, desc: Float32Array.from(n === 'P1.jpg' ? far : unit()), no: ['Refusée'], thumb: '' }]; it.faceScanned = it.faceFull = true; it.faceStamp = null; } }"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 412, 'height': 892}, is_mobile=True, has_touch=True); errs = []
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': 99}) + ';')
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === {len(rows)}')
        await pg.evaluate(f'{M}.putIncomplete([], [])'); await pg.evaluate(FACES)
        await pg.evaluate(f"(() => {{ const m = {M}; m.state.selected.clear(); for (const i of m.state.items) if (['P1.jpg', 'P2.jpg', 'P3.jpg'].includes(i.name)) m.state.selected.add(i.id); m.renderPanel(); }})()")
        await pg.click('#act-check:not(.hidden)'); await pg.wait_for_selector('#checkdlg .ckface'); await pg.wait_for_timeout(400)
        assert await pg.locator('#checkdlg .ckface').count() == 3 and not await pg.locator('.sugglist').count()
        names = lambda: pg.locator('#checkdlg .sugglist .suggitem').all_inner_texts()
        async def touch(n): # row of a photo; keyboard up
            row = pg.locator('#checkdlg .ckface').filter(has_text=n); await pg.set_viewport_size({'width': 412, 'height': 892}); await row.locator('input').scroll_into_view_if_needed()
            await row.locator('input').tap(); await pg.set_viewport_size({'width': 412, 'height': 540}); await pg.wait_for_timeout(700)
            head = await pg.evaluate("(() => { const d = document.querySelector('#checkdlg'); let y = d.getBoundingClientRect().top; for (const k of d.children) { const c = getComputedStyle(k); if (c.position === 'sticky' && c.top !== 'auto') y = Math.max(y, k.getBoundingClientRect().bottom); } return y; })()")
            t, f, l = await row.locator('.ckthumb').bounding_box(), await row.locator('input').bounding_box(), await pg.locator('.sugglist .suggitem').first.bounding_box()
            print(n, 'head', head, 'thumb', t, 'field', f, 'list', l); assert t['y'] >= head - 1 and f['y'] + f['height'] <= 540 and l['y'] + l['height'] <= 540
            return row
        r = await touch('P1.jpg'); x = await names(); print(x); await pg.screenshot(path='tests/output/firstnames.png')
        assert x[:4] == ['Proche', 'Déjà', 'Jour', 'Dossier'] or x[:4] == ['Proche', 'Jour', 'Déjà', 'Dossier'], x
        assert x[4:] == ['Souvent', 'Rare'], x
        # typed: matches alone; emptied: the names again; chosen: field filled, keyboard gone
        i = r.locator('input'); await i.press_sequentially('sou'); assert await names() == ['Souvent']; await i.press('Backspace'); await i.press('Backspace'); await i.press('Backspace'); assert await names() == x
        await pg.locator('.sugglist .suggitem', has_text='Jour').tap(); await pg.wait_for_timeout(300); assert await i.input_value() == 'Jour' and not await pg.locator('.sugglist').count() and await pg.evaluate("document.activeElement.tagName") != 'INPUT'
        await r.locator('[data-k=name]').tap(); await pg.wait_for_function("document.querySelectorAll('#checkdlg .ckface').length === 2")
        assert await pg.evaluate(f"{M}.cur({M}.state.items.find(i => i.name === 'P1.jpg'), 'faces').map(f => f.name)") == ['Jour']
        # already on the photo: not offered; the last row too keeps its face
        await touch('P2.jpg'); assert 'Déjà' not in await names() and 'Refusée' not in await names(), await names()
        await touch('P3.jpg'); await pg.screenshot(path='tests/output/firstnames_last.png')
        # focus alone (a button, Tab): nothing
        await pg.evaluate("document.activeElement.blur()"); await pg.wait_for_timeout(400); await pg.evaluate("document.querySelector('#checkdlg .ckface input').focus()"); await pg.wait_for_timeout(200); assert not await pg.locator('.sugglist').count()
        assert not errs, errs; await b.close(); print('OK t_firstnames')
asyncio.run(main())
