# Compares two builds of the page (e.g. the published one and a refactored one) without any expected difference:
# ExifTool write arguments (buildArgs) for many edits and file types, parseMeta, time-zone offsets, dates from file
# names, then, on the fixtures folder, the edit panel for each photo and for selections, the grid after edits and the
# main dialogs (pending changes, filters, paste, shortcuts, unknown faces, library). Prints EQUIVALENT or the differences.
# Usage: serve both pages and tests/fixtures/ from one directory, then
#   python3 tests/e2e/t_same.py http://localhost:8770/base.html http://localhost:8770/new.html
import asyncio, difflib, json, re, sys
from playwright.async_api import async_playwright
GEN = r"""() => {
  const P = __photoMeta, out = [];
  const metas = [
    { video: false, motionDir: [{ Semantic: 'Primary', Mime: 'image/jpeg' }, { Semantic: 'GainMap', Mime: 'image/jpeg', Length: 100 }, { Semantic: 'MotionPhoto', Mime: 'video/mp4', Length: 5000 }], descCopies: ['ExifIFD:UserComment', 'XMP-acdsee:Notes'], width: 4000, height: 3000 },
    { video: false, motionDir: [], descCopies: [] },
  ];
  const editsList = [
    { date: '2026:07:01 10:20:30', offset: '+02:00' }, { offset: '-05:00' }, { date: '2026:01:01 00:00:00' },
    { tags: ['Lieux/France/Paris', 'Personnes/Marie Curie', 'A'] }, { tags: [] },
    { title: 'Line1\nLine2 \\ back', desc: 'Légende, avec = et [crochets] {} |' }, { title: '', desc: '' },
    { rating: 3 }, { rating: 0 }, { author: ['Yann; B', 'Autre'] }, { author: [] }, { rights: '© 2026 Yann' },
    { gps: { lat: -12.5, lon: 45.25, alt: -3 } }, { gps: { lat: 48.8, lon: 2.3, alt: null } }, { gps: { lat: 1, lon: 2, alt: 0 } }, { gps: null },
    { place: { sublocation: 'Louvre', city: 'Paris', state: 'IDF', country: 'France', countryCode: 'fr' } }, { place: {} },
    { faces: [{ name: 'Marie, Curie=', x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, { name: '', x: 0, y: 0, w: 0.1, h: 0.1 }] }, { faces: [] },
    { motion: false },
    { date: '2026:07:01 10:20:30', offset: '+02:00', tags: ['X/Y'], title: 'T', desc: 'D', rating: 5, author: ['A'], rights: 'R', gps: { lat: 1, lon: 2, alt: 3 }, place: { city: 'C' }, faces: [{ name: 'N', x: .1, y: .1, w: .2, h: .2 }], motion: false },
  ];
  for (const ext of ['jpg', 'heic', 'png', 'mp4', 'mov', 'tif'])
    for (const m of metas) for (const e of editsList) {
      const meta = { ...m, video: ['mp4','mov'].includes(ext), date: '2025:05:05 05:05:05', offset: '' };
      const item = { id: 1, name: 'x.' + ext, ext, meta, edits: e, rename: null };
      out.push(P.buildArgs(item));
    }
  const samples = [
    { 'File:FileType': 'JPEG', 'ExifIFD:DateTimeOriginal': '2026:07:01 10:20:30', 'ExifIFD:OffsetTimeOriginal': '+0200', 'XMP-lr:HierarchicalSubject': ['A|B', 'C'], 'XMP-dc:Title': 'T', 'IFD0:Rating': 3, 'GPS:GPSLatitude': 48.5, 'GPS:GPSLatitudeRef': 'S', 'GPS:GPSLongitude': 2.1, 'GPS:GPSLongitudeRef': 'W', 'GPS:GPSAltitude': 10, 'GPS:GPSAltitudeRef': 1, 'IFD0:Artist': 'A; B' },
    { 'File:FileType': 'MP4', 'QuickTime:CreateDate': '2026:07:01 10:20:30', 'UserData:GPSCoordinates': '48.1 2.2 30', 'QuickTime:Duration': 12.5, 'Track1:ImageWidth': 1920, 'Track1:ImageHeight': 1080 },
    { 'File:FileType': 'HEIC', 'GPS:GPSLatitude': '', 'XMP-exif:GPSLatitude': 1, 'XMP-exif:GPSLongitude': 2, 'XMP-GCamera:MotionPhoto': 1, 'XMP-mwg-rs:RegionInfo': { RegionList: [{ Name: 'N', Type: 'Face', Area: { X: .5, Y: .5, W: .2, H: .2, Unit: 'normalized' } }] } },
    {},
  ];
  out.push(samples.map(o => P.parseMeta(o)));
  const z = []; for (const zone of ['Europe/Paris', 'America/New_York', 'Asia/Kolkata', 'fixed:+05:30']) for (const t of [Date.UTC(2026,0,15,12), Date.UTC(2026,6,15,12), Date.UTC(2026,2,29,1,30), Date.UTC(2026,9,25,2,30)]) z.push(P.zoneOffsetForLocal(zone, t));
  out.push(z);
  out.push(['IMG_20231225_143022.jpg','IMG-20231225-WA0001.jpg','1703512345678.jpg','Screenshot_2023-12-25-14-30-22.png','foo.jpg'].map(n => P.dateFromName(n)));
  return JSON.stringify(out);
}"""
LOAD = """async () => { const root = await navigator.storage.getDirectory();
  try { await root.removeEntry('eq', { recursive: true }); } catch {}
  const d = await root.getDirectoryHandle('eq', { create: true });
  for (const n of ['IMG_0001.heic','IMG_0002.heic','PHOTO_0003.jpg','20261120_184512.heic','VID_0001.mp4','IMG_0005.mov','MOTION_0006.jpg','PXL_0007.MP.jpg']) {
    const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
    const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close(); }
  await __photoMeta.loadFolder(d); }"""
