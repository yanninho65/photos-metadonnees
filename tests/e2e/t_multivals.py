"""Several photos with different values: every field keeps its name, touching it offers the values of the files (with their
number of photos), one can be taken for all or another typed; positions are taken whole, the altitude alone keeps them."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg']
def sec(t): return f'#panel section:has(h3:text-is("{t}"))'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 360, 'height': 780}, has_touch=True, is_mobile=True, device_scale_factor=2, color_scheme='dark')
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('mv', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('mv', { create: true });
            for (const n of names) { const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close(); }
            await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("__photoMeta.state.items.length === 3 && __photoMeta.state.items.every(i => i.meta) && !__photoMeta.state.loading", timeout=90000)
        await pg.evaluate("""() => { const its = __photoMeta.state.items, P = (city, sub) => ({ sublocation: sub, city, state: 'Vénétie', country: 'Italie', countryCode: 'IT' });
            const set = (i, g, pl, t, a) => Object.assign(its[i].edits, { gps: g, place: pl, title: t, author: a });
            set(0, { lat: 45.4384, lon: 10.9917, alt: 59 }, P('Vérone', 'Arènes'), 'Vacances', ['Yann']);
            set(1, { lat: 45.4384, lon: 10.9917, alt: 59 }, P('Vérone', ''), 'Vacances', ['Yann', 'Marine']);
            set(2, { lat: 45.4342, lon: 12.3388, alt: 2 }, P('Venise', 'Place Saint-Marc'), '', ['Marine']);
            its.forEach(i => __photoMeta.state.selected.add(i.id)); }""")
        await pg.click('#tab-edit')
        L = sec('Localisation')
        if await pg.locator(L + '.closed').count(): await pg.click(L + ' h3')
        lab = lambda n: f'{L} label.fl:has-text("{n}") :is(input, textarea)'
        sugg = lambda s=L: pg.eval_on_selector_all(s + ' .suggitem', 'es => es.map(e => [...e.children].map(c => c.textContent).join("|"))')
        assert await pg.eval_on_selector_all(L + ' label.fl', 'es => es.map(e => e.firstChild.textContent)') == ['Latitude', 'Longitude', 'Altitude (m)', 'Lieu précis', 'Quartier', 'Ville', 'Département', 'Région / État', 'Pays', 'Code pays']
        # a common value is shown, only what differs is « n valeurs »
        assert await pg.input_value(lab('Pays')) == 'Italie' and await pg.get_attribute(lab('Ville'), 'placeholder') == '2 valeurs'
        assert await pg.evaluate("[...document.querySelectorAll('#panel .grid3 input')].every(i => { const c = document.createElement('canvas').getContext('2d'); c.font = '14px Roboto, sans-serif'; return c.measureText(i.placeholder.replace(/^\\d+/, '12')).width <= i.clientWidth - 11; })")
        await pg.tap(lab('Ville')); assert await sugg() == ['Vérone|2', 'Venise|1'], await sugg()
        tops = await pg.evaluate("s => { const q = n => [...document.querySelectorAll('#panel label.fl')].find(e => e.firstChild.textContent === n).getBoundingClientRect(); const b = document.querySelector('#panel .sugglist').getBoundingClientRect(); return [q('Ville').top, q('Quartier').top, q('Ville').bottom, b.top, b.bottom, q('Département').top]; }", 0)
        assert tops[0] == tops[1] and tops[2] <= tops[3] and tops[4] <= tops[5], tops
        await pg.screenshot(path='tests/output/multivals.png')
        await pg.tap(L + ' .suggitem >> nth=0'); assert await pg.input_value(lab('Ville')) == 'Vérone' and await sugg() == []
        await pg.tap(lab('Lieu précis')); assert (await sugg())[-1] == 'vide|1', await sugg()
        await pg.fill(lab('Lieu précis'), 'Autre lieu')
        await pg.wait_for_timeout(400); await pg.tap(L + ' button[title="Appliquer la localisation"]') # the field glides up first
        got = await pg.evaluate("__photoMeta.state.items.map(i => [i.edits.place.city, i.edits.place.sublocation, i.edits.gps.lat])")
        assert got == [['Vérone', 'Autre lieu', 45.4384], ['Vérone', 'Autre lieu', 45.4384], ['Vérone', 'Autre lieu', 45.4342]], got
        for _ in range(20): # « nouveau lieu → mot-clé », asked once per name
            await pg.wait_for_timeout(200); await pg.evaluate("document.querySelectorAll('dialog.sheet[open]').forEach(d => { if (d.querySelector('.cancel')) d.close(); })")
        # altitude alone: positions kept; then one position for all
        await pg.fill(lab('Altitude'), '10'); await pg.wait_for_timeout(400); await pg.tap(L + ' button[title="Appliquer la localisation"]')
        got = await pg.evaluate("__photoMeta.state.items.map(i => [i.edits.gps.lat, i.edits.gps.alt])"); assert got == [[45.4384, 10], [45.4384, 10], [45.4342, 10]], got
        await pg.tap(lab('Longitude')); s = await sugg(); assert s[0].startswith('45.4384, 10.9917') and s[0].endswith('|2') and len(s) == 2, s
        await pg.tap(L + ' .suggitem >> nth=1'); assert await pg.input_value(lab('Latitude')) == '45.4342'
        await pg.wait_for_timeout(400); await pg.tap(L + ' button[title="Appliquer la localisation"]') # the field glides up first
        assert await pg.evaluate("__photoMeta.state.items.every(i => i.edits.gps.lat === 45.4342 && i.edits.gps.lon === 12.3388)")
        # title and authors: applied at once
        for _ in range(20): # the region just written is a new name: its keyword is asked too
            await pg.wait_for_timeout(250); await pg.evaluate("document.querySelectorAll('dialog.sheet[open]').forEach(d => { if (d.querySelector('.cancel')) d.close(); })")
        T = sec('Titre et légende'); A = sec('Auteur et droits')
        for x in (T, A):
            if await pg.locator(x + '.closed').count(): await pg.click(x + ' h3')
        await pg.tap(T + ' textarea'); assert await sugg(T) == ['Vacances|2', 'vide|1'], await sugg(T)
        await pg.tap(T + ' .suggitem >> nth=0'); assert await pg.evaluate("__photoMeta.state.items.every(i => (i.edits.title ?? i.meta.title) === 'Vacances')")
        await pg.tap(A + ' textarea >> nth=0'); s = await sugg(A); assert sorted(s) == ['Marine|1', 'Yann; Marine|1', 'Yann|1'], s
        await pg.tap(A + ' .suggitem:has-text("Yann; Marine")'); assert await pg.evaluate("__photoMeta.state.items.every(i => i.edits.author.join() === 'Yann,Marine')")
        assert not errs, errs
        print('OK multivals'); await b.close()
asyncio.run(main())
