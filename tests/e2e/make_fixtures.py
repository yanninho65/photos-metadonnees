"""Generates test photos in tests/fixtures/ (requires Pillow, pillow-heif, numpy).

- IMG_0001.heic / PHOTO_0003.jpg : small photos with EXIF dates (+01:00)
- IMG_0002.heic                  : HEIC without any EXIF
- 20261120_184512.heic           : full-size 4000x3000 HEIC
- VID_0001.mp4                   : Android-like video (H.264), UTC QuickTime dates only
- IMG_0005.mov                   : iPhone-like video, Keys CreationDate with its offset (-05:00)
- MOTION_0006.jpg                : Samsung motion photo (MP4 in the trailer's MotionPhoto_Data block)
- PXL_0007.MP.jpg                : Google Pixel motion photo (MP4 appended after the JPEG)
- MOTION_0008.heic               : Samsung HEIC motion photo ('mpvd' box, 'sefd' box pointing at it)
- CAM_0009.MTS                   : camcorder video (AVCHD): 2022-12-17 11:16:52 +01:00, Sony HDR-CX115E, São Tomé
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

def make_camcorder():
    """Camcorder video (AVCHD): interlaced 1440x1080, open groups of pictures, AC-3 sound; date, zone, brand and position beside the pictures."""
    f = out / 'CAM_0009.MTS'; fill = 'A' * 200
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=d=4:s=1440x1080:r=25', '-f', 'lavfi', '-i', 'sine=d=4:r=48000', '-vf', 'setsar=4/3', '-c:v', 'libx264',
                    '-flags', '+ildct+ilme', '-x264opts', 'tff=1:aud=1:open-gop=1:keyint=12', '-b:v', '3M', '-bsf:v', 'h264_metadata=sei_user_data=086f3693-b7b3-4f2c-9653-21492feee5b8+' + fill,
                    '-c:a', 'ac3', '-b:a', '256k', '-ac', '2', '-mpegts_m2ts_mode', '1', '-f', 'mpegts', str(f)], check=True)
    ent = {0x18: b'\x02\x20\x22\x12', 0x19: b'\x17\x11\x16\x52', 0xb1: b'N\0\0\0', 0xb2: b'\0\0\0\x01', 0xb3: b'\0\x0c\0\x01', 0xb4: b'\0\x2f\0\x01', 0xb5: b'E\0\0\0', 0xb6: b'\0\x06\0\x01',
           0xb7: b'\0\x2b\0\x01', 0xb8: b'\0\x22\0\x01', 0xe0: b'\x01\x08\x31\x00', 0xe4: b'HDR-', 0xe5: b'CX11', 0xe6: b'5E\0\0'}
    d = bytes.fromhex('17ee8c60f84d11d98cd60800200c9a66') + b'MDPM' + bytes([len(ent)]) + b''.join(bytes([k]) + v for k, v in sorted(ent.items()))
    nal, z = bytearray(), 0
    for x in bytes([5, len(d)]) + d + b'\x80':
        if z >= 2 and x <= 3: nal.append(3); z = 0
        nal.append(x); z = 0 if x else z + 1
    b = bytearray(f.read_bytes()); at = [] # where each byte of the pictures is in the file
    for p in range(4, len(b), 192):
        if ((b[p + 1] & 31) << 8 | b[p + 2]) == 0x1011 and b[p + 3] & 16: at += range(p + 4 + (1 + b[p + 4] if b[p + 3] & 32 else 0), p + 188)
    es = bytes(b[i] for i in at); k = es.find(fill.encode()); assert k > 0
    while k > 0:
        a = k - 18; assert es[a] == 5, es[a:a + 4] # this message, then the end of its unit
        end = k + 200
        while es[end:end + 3] not in (b'\0\0\1', b'\0\0\0'): end += 1
        for i, x in enumerate(bytes(nal).ljust(end - a, b'\0')): b[at[a + i]] = x
        k = es.find(fill.encode(), end)
    f.write_bytes(b)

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
    make_camcorder()
else:
    print('ffmpeg not found: video fixtures skipped')
print('fixtures written to', out)
