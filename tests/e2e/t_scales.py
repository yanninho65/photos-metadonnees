"""Keywords proposed for a photo, by scale: a country to the whole country, a region, a city, anything else within 200 m (or the
radius of the known place), the day never carrying the name of another place.
Usage: python3 tests/e2e/t_scales.py http://localhost:8765/apk.html"""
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
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True); errs = []
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';')
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {len(rows)}')
        of = lambda n: pg.evaluate("n => { const o = {}; for (const e of __photoMeta.proposedTags([__photoMeta.state.items.find(i => i.name === n)])) (o[e.f] = o[e.f] || []).push(e.t); return o; }", n)
        wide = {'city': ['Lieux/Paris'], 'state': ['Lieux/Île-de-France'], 'country': ['Lieux/France']}
        r = {n: await of(n + '.jpg') for n in ['table', 'rue', 'versailles', 'nice', 'rome', 'train']}; print(json.dumps(r, ensure_ascii=False, indent=1))
        assert r['table'] == {'sublocation': ['Plats/Crêpes', 'Sorties/Chez Paul'], **wide}
        assert r['rue'] == wide and r['versailles'] == {k: wide[k] for k in ('state', 'country')} and r['nice'] == {'country': ['Lieux/France']} and r['rome'] == {}
        assert r['train'] == {'sublocation': ['Plats/Crêpes', 'Sorties/Chez Paul'], **wide, 'day': ['Fêtes/Lumières']}
        # A known place has its own radius
        await pg.evaluate("__photoMeta.libPut('places', 'Chez Paul', { sublocation: 'Chez Paul', city: 'Paris', state: '', country: 'France', countryCode: 'FR', gps: { lat: 48.86, lon: 2.34, alt: null }, r: 500 })")
        assert (await of('rue.jpg')).get('sublocation') == ['Plats/Crêpes', 'Sorties/Chez Paul']
        await pg.evaluate("(() => { const m = __photoMeta; m.state.selected.add(m.state.items.find(i => i.name === 'train.jpg').id); m.setMobileTab(true); m.renderPanel(); })()")
        await pg.locator('.tagprops').scroll_into_view_if_needed(); await pg.screenshot(path='tests/output/scales.png'); assert await pg.locator('.tagscale').count() == 5
        assert not errs, errs; await b.close(); print('OK scales')
asyncio.run(main())
