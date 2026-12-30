"""Frames of named people written for another orientation: found (framesTurn), told in Vérifier, turned in the face viewer (blue button), the faces
leave the list once the photo is left; nobody proposed twice on a photo; the frame of a person that was on no face moves; a learned face that
looks like none of the others is not used; an action in the viewer answers at once and the list follows."""
import asyncio, sys
sys.path.insert(0, 'tests/e2e')
from t_swipe import touch
from playwright.async_api import async_playwright
URL = 'http://localhost:8765/Photos-metadonnees.html'
SETUP = """async () => {
  const M = __photoMeta, root = await navigator.storage.getDirectory();
  try { await root.removeEntry('learn', { recursive: true }); } catch {}
  const d = await root.getDirectoryHandle('learn', { create: true });
  const buf = await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer();
  for (const n of ['A.jpg', 'B.jpg', 'C.jpg']) { const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close(); }
  await M.loadFolder(d);
}"""
FACES = """() => {
  const M = __photoMeta;
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const unit = (r) => { const v = Array.from({ length: 128 }, rnd), n = Math.hypot(...v); return v.map(x => x / n * r); };
  const near = (c, r) => { const u = unit(r); return c.map((x, i) => x + u[i]); };
  window.P = { ann: unit(0.6), bob: unit(0.6) }; window.near = near; window.unit = unit;
  const faces = (l) => l.map((desc, i) => ({ x: 0.05 + i * 0.15, y: 0.1, w: 0.1, h: 0.1, desc, thumb: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }));
  const [a, b, c] = ['A.jpg', 'B.jpg', 'C.jpg'].map(n => M.state.items.find(i => i.name === n));
  a.faceScan = faces([near(P.ann, 0.2), near(P.ann, 0.2), near(P.ann, 0.2), near(P.bob, 0.2)]);
  b.faceScan = faces([near(P.ann, 0.2), near(P.bob, 0.2), near(P.bob, 0.2), unit(1)]);
  const r = near(P.ann, 0.25); c.faceScan = faces([r, near(r, 0.1), P.ann.map((x, i) => (x + P.bob[i]) / 2)]);
  for (const it of [a, b, c]) { it.faceScanned = it.faceFull = true; it.faceStamp = null; }
}"""
S = "(() => Object.fromEntries(__photoMeta.unknownFaces().map(f => [f.it.name[0] + f.i, f.sugg + (f.sure ? '!' : '')])))()"
NAME = "([ids, n]) => { const M = __photoMeta; M.nameFaces(M.unknownFaces().filter(f => ids.includes(f.it.name[0] + f.i)), n); }"
CNT = "n => { const e = __photoMeta.lib().faces[n]; return e && !e.del ? e.d.length : 0; }"


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width': 412, 'height': 900}, has_touch=True, is_mobile=True)).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(SETUP)
        await pg.wait_for_function("__photoMeta.state.items.length === 3 && __photoMeta.state.items.every(i => i.meta) && !__photoMeta.state.loading", timeout=90000)
        await pg.evaluate(FACES)
        await pg.evaluate("""() => { const M = __photoMeta, [a, b, c] = ['A.jpg', 'B.jpg', 'C.jpg'].map(n => M.state.items.find(i => i.name === n));
          for (const [n, v] of [['Ann', P.ann], ['Bob', P.bob]]) M.learnFaces(n, Array.from({ length: 6 }, () => near(v, 0.25)));
          const F = (x, y, desc) => ({ x, y, w: 0.1, h: 0.12, desc, thumb: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' });
          a.faceScan = [F(0.2, 0.1, near(P.ann, 0.2)), F(0.6, 0.3, near(P.bob, 0.2))];
          M.setEdit(a, 'faces', [{ name: 'Ann', x: 0.7, y: 0.78, w: 0.1, h: 0.12 }, { name: 'Bob', x: 0.3, y: 0.58, w: 0.1, h: 0.12 }]);
          b.faceScan = [F(0.2, 0.1, near(P.ann, 0.15)), F(0.6, 0.3, near(P.ann, 0.3))];
          c.faceScan = [F(0.2, 0.1, near(P.ann, 0.2)), F(0.5, 0.1, near(P.bob, 0.2))];
          M.setEdit(c, 'faces', [{ name: 'Ann', x: 0.2, y: 0.1, w: 0.1, h: 0.12 }]); M.afterEdit([a, b, c]); }""")
        turn = "(() => [...__photoMeta.state.items].sort((a, b) => a.name < b.name ? -1 : 1).map(i => __photoMeta.framesTurn(i)))()"
        assert await pg.evaluate(turn) == [3, 0, 0], await pg.evaluate(turn)
        g = await pg.evaluate("__photoMeta.findProblems(__photoMeta.state.items).groups.filter(g => g.k === 'turn').map(g => g.list.map(e => e.it.name + e.to[0].text))"); assert g == [['A.jpgPivoter 180°']], g
        s = await pg.evaluate(S); print(s)
        assert s['A0'].startswith('Ann') and s['A1'].startswith('Bob') and s['B0'].startswith('Ann') and s['B1'] == '' and s['C1'].startswith('Bob') and 'C0' not in s, s
        # Viewer: the good turn is the blue button; the photo stays until left, then its faces are off the list
        await pg.evaluate("__photoMeta.openUnknownFaces()"); await pg.wait_for_selector('#facesdlg .card')
        await pg.locator('#facesdlg .card[data-id^="%d:0"]' % await pg.evaluate("__photoMeta.state.items.find(i => i.name === 'A.jpg').id")).click(); await pg.wait_for_selector('#faceviewdlg .facerot')
        assert await pg.eval_on_selector_all('#faceviewdlg .facerot button.good', "l => l.map(b => b.textContent)") == ['180°']
        await pg.wait_for_timeout(400); await pg.screenshot(path='tests/output/faceturn_before.png')
        # Dragged with a finger: next / previous; not when too short, nor zoomed (the photo moves); a tap on a frame still chooses it
        n = lambda: pg.inner_text('#faceviewdlg .ufnav .grow'); at = await n(); k = int(at.split()[1]); go = lambda i: at.replace(f'Visage {k} ', f'Visage {i} ')
        await touch(pg, '#faceviewdlg .ufpic', -140); assert await n() == go(k + 1), await n()
        await touch(pg, '#faceviewdlg .ufpic', 140); assert await n() == at, await n()
        await touch(pg, '#faceviewdlg .ufzoom', -90); assert await n() == go(k + 1), await n()
        await touch(pg, '#faceviewdlg .ufzoom', 90); assert await n() == at, await n()
        await touch(pg, '#faceviewdlg .ufpic', -25); assert await n() == at, await n()
        await pg.click('#faceviewdlg .zbtn'); await touch(pg, '#faceviewdlg .ufpic', -140); assert await n() == at and await pg.locator('#faceviewdlg .ufpic.zoomed').count() == 1, await n()
        await pg.click('#faceviewdlg .zbtn'); await pg.wait_for_timeout(700); await pg.locator('#faceviewdlg .face.unnamed').tap(); await pg.wait_for_timeout(700); assert await n() != at
        await pg.locator('#faceviewdlg .face.unnamed').tap(); assert await n() == at
        await pg.click('#faceviewdlg .facerot button.good')
        assert "C'est Ann" in await pg.inner_text('#faceviewdlg .ufact') and not await pg.query_selector('#faceviewdlg .ufyes')
        await pg.screenshot(path='tests/output/faceturn_after.png')
        assert (await n()).endswith('/ 5'); await pg.click('#faceviewdlg [data-k=next]'); assert (await n()).endswith('/ 3'), await n()
        assert await pg.evaluate(turn) == [0, 0, 0]
        # « C'est X » and « Pas un visage », then the list
        first = await pg.inner_text('#faceviewdlg .ufinfo'); await pg.click('#faceviewdlg [data-k=ignore]'); assert (await n()).endswith('/ 2')
        await pg.evaluate("__photoMeta.back()"); await pg.wait_for_timeout(300); assert await pg.locator('#facesdlg .card').count() == 2
        await pg.wait_for_timeout(5500); assert await pg.locator('#facesdlg .card').count() == 2 and '2 visages' in await pg.inner_text('#facesdlg .appbar .stat')
        await pg.evaluate("__photoMeta.back()"); await pg.wait_for_timeout(300)
        # Identifiées: the frames turned there too, the photo stays; name changed, taken off (the regions after it keep their own names)
        await pg.evaluate("__photoMeta.openPeople('named')"); await pg.wait_for_selector('#facesdlg .card.named')
        a = await pg.evaluate("__photoMeta.state.items.find(i => i.name === 'A.jpg').id"); await pg.locator(f'#facesdlg .card[data-id="{a}:n0"]').click()
        at = await n(); sel = "(() => { const s = document.querySelector('#faceviewdlg .face.sel').style; return [s.left, s.top].map(x => Math.round(parseFloat(x))); })()"; was = await pg.evaluate(sel)
        await pg.click('#faceviewdlg .facerot [data-rot="3"]'); assert await n() == at and await pg.evaluate(sel) == [90 - was[0], 88 - was[1]], (was, await pg.evaluate(sel))
        assert await pg.eval_on_selector_all('#faceviewdlg .facerot button.good', "l => l.map(b => b.textContent)") == ['180°']
        await pg.screenshot(path='tests/output/faceturn_named.png'); await pg.click('#faceviewdlg .facerot [data-rot="3"]'); assert await pg.evaluate(sel) == was
        names = lambda: pg.evaluate("__photoMeta.cur(__photoMeta.state.items.find(i => i.name === 'A.jpg'), 'faces').map(f => f.name)")
        await pg.fill('#faceviewdlg .ufact input', 'Zoé'); await pg.click('#faceviewdlg button:has-text("Renommer")'); await pg.wait_for_timeout(200); assert await names() == ['Zoé', 'Bob'], await names()
        await pg.click('#faceviewdlg [data-k=unname]'); await pg.wait_for_timeout(200); assert await names() == ['Bob'] and (await n()) == at.replace('/ 3', '/ 2'), (await names(), await n(), at)
        await pg.evaluate("__photoMeta.back()"); await pg.wait_for_timeout(300); assert await pg.locator('#facesdlg .card.named').count() == 2
        ids = await pg.evaluate("[...document.querySelectorAll('#facesdlg .card')].map(c => c.dataset.id)"); assert f'{a}:n0' in ids and f'{a}:n1' not in ids, ids
        await pg.evaluate("__photoMeta.back()"); await pg.wait_for_timeout(300)
        # Named elsewhere than on a face: the frame comes to the face
        r = await pg.evaluate("""() => { const M = __photoMeta, c = M.state.items.find(i => i.name === 'C.jpg'); M.setEdit(c, 'faces', [{ name: 'Bob', x: 0.8, y: 0.8, w: 0.1, h: 0.12 }]);
          M.nameFaces(M.unknownFaces().filter(f => f.it === c && f.i === 1), 'Bob'); return M.cur(c, 'faces').map(f => [f.name, f.x, f.y]); }""")
        assert r == [['Bob', 0.5, 0.1]], r
        # À identifier: a person already named taken off (× or a touch on the frame) or renamed; the face is to identify again, beside the one shown
        await pg.evaluate("""() => { const M = __photoMeta, a = M.state.items.find(i => i.name === 'A.jpg'); M.setEdit(a, 'faces', [{ name: 'Ann', x: 0.2, y: 0.1, w: 0.1, h: 0.12 }]);
          M.setEdit(a, 'tags', ['Personnes/Ann', 'Personnes/Seul']); M.afterEdit([a]); }""")
        await pg.evaluate("__photoMeta.openPeople('todo')"); await pg.locator(f'#facesdlg .card[data-id="{a}:1"]').click(); await pg.wait_for_selector('#faceviewdlg .ufpeople .chip')
        tot = int((await n()).split()[-1]); tags = lambda: pg.evaluate("__photoMeta.cur(__photoMeta.state.items.find(i => i.name === 'A.jpg'), 'tags')")
        await pg.screenshot(path='tests/output/faceturn_chips.png')
        await pg.locator('#faceviewdlg .face:not(.sel):not(.unnamed)').click(); await pg.click('dialog[open] .sheetbtn:has-text("Renommer")')
        await pg.fill('.asktext[open] textarea, .asktext[open] input', 'Zoé'); await pg.click('.asktext[open] button:has-text("Renommer")'); await pg.wait_for_timeout(300)
        assert await names() == ['Zoé'] and sorted(await tags()) == ['Personnes/Seul', 'Personnes/Zoé'], (await names(), await tags())
        await pg.click('#faceviewdlg .ufpeople .chip:has-text("Seul") .x'); assert await tags() == ['Personnes/Zoé'], await tags()
        at = await n(); await pg.click('#faceviewdlg .ufpeople .chip:has-text("Zoé") .x'); await pg.wait_for_timeout(200)
        assert await names() == [] and not await tags() and int((await n()).split()[-1]) == tot + 1 and (await n()).split()[1] == at.split()[1], (await names(), await tags(), await n(), at)
        assert await pg.locator('#faceviewdlg .face.unnamed').count() == 1 and await pg.locator('#faceviewdlg .ufpeople .chip').count() == 0
        await pg.evaluate("__photoMeta.back()"); await pg.evaluate("__photoMeta.back()"); await pg.wait_for_timeout(300)
        # A wrong face among those learned proposes nothing
        w = await pg.evaluate("""() => { const M = __photoMeta, x = unit(0.6), was = M.faceMatcher()(near(x, 0.1)); M.learnFaces('Ann', [x]); return [was, M.faceMatcher()(near(x, 0.1))]; }"""); assert w == [None, None], w
        assert not errs, errs
        print('OK faceturn'); await b.close()
asyncio.run(main())
