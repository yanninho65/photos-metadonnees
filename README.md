# Photos — métadonnées

Photo/video metadata editor in **one self-contained HTML file** (ExifTool in WebAssembly, HEIC decoder, face
detector, all inlined). Opens a local folder in Edge/Chrome, edits in place, writes MWG/digiKam/Lightroom-compatible
fields. Same page wrapped in an Android app (WebView) to keep GPS positions and to browse/search every photo of the
phone through a native index. UI in French.

- Online: https://yanninho65.github.io/photos-metadonnees/ · APK: https://github.com/yanninho65/photos-metadonnees/releases/download/apk/Photos-meta.apk
- Nothing leaves the device except map tiles, address search text, and the optional library backup (Apps Script).

## Read first (working rules for Claude)

Read only by Claude. **This file is read whole at every task; then only the files of `docs/` the task touches** (not all of them):

| `docs/` | Read it for | Kept there |
|---|---|---|
| `bricks.md` | **any** window, list, button, field or tree added or changed (« Harmonization ») | shared building blocks, Yann's rules of look and use |
| `ui.md` | screens, bar, grid, search, captions, filters, groups, panel, date, time zone, large view, copy / paste, rename pattern, views of the phone | |
| `keywords.md` | keywords, automatic keywords, blocks, pins, library window, online backup, **anything new to remember** | what is stored where |
| `places.md` | GPS, names of places, quartier … continent, corrections, map, place → keyword | |
| `faces.md` | Personnes, faces, frames, analysis | |
| `check.md` | Vérifier, Doublons | |
| `tools.md` | À traiter, Incomplet, Automatisations, Voyages, Souvenirs, Noms de dossiers, Auteurs et appareils | |
| `files.md` | tags written, folder read, save, undo, next charge, rename, move, trash, motion photos, videos | « Metadata written » |
| `android.md` | Kotlin, `shim.js`, APK, analyses off screen | |
| `tests.md` | commands of build and tests, which test for what, weekly tools, ExifTool update | « Build and test » |

Find a name: `grep -n "name" README.md docs/*.md | cut -c1-300`, then `src/app.js`. Weekly pass: also `bricks.md`, `tests.md`, and the files of what changed.

**Keeping it light (at every edit):** a detail goes in its one file of `docs/`, never here; this file holds only what every task needs (≤ 16 KB), a file of `docs/` ≤ 20 KB (`wc -c README.md docs/*.md`; over it: condense or split, and update the table). Current state only (no history, no rationale stories), shortest wording that still lets you work, no duplication, accurate names. Rewrite rather than append.

Workflow on every request (do it without asking):
1. Change code, run the relevant tests (Node + e2e), push to `main`.
2. Run the site build: `gh api -X POST repos/yanninho65/photos-metadonnees/actions/workflows/pages.yml/dispatches -f ref=main` (pushes never build; `gh workflow run` needs GraphQL, blocked here). It starts `android.yml` (APK) by itself.
3. Report to Yann (in French) as soon as it is online — don't mention the README.
4. Then update this README / `docs/` and push (no build for that alone).

Yann's standing wishes:
- **Harmonization (permanent rule, checked by the weekly pass):** every window and list goes through the same engines and the same look (`docs/bricks.md`): one code per behaviour, one look per kind of element. A visible change that aligns an element on the common model is fine; anything else visible: ask Yann.
- Easy on phone and computer alike, the most room for the photos. Minimal help text in the UI: no explanations of where data is stored, no example placeholders in fields, only short hints (« ; », « / »). Exception: Vérifier explains in detail.
- Always: names and values never cut; actions of a list in the bottom bar, never at its top; buttons of a section on one line; page buttons always in sight; drag to put in order, never arrows; a way back from every window that opens photos; the keyboard only when a field is touched; any long work can be stopped from the page.
- Universal metadata (MWG), Lightroom-compatible; rating stars yes, colour labels no. Photos live in OneDrive: keep saving in place (OneDrive version history must survive).
- Proposals (GPS from neighbouring photos, saved keyword changes…) are never applied without his click.
- What the phone does faster by itself goes to the native side (`docs/android.md`, « Done by the phone itself »), with the page's own code as fallback and the same function in browsers. Heavy automatic work only while charging.
- Weekly optimization pass (scheduled task, Saturday evening): duplicates, dead code, harmonized dialogs, Android speed, files silently damaged by a save or a repair (saved 3 times, read by ExifTool and another reader), **no loss of function** (check with `t_same.py` + e2e). Weekly ExifTool update check (Saturday 19:30).
- Library backup via Google Apps Script, same method as his Pokédex and finance app.
- Workflows delete runs/artifacts/caches older than 48 h.

Words: « **night** » in the code and the docs = while the phone charges with enough battery, at any hour (`docs/files.md`, « Saves put off to the next charge »). « Yann's rule » = not to be changed without asking him. « Folder » = opened on a computer; « phone » = the app with its index.

## Architecture

