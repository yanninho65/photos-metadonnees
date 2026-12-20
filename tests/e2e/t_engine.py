"""ExifTool engine out of memory while saving (as on a phone: "memory access out of bounds" for every file):
the page restarts the ExifTool worker and tries the file again, so the save goes through."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
NAMES = ['IMG_0001.heic', 'IMG_0002.heic', 'PHOTO_0003.jpg']

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 1000})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL)
        await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('moteur', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('moteur', { create: true });
            for (const n of names) {
                const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
                const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
            }
            await __photoMeta.loadFolder(d); }""", NAMES)
        await pg.wait_for_function("document.querySelector('#status').textContent.includes('3 photos')", timeout=90000)
        # The worker answers every call with the trap, as a broken engine does
        await pg.evaluate("""() => { const M = __photoMeta, old = M.et();
            window.__broken = old; old.call = () => Promise.reject(new Error('memory access out of bounds'));
            for (const it of M.state.items) M.setEdit(it, 'title', 'Après redémarrage'); M.afterEdit(M.state.items); }""")
        await pg.evaluate("__photoMeta.saveAll()")
        await pg.wait_for_function("!__photoMeta.state.saving && !__photoMeta.state.items.some(i => Object.keys(i.edits).length)", timeout=120000)
        toast = await pg.evaluate("[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')")
        print('toast:', toast)
        assert '3 photo(s) enregistrée(s)' in toast and 'erreur' not in toast, toast
        assert await pg.evaluate("__photoMeta.et() !== window.__broken"), 'engine not restarted'
        titles = await pg.evaluate("__photoMeta.state.items.map(i => i.meta && i.meta.title)")
        print('titles:', titles); assert titles == ['Après redémarrage'] * 3, titles
        assert not errs, errs
        print('t_engine OK')
        await b.close()

asyncio.run(main())
