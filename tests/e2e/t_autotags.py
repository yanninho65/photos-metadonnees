"""Automatic keywords (Paramètres): start of the keyword per field; filling a field follows in the keywords; undo; « Vérifier »
lists the photos where they differ (a deeper keyword is right, its parent must be there too), both corrections; saved in the library; the start follows a rename."""
import asyncio, base64, io, sys
from PIL import Image
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
B = io.BytesIO(); Image.new('RGB', (300, 200), (90, 140, 180)).save(B, format='JPEG')
LOAD = """async (b) => { const root = await navigator.storage.getDirectory(); try { await root.removeEntry('auto', { recursive: true }); } catch {}
  const d = await root.getDirectoryHandle('auto', { create: true });
  for (const n of ['ok', 'deep', 'wrong', 'none', 'empty', 'authors']) { const w = await (await d.getFileHandle(n + '.jpg', { create: true })).createWritable(); await w.write(Uint8Array.from(atob(b), c => c.charCodeAt(0))); await w.close(); }
  window.__dir = d; await __photoMeta.loadFolder(d); }"""
SET = """async () => { const m = __photoMeta, by = n => m.state.items.find(i => i.name === n + '.jpg'), pl = (city, country = '') => ({ sublocation: '', city, state: '', country, countryCode: '' });
  const put = (n, place, tags, author) => { const it = by(n); if (place) m.setEdit(it, 'place', place); m.setEdit(it, 'tags', tags); if (author) m.setEdit(it, 'author', author); };
  put('ok', pl('Paris'), ['Ville/paris', 'Vacances']); put('deep', pl('Paris'), ['Ville/Paris/Paris 15']); put('wrong', pl('Paris'), ['Ville/Nantes', 'Vacances']);
  put('none', pl('Paris'), []); put('empty', null, ['Ville/Nantes']); put('authors', null, ['Auteur/Yann'], ['Yann', 'Marine']);
  m.afterEdit(m.state.items); await m.saveAll(); }"""
