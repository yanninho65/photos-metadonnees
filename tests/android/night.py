"""Real Android (emulator): photos put off to the next charge are written without the app on screen once the battery has reached the level asked, one deleted meanwhile is passed over, unplugged in the middle: clean stop, the rest at the next charge, the app killed and
updated in between; the app opened in the middle of it stops it cleanly, the rest is kept.
Usage: python3 tests/android/night.py app.apk   (adb device ready). Started by .github/workflows/android-test.yml."""
import json, os, random, re, subprocess, sys, tempfile, time, urllib.request
import websocket
from PIL import Image
APK, PKG, N = sys.argv[1], 'com.yann.photosmeta', 60
def sh(*a, check=False): return subprocess.run(['adb', *a], capture_output=True, text=True, check=check).stdout
def page(js):
    sh('forward', 'tcp:9333', 'localabstract:webview_devtools_remote_' + sh('shell', 'pidof', PKG).strip())
    t = json.load(urllib.request.urlopen('http://localhost:9333/json', timeout=20))
    ws = websocket.create_connection([x for x in t if 'index.html' in x['url'] and 'nuit' not in x['url']][0]['webSocketDebuggerUrl'], suppress_origin=True, timeout=60)
    ws.send(json.dumps({'id': 1, 'method': 'Runtime.evaluate', 'params': {'expression': js, 'awaitPromise': True, 'returnByValue': True}}))
    while True:
        r = json.loads(ws.recv())
        if r.get('id') == 1: ws.close(); return r['result'].get('result', {}).get('value', r)
def until(js, want, n=60):
    v = None
    for _ in range(n):
        try: v = page(js)
        except Exception as e: v = repr(e)
        if v == want: return v
        time.sleep(3)
    print(log(), flush=True); raise AssertionError((js, v, want))
def log(): return sh('logcat', '-d', '-s', 'PhotosMetaIndex', 'PhotosMetaNight', 'PhotosMetaJob', 'AndroidRuntime', 'chromium', *[f'WM-{t}' for t in ('WorkerWrapper', 'SystemJobService', 'SystemJobScheduler', 'Processor', 'GreedyScheduler', 'ForceStopRunnable')])[-9000:]
def start(): sh('shell', 'am', 'start', '-W', '-n', PKG + '/.MainActivity')
def written(): return int(sh('shell', 'grep -l Essai-nuit /sdcard/DCIM/Night/*.jpg | wc -l').strip() or 0)
def night():
    """Phone charging: the works WorkManager has planned are started"""
    sh('shell', 'dumpsys', 'battery', 'set', 'ac', '1'); sh('shell', 'dumpsys', 'battery', 'set', 'status', '2'); time.sleep(2); ids = sorted(set(re.findall(r'JOB #u0a\d+/(\d+):[^\n]*' + PKG, sh('shell', 'dumpsys', 'jobscheduler'))), key=int)
    print('jobs', ids, [sh('shell', 'cmd', 'jobscheduler', 'run', '-f', PKG, i).strip()[:60] for i in ids], flush=True); return ids
sh('root'); time.sleep(3); sh('wait-for-device')
with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, 'Night'); os.mkdir(p)
    for i in range(N):
        im = Image.new('RGB', (8, 6)); im.putdata([tuple(random.randrange(256) for _ in range(3)) for _ in range(48)]); im.resize((1600, 1200)).save(f'{p}/NIGHT_{i:03}.jpg', quality=90)
    sh('push', p, '/sdcard/DCIM/', check=True)
sh('shell', 'content', 'call', '--method', 'scan_volume', '--uri', 'content://media', '--arg', 'external_primary')
sh('install', '-r', '-g', APK); sh('shell', 'appops', 'set', '--uid', PKG, 'MANAGE_EXTERNAL_STORAGE', 'allow'); start()
mine = "__photoMeta.state.items.filter(i => i.name.startsWith('NIGHT_'))"
until(f'window.__photoMeta ? {mine}.length : 0', N)
page("['faceAuto', 'checkAuto', 'dupAuto'].forEach(k => localStorage.setItem('pm.' + k, '0'))")
# Put off by the real buttons, then due at once
def queue(n):
    page(f"(() => {{ const l = {mine}.slice(0, {n}); for (const it of l) __photoMeta.setEdit(it, 'title', 'Essai-nuit'); __photoMeta.afterEdit(l); document.querySelector('#btn-save').click(); }})()")
    until("(() => { const b = [...document.querySelectorAll('dialog.ask[open] .sheetbtn')].find(b => b.textContent.includes('prochaine charge')); if (b) b.click(); return !!b; })()", True)
    until('__photoMeta.nq.items.size', n)
