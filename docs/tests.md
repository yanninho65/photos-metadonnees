# Build and test

```bash
npm install
npm run build                       # fetch-exiftool (git) + build.mjs → dist/Photos-metadonnees.html (NOMIN=1 node build.mjs: readable names for profiling)
pip install playwright pillow pillow-heif numpy --break-system-packages   # Chrome at /usr/bin/google-chrome; ffmpeg for videos
python3 tests/e2e/make_fixtures.py
HEIC_FIXTURE=tests/fixtures/IMG_0001.heic npm test    # library + Apps Script sandbox, ExifTool round trip, motion
mkdir -p tests/output && cp dist/Photos-metadonnees.html tests/ && (cd tests && python3 -m http.server 8765 &)
for t in t_motionplay t_extract t_savebar t_savequeue t_flow t_flow2 t_rename t_batch t_layout t_library t_tagrules t_tagmulti t_tagpick t_uptags t_video t_motion t_pending t_sections t_faceorient t_suggest t_district t_pasteplace t_filters t_grouptags t_extras t_raw t_rules t_savedfilters t_engine t_draw t_simpleedit t_fastscroll t_people t_check t_multivals t_swipe t_autotags t_autosuffix t_dups t_caplines t_libstore t_seconds t_longnames t_searchall t_faceturn; do python3 tests/e2e/$t.py; done
python3 tests/e2e/t_facelearn.py    # corrections, refusals, sure proposals, Réanalyser, speed (synthetic faces)
python3 tests/e2e/t_facescan.py     # real detection: auto analysis, store, reload, save, night (needs apk.html, see below)
(cd tests && python3 e2e/t_floatbar.py)  # writes tests/output via relative paths
# online version: index.html + web/* + fixtures on 8766
mkdir -p /tmp/site && cp dist/Photos-metadonnees.html /tmp/site/index.html && cp web/* /tmp/site/ && cp -r tests/fixtures /tmp/site/
(cd /tmp/site && python3 -m http.server 8766 &) && python3 tests/e2e/t_install.py && python3 tests/e2e/t_share.py
# APK page in Chrome with tests/e2e/mock_native.js
node scripts/apk-assets.mjs && cp android/app/src/main/assets/index.html tests/apk.html && cp -r android/app/src/main/assets/parts tests/
for t in t_landtags t_waitfilter t_longlist t_manypins t_pickperf t_treefind t_subgroup t_continents t_depts t_above t_placeclean t_deptreg t_blocks t_geofix t_gpsmany t_pins t_incomplete t_strip t_hdr t_nightsave t_photocheck t_checksel t_dirwhen t_cutsave t_cutgo t_placebefore t_placemenu t_firstnames t_placelevels t_stopbar t_paths t_filebackup t_libbar t_cams t_today t_diraudit t_mergedir t_groupmenu t_dupjob t_dupmany t_review t_scales t_newtag t_placelang t_mapsearch t_zoom t_dupnight t_tablet t_select t_apk t_tagaudit t_todo t_links t_abbr t_files t_movedate t_filerules t_auto t_lacks t_mts t_apk_share t_sharearrange t_shareback t_apk_inplace t_cache t_checknight t_jobs t_native t_newviews; do python3 tests/e2e/$t.py http://localhost:8765/apk.html; done
python3 tests/kotlin/faces.py       # native faces = the page's, JpegScan.kt = jpegScan() (pip onnx onnxruntime; after run.sh for kotlinc)
tests/kotlin/merge.sh               # DirMerge.kt on real files (after run.sh for kotlinc)
tests/kotlin/run.sh                 # Kotlin reader = ExifTool on rich JPEG/HEIC/PNG/WebP/TIFF/MP4/MOV (/tmp/readfiles.jar)
python3 tests/e2e/t_phone.py http://localhost:8765/apk.html   # phone mode, rows from the Kotlin reader (needs run.sh first)
python3 tests/e2e/t_perf.py http://localhost:8765/apk.html     # tap times, 40,000 photos (all selected too), CPU ×4 (args: count, slowdown, limit ms; --rich = data of perfdata.py: people, faces, library, problems, every window; --prof=label with a NOMIN=1 build)
python3 tests/e2e/t_checkperf.py http://localhost:8765/apk.html # Vérifier full of problems, 36,000 photos (same options; --measure = no limits)
python3 tests/e2e/t_faceperf.py http://localhost:8765/apk.html # Personnes with 26,000 faces, CPU ×2 (args: faces, slowdown; --measure = no limits)
```

- `tests/android/native.py`: real Android (`android-test.yml`, input `background=false` for this one alone, 8 min, on any branch, publishes nothing): native faces, pictures, check and crops = the page's, time per photo of both. To run after any change to the native side.
- `tests/android/hdr.py` (`background=hdr` for this one alone, 6 min): HDR photo drawn under the page, colour mode. To run after any change to `HdrView` or the large view.
- `tests/android/save.py` (same workflow, `background=save` for this one alone, 6 min): notification of a save (permission asked then), app left from its very start.
- `tests/android/mts.py` (`background=mts` for this one alone, 8 min): .mts in the index, converted, originals byte for byte. To run after any change to `MediaWriter` or `mts.js`.
- `tests/android/dups.py` (`background=dups` for this one alone, 16 min): search of the duplicates, app left, screen off.
- `tests/android/background.py`: same workflow, about 25 min more: analysis with the app left, screen off, page then app ended by the system. To run after any change to `AnalysisService`, `PageView`, `NightFaces`.
- `mock_native.js`: native side with `window.__mockNative`; phone index served when `window.__mockIndex` is set (rows, gone, excl, `hidden`, `extraFolders`), by pages (`more`).
- `t_video.py` needs `TZ=America/New_York`. `t_library.py` starts `mock_apps_script.mjs` (port 8767). `t_faces.py` and
  `t_facescan.py` need photos with faces in `tests/fixtures/faces/` (not committed; face-api's `demo/sample1-6.jpg` from
  raw.githubusercontent.com work for `t_facescan.py`). OSM tiles may be blocked in the sandbox (not needed).
- `tests/e2e/ask.py`: `auto_ask(pg, answer)` answers the page's questions (`dialog.ask`); a test that clicks them itself must not use it.
- Tests share `tests/output/`: two run at once may overwrite each other's files (run a failure again alone).
- Weekly pass, `tests/weekly/` (files in `tests/output/`, never real photos): `make_files.py` (damaged / unusual files `dmg_in/`, speed files `bench/`; needs `tests/fixtures/faces/sample1-6.jpg`), `t_damage.py OUT [page]` (3 saves by the page) then `damage_report.py OUT` (blocks, size, picture, motion video, date by ExifTool and Pillow, tags gone; exit 1 on a problem), `node tests/weekly/repairs.mjs` (each repair of Vérifier loses only what it tells), `bench.py PAGE OUT.json` (faces, file check, folder read) and `bench.py --compare A.json B.json` (times; exit 1 if faces or check results differ).
- Refactoring check: `t_same.py` compares `base.html` (published page) and `new.html` served with `fixtures/` → must print `EQUIVALENT`.
- ExifTool update: change `config.exiftool`, build (checks version), tests, push, run `pages.yml`.
