"""Library and online backup: two browser profiles (two "devices") share one Apps Script backend.
The backend is the real apps-script/Code.gs run by tests/e2e/mock_apps_script.mjs (started here);
requests to script.google.com are routed to it.
Device A: connects through the Library window, adds a keyword and an author, saves a place template
and a rename template. The sheets must show them (keywords as a tree). Device B: set up with the
configuration link, gets everything, applies the place template in one click, uses the rename
template, deletes a keyword; device A then sees the deletion. Also checks that "Copie des
originaux" is off by default."""
import asyncio, json, subprocess, sys, time, urllib.request, urllib.parse
from playwright.async_api import async_playwright
from ask import auto_ask
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/Photos-metadonnees.html'
SCRIPT = 'https://script.google.com/macros/s/TEST/exec'
KEY = 'test-key'
NAMES = ['IMG_0001.heic', 'PHOTO_0003.jpg']

def sec(title):
    return f'#panel section:has(h3:text-is("{title}"))'

def sheet(name):
    with urllib.request.urlopen('http://localhost:8767/sheet?name=' + urllib.parse.quote(name)) as r:
        return json.load(r)

async def forward(route):
    req = route.request
    r = await route.fetch(url='http://localhost:8767/', method=req.method, post_data=req.post_data)
    await route.fulfill(response=r)

async def device(b, logs, url=URL):
    ctx = await b.new_context(viewport={'width': 1400, 'height': 1000})
    await ctx.route('https://script.google.com/**', forward)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
    await pg.goto(url)
    await pg.wait_for_function('window.__photoMeta')
    return ctx, pg

async def open_folder(pg, name):
    await pg.evaluate("""async ([names, name]) => {
        const root = await navigator.storage.getDirectory();
        try { await root.removeEntry(name, { recursive: true }); } catch {}
        const d = await root.getDirectoryHandle(name, { create: true });
        for (const n of names) {
            const buf = await (await fetch('fixtures/' + n)).arrayBuffer();
            const fh = await d.getFileHandle(n, { create: true }); const w = await fh.createWritable(); await w.write(buf); await w.close();
        }
        await __photoMeta.loadFolder(d); }""", [NAMES, name])
    await pg.wait_for_function("document.querySelector('#status').textContent.includes('2 photos')", timeout=90000)

async def unfold(pg):  # one button: « Tout déplier » when something is folded
    if await pg.locator('#libdlg button[title="Tout déplier"]').count(): await pg.click('#libdlg button[title="Tout déplier"]')

async def lib_go(pg, label):
    await pg.evaluate("__photoMeta.openLibrary()")
    await pg.click(f'#libdlg .libtile:has-text("{label}")')

async def sheet_do(pg, row_selector, action):
    await pg.click(row_selector + ' .more')
    await pg.click(f'dialog.sheet[open] .sheetbtn:has-text("{action}")')

async def answer_save(pg, save):
    # "Enregistrer ce changement ?" asked after a keyword change in the library
    await pg.click('dialog.sheet[open] .sheetbtn:has-text("Enregistrer ce changement")' if save else 'dialog.sheet[open] .sheetbtn.cancel')
    await pg.wait_for_selector('dialog.sheet[open]', state='detached')

async def synced(pg):
    await pg.wait_for_function("document.querySelector('#btn-lib').dataset.sync === 'ok'", timeout=20000)

