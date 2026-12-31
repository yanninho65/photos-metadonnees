"""« À traiter » and what fills it (phone): frequent place named, usual place, neighbour's position, names and time zone of a position,
rules (made by hand, proposed), trips and events; known places proposed while typing, a place that gives a keyword (asked, undone, renamed),
all of it in the library. Usage: python3 tests/e2e/t_todo.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from datetime import datetime, timedelta
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
now = datetime.now().replace(hour=10, minute=0, second=0, microsecond=0); rows = []
def add(name, d, gps=None, place=None, cam='Galaxy S26', author='Yann', tags=(), rel='DCIM/Camera/', off='-05:00', **more):
    m = {'IFD0:Model': cam} if cam else {}
    if d: m['ExifIFD:DateTimeOriginal'] = d.strftime('%Y:%m:%d %H:%M:%S')
    if off and d: m['ExifIFD:OffsetTimeOriginal'] = off
    if gps: m.update({'GPS:GPSLatitude': abs(gps[0]), 'GPS:GPSLatitudeRef': 'N', 'GPS:GPSLongitude': abs(gps[1]), 'GPS:GPSLongitudeRef': 'W'})
    if place: m.update({'XMP-photoshop:City': place[0], 'XMP-photoshop:State': place[1], 'XMP-photoshop:Country': place[2], 'XMP-iptcCore:CountryCode': place[3]})
    if author: m['XMP-dc:Creator'] = [author]; m['XMP-dc:Rights'] = f'© {d.year if d else 2026} {author}'
    if tags: m['XMP-digiKam:TagsList'] = list(tags)
    m.update(more); i = len(rows) + 1
    rows.append([i, 'mock:' + rel + name, rel, name, 'image/jpeg', 5631, int((d or now).timestamp()), 0, 64, 48, 0, i, m])
HOME, DC, LIS = (38.9072, -77.0369), ('Washington DC', 'District de Columbia', 'États-Unis', 'US'), (38.7223, -9.1393)
for k in range(1, 25):
    if 9 <= k <= 13: continue
    add(f'H{k}.jpg', now - timedelta(days=k), HOME, DC if k > 3 else None, tags=['Édifices/Église', 'Divers'] if k == 20 else ())
for k in range(15): add(f'L{k}.jpg', now - timedelta(days=12 - k // 6, minutes=k), LIS, off=None, author=None if k == 14 else 'Yann')
for k in range(22): add(f'E{k}.jpg', now - timedelta(days=5) + timedelta(hours=5, minutes=k), (38.95, -77.10), DC)
add('N1.jpg', now - timedelta(days=4) + timedelta(minutes=5))
wa = now - timedelta(days=2); add(wa.strftime('IMG-%Y%m%d-WA0001.jpg'), None, cam='', author=None, rel='Pictures/WhatsApp/')
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await auto_ask(pg)
        await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {len(rows)}', timeout=30000)
        M = '__photoMeta'; D = '#tododlg'
        cur = lambda n, f: pg.evaluate("([n, f]) => __photoMeta.cur(__photoMeta.state.items.find(i => i.name === n), f)", [n, f])
        shot = lambda n: pg.screenshot(path=f'tests/output/todo_{n}.png')
        # History of the places read
        seen = await pg.evaluate(f"Object.fromEntries(Object.entries({M}.autoMem().seen).map(([k, l]) => [k, l.map(x => [x.v, ...x.w])]))"); print(seen)
        assert seen['city'] == [['Washington DC', '', 'District de Columbia', 'États-Unis', 'US']] and seen['country'][0][0] == 'États-Unis'
        # A place name that is also the name of a keyword: asked once, then it follows
        await pg.evaluate(f"(() => {{ const m = {M}; m.state.selected.clear(); m.state.selected.add(m.state.items.find(i => i.name === 'H1.jpg').id); m.setMobileTab(true); m.renderPanel(); }})()")
        sec = '#panel section[data-title="Localisation"]'
        await pg.locator(sec + ' textarea[placeholder="Ville"]').scroll_into_view_if_needed(); await pg.click(sec + ' textarea[placeholder="Ville"]'); await pg.keyboard.type('wash')
        await pg.wait_for_selector(sec + ' .suggitem:has-text("États-Unis")'); await shot('suggest'); await pg.click(sec + ' .suggitem:has-text("États-Unis")')
        assert await pg.input_value(sec + ' textarea[placeholder="Pays"]') == 'États-Unis' and await pg.input_value(sec + ' textarea[placeholder="Code pays"]') == 'US'
        await pg.fill(sec + ' textarea[placeholder="Lieu précis"]', 'église'); await pg.click(sec + ' button[title="Appliquer la localisation"]')
        await pg.wait_for_selector('dialog.sheet[open]:has-text("Lieu « église »")'); await shot('ask'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Édifices/Église")'); await pg.wait_for_timeout(200)
        assert await cur('H1.jpg', 'tags') == ['Édifices/Église'], await cur('H1.jpg', 'tags')
        set_sub = lambda n, v: pg.evaluate("([n, v]) => { const m = __photoMeta, it = m.state.items.find(i => i.name === n); m.setEdit(it, 'place', { ...m.cur(it, 'place'), sublocation: v }); m.afterEdit([it]); }", [n, v])
        await set_sub('H20.jpg', 'Église'); assert await cur('H20.jpg', 'tags') == ['Édifices/Église', 'Divers']
        await set_sub('H2.jpg', 'Eglise'); assert await cur('H2.jpg', 'tags') == ['Édifices/Église']
        await set_sub('H2.jpg', ''); assert await cur('H2.jpg', 'tags') == [] and await pg.evaluate(f"Object.keys({M}.state.items.find(i => i.name === 'H2.jpg').edits).length") == 0
        L = f"Object.entries({M}.lib().autotags).filter(([k, e]) => !e.del).map(([k, e]) => [k, e.p])"
        assert ['lien|sublocation|eglise', 'église → Édifices/Église'] in await pg.evaluate(L)
        await pg.evaluate(f"(() => {{ const m = {M}; for (const n of ['H1.jpg', 'H20.jpg']) {{ const it = m.state.items.find(i => i.name === n); it.edits = {{}}; m.afterEdit([it]); }} m.setMobileTab(false); }})()")
        # À traiter
        await pg.click('#btn-view'); await pg.click('#btn-tools'); await pg.click('#toolsdlg [data-k=todo]'); await pg.wait_for_selector(D + ' #btn-todoall', timeout=90000); await pg.wait_for_timeout(800); await shot('box')
        G = "Object.fromEntries([...document.querySelectorAll('#tododlg .todogrp[data-k]')].map(g => [g.dataset.k + ':' + g.dataset.key, g.querySelector('.use').textContent]))"
        g = await pg.evaluate(G); print(g)
        assert g.get('date:day') == '1 photo' and any(k.startswith('near:') and v == '1 photo' for k, v in g.items()) and g.get('zone:Europe/Lisbon') == '15 photos'
        assert g.get('place:Washington DC, District de Columbia, États-Unis') == '3 photos' and any(k.startswith('place:Lisbo') and k.endswith('Portugal') and v == '15 photos' for k, v in g.items()), g
        assert await pg.evaluate(f"(() => {{ const d = document.querySelector('{D}'); return d.scrollWidth <= d.clientWidth + 1; }})()")
        # Frequent place: named once, then proposed as a usual place
        c = D + ' .corner >> nth=0'; await pg.fill(c + ' >> input[aria-label="Nom du lieu"]', 'Maison'); await pg.fill(c + ' >> textarea[aria-label="Mot-clé"]', 'Lieux/Maison'); await pg.click(c + ' >> [data-k=ok]')
        assert await pg.evaluate(f"(e => [e.r, e.tag, e.sublocation, e.city])({M}.lib().places.Maison)") == [150, 'Lieux/Maison', 'Maison', 'Washington DC']
        assert (await pg.evaluate(G)).get('habit:Maison') == '19 photos', await pg.evaluate(G)
        # One photo left out of a group, a group put aside and back
        h = D + ' .todogrp[data-k=habit]'; await pg.locator(h).scroll_into_view_if_needed(); await pg.click(h + ' .strip button >> nth=0'); assert 'Accepter (18)' in await pg.inner_text(h)
        await shot('habit'); await pg.click(h + ' .strip button >> nth=0')
        z = D + ' .todogrp[data-k=zone]'; await pg.click(z + ' [data-k=no]'); assert 'zone:Europe/Lisbon' not in await pg.evaluate(G); await pg.click(D + ' [data-k=back]'); assert 'zone:Europe/Lisbon' in await pg.evaluate(G)
        # A kind not wanted
        await pg.click(D + ' #todo-kinds [data-k=date]'); assert 'date:day' not in await pg.evaluate(G); assert await pg.evaluate(f"{M}.lib().autotags.boite.off") == ['date']
        # Rules: proposed one, one by hand
        await pg.click(D + ' [data-k=rules]'); R = '#autorulesdlg'; await pg.wait_for_selector(R + '[open]'); await shot('rules')
        assert '« Galaxy S26 »' in await pg.inner_text(R); await pg.click(R + ' [data-k=guess]'); await pg.click(R + ' [data-k=new]')
        await pg.select_option(R + ' select[aria-label="Champ"] >> nth=0', 'folder'); await pg.select_option(R + ' select[aria-label="Condition"]', 'has'); await pg.fill(R + ' .rule input >> nth=0', 'whatsapp'); await pg.press(R + ' .rule input >> nth=0', 'Enter')
        await pg.select_option(R + ' select[aria-label="Champ"] >> nth=1', 'tags'); await pg.fill(R + ' .rule input >> nth=1', 'Reçues/WhatsApp'); await shot('rule_edit'); await pg.click(R + ' [data-k=save]')
        assert len(await pg.evaluate(f"{M}.autoMem().rules")) == 2; await pg.click(R + ' .frow button:has-text("Fermer")')
        # Everything accepted
        await pg.evaluate(f"void {M}.openTodo()"); await pg.wait_for_selector(D + ' #btn-todoall', timeout=30000); g = await pg.evaluate(G); assert sum(k.startswith('rule:') for k in g) == 2, g
        await pg.click(D + ' #btn-todoall'); await pg.wait_for_timeout(300); g = await pg.evaluate(G); assert g == {}, g; await shot('done')
        l14 = [await cur('L14.jpg', f) for f in ('author', 'rights', 'offset', 'place')]; print(l14)
        assert l14[0] == ['Yann'] and l14[1].endswith('Yann') and '[' not in l14[1] and l14[2] in ('+00:00', '+01:00') and l14[3]['country'] == 'Portugal' and l14[3]['countryCode'] == 'PT'
        assert (await cur('N1.jpg', 'gps'))['lat'] == HOME[0] and (await cur('N1.jpg', 'place'))['sublocation'] == 'Maison' and await cur('N1.jpg', 'tags') == ['Lieux/Maison']
        assert await cur('H20.jpg', 'place') == {'sublocation': 'Maison', 'city': DC[0], 'state': DC[1], 'country': DC[2], 'countryCode': 'US'}
        # Trips and events
        await pg.click(D + ' [data-k=events]'); E = '#eventsdlg'; await pg.wait_for_selector(E + ' .todogrp'); await shot('events')
        t = E + ' .todogrp[data-k=trip]'; assert await pg.locator(t).count() == 1 and '15 photos' in await pg.inner_text(t); v = await pg.input_value(t + ' textarea'); print(v); assert v.startswith('Voyages/Lisbonne 20')
        e = E + ' .todogrp[data-k=event]'; assert await pg.locator(e).count() == 1 and '22 photos' in await pg.inner_text(e) and await pg.is_disabled(e + ' [data-k=ok]')
        await pg.click(e + ' .strip button >> nth=0'); await pg.check(E + ' #evt-title')
        await pg.fill(e + ' textarea', 'Fêtes/Anniversaire'); await pg.click(e + ' [data-k=ok]'); await pg.fill(t + ' textarea', 'Voyages/Lisbonne'); await pg.click(t + ' [data-k=ok]')
        assert await pg.locator(E + ' .todogrp').count() == 0
        assert await cur('E5.jpg', 'tags') == ['Fêtes/Anniversaire'] and await cur('E5.jpg', 'title') == 'Anniversaire' and 'Voyages/Lisbonne' in await cur('L3.jpg', 'tags') and await cur('E0.jpg', 'tags') == []
        await pg.click(E + ' .frow button:has-text("Fermer")')
        # The one left out is proposed; a keyword renamed in the library is followed everywhere
        await pg.evaluate(f"void {M}.openTodo()"); await pg.wait_for_selector(D + ' #btn-todoall'); assert await pg.evaluate(G) == {'event:Fêtes/Anniversaire': '1 photo'}, await pg.evaluate(G)
        await pg.click(D + ' .frow button:has-text("Fermer")')
        await pg.evaluate(f"{M}.openLibrary('tags')"); await pg.click('#libdlg button[title="Tout déplier"]')
        for a, z2 in [('Église', 'Églises'), ('Maison', 'Chez nous'), ('WhatsApp', 'WA')]:
            await pg.click(f'#libdlg .node:has(.lbl:text-is("{a}")) .more'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Renommer")'); await pg.fill('#libdlg .inline textarea', (await pg.input_value('#libdlg .inline textarea')).replace(a, z2))
            await pg.click('#libdlg .inline button:has-text("OK")'); await pg.click('dialog.sheet[open] .sheetbtn.cancel')
        r = await pg.evaluate(f"[{M}.lib().autotags['lien|sublocation|eglise'].tag, {M}.lib().places.Maison.tag, JSON.stringify({M}.autoMem().rules.map(r => r.do))]"); print(r)
        assert r[0].endswith('Églises') and r[1].endswith('Chez nous') and 'WA"' in r[2]
        # Library: known places
        await pg.evaluate(f"{M}.openLibrary('places')"); await pg.click('#known-seg [data-v=country]'); await pg.locator('#knownplaces').scroll_into_view_if_needed(); await shot('known'); assert 'Portugal' in await pg.inner_text('#knownplaces')
        await pg.click('#knownplaces li:has-text("Portugal") .more'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Retirer")'); await pg.wait_for_timeout(300); assert 'Portugal' not in await pg.inner_text('#knownplaces')
        await pg.evaluate("document.querySelector('#libdlg').close()")
        await pg.click('#btn-more'); await pg.click('#moredlg [data-act="autotags"]'); await pg.locator('#autotagdlg [data-k=links]').scroll_into_view_if_needed(); await shot('links'); assert 'Églises' in await pg.inner_text('#autotagdlg [data-k=links]')
        await pg.click('#autotagdlg [data-k=links] .xrow [data-k=droplink]'); assert not await pg.evaluate(f"{M}.autoMem().links.size")
        await pg.evaluate("document.querySelector('#autotagdlg').close()")
        # Told when the app opens
        await pg.evaluate(f"{M}.todoTell(true)"); await pg.wait_for_selector('.toast:has-text("à compléter") .tact')
        assert not errs, errs
        await b.close(); print('t_todo OK')
asyncio.run(main())
