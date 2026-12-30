"""Pending changes list (open, undo one keyword, undo one field for one photo, undo a whole kind of change)
and the time zone proposed from the GPS position and the shooting date."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'PHOTO_0003.jpg']

def sec(title):
    return f'#panel section:has(h3:text-is("{title}"))'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 1000})
        logs = []
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('pend', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('pend', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            window.__dir = d; await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('2 photos')", timeout=90000)
        # Known dates: one in July (summer) and one in December (winter), GPS in Paris for both
        await pg.evaluate("""() => { const by = n => __photoMeta.state.items.find(i => i.name === n); const a = by('IMG_0001.heic'), b = by('PHOTO_0003.jpg');
            __photoMeta.setEdit(a, 'date', '2026:07:14 10:00:00'); __photoMeta.setEdit(b, 'date', '2026:12:01 10:00:00');
            for (const it of [a, b]) __photoMeta.setEdit(it, 'gps', { lat: 48.8566, lon: 2.3522, alt: null }); }""")
        await pg.keyboard.press('Control+a')
        await pg.wait_for_selector(f'{sec("Fuseau horaire")} .tzsugg .tzline', timeout=60000)
        sugg = await pg.inner_text(f'{sec("Fuseau horaire")} .tzsugg')
        print('suggestion:', sugg.replace('\n', ' | '))
        assert 'Paris' in sugg and 'UTC+2 (heure d\'été)' in sugg and 'UTC+1 (heure d\'hiver)' in sugg, sugg
        assert await pg.eval_on_selector(f'{sec("Fuseau horaire")} select >> nth=0', 'e => e.value') == 'Europe/Paris'
        prev = await pg.inner_text(f'{sec("Fuseau horaire")} .tzprev')
        print('preview:', prev)
        await pg.click(f'{sec("Fuseau horaire")} .tzsugg button')
        offs = await pg.evaluate("__photoMeta.state.items.slice().sort((x, y) => x.name.localeCompare(y.name)).map(i => i.edits.offset || i.meta.offset)")
        print('offsets:', offs)
        assert offs == ['+02:00', '+01:00'], offs
        assert 'déjà enregistré' in await pg.inner_text(f'{sec("Fuseau horaire")} .tzsugg')
        label = await pg.eval_on_selector(f'{sec("Fuseau horaire")} select >> nth=0', 'e => e.selectedOptions[0].textContent')
        print('label:', label)
        assert 'UTC+1 en hiver, UTC+2 en été' in label

        # Two keywords and a title on both photos
        for k in ['Lieux/Paris', 'Famille']:
            await pg.fill(f'{sec("Mots-clés")} textarea', k)
            await pg.press(f'{sec("Mots-clés")} textarea', 'Enter')
        await pg.fill(f'{sec("Titre et légende")} textarea >> nth=0', 'Vacances')
        await pg.press(f'{sec("Titre et légende")} textarea >> nth=0', 'Tab')

        await pg.click('#btn-pending')
        await pg.wait_for_selector('#pendlg[open]')
        txt = await pg.inner_text('#pendlg')
        print('by photo:', txt[:400].replace('\n', ' | '))
        assert '+ Lieux/Paris' in txt and '« Vacances »' in txt and 'UTC+2' in txt
        # Undo the keyword "Famille" on the first photo only
        await pg.click('#pendlg .card2 >> nth=0 >> li:has(.padd:text-is("+ Famille")) button.more')
        tags = await pg.evaluate("__photoMeta.state.items.slice().sort((x, y) => x.name.localeCompare(y.name)).map(i => i.edits.tags || null)")
        print('tags:', tags)
        assert 'Famille' not in tags[0] and 'Famille' in tags[1]
        # Pages and fold button stay in sight at the bottom; a group folds by its arrow, all of them by the button
        await pg.set_viewport_size({'width': 412, 'height': 480}); await pg.evaluate("document.querySelector('#pendlg').scrollTop = 0")
        assert await pg.evaluate("(() => { const d = document.querySelector('#pendlg'), r = d.querySelector('.pages').getBoundingClientRect(); return d.scrollHeight > d.clientHeight && r.bottom < innerHeight && r.top > 0; })()")
        await pg.screenshot(path='tests/output/pending_phone.png')
        n = await pg.locator('#pendlg .card2').count(); await pg.click('#pendlg .pfold >> nth=0'); assert await pg.locator('#pendlg .card2.closed').count() == 1
        await pg.click('#pendlg .pages .gfold'); assert await pg.locator('#pendlg .card2.closed').count() == 0, 'something folded: unfold all'
        await pg.click('#pendlg .pages .gfold'); assert await pg.locator('#pendlg .card2.closed').count() == n and await pg.locator('#pendlg li').count() == 0
        await pg.screenshot(path='tests/output/pending_folded.png'); await pg.click('#pendlg .pages .gfold'); await pg.set_viewport_size({'width': 1280, 'height': 720})
        # By kind of change: undo the title for both
        await pg.click('#pendlg .seg button:has-text("Par type")')
        await pg.click('#pendlg .card2:has(b:has-text("Titre ·")) button:has-text("Annuler pour les 2")')
        assert await pg.evaluate("__photoMeta.state.items.every(i => !('title' in i.edits))")
        # Undo the GPS position of the second photo only
        await pg.click('#pendlg .card2:has(b:has-text("Coordonnées GPS ·")) li:has(button.pname:text-is("PHOTO_0003.jpg")) button.more')
        gps = await pg.evaluate("__photoMeta.state.items.slice().sort((x, y) => x.name.localeCompare(y.name)).map(i => 'gps' in i.edits)")
        assert gps == [True, False], gps
        await pg.screenshot(path='tests/output/pending.png')
        btn = await pg.inner_text('#btn-pending')
        print('button:', btn)
        # Save from the list
        await pg.click('#pendlg button.save')
        await pg.wait_for_function("!__photoMeta.state.saving && !document.body.classList.contains('dirty')", timeout=90000)
        assert not await pg.query_selector('#pendlg')
        metas = await pg.evaluate("__photoMeta.state.items.slice().sort((x, y) => x.name.localeCompare(y.name)).map(i => [i.meta.offset, i.meta.tags, i.meta.title, !!i.meta.gps])")
        print('saved:', metas)
        assert metas[0][0] == '+02:00' and metas[0][1] == ['Lieux/Paris'] and sorted(metas[1][1]) == ['Famille', 'Lieux/Paris'] and metas[0][2] == '' and metas[0][3] and not metas[1][3]
        print('errors:', logs)
        assert not logs
        print('OK t_pending')
        await b.close()
asyncio.run(main())
