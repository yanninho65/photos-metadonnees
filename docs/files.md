# Files: read, write, save, undo, rename, move, videos

## Open and cache

- **Folder**: open local folder (header button `#btn-open`); **Sous-dossiers** (Vue sheet, `state.recursive`, `pm.recursive`) re-reads at once (asks if edits pending).
  Metadata cache per file in IndexedDB `photos-meta-cache` (key `root/rel/name`, same size + date → no ExifTool read;
  version `META_CACHE_V` from `READ_TAGS`; embedded thumbnail dropped for JPEG/PNG/WebP; weekly prune > 180 days).

## Metadata written

Only edited groups are rewritten. IPTC only for JPEG/TIFF (never HEIC). Read order follows digiKam.

| Edit | Photo tags |
|---|---|
| Keywords | `XMP-digiKam:TagsList` (`/`) · `XMP-lr:HierarchicalSubject` (`\|`) · `XMP-dc:Subject`, `IPTC:Keywords` (last level). Emptied: `XMP-microsoft:LastKeywordXMP`, `LastKeywordIPTC`, `EXIF:XPKeywords`, `XMP-acdsee:Categories`, `XMP-mediapro:CatalogSets` |
| Title | `XMP-dc:Title` · `IPTC:ObjectName`. Emptied: `EXIF:XPTitle`, `XMP-acdsee:Caption` |
| Caption | `XMP-dc:Description` · `EXIF:ImageDescription` · `IPTC:Caption-Abstract`. `UserComment`, `XPComment`, `XMP-exif:UserComment`, `XMP-tiff:ImageDescription`, `XMP-acdsee:Notes` emptied only if they held the old caption (`meta.descCopies`) |
| Rating | `XMP-xmp:Rating` · `XMP-microsoft:RatingPercent`, `EXIF:RatingPercent` (1/25/50/75/99) · `EXIF:Rating`; 0 clears all |
| Author | `XMP-dc:Creator` (list) · `EXIF:Artist`, `XPAuthor`, `XMP-tiff:Artist` (joined `; `) · `IPTC:By-line` |
| Copyright | `XMP-dc:Rights` · `EXIF:Copyright` · `IPTC:CopyrightNotice` |
| Date | `EXIF:DateTimeOriginal/CreateDate/ModifyDate` · `XMP-exif:DateTimeOriginal/DateTimeDigitized` · `XMP-photoshop:DateCreated` · `XMP-tiff:DateTime` · `XMP-xmp:CreateDate/ModifyDate/MetadataDate` · `IPTC:DateCreated/TimeCreated/DigitalCreationDate/Time` |
| Time zone | `EXIF:OffsetTime*` + offset appended to every XMP/IPTC date |
| GPS | `GPS:GPSLatitude/Longitude/Altitude(+Ref)/MapDatum` · `XMP-exif:GPS*` |
| Place | `XMP-iptcCore:Location/CountryCode` · `XMP-photoshop:City/State/Country` · IPTC Sub-location/City/Province-State/Country (+3-letter code) |
| People | `XMP-mwg-rs:RegionInfo` (Face, normalized, `AppliedToDimensions`; relative to stored image before Orientation, HEIC included) · `XMP-MP:RegionInfoMP` (relative to the image as shown, after Orientation; read only when no MWG) · `Personnes/<Name>` keyword |
| Motion removed | `XMP-GCamera:MotionPhoto*/MicroVideo*` emptied · `XMP-GContainer:ContainerDirectory` rewritten without video item · HEIC `mpvd` deleted · bytes cut by `src/motion.js` |
| Any IPTC write | `IPTC:CodedCharacterSet=UTF8` · `Photoshop:IPTCDigest=new` · IPTC date/time rewritten from known date + zone |

