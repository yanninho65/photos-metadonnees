"""Motion photos: badge on the thumbnails, « Photo animée » section, « Supprimer le mouvement » on one photo and on
a selection, « Garder le mouvement », saving, then the written files checked (still image decodes, no video left,
other metadata kept). Needs MOTION_0006.jpg, PXL_0007.MP.jpg, MOTION_0008.heic (make_fixtures.py with ffmpeg)."""
import asyncio, base64, io, json, subprocess, sys
from pathlib import Path
from PIL import Image
import pillow_heif
from playwright.async_api import async_playwright
pillow_heif.register_heif_opener()
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
OUT = Path('tests/output'); OUT.mkdir(parents=True, exist_ok=True)
NAMES = ['PHOTO_0003.jpg', 'MOTION_0006.jpg', 'PXL_0007.MP.jpg', 'MOTION_0008.heic']
SEC = '#panel section:has(h3:text-is("Photo animée"))'

READ = r"""
import { init, run } from '../../src/etcore.mjs';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
await init(undefined, gunzipSync(readFileSync('.cache/exiftool_lib.gz')));
const res = {};
for (const f of process.argv.slice(2)) {
  const ext = f.split('.').pop();
  const r = await run(['-json', '-G1', '-n', '-XMP-GCamera:all', '-XMP-GContainer:all', '-Samsung:all', '-Google:all',
    '-QuickTime:MotionPhotoVideo', '-XMP-dc:Title', '-EXIF:DateTimeOriginal', '-Warning', '/c.' + ext],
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
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        sizes = await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('motion', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('motion', { create: true }); const sizes = {};
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer(); sizes[n] = buf.byteLength;
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            window.__dir = d;
            await __photoMeta.loadFolder(d);
            return sizes;
        }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent === '4 photos'", timeout=60000)
        motion = await pg.evaluate("Object.fromEntries(__photoMeta.state.items.map(i => [i.name, i.meta.motion]))")
        print('motion', motion)
        assert motion == {'PHOTO_0003.jpg': False, 'MOTION_0006.jpg': True, 'PXL_0007.MP.jpg': True, 'MOTION_0008.heic': True}
        assert await pg.locator('.card .vid.motion').count() == 3

        # A plain photo: no section
        await pg.click('.card:has-text("PHOTO_0003.jpg")')
        assert await pg.locator(SEC).count() == 0
        # One motion photo: remove, keep, remove again
        await pg.click('.card:has-text("MOTION_0006.jpg")')
        await pg.wait_for_selector(SEC)
        await pg.screenshot(path=str(OUT / 'm1.png'))
        await pg.click(f'{SEC} button:has-text("Supprimer le mouvement")')
        assert await pg.evaluate("__photoMeta.state.items.find(i => i.name === 'MOTION_0006.jpg').edits.motion") is False
        assert await pg.locator('.card:has-text("MOTION_0006.jpg") .vid.motion.off').count() == 1
        await pg.click(f'{SEC} button:has-text("Garder le mouvement")')
        assert await pg.evaluate("Object.keys(__photoMeta.state.items.find(i => i.name === 'MOTION_0006.jpg').edits).length") == 0
        # Whole folder selected: the section counts the 3 motion photos, and a title is also edited
        await pg.click('#btn-all'); await pg.click('#btn-all') # the first one cancels the selection
        txt = await pg.text_content(SEC)
        print('section:', txt); assert '3 des 4 fichiers' in txt
        await pg.click(f'{SEC} button:has-text("Supprimer le mouvement (3 photos)")')
        await pg.screenshot(path=str(OUT / 'm2.png'))
        await pg.fill('#panel section:has(h3:text-is("Titre et légende")) input[type=text]', 'Plage')
        await pg.press('#panel section:has(h3:text-is("Titre et légende")) input[type=text]', 'Tab')
        print('args heic', await pg.evaluate("__photoMeta.buildArgs(__photoMeta.state.items.find(i => i.name === 'MOTION_0008.heic'))"))
        await pg.uncheck('#opt-backup') if await pg.locator('#opt-backup').is_checked() else None
        await pg.evaluate('__photoMeta.saveAll()')
        await pg.wait_for_function("!__photoMeta.state.saving && !__photoMeta.state.loading && __photoMeta.state.items.every(i => !Object.keys(i.edits).length)", timeout=60000)
        await pg.wait_for_timeout(500)
        toast = await pg.evaluate("[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')")
        print('toast:', toast); assert 'erreur' not in toast
        after = await pg.evaluate("Object.fromEntries(__photoMeta.state.items.map(i => [i.name, [i.meta.motion, i.meta.title]]))")
        print('after', after)
        assert all(v == [False, 'Plage'] for v in after.values()), after
        assert await pg.locator('.card .vid.motion').count() == 0
        files = await pg.evaluate("""async () => { const out = {};
            for await (const [n, h] of window.__dir.entries()) { if (h.kind !== 'file') continue;
              const b = new Uint8Array(await (await h.getFile()).arrayBuffer()); let s=''; for (let i=0;i<b.length;i++) s+=String.fromCharCode(b[i]); out[n] = btoa(s); }
            return out; }""")
        paths = []
        for n, v in files.items():
            data = base64.b64decode(v); (OUT / n).write_bytes(data); paths.append(str(OUT / n))
            im = Image.open(io.BytesIO(data)); im.load()
            print(n, sizes[n], '→', len(data), im.size)
            assert im.size == (640, 480)
            if n != 'PHOTO_0003.jpg': assert len(data) < sizes[n] - 8000 and b'ftyp' not in data[100:]
        Path('tests/e2e/_read_motion.mjs').write_text(READ)
        r = json.loads(subprocess.run(['node', 'tests/e2e/_read_motion.mjs', *paths], capture_output=True, text=True, check=True).stdout)
        Path('tests/e2e/_read_motion.mjs').unlink()
        print(json.dumps(r, indent=1))
        for n, m in r.items():
            assert m['XMP-dc:Title'] == 'Plage' and m.get('ExifIFD:DateTimeOriginal')
            for k in ('XMP-GCamera:MotionPhoto', 'XMP-GContainer:ContainerDirectoryItemMime', 'Samsung:EmbeddedVideoType',
                      'Google:MotionPhotoVideo', 'QuickTime:MotionPhotoVideo', 'ExifTool:Warning'):
                assert k not in m, (n, k)
        assert r['MOTION_0006.jpg']['Samsung:TimeStamp'] and r['MOTION_0008.heic']['Samsung:TimeStamp']
        # A photo still being finished by the phone: the file changes on disk after getFile() (stale snapshot,
        # NotReadableError). Saving must read it again and succeed.
        stale = await pg.evaluate("""async () => {
            const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('stale', { create: true });
            const fh = await d.getFileHandle('MOTION_0006.jpg', { create: true });
            const put = async () => { const w = await fh.createWritable(); await w.write(await (await fetch('fixtures/MOTION_0006.jpg')).arrayBuffer()); await w.close(); };
            await put();
            await __photoMeta.loadFolder(d);
            while (!__photoMeta.state.items[0]?.meta) await new Promise(r => setTimeout(r, 100));
            const it = __photoMeta.state.items[0];
            const real = fh.getFile.bind(fh); let calls = 0;
            it.fileHandle.getFile = async () => { calls++; const f = await real(); if (calls === 1) { await new Promise(r => setTimeout(r, 20)); await put(); } return f; };
            let staleErr = '';
            { const f = await real(); await new Promise(r => setTimeout(r, 20)); await put(); try { await f.arrayBuffer(); } catch (e) { staleErr = e.name; } }
            __photoMeta.setEdit(it, 'motion', false); __photoMeta.afterEdit([it]);
            await __photoMeta.saveAll();
            const out = await real();
            return { staleErr, calls, size: out.size, motion: it.meta.motion, dirty: Object.keys(it.edits).length };
        }""")
        print('stale', stale)
        assert stale['staleErr'] and stale['calls'] >= 2 and stale['motion'] is False and stale['dirty'] == 0 and stale['size'] < sizes['MOTION_0006.jpg'] - 8000
        # Video already removed by another program, flags left: saving clears them (all bytes of the image kept)
        ghost = await pg.evaluate("""async () => {
            const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('ghost', { create: true });
            const src = new Uint8Array(await (await fetch('fixtures/MOTION_0006.jpg')).arrayBuffer());
            const find = (s, from = 0) => { const n = [...s].map(c => c.charCodeAt(0)); for (let i = from; i < src.length; i++) if (n.every((c, k) => src[i + k] === c)) return i; return -1; };
            const name = find('MotionPhoto_Data', 5000), utc = find('Image_UTC_Data', name) - 8;
            const files = { 'flag.jpg': [src.slice(0, name - 8)], 'name.jpg': [src.slice(0, name + 16)], 'stale.jpg': [src.slice(0, name + 16), src.slice(utc)] };
            for (const [n, parts] of Object.entries(files)) { const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(new Blob(parts)); await w.close(); }
            await __photoMeta.loadFolder(d);
            const items = __photoMeta.state.items;
            while (items.length < 3 || !items.every(i => i.meta)) await new Promise(r => setTimeout(r, 100));
            const before = items.map(i => i.meta.motion);
            for (const it of items) __photoMeta.setEdit(it, 'motion', false);
            __photoMeta.afterEdit(items);
            await __photoMeta.saveAll();
            const left = [];
            for (const it of items) { const f = await it.fileHandle.getFile(); await createImageBitmap(f); left.push((await f.text()).includes('MotionPhoto')); }
            return { before, after: items.map(i => i.meta.motion), dirty: items.map(i => Object.keys(i.edits).length), left };
        }""")
        print('ghost', ghost)
        assert ghost == {'before': [True] * 3, 'after': [False] * 3, 'dirty': [0] * 3, 'left': [False] * 3}
        bad = [l for l in logs if 'PAGEERROR' in l]
        print('errors:', bad); assert not bad
        print('OK t_motion')
        await b.close()
asyncio.run(main())
