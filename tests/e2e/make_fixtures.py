"""Generates test photos in tests/fixtures/ (requires Pillow, pillow-heif, numpy).

- IMG_0001.heic / PHOTO_0003.jpg : small photos with EXIF dates (+01:00)
- IMG_0002.heic                  : HEIC without any EXIF
- 20261120_184512.heic           : full-size 4000x3000 HEIC
- VID_0001.mp4                   : Android-like video (H.264), UTC QuickTime dates only
- IMG_0005.mov                   : iPhone-like video, Keys CreationDate with its offset (-05:00)
- MOTION_0006.jpg                : Samsung motion photo (MP4 in the trailer's MotionPhoto_Data block)
- PXL_0007.MP.jpg                : Google Pixel motion photo (MP4 appended after the JPEG)
- MOTION_0008.heic               : Samsung HEIC motion photo ('mpvd' box, 'sefd' box pointing at it)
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

import shutil, subprocess, struct, io

def make_motion_photos():
    """Motion photos built the way Samsung and Google phones store them (XMP GCamera + Container items)."""
    clip = out / '_clip.mp4'
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15', '-t', '1',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(clip)], check=True)
    video = clip.read_bytes(); clip.unlink()

    def xmp(length):
        return f'''<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:GCamera="http://ns.google.com/photos/1.0/camera/" xmlns:Container="http://ns.google.com/photos/1.0/container/" xmlns:Item="http://ns.google.com/photos/1.0/container/item/" GCamera:MotionPhoto="1" GCamera:MotionPhotoVersion="1" GCamera:MotionPhotoPresentationTimestampUs="500000">
<Container:Directory><rdf:Seq>
<rdf:li rdf:parseType="Resource"><Container:Item Item:Mime="image/jpeg" Item:Semantic="Primary" Item:Length="0" Item:Padding="0"/></rdf:li>
<rdf:li rdf:parseType="Resource"><Container:Item Item:Mime="video/mp4" Item:Semantic="MotionPhoto" Item:Length="{length}" Item:Padding="0"/></rdf:li>
</rdf:Seq></Container:Directory></rdf:Description></rdf:RDF></x:xmpmeta>'''.encode()

    def jpeg(color, ex, x):
        b = io.BytesIO(); Image.new('RGB', (640, 480), color).save(b, 'JPEG', exif=ex, quality=85); d = b.getvalue()
        app1 = b'http://ns.adobe.com/xap/1.0/\0' + x
        return d[:2] + b'\xff\xe1' + struct.pack('>H', len(app1) + 2) + app1 + d[2:]

    def sef(blocks):  # Samsung trailer: [(type, name, data)] -> blocks + SEFH index + length + "SEFT"
        raw = [struct.pack('<HHI', 0, t, len(n)) + n + d for t, n, d in blocks]
        body = b''.join(raw); entries = b''; pos = 0
        for (t, _, _), r in zip(blocks, raw):
            entries += struct.pack('<HHII', 0, t, len(body) - pos, len(r)); pos += len(r)
        idx = b'SEFH' + struct.pack('<II', 106, len(blocks)) + entries
        return body + idx + struct.pack('<I', len(idx)) + b'SEFT'

    utc = (0x0a01, b'Image_UTC_Data', b'1764600030000')
    ex = exif('2026:12:01 10:20:30', '+01:00', 'samsung', 'SM-S931B')
    trailer = sef([(0x0a30, b'MotionPhoto_Data', video), utc])
    (out / 'MOTION_0006.jpg').write_bytes(jpeg((200, 140, 90), ex, xmp(len(trailer) - 24)) + trailer)
    (out / 'PXL_0007.MP.jpg').write_bytes(jpeg((90, 160, 120), exif('2026:12:02 11:00:00', '+01:00', 'Google', 'Pixel 9'),
                                                xmp(len(video))) + video)
    b = io.BytesIO()
    Image.new('RGB', (640, 480), (120, 90, 200)).save(b, 'HEIF', exif=exif('2026:12:03 12:00:00', '+01:00', 'samsung', 'SM-S931B'),
                                                     xmp=xmp(len(video) + 8), quality=80)
    heic = b.getvalue()
    mpvd = struct.pack('>I', len(video) + 8) + b'mpvd' + video
    sefd = sef([(0x0a30, b'MotionPhoto_Data', b'mpv2' + struct.pack('>II', len(heic) + 8, len(video))), utc])
    (out / 'MOTION_0008.heic').write_bytes(heic + mpvd + struct.pack('>I', len(sefd) + 8) + b'sefd' + sefd)

if shutil.which('ffmpeg'):
    src = ['ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25', '-f', 'lavfi',
           '-i', 'sine=frequency=440', '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac']
    subprocess.run(src + ['-metadata', 'creation_time=2026-12-01T15:20:30Z',
                          '-movflags', '+faststart', str(out / 'VID_0001.mp4')], check=True)
    subprocess.run(src + ['-movflags', 'use_metadata_tags', '-metadata', 'creation_time=2026-07-14T19:30:00Z',
                          '-metadata', 'com.apple.quicktime.creationdate=2026-07-14T14:30:00-0500',
                          '-metadata', 'com.apple.quicktime.make=Apple', '-metadata', 'com.apple.quicktime.model=iPhone 15',
                          str(out / 'IMG_0005.mov')], check=True)
    make_motion_photos()
else:
    print('ffmpeg not found: video fixtures skipped')
print('fixtures written to', out)