page("window.PhotosMetaApk.idx('idxLevel', { level: 60 })"); sh('shell', 'dumpsys', 'battery', 'set', 'level', '40')
queue(N); time.sleep(2); sh('shell', 'input', 'keyevent', 'KEYCODE_HOME'); time.sleep(3); print('planned works', len(night())); time.sleep(20); assert written() == 0, 'battery too low'
sh('shell', 'dumpsys', 'battery', 'set', 'level', '60'); start(); time.sleep(5)
# As an older version left them: due in the evening only
due = """(async () => { const l = await __photoMeta.nqAll(); const db = await new Promise(r => { const q = indexedDB.open('photos-meta'); q.onsuccess = () => r(q.result); });
  await new Promise(r => { const t = db.transaction('kv', 'readwrite'); for (const e of l) t.objectStore('kv').put({ ...e, due: Date.now() + 864e5 }, 'night:' + e.k); t.oncomplete = r; }); await window.PhotosMetaApk.idx('nightSaves', { at: 1 }); return l.length; })()"""
assert page(due) == N
sh('shell', 'input', 'keyevent', 'KEYCODE_HOME'); time.sleep(3)
# Updated meanwhile (the app is ended), one photo deleted
print(sh('install', '-r', APK).strip()); sh('shell', 'rm', '/sdcard/DCIM/Night/NIGHT_007.jpg'); sh('shell', 'content', 'call', '--method', 'scan_volume', '--uri', 'content://media', '--arg', 'external_primary')
time.sleep(5); assert night()
# The app opened in the middle: it ends the photo being written, the rest waits
for i in range(120):
    n = written()
    if n >= 3: break
    if i % 20 == 19: night() # planned anew by WorkManager after the update
    time.sleep(1)
print('written', n, flush=True)
if n < 3: print(log(), flush=True)
assert n >= 3
# Unplugged in the middle: the photo being written is finished, the rest waits for the next charge
sh('shell', 'dumpsys', 'battery', 'unplug'); time.sleep(20); a = written(); time.sleep(20); b = written(); print('unplugged: written', n, a, b, flush=True); assert a == b < N - 1, (a, b)
bad = [f for f in sh('shell', 'ls -l /sdcard/DCIM/Night').splitlines() if re.search(r'\s0\s\d{4}-', f)]; assert not bad, bad
assert night()
for i in range(120):
    if written() >= b + 3: break
    if i % 20 == 19: night()
    time.sleep(1)
assert written() >= b + 3, 'plugged in again'; start()
until('window.__photoMeta ? __photoMeta.state.items.length > 0 : 0', True); time.sleep(20)
a = written(); left = page('__photoMeta.nq.items.size'); cut = page("!!document.querySelector('dialog.sheet[open]')"); print('opened: written', a, 'left', left, 'question', cut, flush=True); assert a + left == N - 1 and not cut, (a, left, cut)
if left:
    page('window.PhotosMetaApk.idx("nightSaves", { at: 1 })'); sh('shell', 'input', 'keyevent', 'KEYCODE_HOME'); time.sleep(3)
    for i in range(80):
        if i % 20 == 0: night()
        if written() == N - 1: break
        time.sleep(3)
