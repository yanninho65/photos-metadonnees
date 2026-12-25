"""Real Android (emulator): the large view draws a photo with HDR or wide colours by itself under the page (HdrView.kt); the same
picture as the page's at the same place, window in the right colour mode. Usage: python3 tests/android/hdr.py app.apk (hdr1.jpg = an Ultra HDR photo)."""
import io, json, os, subprocess, sys, tempfile, time, urllib.request
import websocket
from PIL import Image, ImageChops, ImageStat
APK, PKG = sys.argv[1], 'com.yann.photosmeta'
def sh(*a, check=False): return subprocess.run(['adb', *a], capture_output=True, text=True, check=check).stdout
def page(js):
    sh('forward', 'tcp:9333', 'localabstract:webview_devtools_remote_' + sh('shell', 'pidof', PKG).strip())
    t = json.load(urllib.request.urlopen('http://localhost:9333/json', timeout=20))
    ws = websocket.create_connection([x for x in t if 'index.html' in x['url']][0]['webSocketDebuggerUrl'], suppress_origin=True, timeout=600)
    ws.send(json.dumps({'id': 1, 'method': 'Runtime.evaluate', 'params': {'expression': js, 'awaitPromise': True, 'returnByValue': True}}))
    while True:
        r = json.loads(ws.recv())
        if r.get('id') == 1: ws.close(); return r['result'].get('result', {}).get('value', r)
def shot(n):
    b = subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True).stdout
    open(os.path.join(tempfile.gettempdir(), f'hdr_{n}.png'), 'wb').write(b); return Image.open(io.BytesIO(b)).convert('RGB')
sh('root'); time.sleep(3); sh('wait-for-device')
sh('shell', 'settings', 'put', 'global', 'policy_control', 'immersive.full=*')
with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, 'Hdr'); os.mkdir(p)
    urllib.request.urlretrieve('https://raw.githubusercontent.com/MishaalRahmanGH/Ultra_HDR_Samples/main/Originals/Ultra_HDR_Samples_Originals_01.jpg', p + '/hdr1.jpg')
    im = Image.open(p + '/hdr1.jpg').convert('RGB'); im.thumbnail((3000, 3000)); im.save(p + '/plain.jpg', quality=92)
    sh('push', p, '/sdcard/DCIM/', check=True)
sh('shell', 'content', 'call', '--method', 'scan_volume', '--uri', 'content://media', '--arg', 'external_primary')
sh('install', '-r', '-g', APK); sh('shell', 'am', 'start', '-W', '-n', PKG + '/.MainActivity')
for _ in range(60):
    time.sleep(5)
    try: k = page('window.__photoMeta ? __photoMeta.state.items.length : 0')
    except Exception as e: k = repr(e)
    if k == 2: break
print('photos', k, flush=True)
SHOW = "(async () => { const P = __photoMeta, i = P.state.items.find(x => x.name === '%s'); P.setView('grid'); P.state.selected.clear(); P.state.selected.add(i.id); P.state.anchor = i.id; P.setView('big'); await new Promise(r => setTimeout(r, 12000)); return document.documentElement.classList.contains('hdr'); })()"
mode = lambda: [l.strip() for l in sh('shell', 'dumpsys', 'window', 'windows').splitlines() if 'olorMode' in l]
bad = []
def want(what, ok): print('ok ' if ok else 'BAD', what, flush=True); ok or bad.append(what)
RECT = "(() => { const b = document.querySelector('#viewer .fwrap img').getBoundingClientRect(), k = devicePixelRatio; return [b.left * k, b.top * k, b.right * k, b.bottom * k]; })()"
want('HDR photo drawn by the phone', page(SHOW % 'hdr1.jpg') is True); print(mode()); a = shot('hdr')
want('window in HDR', any('HDR' in l.upper() or l.endswith('=2') for l in mode()))
page("document.documentElement.classList.remove('hdr')"); time.sleep(2); b = shot('page') # the page's own picture, opaque
want('same place and picture', max(ImageStat.Stat(ImageChops.difference(a, b)).mean) < 12); print(ImageStat.Stat(ImageChops.difference(a, b)).mean)
r = page(RECT); top = (a.height - page('innerHeight * devicePixelRatio')) / 2; print('picture', r, a.size)
want('picture seen', max(ImageStat.Stat(a.crop((int(r[0]) + 20, int(r[1] + top) + 60, int(r[2]) - 20, int(r[3] + top) - 60))).stddev) > 10)
want('ordinary photo too', page(SHOW % 'plain.jpg') is True); shot('plain')
STEP = """(async () => { const on = () => document.documentElement.classList.contains('hdr'), l = __photoMeta.visibleItems().map(i => i.name), at = () => document.querySelector('.vname').textContent, r = [];
  for (let n = 0; n < 4; n++) { const k = at() === l[0] ? 'ArrowRight' : 'ArrowLeft', was = at(); document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); await null; await null; r.push([was, at(), on()]); await new Promise(r => setTimeout(r, 1500)); } return r; })()"""
r = page(STEP); print(r); want('next photo at once', all(x[0] != x[1] and x[2] for x in r))
page("document.querySelector('.stage').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 150, clientY: 300 }))"); time.sleep(5); shot('zoom')
page("__photoMeta.setView('grid')"); time.sleep(3); shot('grid'); print(mode())
log = sh('logcat', '-d', '-s', 'PhotosMeta', 'AndroidRuntime'); print(log[-3500:]); want('no crash', 'FATAL' not in log)
print('FAILED: ' + ', '.join(bad) if bad else 'OK hdr'); sys.exit(bool(bad))
