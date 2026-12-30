"""A phone like Yann's for the speed tests: many photos with people, places, automatic keywords, faces analysed, files
checked, and many problems of every kind for « Vérifier ». No real photo, no thumbnail."""
import json, random
UA = 'Mozilla/5.0 (Linux; Android 16; SM-S948B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36 PhotosMetaApk/1.0.0'
SPOTS = [(48.8566, 2.3522, 'Paris', 'Île-de-France', 'France', 'FR'), (47.218, -1.553, 'Nantes', 'Pays de la Loire', 'France', 'FR'), (45.76, 4.84, 'Lyon', 'Auvergne-Rhône-Alpes', 'France', 'FR'),
         (38.90, -77.04, 'Washington', 'District of Columbia', 'États-Unis', 'US'), (40.71, -74.0, 'New York', 'New York', 'États-Unis', 'US'), (-33.45, -70.66, 'Santiago', 'Santiago Metropolitan', 'Chili', 'CL'),
         (43.70, 7.26, 'Lyon', "Provence-Alpes-Côte d'Azur", 'France', 'FR'), (14.604, -61.07, 'Fort-de-France', 'Martinique', 'France', 'FR'), (5.55, -0.2, 'Accra', 'Greater Accra', 'Ghana', 'GH')]
PEOPLE = [f'Personne {i}' for i in range(120)]