| File | Role |
|---|---|
| `src/template.html` | skeleton + all CSS (colours: `light-dark()` vars `--surface`, `--surface2`, `--accent`, `--tonal`) |
| `src/app.js` | whole UI and logic (~17,000 lines; its sections and names: « In `src/app.js` » at the end of each file of `docs/`) |
| `src/readtags.js` | `READ_TAGS` (tag not listed = never reaches `parseMeta`); also the cache key and the Kotlin reader's spec |
| `src/worker-et.js` | ExifTool worker: read batches, write, `readRaw`, `geoSearch`, `geoParts`, `geoZones`, `placesAround` |
| `src/etcore.mjs` | zeroperl runner (shared with Node tests): argfile `-@` (`#[CSTR]` for newlines), `PERL_DESTRUCT_LEVEL=2`, `recycleIfLarge()` (768 MB, 384 MB phone), trap recovery (`isTrap()`, `trapRecoveries`, `breakForTest()`), `memoryBytes()` |
| `src/worker-heif.js` | HEIC previews (libheif → JPEG); EXIF thumbnail used first |
| `src/worker-dups.js` | `matcher()` of `dups.js` in a worker |
| `src/motion.js` | `jpegScan()` (picture data of a JPEG, same rules as `JpegScan.kt`), `stripMotionJpeg` (Samsung SEF trailer rebuild / Pixel appended video / orphan block; null = nothing to cut; refuses `QDIOBS`), `stripMotionHeicSef`, `movedVideo()` / `repointVideo()` (address of the video) |
| `src/check.js` | file checks: `isCut()`, `warningsOf()`, `REPAIRS` (one block rewritten, the rest kept, motion video included), `lostTags()`, `mendExif()`, `writeError()`, `checkFiles()` |
| `src/dups.js` | `fingerprint()`, `score()`, `matcher()`, `alikePairs()`, `groupPairs()`, `jpegPicture()`, `mdatRange()` |
| `src/mts.js` | AVCHD: `mtsMeta()` (same as `MtsReader.kt`), `mtsToMp4(src, write, end)`, `metaBoxes()`; no DOM |
| `src/patch.js` | `makePatch()` / `applyPatch()`: a file before a save told from the one after (test `tests/patch.test.mjs`) |
| `src/library.js` | library model + `libMerge()` (shared with Apps Script) |
| `src/raw.js` | `RAW_ARGS`, `rawRows()`, `rawTabs()` |
| `apps-script/Code.gs` | backup backend (build inlines `library.js`) |
| `web/` | manifest (share_target POST `./partage`, field `photos`), `sw.js` (network first; bump `CACHE` if file list changes), icons (`scripts/make-icons.py`) |
| `build.mjs` | bundles to `dist/Photos-metadonnees.html` (~29 MB; big binaries gzip+base64, `DecompressionStream`) |
| `scripts/fetch-exiftool.mjs` | clones ExifTool tag `package.json` `config.exiftool` (13.68) into `.cache/`, packs lib (`#exiftool-lib`, unpacked to `/lib`, first in `@INC`); `$SIG{INT/CONT}` lines commented |
| `scripts/zeroperl-patch.mjs` | esbuild plugin replacing zeroperl `fd_read` (read-ahead cache `node.__c`) and `fd_write` (buffer sized by `globalThis.__etOutHint`), and handing stdout over as bytes (decoded in one stream by `etcore.mjs`); build fails if source not found |
| `scripts/apk-assets.mjs` | built page + `android/shim.js` → `android/app/src/main/assets/index.html`; large binaries out of the page into `assets/parts/` (`data-src`, read by `partBytes()`) so that the app opens faster |
| `scripts/face-onnx.py` | face-api's three networks → `assets/faces/*.onnx` (CI and tests; not committed) |
| `android/` | `MainActivity.kt`, `MediaFiles.kt`, `FaceEngine.kt`, `FaceMath.kt`, `JpegScan.kt`, `MediaWriter.kt`, `PhotoIndex.kt`, `MetaReader.kt`, `Xmp.kt` + `shim.js` (see `docs/android.md`) |
| `tests/kotlin/` | `run.sh`: compiles the reader on the JVM (kotlinc from GitHub) and `compare.mjs` checks it against ExifTool |
| `tests/` | see `docs/tests.md` |

Key choices: File System Access API (`showDirectoryPicker` readwrite, `createWritable` in place); ExifTool not a JS lib;
workers from inline blobs; no CDN ever (bundle new libs in `build.mjs`); time offsets via `Intl` for the photo's own date
(only offset stored); faces = `@vladmandic/face-api` (SSD MobileNet, 1280 px, distance < 0.55, WebGL only if available,
`monkeyPatch` with DOM factories, models served by intercepting `fetch`); Leaflet + OSM tiles.

In `app.js`, state = `state`, `FIELDS`, `cur()`, `setEdit()`, `isDirty()`, `sel()`.

## Data model

