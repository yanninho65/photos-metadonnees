"""Real Android (emulator): an analysis goes on once the app is left, screen off, and after Android ends the app.
Usage: python3 tests/android/background.py app.apk [minutes]   (adb device ready; pip install pillow websocket-client)
Started by .github/workflows/android-test.yml (on request)."""
import json, os, random, re, shutil, subprocess, sys, tempfile, time, urllib.request
import websocket
from PIL import Image
APK, MIN = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 8
PKG, N = 'com.yann.photosmeta', 30000
def sh(*a, check=False): return subprocess.run(['adb', *a], capture_output=True, text=True, check=check).stdout
def pid(): return sh('shell', 'pidof', PKG).strip()
def note():
    d = sh('shell', 'dumpsys', 'notification', '--noredact')
    m = [re.search(r'android\.text=String \((.*?)\)\n', b) for b in d.split('NotificationRecord(') if f'pkg={PKG}' in b]
    return ' | '.join(x.group(1) for x in m if x)
def count():
    m = re.search(r'Visages ([\d\s\u202f\u00a0]+?) /', note()); return int(re.sub(r'\D', '', m.group(1))) if m else None
def page(js):
    sh('forward', 'tcp:9333', 'localabstract:webview_devtools_remote_' + pid())
    t = json.load(urllib.request.urlopen('http://localhost:9333/json', timeout=20))
    ws = websocket.create_connection([x for x in t if 'index.html' in x['url']][0]['webSocketDebuggerUrl'], suppress_origin=True, timeout=60)
    ws.send(json.dumps({'id': 1, 'method': 'Runtime.evaluate', 'params': {'expression': js, 'awaitPromise': True, 'returnByValue': True}}))
    while True:
        r = json.loads(ws.recv())
        if r.get('id') == 1: ws.close(); return r['result'].get('result', {}).get('value', r)
def watch(what, minutes):
    print(f'--- {what}', flush=True); c = [count()]
    for i in range(minutes):
        time.sleep(60); c.append(count()); print(f'{i + 1} min: {c[-1]}   [{note()}]', flush=True)
    return c
sh('root'); time.sleep(3); sh('wait-for-device')
with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, 'Camera'); os.mkdir(p)
    for i in range(300):
        im = Image.new('RGB', (8, 6)); im.putdata([tuple(random.randrange(256) for _ in range(3)) for _ in range(48)])
        im.resize((960, 720)).save(f'{p}/IMG_{i:05}.jpg', quality=60)
    for i in range(300, N): shutil.copy(f'{p}/IMG_{i % 300:05}.jpg', f'{p}/IMG_{i:05}.jpg')
    sh('push', p, '/sdcard/DCIM/', check=True)
sh('shell', 'content', 'call', '--method', 'scan_volume', '--uri', 'content://media', '--arg', 'external_primary')
print(sh('install', '-r', '-g', APK), sh('shell', 'dumpsys', 'webviewupdate').split('\n')[1:4])
sh('shell', 'dumpsys', 'deviceidle', 'whitelist', '+' + PKG) # « batterie non restreinte »
sh('shell', 'am', 'start', '-W', '-n', PKG + '/.MainActivity')
for _ in range(60):
    time.sleep(10)
    try: n = page('window.__photoMeta ? __photoMeta.state.items.length : 0')
    except Exception as e: n = repr(e)
    print('photos', n, flush=True)
    if isinstance(n, int) and n >= N: break
page("void __photoMeta.facePending().then(l => __photoMeta.faceScanRun(l))")
for _ in range(30):
    time.sleep(5)
    if count(): break
print('on screen', count(), note())
bad = []
def judge(what, c):
    if any(b is None or a is None or b <= a for a, b in zip(c, c[1:])): bad.append(what)
sh('shell', 'input', 'keyevent', 'KEYCODE_HOME'); time.sleep(3); sh('shell', 'input', 'keyevent', 'KEYCODE_SLEEP')
judge('app left', watch('app left, screen off', MIN))
if not bad:
    r = [l.split()[1] for l in sh('shell', 'ps', '-A').split('\n') if 'webview' in l and 'sandboxed' in l]; print('renderers', r)
    for x in r: sh('shell', 'kill', '-9', x)
    time.sleep(60); judge('page ended', watch('page ended by the system', 2))
    sh('shell', 'kill', '-9', pid()); time.sleep(90); judge('app ended', watch('app ended by the system', 2))
    print(sh('logcat', '-d', '-s', 'PhotosMeta', 'PhotosMetaJob', 'PhotosMetaNight', 'AndroidRuntime')[-3000:])
print('FAILED: ' + ', '.join(bad) if bad else 'OK background'); sys.exit(bool(bad))
