"""Localisation: a city, a département or a region typed alone gives the levels above it (fields and keywords); several cities of that name: the country, the
position, by far the largest, else asked; what is typed is kept. Usage: python3 tests/e2e/t_above.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M, S = '__photoMeta', '#panel '
rows = [[i, f'mock:DCIM/P{i}.jpg', 'DCIM/', f'P{i}.jpg', 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, {'ExifIFD:DateTimeOriginal': f'2026:03:0{i} 10:00:00', **({'XMP-photoshop:City': 'Paris', 'XMP-photoshop:State': 'Île-de-France', 'XMP-photoshop:Country': 'France', 'XMP-iptcCore:CountryCode': 'FR'} if i == 2 else {}),
    **({'GPS:GPSLatitude': 44.93, 'GPS:GPSLatitudeRef': 'N', 'GPS:GPSLongitude': 4.89, 'GPS:GPSLongitudeRef': 'E'} if i == 3 else {})}] for i in range(1, 5)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for phone in (False, True):
            ctx = await b.new_context(**({'viewport': {'width': 384, 'height': 832}, 'is_mobile': True, 'has_touch': True} if phone else {'viewport': {'width': 1400, 'height': 950}})); errs = []
            await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': 9}) + ';'); await ctx.route('**/*openstreetmap.org/**', lambda r: r.abort())
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === 4')
            await pg.evaluate(f"{M}.putContCfg({{ a: 'Continent' }}); {M}.libPut('autotags', 'departements', {{ a: 'Dép' }}); {M}.libPut('autotags', 'city', {{ p: 'Ville', s: 'Ville' }}); {M}.libPut('autotags', 'state', {{ p: 'Région', s: 'Région' }}); {M}.libPut('autotags', 'country', {{ p: 'Pays', s: 'Pays' }})")
            t0 = await pg.evaluate(f"(async () => {{ const t = performance.now(); await {M}.cityAbove('Oslo'); return Math.round(performance.now() - t); }})()"); print("first search", t0, "ms")
            it = lambda i: f"{M}.state.items.find(x => x.name === 'P{i}.jpg')"
            place = lambda i: pg.evaluate(f"(() => {{ const q = {M}.cur({it(i)}, 'place') || {{}}; return [q.city, q.state, q.country, q.countryCode]; }})()"); tags = lambda i: pg.evaluate(f"({M}.cur({it(i)}, 'tags') || []).slice().sort()")
            async def pick(i): await pg.evaluate(f"(() => {{ const s = {M}.state; s.selected.clear(); s.selected.add({it(i)}.id); {M}.showOne ? 0 : 0; }})()"); await pg.evaluate("document.querySelector('#panel').offsetParent ? 0 : document.querySelector('#tab-edit').click()") if phone else None; await pg.evaluate(f"{M}.afterEdit([{it(i)}])"); await pg.wait_for_timeout(300)
            async def type_(**k):
                for f, v in k.items(): await pg.evaluate("([f, v]) => { const e = [...document.querySelectorAll('input, textarea')].find(x => x.placeholder === f && x.closest('.grid2')); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }", [{'city': 'Ville', 'state': 'Région / État', 'country': 'Pays', 'dept': 'Département'}[f], v])
                await pg.evaluate("document.querySelector('button[title=\"Appliquer la localisation\"]').click()"); await pg.wait_for_timeout(1500)
            async def shut():
                for _ in range(4): await pg.evaluate("[...document.querySelectorAll('dialog.sheet[open]')].forEach(d => d.close())"); await pg.wait_for_timeout(100)
            await pick(1); await type_(city='Alençon'); print(await place(1), await tags(1)); assert await place(1) == ['Alençon', 'Normandie', 'France', 'FR']; assert await tags(1) == ['Continent/Europe', 'Dép/Orne', 'Pays/France', 'Région/Normandie', 'Ville/Alençon']; await shut(); await pg.screenshot(path=f'tests/output/above_{"phone" if phone else "pc"}.png')
            # Changed for a city of another region, then of another country: the levels above follow
            await pick(2); await type_(city='Bordeaux'); assert await place(2) == ['Bordeaux', 'Nouvelle-Aquitaine', 'France', 'FR'], await place(2); await shut()
            await pick(2); await type_(city='Lisbonne'); print(await place(2), await tags(2)); assert (await place(2))[2:] == ['Portugal', 'PT'] and 'Dép/Gironde' not in await tags(2) and 'Pays/France' not in await tags(2); await shut()
            # Several of that name: the position; without it, asked
            await pick(3); await type_(city='Valence'); assert await place(3) == ['Valence', 'Auvergne-Rhône-Alpes', 'France', 'FR'], await place(3); await shut()
            await pick(4); await type_(city='Saint-Denis', country='France'); assert await pg.locator('dialog.sheet[open]:has-text("Plusieurs villes")').count() == 1; await pg.click('dialog.sheet[open] .sheetbtn:has-text("Seine-Saint-Denis")'); await pg.wait_for_timeout(500); assert await place(4) == ['Saint-Denis', 'Île-de-France', 'France', 'FR'], await place(4); await shut()
            # Département alone, region alone
            await pg.evaluate(f"(() => {{ {it(4)}.edits = {{}}; {M}.afterEdit([{it(4)}]); }})()"); await pick(4); await type_(dept='orne'); print(await place(4), await tags(4)); assert await place(4) == ['', 'Normandie', 'France', 'FR'] and await tags(4) == ['Continent/Europe', 'Dép/Orne', 'Pays/France', 'Région/Normandie']; await shut()
            await pick(4); await type_(city='Colmar'); assert 'Dép/Haut-Rhin' in await tags(4) and 'Dép/Orne' not in await tags(4) and (await place(4))[1] == 'Grand Est', [await place(4), await tags(4)]; await shut()
            await pg.evaluate(f"(() => {{ {it(4)}.edits = {{}}; {M}.afterEdit([{it(4)}]); }})()"); await pick(4); await type_(state='Bretagne'); assert await place(4) == ['', 'Bretagne', 'France', 'FR'], await place(4); await shut()
            # What is typed is kept
            await pick(4); await type_(city='Paris', state='Texas', country='États-Unis'); assert (await place(4))[:3] == ['Paris', 'Texas', 'États-Unis'], await place(4); await shut()
            assert not errs, errs; await ctx.close()
        await b.close(); print('OK')
asyncio.run(main())
