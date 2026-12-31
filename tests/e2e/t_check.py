"""« Vérifier »: every kind of problem found on prepared files (needs perl for ExifTool), corrected, saved and gone after
re-reading; ignore / show again; nothing reported on files written by the page itself; phone layout."""
import asyncio, base64, json, shutil, subprocess, sys, tempfile
from pathlib import Path
from PIL import Image
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
ROOT = Path(__file__).resolve().parents[2]
ET = ROOT / f".cache/exiftool-{json.loads((ROOT / 'package.json').read_text())['config']['exiftool']}/exiftool"
T = Path(tempfile.mkdtemp())

def make(name, *args, date='2026:05:03 10:20:00', off='-04:00', color=(120, 160, 200)):
    p = T / name
    Image.new('RGB', (400, 300), color).save(p, format='JPEG')
    a = [f'-EXIF:DateTimeOriginal={date}', '-EXIF:Model=Galaxy S26', '-EXIF:Make=samsung'] + ([f'-EXIF:OffsetTimeOriginal={off}'] if off else [])
    subprocess.run(['perl', str(ET), '-q', '-m', '-n', '-overwrite_original', *a, *args, str(p)], check=True)
    return p
def gps(la, lo): return [f'-GPSLatitude={abs(la)}', f'-GPSLatitudeRef={"S" if la < 0 else "N"}', f'-GPSLongitude={abs(lo)}', f'-GPSLongitudeRef={"W" if lo < 0 else "E"}']

