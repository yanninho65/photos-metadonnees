# Files of the weekly pass (never Yann's photos), in tests/output/ (not committed):
#   dmg_in/  saved 3 times by t_damage.py: fixtures, unusual files of ExifTool's tests, JPEG with a damaged structure
#   bench/   speed of the analyses (bench.py): faces/ (12 MP JPEG + HEIC from face-api's samples), ok/ (healthy files),
#            warn/ (files with warnings), read/ (300 small files)
# Usage (repo root, after npm run build, make_fixtures.py and face-api's sample1-6.jpg in tests/fixtures/faces/):
#   python3 tests/weekly/make_files.py
import glob, math, os, shutil, struct, subprocess
from PIL import Image, ImageOps
import pillow_heif; pillow_heif.register_heif_opener()
R = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
T = glob.glob(R + '/.cache/exiftool-*/t/images/')[0]; F = R + '/tests/fixtures/'; O = R + '/tests/output/dmg_in/'; B = R + '/tests/output/bench/'
ET = ['perl', glob.glob(R + '/.cache/exiftool-*/exiftool')[0]]

# --- Silent damage
shutil.rmtree(O, ignore_errors=True); os.makedirs(O)
for n in ['PHOTO_0003.jpg', 'IMG_0001.heic', 'MOTION_0006.jpg', 'PXL_0007.MP.jpg', 'MOTION_0008.heic', '20261120_184512.heic', 'VID_0001.mp4', 'IMG_0005.mov']:
    shutil.copy(F + n, O + n)
for n in ['Canon.jpg', 'Nikon.jpg', 'Olympus.jpg', 'Sony.jpg', 'Apple.jpg', 'GPS.jpg', 'IPTC.jpg', 'XMP.jpg', 'MWG.jpg', 'ExtendedXMP.jpg',
          'FujiFilm.jpg', 'Kodak.jpg', 'Pentax.jpg', 'Panasonic.jpg', 'PhotoMechanic.jpg', 'FotoStation.jpg', 'Writer.jpg', 'Unknown.jpg',
          'ExifTool.jpg', 'Google.jpg', 'GoPro.jpg', 'PNG.png', 'RIFF.webp', 'QuickTime.heic', 'QuickTime.mov', 'ExifTool.tif', 'DNG.dng']:
    if os.path.exists(T + n): shutil.copy(T + n, O + 't_' + n)
# A rich JPEG (EXIF + XMP + IPTC + thumbnail) taken apart and put together wrongly
rich = O + '_rich.jpg'; shutil.copy(F + 'PHOTO_0003.jpg', rich)
subprocess.run(ET + ['-q', '-overwrite_original', '-XMP-dc:Title=Titre', '-XMP-dc:Subject=Ancien', '-IPTC:Keywords=Ancien', '-IPTC:ObjectName=Titre',
                     '-EXIF:Artist=Moi', '-XMP-photoshop:City=Lyon', '-ThumbnailImage<=' + F + 'PHOTO_0003.jpg', rich], check=True)
b = open(rich, 'rb').read(); os.remove(rich)
segs, i = [], 2
while b[i] == 0xFF and b[i + 1] != 0xDA:
    L = b[i + 2] << 8 | b[i + 3]; segs.append(b[i:i + 2 + L]); i += 2 + L
pic = b[i:]
def seg(kind):
    for s in segs:
        if kind == 'exif' and s[1] == 0xE1 and s[4:9] == b'Exif\0': return s
        if kind == 'xmp' and s[1] == 0xE1 and s[4:].startswith(b'http://ns.adobe.com/xap'): return s
        if kind == 'iptc' and s[1] == 0xED: return s
