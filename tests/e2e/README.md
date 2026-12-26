# End-to-end tests (Playwright, Python)

Development scripts that drive headless Chrome. They expect the built page and the fixtures to be
served over HTTP on port 8765 (OPFS, the browser's private file system, is used as the "user folder"):

```bash
pip install playwright pillow pillow-heif numpy
python tests/e2e/make_fixtures.py
npm run build
mkdir -p tests/output
# serve dist/Photos-metadonnees.html and tests/fixtures/ from the same directory, e.g.:
cp dist/Photos-metadonnees.html tests/ && (cd tests && python -m http.server 8765) &
python tests/e2e/t_flow.py http://localhost:8765/Photos-metadonnees.html
```

| Script | Checks |
|---|---|
| `t_flow.py` | title, keywords, time-zone conversion, offline city search, place names, rename, save, backups |
| `t_flow2.py` | full-size HEIC, preview decoding, summer time, multi-line caption |
| `t_engine.py` | ExifTool engine broken while saving (WebAssembly trap): worker restarted, every photo still saved |
| `t_rules.py` | filter rules (field + condition + value, all / any, saved) and the simple view |
| `t_savedfilters.py` | a keyword rule, saved filters (save, apply, rename, delete), folder name in folder groups |
| `t_rename.py` | custom rename pattern with counter starting at 5 |
| `t_caplines.py` | lines under the photos: number chosen = number drawn, every view and size, phone and computer |
| `t_batch.py` | batch editing: check-box selection, author + "© année + auteur", keyword, time only, shift, time zone, ExifTool read-back |
| `t_layout.py` | large photo view on a desktop (arrows, Escape, face drawn on the large photo, batch browsing) and the phone layout (tab bar, tap opens the panel, large view); screenshots in `output/` |
| `t_tablet.py` | tablet, unfolded phone, phone sideways: panel beside the photos, folding / unfolding, nothing out of its place (apk.html) |
| `t_swipe.py` | one photo selected: previous / next by dragging (finger, mouse) and arrow keys; open time zone list kept when the panel is redrawn |
| `t_library.py` | library and online backup with two browser profiles against `mock_apps_script.mjs` (the real `Code.gs`, port 8767, started by the script): set-up, keywords/authors/templates, readable sheets, configuration link, place and rename templates, tree editor (rename, move, drag and drop, ungroup, collapse), deletion seen by the other device; "Copie des originaux" off by default |
| `t_install.py` | online version: manifest, service worker, install button, offline reload (serve index.html + `web/*` on port 8766) |
| `t_share.py` | online version: share target (form POST to `./partage` as Android sends it), shared photos opened, edited, saved to a chosen folder, replace / keep both, folder remembered (needs `fixtures/` next to index.html on port 8766) |
| `t_motion.py` | motion photos (Samsung JPEG/HEIC, Pixel): badge, « Photo animée » section, « Supprimer le mouvement » on one photo and a selection, save, still image decodes, no video left, other metadata kept; saving a file that changes on disk after `getFile()` (stale snapshot) |
| `t_draw.py` | person added on the large photo (zoom, frame, name proposed), faces changed / removed from the floating buttons, phone and computer |
| `t_same.py` | two builds side by side (reference and new): write arguments, parsing, panels, grid and dialogs must be identical (`EQUIVALENT`); see the main README, *Tests* |
| `t_faces.py` | face detection, naming → `Personnes/…` keywords, learning and suggestions (needs portraits in `fixtures/faces/`; slow without a GPU) |

Written files are copied to `tests/output/` and can be checked with ExifTool.
