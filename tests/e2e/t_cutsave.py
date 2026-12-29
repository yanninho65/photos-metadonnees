"""A save cut short (app closed in the middle of a photo): proposed again when the app opens, the photo cut is put back as it was, the
rest is saved, all of it can be undone; a save stopped by the user, then the app closed; « Plus tard », « Abandonner »; a folder on a computer.
Usage: python3 tests/e2e/t_cutsave.py http://localhost:8765/apk.html"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/apk.html'
os.makedirs('tests/output', exist_ok=True)
N = 12
rows = [[i + 1, f'mock:DCIM/P{i:02}.jpg', 'DCIM/', f'P{i:02}.jpg', 'image/jpeg', 5631, 1766000000 + i, 0, 64, 48, 0, i + 1, {}] for i in range(N)]
INIT = 'window.__mockIndex = ' + json.dumps({'rows': rows, 'gone': [], 'excl': [], 'seq': N}) + '; window.__mockAll = true;'
DUMP = "() => [...__mockFs].filter(([k, f]) => f.data && k.startsWith('DCIM/')).map(([k, f]) => [k, [...f.data]])"
LOAD = "l => { for (const [k, d] of l) __mockFs.set(k, { data: new Uint8Array(d), mtime: 1766000000000 }); }"
# The n-th write leaves half a file, or goes to its end (whole), and the app stops there
CUT = """([n, whole]) => { const a = window.PhotosMetaApk, w = a.writeMedia.bind(a); let i = 0; a.writeMedia = async (m, b) => { if (++i < n) return w(m, b); if (i > n) return new Promise(() => {});
  const d = new Uint8Array(await b.arrayBuffer()); __mockFs.set(m.slice(5), { data: whole ? d : d.slice(0, 900), mtime: Date.now() }); window.__cut = 1; return new Promise(() => {}); }; }"""
Q = 'dialog.sheet[open]:has-text("Enregistrement interrompu")'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 384, 'height': 832}, is_mobile=True, has_touch=True)
        await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=INIT); errs = []
        fs = [None]
        async def opened():
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
            if fs[0]: await pg.add_init_script(f'({LOAD})({json.dumps(fs[0])})')
            await pg.goto(URL); await pg.wait_for_function(f'window.__photoMeta && __photoMeta.state.items.length === {N}'); return pg
        async def closed(pg): fs[0] = await pg.evaluate(DUMP); await pg.close(run_before_unload=False)
        edit = lambda pg, t: pg.evaluate("t => { const l = __photoMeta.state.items; for (const it of l) __photoMeta.setEdit(it, 'title', t); __photoMeta.afterEdit(l); }", t)
        async def save(pg): await pg.click('#btn-save'); await pg.click('dialog.ask[open] .sheetbtn:not(.cancel)')
        left = lambda pg: pg.evaluate("__photoMeta.state.items.filter(i => Object.keys(i.edits).length).length")
        done = lambda pg: pg.wait_for_function('!__photoMeta.state.saving && !document.body.classList.contains("dirty")', timeout=90000)
        titles = lambda pg, t: pg.evaluate("t => { const e = new TextEncoder().encode(t).toString(); return [...__mockFs].filter(([k, f]) => f.data && k.startsWith('DCIM/') && [...f.data].join().includes(e)).length; }", t)
        pg = await opened()
        await pg.evaluate("""async () => { const d = new Uint8Array(await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer()); for (const it of __photoMeta.state.items) __mockFs.set('DCIM/' + it.name, { data: d.slice(), mtime: 1766000000000 }); }""")
        start = await pg.evaluate(DUMP)
        # Cut in the middle of the 5th photo
        await pg.evaluate(CUT, [5, False]); await edit(pg, 'premier-titre'); await save(pg); await pg.wait_for_function('window.__cut', timeout=60000); await closed(pg)
        assert sum(len(d) == 900 for k, d in fs[0]) == 1
        pg = await opened(); await pg.wait_for_selector(Q); t = await pg.inner_text(Q); print(t); assert f'{N - 4} photos' in t and 'coupée' in t, t
        await pg.screenshot(path='tests/output/cut_offer.png')
        # Later: asked again at the next start, nothing lost
        await pg.click(Q + ' .cancel'); await closed(pg); pg = await opened(); await pg.wait_for_selector(Q); assert await pg.inner_text(Q) == t
        await pg.click(Q + ' .sheetbtn:has-text("Reprendre")'); await pg.click('dialog.ask[open] .sheetbtn:not(.cancel)'); await done(pg)
        assert await titles(pg, 'premier-titre') == N, await titles(pg, 'premier-titre')
        # All of it undone at once, the beginning too
        assert f'{N} fichiers' in await pg.evaluate("__photoMeta.undoText()"), await pg.evaluate("__photoMeta.undoText()")
        await pg.evaluate("__photoMeta.undoLast(); 0"); await pg.click('dialog.ask[open] .sheetbtn:not(.cancel)'); await pg.wait_for_selector('.toast:has-text("Enregistrement annulé")', timeout=60000)
        assert sorted(await pg.evaluate(DUMP)) == sorted(start)
        await closed(pg); pg = await opened(); await pg.wait_for_timeout(800); assert not await pg.locator(Q).count()
        # The photo was written whole, but the app stopped before knowing it
        await pg.evaluate(CUT, [3, True]); await edit(pg, 'deuxieme'); await save(pg); await pg.wait_for_function('window.__cut', timeout=60000); await closed(pg)
        pg = await opened(); await pg.wait_for_selector(Q); t = await pg.inner_text(Q); assert f'{N - 3} photos' in t and 'coupée' not in t, t
        await pg.click(Q + ' .sheetbtn.danger'); await pg.wait_for_timeout(300); assert await titles(pg, 'deuxieme') == 3
        await closed(pg); pg = await opened(); await pg.wait_for_timeout(800); assert not await pg.locator(Q).count()
        # Stopped by the user, one of the rest given up, one changed, then the app closed
        await edit(pg, 'troisieme'); await save(pg); await pg.wait_for_function("/^Arrêter · [2-9]/.test(document.querySelector('#btn-save').innerText)", timeout=60000, polling=5); await pg.click('#btn-save')
        await pg.wait_for_function('!__photoMeta.state.saving', timeout=60000); n = await left(pg); assert 1 < n < N, n
        await pg.evaluate("""() => { const l = __photoMeta.state.items.filter(i => Object.keys(i.edits).length); __photoMeta.setEdit(l[0], 'title', l[0].meta.title); __photoMeta.setEdit(l[1], 'title', 'autrement'); __photoMeta.afterEdit(l); }"""); await pg.wait_for_timeout(300)
        assert await left(pg) == n - 1; await closed(pg); pg = await opened(); await pg.wait_for_selector(Q); assert f'{n - 1} photo' in await pg.inner_text(Q)
        await pg.click(Q + ' .sheetbtn:has-text("Reprendre")'); await pg.click('dialog.ask[open] .sheetbtn:not(.cancel)'); await done(pg); assert await titles(pg, 'autrement') == 1 and await titles(pg, 'troisieme') == N - 2
        # Computer: a folder, the page closed during the save
        w = await ctx.new_page(); w.on('pageerror', lambda e: errs.append(str(e))); PC = URL.replace('apk.html', 'Photos-metadonnees.html')
        FOLDER = """async (make) => { const root = await navigator.storage.getDirectory(), dir = await root.getDirectoryHandle('coupe', { create: true }), d = await (await fetch('fixtures/PHOTO_0003.jpg')).arrayBuffer();
          if (make) for (let i = 0; i < 8; i++) { const f = await (await dir.getFileHandle(`a${i}.jpg`, { create: true })).createWritable(); await f.write(d); await f.close(); } await __photoMeta.loadFolder(dir); }"""
        ctx2 = await b.new_context(viewport={'width': 1300, 'height': 900})
        await w.close(); w = await ctx2.new_page(); w.on('pageerror', lambda e: errs.append(str(e)))
        await w.goto(PC); await w.wait_for_function('window.__photoMeta'); await w.evaluate(FOLDER, True); await edit(w, 'dossier'); await w.click('#btn-save')
        await w.wait_for_function("/^Arrêter · [3-6]/.test(document.querySelector('#btn-save').innerText)", timeout=60000, polling=5)
        # Another tab opened meanwhile proposes nothing
        w2 = await ctx2.new_page(); await w2.goto(PC); await w2.wait_for_function('window.__photoMeta'); await w2.wait_for_timeout(200); print('other tab', await w2.evaluate("__photoMeta.cut.left.size"), 'saving', await w.evaluate('__photoMeta.state.saving'))
        await w.close(run_before_unload=False); await w2.close()
        w = await ctx2.new_page(); w.on('pageerror', lambda e: errs.append(str(e))); await w.goto(PC); await w.wait_for_function('window.__photoMeta'); await w.evaluate(FOLDER, False)
        await w.wait_for_timeout(500) # queue read on its own
        if await w.evaluate("__photoMeta.cut.left.size"):
            await w.wait_for_selector(Q); print(await w.inner_text(Q)); await w.click(Q + ' .sheetbtn:has-text("Reprendre")'); await done(w)
        else: print('folder: save was over')
        await w.wait_for_function("!__photoMeta.state.saving && __photoMeta.state.items.every(i => i.meta.title === 'dossier' && !Object.keys(i.edits).length)", timeout=30000)
        assert not errs, errs
        await b.close(); print('t_cutsave OK')
if __name__ == "__main__": asyncio.run(main())
