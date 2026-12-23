"""Videos (MP4/MOV): listing, thumbnails, reading dates (UTC-only MP4, iPhone Keys MOV), editing date,
time zone, title, keywords, author and GPS through the panel, saving, and checking the files with ExifTool.
Needs the fixtures VID_0001.mp4 and IMG_0005.mov (tests/e2e/make_fixtures.py with ffmpeg) and Node."""
import asyncio, base64, json, subprocess, sys
from pathlib import Path
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
OUT = Path('tests/output'); OUT.mkdir(parents=True, exist_ok=True)
NAMES = ['PHOTO_0003.jpg', 'VID_0001.mp4', 'IMG_0005.mov']

READ = r"""
import { init, run } from '../../src/etcore.mjs';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
await init(undefined, gunzipSync(readFileSync('.cache/exiftool_lib.gz')));
const res = {};
for (const f of process.argv.slice(2)) {
  const ext = f.split('.').pop();
  const r = await run(['-json', '-a', '-G1', '-n', '-QuickTime:CreateDate', '-Track1:TrackCreateDate', '-Keys:CreationDate', '-Keys:AndroidTimeZone',
    '-XMP-exif:DateTimeOriginal', '-XMP-digiKam:TagsList', '-XMP-dc:Title', '-ItemList:Title', '-XMP-dc:Creator',
    '-ItemList:Artist', '-UserData:GPSCoordinates', '-XMP-exif:GPSLatitude', '/c.' + ext],
    [{ path: '/c.' + ext, data: new Uint8Array(readFileSync(f)) }]);
  res[f.split('/').pop()] = JSON.parse(r.stdout)[0];
}
console.log(JSON.stringify(res));
"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 900})
        logs = []
        pg.on('console', lambda m: logs.append(m.type + ': ' + m.text))
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        # The page must see New York as the computer's zone (UTC-only video shown in local time).
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('videos', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('videos', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            window.__dir = d;
            await __photoMeta.loadFolder(d);
        }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent === '1 photo · 2 vidéos'", timeout=60000)
        meta = await pg.evaluate("Object.fromEntries(__photoMeta.state.items.map(i => [i.name, {date: i.meta.date, offset: i.meta.offset, utcOnly: !!i.meta.utcOnly, video: i.meta.video, duration: i.meta.duration, camera: i.meta.camera, w: i.meta.width}]))")
        print(json.dumps(meta, indent=1))
        assert meta['VID_0001.mp4']['date'] == '2026:12:01 10:20:30' and meta['VID_0001.mp4']['offset'] == '' and meta['VID_0001.mp4']['utcOnly']
        assert meta['IMG_0005.mov']['date'] == '2026:07:14 14:30:00' and meta['IMG_0005.mov']['offset'] == '-05:00'
        assert meta['IMG_0005.mov']['camera'] == 'Apple iPhone 15' and meta['VID_0001.mp4']['w'] == 640
        assert abs(meta['VID_0001.mp4']['duration'] - 3) < 0.2
        await pg.wait_for_function("[...document.querySelectorAll('.card')].filter(c => c.querySelector('img')).length === 3", timeout=30000)
        badges = await pg.eval_on_selector_all('.card .vid', 'els => els.map(e => e.textContent)')
        print('badges', badges); assert badges == ['▶ 0:03', '▶ 0:03'], badges
        await pg.screenshot(path=str(OUT / 'v1.png'))

        # Select the MP4: panel shows a playable video, no "Personnes" section, the UTC note in the zone section
        await pg.click('.card:has-text("VID_0001.mp4")')
        await pg.wait_for_selector('#panel .pimg video', timeout=15000)
        assert await pg.locator('#panel section:has(h3:text-is("Personnes"))').count() == 0
        note = await pg.text_content('#panel section:has(h3:text-is("Fuseau horaire")) .multi')
        print('note:', note); assert 'America/New York'.replace('/', '/') in note or 'New York' in note
        await pg.screenshot(path=str(OUT / 'v2.png'))
        # It was filmed in Paris: same instant, zone Europe/Paris
        await pg.select_option('#panel section:has(h3:text-is("Fuseau horaire")) select >> nth=0', 'Europe/Paris')
        await pg.check('#panel input[value=conv]')
        await pg.click('#panel section:has(h3:text-is("Fuseau horaire")) button:has-text("Appliquer le fuseau")')
        e = await pg.evaluate("__photoMeta.state.items.find(i => i.name === 'VID_0001.mp4').edits")
        print('mp4 edits', e); assert e['date'] == '2026:12:01 16:20:30' and e['offset'] == '+01:00'

        # Both videos + the photo: title, keywords, author
        await pg.click('#btn-all'); await pg.click('#btn-all') # the first one cancels the selection
        await pg.fill('#panel section:has(h3:text-is("Titre et légende")) input[type=text]', 'Réunion, été')
        await pg.press('#panel section:has(h3:text-is("Titre et légende")) input[type=text]', 'Tab')
        await pg.fill('#panel section.tags input', 'Lieux/États-Unis/Washington')
        await pg.press('#panel section.tags input', 'Enter')
        await pg.evaluate("""() => { const {state, setEdit, afterEdit} = __photoMeta;
            for (const it of state.items) { setEdit(it, 'author', ['Yann Blanché']); setEdit(it, 'gps', {lat: 38.8951, lon: -77.0364, alt: null}); }
            const mov = state.items.find(i => i.name === 'IMG_0005.mov'); setEdit(mov, 'date', '2026:07:14 15:30:00');
            afterEdit(state.items); }""")
        print('args mov', await pg.evaluate("__photoMeta.buildArgs(__photoMeta.state.items.find(i => i.name === 'IMG_0005.mov'))"))
        await pg.uncheck('#opt-backup') if await pg.locator('#opt-backup').is_checked() else None
        await pg.evaluate('__photoMeta.saveAll()')
        await pg.wait_for_function("document.querySelector('#status').textContent === '1 photo · 2 vidéos' && !__photoMeta.state.saving && !__photoMeta.state.loading", timeout=60000)
        await pg.wait_for_timeout(500)
        meta2 = await pg.evaluate("Object.fromEntries(__photoMeta.state.items.map(i => [i.name, {date: i.meta.date, offset: i.meta.offset, title: i.meta.title, gps: i.meta.gps, author: i.meta.author, dirty: Object.keys(i.edits).length}]))")
        print(json.dumps(meta2, ensure_ascii=False))
        assert meta2['VID_0001.mp4']['date'] == '2026:12:01 16:20:30' and meta2['VID_0001.mp4']['offset'] == '+01:00'
        assert meta2['IMG_0005.mov']['date'] == '2026:07:14 15:30:00' and meta2['IMG_0005.mov']['gps']['lat'] == 38.8951
        files = await pg.evaluate("""async () => { const out = {};
            for await (const [n, h] of window.__dir.entries()) { if (h.kind !== 'file') continue;
              const b = new Uint8Array(await (await h.getFile()).arrayBuffer()); let s=''; for (let i=0;i<b.length;i++) s+=String.fromCharCode(b[i]); out[n] = btoa(s); }
            return out; }""")
        paths = []
        for n, v in files.items():
            (OUT / n).write_bytes(base64.b64decode(v)); paths.append(str(OUT / n))
        Path('tests/e2e/_read_videos.mjs').write_text(READ)
        r = json.loads(subprocess.run(['node', 'tests/e2e/_read_videos.mjs', *paths], capture_output=True, text=True, check=True).stdout)
        Path('tests/e2e/_read_videos.mjs').unlink()
        print(json.dumps(r, ensure_ascii=False, indent=1))
        mp4, mov = r['VID_0001.mp4'], r['IMG_0005.mov']
        assert mp4['QuickTime:CreateDate'] == '2026:12:01 15:20:30' and mp4['Track1:TrackCreateDate'] == '2026:12:01 15:20:30'
        assert str(mp4['Keys:AndroidTimeZone']) == '+0100' and str(mov['Keys:AndroidTimeZone']) == '-0500'
        assert mp4['Keys:CreationDate'] == '2026:12:01 16:20:30+01:00' and mp4['XMP-exif:DateTimeOriginal'] == '2026:12:01 16:20:30+01:00'
        assert mov['QuickTime:CreateDate'] == '2026:07:14 20:30:00' and mov['Keys:CreationDate'] == '2026:07:14 15:30:00-05:00'
        for f in (mp4, mov):
            assert f['XMP-dc:Title'] == 'Réunion, été' and f['ItemList:Title'] == 'Réunion, été'
            assert [f['XMP-digiKam:TagsList']] == ['Lieux/États-Unis/Washington'] or f['XMP-digiKam:TagsList'] == ['Lieux/États-Unis/Washington']
            assert f['ItemList:Artist'] == 'Yann Blanché' and f['UserData:GPSCoordinates'] == '38.8951 -77.0364'
        # Large view plays the video
        await pg.click('.card:has-text("IMG_0005.mov")')
        await pg.evaluate("__photoMeta.setView('big')")
        await pg.wait_for_selector('#viewer .stage video', timeout=10000)
        await pg.wait_for_timeout(800)
        await pg.screenshot(path=str(OUT / 'v3.png'))
        bad = [l for l in logs if 'PAGEERROR' in l]
        print('errors:', bad)
        assert not bad
        print('OK t_video')
        await b.close()
asyncio.run(main())
