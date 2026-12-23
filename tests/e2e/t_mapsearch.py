"""Search on the map of the photos: online places, own places, the map goes there, the selection put there.
Usage: python3 tests/e2e/t_mapsearch.py http://localhost:8765/apk.html"""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'; rows = []
def add(name, day, gps, place=None, tags=()):
    m = {'IFD0:Model': 'Galaxy S26', 'ExifIFD:DateTimeOriginal': f'2026:0{day // 10}:0{day % 10} 10:00:00', 'GPS:GPSLatitude': gps[0], 'GPS:GPSLatitudeRef': 'N', 'GPS:GPSLongitude': abs(gps[1]), 'GPS:GPSLongitudeRef': 'E' if gps[1] > 0 else 'W'}
    if place: m.update({k: v for k, v in zip(['XMP-iptcCore:Location', 'XMP-photoshop:City', 'XMP-photoshop:State', 'XMP-photoshop:Country'], place) if v})
    if tags: m['XMP-digiKam:TagsList'] = list(tags)
    i = len(rows) + 1; rows.append([i, 'mock:DCIM/Camera/' + name, 'DCIM/Camera/', name, 'image/jpeg', 5000, 1766000000 + i, 0, 64, 48, 0, i, m])
IDF, FR = 'Île-de-France', 'France'; P = (48.8600, 2.3400)
add('ref.jpg', 11, P, ('Chez Paul', 'Paris', IDF, FR), ['Lieux/France', 'Lieux/Île-de-France', 'Lieux/Paris', 'Sorties/Chez Paul', 'Plats/Crêpes'])
add('lyon.jpg', 12, (45.76, 4.84), ('', 'Lyon', 'Auvergne-Rhône-Alpes', FR), ['Lieux/Lyon', 'Fêtes/Lumières'])
add('table.jpg', 21, (48.8605, 2.3405), ('', 'Paris', IDF, FR))        # 70 m away
add('rue.jpg', 22, (48.8630, 2.3400), ('', 'Paris', IDF, FR))          # 330 m
add('versailles.jpg', 23, (48.8049, 2.1204), ('', 'Versailles', IDF, FR))
add('nice.jpg', 24, (43.70, 7.26), ('', 'Nice', "Provence-Alpes-Côte d'Azur", FR))
add('rome.jpg', 25, (41.90, 12.49), ('', 'Rome', 'Latium', 'Italie'))
add('train.jpg', 12, P, ('', 'Paris', IDF, FR))                       # same day as Lyon
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); errs = []; M = '__photoMeta'
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';')
        async def geo(r): await r.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps([{'lat': '38.8977', 'lon': '-77.0365', 'name': 'Maison-Blanche', 'type': 'attraction', 'address': {'city': 'Washington', 'country': 'États-Unis', 'country_code': 'us'}, 'display_name': 'Maison-Blanche, Washington'}]))
        await ctx.route('**/nominatim.openstreetmap.org/**', geo); await ctx.route('**/tile.openstreetmap.org/**', lambda r: r.abort())
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && {M}.state.items.length === {len(rows)}')
        await pg.evaluate(f"{M}.libPut('places', 'Maison de Paul', {{ sublocation: 'Maison de Paul', gps: {{ lat: 48.86, lon: 2.34 }} }}); {M}.setView('map')")
        q = '#mapview .searchbox input'; await pg.fill(q, 'maison'); await pg.press(q, 'Enter'); await pg.wait_for_selector('#mapview .res:has-text("Maison-Blanche")', timeout=60000)
        assert 'Maison de Paul' in await pg.inner_text('#mapview .res >> nth=0'); await pg.screenshot(path='tests/output/mapsearch.png')
        await pg.click('#mapview .res:has-text("Maison-Blanche")'); await pg.wait_for_selector('.mvpop'); c = await pg.evaluate(f'(c => [c.lat, c.lng])({M}.fmap().getCenter())'); print(c); assert abs(c[0] - 38.8977) < .01 and abs(c[1] + 77.0365) < .01
        assert not await pg.query_selector('.mvpop button')
        await pg.evaluate(f"{M}.state.selected.add({M}.state.items.find(i => i.name === 'rome.jpg').id)"); await pg.press(q, 'Enter'); await pg.click('#mapview .res:has-text("Maison-Blanche")'); await pg.wait_for_selector('.mvpop button'); await pg.screenshot(path='tests/output/mapsearch2.png'); await pg.click('.mvpop button')
        assert (await pg.evaluate(f"{M}.cur({M}.state.items.find(i => i.name === 'rome.jpg'), 'gps')"))['lat'] == 38.8977
        assert not errs, errs; await b.close(); print('OK mapsearch')
asyncio.run(main())
