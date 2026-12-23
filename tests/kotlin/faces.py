"""The app's native faces (FaceMath.kt, networks of scripts/face-onnx.py) = the page's: same faces, frames within 2 %,
descriptors within 0.1 (two photos of one person are about 0.4 apart). JpegScan.kt = jpegScan() of src/motion.js.
Needs dist/, tests/fixtures/faces/, kotlinc (see run.sh), pip onnx onnxruntime; page served on 8765."""
import asyncio, glob, json, os, struct, subprocess, sys
import numpy as np, onnxruntime as ort
from playwright.async_api import async_playwright
from PIL import Image
KC = os.environ.get('KOTLINC', '/opt/kotlinc-dl/kotlinc/bin/kotlinc'); K = 'android/app/src/main/java/com/yann/photosmeta/'
subprocess.run([KC, K + 'FaceMath.kt', K + 'JpegScan.kt', 'tests/kotlin/Faces.kt', '-include-runtime', '-d', '/tmp/faces.jar'], check=True, stderr=subprocess.DEVNULL)
subprocess.run([sys.executable, 'scripts/face-onnx.py', '/tmp/faces'], check=True)
JAVA = ['java', '-cp', '/tmp/faces.jar', 'FacesKt']
# Picture data of a JPEG
l = [f for f in glob.glob('.cache/exiftool-*/t/images/*.jpg') + glob.glob('tests/fixtures/*.jpg')]
d = open('tests/fixtures/PHOTO_0003.jpg', 'rb').read(); open('/tmp/cut.jpg', 'wb').write(d[:-300]); l.append('/tmp/cut.jpg')
js = "import { jpegScan } from './src/motion.js'; import { readFileSync } from 'node:fs'; for (const f of process.argv.slice(1)) { const s = jpegScan(new Uint8Array(readFileSync(f))); console.log(s ? `${s.from},${s.to},${s.fill}` : 'null'); }"
a = subprocess.run(['node', '--input-type=module', '-e', js, *l], capture_output=True, text=True, check=True).stdout.split()
b = subprocess.run([*JAVA, 'scan', *l], capture_output=True, text=True, check=True).stdout.split()
assert a == b and len(a) == len(l), [x for x in zip(l, a, b) if x[1] != x[2]]; print('jpegScan', len(a), 'files')
# Faces
pics = sorted(glob.glob('tests/fixtures/faces/sample*.jpg')); png = []
for p in pics:
    im = Image.open(p).convert('RGB'); im.thumbnail((1280, 1280), Image.LANCZOS); q = f'tests/output/{os.path.basename(p)[:-4]}.png'; im.save(q); png.append(q)
nets = [ort.InferenceSession(f'/tmp/faces/{n}.onnx') for n in ('det', 'lmk', 'rec')]
pr = subprocess.Popen([*JAVA, *png], stdin=subprocess.PIPE, stdout=subprocess.PIPE); native = []
while True:
    k = struct.unpack('>i', pr.stdout.read(4))[0]
    if k < 0: break
    data = pr.stdout.read(struct.unpack('>i', pr.stdout.read(4))[0])
    if k == 9: native.append(json.loads(data)); continue
    n = (512, 112, 150)[k]; r = nets[k].run(None, {'x': np.frombuffer(data, '<f4').reshape(1, 3, n, n)})
    o = np.concatenate([x.ravel() for x in r]).astype('<f4').tobytes(); pr.stdin.write(struct.pack('>i', len(o)) + o); pr.stdin.flush()
JS = """async (u) => { localStorage.setItem('pm.tfBackend', 'wasm'); const fa = await __photoMeta.ensureFaceApi(), im = new Image(); im.src = u; await im.decode();
  const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0);
  const r = await fa.detectAllFaces(c, new fa.SsdMobilenetv1Options({ minConfidence: 0.5, maxResults: 60 })).withFaceLandmarks().withFaceDescriptors();
  return r.map(x => ({ box: [x.detection.box.x, x.detection.box.y, x.detection.box.width, x.detection.box.height], desc: [...x.descriptor] })); }"""
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-gpu']); pg = await br.new_page()
        await pg.goto('http://localhost:8765/Photos-metadonnees.html'); await pg.wait_for_function('window.__photoMeta'); n = 0; worst = 0; wb = 0
        for q, mine in zip(png, native):
            ref = await pg.evaluate(JS, '/' + q[6:]); assert len(ref) == len(mine), (q, len(ref), len(mine))
            for f in ref:
                m = min(mine, key=lambda x: np.abs(np.subtract(x['box'], f['box'])).sum()); e = np.abs(np.subtract(m['box'], f['box'])).max() / f['box'][2]
                dd = float(np.linalg.norm(np.subtract(m['desc'], f['desc']))); n += 1; worst = max(worst, dd); wb = max(wb, e)
        print(f'{n} faces, descriptors at most {worst:.4f} apart, frames {wb * 100:.2f} %'); assert n > 10 and worst < 0.1 and wb < 0.02
        await br.close()
asyncio.run(main()); print('OK')
