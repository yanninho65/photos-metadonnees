"""A place name met for the first time, without keyword nor automatic start: asked whether to make one and where in the tree
(under the wider place, or with those of its kind); « Non » not asked again; an automatic start asks nothing.
Usage: python3 tests/e2e/t_newtag.py http://localhost:8765/apk.html"""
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
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True); errs = []; M = '__photoMeta'; D = '#newtagdlg'
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script='window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';')
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && {M}.state.items.length === {len(rows)}')
        tags = lambda n: pg.evaluate("n => __photoMeta.cur(__photoMeta.state.items.find(i => i.name === n), 'tags')", n)
        async def place(name, **f):
            await pg.evaluate("n => { const m = __photoMeta; m.state.selected.clear(); m.state.selected.add(m.state.items.find(i => i.name === n).id); m.setMobileTab(true); m.renderPanel(); }", name)
            for k, v in f.items(): await pg.fill(f'#panel section[data-title="Localisation"] input[placeholder="{k.replace("_", " ")}"]', v)
            await pg.click('#panel section[data-title="Localisation"] button[title="Appliquer la localisation"]')
        # country then city: the city goes under the country just made
        await place('rome.jpg', Pays='Portugal', Ville='Porto', **{'Région / État': ''})
        await pg.wait_for_selector(D + ':has-text("Pays « Portugal »")'); print('at', await pg.inner_text(D + ' .picksum')); assert await pg.inner_text(D + ' .picksum') == 'Lieux/Portugal'
        await pg.screenshot(path='tests/output/newtag.png'); await pg.click(D + ' [data-k=ok]')
        await pg.wait_for_selector(D + ':has-text("Ville « Porto »")'); assert await pg.inner_text(D + ' .picksum') == 'Lieux/Porto', await pg.inner_text(D + ' .picksum')
        # another parent, made on the spot
        await pg.click(D + ' [data-k=add]'); await pg.fill(D + ' input[type=search]', 'Villes'); assert await pg.inner_text(D + ' .picksum') == 'Lieux/Villes/Porto'; await pg.screenshot(path='tests/output/newtag_add.png'); await pg.click(D + ' [data-k=make]'); assert await pg.inner_text(D + ' .picksum') == 'Lieux/Villes/Porto'
        await pg.click(D + ' [data-k=ok]'); await pg.wait_for_function(f"!document.querySelector('{D}')"); assert await tags('rome.jpg') == ['Lieux/Portugal', 'Lieux/Villes/Porto'], await tags('rome.jpg')
        # followed afterwards without a question
        await place('nice.jpg', Pays='Portugal', Ville='Porto'); await pg.wait_for_timeout(500); assert not await pg.query_selector(D) and 'Lieux/Villes/Porto' in await tags('nice.jpg')
        # no: not asked again
        await place('rue.jpg', Lieu_précis='Chez Zoé')
        for _ in range(6): # keywords that exist already for the other fields: asked first, as before
            await pg.wait_for_selector('dialog.sheet[open]')
            if await pg.query_selector(D): break
            await pg.click('dialog.sheet[open] .sheetbtn:has-text("Ne plus demander")'); await pg.wait_for_timeout(200)
        await pg.click(D + ' [data-k=no]'); await place('table.jpg', Lieu_précis='Chez Zoé'); await pg.wait_for_timeout(500); assert not await pg.query_selector(D) and await tags('table.jpg') == []
        # a keyword of a near name exists: another one can be made, where in the tree, or any other chosen
        await pg.evaluate(f"(() => {{ for (const t of ['Lieu d\\'habitation/Maison', 'Famille/Parents']) {M}.libPut('tags', t); }})()"); A = 'dialog.sheet[open] .sheetbtn:has-text("%s")'
        async def ask(photo, lieu):
            await place(photo, Lieu_précis=lieu)
            for _ in range(6):
                await pg.wait_for_selector(f'dialog.sheet[open]:has-text("{lieu}"), ' + A % 'Ne plus demander')
                if await pg.query_selector(f'dialog.sheet[open]:has-text("{lieu}")'): return
                await pg.click(A % 'Ne plus demander'); await pg.wait_for_timeout(200)
        await ask('versailles.jpg', 'Maison de Papa et Maman'); await pg.screenshot(path='tests/output/newtag_other.png'); await pg.click(A % 'Créer «')
        await pg.wait_for_selector(D); assert await pg.inner_text(D + ' .picksum') == "Lieu d'habitation/Maison de Papa et Maman"; await pg.click(D + ' [data-k=no]')
        await pg.click(A % 'Créer «'); await pg.wait_for_selector(D); await pg.screenshot(path='tests/output/newtag_tree.png'); await pg.click(D + ' [data-k=ok]'); await pg.wait_for_function(f"!document.querySelector('{D}')")
        assert "Lieu d'habitation/Maison de Papa et Maman" in await tags('versailles.jpg'), await tags('versailles.jpg')
        await ask('versailles.jpg', 'Maison de Zoé'); await pg.click(A % 'Choisir un autre'); await pg.wait_for_selector(D); assert await pg.is_disabled(D + ' [data-k=ok]')
        await pg.click(D + ' [data-k=find]'); await pg.fill(D + ' input[type=search]', 'Parents'); await pg.click(D + ' label[title="Famille/Parents"]'); await pg.screenshot(path='tests/output/newtag_pick.png'); await pg.click(D + ' [data-k=ok]'); await pg.wait_for_function(f"!document.querySelector('{D}')")
        assert 'Famille/Parents' in await tags('versailles.jpg'), await tags('versailles.jpg')
        # automatic start: nothing to ask
        await pg.evaluate(f"{M}.libPut('autotags', 'city', {{ p: 'Lieux/Villes', s: 'Ville' }})"); await place('lyon.jpg', Ville='Vienne'); await pg.wait_for_timeout(500); assert not await pg.query_selector(D) and 'Lieux/Villes/Vienne' in await tags('lyon.jpg')
        assert not errs, errs; await b.close(); print('OK newtag')
asyncio.run(main())
