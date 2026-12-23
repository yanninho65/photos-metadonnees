"""Library kept in IndexedDB: a full localStorage (older version) is taken in and emptied, a library larger than
its 5 MB limit is saved without an error and found again after a reload."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
FACES = """(from, n) => { const f = {}; for (let p = from; p < from + n; p++) f['Personne ' + p] = { t: 1000 + p,
  d: Array.from({ length: 30 }, () => Array.from({ length: 128 }, () => Math.round((Math.random() - .5) * 6000) / 1e4)) }; return f; }"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 380, 'height': 800}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def reload():
            await pg.reload(); await pg.wait_for_function('window.__photoMeta'); await pg.wait_for_timeout(1500)
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.wait_for_timeout(500)
        size = await pg.evaluate("""() => { const f = (%s)(0, 150); localStorage.setItem('pm.lib', JSON.stringify({ v: 1, faces: f, tags: { 'Lieu/Rome': { t: 5 } } }));
          let s = 'x'.repeat(1 << 20); while (s) { try { localStorage.setItem('fill' + Math.random(), s); } catch { s = s.slice(0, s.length >> 1); } }
          return localStorage.getItem('pm.lib').length; }""" % FACES)
        assert size > 3.5e6, size
        await reload()
        assert await pg.evaluate("localStorage.getItem('pm.lib')") is None
        assert await pg.evaluate("[Object.keys(__photoMeta.lib().faces).length, !!__photoMeta.lib().tags['Lieu/Rome']]") == [150, True]
        # Twice as large, then a change
        await pg.evaluate("""() => { Object.assign(__photoMeta.lib().faces, (%s)(150, 250)); __photoMeta.libPut('tags', 'Lieu/Paris'); }""" % FACES)
        await pg.wait_for_timeout(1500)
        assert 'refuse' not in await pg.evaluate("document.body.innerText")
        await reload()
        assert await pg.evaluate("[Object.keys(__photoMeta.lib().faces).length, !!__photoMeta.lib().tags['Lieu/Paris'], JSON.stringify(__photoMeta.lib()).length > 8e6]") == [400, True, True]
        # A deletion stays deleted
        await pg.evaluate("__photoMeta.libDel('tags', 'Lieu/Paris')"); await pg.wait_for_timeout(1500); await reload()
        assert await pg.evaluate("__photoMeta.lib().tags['Lieu/Paris'].del") == 1
        assert not errs, errs
        await b.close(); print('t_libstore OK')
asyncio.run(main())
