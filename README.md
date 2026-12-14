# Photos — métadonnées

A photo metadata editor that is **one HTML file**. Open it in Microsoft Edge or Google Chrome,
point it at a folder, edit dates, time zones, keywords, titles, captions, locations and the
people in your photos, then press **Save**: the files are rewritten in place, in the same
metadata fields that [digiKam](https://www.digikam.org/) uses.

Nothing is installed and nothing leaves the computer: the page carries its own copy of
[ExifTool](https://exiftool.org/) compiled to WebAssembly, a HEIC decoder and a face detector.

The user interface is in French.

---

## Why

The project started on a work computer where desktop software (digiKam included) could not
run, but a modern browser could. The goal was to keep tagging HEIC and JPEG photos exactly the
way digiKam does, so that the same library can still be opened in digiKam, Aves or any
ExifTool-based tool later, without any conversion.

## Features

| Area | What you can do |
|---|---|
| Folder | Open a local folder (optionally with sub-folders); thumbnails, sort by name or date, filter by name/title/keyword/place. |
| Date & time | Set the shooting date, or shift a selection by days/hours/minutes/seconds. |
| Time zone | Pick an IANA zone (DST-aware for each photo's date) or a fixed offset. Either keep the displayed local time and only record the zone, or keep the same instant and recompute the local time. Can propose the zone of the photo's GPS position. |
| Title & caption | Single or batch editing; mixed values are shown as such and only overwritten if you type. |
| Keywords | Hierarchical keywords (`Lieux/France/Paris`), add/remove on a whole selection, partial keywords shown with their count, autocomplete from the folder. |
| Location | GPS coordinates (map, paste from Google Maps, or offline city search), altitude, place names (sub-location, city, region, country, country code), reverse geocoding from GPS. |
| People | Draw face regions, name them, automatic face detection, name suggestions learned from faces already named (including faces named in digiKam). Naming a face adds the `Personnes/<Name>` keyword, as digiKam does. |
| Renaming | Free pattern with your own text and tokens `[AAAA] [AA] [MM] [JJ] [hh] [mm] [ss] [n] [nom] [titre]`; counter `[n]` with a chosen start value, step 1, no leading zeros; collision-safe. |
| Saving | All edits stay pending (marked on the thumbnails) until **Enregistrer** / Ctrl+S. Originals are copied to `_originaux/` first (can be switched off). |

## Using it

**Online:** https://yanninho65.github.io/photos-metadonnees/ (published by GitHub Actions on every push
to `main`). The page is static: photos are read and written on your own computer, nothing is
uploaded. To use it offline, save it with the browser menu (Save page as…) and open the file.

1. Open the online page, or download `Photos-metadonnees.html` (from `dist/` after a build).
2. Open it in **Edge or Chrome** (desktop). Firefox and Safari lack the File System Access API
   needed to write files in place.
3. Click **Ouvrir un dossier**, allow editing when the browser asks.
4. Select photos (click, Ctrl+click, Shift+click, Ctrl+A), edit in the right-hand panel.
5. Click **Enregistrer** (or Ctrl+S).

The first folder takes a few seconds while ExifTool starts. Face detection loads its models on
first use (a few more seconds) and is much faster on a computer with a GPU.

## What is written where

The fields mirror the digiKam set-up this tool was built for (Settings ▸ Metadata ▸ Advanced):

| Edit | Tags written |
|---|---|
| Keywords | `XMP-digiKam:TagsList` (path, `/`) · `XMP-lr:HierarchicalSubject` (path, `\|`) · `XMP-dc:Subject` (full path, `/`) · `IPTC:Keywords` (leaf only, JPEG/TIFF) |
| Title | `XMP-dc:Title` · `XMP-acdsee:Caption` · `IPTC:ObjectName` (JPEG/TIFF, 64 chars) |
| Caption | `XMP-dc:Description` · `EXIF:ImageDescription` · `EXIF:UserComment` · `IPTC:Caption-Abstract` (JPEG/TIFF) |
| Date | `EXIF:DateTimeOriginal`, `CreateDate`, `ModifyDate` · `XMP-exif:DateTimeOriginal`, `DateTimeDigitized` · `XMP-photoshop:DateCreated` · `XMP-tiff:DateTime` · `XMP-xmp:CreateDate`, `ModifyDate`, `MetadataDate` · `IPTC:DateCreated/TimeCreated`, `DigitalCreationDate/Time` (JPEG/TIFF) |
| Time zone | `EXIF:OffsetTimeOriginal`, `OffsetTimeDigitized`, `OffsetTime`, and the offset appended to every XMP and IPTC date/time above |
| GPS | `GPS:GPSLatitude/Ref`, `GPSLongitude/Ref`, `GPSAltitude/Ref`, `GPSMapDatum` · `XMP-exif:GPSLatitude`, `GPSLongitude`, `GPSAltitude/Ref` |
| Place names | `XMP-iptcCore:Location`, `CountryCode` · `XMP-photoshop:City`, `State`, `Country` · IPTC `Sub-location`, `City`, `Province-State`, `Country-PrimaryLocationName`, `Country-PrimaryLocationCode` (3 letters) |
| People | `XMP-mwg-rs:RegionInfo` (MWG regions, type Face, normalized, plus `AppliedToDimensions`) · `XMP-MP:RegionInfoMP` (Microsoft Photo regions) · keyword `Personnes/<Name>` in all keyword fields |

Reading follows digiKam's order (e.g. keywords from `TagsList`, then `HierarchicalSubject`,
`dc:Subject`, IPTC). Only the groups you actually changed are rewritten.

## Technical choices

**One self-contained HTML file.** No installer, no server, no admin rights, works offline, can
be copied on a USB stick or a shared drive. Everything (app, workers, WebAssembly, models) is
inlined by the build; large binaries are gzip + base64 and decompressed with the browser's
native `DecompressionStream`.

**File System Access API.** `showDirectoryPicker({ mode: 'readwrite' })` gives real handles on
the user's folder, so saving rewrites the file where it is (`createWritable`, which writes to a
temporary file and swaps on close) instead of downloading copies. It works from `file://` in
Chromium browsers.

