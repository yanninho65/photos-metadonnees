"""Online version: manifest, service worker, installability and offline reload.
Needs the site laid out as on GitHub Pages (index.html + web/*), e.g.:
  mkdir -p /tmp/site && cp dist/Photos-metadonnees.html /tmp/site/index.html && cp web/* /tmp/site/
  (cd /tmp/site && python3 -m http.server 8766 &) ; python3 tests/e2e/t_install.py"""
import asyncio, sys, tempfile
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8766/'

async def main():
    async with async_playwright() as p:
        # A persistent (non-incognito) profile: Chrome never offers installation in incognito.
        ctx = await p.chromium.launch_persistent_context(tempfile.mkdtemp(), executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await ctx.new_page()
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL)
        await pg.wait_for_function("navigator.serviceWorker.ready.then(() => true)", timeout=60000)
        await pg.wait_for_function("!document.querySelector('#btn-install').classList.contains('hidden')", timeout=30000)
        cdp = await ctx.new_cdp_session(pg)
        assert (await cdp.send('Page.getAppManifest')).get('errors') == []
        assert (await cdp.send('Page.getInstallabilityErrors'))['installabilityErrors'] == []
        await pg.reload(); await pg.wait_for_function('window.__photoMeta')
        assert await pg.evaluate('!!navigator.serviceWorker.controller')
        await ctx.set_offline(True)
        await pg.reload(); await pg.wait_for_function('window.__photoMeta', timeout=60000)
        assert await pg.evaluate("__photoMeta.engines().then(() => 'ready')") == 'ready'
        assert not errs, errs
        print('OK install (manifest, service worker, install button, offline)')
        await ctx.close()
asyncio.run(main())