def rows(n):
    R = random.Random(1); out = []
    for i in range(n):
        y, mo, d = 2015 + i % 11, 1 + (i // 300) % 12, 1 + (i // 11) % 28; la, lo, city, state, land, cc = SPOTS[(i // 40) % len(SPOTS)]
        who = ['Yann Blanché', 'Marine', 'Pierre Martin'][(i // 9) % 3]
        m = {'ExifIFD:DateTimeOriginal': f'{y}:{mo:02d}:{d:02d} {i % 24:02d}:{i % 60:02d}:00', 'ExifIFD:OffsetTimeOriginal': '+01:00' if i % 10 else '+09:00', 'IFD0:Model': ['SM-S948B', 'SM-S911B', 'iPhone 14'][(i // 9) % 3], 'IFD0:Make': 'samsung', 'File:FileType': 'JPEG' if i % 200 else 'PNG'}
        tags = [f'Année/{y}'] if i % 4 else []
        tags += [f'Divers/Sujet {i % 60}'] if i % 3 else []
        if i % 5: m['XMP-dc:Creator'] = [who]; tags += [f'Auteur/{who}'] if i % 6 else []
        if i % 2: m.update({'GPS:GPSLatitude': la + (i % 7) * .01, 'GPS:GPSLatitudeRef': 'N' if la > 0 else 'S', 'GPS:GPSLongitude': abs(lo) + (i % 5) * .01, 'GPS:GPSLongitudeRef': 'E' if lo > 0 else 'W'})
        if i % 3: m.update({'XMP-photoshop:City': city, 'XMP-photoshop:State': state, 'XMP-photoshop:Country': land, 'XMP-iptcCore:CountryCode': cc}); tags += [f'Ville/{city}', f'Pays/{land}'] if i % 7 else []
        if i % 9 == 0: m['XMP-dc:Title'] = f'Été {i}'; m['IPTC:ObjectName'] = f'Ancien titre {i}'
        if i % 900 == 0: m['XMP-dc:Title'] = f'For?t {i}'
        if i % 4 == 0:
            names = R.sample(PEOPLE, 1 + i % 2)
            m['XMP-mwg-rs:RegionInfo'] = {'AppliedToDimensions': {'W': 4000, 'H': 3000, 'Unit': 'pixel'}, 'RegionList': [{'Area': {'X': .15 + .3 * k, 'Y': .15, 'W': .1, 'H': .1, 'Unit': 'normalized'}, 'Name': p, 'Type': 'Face'} for k, p in enumerate(names)]}
            tags += [f'Personnes/{p}' for p in names] if i % 5 else []
        if i % 700 == 0: tags += ['divers/sujet 1']
        if tags: m['XMP-digiKam:TagsList'] = tags
        if tags and i % 8 == 0: m['IPTC:Keywords'] = ['Autre']
        rel = f'DCIM/{y}/{str(y)[2:]}-{mo:02d}-{d:02d} Sortie {i % 3}/' if i % 2 else 'DCIM/Camera/'
        out.append([i + 1, f'mock:{rel}IMG_{i:05d}.jpg', rel, f'IMG_{i:05d}.jpg', 'image/jpeg', 2000000 + i % 5000, 1700000000 + i, 0, 4000, 3000, 0, i + 1, m])
    return out

def init(n): return 'window.__mockIndex = ' + json.dumps({'rows': rows(n), 'gone': [], 'excl': [], 'seq': n}) + ';'

# Library, faces and file checks put in this device's stores; the page is to be loaded again after
FILL = """async ([N, F]) => {
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const unit = (r) => { const v = Array.from({ length: 128 }, rnd), n = Math.hypot(...v); return v.map(x => x / n * r); };
  const near = (c, r) => { const u = unit(r); return c.map((x, i) => Math.round((x + u[i]) * 1e4) / 1e4); };
  const M = __photoMeta, L = M.lib(), known = Array.from({ length: 120 }, () => unit(0.6)), other = Array.from({ length: 200 }, () => unit(0.6));
  known.forEach((c, i) => { L.faces['Personne ' + i] = { t: 1000 + i, d: Array.from({ length: 20 }, () => near(c, 0.3)) }; L.tags['Personnes/Personne ' + i] = { t: 1 }; });
  for (let i = 0; i < 1500; i++) L.tags[`Divers/Groupe ${i % 40}/Mot ${i}`] = { t: 1 };
  for (const [k, p] of [['city', 'Ville'], ['country', 'Pays'], ['author', 'Auteur'], ['year', 'Année']]) L.autotags[k] = { t: 1, p, s: k };
  M.libPut('tags', 'Divers');
  const open = (name, stores) => new Promise((r, j) => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); q.onerror = j; q.onupgradeneeded = () => stores.forEach(s => q.result.createObjectStore(s)); });
  const db = await open('photos-meta-faces', ['st', 'scan', 'crop']), ck = await open('photos-meta-check', ['chk']);
  const stamp = (i) => `${2000000 + i % 5000}:${1700000000 + i}000`, done = (tx) => new Promise((r, j) => { tx.oncomplete = r; tx.onerror = j; });
  let n = 0;
  for (let from = 0; from < N; from += 1000) {
    const tx = db.transaction(['st', 'scan'], 'readwrite'), tc = ck.transaction('chk', 'readwrite');
    for (let i = from; i < Math.min(N, from + 1000); i++) {
      const f = []; for (let j = 0; i % 2 === 0 && j < 2 && n < F; j++, n++) { const w = n % 10, c = w < 4 ? known[n % 120] : w < 7 ? other[n % 200] : null;
        f.push({ x: 0.1 + j * 0.3, y: 0.1, w: 0.1, h: 0.1, desc: Float32Array.from(c ? near(c, 0.33) : unit(0.9)) }); }
      tx.objectStore('st').put(stamp(i), 'm:' + (i + 1)); tx.objectStore('scan').put({ t: 1, full: 1, f }, 'm:' + (i + 1));
      const warn = {}, fix = {};
      if (i % 25 === 0) { warn.required = ['Missing required JPEG ExifIFD tag 0x9000 ExifVersion']; fix.required = { left: {}, lost: [] }; }
      if (i % 60 === 0) { warn.order = ['Entries in IFD0 are out of order']; fix.exif = { left: {}, lost: [] }; }
      if (i % 90 === 0) { warn.digest = ['IPTCDigest is not current']; fix.digest = { left: {}, lost: [] }; }
      tc.objectStore('chk').put({ t: Date.now(), s: '1:' + stamp(i), r: { cut: i % 5000 === 0, warn, fix, req: [], h: 2 } }, 'm:' + (i + 1));
    }
    await Promise.all([done(tx), done(tc)]);
  }
  db.close(); ck.close();
}"""

async def phone(ctx, url, n, faces=20000):
    """Page open on such a phone, everything read. → page"""
    await ctx.add_init_script(path='tests/e2e/mock_native.js'); await ctx.add_init_script(script=init(n))
    await ctx.route('**/fs/thumb*', lambda r: r.fulfill(status=200, content_type='image/gif', body=b'GIF89a\x01\x00\x01\x00\x00\x00\x00;'))
    await ctx.route('**/*tile*', lambda r: r.abort())
    pg = await ctx.new_page()
    ready = f'window.__photoMeta && __photoMeta.state.phone && __photoMeta.state.items.length === {n} && document.querySelector("#grid .card")'
    await pg.goto(url); await pg.wait_for_function(ready, timeout=120000); await pg.evaluate(FILL, [n, faces]); await pg.wait_for_timeout(1500)
    await pg.goto(url); await pg.wait_for_function(ready, timeout=120000)
    await pg.evaluate('__photoMeta.faceLoad()'); await pg.wait_for_timeout(15000 if faces else 1000)  # comparison of the faces, in the background
    return pg

async def prof_start(cdp):
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', {'interval': 500}); await cdp.send('Profiler.start')

async def prof_stop(cdp, label=''):
    """Prints where the time went (ms), alone then with what is called (NOMIN=1 build: readable names)"""
    pr = (await cdp.send('Profiler.stop'))['profile']; by = {n['id']: n for n in pr['nodes']}; own = {}; tot = {}; par = {c: n['id'] for n in pr['nodes'] for c in n.get('children', [])}
    name = lambda i: by[i]['callFrame']['functionName'] + ':' + str(by[i]['callFrame']['lineNumber'] + 1)
    for s, d in zip(pr['samples'], pr['timeDeltas']):
        own[name(s)] = own.get(name(s), 0) + d; seen = set(); i = s
        while i in by:
            if name(i) not in seen: seen.add(name(i)); tot[name(i)] = tot.get(name(i), 0) + d
            i = par.get(i)
    if label: print('##', label)
    for t, m, n in (('alone', own, 22), ('total', tot, 60)): print(f'  {t}:', ', '.join(f'{k} {v // 1000}' for k, v in sorted(m.items(), key=lambda x: -x[1])[:n]))
