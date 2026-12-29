"""Paste of a place: quartier included, levels chosen one by one (country without the region…), keywords that follow them, choice kept."""
import asyncio, base64, io, sys
from PIL import Image
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
B = io.BytesIO(); Image.new('RGB', (300, 200), (90, 140, 180)).save(B, format='JPEG')
LOAD = """async (b) => { const root = await navigator.storage.getDirectory(); try { await root.removeEntry('pp', { recursive: true }); } catch {}
  const d = await root.getDirectoryHandle('pp', { create: true }), m = __photoMeta;
  for (const n of ['src', 'none', 'lyon', 'land']) { const w = await (await d.getFileHandle(n + '.jpg', { create: true })).createWritable(); await w.write(Uint8Array.from(atob(b), c => c.charCodeAt(0))); await w.close(); }
  await m.loadFolder(d); for (const [k, p] of [['city', 'Ville'], ['state', 'Région'], ['country', 'Pays']]) m.libPut('autotags', k, { p, s: k }); }"""
RESET = """() => { const m = __photoMeta, P = (sublocation, city, state, country, countryCode) => ({ sublocation, city, state, country, countryCode });
  const put = (n, pl, tags, q) => { const it = m.state.items.find(i => i.name === n + '.jpg'); it.edits = {}; m.setEdit(it, 'tags', tags); if (pl) m.setEdit(it, 'place', pl); if (q) m.putQuarter(it, q); };
  put('src', P('Sacré-Cœur', 'Paris', 'Île-de-France', 'France', 'FR'), ['Vacances'], 'Montmartre ; Paris XVIII'); put('none', null, ['Moi']); put('lyon', P('Bellecour', 'Lyon', 'Rhône', 'Italie', 'IT'), ['Moi'], 'Presqu’île');
  put('land', P('', '', '', 'France', 'FR'), []); m.afterEdit(m.state.items); m.copyMeta(m.state.items.find(i => i.name === 'src.jpg')); }"""
GET = """n => { const m = __photoMeta, it = m.state.items.find(i => i.name === n + '.jpg'), p = m.cur(it, 'place') || {}; return [p.sublocation || '', m.quarterOn(it), p.city || '', p.state || '', p.country || '', p.countryCode || '', [...(m.cur(it, 'tags') || [])].sort()]; }"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1300, 'height': 1000}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(LOAD, base64.b64encode(B.getvalue()).decode())
        await pg.wait_for_function("__photoMeta.state.items.length === 4 && __photoMeta.state.items.every(i => i.meta) && !__photoMeta.state.loading", timeout=90000)

        async def paste(names, fields, levels=None, replace=False, src=None, shot=None):
            await pg.evaluate(RESET)
            if src: await pg.evaluate("n => __photoMeta.copyMeta(__photoMeta.state.items.find(i => i.name === n + '.jpg'))", src)
            await pg.evaluate("ns => __photoMeta.pasteMeta(__photoMeta.state.items.filter(i => ns.includes(i.name.slice(0, -4))))", names)
            await pg.wait_for_selector('#pastedlg[open]')
            for k in await pg.evaluate("[...document.querySelectorAll('#pastedlg input[data-k]')].map(e => e.dataset.k)"): await pg.set_checked(f'#pastedlg input[data-k={k}]', k in fields)
            if levels is not None:
                for c in await pg.query_selector_all('#pastedlg [data-k^=place-]'):
                    k = await c.get_attribute('data-k')
                    if (await pg.get_attribute(f'#pastedlg [data-k={k}]', 'aria-pressed') == 'true') != (k[6:] in levels): await pg.click(f'#pastedlg [data-k={k}]')
            if replace: await pg.click('#pastedlg .switch input')
            if shot: await pg.screenshot(path=f'tests/output/{shot}.png')
            tags = await pg.evaluate("document.querySelector('#pastedlg input[data-k=tags]')?.closest('label').querySelector('.small').textContent")
            await pg.click('#pastedlg button:has-text("Coller sur")'); await pg.wait_for_timeout(100)
            return tags, [await pg.evaluate(GET, n) for n in names]

        def eq(got, want): assert got == want, f'\n got {got}\nwant {want}'
        Q = ['Ville/Paris', 'Ville/Paris/Montmartre', 'Ville/Paris/Paris XVIII']; FULL = ['Sacré-Cœur', 'Montmartre ; Paris XVIII', 'Paris', 'Île-de-France', 'France', 'FR']
        # Whole place: the quartier comes too, the place before goes with its keywords
        eq((await paste(['none', 'lyon'], ['place'], shot='paste_place'))[1], [FULL + [sorted(['Moi', 'Pays/France', 'Région/Île-de-France'] + Q)]] * 2)
        # Country alone: nothing else moves, and with the keywords none of the levels left out
        eq((await paste(['none', 'lyon'], ['place'], ['country']))[1], [['', '', '', '', 'France', 'FR', ['Moi', 'Pays/France']], ['Bellecour', 'Presqu’île', 'Lyon', 'Rhône', 'France', 'FR', ['Moi', 'Pays/France', 'Région/Rhône', 'Ville/Lyon', 'Ville/Lyon/Presqu’île']]])
        t, got = await paste(['none', 'lyon'], ['place', 'tags'], ['country'], replace=True)
        eq(t, 'Pays › France · Vacances' if t.startswith('Pays') else 'Vacances · Pays › France')
        eq(got, [['', '', '', '', 'France', 'FR', ['Pays/France', 'Vacances']], ['Bellecour', 'Presqu’île', 'Lyon', 'Rhône', 'France', 'FR', ['Pays/France', 'Région/Rhône', 'Vacances', 'Ville/Lyon', 'Ville/Lyon/Presqu’île']]])
        # The choice is kept for the next time
        await pg.evaluate("__photoMeta.pasteMeta([__photoMeta.state.items[0]])")
        eq(await pg.evaluate("[...document.querySelectorAll('#pastedlg [data-k^=place-][aria-pressed=true]')].map(e => e.dataset.k)"), ['place-country'])
        # Box off and on: none, then all; « Tout / rien »
        n = "document.querySelectorAll('#pastedlg [data-k^=place-][aria-pressed=true]').length"
        await pg.click('#pastedlg input[data-k=place]'); eq(await pg.evaluate(n), 0); await pg.click('#pastedlg input[data-k=place]'); eq(await pg.evaluate(n), 5)
        await pg.click('#pastedlg [data-k=allfields]'); a = await pg.evaluate(n); await pg.click('#pastedlg [data-k=allfields]'); eq({a, await pg.evaluate(n)}, {0, 5}); await pg.keyboard.press('Escape')
        # City without the quartier, with the keywords; quartier alone: only where the city is the same
        eq((await paste(['none'], ['place', 'tags'], ['city', 'country']))[1], [['', '', 'Paris', '', 'France', 'FR', ['Moi', 'Pays/France', 'Vacances', 'Ville/Paris']]])
        eq((await paste(['lyon'], ['place'], ['quarter']))[1][0][:3], ['Bellecour', 'Presqu’île', 'Lyon']); assert 'autre ville' in await pg.inner_text('body')
        # A photo that has only a country does not take the city off
        eq((await paste(['lyon'], ['place'], src='land'))[1][0][:5], ['Bellecour', 'Presqu’île', 'Lyon', 'Rhône', 'France'])
        # Phone
        await pg.set_viewport_size({'width': 390, 'height': 800}); await paste(['none'], ['place'], ['country', 'quarter', 'city'], shot='paste_place_phone')
        assert not errs, errs; print('OK'); await b.close()
asyncio.run(main())
