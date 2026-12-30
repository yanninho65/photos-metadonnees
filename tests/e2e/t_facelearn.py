"""Learned faces: corrections (rename, remove the name, refusal) taken into account, proposals only when one person stands
out, « Propositions sûres », « Réanalyser » (older analyses completed, wrong descriptors dropped), speed of the comparison.
Usage: python3 tests/e2e/t_facelearn.py   (synthetic faces; server on 8765 serving tests/)"""
import asyncio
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
        pg = await (await b.new_context(viewport={'width': 1300, 'height': 900})).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(SETUP)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('3 photos') && !__photoMeta.state.loading", timeout=90000)
        await pg.evaluate(FACES)
        # a face of Bob named Ann by mistake
        await pg.evaluate(NAME, [['A0', 'A1', 'A2', 'A3'], 'Ann'])
        assert await pg.evaluate(CNT, 'Ann') == 4
        print('mistake', await pg.evaluate(S))
        # corrected: the descriptor moves to Bob
        await pg.evaluate("() => { const M = __photoMeta; M.renameFaces(M.namedFaces().filter(f => f.rect.x > 0.45), 'Bob'); }")
        assert [await pg.evaluate(CNT, n) for n in ('Ann', 'Bob')] == [3, 1]
        await pg.evaluate(NAME, [['B1'], 'Bob'])
        s = await pg.evaluate(S); print('corrected', s)
        # B2, C1: the same person is not proposed twice on a photo
        assert s['B0'] == 'Ann!' and s['B2'] == '' and s['B3'] == '' and s['C2'] == '', s
        # refusal: the almost identical face follows
        assert s['C0'].startswith('Ann') and s['C1'] == '', s
        await pg.evaluate("() => { const M = __photoMeta; M.rejectFaces(M.unknownFaces().filter(f => f.it.name === 'C.jpg' && f.i === 0)); }")
        s = await pg.evaluate(S); print('refused', s)
        assert s['C0'] == '' and s['C1'] == '' and s['B0'] == 'Ann!', s
        # name removed: back to identify, that name not proposed again
        await pg.evaluate("() => { const M = __photoMeta; M.unnameFaces(M.namedFaces().filter(f => f.it.name === 'A.jpg' && f.i === 0)); }")
        s = await pg.evaluate(S); print('unnamed', s)
        assert s.get('A0') == '' and await pg.evaluate(CNT, 'Ann') == 2, s
        # « Réanalyser »: a wrong descriptor left by an older version goes; the window's button and filter
        await pg.evaluate("() => { const M = __photoMeta, e = M.lib().faces.Ann, d = M.lib().faces.Bob.d[0]; e.d.push(d); e.t++; }")
        await pg.evaluate("__photoMeta.openUnknownFaces()")
        await pg.click('#facesdlg .ufrun[data-k="review"]')
        await pg.wait_for_function("[...document.querySelectorAll('.toast')].some(t => /à identifier · /.test(t.textContent))", timeout=60000)
        print([t for t in await pg.locator('.toast').all_inner_texts()])
        assert await pg.evaluate(CNT, 'Ann') == 2 and await pg.evaluate("!!localStorage.getItem('pm.faceRev')")
        await pg.screenshot(path='tests/output/facelearn.png')
        await pg.click('#facesdlg .fbar [data-k="filter"]'); await pg.click('#uf-show [data-k="sure"]')
        sure = await pg.evaluate("Object.values(%s).filter(x => x.endsWith('!')).length" % S)
        assert await pg.locator('#facesdlg .card.fcard').count() == sure, sure
        # speed: 50 people × 30 descriptors, 5,000 faces
        ms = await pg.evaluate("""() => { const M = __photoMeta, c = Array.from({ length: 50 }, () => unit(0.6));
          c.forEach((v, i) => { M.lib().faces['P' + i] = { t: 1, d: Array.from({ length: 30 }, () => near(v, 0.3)) }; });
          const fs = Array.from({ length: 5000 }, (_, i) => near(c[i % 50], 0.35)); const m = M.faceMatcher(), t = performance.now();
          let ok = 0; fs.forEach((f, i) => { const r = m(f); if (r && r.name === 'P' + i % 50) ok++; }); const t1 = performance.now(), memo = fs.map(() => ({}));
          fs.forEach((f, i) => m(f, null, memo[i])); M.lib().faces.P3.t++; const t2 = performance.now(), m2 = M.faceMatcher(); fs.forEach((f, i) => m2(f, null, memo[i]));
          return [Math.round(t1 - t), ok, Math.round(performance.now() - t2)]; }""")
        print('5,000 faces: %d ms, %d right; after one more name %d ms' % tuple(ms)); assert ms[0] < 4000 and ms[1] > 4900 and ms[2] < 300, ms
        assert not errs, errs
        print('OK facelearn'); await b.close()
asyncio.run(main())
