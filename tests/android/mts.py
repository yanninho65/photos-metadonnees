"""Real Android (emulator): camcorder videos (.mts) of a folder outside DCIM are in the index, converted to MP4 beside them, the
.mts put in _originaux byte for byte; the MP4 is read by Android itself.
Usage: python3 tests/android/mts.py app.apk   (adb device ready; ffmpeg, websocket-client; tests/fixtures/CAM_0009.MTS)"""
import hashlib, json, os, re, subprocess, sys, tempfile, time, urllib.request
import websocket
APK, PKG, DIR = sys.argv[1], 'com.yann.photosmeta', '/sdcard/Photos/Photos communes/2022'
F = 'tests/fixtures/CAM_0009.MTS'
def sh(*a, check=False): return subprocess.run(['adb', *a], capture_output=True, text=True, check=check).stdout
def page(js):
    sh('forward', 'tcp:9333', 'localabstract:webview_devtools_remote_' + sh('shell', 'pidof', PKG).strip())
    t = json.load(urllib.request.urlopen('http://localhost:9333/json', timeout=20))
    ws = websocket.create_connection([x for x in t if 'index.html' in x['url']][0]['webSocketDebuggerUrl'], suppress_origin=True, timeout=120)
    ws.send(json.dumps({'id': 1, 'method': 'Runtime.evaluate', 'params': {'expression': js, 'awaitPromise': True, 'returnByValue': True}}))
    while True:
        r = json.loads(ws.recv())
        if r.get('id') == 1: ws.close(); return r['result'].get('result', {}).get('value', r)
def until(js, n=60):
    for _ in range(n):
        time.sleep(2)
        try: v = page(js)
        except Exception as e: v = None; print(repr(e)[:200])
        if v is True: return True
    return False
md5 = lambda p: hashlib.md5(open(p, 'rb').read()).hexdigest()
sh('root'); time.sleep(3); sh('wait-for-device')
big = tempfile.mktemp('.MTS') # long enough for several pieces and waits (about 150 MB)
subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=d=60:s=1280x720:r=25', '-f', 'lavfi', '-i', 'sine=d=60:r=48000', '-c:v', 'libx264', '-preset', 'ultrafast', '-x264opts', 'aud=1:keyint=25:nal-hrd=cbr:filler=1', '-b:v', '20M', '-minrate', '20M', '-maxrate', '20M', '-bufsize', '20M', '-c:a', 'ac3', '-mpegts_m2ts_mode', '1', '-f', 'mpegts', big], check=True)
sh('shell', f'mkdir -p "{DIR}"')
for p, n in [(F, 'CAM_0009.MTS'), (big, 'BIG.MTS')]: print(sh('push', p, f'{DIR}/{n}', check=True)[-120:])
sh('shell', 'content', 'call', '--method', 'scan_volume', '--uri', 'content://media', '--arg', 'external_primary')
print(sh('shell', "content query --uri content://media/external/file --projection _id:media_type:mime_type:relative_path:_display_name --where \"_display_name LIKE '%.MTS'\""))
print(sh('install', '-r', '-g', APK)); sh('shell', 'appops', 'set', PKG, 'MANAGE_EXTERNAL_STORAGE', 'allow')
sh('shell', 'am', 'start', '-W', '-n', PKG + '/.MainActivity')
ok = until("!!window.__photoMeta && __photoMeta.state.items.filter(i => i.ext === 'mts').length === 2")
print('index', ok, page("JSON.stringify(__photoMeta.state.items.map(i => [i.name, i.rel, i.src.media, i.meta.date, i.meta.offset, i.meta.camera, i.meta.duration]))"))
t0 = time.time(); page("void __photoMeta.convertRun(__photoMeta.state.items.filter(i => i.ext === 'mts'), true)")
done = until("!__photoMeta.state.saving && __photoMeta.state.items.filter(i => i.ext === 'mp4').length === 2 && !__photoMeta.state.items.some(i => i.ext === 'mts')", 150)
print('converted', done, round(time.time() - t0), 's', page("JSON.stringify([[...document.querySelectorAll('.toast')].map(t => t.textContent), __photoMeta.state.items.map(i => [i.name, i.rel, i.meta.date, i.meta.offset, i.meta.camera, i.meta.duration, i.src.media])])"))
print(sh('shell', f'ls -laR "{DIR}"')); bad = [] if ok and done else ['index or conversion']
with tempfile.TemporaryDirectory() as d:
    for p, n in [(F, 'CAM_0009'), (big, 'BIG')]:
        sh('pull', f'{DIR}/{n}.mp4', d + '/a.mp4'); sh('pull', f'{DIR}/_originaux/{n}.MTS', d + '/a.mts')
        if not os.path.exists(d + '/a.mts') or md5(d + '/a.mts') != md5(p): bad.append(n + ' original')
        v = [subprocess.run(['ffmpeg', '-v', 'error', '-i', x, '-map', '0', '-f', 'streamhash', '-hash', 'md5', '-c:a', 'copy', '-'], capture_output=True, text=True).stdout for x in (p, d + '/a.mp4')]
        print(n, v)
        if not v[0] or v[0] != v[1]: bad.append(n + ' picture or sound')
print(sh('shell', "content query --uri content://media/external/video/media --projection _display_name:mime_type:duration:width:height:datetaken --where \"_display_name LIKE '%.mp4'\""))
if '.conversion' in sh('shell', f'ls -a "{DIR}"'): bad.append('left over')
print(sh('logcat', '-d', '-s', 'PhotosMeta', 'PhotosMetaIndex', 'AndroidRuntime')[-3000:])
print('FAILED: ' + ', '.join(bad) if bad else 'OK mts'); sys.exit(bool(bad))