print('written', written(), flush=True)
if written() != N - 1: print(log(), flush=True)
assert written() == N - 1; time.sleep(8); start(); until('__photoMeta.nq.items.size', 0)
bad = [f for f in sh('shell', 'ls -l /sdcard/DCIM/Night').splitlines() if re.search(r'\s0\s\d{4}-', f)]; assert not bad, bad
assert until(f"{mine}.length + '/' + {mine}.filter(i => i.meta.title === 'Essai-nuit').length", f'{N - 1}/{N - 1}')
# A rule of the user: renamed (all the same name: _1, _2…) then moved during the charge, once
page("__photoMeta.putRule({ id: 'regle|t', any: false, if: [{ f: 'title', op: 'is', v: 'Essai-nuit' }], do: [{ f: 'rename', v: '[titre]' }, { f: 'move', v: 'DCIM/Tri/Essai' }], auto: 1 })"); time.sleep(4)
sh('shell', 'input', 'keyevent', 'KEYCODE_HOME'); time.sleep(3); ls = lambda: sorted(x for x in sh('shell', 'ls', '/sdcard/DCIM/Tri/Essai').split() if x.endswith('.jpg'))
for i in range(80):
    if i % 20 == 0: night()
    if len(ls()) == N - 1: break
    time.sleep(3)
l = ls(); print('rule', len(l), l[:3], flush=True)
if len(l) != N - 1: print(log(), flush=True)
assert len(l) == N - 1 and all(x.startswith('Essai-nuit') for x in l), l
time.sleep(10); start(); until("__photoMeta.state.items.filter(i => i.rel === 'DCIM/Tri/Essai' && i.name.startsWith('Essai-nuit')).length", N - 1); assert ls() == l
# An automation of a time of the day, unplugged, app left: exact alarm → video taken out, motion off, author, keyword, name, folder (video too)
sh('shell', 'mkdir', '-p', '/sdcard/DCIM/Auto'); sh('push', 'tests/fixtures/MOTION_0006.jpg', '/sdcard/DCIM/Auto/', check=True); sh('shell', 'content', 'call', '--method', 'scan_volume', '--uri', 'content://media', '--arg', 'external_primary')
until("__photoMeta.state.items.filter(i => i.rel === 'DCIM/Auto').length", 1); sh('shell', 'dumpsys', 'battery', 'unplug')
now = int(sh('shell', 'date', '+%s').strip()); at = sh('shell', 'date', '-d', f'@{now + 150}', '+%H:%M').strip(); print('automation at', at, flush=True)
page("__photoMeta.putRule({ id: 'regle|h', any: false, if: [{ f: 'folder', op: 'is', v: 'DCIM/Auto' }], do: [{ f: 'xvideo', v: '1' }, { f: 'still', v: '1' }, { f: 'author', v: 'Yann' }, { f: 'tags', v: 'Lieux/Ici' }, { f: 'rename', v: 'Auto' }, { f: 'move', v: 'DCIM/Tri/Heure' }], auto: 1, at: '%s' })" % at)
page("window.PhotosMetaApk.idx('autoAt', { at: ['%s'] })" % at); time.sleep(4); sh('shell', 'input', 'keyevent', 'KEYCODE_HOME')
clock = lambda: sh('logcat', '-d', '-s', 'PhotosMetaClock', 'PhotosMetaNight', 'PhotosMetaJob', 'AndroidRuntime')[-5000:]; got = []
for i in range(120):
    got = sorted(sh('shell', 'ls', '/sdcard/DCIM/Tri/Heure').split()) if 'Heure' in sh('shell', 'ls', '/sdcard/DCIM/Tri') else []
    if len(got) == 2: break
    time.sleep(3)
print('automation', got, clock(), flush=True); assert len(got) == 2 and 'Auto.jpg' in got and any(x.startswith('Auto.m') for x in got), got
assert not sh('shell', 'ls', '/sdcard/DCIM/Auto').split(); n = [int(x) for x in sh('shell', 'stat', '-c', '%s', '/sdcard/DCIM/Tri/Heure/Auto.jpg').split()]; assert n[0] < os.path.getsize('tests/fixtures/MOTION_0006.jpg'), n
assert sh('shell', 'grep', '-l', 'Lieux/Ici', '/sdcard/DCIM/Tri/Heure/Auto.jpg').strip()
assert sh('shell', 'grep -l Lieux/Ici /sdcard/DCIM/Tri/Heure/Auto.m*').strip() and sh('shell', 'grep -l Yann /sdcard/DCIM/Tri/Heure/Auto.m*').strip() # the video too
time.sleep(5); start(); until("document.querySelectorAll('.toast').length > 0 && [...document.querySelectorAll('.toast')].some(x => x.textContent.includes('Automatisations'))", True, 10)
print('OK night')