- `item`: `{ id, name, ext, fileHandle, dirHandle, meta, edits, rename, … }`; shared photo has `file`, no handles → always `fileOf(item)`.
  Phone item: `mid` (MediaStore id), `src.media`, `fileDate` (taken or modified, local), `meta.light`.
- `item.edits` keys = `FIELDS`: `date`, `offset`, `title`, `desc`, `rating`, `author` (array), `rights`, `tags` (array), `gps`, `place`, `faces`, `motion` (only `false`), `fix` (array, see `docs/check.md`).
- Read `cur(item, f)`, write `setEdit(item, f, v)` (dropped if equal to original), then `afterEdit(items)`.
- Speed (40,000 photos on the phone): lists derived from all photos (filtered, sorted, groups, visible) are kept per view
  in `viewMemos` (key = view, filters, sort, `facet.keepVer`, phone scope) and dropped when `dataVer` moves. **Any change
  of a photo's data must call `touch(it)`** (done by `setEdit`, `afterEdit`, `clearEdits`, `takeMeta`, `addItem`,
  `resetItems`, `phoneUpsert/Remove`, `hydrate` when values differ); per-photo caches key on `it.v`. Clear `facet.keep`
  only via `clearKeep()`. Returned lists are shared: never sort/splice them. `touched` = log of the photos changed (new array = any photo). Memo drawn from some fields of all the photos: key `fieldVers('gps', 'date', …)`, not `dataVer`; from the library: `autoMem()` (tests writing in `lib()` directly: `__photoMeta.libBump()`). On phone the hidden panel is drawn when the
  edit view opens. Mixed values, text fields: name kept over the field, `fileValues()` + `fillField()` → « n valeurs », and on touch the values of the files with their count (`attachSuggest(el, vals)`; `run` = custom pick, e.g. a whole position); other fields `common()` → "valeurs différentes". Written only if picked or typed (altitude alone: each photo keeps its position).
- `item.bigUrl` (promise) / `item.bigSrc`, reset after save.
- Prefs in `localStorage` via `lsGet`/`lsSet`, prefix `pm.` (5 MB in all: nothing that grows goes there); library in IndexedDB `photos-meta`/`kv`/`lib` (`libReady()` awaited in `boot()`, `libStore()`; `pm.lib` only without a database, taken in at the next start); backup `pm.syncUrl`, `pm.syncKey`, `pm.syncAt`.
- ExifTool JSON groups: `IFD0:…`, `ExifIFD:…` on read; `EXIF:…` is enough on write.
- **Anything new to remember** goes in the library under `autotags['prefix|…']` (never a new collection: the deployed script would have to be replaced) and on one side, online or phone's file only: `docs/keywords.md`, « What is stored where ».

## Conventions

- UI text French; code, comments, README, commits English.
- Text field suggestions: give the input `list: '<datalist id>'` in `h()` → `attachSuggest()` (no browser datalist: chips `.sugglist` under the row after typing, or once touched when empty with `inp.first`, ≤ `SUGG_MAX`, word starts, accent-free, completes after last « ; », arrows/Enter/Escape; picking fires `input` + `change`).
- Reuse: `openSheet()`/`sheetHead()`, `searchPlaces()`, `addTiles()`, `withFaceApi()`/`findFaces()`, `pad()`, `plural()`, `structEsc()`.
- Bar and save buttons: change label with `$('span:not(.ic)', btn)`, never `textContent`. Hover styles inside `@media (hover: hover)`.
- `#grid` keeps `grid-auto-rows: max-content` (`t_layout.py`).
- Phone date pickers have no seconds: own field in `sectionDate()` when `touchMq` matches.
- New metadata field: `READ_TAGS` → `parseMeta()` → `FIELDS` → `buildArgs()` (IPTC under `if (iptc)`) → `section…()` in `renderPanel()` → tests (`exiftool.test.mjs` round trip + e2e).
- E2E: find sections by title (`#panel section:has(h3:text-is("…"))`); set `datetime-local` via `eval_on_selector` (Playwright `fill` rejects seconds).

## Limitations

File System Access API needed (Edge/Chrome); no IPTC in HEIC; videos MP4/MOV/M4V/3GP only (.mts/.m2ts: shown and converted; field-coded (PAFF) files and AC-3 playback on the S26 not tested), held in memory while
written; phone index = files present on the phone (MediaStore), no extended XMP, faces analysed at night (whole night without battery restriction, else ≤ 6 × 9 min; newest first) or on demand; RAW = DNG only; browser on Android gets blank GPS (use the app); library in browser profile unless backed up;
Sheet is rewritten (edit in page); motion photos tested on Samsung/Pixel-like files.

Bundled: outlines of the Paris arrondissements (blackmad/neighborhoods), ExifTool (Artistic/GPL), zeroperl-ts, libheif-js (LGPL-3.0), Leaflet (BSD-2), face-api (MIT, TF.js Apache-2.0).
Keep their notices when redistributing. Project licence not chosen yet.