PROBS = "() => Object.fromEntries(__photoMeta.findProblems(__photoMeta.state.items).groups.filter(g => g.k.startsWith('auto-')).map(g => [g.k, g.list.map(e => e.it.name).sort()]))"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1300, 'height': 900}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await auto_ask(pg)
        await pg.goto(URL); await pg.wait_for_function('window.__photoMeta'); await pg.evaluate(LOAD, base64.b64encode(B.getvalue()).decode())
        await pg.evaluate(SET); await pg.wait_for_function("__photoMeta.state.items.every(i => !Object.keys(i.edits).length) && !__photoMeta.state.loading && !__photoMeta.state.saving", timeout=90000)
        tags = lambda n: pg.evaluate("n => __photoMeta.cur(__photoMeta.state.items.find(i => i.name === n + '.jpg'), 'tags')", n)
        pick = lambda n: pg.evaluate("n => { const m = __photoMeta; m.state.selected.clear(); m.state.selected.add(m.state.items.find(i => i.name === n + '.jpg').id); m.renderPanel(); }", n)
        assert await pg.evaluate(PROBS) == {}
        # Settings
        await pg.evaluate('void __photoMeta.openAutoTags()'); await pg.wait_for_selector('#autotagdlg[open]')
        assert await pg.evaluate("document.activeElement.id") == 'autotagdlg' # no field with the focus: no keyboard on the phone
        await pg.evaluate("document.querySelector('#autotagdlg').close()")
        await pg.click('#btn-more'); await pg.click('#moredlg [data-act="autotags"]'); await pg.wait_for_selector('#autotagdlg[open]')
        async def start(k, v): await pg.fill(f'#autotagdlg textarea[data-k="{k}"]', v); await pg.dispatch_event(f'#autotagdlg textarea[data-k="{k}"]', 'change')
        await start('city', ' Ville / '); await start('author', 'Auteur')
        assert await pg.input_value('#autotagdlg textarea[data-k="city"]') == 'Ville'
        assert await pg.evaluate("__photoMeta.lib().autotags.city.p") == 'Ville'
        assert '4 photos' in await pg.inner_text('#autotagdlg [data-k="check"]'), await pg.inner_text('#autotagdlg')
        await pg.screenshot(path='tests/output/autotags.png')
        assert await pg.evaluate(PROBS) == {'auto-city': ['deep.jpg', 'none.jpg', 'wrong.jpg'], 'auto-author': ['authors.jpg']}, await pg.evaluate(PROBS)
        # Vérifier: keep the keyword or the field
        await pg.click('#autotagdlg [data-k="check"]'); await pg.wait_for_selector('#checkdlg [data-k="auto-city"]'); await pg.wait_for_timeout(300)
        await pg.screenshot(path='tests/output/autotags_check.png')
        await pg.click('#checkdlg [data-k="auto-city"] li:has-text("wrong.jpg") button[data-k="field"]')
        assert await tags('wrong') == ['Ville/Nantes', 'Vacances']
        assert await pg.evaluate("__photoMeta.cur(__photoMeta.state.items.find(i => i.name === 'wrong.jpg'), 'place').city") == 'Nantes'
        await pg.click('#checkdlg [data-k="auto-city"] li:has-text("none.jpg") button[data-k="fix"]'); assert await tags('none') == ['Ville/Paris']
        # The deeper keyword stays, its parent is added
        await pg.click('#checkdlg [data-k="auto-city"] button[data-k="fix"]'); assert await tags('deep') == ['Ville/Paris/Paris 15', 'Ville/Paris'], await tags('deep')
        await pg.click('#checkdlg [data-k="auto-author"] button[data-k="fix"]'); assert await tags('authors') == ['Auteur/Yann', 'Auteur/Marine']
        assert await pg.evaluate(PROBS) == {}
        # A change of the setting is seen by Vérifier at once
        await pg.evaluate("delete __photoMeta.lib().autotags.author"); assert await pg.evaluate(PROBS) == {}
        await pg.keyboard.press('Escape')
        # Filling the field in the panel; undoing it brings the file's keyword back
        async def city(v):
            f = pg.locator('#panel section[data-title="Localisation"]'); await f.locator('textarea[placeholder="Ville"]').fill(v); await f.locator('button:has-text("Appliquer")').first.click()
        await pg.evaluate("(() => { const m = __photoMeta, it = m.state.items.find(i => i.name === 'deep.jpg'); m.setEdit(it, 'tags', it.meta.tags); m.afterEdit([it]); })()")
        await pick('deep'); await city('Nantes'); assert await tags('deep') == ['Ville/Nantes'], await tags('deep')
        await city('Paris'); assert await tags('deep') == ['Ville/Paris/Paris 15']
        assert await pg.evaluate("Object.keys(__photoMeta.state.items.find(i => i.name === 'deep.jpg').edits).length") == 0
        await city('A/B'); assert await tags('deep') == ['Ville/A-B']; assert await pg.evaluate(PROBS) == {}
        # Filled where only a deeper keyword exists: the parent comes
        r = await pg.evaluate("""() => { const m = __photoMeta, it = m.state.items.find(i => i.name === 'empty.jpg'); m.setEdit(it, 'tags', ['Ville/Italie/Rome/Centre']); m.setEdit(it, 'place', { sublocation: '', city: 'Rome', state: '', country: '', countryCode: '' }); const t = m.cur(it, 'tags'); it.edits = {}; m.afterEdit([it]); return t; }""")
        assert r == ['Ville/Italie/Rome/Centre', 'Ville/Italie/Rome'], r
        await pg.evaluate("(() => { const m = __photoMeta, it = m.state.items.find(i => i.name === 'deep.jpg'); m.undoChange(it, { f: 'place' }); m.afterEdit([it]); })()")
        assert await pg.evaluate("Object.keys(__photoMeta.state.items.find(i => i.name === 'deep.jpg').edits).length") == 0
        await pick('ok'); await city('Lyon'); assert await tags('ok') == ['Vacances', 'Ville/Lyon']
        await city(''); assert await tags('ok') == ['Vacances']
        # Year from the date; two fields under the same start
        r = await pg.evaluate("""() => { const m = __photoMeta, L = m.lib().autotags, it = m.state.items.find(i => i.name === 'empty.jpg'), t = Date.now(); L.year = { t, p: 'Année' }; L.country = { t, p: 'Lieux' }; L.city = { t, p: 'Lieux' }; m.libBump();
          m.setEdit(it, 'date', '2026:05:03 10:00:00'); m.setEdit(it, 'place', { sublocation: '', city: 'Rome', state: '', country: 'Italie', countryCode: 'IT' }); return m.cur(it, 'tags'); }""")
        assert sorted(r) == ['Année/2026', 'Lieux/Italie', 'Lieux/Rome', 'Ville/Nantes'], r
        assert 'empty.jpg' not in str(await pg.evaluate(PROBS))
        # Kept in the browser with the library
        await pg.wait_for_timeout(600); assert await pg.evaluate("__photoMeta.libStored().then(l => l.autotags.author || null)") is None
        c = await b.new_context(viewport={'width': 380, 'height': 800}, is_mobile=True, has_touch=True); m = await c.new_page(); m.on('pageerror', lambda e: errs.append(str(e)))
        await m.goto(URL); await m.wait_for_function('window.__photoMeta'); await m.evaluate('__photoMeta.openAutoTags()'); await m.wait_for_selector('#autotagdlg[open]')
        assert await m.evaluate("(() => { const d = document.querySelector('#autotagdlg'); return d.scrollWidth <= d.clientWidth + 1; })()"); await m.screenshot(path='tests/output/autotags_phone.png')
        assert not errs, errs
        await b.close(); print('t_autotags OK')
asyncio.run(main())
