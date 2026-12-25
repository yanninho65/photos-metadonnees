"""Changes made while a save runs: a photo still to write takes them along; one written, or being written, keeps them pending on
top of its new values (nothing lost); « Modifications » shows what is being saved and what comes next."""
import asyncio, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'; M = '__photoMeta'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1300, 'height': 900}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta')
        await pg.evaluate("""async () => { const root = await navigator.storage.getDirectory(); try { await root.removeEntry('queue', { recursive: true }); } catch {}
            const d = await root.getDirectoryHandle('queue', { create: true }), buf = await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer();
            for (let i = 0; i < 9; i++) { const f = await d.getFileHandle(`p${i}.jpg`, { create: true }), w = await f.createWritable(); await w.write(buf); await w.close(); }
            await __photoMeta.loadFolder(d); }""")
        await pg.wait_for_function(f"{M}.state.items.length === 9 && {M}.state.items.every(i => i.meta) && !{M}.state.loading", timeout=90000)
        put = """const add = (i, t) => { const it = M.state.items[i]; M.setEdit(it, 'tags', [...(M.cur(it, 'tags') || []), t]); M.afterEdit([it]); };"""
        # all in the page: the writes are quicker than the test
        txt = await pg.evaluate(f"""async () => {{ const M = {M}; {put} const till = async (f) => {{ while (!f()) await new Promise(r => setTimeout(r, 2)); }};
            for (let i = 0; i < 8; i++) add(i, 'Un'); M.setEdit(M.state.items[0], 'title', 'Avant'); void M.saveAll();
            await till(() => M.saveRun() && document.querySelector('#status').textContent.includes('1 / 8'));
            add(0, 'Pendant'); add(7, 'File'); M.state.items[7].rename = 'renommee'; M.afterEdit([M.state.items[7]]); add(8, 'Suite');
            await till(() => M.saveRun().wrote.size >= 2); add(1, 'Apres'); document.querySelector('#btn-pending').click();
            const s = document.querySelector('#pendlg').innerText; document.querySelector('#pendrun').click(); return s; }}""")
        await pg.screenshot(path='tests/output/savequeue.png')
        print(txt.replace('\n', ' | ')[:420]); assert "En cours d'enregistrement" in txt and 'Ensuite · 3 fichiers' in txt, txt
        await pg.wait_for_function(f"!{M}.state.saving && !{M}.state.loading", timeout=120000); await pg.wait_for_timeout(300)
        assert "En cours" not in await pg.inner_text('#pendlg')
        st = await pg.evaluate(f"{M}.state.items.map(i => [i.name, i.meta.tags.filter(t => ['Un', 'Pendant', 'File', 'Suite', 'Apres'].includes(t)), Object.keys(i.edits), ({M}.cur(i, 'tags') || []).filter(t => ['Un', 'Pendant', 'File', 'Suite', 'Apres'].includes(t))])"); print(st)
        by = [x[1:] for x in st] # in the order they are saved
        assert by[0] == [['Un'], ['tags'], ['Un', 'Pendant']] and by[1] == [['Un'], ['tags'], ['Un', 'Apres']], by
        assert st[7][0] == 'renommee.jpg' and by[7] == [['Un', 'File'], [], ['Un', 'File']] and by[8] == [[], ['tags'], ['Suite']], by
        assert all(x == [['Un'], [], ['Un']] for x in by[2:7]), by
        await pg.click('#pendlg button.save'); await pg.wait_for_function(f"!{M}.state.saving && !{M}.state.items.some(i => Object.keys(i.edits).length)", timeout=60000)
        t = await pg.evaluate(f"{M}.state.items.slice(0, 2).map(i => i.meta.tags.join() + (i.meta.title || ''))"); assert 'Un,Pendant' in t[0] and 'Avant' in t[0] and 'Un,Apres' in t[1], t
        assert not errs, errs; print('t_savequeue OK'); await b.close()
asyncio.run(main())
