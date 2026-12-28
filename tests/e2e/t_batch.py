"""Batch editing: select three photos with the thumbnail check boxes, then set author + copyright,
add a keyword, set the time only (keep each photo's day), shift by +1 h, set a time zone; save and
read the files back with ExifTool."""
import asyncio, json, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg']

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
            try { await root.removeEntry('batch', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('batch', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            window.__dir = d; await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('3 photos')", timeout=90000)

        # Select with the round check boxes (no Ctrl key)
        for i in range(3):
            await pg.hover(f'.card >> nth={i}')
            await pg.click(f'.card >> nth={i} >> .chk')
        assert await pg.evaluate('__photoMeta.state.selected.size') == 3
        assert 'Modification groupée' in await pg.inner_text('#panel')

        # Author + copyright
        await pg.fill(f'{sec("Auteur et droits")} textarea >> nth=0', 'Yann Blanché; Marine')
        await pg.press(f'{sec("Auteur et droits")} textarea >> nth=0', 'Tab')
        await pg.click(f'{sec("Auteur et droits")} button:has-text("© année + auteur")')
        # Keyword
        await pg.fill(f'{sec("Mots-clés")} input', 'Événements/Noël')
        await pg.press(f'{sec("Mots-clés")} input', 'Enter')
        # Rating: 4 stars for all
        await pg.click(f'{sec("Titre et légende")} button.star >> nth=3')
        assert await pg.evaluate("__photoMeta.state.items.every(i => i.edits.rating === 4)")
        # Same time for all, keep each day (IMG_0002 has no date -> skipped)
        await pg.eval_on_selector(f'{sec("Date et heure de prise de vue")} input[type=datetime-local]', "e => { e.value = '2000-01-01T08:15:00'; }")
        await pg.select_option(f'{sec("Date et heure de prise de vue")} select >> nth=0', 'time')
        await pg.click(f'{sec("Date et heure de prise de vue")} button:has-text("Appliquer à toutes")')
        # Shift +1 h
        await pg.fill(f'{sec("Date et heure de prise de vue")} input.n >> nth=1', '1')
        await pg.click(f'{sec("Date et heure de prise de vue")} button:has-text("Décaler")')
        # Time zone, keep local time
        await pg.select_option(f'{sec("Fuseau horaire")} select >> nth=0', 'America/New_York')
        await pg.click(f'{sec("Fuseau horaire")} button:has-text("Appliquer le fuseau")')
        await pg.screenshot(path='tests/output/batch_panel.png', full_page=True)

        edits = await pg.evaluate("Object.fromEntries(__photoMeta.state.items.map(i => [i.name, i.edits]))")
        print(json.dumps(edits, ensure_ascii=False, indent=1))
        await pg.click('#btn-save')
        await pg.wait_for_function("!__photoMeta.state.saving && document.querySelector('#status').textContent.includes('3 photos')", timeout=120000)

        raw = await pg.evaluate("""async () => {
            const files = [];
            for await (const [n, h] of window.__dir.entries()) if (h.kind === 'file')
              files.push({ key: n, ext: n.split('.').pop().toLowerCase(), file: await h.getFile() });
            const res = await __photoMeta.et().call({ type: 'read', files });
            return Object.fromEntries(res.map(r => { const m = r.meta || {}; delete m['IFD1:ThumbnailImage']; return [r.key, m]; })); }""")
        for n in NAMES:
            m = raw[n]
            assert m['XMP-dc:Creator'] == ['Yann Blanché', 'Marine'], m
            assert m['IFD0:Artist'] == 'Yann Blanché; Marine'
            assert m['IFD0:XPAuthor'] == 'Yann Blanché; Marine'
            assert 'Événements/Noël' in m['XMP-digiKam:TagsList'], m
            assert 'Noël' in m['XMP-dc:Subject'] and 'Événements/Noël' not in m['XMP-dc:Subject']
            assert 'Événements|Noël' in m['XMP-lr:HierarchicalSubject']
            assert 'XMP-microsoft:LastKeywordXMP' not in m
            assert m['XMP-xmp:Rating'] == 4 and m['XMP-microsoft:RatingPercent'] == 75 and m['IFD0:Rating'] == 4, m
        assert 'Noël' in [raw['PHOTO_0003.jpg']['IPTC:Keywords']] or 'Noël' in raw['PHOTO_0003.jpg']['IPTC:Keywords']
        for n in ['IMG_0001.heic', 'PHOTO_0003.jpg']:
            m = raw[n]
            assert m['ExifIFD:DateTimeOriginal'] == '2026:12:01 09:15:00', m['ExifIFD:DateTimeOriginal']
            assert m['ExifIFD:OffsetTimeOriginal'] == '-05:00'
            assert m['XMP-dc:Rights'] == '© 2026 Yann Blanché, Marine', m.get('XMP-dc:Rights')
        assert 'ExifIFD:DateTimeOriginal' not in raw['IMG_0002.heic']
        assert raw['IMG_0002.heic']['XMP-dc:Rights'].startswith('© ')   # year of today (no shooting date)
        assert raw['PHOTO_0003.jpg']['IPTC:By-line'] == ['Yann Blanché', 'Marine']
        assert raw['PHOTO_0003.jpg']['IPTC:CopyrightNotice'] == '© 2026 Yann Blanché, Marine'
        # Read back by the app itself
        meta = await pg.evaluate("Object.fromEntries(__photoMeta.state.items.map(i => [i.name, i.meta.author]))")
        assert all(v == ['Yann Blanché', 'Marine'] for v in meta.values()), meta
        print('toasts:', await pg.eval_on_selector_all('.toast', 'els => els.map(e => e.textContent)'))
        assert not logs, logs
        print('OK batch')
        await b.close()
asyncio.run(main())
