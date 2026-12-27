# Silent damage: every file of tests/output/dmg_in (make_files.py) saved 3 times by the page with its own arguments (buildArgs, write() of
# worker-et.js): date, zone, keywords, position. Results in OUT/r1..r3 (+ _res.json: photos left pending, toasts, ExifTool's warnings),
# then python3 tests/weekly/damage_report.py OUT.
# Usage (repo root, tests/ served on 8765): python3 tests/weekly/t_damage.py OUT [page URL]
import asyncio, base64, json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'e2e'))
from playwright.async_api import async_playwright
from ask import auto_ask
OUT = sys.argv[1]
URL = sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:8765/Photos-metadonnees.html'
names = sorted(os.listdir('tests/output/dmg_in'))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 900})
        logs = []
        pg.on('console', lambda m: logs.append(m.type + ': ' + m.text))
        pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
        await auto_ask(pg)
        await pg.evaluate("__photoMeta.engines()")
        await pg.evaluate("""async (names) => {
            const root = await navigator.storage.getDirectory();
            try { await root.removeEntry('dmg', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('dmg', { create: true });
            for (const n of names) { const buf = await (await fetch('output/dmg_in/' + n)).arrayBuffer();
              const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close(); }
            window.__dir = d; window.__wlog = [];
            const e = __photoMeta.et(), call = e.call.bind(e);
            e.call = async (msg, tr) => { const r = await call(msg, tr); if (msg.type === 'write') window.__wlog.push({ ext: msg.ext, args: msg.args, warnings: r.warnings }); return r; };
            await __photoMeta.loadFolder(d); }""", names)
        await pg.wait_for_function(f"__photoMeta.state.items.length === {len(names)} && __photoMeta.state.items.every(i => i.meta)", timeout=180000)
        for r in (1, 2, 3):
            res = await pg.evaluate("""async (r) => { const m = __photoMeta, its = m.state.items; window.__wlog = [];
                for (const it of its) {
                  m.setEdit(it, 'date', `2021:0${r}:1${r} 1${r}:2${r}:3${r}`); m.setEdit(it, 'offset', `+0${r}:00`);
                  m.setEdit(it, 'tags', [...(m.cur(it, 'tags') || []).filter(t => !t.startsWith('Essai/')), 'Essai/Rond' + r]);
                  m.setEdit(it, 'gps', { lat: 45.1 + r / 10, lon: 5.2 + r / 10, alt: 200 + r });
                }
                m.afterEdit(its); await m.saveAll();
                for (let i = 0; i < 300 && m.state.saving; i++) await new Promise(ok => setTimeout(ok, 200));
                return { dirty: its.filter(it => m.isDirty(it)).map(it => it.name), status: document.querySelector('#status').textContent,
                  toasts: [...document.querySelectorAll('.toast')].map(t => t.textContent), wlog: window.__wlog }; }""", r)
            await pg.wait_for_timeout(2500)
            files = await pg.evaluate("""async () => { const out = {};
                for await (const [n, h] of window.__dir.entries()) { if (h.kind !== 'file') continue;
                  const b = new Uint8Array(await (await h.getFile()).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); out[n] = btoa(s); }
                return out; }""")
            d = f'{OUT}/r{r}'; os.makedirs(d, exist_ok=True)
            for k, v in files.items(): open(f'{d}/{k}', 'wb').write(base64.b64decode(v))
            json.dump(res, open(f'{d}/_res.json', 'w'), ensure_ascii=False, indent=1)
            print('round', r, 'dirty', res['dirty'], 'toasts', res['toasts'], 'writes', len(res['wlog']))
            for w in res['wlog']:
                l = [x for x in w['warnings'].split('\n') if x and 'Unbalanced scopes' not in x] # zeroperl's own noise
                if l: print('  warn', w['ext'], l)
        print('\n'.join(l for l in logs if 'PAGEERROR' in l)[:3000])
        await b.close()
asyncio.run(main())