make('ok.jpg', '-XMP-dc:Title=Été', '-IPTC:ObjectName=Été', '-XMP-digiKam:TagsList=Lieux/Paris', '-XMP-lr:HierarchicalSubject=Lieux|Paris', '-XMP-dc:Subject=Paris', '-XMP-dc:Subject=Lieux', '-IPTC:Keywords=Paris', '-EXIF:ImageDescription=SAMSUNG', '-XMP-dc:Description=Belle vue')
make('conf_date.jpg', '-XMP-exif:DateTimeOriginal=2020:01:01 10:00:00-04:00')
make('same_instant.jpg', '-XMP-exif:DateTimeOriginal=2026:05:03 14:20:00Z')
make('conf_zone.jpg', '-XMP-exif:DateTimeOriginal=2026:05:03 10:20:00+02:00')
make('conf_tags.jpg', '-XMP-digiKam:TagsList=Lieux/Paris', '-XMP-dc:Subject=Paris', '-IPTC:Keywords=Rome')
make('conf_title.jpg', '-XMP-dc:Title=Bon titre', '-IPTC:ObjectName=Vieux titre')
make('conf_author.jpg', '-XMP-dc:Creator=Yann', '-EXIF:Artist=Marine')
make('IMG_20260503_102000.jpg', date='2062:01:01 00:00:00')
# Two IFD0 entries swapped: badly sorted but readable; size repeated in IFD0 (not allowed in a JPEG): dropped by the repair, not a loss
b = bytearray(make('order.jpg', '-IFD0:ImageWidth=400', '-IFD0:ImageHeight=300').read_bytes()); i = b.find(b'Exif\0\0') + 6; o = i + int.from_bytes(b[i + 4:i + 8], 'little' if b[i] == 0x49 else 'big') + 2
b[o:o + 12], b[o + 12:o + 24] = b[o + 12:o + 24], b[o:o + 12]; (T / 'order.jpg').write_bytes(b)
# Sizes put in ExifIFD by mistake: same thing
make('wrongifd.jpg', '-ExifIFD:ImageWidth=400', '-ExifIFD:ImageHeight=300')
# Samsung HEIC motion photo saved by ExifTool alone: the address of its video is the old one
shutil.copy(ROOT / 'tests/fixtures/MOTION_0008.heic', T / 'moved.heic')
subprocess.run(['perl', str(ET), '-q', '-m', '-overwrite_original', '-XMP-dc:Description=' + 'x' * 3000, str(T / 'moved.heic')], check=True)
# EXIF header written three times by another program: invisible to the Gallery and to ExifTool
b = make('head.jpg').read_bytes(); i = b.find(b'Exif\0\0'); (T / 'head.jpg').write_bytes(b[:i - 2] + (int.from_bytes(b[i - 2:i], 'big') + 12).to_bytes(2, 'big') + b'Exif\0\0' * 2 + b[i:])
make('oldver.jpg', '-EXIF:ExifVersion=0220', '-EXIF:LensModel=X')
make('gps0.jpg', *gps(0, 0))
def spot(name, la, lo, city, state, country, cc): make(name, *gps(la, lo), f'-XMP-photoshop:City={city}', f'-XMP-photoshop:State={state}', f'-XMP-photoshop:Country={country}', f'-XMP-iptcCore:CountryCode={cc}', f'-EXIF:Model={name}', off=None, date='2026:08:01 10:00:00')
spot('w_ok.jpg', 47.218, -1.553, 'Nantes', 'Pays de la Loire', 'France', 'FR'); spot('w_bzh.jpg', 48.39, -4.48, 'Brest', 'Bretagne', 'France', 'FR'); spot('w_mq.jpg', 14.604, -61.07, 'Fort-de-France', 'Martinique', 'France', 'FR')
spot('w_village.jpg', 47.30, -1.75, 'Beaulieu', 'Loire inférieure', 'France', 'FR'); spot('w_border.jpg', 48.573, 7.80, 'Kehl', 'Baden-Württemberg', 'Allemagne', 'DE'); spot('w_us.jpg', 38.90, -77.04, 'Washington', 'District of Columbia', 'États-Unis', 'US')
spot('w_dep.jpg', 47.218, -1.553, 'Nantes', 'Loire-Atlantique', 'France', 'FR'); spot('w_reg.jpg', 48.39, -4.48, 'Brest', 'Normandie', 'France', 'FR'); spot('w_city.jpg', 43.70, 7.26, 'Lyon', "Provence-Alpes-Côte d'Azur", 'France', 'FR'); spot('w_land.jpg', 38.72, -9.14, 'Lisbonne', 'Lisbon', 'Espagne', 'ES')
make('zone.jpg', *gps(48.8566, 2.3522), date='2026:07:14 10:00:00')
for i, (la, lo) in enumerate([(38.9, -77.0), (-33.4, -70.6), (38.91, -77.01)]): make(f'far{i}.jpg', *gps(la, lo), date=f'2026:06:01 10:0{i}:00')
for i, t in enumerate(['Vacances', 'Vacances', 'vacances']): make(f'tag{i}.jpg', f'-XMP-digiKam:TagsList={t}')
make('face.jpg', '-XMP-mwg-rs:RegionInfo={AppliedToDimensions={W=400,H=300,Unit=pixel},RegionList=[{Area={X=0.5,Y=0.5,W=0.2,H=0.3,Unit=normalized},Name=Jean Dupont,Type=Face}]}')
make('chars.jpg', '-XMP-dc:Title=' + 'Été à la plage'.encode().decode('cp1252'))
make('latin.jpg', '-charset', 'exif=latin', '-EXIF:ImageDescription=Été à la forêt')
make('lost.jpg', '-XMP-dc:Title=For?t et mus?e')
make('unknown.jpg', '-XMP-dc:Title=Zg?rp')
make('digest.jpg', '-IPTC:ObjectName=A', '-Photoshop:IPTCDigest=00000000000000000000000000000000')
make('wrong.jpg').rename(T / 'wrong.png')
b = bytearray(make('damaged.jpg').read_bytes()); i = b.find(b'Exif\0\0') + 6
en = 'little' if b[i:i+2] == b'II' else 'big'; f = i + int.from_bytes(b[i+4:i+8], en)
for k in range(int.from_bytes(b[f:f+2], en)):
    e = f + 2 + 12 * k
    if int.from_bytes(b[e:e+2], en) == 0x0110: b[e+8:e+12] = (9000000).to_bytes(4, en)