def norm(html):
    html = re.sub(r'blob:[^"\')\s]+', 'BLOB', html)
    html = re.sub(r'data:image/[^"\')\s]+', 'DATA', html)
    html = re.sub(r'<div id="map".*?</section>', 'MAP</section>', html, flags=re.S)
    html = re.sub(r'leaflet-[\w-]+', 'L', html)
    return html
async def run(page_url, tz='America/New_York'):
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1400, 'height': 1000}, timezone_id=tz, locale='fr-FR')
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(page_url); await pg.wait_for_function('window.__photoMeta')
        gen = await pg.evaluate(GEN)
        await pg.evaluate(LOAD)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('photo')", timeout=90000)
        await pg.wait_for_timeout(2500)
        panels = []
        n = await pg.evaluate("__photoMeta.state.items.length")
        for sel in [[i] for i in range(n)] + [list(range(n)), [0, 2, 4]]:
            await pg.evaluate(f"(() => {{ const P = __photoMeta, s = P.state; s.selected.clear(); for (const i of {sel}) s.selected.add(s.items[i].id); P.renderPanel(); }})()")
            await pg.wait_for_timeout(400)
            panels.append(norm(await pg.inner_html('#panel')))
        # edits then pending list, filters, paste, raw, shortcuts, library dialogs
        await pg.evaluate("""(() => { const P = __photoMeta, s = P.state; for (const it of s.items) { P.setEdit(it, 'title', 'T ' + it.name); P.setEdit(it, 'tags', ['A/B', 'Personnes/Z']); } P.afterEdit(s.items); })()""")
        await pg.wait_for_timeout(300)
        grid = norm(await pg.inner_html('#grid'))
        dialogs = []
        for js in ["document.querySelector('#btn-pending').click()", "__photoMeta.openFilters()", "(() => { const s = __photoMeta.state; __photoMeta.copyMeta(s.items[0]); __photoMeta.pasteMeta(s.items); })()",
                   "document.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }))", "__photoMeta.openUnknownFaces()", "__photoMeta.openLibrary()"]:
            await pg.evaluate(js); await pg.wait_for_timeout(500)
            dialogs.append(norm(await pg.evaluate("[...document.querySelectorAll('dialog[open]')].map(d => d.id + '|' + d.className + '|' + d.innerHTML).join('\\n#####\\n')")))
            await pg.evaluate("[...document.querySelectorAll('dialog[open]')].forEach(d => d.close())"); await pg.wait_for_timeout(200)
        await b.close()
        return dict(gen=gen, panels=panels, grid=grid, dialogs=dialogs, errs=errs)
async def main():
    a = await run(sys.argv[1]); b = await run(sys.argv[2])
    assert all(a['panels']) and a['grid'] and all(a['dialogs']), 'nothing captured'
    ok = True
    for k in ['gen', 'grid', 'errs']:
        same = a[k] == b[k]; ok &= same; print(k, 'SAME' if same else 'DIFF')
    for k in ['panels', 'dialogs']:
        for i, (x, y) in enumerate(zip(a[k], b[k])):
            if x != y:
                ok = False; print(k, i, 'DIFF')
                for l in list(difflib.unified_diff(x.replace('><', '>\n<').split('\n'), y.replace('><', '>\n<').split('\n'), lineterm='', n=1))[:30]: print('   ', l[:220])
    print('errs', a['errs'], b['errs'])
    print('EQUIVALENT' if ok else 'DIFFERENCES')
asyncio.run(main())
