"""Suffix of the automatic keywords (Paramètres): « Auteur/YB (auteur) » from the author; keywords already there renamed if agreed, else shown by
Vérifier (corrected with what is under them); two fields under one start; quarters under a city with a suffix; the start renamed keeps it."""
import asyncio, base64, io, sys
from PIL import Image
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
B = io.BytesIO(); Image.new('RGB', (300, 200), (90, 140, 180)).save(B, format='JPEG')
LOAD = """async (b) => { const root = await navigator.storage.getDirectory(); try { await root.removeEntry('suf', { recursive: true }); } catch {}
  const d = await root.getDirectoryHandle('suf', { create: true });
  for (const n of ['a', 'b', 'c']) { const w = await (await d.getFileHandle(n + '.jpg', { create: true })).createWritable(); await w.write(Uint8Array.from(atob(b), c => c.charCodeAt(0))); await w.close(); }
  await __photoMeta.loadFolder(d); }"""
JS = "const m = __photoMeta, by = n => m.state.items.find(i => i.name === n + '.jpg'), L = m.lib().autotags, pl = (city, country = '') => ({ sublocation: '', city, state: '', country, countryCode: '' });"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []
        for phone in (False, True):
            c = await b.new_context(viewport={'width': 380, 'height': 800}, is_mobile=True, has_touch=True) if phone else await b.new_context(viewport={'width': 1300, 'height': 900})
            pg = await c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
            run = lambda js: pg.evaluate("(() => { " + JS + js + " })()")
            await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(LOAD, base64.b64encode(B.getvalue()).decode())
            await pg.wait_for_function("__photoMeta.state.items.length === 3 && __photoMeta.state.items.every(i => i.meta)")
            tags = lambda n: run(f"return m.cur(by('{n}'), 'tags') || [];")
            probs = lambda: run("return m.findProblems(m.state.items).groups.filter(g => g.k.startsWith('auto-')).flatMap(g => g.list.map(e => [g.k, e.it.name, e.add, e.bad]));")
            await pg.evaluate('void __photoMeta.openAutoTags()'); await pg.wait_for_selector('#autotagdlg[open]')
            start, suf = pg.locator('#autotagdlg textarea[data-k="author"]'), pg.locator('#autotagdlg textarea[data-suf="author"]')
            assert await suf.is_disabled(); await start.fill('Auteur'); assert await suf.is_enabled()
            await start.press('Enter'); await pg.wait_for_function("(__photoMeta.lib().autotags.author || {}).p === 'Auteur'"); await run("m.setEdit(by('a'), 'author', ['YB']);"); assert await tags('a') == ['Auteur/YB']
            # Suffix typed: the keyword there is renamed once agreed
            await suf.fill('(auteur)'); await suf.press('Enter'); await pg.wait_for_selector('dialog.ask[open]')
            await pg.screenshot(path=f'tests/output/autosuffix_{"phone" if phone else "pc"}.png')
            assert 'Auteur/YB → YB (auteur)' in await pg.inner_text('dialog.ask[open]')
            await pg.click('dialog.ask[open] button:has-text("Renommer")'); await pg.wait_for_function("__photoMeta.cur(__photoMeta.state.items.find(i => i.name === 'a.jpg'), 'tags')[0] === 'Auteur/YB (auteur)'")
            assert await suf.input_value() == '(auteur)'; assert await run("return L.author.x;") == ' (auteur)'
            await pg.wait_for_timeout(400); await pg.screenshot(path=f'tests/output/autosuffix_{"phone" if phone else "pc"}2.png')
            assert await pg.evaluate("(() => { const d = document.querySelector('#autotagdlg'); return d.scrollWidth <= d.clientWidth + 1; })()")
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            # Authors typed, changed, taken off
            await run("m.setEdit(by('b'), 'author', ['YB', 'Marine']);"); assert await tags('b') == ['Auteur/YB (auteur)', 'Auteur/Marine (auteur)'], await tags('b')
            await run("m.setEdit(by('b'), 'author', ['Marine']);"); assert await tags('b') == ['Auteur/Marine (auteur)']
            assert await probs() == []
            await run("m.setEdit(by('b'), 'author', []);"); assert await tags('b') == []
            # Written before the suffix: Vérifier, what is under the keyword follows
            await run("m.setEdit(by('b'), 'author', ['YB']); m.setEdit(by('b'), 'tags', ['Vacances', 'Auteur/YB', 'Auteur/YB/Pro']);")
            r = await probs(); assert r == [['auto-author', 'b.jpg', ['Auteur/YB (auteur)', 'Auteur/YB (auteur)/Pro'], ['Auteur/YB', 'Auteur/YB/Pro']]], r
            await run("m.findProblems(m.state.items).groups.find(g => g.k === 'auto-author').list[0].to[0].run();")
            assert await tags('b') == ['Vacances', 'Auteur/YB (auteur)', 'Auteur/YB (auteur)/Pro']; assert await probs() == []
            await run("m.setEdit(by('b'), 'tags', ['Auteur/YB']); m.setEdit(by('b'), 'author', ['Marine']);"); assert await tags('b') == ['Auteur/Marine (auteur)'], await tags('b')
            # Two fields under one start: the city has a suffix, the country of the same name has not
            await run("L.city = { t: 1, p: 'Lieux', x: ' (ville)' }; L.country = { t: 1, p: 'Lieux' }; m.libBump(); m.touch(null); m.setEdit(by('c'), 'place', pl('Luxembourg', 'Luxembourg'));")
            assert sorted(await tags('c')) == ['Lieux/Luxembourg', 'Lieux/Luxembourg (ville)'], await tags('c'); assert await probs() == []
            await run("m.setEdit(by('c'), 'place', pl('', 'Luxembourg'));"); assert await tags('c') == ['Lieux/Luxembourg'], await tags('c')
            await c.close()
        # Quarters under a city with a suffix (library just made: no memo of the starts)
        c = await b.new_context(); pg = await c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); run = lambda js: pg.evaluate("(() => { " + JS + js + " })()")
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(LOAD, base64.b64encode(B.getvalue()).decode())
        await pg.wait_for_function("__photoMeta.state.items.length === 3 && __photoMeta.state.items.every(i => i.meta)")
        r = await run("""L.city = { t: 1, p: 'Ville', x: ' (ville)' }; m.libBump(); const it = by('a'); m.setEdit(it, 'place', pl('Paris')); m.putQuarter(it, 'Montmartre'); const one = [m.cur(it, 'tags'), m.quartersOn(it), m.knownQuarters('Paris')];
          m.setEdit(it, 'tags', ['Ville/Paris', 'Ville/Paris/Marais']); const two = m.quartersOn(it); m.putQuarter(it, ['Marais', 'Paris IV']); return [one, two, m.cur(it, 'tags'), m.quartersOn(it)];""")
        assert r[0] == [['Ville/Paris (ville)', 'Ville/Paris (ville)/Montmartre'], ['Montmartre'], ['Montmartre']], r
        assert r[1] == ['Marais'] and sorted(r[2]) == ['Ville/Paris (ville)', 'Ville/Paris (ville)/Marais', 'Ville/Paris (ville)/Paris IV'] and r[3] == ['Marais', 'Paris IV'], r
        assert not errs, errs
        await b.close(); print('t_autosuffix OK')
asyncio.run(main())
