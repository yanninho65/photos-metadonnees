"""Computer: with changes pending, Enregistrer and its buttons never cover the floating bar (Paramètres…), at any width, also with
« Vérifier » beside them, large counts and a save running; Annuler tout still works."""
import asyncio, sys
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-gpu'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 800}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); await auto_ask(pg)
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('savebar', { create: true }), buf = await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer();
          for (let i = 0; i < 12; i++) { const w = await (await d.getFileHandle('p' + i + '.jpg', { create: true })).createWritable(); await w.write(buf); await w.close(); } await __photoMeta.loadFolder(d); }""")
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('12 photos')", timeout=90000)
        await pg.evaluate("() => { const P = __photoMeta, l = P.state.items; for (const i of l) P.setEdit(i, 'title', 'x'); P.state.selected.add(l[0].id); P.afterEdit(l); }")
        for case in ('', "document.querySelector('#act-check').classList.remove('hidden')", "document.querySelector('#btn-save span:not(.ic)').textContent = 'Enregistrer (12 345)'; document.querySelector('#btn-pending span:not(.ic)').textContent = 'Modifications (123 456)'",
                     "document.body.classList.add('saving'); document.querySelector('#btn-save span:not(.ic)').textContent = 'Arrêter · 12 345 / 40 000'"):
            for w in (810, 900, 1000, 1100, 1200, 1400, 1920):
                await pg.set_viewport_size({'width': w, 'height': 800}); await pg.wait_for_timeout(120); await pg.evaluate('() => { ' + case + ' }')
                r = await pg.evaluate("""() => { const r = (e) => e.getBoundingClientRect(), k = [...document.querySelectorAll('#actions > *, #savegroup > *')].filter(e => e.offsetWidth), s = document.querySelector('#btn-save');
                  return { right: r(document.querySelector('#fbar')).right, left: Math.min(...k.map(e => r(e).left)), end: Math.max(...k.map(e => r(e).right)), tall: Math.max(...k.map(e => r(e).height)), cut: s.scrollWidth > s.clientWidth + 1 }; }""")
                assert r['left'] >= r['right'] and r['end'] <= w and r['tall'] < 60 and not r['cut'], (case, w, r)
                if w == 1000: await pg.screenshot(path=f'tests/output/savebar_{len(case)}.png')
        await pg.evaluate("document.body.classList.remove('saving')"); await pg.set_viewport_size({'width': 1400, 'height': 800})
        await pg.click('#btn-more'); await pg.wait_for_selector('#moredlg[open]'); await pg.keyboard.press('Escape')
        await pg.click('#btn-revert'); await pg.wait_for_function("!document.body.classList.contains('dirty')")
        assert not errs, errs; await b.close()
    print('OK savebar')
asyncio.run(main())
