"""Language of the names of cities and regions by country (offline, online, proposals), and search / filter / sort by the new name of a file;
a photo no longer found leaves the search at once. Usage: python3 tests/e2e/t_placelang.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; rows = []; M = '__photoMeta'
def add(name, gps, place=None, title=''):
    i = len(rows) + 1; m = {'IFD0:Model': 'Galaxy S26', 'ExifIFD:DateTimeOriginal': f'2026:03:0{i} 10:00:00', 'GPS:GPSLatitude': abs(gps[0]), 'GPS:GPSLatitudeRef': 'N', 'GPS:GPSLongitude': abs(gps[1]), 'GPS:GPSLongitudeRef': 'E' if gps[1] > 0 else 'W'}
    if place: m.update(dict(zip(['XMP-photoshop:City', 'XMP-photoshop:State', 'XMP-photoshop:Country'], place)))
    if title: m['XMP-dc:Title'] = title
    rows.append([i, 'mock:DCIM/Camera/' + name, 'DCIM/Camera/', name, 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, m])
add('a.jpg', (5.556, -0.1969), ('Accra', 'Région du Grand Accra', 'Ghana'), 'Plage')
add('b.jpg', (5.556, -0.1969), None, 'Plage')
add('c.jpg', (38.72, -9.14)); add('d.jpg', (39.9075, 116.397))
def res(i, name, city, state, country, cc): return {'osm_type': 'node', 'osm_id': i, 'lat': '5.55', 'lon': '-0.19', 'name': name, 'address': {'city': city, 'state': state, 'country': country, 'country_code': cc}}
FR = [res(1, 'Accra', 'Accra', 'Région du Grand Accra', 'Ghana', 'gh'), res(2, 'Pékin', 'Pékin', 'Pékin', 'Chine', 'cn'), res(3, 'Fort', 'Lisbonne', 'Lisbonne', 'Portugal', 'pt')]
OTHER = {'en': [res(1, 'Accra', 'Accra', 'Greater Accra Region', 'Ghana', 'gh')], 'und': [res(2, '北京市', '北京市', '北京市', '中国', 'cn')]}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []; asked = []
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';')
        async def geo(r):
            u = r.request.url; asked.append(u); l = u.split('accept-language=')[1].split('&')[0]
            await r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps(FR if '/search' in u else OTHER[l]))
        await ctx.route('**/nominatim.openstreetmap.org/**', geo); await ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && {M}.state.items.length === {len(rows)}')
        await pg.evaluate(f"(async () => {{ await {M}.engines(); await {M}.loadGpsZones({M}.state.items); }})()")
        names = lambda: pg.evaluate(f"{M}.state.items.map(i => {{ const n = {M}.namesOf({M}.gpsZoneOf(i)); return [n.city, n.state, n.country]; }})")
        online = lambda full: pg.evaluate(f"(async () => (await {M}.geocodeOnline('x', {full})).map(r => [r.place.sublocation, r.place.city, r.place.state, r.place.country]))()")
        n = await names(); print(n); assert n[1] == ['Accra', 'Région du Grand Accra', 'Ghana'] and n[2][0] == 'Lisbonne' and n[3][0] == 'Pékin', n
        o = await online('true'); assert o[0][2] == 'Région du Grand Accra' and len(asked) == 1, (o, asked)
        # The window: Ghana in English, China in its language
        S = '#langsdlg '
        await pg.evaluate(f"{M}.openNameLangs()"); assert 'Tous les pays' in await pg.inner_text(S)
        for c in ['ghana', 'Chine']:
            await pg.click(S + '[data-k=add]'); await pg.fill('.asktext textarea', c); await pg.keyboard.press('Enter'); await pg.wait_for_selector(S + f'[data-cc={"GH" if c == "ghana" else "CN"}]')
        await pg.select_option(S + '[data-cc=CN] select', 'local'); assert await pg.input_value(S + '[data-cc=GH] select') == 'en'; await pg.screenshot(path='tests/output/placelang.png')
        await pg.click(S + '[data-k=add]'); await pg.fill('.asktext textarea', 'Nulle part'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300); assert await pg.locator(S + '[data-cc]').count() == 3
        assert (await pg.evaluate(f"{M}.lib().autotags.langues"))['by'] == {'GH': 'en', 'CN': 'local'}
        await pg.click(S + '.frow button')
        n = await names(); print(n); assert n[1] == ['Accra', 'Greater Accra', 'Ghana'] and n[2][0] == 'Lisbonne' and n[3][0] == 'Beijing' and n[3][2] == 'Chine', n
        asked.clear(); o = await online('true'); print(o); assert o == [['', 'Accra', 'Greater Accra Region', 'Ghana'], ['', '北京市', '北京市', 'Chine'], ['Fort', 'Lisbonne', 'Lisbonne', 'Portugal']] and len(asked) == 3, (o, asked)
        asked.clear(); await online('false'); assert len(asked) == 1
        # New name of a file: found by both, sorted by the new one
        ids = lambda: pg.evaluate(f"{M}.visibleItems().map(i => i.name)"); it = lambda x: f"{M}.state.items.find(i => i.name === '{x}')"
        async def find(t): await pg.evaluate(f"(t => {{ const f = document.querySelector('#filter'); f.value = t; f.oninput({{ target: f }}); }})({json.dumps(t)})"); return await ids()
        await pg.evaluate(f"{M}.state.sort = 'name'; {it('a.jpg')}.rename = 'zoo'; {M}.afterEdit([{it('a.jpg')}])")
        assert await find('zoo') == ['a.jpg'] and await find('a.jpg') == ['a.jpg']; assert (await find(''))[-1] == 'a.jpg', await ids()
        t = lambda op, v: pg.evaluate(f"{M}.state.items.filter(i => {M}.ruleTest(i, {{ f: 'name', op: '{op}', v: '{v}' }})).map(i => i.name)")
        assert await t('has', 'zoo') == ['a.jpg'] and await t('has', 'a.j') == ['a.jpg'] and 'a.jpg' not in await t('not', 'zoo') and 'a.jpg' not in await t('isnot', 'a.jpg') and len(await t('not', 'zoo')) == 3
        # An edit while searching: no longer found, it leaves the grid at once
        assert sorted(await find('plage')) == ['a.jpg', 'b.jpg']; assert await pg.locator('#grid .card').count() == 2
        await pg.evaluate(f"{M}.setEdit({it('b.jpg')}, 'title', 'Ville'); {M}.afterEdit([{it('b.jpg')}])"); assert await pg.locator('#grid .card').count() == 1
        assert not errs, errs; await b.close(); print('OK placelang')
asyncio.run(main())