**ExifTool, not a JavaScript EXIF library.** Writing HEIC metadata safely (EXIF and XMP items
inside the ISO-BMFF container, `iloc` offsets) and covering EXIF + XMP + IPTC + MWG structures
consistently is what ExifTool does best; JavaScript libraries are mostly read-only or JPEG-only.
ExifTool runs through [zeroperl](https://github.com/uswriting/zeroperl) (Perl compiled to WASI
WebAssembly). The Perl script is taken from
[`@uswriting/exiftool`](https://www.npmjs.com/package/@uswriting/exiftool), but the runtime is
driven directly (`src/etcore.mjs`) to:
- read metadata for several files in one ExifTool run (the Perl start-up dominates the cost);
- pass every argument through an argfile (`-@`), with `#[CSTR]` lines for values containing
  line breaks, so any character is safe;
- treat warnings as warnings (the package wrapper fails on any stderr output);
- use ExifTool's built-in geolocation database (`-listgeo`, `-api geolocation=…`) for offline
  city search, reverse geocoding and time-zone lookup.

**Web Workers.** ExifTool and the HEIC decoder each run in a worker created from an inline blob,
so the interface stays responsive; Perl calls are serialized in the worker.

**HEIC previews.** Chromium cannot display HEIC, so `libheif-js` decodes previews in a worker
(OffscreenCanvas → JPEG). If the file has an EXIF thumbnail it is used for the grid instead,
which is much faster.

**Time zones.** Offsets are computed with `Intl.DateTimeFormat` for the photo's own local date,
so a July photo in `Europe/Paris` gets `+02:00` and a December one `+01:00`.

**Faces.** [`@vladmandic/face-api`](https://github.com/vladmandic/face-api) (TensorFlow.js) with
the SSD MobileNet v1 detector, 68-point landmarks and the 128-d recognition model, loaded only
when first used. Models are embedded and served to the library by intercepting its `fetch`
calls. Two pitfalls are handled in `ensureFaceApi()`: the WebGL backend is only requested when
the browser actually offers WebGL (otherwise TensorFlow.js falls back to its WASM backend, whose
files are not bundled, and never becomes ready); and `faceapi.env.monkeyPatch()` must receive
DOM factories for canvases and images, because its defaults call `new HTMLCanvasElement()`,
which throws inside a promise and silently stalls detection. Photos are analysed at up to
1280 px on the long side. Name suggestions compare descriptors (Euclidean distance < 0.55) with a small
library kept in the browser's `localStorage` (never in the photos). "Apprendre du dossier"
builds that library from faces already named in the folder, e.g. by digiKam.
Region coordinates follow the MWG rule: relative to the stored image before EXIF Orientation.
JPEG previews are shown rotated by the browser, so drawn/detected boxes are converted back to
stored coordinates; HEIC previews come from libheif with its own rotation applied and are used
as is.

**Map.** Leaflet is embedded; only the OpenStreetMap tiles need Internet. Without it, the map is
hidden and coordinates can still be typed, pasted or found with the offline city search.

## Project layout

```
src/
  template.html      page skeleton and CSS (placeholders filled by the build)
  app.js             user interface, reading/writing logic, renaming, faces
  worker-et.js       ExifTool worker (read batches, write, geolocation)
  etcore.mjs         minimal ExifTool runner on zeroperl (shared with Node tests)
  worker-heif.js     HEIC preview worker (libheif)
scripts/
  extract-exiftool.mjs   extracts the ExifTool script from @uswriting/exiftool into .cache/
tests/
  exiftool.test.mjs  Node test: writes every field group with buildArgs-like arguments and reads them back
  e2e/               Playwright (Python) end-to-end scripts used during development
build.mjs            bundles everything into dist/Photos-metadonnees.html
```

## Building

Requires Node.js 20+.

```bash
npm install
npm run build          # runs scripts/extract-exiftool.mjs, then build.mjs
# → dist/Photos-metadonnees.html (about 23 MB)
```

## Tests

```bash
npm test               # Node: ExifTool round-trip on generated fixtures
```

The end-to-end scripts in `tests/e2e/` drive headless Chrome with Playwright (Python). They copy
fixtures into the browser's Origin Private File System, open it as if it were a user folder,
edit through the UI, save, and verify the written files with ExifTool. Fixtures are generated by
`tests/e2e/make_fixtures.py` (Pillow + pillow-heif).

## Known limitations

- Edge or Chrome on a desktop only (File System Access API).
- IPTC cannot be stored in HEIC files; HEIC gets EXIF + XMP only (digiKam does the same).
- The file's "modified" date in the file explorer becomes the save date; the shooting date is
  what the metadata holds.
- RAW files are listed only for DNG; other RAW formats are not handled.
- The face library lives in the browser profile; clearing browser data erases it (the names in
  the photos are not affected).
- If an IT policy disables the File System Access API in Edge, folders cannot be opened.

## Third-party components

| Component | Use | License |
|---|---|---|
| [ExifTool](https://exiftool.org/) by Phil Harvey | metadata engine | Perl (Artistic / GPL) |
| [zeroperl](https://github.com/uswriting/zeroperl) / `@6over3/zeroperl-ts` | Perl in WebAssembly | see package |
| [`@uswriting/exiftool`](https://www.npmjs.com/package/@uswriting/exiftool) | ExifTool script packaging | Apache-2.0 |
| [libheif-js](https://github.com/catdad-experiments/libheif-js) | HEIC decoding | LGPL-3.0 |
| [Leaflet](https://leafletjs.com/) | map | BSD-2-Clause |
| [face-api](https://github.com/vladmandic/face-api) (TensorFlow.js inside) | face detection/recognition | MIT (TF.js: Apache-2.0) |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) tiles | map background (online) | ODbL data |

The built HTML file bundles these components; keep their notices when redistributing it.

## License

To be chosen by the author before publishing (the bundled components above are compatible with
common open-source licenses such as GPL-3.0; check LGPL obligations for libheif if you pick a
permissive license).