(T / 'damaged.jpg').write_bytes(b)
p = make('cut.jpg'); d = p.read_bytes(); p.write_bytes(d[:-200])
FILES = {q.name: base64.b64encode(q.read_bytes()).decode() for q in T.iterdir()}

LOAD = """async (files) => { const root = await navigator.storage.getDirectory(); try { await root.removeEntry('chk', { recursive: true }); } catch {}
  const d = await root.getDirectoryHandle('chk', { create: true });
  for (const [n, b] of Object.entries(files)) { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(Uint8Array.from(atob(b), c => c.charCodeAt(0))); await w.close(); }
  window.__dir = d; await __photoMeta.loadFolder(d); }"""
PROBS = "() => Object.fromEntries(__photoMeta.findProblems(__photoMeta.state.items).groups.map(g => [g.k, g.list.map(e => e.it.name).sort()]))"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 950})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda x: asyncio.create_task(x.accept()))
        await auto_ask(pg)
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(LOAD, FILES)
        async def open_():
            await pg.click('#btn-view'); await pg.click('#btn-tools'); await pg.click('#toolsdlg [data-k="check"]'); await pg.wait_for_selector('#checkdlg[open]')
            await pg.wait_for_function("!document.querySelector('#checkdlg .sheethead').textContent.includes('Vérification')")
            await pg.wait_for_timeout(300)
        await open_()
        await pg.wait_for_selector('#checkdlg [data-k="zone"]', timeout=60000)
        await pg.click('#btn-ckfiles'); await pg.wait_for_function("!document.querySelector('#ckrun') && !document.querySelector('#btn-ckfiles')", timeout=120000)
        got = await pg.evaluate(PROBS); print(json.dumps(got, indent=1))
        assert got == {'cut': ['cut.jpg'], 'head': ['head.jpg'], 'exif': ['damaged.jpg'], 'order': ['order.jpg', 'wrongifd.jpg'], 'video': ['moved.heic'], 'ext': ['wrong.png'], 'gps0': ['gps0.jpg'], 'c-date': ['conf_date.jpg'], 'c-offset': ['conf_zone.jpg'],
            'c-tags': ['conf_tags.jpg'], 'c-title': ['conf_title.jpg'], 'c-author': ['conf_author.jpg'], 'date': ['IMG_20260503_102000.jpg'], 'zone': ['zone.jpg'],
            'far': ['far1.jpg'], 'where': ['w_city.jpg', 'w_dep.jpg', 'w_land.jpg', 'w_reg.jpg'], 'tags': ['tag2.jpg'], 'people': ['face.jpg'], 'chars': ['chars.jpg', 'lost.jpg', 'unknown.jpg'], 'enc': ['latin.jpg'], 'digest': ['digest.jpg']}, got
        await pg.evaluate("document.querySelector('#checkdlg').scrollTop = 0"); await pg.screenshot(path='tests/output/check_desktop.png')
        # Every problem is explained and has a correction or a shortcut
        assert await pg.evaluate("[...document.querySelectorAll('#checkdlg .fsec')].every(s => s.querySelector('.ckinfo p:nth-child(3)') && [...s.querySelectorAll('ul.flat > li')].every(l => l.querySelectorAll('.ckfix button, .ckedit input').length >= 2))")
        print(await pg.inner_text('#checkdlg [data-k="where"] ul')); await pg.evaluate("document.querySelector('#checkdlg [data-k=where]').scrollIntoView()"); await pg.screenshot(path='tests/output/check_where.png')
        await pg.click('#btn-ckminor'); assert 'required' in await pg.evaluate(PROBS)
        vt = await pg.inner_text('#checkdlg [data-k="version"]'); print(vt); assert 'oldver.jpg' in vt and "LensModel (modèle de l'objectif) : existe depuis EXIF 2.3" in vt
        await pg.evaluate("document.querySelector('#checkdlg [data-k=version]').scrollIntoView()"); await pg.screenshot(path='tests/output/check_version.png')
        await pg.click('#checkdlg [data-k="version"] .ckfix button[data-k="fix"]'); assert 'version' not in await pg.evaluate(PROBS)
        await pg.click('#checkdlg [data-k="required"] button[data-all="fix"]'); assert 'required' not in await pg.evaluate(PROBS)
        await pg.click('#checkdlg [data-k="c-title"] button[data-k="edit"]'); await pg.wait_for_selector('#editdlg[open]'); await pg.keyboard.press('Escape')
        # Ignore, then show again
        await pg.click('#checkdlg [data-k="gps0"] button[title="Ignorer"]')
        assert 'gps0' not in await pg.evaluate(PROBS)
        await pg.click('#checkdlg button:has-text("Réafficher")')
        assert 'gps0' in await pg.evaluate(PROBS)
        # Corrections
        async def fix(k, c): await pg.click(f'#checkdlg [data-k="{k}"] .ckfix button[data-k="{c}"]')
        await pg.fill('#checkdlg [data-k="chars"] li:has-text("unknown.jpg") .ckedit input', 'Zgârp'); await pg.keyboard.press('Enter')
        await fix('chars', 'guess'); await fix('enc', 'fix'); await fix('digest', 'fix')
        await pg.click('#checkdlg [data-k="where"] button[data-all="fix"]')
        pl = await pg.evaluate("Object.fromEntries(__photoMeta.state.items.filter(i => i.edits.place).map(i => [i.name, Object.values(i.edits.place).slice(1).join('|')]))"); print(pl)
        assert pl == {'w_dep.jpg': 'Nantes|Pays de la Loire|France|FR', 'w_reg.jpg': 'Brest|Bretagne|France|FR', 'w_city.jpg': pl['w_city.jpg'], 'w_land.jpg': 'Lisbonne|Lisbon|Portugal|PT'} and 'Lyon' not in pl['w_city.jpg'], pl
        for k, c in [('head', 'fix'), ('exif', 'fix'), ('order', 'fix'), ('order', 'fix'), ('video', 'fix'), ('ext', 'fix'), ('gps0', 'fix'), ('c-date', 'keep'), ('c-offset', 'keep'), ('c-tags', 'all'), ('c-title', 'IPTC'), ('c-author', 'keep'), ('date', 'name'),
                     ('zone', 'keep'), ('far', 'near'), ('tags', 'fix'), ('people', 'fix'), ('chars', 'fix')]: await fix(k, c)
        left = await pg.evaluate(PROBS); assert left == {'cut': ['cut.jpg']}, left
        await pg.keyboard.press('Escape')
        await pg.click('#btn-pending'); txt = await pg.inner_text('#pendlg'); assert 'Structure EXIF' in txt and 'partout la valeur affichée' in txt and 'wrong.jpg' in txt, txt
        await pg.click('#pendlg .seg button >> nth=1'); assert '(correction)' in await pg.inner_text('#pendlg')
        await pg.click('#pendlg .save')
        await pg.wait_for_function("__photoMeta.state.items.every(i => !Object.keys(i.edits).length && i.rename == null) && !__photoMeta.state.saving && !__photoMeta.state.loading", timeout=120000)
        await pg.wait_for_timeout(500)
        # Read again from the files, checked again: only the incomplete file is left
        await pg.evaluate('__photoMeta.loadFolder(window.__dir)')
        await open_()
        await pg.click('#btn-ckfiles'); await pg.wait_for_function("!document.querySelector('#ckrun') && !document.querySelector('#btn-ckfiles')", timeout=120000)
        left = await pg.evaluate(PROBS); print('left:', left); assert left == {'cut': ['cut.jpg'], 'orig': ['damaged.jpg']}, left
        v = await pg.evaluate("Object.fromEntries(__photoMeta.state.items.map(i => [i.name, { t: i.meta.title, k: i.meta.tags, d: i.meta.date, o: i.meta.offset, c: i.meta.camera, g: i.meta.gps }]))")
        assert v['lost.jpg']['t'] == 'Forêt et musée' and v['unknown.jpg']['t'] == 'Zgârp' and v['chars.jpg']['t'] == 'Été à la plage' and v['conf_title.jpg']['t'] == 'Vieux titre' and v['conf_tags.jpg']['k'] == ['Lieux/Paris', 'Rome'] and v['IMG_20260503_102000.jpg']['d'] == '2026:05:03 10:20:00'
        assert v['zone.jpg']['o'] == '+02:00' and v['far1.jpg']['g']['lat'] > 38 and v['damaged.jpg']['d'] == '2026:05:03 10:20:00' and 'wrong.jpg' in v
        orig = await pg.evaluate("(async () => { const o = []; for await (const [n] of (await window.__dir.getDirectoryHandle('_originaux')).entries()) o.push(n); return o; })()")
        assert orig == ['damaged.jpg'], orig  # order.jpg: nothing can be lost, no copy
        # The kept original: found, compared with the photo (renamed meanwhile), deleted, put back by the undo
        await pg.keyboard.press('Escape')
        await pg.evaluate("async () => { const m = __photoMeta, it = m.state.items.find(i => i.name === 'damaged.jpg'); it.rename = 'Renommee'; m.afterEdit([it]); await m.saveAll(); }"); await pg.wait_for_timeout(500)
        await open_(); O = '#checkdlg [data-k="orig"]'; txt = await pg.inner_text(O); print(txt); assert 'Renommee.jpg' in txt and '_originaux/damaged.jpg' in txt
        await pg.click(O + ' button[data-k="compare"]'); await pg.wait_for_selector('#origdlg .duptable', timeout=60000); await pg.wait_for_timeout(500)
        txt = await pg.inner_text('#origdlg'); print(txt[:1500]); assert 'identique dans les deux fichiers' in txt
        assert 'vous pouvez supprimer' in txt and 'Largeur de l\'image' in txt and not await pg.locator('#origdlg [data-k="look"]').count(), txt
        await pg.screenshot(path='tests/output/check_orig.png')
        # Real losses apart from those without consequence
        k = await pg.evaluate("""() => { const R = (g1, tag, val, g0 = 'EXIF') => ({ g0, g1, tag, desc: tag, val }), it = { ext: 'jpg', meta: {} };
          return __photoMeta.origDiff(it, [R('ExifIFD', 'ExifVersion', '0232'), R('GPS', 'GPSVersionID', '2.3.0.0'), R('IFD0', 'Make', 'B')], [R('IFD0', 'ImageWidth', '4000'), R('IFD1', 'ImageHeight', '384'), R('ExifIFD', 'OffsetSchema', '4100'), R('IFD0', 'OtherImage', 'x'), R('ExifIFD', 'ExifVersion', '0220'), R('ExifIFD', 'LensModel', 'X'), R('IFD0', 'Make', 'A')]).map(x => x.kind + ' ' + x.name); }""")
        print(k); assert [x for x in k if 'OffsetSchema' in x or 'OtherImage' in x] == ['idle OffsetSchema (EXIF)', 'idle OtherImage (photo)'], k
        k = [x for x in k if 'OffsetSchema' not in x and 'OtherImage' not in x]; assert k == ["idle Largeur de l'image (photo)", "idle Hauteur de l'image (vignette)", 'idle Version de la norme EXIF (EXIF)', "gone Modèle de l'objectif (EXIF)", "other Marque de l'appareil (photo)", 'new Version des champs GPS (GPS)'], k
        k = await pg.evaluate("() => __photoMeta.origDiff({ ext: 'heic', meta: {} }, [], [{ g0: 'EXIF', g1: 'IFD0', tag: 'ImageWidth', val: '5712' }]).map(x => x.kind)"); assert k == ['idle'], k
        await pg.click('#origdlg button[data-k="del"]')
        await pg.wait_for_selector('#origdlg', state='detached', timeout=15000)
        LS = "(async () => { const o = []; for await (const [n] of (await window.__dir.getDirectoryHandle('_originaux')).entries()) o.push(n); return o; })()"
        assert await pg.evaluate(LS) == [] and 'orig' not in await pg.evaluate(PROBS)
        assert await pg.evaluate("__photoMeta.state.items.some(i => i.name === 'Renommee.jpg')"), 'the photo stays'
        n = await pg.evaluate('__photoMeta.state.items.length'); await pg.keyboard.press('Escape'); await pg.evaluate('__photoMeta.undoLast()'); await pg.wait_for_timeout(1500)
        assert await pg.evaluate(LS) == ['damaged.jpg'] and await pg.evaluate('__photoMeta.state.items.length') == n
        await pg.evaluate("window.__dir.removeEntry('_originaux', { recursive: true })"); await open_()
        # Files written by the page with every field: nothing to report
        await pg.keyboard.press('Escape')
        await pg.evaluate("""async () => { const m = __photoMeta, its = m.state.items.filter(i => /^(ok|far|tag)/.test(i.name)), long = 'Éléphant à la rivière '.repeat(8).trim();
          for (const it of its) { m.setEdit(it, 'title', long); m.setEdit(it, 'desc', 'a\\nb é'); m.setEdit(it, 'author', ['Yann Blanché', 'Un très très long nom d’auteur éééé']); m.setEdit(it, 'rights', '© 2026'); m.setEdit(it, 'rating', 4);
            m.setEdit(it, 'tags', ['Lieux/France/Paris', 'Personnes/Jean Dupont', 'Un mot-clé très très très très très long avec des accents éééééééé']); if (!m.cur(it, 'gps')) m.setEdit(it, 'place', { sublocation: 'Un lieu avec un nom vraiment très long é', city: 'Paris', state: 'Île-de-France', country: 'France', countryCode: 'FR' }); }
          m.afterEdit(its); await m.saveAll(); }""")
        await pg.wait_for_function("__photoMeta.state.items.every(i => !Object.keys(i.edits).length) && !__photoMeta.state.loading", timeout=120000)
        clean = await pg.evaluate(PROBS); print('after full edit:', clean); assert clean == {'cut': ['cut.jpg']}, clean
        # ExifTool's output arrives in pieces: no accented letter may be broken between two of them
        ok = await pg.evaluate("""async () => { const m = __photoMeta, it = m.state.items.find(i => i.name === 'ok.jpg'), v = 'xé'.repeat(30000); m.setEdit(it, 'desc', v); m.afterEdit([it]); await m.saveAll(); return it.meta.desc === v; }""")
        assert ok, 'broken accents'
        # Phone
        c = await b.new_context(viewport={'width': 400, 'height': 860}, is_mobile=True, has_touch=True); m = await c.new_page(); m.on('pageerror', lambda e: errs.append(str(e)))
        await m.goto(URL); await m.wait_for_function('window.__photoMeta'); await m.evaluate(LOAD, FILES)
        await m.evaluate('__photoMeta.openCheck()'); await m.wait_for_selector('#checkdlg [data-k="zone"]', timeout=60000); await m.wait_for_timeout(1500)
        await m.evaluate("document.querySelector('#checkdlg [data-k=\"chars\"]').scrollIntoView()"); await m.wait_for_timeout(300); await m.screenshot(path='tests/output/check_phone.png')
        assert await m.evaluate("(() => { const d = document.querySelector('#checkdlg'); return d.scrollWidth <= d.clientWidth + 1; })()"), 'overflow'
        assert not errs, errs
        await b.close(); print('OK')
asyncio.run(main())
