"""Continent of a country, sub-continents made by the user: start of their keywords chosen in Bibliothèque ▸ Lieux ▸ Continent, given with the country, following a
change of country, of start, of name or of continent; groups, filters, tree. Automations: « Nom du GPS », keywords with elements ([AAAA], [pays]…), proposals,
list of the keywords. Usage: python3 tests/e2e/t_continents.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; M, D, T, R = '__photoMeta', '#libdlg', '#placeblocks', '#autorulesdlg '; rows = []
def add(name, lat, lon, *place):
    i = len(rows) + 1
    rows.append([i, 'mock:DCIM/Camera/' + name, 'DCIM/Camera/', name, 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, {'IFD0:Model': 'Galaxy S26', 'ExifIFD:DateTimeOriginal': f'2026:03:0{i} 10:00:00', 'GPS:GPSLatitude': abs(lat), 'GPS:GPSLatitudeRef': 'N' if lat > 0 else 'S',
        'GPS:GPSLongitude': abs(lon), 'GPS:GPSLongitudeRef': 'E' if lon > 0 else 'W', **{k: v for k, v in zip(['XMP-photoshop:City', 'XMP-photoshop:State', 'XMP-photoshop:Country', 'XMP-iptcCore:CountryCode'], place) if v}}])
add('bogota.jpg', 4.61, -74.08, 'Bogota', '', 'Colombie', 'CO'); add('paris.jpg', 48.85, 2.35, 'Paris', '', 'France', 'FR'); add('mart.jpg', 14.6, -61.07, 'Fort-de-France', 'Martinique', 'France', 'FR'); add('gps.jpg', 4.61, -74.08)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for phone in (True, False):
            ctx = await b.new_context(**({'viewport': {'width': 384, 'height': 832}, 'is_mobile': True, 'has_touch': True} if phone else {'viewport': {'width': 1400, 'height': 850}})); errs = []
            await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';')
            await ctx.route('**/*openstreetmap.org/**', lambda r: r.abort())
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.{M} && {M}.state.items.length === {len(rows)}')
            shot = lambda n: pg.screenshot(path=f'tests/output/cont_{n}_{"phone" if phone else "pc"}.png')
            it = lambda n: f"{M}.state.items.find(i => i.name === '{n}.jpg')"
            tags = lambda n: pg.evaluate(f"{M}.cur({it(n)}, 'tags') || []"); place = lambda n: pg.evaluate(f"{M}.cur({it(n)}, 'place') || {{}}")
            put = lambda n, c, cc: pg.evaluate(f"(() => {{ const i = {it(n)}; {M}.setEdit(i, 'place', {{ sublocation: '', city: '', state: '', ...{M}.cur(i, 'place'), country: '{c}', countryCode: '{cc}' }}); {M}.afterEdit([i]); }})()")
            node = lambda c: f'{T} .node[data-cont="{c}"]'; conts = lambda: pg.evaluate("[...document.querySelectorAll('#placeblocks .node')].map(n => n.dataset.cont || '> ' + n.dataset.path)")
            async def sheet(l): await pg.click(f'dialog.sheet[open] .sheetbtn:has-text("{l}")'); await pg.wait_for_timeout(200)
            fits = lambda s: pg.evaluate(f"(() => {{ const d = document.querySelector('{s}'); return d.scrollWidth <= d.clientWidth + 1 && [...d.querySelectorAll('button, input, select')].every(b => b.getBoundingClientRect().right <= innerWidth + 1); }})()")
            # Nothing before the page has been saved
            await put('gps', 'Colombie', 'CO'); assert await tags('gps') == []; await pg.evaluate(f"(() => {{ const i = {it('gps')}; i.edits = {{}}; {M}.afterEdit([i]); }})()")
            await pg.evaluate(f"{M}.libPut('tags', 'Lieux', {{}}); {M}.libPut('tags', 'Année/2024', {{}}); {M}.openLibrary('places')"); l = await conts(); print(l)
            assert l == ['Amérique', '> Colombie', '> France', 'Europe', '> France'], l # no sub-continent by itself
            yes = lambda: pg.click('dialog.ask[open] .sheetbtn:has-text("Changer aussi")')
            await pg.click('#known-seg button:has-text("Continent")'); assert await pg.evaluate("(() => { const l = [...document.querySelectorAll('#known-seg button')]; return new Set(l.map(e => e.offsetTop)).size === 1 && l.every(e => e.scrollWidth <= e.clientWidth + 1); })()")
            assert await pg.input_value('#contcfg [data-k=cont-a]') == '' and not await pg.is_visible('#contcfg [data-k=contsave]')
            await pg.click('#contcfg [data-k=tree]'); await pg.click('#newtagdlg label:has-text("Lieux")'); await pg.click('#newtagdlg [data-k=ok]'); await pg.wait_for_timeout(250); assert await pg.input_value('#contcfg [data-k=cont-a]') == 'Lieux'
            await shot('page'); assert await fits('#libdlg'); await pg.click('#contcfg [data-k=contsave]'); await yes(); await pg.wait_for_timeout(200)
            assert await tags('bogota') == ['Lieux/Amérique'] == await tags('mart') and await tags('paris') == ['Lieux/Europe'] and await tags('gps') == []; assert not await pg.is_visible('#contcfg [data-k=contsave]')
            # Sub-continent made by the user: name, countries; both keywords
            await pg.click(node('Amérique') + ' .more'); await sheet('Ajouter un sous-continent'); assert await pg.inner_text('#partdlg .partlands label >> nth=0') == 'Colombie' # those of the photos first
            await pg.fill('#partdlg input[aria-label=Nom]', 'Amérique du Sud'); await pg.click('#partdlg [data-k=ok]'); await pg.wait_for_selector('.toast.error'); await pg.click('#partdlg [data-k=CO]'); await pg.click('#partdlg [data-k=BR]'); await shot('part'); assert await fits('#partdlg'); await pg.click('#partdlg [data-k=ok]'); await yes(); await pg.wait_for_timeout(200)
            AS = ['Lieux/Amérique', 'Lieux/Amérique/Amérique du Sud']; assert await tags('bogota') == AS and await tags('mart') == ['Lieux/Amérique'], await tags('bogota'); assert 'Amérique/Amérique du Sud' in await conts()
            # A photo put in a country gets them, another country changes them, none takes them off
            await put('gps', 'Brésil', ''); assert await tags('gps') == AS; await put('gps', 'Ghana', ''); assert await tags('gps') == ['Lieux/Afrique']; await put('gps', '', ''); assert await tags('gps') == []
            # Renamed, taken off; a country put elsewhere
            await pg.click(node('Amérique/Amérique du Sud') + ' .more'); await sheet('Modifier'); assert await pg.is_checked('#partdlg [data-k=CO] input'); await pg.fill('#partdlg input[aria-label=Nom]', 'Sud'); await pg.click('#partdlg [data-k=ok]'); await yes(); await pg.wait_for_timeout(200); assert await tags('bogota') == ['Lieux/Amérique', 'Lieux/Amérique/Sud']
            await pg.click(node('Amérique') + ' .more'); await sheet('Renommer'); await pg.fill('.asktext textarea', 'Amériques'); await pg.click('.asktext [data-k=ok]'); await yes(); await pg.wait_for_timeout(200); assert await tags('bogota') == ['Lieux/Amériques', 'Lieux/Amériques/Sud'], await tags('bogota')
            await pg.click(f'{T} .node[data-path="Colombie"] .more'); await sheet('Continent et sous-continent'); await shot('land'); assert await pg.locator('#contdlg .fchip').count() == 7; await pg.click('#contdlg .fchip[data-k=Sud]'); await pg.click('#contdlg [data-k=ok]'); await yes(); await pg.wait_for_timeout(200); assert await tags('bogota') == ['Lieux/Amériques']
            await pg.click('#contcfg [data-k=newpart]'); await pg.click('#partdlg .fchip[data-k="Amérique"]'); await pg.fill('#partdlg input[aria-label=Nom]', 'Caraïbes'); await pg.fill('#partdlg input[aria-label="Chercher un pays"]', 'martin'); await pg.click('#partdlg [data-k=MQ]'); await pg.click('#partdlg [data-k=ok]'); await yes(); await pg.wait_for_timeout(200)
            assert await tags('mart') == ['Lieux/Amériques', 'Lieux/Amériques/Caraïbes'], await tags('mart'); await shot('tree')
            assert await pg.evaluate(f"[{M}.ruleTest({it('mart')}, {{ f: 'continent', op: 'is', v: 'ameriques' }}), {M}.ruleTest({it('mart')}, {{ f: 'subcontinent', op: 'is', v: 'Caraïbes' }}), {M}.ruleTest({it('paris')}, {{ f: 'continent', op: 'is', v: 'Amériques' }})]") == [True, True, False]
            await pg.click(node('Amériques/Caraïbes') + ' .more'); await sheet('Supprimer'); await yes(); await pg.wait_for_timeout(200); assert await tags('mart') == ['Lieux/Amériques']
            # Kept by the first version (two starts, its own sub-continents): put right when saved again
            await pg.evaluate(f"(() => {{ {M}.libPut('autotags', 'continents', {{ a: 'Lieux', b: 'Continent', sub: 1, names: {{}} }}); const i = {it('mart')}; {M}.setEdit(i, 'tags', ['Continent/Amérique', 'Lieux/Amérique/Caraïbes', 'Lieux/Amérique/Fête', 'x']); {M}.afterEdit([i]); {M}.openLibrary('places'); }})()")
            await pg.click('#contcfg [data-k=contsave]'); await yes(); await pg.wait_for_timeout(200); assert await tags('mart') == ['Lieux/Amérique/Fête', 'x', 'Lieux/Amérique'], await tags('mart'); assert not await pg.is_visible('#contcfg [data-k=contsave]')
            # « Vérifier »: missing or wrong keywords, put right in one tap; a country without sub-continent is no error
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            await pg.evaluate(f"(() => {{ {M}.libPut('autotags', 'continent|CO', {{ c: 'Amérique', s: 'Sud', v: 'Colombie' }}); const set = (i, t) => {M}.setEdit(i, 'tags', t); set({it('bogota')}, ['Lieux/Europe', 'x', 'Lieux/Amérique']); set({it('paris')}, ['Lieux/Europe', 'Lieux/Europe/Paris']); set({it('mart')}, ['y']); {M}.afterEdit({M}.state.items); }})()")
            assert await pg.evaluate(f"{M}.findProblems({M}.state.items).groups.filter(g => g.k === 'cont').map(g => g.list.map(e => e.it.name).sort())") == [['bogota.jpg', 'mart.jpg']]
            await pg.evaluate(f"void {M}.openCheck('cont')"); f = '#checkdlg [data-k=cont] li:has-text("bogota.jpg")'; await pg.wait_for_selector(f); await pg.locator(f).scroll_into_view_if_needed(); await shot('check'); await pg.click(f + ' button[data-k=fix]'); assert await tags('bogota') == ['x', 'Lieux/Amérique', 'Lieux/Amérique/Sud'], await tags('bogota')
            await pg.click('#checkdlg [data-k=cont] button[data-k=fix]'); assert await tags('mart') == ['y', 'Lieux/Amérique']; assert await pg.evaluate(f"!{M}.findProblems({M}.state.items).groups.some(g => g.k === 'cont')")
            await pg.evaluate(f"{M}.libDel ? {M}.libDel('autotags', 'continent|CO') : {M}.libPut('autotags', 'continent|CO', {{ c: 'Amérique', s: '', v: 'Colombie' }})")
            # The keyword of the start renamed: the start follows
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            # Automations
            await pg.evaluate(f"(() => {{ for (const i of {M}.state.items) i.edits = {{}}; {M}.afterEdit({M}.state.items); }})()"); await pg.evaluate(f"void {M}.openAutoRules()"); await pg.click(R + '[data-k=new]')
            await pg.select_option(R + '.rule select[aria-label=Champ] >> nth=0', 'camera'); await pg.fill(R + '.rule input[placeholder=Valeur] >> nth=0', 'Galaxy S26'); await pg.press(R + '.rule input[placeholder=Valeur] >> nth=0', 'Enter')
            do = R + '.steps '; await pg.select_option(do + 'select[aria-label=Champ]', 'country'); await pg.wait_for_timeout(100); assert await pg.locator(do + '.seg button.on').inner_text() == 'Nom du GPS'
            for i, f in enumerate(['state', 'city', 'tags', 'tags', 'title'], 1):
                await pg.click(R + 'button:has-text("Action")'); await pg.select_option(do + f'select[aria-label=Champ] >> nth={i}', f)
            tg = do + '.filedo[data-f=tags] >> nth='; chips = await pg.locator(tg + '0 >> .fchip').all_inner_texts(); print(chips); assert 'Année › [année]' in ' | '.join(chips), chips
            await pg.click(tg + '0 >> .fchip:has-text("[année]")'); assert '→ Année/2026' in await pg.inner_text(tg + '0 >> .prev')
            await pg.click(tg + '1 >> [data-k=tree]'); await shot('pick'); await pg.click('#newtagdlg label:has-text("Lieux")'); await pg.click('#newtagdlg [data-k=ok]'); await pg.wait_for_timeout(250); f = tg + '1 >> input'; assert await pg.input_value(f) == 'Lieux'
            await pg.fill(f, 'Pays/'); await pg.click(tg + '1 >> .tok[data-t="[pays]"]'); assert await pg.input_value(f) == 'Pays/[pays]'
            await pg.fill(do + '.filedo[data-f=title] input', '[ville] [année]'); assert '→ ' in await pg.inner_text(do + '.filedo[data-f=title] .prev')
            await pg.evaluate("document.querySelector('#autorulesdlg').scrollTop = 0"); await shot('rule'); await pg.evaluate("document.querySelector('#autorulesdlg').scrollTop = 1e6"); await shot('rule2'); assert await fits('#autorulesdlg')
            await pg.click(R + '[data-k=save]'); await pg.wait_for_selector(R + 'li'); t = await pg.inner_text(R + 'li'); print(t.replace('\n', ' ')); assert 'Pays : nom du GPS' in t and '« Année/[année] »' in t
            assert await pg.evaluate(f"!Object.keys({M}.lib().tags).some(t => t.includes('['))") # never a keyword with an element in it
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())"); await pg.evaluate(f"localStorage.setItem('pm.todoDays', 'all'); void {M}.openTodo()"); await pg.wait_for_selector('#tododlg .todogrp[data-k=rule]', timeout=30000)
            await pg.evaluate(f"(async () => {{ await {M}.loadGpsZones({M}.state.items); }})()"); await pg.evaluate(f"{M}.todoAll()"); pl = await place('gps'); print(pl, await tags('gps')); assert pl['country'] == 'Colombie' and pl['countryCode'] == 'CO' and pl['city'].startswith('Bogot')
            t = await tags('gps'); assert set(t) == {'Année/2026', 'Pays/Colombie', 'Lieux/Amérique'}, t
            assert (await place('paris'))['country'] == 'France' and await pg.evaluate(f"{M}.cur({it('gps')}, 'title')") == pl['city'] + ' 2026'
            assert not errs, errs; await ctx.close()
        await b.close(); print('OK')
asyncio.run(main())
