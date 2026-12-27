# Report of t_damage.py: python3 tests/weekly/damage_report.py OUT   (repo root; perl for ExifTool, Pillow as the other reader)
# Per file, from the original (tests/output/dmg_in) to the 3rd save: blocks that multiply, size not stable, picture or motion video
# changed, date not readable by ExifTool or Pillow (the Samsung Gallery does not use ExifTool), tags gone, new validation warnings.
# A photo left pending (ExifTool refused it, error told) must be unchanged byte for byte. Exit status 1 on a problem; « note » lines
# are left to judgement (warnings that Vérifier already tells and puts right, renumbered IPTC copies of ExifTool's test files).
import glob, hashlib, json, os, re, subprocess, sys
from PIL import Image
import pillow_heif; pillow_heif.register_heif_opener()
D = sys.argv[1]; IN = 'tests/output/dmg_in/'
ET = ['perl', glob.glob('.cache/exiftool-*/exiftool')[0]]
WANT = '2021:03:13 13:23:33' # date of the 3rd save
def et(args, f):
    try: return json.loads(subprocess.run(ET + ['-j', '-G1', '-a', '-n', *args, f], capture_output=True, text=True).stdout)[0]
    except Exception: return {}
def segs(b):
    if b[:2] != b'\xff\xd8': return None
    i, c = 2, {'exif': 0, 'xmp': 0, 'iptc': 0, 'heads': 0}
    while i + 4 < len(b) and b[i] == 0xFF and b[i + 1] != 0xDA:
        L = b[i + 2] << 8 | b[i + 3]; p = b[i + 4:i + 44]
        if b[i + 1] == 0xE1 and p.startswith(b'Exif\0'):
            c['exif'] += 1; k = 0
            while b[i + 4 + 6 * k:i + 10 + 6 * k] == b'Exif\0\0': k += 1
            c['heads'] = max(c['heads'], k)
        elif b[i + 1] == 0xE1 and p.startswith(b'http://ns.adobe.com/xap'): c['xmp'] += 1
        elif b[i + 1] == 0xED: c['iptc'] += 1
        i += 2 + L
    return c
def video(f):
    o = subprocess.run(ET + ['-b', '-MotionPhotoVideo', '-EmbeddedVideoFile', '-MicroVideo', f], capture_output=True).stdout
    return hashlib.sha1(o).hexdigest()[:10] if o else ''
def pil_date(f):
    try: e = Image.open(f).getexif(); return e.get_ifd(0x8769).get(36867) or e.get(306)
    except Exception as x: return 'ERR ' + type(x).__name__
EDITED = re.compile(r'^SourceFile$|^(ExifTool|System|File|Composite):|LastKeyword|XPKeywords|Categories|CatalogSets|GPS|DateTime|CreateDate|ModifyDate|MetadataDate|DateCreated|TimeCreated|DigitalCreation|Offset|TagsList|HierarchicalSubject|Subject|Keywords|IPTCDigest|CodedCharacterSet|RecordVersion|Warning|XMPToolkit|AndroidTimeZone|CreationDate|Thumbnail(Offset|Length)|PreviewImageStart|Padding|ExifByteOrder|MPImageStart|Validate|HasExtendedXMP|MediaDataSize|HandlerType|JpgFromRawStart')
warns = lambda f: {v for k, v in et(['-validate', '-warning'], f).items() if 'Warning' in k}
iptc = lambda t: {(re.sub(r'^IPTC\d+:', 'IPTC:', k), json.dumps(v)) for k, v in t.items() if k.startswith('IPTC')}
def every(f): # tag → all its values (a tag may be in several places of a file)
    out = {}
    for l in subprocess.run(ET + ['-args', '-G1', '-a', '-n', f], capture_output=True, text=True).stdout.splitlines():
        k, _, v = l[1:].partition('='); out.setdefault(k, set()).add(v)
    return out
res = json.load(open(f'{D}/r3/_res.json'))
bad = 0
for n in sorted(os.listdir(IN)):
    fs = [IN + n] + [f'{D}/r{r}/{n}' for r in (1, 2, 3)]
    if not all(os.path.exists(f) for f in fs): print('!! ' + n, 'missing'); bad += 1; continue
    bs = [open(f, 'rb').read() for f in fs]; probs, notes = [], []
    if n in res['dirty']:  # refused by ExifTool: told, and the photo as it was
        if any(x != bs[0] for x in bs[1:]): probs.append('pending but changed')
        else: notes.append('left as it was, error told')
        print(('!! ' if probs else 'ok ') + n, '; '.join(probs + notes)); bad += bool(probs); continue
    sizes, sg = [len(x) for x in bs], [segs(x) for x in bs]
    pics = [et(['-api', 'ImageHashType=SHA256', '-ImageDataHash'], f).get('File:ImageDataHash', '') for f in fs]
    vids = [video(f) for f in fs]
    t0, t3 = et([], fs[0]), et([], fs[3])
    d_et = t3.get('ExifIFD:DateTimeOriginal') or t3.get('XMP-exif:DateTimeOriginal') or t3.get('Keys:CreationDate')
    d_pil = pil_date(fs[3]) if n.lower().endswith(('jpg', 'png', 'webp', 'tif')) else None
    gone = sorted(k for k in t0 if not EDITED.search(k) and k not in t3 and not k.startswith('IPTC'))
    gone_iptc = sorted(k for k, _ in iptc({k: v for k, v in t0.items() if not EDITED.search(k)}) - iptc(t3))
    v0, v3 = every(fs[0]), every(fs[3])
    changed = sorted(k for k in v0 if not EDITED.search(k) and k in v3 and not k.startswith('IPTC') and not v0[k] <= v3[k])
    new = sorted(warns(fs[3]) - warns(fs[0]))
    if sizes[2] != sizes[3]: probs.append(f'size {sizes}')
    if sg[0] and (sg[3]['heads'] > 1 or sg[2] != sg[3] or any(sg[3][k] > max(1, sg[0][k]) for k in ('exif', 'xmp', 'iptc'))): probs.append(f'blocks {sg}')
    if len(set(pics[1:])) > 1 or pics[3] != pics[0]: probs.append('picture changed')
    if len(set(vids)) > 1: probs.append('motion video changed')
    if not str(d_et or '').startswith(WANT): probs.append(f'date ExifTool {d_et}')
    if d_pil is not None and d_pil != WANT: probs.append(f'date Pillow {d_pil}')
    if gone: probs.append(f'gone {gone[:10]} ({len(gone)})')
    if gone_iptc: probs.append(f'IPTC gone {gone_iptc[:10]}')
    if changed: probs.append(f'changed {changed[:8]}')
    if new: notes.append(f'new warnings {new}')
    print(('!! ' if probs else 'ok ') + n, sizes, '; '.join(probs + notes))
    bad += bool(probs)
print('PROBLEMS', bad); sys.exit(bool(bad))
