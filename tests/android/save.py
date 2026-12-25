"""Real Android (emulator): saving photos shows a notification with its progress (permission asked then) and goes on once the app is left, from its very start.
Usage: python3 tests/android/save.py app.apk   (adb device ready). Started by .github/workflows/android-test.yml."""
import json, os, random, re, subprocess, sys, tempfile, time, urllib.request
import websocket
from PIL import Image
APK, PKG, N = sys.argv[1], 'com.yann.photosmeta', 150
def sh(*a, check=False): return subprocess.run(['adb', *a], capture_output=True, text=True, check=check).stdout
def note():
    d = sh('shell', 'dumpsys', 'notification', '--noredact')
    return ' | '.join(' : '.join(re.findall(r'android\.(?:title|text)=String \((.*?)\)\n', b)) for b in d.split('NotificationRecord(') if f'pkg={PKG}' in b)
def page(js):
    sh('forward', 'tcp:9333', 'localabstract:webview_devtools_remote_' + sh('shell', 'pidof', PKG).strip())
    t = json.load(urllib.request.urlopen('http://localhost:9333/json', timeout=20))
    ws = websocket.create_connection([x for x in t if 'index.html' in x['url']][0]['webSocketDebuggerUrl'], suppress_origin=True, timeout=60)
    ws.send(json.dumps({'id': 1, 'method': 'Runtime.evaluate', 'params': {'expression': js, 'awaitPromise': True, 'returnByValue': True}}))
    while True:
        r = json.loads(ws.recv())
        if r.get('id') == 1: ws.close(); return r['result'].get('result', {}).get('value', r)
sh('root'); time.sleep(3); sh('wait-for-device')
with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, 'Save'); os.mkdir(p)
    for i in range(N):
        im = Image.new('RGB', (8, 6)); im.putdata([tuple(random.randrange(256) for _ in range(3)) for _ in range(48)]); im.resize((1600, 1200)).save(f'{p}/SAVE_{i:03}.jpg', quality=90)
    sh('push', p, '/sdcard/DCIM/', check=True)
sh('shell', 'content', 'call', '--method', 'scan_volume', '--uri', 'content://media', '--arg', 'external_primary')
sh('install', '-r', '-g', APK); sh('shell', 'appops', 'set', PKG, 'MANAGE_EXTERNAL_STORAGE', 'allow')
N13 = 'android.permission.POST_NOTIFICATIONS'; sh('shell', 'pm', 'revoke', PKG, N13); sh('shell', 'pm', 'clear-permission-flags', PKG, N13, 'user-set', 'user-fixed')
sh('shell', 'am', 'start', '-W', '-n', PKG + '/.MainActivity')
mine = "__photoMeta.state.items.filter(i => i.name.startsWith('SAVE_'))"
for _ in range(60):
    time.sleep(5)
    try: n = page(f'window.__photoMeta ? {mine}.length : 0')
    except Exception as e: n = repr(e)
    if n == N: break
print('photos', n, flush=True); assert n == N
# Thousands of photos at once: no limit of Android's in the way
r = page(f"(async () => {{ const u = {mine}.map(i => i.src.media); return window.PhotosMetaApk.writeAccess(Array.from({{ length: 8000 }}, (_, i) => u[i % u.length])); }})()"); print('8000 at once', r, flush=True); assert r is True, r
left = lambda: page(f"{mine}.filter(i => Object.keys(i.edits).length).length")
page(f"(() => {{ const l = {mine}; for (const it of l) __photoMeta.setEdit(it, 'title', 'Essai'); __photoMeta.afterEdit(l); void __photoMeta.saveAll(); }})()")
seen, allowed = [], False
for i in range(120):
    page("(() => { const b = [...document.querySelectorAll('dialog[open] .sheetbtn')].find(b => b.textContent.trim().startsWith('Enregistrer')); if (b) b.click(); })()") if i < 40 else None
    # Android's own question
    x = sh('exec-out', 'uiautomator', 'dump', '/dev/tty'); m = re.search(r'text="(?:Allow|Autoriser)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x)
    if i % 10 == 9: print('screen', [w for w in re.findall(r' text="([^"]+)"', x)][:12], flush=True)
    if m: allowed = True; l, t0, r, b0 = map(int, m.groups()); print('allow', flush=True); sh('shell', 'input', 'tap', str((l + r) // 2), str((t0 + b0) // 2))
    t = note()
    if t and (not seen or seen[-1] != t): seen.append(t); print(t, flush=True)
    if allowed and 'Enregistrement des photos' in t: break # as soon as the notification is there
    time.sleep(1)
assert any('Enregistrement des photos' in t for t in seen), seen
a = left(); sh('shell', 'input', 'keyevent', 'KEYCODE_HOME'); print('left the app with', a, 'to save', flush=True)
for _ in range(90):
    time.sleep(2); t = note()
    if t and seen[-1] != t: seen.append(t); print(t, flush=True)
    if 'Enregistrement terminé' in t: break
b = left(); print('to save', b); assert a > 0 and b == 0 and 'Enregistrement terminé' in seen[-1], (a, b, seen[-1])
print('OK save')
