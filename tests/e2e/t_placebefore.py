"""Localisation: a proposal chosen for a place fills the quartier and the département too, as this place had them before; another proposal replaces what the first
one filled; what is typed is kept. Usage: python3 tests/e2e/t_placebefore.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M = '__photoMeta'
def pl(sub, city, state, country, cc, tags): return {'XMP-iptcCore:Location': sub, 'XMP-photoshop:City': city, 'XMP-photoshop:State': state, 'XMP-photoshop:Country': country, 'XMP-iptcCore:CountryCode': cc, 'XMP-dc:Subject': [t.split('/')[-1] for t in tags], 'XMP-digiKam:TagsList': tags}
META = {1: pl('Sacré-Cœur', 'Paris', 'Île-de-France', 'France', 'FR', ['Ville/Paris/Montmartre']), 2: pl('Sacré-Cœur', 'Paris', 'Île-de-France', 'France', 'FR', ['Ville/Paris/Montmartre']),
    3: pl('Maison', 'Washington', 'District de Columbia', 'États-Unis', 'US', ['Ville/Washington/Burleith']), 4: pl('Cabane', 'Trifouillis', 'Normandie', 'France', 'FR', ['Ville/Trifouillis'])}
rows = [[i, f'mock:DCIM/P{i}.jpg', 'DCIM/', f'P{i}.jpg', 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, META.get(i, {})] for i in range(1, 8)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1400, 'height': 950}); errs = []
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': 9}) + ';'); await ctx.route('**/*openstreetmap.org/**', lambda r: r.abort())
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === 7')
        await pg.evaluate(f"{M}.libPut('autotags', 'departements', {{ a: 'Dép' }}); {M}.libPut('autotags', 'city', {{ p: 'Ville', s: 'Ville' }}); {M}.libPut('autotags', 'departement|FR|trifouillis|normandie', {{ v: 'Orne', c: 'Trifouillis', r: 'Normandie', l: 'France' }})")
        it = lambda i: f"{M}.state.items.find(x => x.name === 'P{i}.jpg')"
        async def pick(*l): await pg.evaluate(f"(() => {{ const s = {M}.state; s.selected.clear(); for (const i of {list(l)}) s.selected.add(s.items.find(x => x.name === `P${{i}}.jpg`).id); }})()"); await pg.evaluate(f'{M}.afterEdit([{it(l[0])}])'); await pg.wait_for_timeout(300)
        F = {'sub': 'Lieu précis', 'city': 'Ville', 'state': 'Région / État', 'country': 'Pays', 'dept': 'Département', 'quarter': 'Quartier'}
        el = lambda f: f"[...document.querySelectorAll('#panel .grid2 input, #panel .grid2 textarea')].find(x => x.placeholder === '{F[f]}' || (x.closest('label.fl') && x.closest('label.fl').textContent.startsWith('{F[f]}')))"
        async def choose(t, f='sub'):
            h = await pg.evaluate_handle(el(f)); await h.as_element().scroll_into_view_if_needed(); await h.as_element().focus(); await h.as_element().fill(''); await h.as_element().type(t); await pg.wait_for_timeout(150); await pg.locator('.sugglist .suggitem').first.click(); await pg.wait_for_timeout(150)
        vals = lambda: pg.evaluate('() => [' + ', '.join(el(f) + '.value' for f in ('sub', 'city', 'dept', 'state', 'country', 'quarter')) + ']')
        apply = lambda: pg.evaluate("document.querySelector('button[title=\"Appliquer la localisation\"]').click()")
        shut = lambda: pg.evaluate("[...document.querySelectorAll('dialog.sheet[open]')].forEach(d => d.close())")
        tags = lambda i: pg.evaluate(f"({M}.cur({it(i)}, 'tags') || []).slice().sort()")
        await pick(5); await choose('sacr'); v = await vals(); print(v); assert v == ['Sacré-Cœur', 'Paris', 'Paris', 'Île-de-France', 'France', 'Montmartre'], v
        # Another proposal: what the first had filled is replaced
        await choose('mais'); v = await vals(); print(v); assert v == ['Maison', 'Washington', '', 'District de Columbia', 'États-Unis', 'Burleith'], v
        await choose('sacr'); await apply(); await pg.wait_for_timeout(1500); await shut(); t = await tags(5); print(t); assert {'Dép/Paris', 'Ville/Paris/Montmartre'} <= set(t), t
        # The last quartier given is the one remembered; a département the user gave comes too; several photos
        h = await pg.evaluate_handle(el('quarter')); await h.as_element().fill('Paris XVIII'); await apply(); await pg.wait_for_timeout(1500); await shut()
        await pick(6, 7); await choose('sacr'); v = await vals(); print(v); assert v[2] == 'Paris' and v[5] == 'Paris XVIII', v
        await choose('caban'); v = await vals(); print(v); assert v[:3] == ['Cabane', 'Trifouillis', 'Orne'] and v[5] == '', v
        # Typed: kept
        h = await pg.evaluate_handle(el('quarter')); await h.as_element().fill('Le Bourg'); await choose('caban'); assert (await vals())[5] == 'Le Bourg'
        await apply(); await pg.wait_for_timeout(1500); await shut(); t = await tags(6); assert {'Dép/Orne', 'Ville/Trifouillis/Le Bourg'} <= set(t) and t == await tags(7), t
        await pg.evaluate("document.activeElement.blur()"); await pg.screenshot(path='tests/output/placebefore.png')
        assert not errs, errs; await b.close(); print('OK')
asyncio.run(main())