async def main():
    srv = subprocess.Popen(['node', 'tests/e2e/mock_apps_script.mjs', KEY, '8767'], stdout=subprocess.PIPE)
    srv.stdout.readline()
    logs = []
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

            # ---- Device A
            ctxA, a = await device(b, logs)
            assert not await a.is_checked('#opt-backup'), 'Copie des originaux must be off by default'
            await a.click('#btn-more'); await a.click('#btn-lib')
            await a.screenshot(path='tests/output/library_home.png')
            await a.click('#libdlg .libtile:has-text("Sauvegarde en ligne")')
            await a.screenshot(path='tests/output/library_sync_setup.png')
            await a.click('#libdlg details summary:has-text("Clé")')
            await a.fill('#libdlg details input', KEY)
            await a.fill('#libdlg input[type=url]', SCRIPT)
            await a.click('#libdlg button:has-text("Connecter")')
            await synced(a)
            assert 'Sauvegardée en ligne' in await a.inner_text('#libdlg .libstatus')
            await a.click('#libdlg button[title="Fermer"]')

            await open_folder(a, 'libA')
            await a.keyboard.press('Control+a')
            await a.fill(f'{sec("Mots-clés")} textarea', 'Lieux/France/Paris; Événements/Noël')
            await a.press(f'{sec("Mots-clés")} textarea', 'Enter')
            await a.fill(f'{sec("Auteur et droits")} textarea >> nth=0', 'Yann Blanché')
            await a.press(f'{sec("Auteur et droits")} textarea >> nth=0', 'Tab')
            # Place template
            await a.fill(f'{sec("Localisation")} textarea[placeholder^="Lieu précis"]', 'Tour Eiffel')
            await a.fill(f'{sec("Localisation")} textarea[placeholder="Ville"]', 'Paris')
            await a.fill(f'{sec("Localisation")} textarea[placeholder="Pays"]', 'France')
            await a.fill(f'{sec("Localisation")} textarea[placeholder^="Code pays"]', 'FR')
            await a.fill(f'{sec("Localisation")} input[placeholder="Latitude"]', '48.8584')
            await a.fill(f'{sec("Localisation")} input[placeholder="Longitude"]', '2.2945')
            await a.click(f'{sec("Localisation")} button:has-text("Modèle")')
            await a.fill('dialog.asktext[open] textarea', 'Tour Eiffel'); await a.click('dialog.asktext[open] [data-k=ok]')
            await a.wait_for_function("__photoMeta.lib().places['Tour Eiffel']")
            await a.click('dialog.sheet[open] .sheetbtn:has-text("150 m")'); await a.wait_for_function("__photoMeta.lib().places['Tour Eiffel'].r === 150")
            # Rename template
            await a.fill(f'{sec("Renommer")} .pattern', '[AAAA]-[MM]-[JJ] Voyage [n]')
            await a.fill(f'{sec("Renommer")} input[type=number]', '5')
            await a.dispatch_event(f'{sec("Renommer")} input[type=number]', 'input')
            await a.click(f'{sec("Renommer")} button:has-text("Modèle")')
            await a.fill('dialog.asktext[open] textarea', 'Voyage'); await a.click('dialog.asktext[open] [data-k=ok]')
            await a.wait_for_function("__photoMeta.lib().renames['Voyage']")
            await a.wait_for_timeout(500)
            await synced(a)

            kw = sheet('Mots-clés')
            rows = ['|'.join(r).rstrip('|') for r in kw[1:]]
            print('Mots-clés sheet:', rows)
            assert rows == ['Événements', '|Noël', 'Lieux', '|France', '||Paris'], rows
            assert sheet('Auteurs')[1:] == [['Yann Blanché']]
            assert sheet('Modèles de lieux')[1] == ['Tour Eiffel', 'Tour Eiffel', 'Paris', '', 'France', 'FR', '48.8584', '2.2945', '']
            assert sheet('Modèles de renommage')[1] == ['Voyage', '[AAAA]-[MM]-[JJ] Voyage [n]', '5']

            await lib_go(a, 'Mots-clés')
            await unfold(a)
            await a.screenshot(path='tests/output/library_tags.png')
            # Usage in the open folder, "Dans le dossier ouvert", "Voir les photos"
            assert await a.inner_text('#libdlg .node:has(> .lbl:text-matches("^Paris$")) .use') == '2 photos'
            await a.click('#libdlg .seg button:has-text("Dans le dossier ouvert")')
            assert await a.is_visible('#libdlg .node:has(> .lbl:text-matches("^Noël$"))')
            await a.evaluate("__photoMeta.state.selected.clear()")
            await a.click('#libdlg .node:has(> .lbl:text-matches("^Paris$")) .use')
            assert not await a.is_visible('#libdlg')
            assert 'Lieux/France/Paris' in await a.inner_text('#pickbar')
            assert await a.evaluate("__photoMeta.state.selected.size") == 2
            await a.click('#pickbar [data-k=all]')
            assert await a.is_hidden('#pickbar')
            await lib_go(a, 'Mots-clés')
            await a.click('#libdlg .seg button:has-text("Tous")')
            await a.click('#libdlg button[title="Fermer"]')

            # ---- Device B, set up with the configuration link
            link = URL + '#sync=' + urllib.parse.quote(SCRIPT, safe='') + '&cle=' + KEY
            # Branches never compared (« Analyser les mots-clés »), typed on device A: in the backup, found on device B
            await a.evaluate("__photoMeta.openTagAudit()"); await a.fill('#tagauditdlg [data-k="a"]', 'Personnes'); await a.fill('#tagauditdlg [data-k="b"]', 'Auteur')
            await a.dispatch_event('#tagauditdlg [data-k="add"]', 'click'); await a.click('#tagauditdlg .frow button:has-text("Fermer")')
            await a.wait_for_timeout(4500)
            assert ['Ne pas comparer', 'Personnes ; Auteur'] in sheet('Mots-clés automatiques'), sheet('Mots-clés automatiques')
            ctxB, bp = await device(b, logs, link)
            await bp.wait_for_function("Object.values(__photoMeta.lib().autotags).some(e => e.a === 'Personnes' && e.b === 'Auteur')", timeout=20000)
            await synced(bp)
            assert '#' not in bp.url, 'the configuration link must be removed from the address'
            lib = await bp.evaluate("__photoMeta.lib()")
            assert 'Lieux/France/Paris' in lib['tags'] and 'Yann Blanché' in lib['authors'], lib
            await open_folder(bp, 'libB')
            await bp.keyboard.press('Control+a')
            await lib_go(bp, 'Lieux'); await bp.click('#libdlg li:has(b:text-is("Tour Eiffel")) button[title="Actions"]')
            await bp.click('dialog.sheet[open] .sheetbtn:has-text("Appliquer à la sélection")')
            # A place that has a keyword of its name: the answer and the known places go to the backup
            for _ in range(8): # the widest first; new names: no keyword wanted
                await bp.wait_for_timeout(300)
                for q in ['dialog.sheet[open] .sheetbtn:has-text("Lieux/France/Paris")', 'dialog.sheet[open]:has-text("Pays « France »") .sheetbtn:has-text("Ne plus demander")', '#newtagdlg [data-k=no]']:
                    if await bp.locator(q).count(): await bp.click(q); break
            await bp.wait_for_timeout(4500)
            rows = sheet('Mots-clés automatiques'); assert ['Ville → mot-clé', 'Paris → Lieux/France/Paris'] in rows and ['Ville connue', 'Paris'] in rows and ['Lieu connu', 'Tour Eiffel'] in rows, rows
            edits = await bp.evaluate("__photoMeta.state.items.map(i => [i.edits.place, i.edits.gps])")
            for place, gps in edits:
                assert place == {'sublocation': 'Tour Eiffel', 'city': 'Paris', 'state': '', 'country': 'France', 'countryCode': 'FR'}, place
                assert gps == {'lat': 48.8584, 'lon': 2.2945, 'alt': None}, gps
            await bp.select_option(f'{sec("Renommer")} select.my-renames', 'Voyage')
            assert await bp.input_value(f'{sec("Renommer")} .pattern') == '[AAAA]-[MM]-[JJ] Voyage [n]'
            assert await bp.input_value(f'{sec("Renommer")} input[type=number]') == '5'
            await bp.screenshot(path='tests/output/library_panel.png', full_page=True)
            # Autocomplete offers the library's keywords
            opts = await bp.eval_on_selector_all('#dl-tags option', 'os => os.map(o => o.value)')
            assert 'Lieux/France' in opts and 'Événements/Noël' in opts, opts

            # Delete "Événements" (and Noël) from the library on B
            await lib_go(bp, 'Mots-clés')
            await sheet_do(bp, '#libdlg .node:has(> .lbl:text-matches("^Événements( [0-9]+)?$"))', 'Supprimer')
            await bp.click('dialog.ask .sheetbtn.danger')
            await answer_save(bp, True)  # the saved change is backed up with the library
            await bp.wait_for_function("!__photoMeta.lib().tags['Événements/Noël'] || __photoMeta.lib().tags['Événements/Noël'].del")
            await bp.wait_for_timeout(500)
            await synced(bp)
            assert [r[0] for r in sheet('Mots-clés')[1:]] == ['Lieux', '', ''], sheet('Mots-clés')

            # Device A picks up the deletion; re-opening its folder does not bring the keyword back
            assert await a.evaluate("__photoMeta.syncNow()")
            assert await a.evaluate("__photoMeta.lib().tags['Événements/Noël'].del") == 1
            assert await a.evaluate("JSON.stringify(__photoMeta.lib().tags['Événements'].rule)") == '{"to":null,"kids":null}'

            # ---- Library editor on device A (photos of the open folder have Lieux/France/Paris)
            a.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
            await auto_ask(a)
            node = lambda name: f'#libdlg .tree .node:has(> .lbl:text-matches("^{name}( [0-9]+)?$"))'
            await lib_go(a, 'Mots-clés')
            for t in ['Animaux/Tigre', 'Lion']:
                await a.click('#libdlg .dock [data-k=add]'); await a.fill('#addtagdlg input[type=search]', t); await a.screenshot(path='tests/output/addtag.png'); await a.click('#addtagdlg [data-k=ok]'); await a.click('dialog[open] .sheetbtn:has-text("Mot-clé")')
            # Group: put Lion under Animaux with the move button
            await a.evaluate("__photoMeta.libPut('autotags', 'lien|state|savane', { tag: 'Lion', s: 'Région → mot-clé', p: 'Savane → Lion' })") # a place that gives this keyword follows it
            await sheet_do(a, node('Lion'), 'Déplacer')
            await a.click('#movetagdlg label[title="Animaux"]'); await a.click('#movetagdlg [data-k=ok]')
            await answer_save(a, False)
            link = await a.evaluate("__photoMeta.lib().autotags['lien|state|savane']"); print('link', link); assert link['tag'] == 'Animaux/Lion' and link['p'] == 'Savane → Animaux/Lion', link
            assert await a.evaluate("!!__photoMeta.lib().tags['Animaux/Lion'] && __photoMeta.lib().tags['Lion'].del === 1")
            await unfold(a)
            await a.screenshot(path='tests/output/library_editor.png')
            # Rename a parent level: every keyword below follows, and the open photos too (confirmed)
            await sheet_do(a, node('Lieux'), 'Renommer')
            await a.fill('#libdlg .inline textarea', 'Endroits'); await a.press('#libdlg .inline textarea', 'Enter')
            await answer_save(a, False)
            tags = await a.evaluate("Object.keys(__photoMeta.lib().tags).filter(k => !__photoMeta.lib().tags[k].del).sort()")
            assert 'Endroits/France/Paris' in tags and 'Lieux/France/Paris' not in tags, tags
            photo_tags = await a.evaluate("__photoMeta.state.items.map(i => i.edits.tags)")
            assert all('Endroits/France/Paris' in t and 'Lieux/France/Paris' not in t for t in photo_tags), photo_tags
            # Drag and drop: Tigre onto France
            await a.drag_and_drop(node('Tigre'), node('France'))
            await answer_save(a, False)
            assert await a.evaluate("!!__photoMeta.lib().tags['Endroits/France/Tigre'] && __photoMeta.lib().tags['Animaux/Tigre'].del === 1")
            # Ungroup Animaux: Lion goes up one level
            await sheet_do(a, node('Animaux'), 'Dégrouper')
            await answer_save(a, False)
            await a.wait_for_function("!!__photoMeta.lib().tags['Lion'] && !__photoMeta.lib().tags['Lion'].del && __photoMeta.lib().tags['Animaux/Lion'].del === 1", timeout=5000)
            # Collapse / expand
            await a.click('#libdlg button[title="Tout replier"]')
            assert not await a.is_visible(node('Paris'))
            await a.click(node('Endroits') + ' .tw'); await a.click(node('France') + ' .tw')
            assert await a.is_visible(node('Paris'))
            # Author rename, applied to the open photos
            await lib_go(a, 'Auteurs')
            await sheet_do(a, '#libdlg ul.flat li:has-text("Yann Blanché")', 'Renommer')
            await a.fill('#libdlg .inline textarea', 'Y. Blanché'); await a.press('#libdlg .inline textarea', 'Enter')
            assert await a.evaluate("__photoMeta.state.items.every(i => i.edits.author[0] === 'Y. Blanché')")
            # Place template: edit the city, rename the template
            await lib_go(a, 'Lieux')
            await sheet_do(a, '#libdlg ul.flat li:has-text("Tour Eiffel")', 'Modifier')
            await a.fill('#libdlg .tform label:has-text("Nom") input', 'Eiffel')
            await a.fill('#libdlg .tform label:has-text("Ville") input', 'Paris 7e')
            await a.click('#libdlg .tform button:has-text("Enregistrer")')
            pl = await a.evaluate("__photoMeta.lib().places")
            assert pl['Tour Eiffel'].get('del') == 1 and pl['Eiffel']['city'] == 'Paris 7e' and pl['Eiffel']['gps']['lat'] == 48.8584, pl
            await lib_go(a, 'Modèles de renommage')
            await sheet_do(a, '#libdlg ul.flat li:has-text("Voyage")', 'Modifier')
            await a.fill('#libdlg .tform label:has-text("Compteur") input', '10')
            await a.click('#libdlg .tform button:has-text("Enregistrer")')
            assert await a.evaluate("__photoMeta.lib().renames['Voyage'].n") == 10
            await a.wait_for_timeout(500)
            assert await a.evaluate("__photoMeta.syncNow()")
            rows = ['|'.join(r).rstrip('|') for r in sheet('Mots-clés')[1:]]
            print('Mots-clés sheet after editing:', rows)
            assert rows == ['Endroits', '|France', '||Paris', '||Tigre', 'Lion'], rows
            assert [r[0] for r in sheet('Modèles de lieux')[1:]] == ['Eiffel']
            await bp.close(); await ctxB.close(); await ctxA.close()
            await b.close()
    finally:
        srv.terminate()
    errs = [l for l in logs if 'PAGEERROR' in l]
    assert not errs, errs
    print('OK library + online backup (two devices, sheets, place and rename templates, deletion)')

asyncio.run(main())
