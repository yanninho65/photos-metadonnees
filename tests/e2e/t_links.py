"""Known places and keywords compared (« Lieux et mots-clés »): same name, near name, always together, a whole field under one keyword;
accept, choose, ignore, added to the photos. Then the save told to the app (notification of AnalysisService.kt), stopped, gone on with.
Usage: python3 tests/e2e/t_links.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
P = [] # (sublocation, city, state, country, tags)
for i in range(6): P.append(('Église Saint-Martin', 'Colmar', 'Alsace', 'France', []))
P += [('Église', 'Colmar', 'Alsace', 'France', ['Édifices/Église']), ("Rue de l'Église", 'Colmar', 'Alsace', 'France', []), ('Musées', 'Rome', 'Latium', 'Italie', ['Sorties/Musée', 'Édifices/Musée'])]
for i in range(6): P.append(('Hoya', 'Rome', 'Latium', 'Italie', ['Famille/École', 'Divers']))
P += [('', 'Berne', '', c, [f'Lieux/Pays/{c}']) for c in ('France', 'Italie', 'Suisse', 'Espagne', 'Portugal')] + [('', 'Tokyo', '', 'Japon', ['Régions/Alsace', 'Divers'])] + [('', '', '', '', ['Divers'])] * 9
rows = []
for i, (sub, city, st, co, tags) in enumerate(P):
    m = {'ExifIFD:DateTimeOriginal': f'2026:0{i % 9 + 1}:1{i % 7} 10:00:00', 'XMP-digiKam:TagsList': tags}
    for k, v in (('XMP-iptcCore:Location', sub), ('XMP-photoshop:City', city), ('XMP-photoshop:State', st), ('XMP-photoshop:Country', co)):
        if v: m[k] = v
    rows.append([i + 1, f'mock:DCIM/P{i}.jpg', 'DCIM/', f'P{i}.jpg', 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i + 1, m])
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': len(rows)}) + ';'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await auto_ask(pg)
        await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {len(rows)}')
        S = "(() => { const s = __photoMeta.linkScan(); return { starts: s.starts.map(x => [x.f, x.p, x.n]), list: Object.fromEntries(s.list.map(e => [e.f + ':' + e.v, [e.how, ...e.tags]])) }; })()"
        s = await pg.evaluate(S); print(json.dumps(s, ensure_ascii=False))
        assert s['starts'] == [['country', 'Lieux/Pays', 5]]
        assert s['list'] == {'sublocation:Église': ['same', 'Édifices/Église'], 'sublocation:Église Saint-Martin': ['near', 'Édifices/Église'], 'sublocation:Musées': ['same', 'Édifices/Musée', 'Sorties/Musée'], 'sublocation:Hoya': ['often', 'Famille/École'], 'state:Alsace': ['same', 'Régions/Alsace']}, s['list']
        await pg.evaluate("__photoMeta.openLinks()"); D = '#linksdlg'; await pg.wait_for_selector(D + '[open]'); await pg.wait_for_timeout(200); await pg.screenshot(path='tests/output/links.png')
        assert await pg.evaluate(f"(() => {{ const d = document.querySelector('{D}'); return d.scrollWidth <= d.clientWidth + 1; }})()")
        row = lambda k: f'{D} .todogrp[data-key="{k}"]'
        await pg.click(D + ' [data-k=start]'); assert await pg.evaluate("__photoMeta.lib().autotags.country.p") == 'Lieux/Pays'
        await pg.select_option(row('sublocation|musees') + ' select', 'Sorties/Musée'); await pg.click(row('sublocation|musees') + ' [data-k=ok]')
        await pg.click(row('sublocation|hoya') + ' [data-k=no]')
        await pg.click(row('sublocation|eglise saint-martin') + ' [data-k=ok]')
        await pg.click(D + ' [data-all=same]'); await pg.click('dialog.sheet[open] .sheetbtn:has-text("Associer")'); await pg.wait_for_timeout(200)
        assert (await pg.evaluate(S)) == {'starts': [], 'list': {}}, await pg.evaluate(S)
        await pg.screenshot(path='tests/output/links_late.png'); await pg.click(D + ' [data-k=late]')
        r = await pg.evaluate("__photoMeta.state.items.map(i => __photoMeta.cur(i, 'tags'))"); assert r[0] == ['Édifices/Église', 'Régions/Alsace'] and r[7] == ['Régions/Alsace'] and r[8] == ['Sorties/Musée', 'Édifices/Musée'] and 'Famille/École' in r[9], r
        await pg.click(D + ' .frow button:has-text("Fermer")')
        # Typing a near name asks too
        assert await pg.evaluate("__photoMeta.linkFind('sublocation', 'Vieille église du village').tags") == ['Édifices/Église']
        # The save is told to the app
        await pg.evaluate("""async () => { const d = new Uint8Array(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer()); for (const it of __photoMeta.state.items) __mockFs.set('DCIM/' + it.name, { data: d.slice(), mtime: 1766000000000 }); }""")
        n = await pg.evaluate("__photoMeta.state.items.filter(i => Object.keys(i.edits).length).length"); assert n == 8, n
        await pg.evaluate("""async () => { const s = __photoMeta.saveAll(), dirty = () => __photoMeta.state.items.filter(i => Object.keys(i.edits).length).length, n = dirty(), t = setInterval(() => { if (dirty() < n) { clearInterval(t); __photoMetaJob('stop'); } }, 2); await s; clearInterval(t); }""")
        j = await pg.evaluate("__mockJobs.filter(j => j.kind === 'saves')"); left = await pg.evaluate("__photoMeta.state.items.filter(i => Object.keys(i.edits).length).length"); print(j[0], j[-1], left)
        assert j[0]['total'] == n and j[-1]['state'] == 'end' and 0 < left < n and j[-1]['done'] == n - left and not await pg.evaluate("__photoMeta.state.saving")
        await pg.evaluate("window.__mockJobs = []; __photoMeta.saveAll()"); await pg.wait_for_function("__photoMeta.state.items.every(i => !Object.keys(i.edits).length) && !__photoMeta.state.saving", timeout=90000)
        await pg.wait_for_timeout(300); j = await pg.evaluate("__mockJobs.filter(j => j.kind === 'saves')"); assert not j or j[-1]['done'] == j[-1]['total'] and j[-1]['state'] == 'end', j
        assert not errs, errs
        await b.close(); print('t_links OK')
asyncio.run(main())
