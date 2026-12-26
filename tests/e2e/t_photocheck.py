"""« Vérifier » (round button) of one photo (phone, mock bridge): shown only when there is something to see; problems, proposals,
faces to identify and look-alikes of that photo alone, corrected, named, ignored; « Ouvrir avec » among the round buttons.
Usage: python3 tests/e2e/t_photocheck.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
D = {'IFD0:Model': 'Galaxy S26', 'ExifIFD:DateTimeOriginal': '2026:05:03 10:20:00', 'ExifIFD:OffsetTimeOriginal': '-04:00', 'XMP-dc:Creator': ['Yann']}
METAS = {'BAD.jpg': {**D, 'XMP-digiKam:TagsList': ['vacances'], 'XMP-dc:Subject': ['vacances'], 'IPTC:Keywords': ['Rome'], 'IFD0:XPKeywords': 'vacances;Plage', 'XMP-dc:Title': 'Bon titre', 'IPTC:ObjectName': 'Vieux titre'}, 'T1.jpg': {**D, 'XMP-digiKam:TagsList': ['Vacances']},
    'T2.jpg': {**D, 'XMP-digiKam:TagsList': ['Vacances']}, 'FACE.jpg': {**D}, 'IMG_20260503_102000.jpg': {'IFD0:Model': 'Galaxy S26', 'XMP-dc:Creator': ['Yann']}, 'OK.jpg': {**D}}
rows = [[i + 1, 'mock:DCIM/Camera/' + n, 'DCIM/Camera/', n, 'image/jpeg', 5631, 1777818000 + i, 0, 64, 48, 0, i + 1, m] for i, (n, m) in enumerate(METAS.items())]
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';'
FACES = """() => { const m = __photoMeta, it = m.state.items.find(i => i.name === 'FACE.jpg'), N = 128;
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5;
  const unit = () => { const v = Array.from({ length: N }, rnd), l = Math.hypot(...v); return v.map(x => x / l); }, near = (v) => v.map(x => x + rnd() * 0.01);
  const ann = unit(), l = Array.from({ length: 4 }, () => near(ann)); m.libPut('faces', 'Ann', { d: l });
  it.faceScan = [near(ann), unit(), unit()].map((d, i) => ({ x: 0.1 + i * 0.3, y: 0.2, w: 0.2, h: 0.3, desc: Float32Array.from(d), thumb: it.thumbUrl || '' }));
  it.faceScanned = it.faceFull = true; it.faceStamp = null; }"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await auto_ask(pg)
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async (names) => { const d = new Uint8Array(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer());
          for (const n of names) __mockFs.set('DCIM/Camera/' + n, { data: d.slice(), mtime: 1777818000000 }); }""", list(METAS))
        await pg.wait_for_function(f'__photoMeta.state.items.length === {len(rows)}', timeout=30000)
        await pg.evaluate('window.__photoMeta.putIncomplete([], [])') # nothing expected of a photo here (« Incomplet »: t_incomplete)
        # The values of the index stay those of the test: no full read of the photo chosen
        await pg.evaluate("__photoMeta.state.items.forEach(i => { i.meta.light = false; })"); await pg.evaluate(FACES)
        shot = lambda n: pg.screenshot(path=f'tests/output/photocheck_{n}.png')
        cur = lambda n, f: pg.evaluate("([n, f]) => __photoMeta.cur(__photoMeta.state.items.find(i => i.name === n), f)", [n, f])
        async def pick(n):
            await pg.evaluate("(n) => { const m = __photoMeta; m.state.selected.clear(); m.state.selected.add(m.state.items.find(i => i.name === n).id); m.setMobileTab(true); m.renderPanel(); }", n)
        BTN, W = '#act-check:not(.hidden)', '#checkdlg'
        count = lambda: pg.inner_text(BTN + ' .n')
        secs = lambda: pg.evaluate("[...document.querySelectorAll('#checkdlg .fsec')].map(s => s.dataset.k)")
        async def open_(n):
            await pick(n); await pg.wait_for_selector(BTN); await pg.click(BTN); await pg.wait_for_selector(W + '[open]')
        # Large view on a phone: no arrows
        await pick('OK.jpg'); await pg.evaluate("__photoMeta.setMobileTab(false); __photoMeta.setView('big')"); assert await pg.locator('#viewer .navbtn').count() == 2 and not await pg.locator('#viewer .navbtn:visible').count(); await pg.evaluate("__photoMeta.setView('grid')")
        # Nothing to see: no button
        await pick('OK.jpg'); await pg.wait_for_function("__photoMeta.state.items.find(i => i.name === 'OK.jpg').pk"); assert not await pg.locator(BTN).count()
        # Open with: round button, one photo in the edit view only
        assert await pg.is_visible('#act-open'); await pg.click('#act-open'); await pg.wait_for_function("window.__mockOpen === 'mock:DCIM/Camera/OK.jpg'")
        # Problems of this photo alone, the keyword compared with the other photos
        await pick('BAD.jpg'); await pg.wait_for_selector(BTN); n = await count(); assert await pg.evaluate("[...document.querySelectorAll('#actions > button')].filter(b => b.offsetParent).every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })"); await shot('button')
        await pg.click(BTN); await pg.wait_for_selector(W + '[open]'); await shot('problems'); print(await secs())
        assert await secs() == ['c-tags', 'c-title', 'tags'] and n == '3', (await secs(), n)
        assert await pg.locator(W + ' .ckinfo').count() == 3 and not await pg.locator(W + ' [data-k="show"]').count()
        diff = await pg.evaluate("[...document.querySelectorAll('#checkdlg .ckdiff > div')].map(x => x.textContent)"); print(diff)
        assert diff == ['Affichés dans la page : vacances', 'IPTC : il manque vacances · en trop Rome', 'Windows (XPKeywords) : en trop Plage'], diff
        assert [x.replace('\n', ' ') for x in await pg.locator(W + ' [data-k="c-tags"] .ckfix button.ghost').all_inner_texts()] == ['Garder les affichés restera partout : vacances', 'Tout réunir restera partout : vacances, Rome, Plage']
        await pg.click(W + ' [data-k="c-tags"] [data-k="keep"]'); assert await secs() == ['c-title', 'tags']
        await pg.click(W + ' [data-k="tags"] [data-k="fix"]'); assert await cur('BAD.jpg', 'tags') == ['Vacances'] and await secs() == ['c-title']
        await pg.click(W + ' [data-k="c-title"] button[title="Ignorer"]'); assert await secs() == [] and 'rien à revoir' in await pg.inner_text(W + ' .sheethead')
        await pg.click(W + ' button:has-text("Réafficher les ignorés (1)")'); assert await secs() == ['c-title']
        await pg.click(W + ' [data-k="c-title"] [data-k="edit"]'); await pg.wait_for_selector('#editdlg[open]'); await pg.click('#editdlg button:has-text("Fermer")')
        await pg.click(W + ' [data-k="c-title"] button[title="Ignorer"]'); await pg.click(W + ' .frow button:has-text("Fermer")')
        await pg.wait_for_function("!document.querySelector('#act-check:not(.hidden)')")
        # Same answers as the window of all the photos
        assert 'c-title' not in await pg.evaluate("__photoMeta.findProblems(__photoMeta.state.items).groups.map(g => g.k)")
        # What « À traiter » proposes
        await open_('IMG_20260503_102000.jpg'); assert await secs() == ['todo-date'], await secs()
        await shot('proposal'); await pg.click(W + ' [data-k="todo-date"] [data-k="fix"]'); assert await cur('IMG_20260503_102000.jpg', 'date') == '2026:05:03 10:20:00'
        await pg.click(W + ' .frow button:has-text("Fermer")')
        # Faces: frames on the picture, named, refused, ignored
        await open_('FACE.jpg'); await pg.wait_for_timeout(400); await shot('faces')
        assert await secs() == ['faces'] and await pg.locator(W + ' .preview .face').count() == 3 and await pg.locator(W + ' .ckface').count() == 3
        assert await pg.evaluate("(() => { const d = document.querySelector('#checkdlg'); return d.scrollWidth <= d.clientWidth + 1 && [...d.querySelectorAll('button, input')].every(b => { const r = b.getBoundingClientRect(); return !r.width || (r.left >= 0 && r.right <= innerWidth); }); })()")
        await pg.locator(W + ' .preview .face').nth(1).click(); assert await pg.evaluate("[...document.querySelectorAll('#checkdlg .ckface')].findIndex(x => x.classList.contains('sel'))") == 1
        await pg.click(W + ' .ckface [data-k="yes"]'); assert [f['name'] for f in await cur('FACE.jpg', 'faces')] == ['Ann'] and 'Personnes/Ann' in await cur('FACE.jpg', 'tags')
        await pg.locator(W + ' .ckface input').first.fill('Bob'); await pg.keyboard.press('Enter'); await pg.wait_for_function("document.querySelectorAll('#checkdlg .ckface').length === 1")
        await pg.click(W + ' .ckface [data-k="ignore"]'); assert await secs() == []
        await pg.click(W + ' .frow button:has-text("Fermer")')
        # Look-alikes, once the fingerprints are known
        await pg.evaluate("""async () => { const m = __photoMeta; for (const n of ['T1.jpg', 'T2.jpg']) { const it = m.state.items.find(i => i.name === n); await m.dupTest(it); } m.setEdit(m.state.items.find(i => i.name === 'T1.jpg'), 'tags', ['vacances']); }""")
        await open_('T1.jpg'); await pg.wait_for_selector(W + ' [data-k="dups"]'); await shot('dups')
        await pg.click(W + ' [data-k="compare"]'); await pg.wait_for_selector('#dupviewdlg[open]'); await pg.click('#dupviewdlg [data-k="off"]'); await pg.wait_for_selector('#dupviewdlg', state='detached')
        assert 'dups' not in await secs()
        await pg.keyboard.press('Escape'); assert not errs, errs
        print('OK'); await b.close()
asyncio.run(main())