exif, xmp, iptc = seg('exif'), seg('xmp'), seg('iptc')
def but(*kinds): return b''.join(s for s in segs if s not in {seg(k) for k in kinds})
def app1(body): return b'\xff\xe1' + struct.pack('>H', len(body) + 2) + body
twice = app1(b'Exif\0\0' + exif[4:])  # « Exif\0\0 » header repeated
def w(n, *parts): open(O + n, 'wb').write(b'\xff\xd8' + b''.join(parts))
w('f_dup_exif.jpg', but(), exif, pic)                      # EXIF block twice
w('f_dup_xmp.jpg', but(), xmp, pic)                        # XMP block twice
w('f_dup_iptc.jpg', but(), iptc, pic)                      # IPTC block twice
w('f_reversed.jpg', xmp, exif, but('exif', 'xmp'), pic)    # XMP before EXIF
w('f_exif_late.jpg', but('exif'), exif, pic)               # EXIF after the tables
w('f_head.jpg', twice, but('exif'), pic)                   # repeated header, first segment
w('f_head_xmp.jpg', xmp, twice, but('exif', 'xmp'), pic)   # repeated header after the XMP (Samsung motion photo order)
icc = b'ICC_PROFILE\0\1\1' + bytes(64)
w('f_head_app2.jpg', b'\xff\xe2' + struct.pack('>H', len(icc) + 2) + icc, twice, but('exif'), pic)  # after an ICC profile
w('f_head_dup.jpg', but('exif'), twice, exif, pic)         # repeated header and a second EXIF block, late
# Thumbnail of IFD1 announced past the end of the file (ExifTool refuses to write it: the photo must stay as it was, error told)
e = bytearray(exif); t0 = 10; bo = '>' if e[t0:t0 + 2] == b'MM' else '<'
u16 = lambda p: struct.unpack(bo + 'H', e[p:p + 2])[0]; u32 = lambda p: struct.unpack(bo + 'I', e[p:p + 4])[0]
i0 = u32(t0 + 4); i1 = u32(t0 + i0 + 2 + 12 * u16(t0 + i0))
for k in range(u16(t0 + i1)):
    p = t0 + i1 + 2 + 12 * k
    if u16(p) == 0x201: e[p + 8:p + 12] = struct.pack(bo + 'I', len(e) + 5000)
w('f_thumb_out.jpg', but('exif'), bytes(e), pic)
print('dmg_in', len(os.listdir(O)))

# --- Speed of the analyses
shutil.rmtree(B, ignore_errors=True)
for d in ('faces', 'ok', 'warn', 'read'): os.makedirs(B + d)
exif0 = Image.open(F + 'PHOTO_0003.jpg').getexif(); big = []
for i in range(1, 7):
    im = Image.open(F + f'faces/sample{i}.jpg').convert('RGB')
    f = math.sqrt(12e6 / (im.width * im.height)); im = im.resize((round(im.width * f), round(im.height * f)), Image.LANCZOS)
    for k, v in enumerate((im, ImageOps.mirror(im))):
        p = B + f'faces/big{i}{"ab"[k]}.jpg'; v.save(p, quality=90, exif=exif0); big.append(p)
    if i <= 3: im.save(B + f'faces/big{i}.heic', quality=80)
for k in range(40): shutil.copy(big[k % 12], B + f'ok/ok{k:02d}.jpg')
for n in ['big1.heic', 'big2.heic', 'big3.heic']: shutil.copy(B + 'faces/' + n, B + 'ok/' + n)
for n in ['IMG_0001.heic', 'IMG_0002.heic', '20261120_184512.heic', 'MOTION_0008.heic', 'PHOTO_0003.jpg', 'MOTION_0006.jpg', 'PXL_0007.MP.jpg']:
    shutil.copy(F + n, B + 'ok/' + n)
for n in sorted(os.listdir(T)):
    if n.rsplit('.', 1)[-1].lower() in ('jpg', 'png', 'webp', 'heic', 'tif', 'dng', 'mov', 'mp4'): shutil.copy(T + n, B + 'warn/' + n)
for k in range(300):
    n = ['PHOTO_0003.jpg', 'IMG_0001.heic', 'MOTION_0006.jpg'][k % 3]; shutil.copy(F + n, B + f'read/r{k:03d}.' + n.rsplit('.', 1)[1])
print('bench', {d: len(os.listdir(B + d)) for d in ('faces', 'ok', 'warn', 'read')})
