"""Districts given as cities by the GPS (Paris 15 Vaugirard, Lyon 03): their automatic keyword goes under the one of the city; change and undo;
a keyword the user put deeper, or linked, is used; « Vérifier » moves the ones beside their city; [ville] of the rules."""
import asyncio, base64, io, sys
from PIL import Image
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
B = io.BytesIO(); Image.new('RGB', (300, 200), (90, 140, 180)).save(B, format='JPEG')
LOAD = """async (b) => { const root = await navigator.storage.getDirectory(); try { await root.removeEntry('dist', { recursive: true }); } catch {}
  const d = await root.getDirectoryHandle('dist', { create: true });
  for (const n of ['a', 'old', 'both']) { const w = await (await d.getFileHandle(n + '.jpg', { create: true })).createWritable(); await w.write(Uint8Array.from(atob(b), c => c.charCodeAt(0))); await w.close(); }
  await __photoMeta.loadFolder(d);
  const m = __photoMeta, put = (n, t) => { const it = m.state.items.find(i => i.name === n + '.jpg'); m.setEdit(it, 'place', { sublocation: '', city: 'Paris 15', state: '', country: 'France', countryCode: 'FR' }); m.setEdit(it, 'tags', t); };
  put('old', ['Ville/Paris 15', 'Vacances']); put('both', ['Ville/Paris', 'Ville/Paris/Paris 15']); m.afterEdit(m.state.items); await m.saveAll(); }"""
CITY = """([n, c]) => { const m = __photoMeta, it = m.state.items.find(i => i.name === n + '.jpg'); m.setEdit(it, 'place', { sublocation: '', city: c, state: '', country: 'France', countryCode: 'FR' }); m.afterEdit([it]); return m.cur(it, 'tags') || []; }"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1300, 'height': 900}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); await auto_ask(pg)
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(LOAD, base64.b64encode(B.getvalue()).decode())
        await pg.wait_for_function("__photoMeta.state.items.every(i => !Object.keys(i.edits).length) && !__photoMeta.state.loading && !__photoMeta.state.saving", timeout=90000)
        await pg.evaluate("__photoMeta.libPut('autotags', 'city', { p: 'Ville', s: 'Ville' })")
        async def city(c, want, n='a'):
            r = await pg.evaluate(CITY, [n, c]); assert r == want, (c, r)
        await city('Paris 9', ['Ville/Paris/Paris 9']); await city('Paris 15 Vaugirard', ['Ville/Paris/Paris 15 Vaugirard']); await city('Lyon 03', ['Ville/Lyon/Lyon 03'])
        await city('Paris 11e Arrondissement', ['Ville/Paris/Paris 11e Arrondissement']); await city('Paris', ['Ville/Paris']); await city('Parisot', ['Ville/Parisot']); await city('Nantes', ['Ville/Nantes'])
        # Vérifier: only the one beside its city, moved; no change of the field offered
        g = "() => __photoMeta.findProblems(__photoMeta.state.items).groups.filter(g => g.k === 'auto-city').flatMap(g => g.list)"
        assert await pg.evaluate(f"({g})().map(e => [e.it.name, e.to.map(t => t.k)])") == [['old.jpg', ['fix']]]
        await pg.evaluate(f"({g})()[0].to[0].run()")
        tags = lambda n: pg.evaluate("n => __photoMeta.cur(__photoMeta.state.items.find(i => i.name === n + '.jpg'), 'tags')", n)
        assert await tags('old') == ['Vacances', 'Ville/Paris/Paris 15'], await tags('old'); assert await pg.evaluate(f"({g})().length") == 0
        # Another city, then undone: as in the file
        await pg.evaluate("(() => { const m = __photoMeta; m.state.items.forEach(i => i.edits = {}); m.afterEdit(m.state.items); })()")
        await city('Paris 9', ['Vacances', 'Ville/Paris/Paris 9'], 'old')
        await pg.evaluate("(() => { const m = __photoMeta, it = m.state.items.find(i => i.name === 'old.jpg'); m.undoChange(it, { f: 'place' }); m.afterEdit([it]); })()")
        assert await tags('old') == ['Ville/Paris 15', 'Vacances'] and await pg.evaluate("Object.keys(__photoMeta.state.items.find(i => i.name === 'old.jpg').edits).length") == 0, await tags('old')
        # Put deeper by the user: used for the next photos
        await pg.evaluate("__photoMeta.libPut('tags', 'Ville/New York/Brooklyn', {}, true)"); await city('Brooklyn', ['Ville/New York/Brooklyn'])
        # Element [ville] of the rules
        r = await pg.evaluate("""() => { const m = __photoMeta, it = m.state.items.find(i => i.name === 'a.jpg'); m.setEdit(it, 'place', { sublocation: '', city: 'Paris 9', state: '', country: 'France', countryCode: 'FR' });
          return m.fillTokens ? [m.fillTokens(it, 'Lieu/[ville]', true), m.fillTokens(it, 'Sortie [ville]', true)] : null; }""")
        assert r == ['Lieu/Paris/Paris 9', 'Sortie Paris 9'], r
        # Linked elsewhere by the user
        await pg.evaluate("__photoMeta.putLink('city', 'Paris 7', ['Ville/Tour Eiffel/Paris 7'])"); await city('Paris 7', ['Ville/Tour Eiffel/Paris 7'])
        assert not errs, errs
        await b.close(); print('t_district OK')
asyncio.run(main())
