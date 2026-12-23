"""Questions of the page (askSheet: dialog.ask) answered as the browser's own dialogs are in the tests.
await auto_ask(pg, answer) before or after goto; answer(text) → True: the action, False: the other button (default: always the action)."""
JS = """(() => { const seen = new WeakSet(); const look = () => { for (const d of document.querySelectorAll('dialog.ask[open]')) { if (seen.has(d)) continue; seen.add(d);
  window.__askAnswer(d.querySelector('.sheethead').innerText).then(yes => { if (d.open) d.querySelector(yes ? '.sheetbtn:not(.cancel)' : '.sheetbtn.cancel').click(); }); } };
  new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'class'] }); })();"""
async def auto_ask(pg, answer=lambda text: True):
    await pg.expose_function('__askAnswer', lambda text: bool(answer(text)))
    await pg.add_init_script(JS)
    await pg.evaluate(JS) # page already open
