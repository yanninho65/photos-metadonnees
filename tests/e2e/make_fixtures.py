"""Generates test photos in tests/fixtures/ (requires Pillow, pillow-heif, numpy).

- IMG_0001.heic / PHOTO_0003.jpg : small photos with EXIF dates (+01:00)
- IMG_0002.heic                  : HEIC without any EXIF
- 20261120_184512.heic           : full-size 4000x3000 HEIC
- VID_0001.mp4                   : Android-like video (H.264), UTC QuickTime dates only
- IMG_0005.mov                   : iPhone-like video, Keys CreationDate with its offset (-05:00)
Videos need ffmpeg on the PATH (skipped otherwise).
Face tests need real portraits: put a few JPEG photos with faces in tests/fixtures/faces/.
"""
from pathlib import Path
import numpy as np
from PIL import Image
import pillow_heif

pillow_heif.register_heif_opener()
out = Path(__file__).resolve().parent.parent / 'fixtures'
out.mkdir(exist_ok=True)

def exif(date=None, offset=None, make='Samsung', model='Galaxy S26'):
    e = Image.Exif()
    e[0x010F] = make; e[0x0110] = model
    if date:
        e[0x0132] = date
        ifd = e.get_ifd(0x8769)
        ifd[0x9003] = date; ifd[0x9004] = date
        if offset: ifd[0x9011] = offset
    return e.tobytes()

small = Image.new('RGB', (640, 480), (120, 160, 200))
small.save(out / 'IMG_0001.heic', exif=exif('2026:12:01 10:20:30', '+01:00'), quality=80)
small.save(out / 'IMG_0002.heic', quality=80)
small.save(out / 'PHOTO_0003.jpg', exif=exif('2026:12:01 10:20:30', '+01:00'), quality=85)

w, h = 4000, 3000
y, x = np.mgrid[0:h, 0:w]
big = Image.fromarray(np.stack([(x * 255 // w), (y * 255 // h), ((x + y) * 255 // (w + h))], -1).astype(np.uint8))
big.save(out / '20261120_184512.heic', exif=exif('2026:11:20 18:45:12', '-05:00', 'samsung', 'SM-S946B'), quality=70)

import shutil, subprocess
if shutil.which('ffmpeg'):
    src = ['ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25', '-f', 'lavfi',
           '-i', 'sine=frequency=440', '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac']
    subprocess.run(src + ['-metadata', 'creation_time=2026-12-01T15:20:30Z',
                          '-movflags', '+faststart', str(out / 'VID_0001.mp4')], check=True)
    subprocess.run(src + ['-movflags', 'use_metadata_tags', '-metadata', 'creation_time=2026-07-14T19:30:00Z',
                          '-metadata', 'com.apple.quicktime.creationdate=2026-07-14T14:30:00-0500',
                          '-metadata', 'com.apple.quicktime.make=Apple', '-metadata', 'com.apple.quicktime.model=iPhone 15',
                          str(out / 'IMG_0005.mov')], check=True)
else:
    print('ffmpeg not found: video fixtures skipped')
print('fixtures written to', out)
