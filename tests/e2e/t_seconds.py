"""Seconds of the date and time: own field on a touch screen (the picker of a phone has none), photo and video; saved in the file."""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
OUT = Path('tests/output'); OUT.mkdir(parents=True, exist_ok=True)
NAMES = ['PHOTO_0003.jpg', 'VID_0001.mp4']

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        c = await b.new_context(viewport={'width': 384, 'height': 830}, has_touch=True, is_mobile=True, device_scale_factor=2)
        pg = await c.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory(); try { await root.removeEntry('secs', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('secs', { create: true });
            for (const n of names) { const fh = await d.getFileHandle(n, { create: true }), w = await fh.createWritable(); await w.write(await (await fetch('fixtures/' + n)).arrayBuffer()); await w.close(); }
            await window.__photoMeta.loadFolder(d);
        }""", NAMES)
        await pg.wait_for_function("() => { const s = window.__photoMeta.state; return s.items.length === 2 && s.items.every(i => i.meta); }", timeout=90000)
        for name in NAMES:
            r = await pg.evaluate("""async (name) => {
                const m = window.__photoMeta, it = m.state.items.find(i => i.name === name); m.openRowEdit(it, 'Date et heure de prise de vue'); await new Promise(r => setTimeout(r, 600));
                const f = [...document.querySelectorAll('dialog[open]')].pop();
                const d = f.querySelector('input[type=datetime-local]'), s = d.parentElement.querySelector('input.n'), go = d.parentElement.querySelector('button');
                const line = [d, s, go].every(e => Math.abs(e.getBoundingClientRect().top + e.offsetHeight / 2 - d.getBoundingClientRect().top - d.offsetHeight / 2) < 4);
                const was = it.meta.date, shown = d.value + ':' + s.value;
                d.value = '2022-12-17T11:16'; s.value = '52'; go.click(); const out = it.edits.date;
                s.value = '75'; go.click(); const bad = it.edits.date;
                return { was, shown, out, bad, line, over: go.getBoundingClientRect().right > innerWidth };
            }""", name)
            print(name, r); await pg.screenshot(path=str(OUT / 'seconds.png'))
            await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            assert r['shown'].replace('-', ':').replace('T', ' ') == r['was'], r
            assert r['out'] == r['bad'] == '2022:12:17 11:16:52' and r['line'] and not r['over'], r
        assert not errs, errs
        await b.close()
        print('OK seconds')
asyncio.run(main())