Videos (no EXIF/IPTC): XMP tags above + `QuickTime:*Date` (all tracks, **UTC**) · `Keys:CreationDate` (local+offset) ·
`Keys:AndroidTimeZone` (`com.samsung.android.utc_offset`, `+0100`: zone shown by Samsung Gallery, else the phone's own; ExifTool drops « com. »: `fixKeys()` in `fetch-exiftool.mjs` patches `WriteQuickTime.pl`, build stops if that code changes) ·
`ItemList:Title/Comment/Artist/Copyright` · GPS `UserData:GPSCoordinates`, `Keys:GPSCoordinates`.

Reading: zone from `EXIF:OffsetTime*`, then date offset, then first XMP date with offset. Video date: XMP, `Keys:CreationDate`,
then `QuickTime:CreateDate` (UTC → `meta.utcOnly`). GPS: `GPS:`, `XMP-exif:`, `Keys:`, `UserData:`, `ItemList:`; empty or
0,0 = none (`gnum()` → NaN, `gok()`); blank GPS tags → `meta.gpsBlank` (Android hides position from browsers; `saveAll()`
confirms when `IS_ANDROID` and not the app).

## Leave to write thousands of photos

`askWrite(uris)` before every write over originals of many photos: above `WRITE_LOT` (2000) proposes « Accès à tous les fichiers » (`allFilesAccess(why, no)`); native `writeAccess` asks nothing with it, else one system request per `WRITE_MAX` photos, one after the other (`writeLeft`). A single request for ~8,000 photos is refused by Android. Test `tests/android/save.py`.

## Changes made while a save runs

`saveRun = { left, wrote, names, total }` (null: none). A photo still in `left` takes its new changes along (`planOf()` for a name changed since). `written(it)` = what is being written; `savedItem(it, w)` puts it in `it.meta` at once and keeps as pending what changed meanwhile (never on the old values: a keyword list would lose the one just saved). `laterItems()` = pending for the next save: `#btn-pending` « Ensuite (n) » during a save, `#pendlg` in two parts (`pendTick()`), « Tout annuler » for these only. Test `t_savequeue`.

## Saves put off to the next charge (app)

Nothing waits for the night any more: saves and analyses start as soon as the phone charges with at least `st.level` % (op `idxLevel`, native kv `level`, 50 by default, 0 = any; kept in the backup file). The names in the code still say « night ».

`saveAll()` → `nqAsk()` (now / next charge; `nqCan()`: photos of the phone, `apk.nightSave`) → `nqLater()` (needs « Accès à tous les fichiers »: nothing can be asked at night) → `nqPut()`: kv `night:<MediaStore id>`, format above `const NQ`; when = `nqAt()`: at once, 4 h later after a failure (`late`, `nqLate()`); entries of older versions (due at 22:00, no `late`) = at once. The changes stay in `it.edits` with `it.nq`: `hasEdits()` = any change, `isDirty()` = still to be validated (not those waiting); `dropEdits()` = back to the waiting ones. `nqFollow()` (every `updateSaveButton()`) drops emptied entries, follows names and folders; `nqLoad()` reads the list again (opening, back in the app, restored photo) and `nqReport()` tells the result (kv `nightdone`).
List: `#pendlg` part « Prochaine charge », opened by `#act-night`; changed there = kept without validating again.
Night: `nightRun()` → `nqNight()` first, then the analyses. `idxFind` = files as MediaStore has them; photo gone = passed over (entry kept 30 days, back if restored), failure = `err` and a later charge, keywords added / removed on those of the file (`nqEdits()`), new MediaStore = found by folder + name (`nqIs()`). Undo of the whole night (`undo.last.night`).
Stopped by the user: rest of a save `nqRest()`; analysis `stopAsk()` → `pm.nightPlan` (`nightWants()`: over the night settings, both ways).
Native: op `nightSaves {at}` → `PhotoIndex.scheduleSaves()` (one-time work, charging, again 5 min later while something is due, whatever « Mise à jour des photos » is; `holdSaves()` after Arrêter in the notification); `MediaWriter.kt` = writes shared by `MainActivity` and `NightFaces`. App opened in the middle: the photo being written is finished, the page waits for the lock `pm-save` (`saveOver()`).
Unplugged (`PhotoIndex.plugged()`, looked at every 2 s), app opened: the photo being written is finished (≤ 2 min, then the file copy itself), an analysis keeps what it found, the rest waits for the next charge.
Tests: `t_nightsave`, `tests/android/night.py` (`background=night`; low battery, old entries, unplugged in the middle).

## Undo of the last save

- **Undo of the last save** (`undo`, `undoLast()`; toast button, Paramètres `#btn-undo`, Ctrl+Z): only the bytes changed are kept in IndexedDB (`undo:<n>` = patch of `src/patch.js`, entry `p: 1`, `of` = SHA-256 before; whole file when deleted or > 90 % different; list `undo`), ≤ 1.5 GB, 2 days (`undoLoad()`, `undoOld()` when the page is shown again and at night), until the next save; a file whose SHA-256 is not what was written is left alone; not for copies saved elsewhere. In the save paths: `undoSave()` before the write, `undoKeep()` after.

## Files of the phone: share, rename, move, trash

- **Files of the phone** (app; `fileItems()` = photo shown large, else selection): `shareItems()`, « Ouvrir avec » (`#act-open`, one photo, edit or large view), `trashItems()` (phone's trash = MediaStore `IS_TRASHED`, file hidden in its folder as `.trashed-…`; next photo shown), `renameFile()` (at once; several → `openRowEdit(items, 'Renommer')`, that section alone), `openMove()`/`moveItems()`, whole folder `openMoveFolder()` (`folderMenu()`; a folder of that name there already: `apk.mergePlan()` then `mergeFolders()`, sub-folders of the same name listed by `askMerges()` `#mergedlg`, all merged at once or some left in place, hidden / excluded ones unticked at first; test `t_mergedir`), both on `pickFolder()` (`#movedlg`: tree, search, « Nouveau dossier dans … » in the chosen place, made by the move);
  `openMove()` = two pages (`movePages()`, last one kept in `pm.moveBy`): Un dossier (`openMoveTo()`) / **Par date** (`openMoveByDate()`, `#movedatedlg`): what is typed is the **whole path** from the storage (`folderPattern()`: `/` = level, bare YYYY/MM-DD understood; `startDirBtn()` = existing folder in place of the fixed beginning), `moveByDatePlan(items, pattern, nights)` → `{to, there, none, bad}` shown before moving (undated photos stay; known folder kept whatever its case), Paramètres ▸ « Nuit avec la veille » (`nightEve()`, `pm.nightEve`, on by default, app) for `nightDays()` and for the check of the folder dates `dirWhen()`. Patterns kept `ranks()` = `autotags['rang|name']` `{f}`, phone only. `moveItems([[folder, photos]], undated)` on `moveLots()`: lots of 100, job `move` (stop, no notification). Test `t_movedate`.
  **Models « renommer et ranger »** under « Renommer » (one file: `askText({ also })`; several: `sectionRename()`): `comboList(items, d)`, one tap = `comboRun()` (`renameLots()` then `moveItems()`, at once); made, changed, copied, deleted by `openCombo()` (`#combodlg`); `combos()` = `autotags['combo|name']` `{r, f}`, as many as wanted, phone only; also in the shared mode (`canArrange()`; `arrangeReady()` = index or photos read, dates of the index for a photo of the night). Field of a name or folder pattern with its elements, models and result: `filePattern(a, sample, once)` (shared with the rules).
  **Missing elements** of a name (`askLacks(pattern, items, more)`, `#lacksdlg`; section Renommer and models): date, title, author, camera, short name of a camera (`lacksOf()`) are asked before renaming; filled = pending edits of the photos (short name: library; no camera at all: text in the name only), « Ne rien mettre » or an empty field = left out with its separators (`withoutTokens()`), « Annuler » = nothing done. → `of(it)`, the pattern of each photo. Never in automations (nobody to answer). Test `t_lacks`.
  `renameFolder()` in `folderMenu()` (Dossiers rows, album title; not `canRenameFolder()` system folders; refused with pending edits inside). Move and folder rename need « Accès à tous les fichiers » (`allFilesAccess()`, asked once).
- **Phone's trash** (Outils ▸ Corbeille, app, `openTrash()`, `#trashdlg`): MediaStore trash only (`apk.trashed()` / `apk.untrash()`), see and restore.

## Motion photos and videos

- **Motion photos** (Samsung JPEG/HEIC, Pixel): badge, **Extraire la vidéo** and **Supprimer le mouvement** in the panel (`sectionMotion()`) and the large view. `extractMotion(items)` → `newVideos()` → `extractOne()`: `motionFile()` = video as it is in the photo (`.mov` when its brand is `qt`, else `.mp4`) + `VIDEO_FIELDS` and camera of the photo (`videoArgs()`), written beside the photo, read again; no folder → download. Remove = pending edit `motion` (`setMotion()`) (video already gone but flags left: flags and Samsung leftovers cleared).
  Samsung HEIC: the `sefd` block holds the absolute address of the video (`mpv2`), which ExifTool does not update when the metadata change size: every write puts it right (`repointVideo()` in `write()`, `worker-et.js`); files saved before = Vérifier kind `video` (`movedVideo()`, HEIC only; repair `VIDEO_FIX`: that address alone, without ExifTool).
- **Motion photo played** (large view, page and app): `playMotion()` / `stopMotion()`, `motionVideo(b)` (`src/motion.js`: Samsung block, `mpvd`, MP4 after the JPEG) → `<video class=motionv>` over the picture. Test `t_motionplay`.
- **Videos** (MP4/MOV/M4V/3GP): same fields except faces; thumbnail, playback.
- **Camcorder videos** (`isMts()`: .mts, .m2ts; ExifTool cannot write them): `setEdit()` ignores them, panel = `sectionMts()` + Renommer, only the check `mts` applies. Preview = start remuxed (`mtsPreview()`). `convertAsk()` → `convertRun(items, aside)` → `newVideos()` (run shared with the extraction: job `conv`, stop, toasts) → `convertOne()`; new file `videoBeside()`, check `readBack()`: `mtsToMp4()` by pieces (never whole in memory), metadata boxes from ExifTool on `emptyMp4()` (`mtsBoxes()`), read again and compared (`crc`), else removed; `asideMts()` = .mts into `_originaux/`. **The .mts is never deleted** (Yann's rule). Refused rather than lose something: LPCM / DTS / TrueHD sound, HEVC. Job `conv`.

## In `src/app.js`

| Section | Key names | Notes |
|---|---|---|
| Workers | `WorkerClient`, `startEngines()`, `etCall()`, `etWrite()`, `restartEt()`, `startEt()`, `ENGINE_BROKEN` | `et.call({type})`; broken engine → worker restarted, retried |
| Constants | `EXTS`, `VIDEO_EXTS`, `isVideo()`, `IPTC_EXTS`, `HEIF_EXTS`, `XMP_DATES`, `LOCAL_ZONE`, `FAVORITE_ZONES`, `RENAME_*` | |
| Parse | `parseMeta(o)`, `parseFaces(o)` | JSON `-G1 -n -struct`; `meta.video`, `duration`, `utcOnly`; tag lists as `PM_*` consts |
| Write | `buildArgs(item)`, `structEsc()` | one `-Group:Tag=value` per line; video branch |
| Dates/zones | `dtParts`, `partsToMs`, `dtMs` (text → ms or null), `msToDt`, `zoneOffsetForLocal`, `zoneOffsetAtInstant` (per UTC day in `zoneDays` when no DST change that day), `zoneOffsetIntl()` | dates `YYYY:MM:DD hh:mm:ss`, offsets `±hh:mm`, ms = wall clock as UTC |
| Rename | `renderPattern`, `plannedNames` | collision-safe |
| Open | `openFolder`, `loadFolder`, `resetItems()` (bumps `loadGen`), `addItem()`, `readAllMeta`, `onRecursiveChange()` | batches ≤ 24 files / 64 MB |
| Pending | `pendingOf()`, `undoChange()`, `openPending()`, `renderPending()` (`#pendlg`) | pages Par photo / Par type (`pendBy`), groups fold (`pendFold`) |
| Shared | `receiveShare`, `takeSharedFiles`, `loadShared`, `fileOf`, `snapshotOf` (retries stale `getFile`, ≤ 200 MB in memory), `ensureDest`, `chooseDest`, `saveShared`, `inPlaceOf`, `saveInPlace` | dest folder in IndexedDB `photos-meta/kv/dest` |
| Save | `saveAll()`, `askSave()`, `saveShared()`, `saveFolder()`, `endSave()`, `clearEdits()` | every question in `askSave()`, before anything runs (the app may be left at once); backup → write → rename → re-read; phone mode: `hydrate()` by lots on the way (all first when files are renamed), saved via `saveShared`/`saveInPlace` (no `it.file` kept), then `phoneAfterSave()` |
