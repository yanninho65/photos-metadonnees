"""Real Android (emulator): what the app does itself (MediaFiles.kt, FaceEngine.kt) gives the same as the page: faces (frames,
descriptors), HEIC and raw pictures, a file cut short, files prepared for the check, pictures of named faces. Prints the time per photo of both.
Usage: python3 tests/android/native.py app.apk   (after npm run build, make_fixtures.py; pip install pillow pillow-heif websocket-client)."""
import glob, json, os, re, shutil, subprocess, sys, tempfile, time, urllib.request
import pillow_heif, websocket
from PIL import Image
pillow_heif.register_heif_opener()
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
sh('root'); time.sleep(3); sh('wait-for-device')
with tempfile.TemporaryDirectory() as d:
    p = os.path.join(d, 'Native'); os.mkdir(p)
    for i, f in enumerate(sorted(glob.glob('node_modules/@vladmandic/face-api/demo/sample*.jpg'))[:6]):
        im = Image.open(f).convert('RGB'); k = 4000 / max(im.size); im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
        im.save(f'{p}/big{i}.jpg', quality=92)
        if i < 2: im.save(f'{p}/heic{i}.heic', quality=80)
        if i == 0:
            b = open(f'{p}/big0.jpg', 'rb').read(); open(f'{p}/cut.jpg', 'wb').write(b[:len(b) * 9 // 10])
            ex = Image.Exif(); ex[0x112] = 6; im.rotate(90, expand=True).save(f'{p}/turned.jpg', quality=92, exif=ex)
    open(f'{p}/bad.jpg', 'wb').write(b'\xff\xd8\xff\xe0nothing' * 50)
    for f in ('PHOTO_0003.jpg', 'MOTION_0006.jpg', 'PXL_0007.MP.jpg'): shutil.copy('tests/fixtures/' + f, p)
    for f in glob.glob('.cache/exiftool-*/t/images/DNG.dng'): shutil.copy(f, p)
    n = len(os.listdir(p)); sh('push', p, '/sdcard/DCIM/', check=True)
sh('shell', 'content', 'call', '--method', 'scan_volume', '--uri', 'content://media', '--arg', 'external_primary')
sh('install', '-r', '-g', APK); sh('shell', 'am', 'start', '-W', '-n', PKG + '/.MainActivity')
for _ in range(60):
    time.sleep(5)
    try: k = page('window.__photoMeta ? __photoMeta.state.items.length : 0')
    except Exception as e: k = repr(e)
    if isinstance(k, int) and k >= n - 1: break
print('photos', k, 'of', n, page('JSON.stringify(PhotosMetaApk.native)'), flush=True)
FACES = """(async () => { %s const P = __photoMeta, l = P.state.items.filter(i => %s); for (const i of l) { i.faceScanned = false; i.faceScan = null; }
  const t = performance.now(); await P.faceScanRun(l); const ms = (performance.now() - t) / l.length;
  return { ms, r: Object.fromEntries(l.map(i => [i.name, (i.faceScan || []).map(f => ({ r: [f.x, f.y, f.w, f.h], d: [...f.desc] }))])) }; })()"""
page(FACES % ('', "i.name === 'big1.jpg'")) # engine loaded
A = page(FACES % ('', "/^(big|heic|turned|cut)/.test(i.name)")); B = page(FACES % ("localStorage.setItem('pm.tfBackend', 'wasm'); PhotosMetaApk.native.picture = false;", "/^(big|heic|turned|cut)/.test(i.name)"))
page("localStorage.removeItem('pm.tfBackend'), PhotosMetaApk.native.picture = true")
bad = []
if 'ms' not in A or 'ms' not in B: print(A, B); sys.exit('FAILED')
print(f"faces: phone {A['ms']:.0f} ms a photo, page {B['ms']:.0f}", flush=True)
for name, b in B['r'].items():
    a = A['r'][name]; w = 0
    for f in b:
        m = min(a, key=lambda x: sum(abs(u - v) for u, v in zip(x['r'], f['r'])), default=None)
        w = max(w, sum((u - v) ** 2 for u, v in zip(m['d'], f['d'])) ** .5 if m and max(abs(u - v) for u, v in zip(m['r'], f['r'])) < .02 else 9)
    print(name, 'faces', len(a), len(b), 'furthest descriptor', round(w, 3))
    if name != 'cut.jpg' and (len(a) != len(b) or w > .25): bad.append(name) # pictures reduced differently: a little further than in tests/kotlin/faces.py
r = page("(async () => { const P = __photoMeta, l = P.state.items.filter(i => /^(bad|DNG)/.test(i.name)); await P.faceScanRun(l); const p = await P.facePending(); return p.map(i => i.name); })()"); print('left', r)
if [x for x in r if re.match('bad|DNG', x)]: bad.append('pending')
CHECK = """(async () => { %s const P = __photoMeta; for (const i of P.state.items) i.fchk = null; await P.engines(); const t = performance.now(); await P.checkRunAll();
  return { ms: (performance.now() - t) / P.state.items.length, r: Object.fromEntries(P.state.items.map(i => [i.name, i.fchk])) }; })()"""
page(CHECK % ''); C = page(CHECK % ''); D = page(CHECK % 'PhotosMetaApk.native.check = false;')
print(f"check: phone {C['ms']:.0f} ms a photo, page {D['ms']:.0f}")
for name in D['r']:
    if C['r'][name] != D['r'][name]: bad.append('check ' + name); print(name, C['r'][name], D['r'][name])
# Pictures of named faces (MediaFiles.crop()) = those the page draws, the turned photo included
CROP = """(async () => { const P = __photoMeta, A = PhotosMetaApk, r = { x: 0.3, y: 0.2, w: 0.2, h: 0.25 }, out = {};
  const url = (b) => new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b); });
  for (const n of ['big0.jpg', 'turned.jpg', 'big1.jpg']) { const u = P.state.items.find(i => i.name === n).src.media;
    let t = performance.now(); const a = await url(await A.crop(u, r, 128)), phone = performance.now() - t; t = performance.now();
    const bmp = await createImageBitmap(await (await fetch('/fs/read?u=' + encodeURIComponent(u))).blob(), { imageOrientation: 'from-image' }), W = bmp.width, H = bmp.height, S = Math.max(r.w * W, r.h * H) * 1.5;
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 128, 128);
    g.drawImage(bmp, (r.x + r.w / 2) * W - S / 2, (r.y + r.h / 2) * H - S / 2, S, S, 0, 0, 128, 128); out[n] = { a, c: c.toDataURL('image/jpeg', 0.8), phone, page: performance.now() - t }; }
  return out; })()"""
import base64, io
from PIL import ImageChops, ImageStat
E = page(CROP)
if not isinstance(E, dict) or 'big0.jpg' not in E: print(E); bad.append('crop')
else:
    for name, e in E.items():
        a, c = (Image.open(io.BytesIO(base64.b64decode(e[k].split(',')[1]))).convert('L') for k in ('a', 'c'))
        diff = ImageStat.Stat(ImageChops.difference(a, c)).mean[0]
        print(f"crop {name}: phone {e['phone']:.0f} ms, page {e['page']:.0f} ms, difference {diff:.1f}")
        if a.size != c.size or diff > 8: bad.append('crop ' + name)
print(sh('logcat', '-d', '-s', 'PhotosMeta', 'PhotosMetaFaces', 'AndroidRuntime')[-3500:])
print('FAILED: ' + ', '.join(bad) if bad else 'OK native'); sys.exit(bool(bad))
