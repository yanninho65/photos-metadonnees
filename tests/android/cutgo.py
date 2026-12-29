"""Real Android (emulator): a save goes on by itself to its end when Android ends the page (its process), then the whole app, the app left meanwhile;
opened in the middle, the app takes it over. Usage: python3 tests/android/cutgo.py app.apk   (adb device ready). Started by android-test.yml."""
import json, os, random, re, subprocess, sys, tempfile, time, urllib.request
import websocket
from PIL import Image
APK, PKG, N = sys.argv[1], 'com.yann.photosmeta', 240
def sh(*a, check=False): return subprocess.run(['adb', *a], capture_output=True, text=True, check=check).stdout
def page(js):
    sh('forward', 'tcp:9333', 'localabstract:webview_devtools_remote_' + sh('shell', 'pidof', PKG).strip())
    t = json.load(urllib.request.urlopen('http://localhost:9333/json', timeout=20))
    ws = websocket.create_connection([x for x in t if 'index.html' in x['url'] and 'nuit' not in x['url']][0]['webSocketDebuggerUrl'], suppress_origin=True, timeout=60)
    ws.send(json.dumps({'id': 1, 'method': 'Runtime.evaluate', 'params': {'expression': js, 'awaitPromise': True, 'returnByValue': True}}))
    while True:
        r = json.loads(ws.recv())
        if r.get('id') == 1: ws.close(); return r['result'].get('result', {}).get('value', r)
def log(): return sh('logcat', '-d', '-s', 'PhotosMetaNight', 'PhotosMetaJob', 'PhotosMeta', 'AndroidRuntime', 'ActivityManager')[-7000:]
def until(js, want, n=60):
    v = None
    for _ in range(n):
        try: v = page(js)
        except Exception as e: v = repr(e)
        if v == want: return v
        time.sleep(2)
    print(log(), flush=True); raise AssertionError((js, v, want))
def note():
    d = sh('shell', 'dumpsys', 'notification', '--noredact')
    return ' | '.join(' : '.join(re.findall(r'android\.(?:title|text)=String \((.*?)\)\n', b)) for b in d.split('NotificationRecord(') if f'pkg={PKG}' in b)
def written(t): return int(sh('shell', f'grep -l {t} /sdcard/DCIM/Cut/*.jpg | wc -l').strip() or 0)
def reach(t, n, secs=240):
    a, seen = 0, ''
    for i in range(secs):
        a, x = written(t), note()
        if x != seen: seen = x; print(a, x, flush=True)
        if a >= n: return a
        time.sleep(1)
    print(log(), flush=True); raise AssertionError((t, a, n))
def start(): sh('shell', 'am', 'start', '-W', '-n', PKG + '/.MainActivity')
def home(): sh('shell', 'input', 'keyevent', 'KEYCODE_HOME'); time.sleep(2)
def whole(): bad = [f for f in sh('shell', 'ls -l /sdcard/DCIM/Cut').splitlines() if re.search(r'\s0\s\d{4}-', f)]; assert not bad, bad
mine = "__photoMeta.state.items.filter(i => i.name.startsWith('CUT_'))"
def save(t):
    page(f"(() => {{ const l = {mine}; for (const it of l) __photoMeta.setEdit(it, 'title', '{t}'); __photoMeta.afterEdit(l); document.querySelector('#btn-save').click(); }})()")
    until("(() => { const b = [...document.querySelectorAll('dialog.ask[open] .sheetbtn')].find(b => b.textContent.includes('maintenant')); if (b) b.click(); return !!b; })()", True)
def kill(what):
    p = sh('shell', f"ps -A -o PID,NAME | grep -E '{what}'").split(); print('ended', p, flush=True); assert p
    for x in p[::2]: sh('shell', 'kill', '-9', x)
sh('root'); time.sleep(3); sh('wait-for-device')
with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, 'Cut'); os.mkdir(p)
    for i in range(N):
        im = Image.new('RGB', (8, 6)); im.putdata([tuple(random.randrange(256) for _ in range(3)) for _ in range(48)]); im.resize((1600, 1200)).save(f'{p}/CUT_{i:03}.jpg', quality=90)
    sh('push', p, '/sdcard/DCIM/', check=True)
sh('shell', 'content', 'call', '--method', 'scan_volume', '--uri', 'content://media', '--arg', 'external_primary')
sh('install', '-r', '-g', APK); sh('shell', 'appops', 'set', '--uid', PKG, 'MANAGE_EXTERNAL_STORAGE', 'allow'); start()
until(f'window.__photoMeta ? {mine}.length : 0', N); page("['faceAuto', 'checkAuto', 'dupAuto'].forEach(k => localStorage.setItem('pm.' + k, '0'))")
RENDER = 'webview.*sandboxed|sandboxed_process.*'
# The page ended by Android, twice, the app left
save('Essai-un'); a = reach('Essai-un', 5); home(); kill(RENDER); b = reach('Essai-un', a + 15); kill(RENDER)
reach('Essai-un', N); time.sleep(12); t = note(); print('end', t); assert 'interrompu' not in t and 'Enregistrement terminé' in t, t; whole()
start(); until(f"window.__photoMeta ? {mine}.filter(i => i.meta.title === 'Essai-un').length : 0", N); time.sleep(4); assert not page("!!document.querySelector('dialog[open]')")
# The app opened in the middle takes it over, without a question
save('Essai-deux'); a = reach('Essai-deux', 5); home(); kill(RENDER); a = reach('Essai-deux', a + 5); start(); time.sleep(20); a = written('Essai-deux')
print('opened', a, page("document.querySelector('#btn-save').innerText"), flush=True); reach('Essai-deux', N); until('__photoMeta.state.saving', False); assert not page("!!document.querySelector('dialog.sheet[open]')"); whole()
# The whole app ended: Android starts the service again (when it wishes: not checked to the end), at worst the app proposes the rest
save('Essai-trois'); a = reach('Essai-trois', 5); home(); kill(PKG + '$'); time.sleep(60); b = written('Essai-trois'); print('app ended', a, 'one minute later', b, note(), flush=True)
start(); until('window.__photoMeta ? __photoMeta.state.items.length > 0 : 0', True); time.sleep(25)
if page("(() => { const b = [...document.querySelectorAll('dialog[open] .sheetbtn')].find(b => b.textContent.includes('Reprendre')); if (b) b.click(); return !!b; })()"):
    print('proposed'); until("(() => { const b = [...document.querySelectorAll('dialog.ask[open] .sheetbtn')].find(b => b.textContent.includes('maintenant')); if (b) b.click(); return !!b; })()", True)
reach('Essai-trois', N); whole(); print('OK cutgo')
