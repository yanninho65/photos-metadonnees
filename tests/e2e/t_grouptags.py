"""Grouping by keyword limited to chosen branches of the keyword tree (any level): groups labelled from the
branch down, "Sans mot-clé dans …" group, parent keyword left out when a more precise one is there, remembered,
in the bar summary and in saved filters."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg', 'PXL_0007.MP.jpg']

async def heads(pg):
    return await pg.eval_on_selector_all('#grid .ghead', "es => es.map(e => e.querySelector('.gt').textContent + '=' + e.querySelector('.gn').textContent)")

async def node(pg, path):
    return pg.locator(f'#facet-grouptags label.lbl[title="{path}"] input')

async def twist(pg, path):
    await pg.locator(f'#facet-grouptags .node:has(label.lbl[title="{path}"]) button.tw').click()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 1000})
        logs = []
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("localStorage.removeItem('pm.group'); localStorage.removeItem('pm.groupTags'); localStorage.removeItem('pm.groupTreeOpen')")
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('gt', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('gt', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('4 photos')", timeout=90000)
        await pg.evaluate("""() => { const M = __photoMeta, by = n => M.state.items.find(i => i.name === n);
            const a = by('IMG_0001.heic'), b = by('IMG_0002.heic'), c = by('PHOTO_0003.jpg'), d = by('PXL_0007.MP.jpg');
            M.setEdit(a, 'tags', ['Ville/Paris', 'Lieux/France/Paris', 'Lieux/France', 'Famille']);
            M.setEdit(b, 'tags', ['Ville/Londres', 'Lieux/Royaume-Uni/Londres']);
            M.setEdit(c, 'tags', ['Ville', 'Famille']);
            M.setEdit(d, 'tags', ['Personnes/Céleste']);
            M.afterEdit([a, b, c, d]); }""")

        await pg.click('#btn-group')
        await pg.locator('#groupdlg #facet-group .fchip').filter(has=pg.locator('span:text-is("Mot-clé")')).click()
        await pg.wait_for_selector('#facet-grouptags')
        txt = await pg.inner_text('#facet-grouptags')
        print('tree:', txt.replace('\n', ' | '))
        assert 'Tous les mots-clés' in txt and 'Ville' in txt and 'Lieux' in txt and 'Personnes' not in txt, txt
        # nothing chosen: every keyword
        assert (await heads(pg))[-1] == 'Sans mot-clé=1', await heads(pg)

        # one branch: Ville → Londres, Paris, Ville itself counts as no city
        await twist(pg, 'Ville')
        await (await node(pg, 'Ville')).click()
        h1 = await heads(pg); print('Ville:', h1)
        assert h1 == ['Londres=1', 'Paris=1', 'Sans mot-clé dans Ville=2'], h1
        # a branch two levels down: Lieux/France (Lieux checked → children covered)
        await twist(pg, 'Lieux')
        await (await node(pg, 'Ville')).click()  # off
        await (await node(pg, 'Lieux/France')).click()
        h2 = await heads(pg); print('Lieux/France:', h2)
        assert h2 == ['Paris=1', 'Sans mot-clé dans Lieux › France=3'], h2
        # two branches: labels keep the branch name
        await (await node(pg, 'Ville')).click()
        h3 = await heads(pg); print('two:', h3)
        assert h3 == ['France › Paris=1', 'Ville › Londres=1', 'Ville › Paris=1', 'Sans mot-clé dans Lieux › France, Ville=2'], h3
        # parent chosen: child covered (checked, disabled) and dropped from the choice; Lieux/France parent of
        # Lieux/France/Paris on photo A is left out
        await (await node(pg, 'Lieux')).click()
        assert await pg.evaluate("__photoMeta.facet.tagRoots") == ['Lieux', 'Ville']
        await twist(pg, 'Lieux/France')
        child = await node(pg, 'Lieux/France')
        assert await child.is_checked() and await child.is_disabled()
        h4 = await heads(pg); print('Lieux+Ville:', h4)
        assert h4 == ['Lieux › France › Paris=1', 'Lieux › Royaume-Uni › Londres=1', 'Ville › Londres=1', 'Ville › Paris=1', 'Sans mot-clé dans Lieux, Ville=2'], h4
        # search in the tree
        await pg.fill('#facet-grouptags input[type=search]', 'londres')
        t = await pg.inner_text('#facet-grouptags .grouptree')
        assert 'Londres' in t and 'France' not in t, t
        await pg.click('#groupdlg .frow button:has-text("Fermer")')
        bar = await pg.inner_text('#facetbar')
        print('bar:', bar)
        assert 'Regroupées par mot-clé (Lieux, Ville)' in bar, bar
        assert await pg.evaluate("localStorage.getItem('pm.groupTags')") == '["Lieux","Ville"]'

        # saved filter keeps the branches; "Tous les mots-clés" clears them; applying the saved filter restores them
        await pg.evaluate("__photoMeta.saveFilter('Villes')")
        await pg.click('#btn-group')
        await pg.locator('#facet-grouptags .fchip').click()
        assert (await heads(pg))[-1] == 'Sans mot-clé=1', await heads(pg)
        await pg.click('#groupdlg .frow button:has-text("Fermer")')
        await pg.evaluate("__photoMeta.applySavedFilter('Villes')")
        assert (await heads(pg))[-1] == 'Sans mot-clé dans Lieux, Ville=2', await heads(pg)
        # a keyword without sub-keywords chosen: its own group
        await pg.evaluate("__photoMeta.setFacet({ tagRoots: ['Famille'] })")
        assert await heads(pg) == ['Famille=2', 'Sans mot-clé dans Famille=2'], await heads(pg)
        # phone-size sheet
        await pg.set_viewport_size({'width': 400, 'height': 800})
        await pg.click('#btn-group'); await pg.wait_for_selector('#facet-grouptags')
        await pg.screenshot(path='tests/output/grouptags_phone.png')
        await pg.click('#groupdlg .frow button:has-text("Fermer")')
        # clearing everything clears the branches
        await pg.click('#facetbar button[title="Retirer les filtres et les groupes"]')
        assert await pg.evaluate("localStorage.getItem('pm.groupTags')") == '[]'
        assert not logs, logs
        print('OK')
        await b.close()

asyncio.run(main())
