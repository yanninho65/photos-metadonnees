# Photos — métadonnées

Photo/video metadata editor in **one self-contained HTML file** (ExifTool in WebAssembly, HEIC decoder, face
detector, all inlined). Opens a local folder in Edge/Chrome, edits in place, writes MWG/digiKam/Lightroom-compatible
fields. Same page wrapped in an Android app (WebView) to keep GPS positions and to browse/search every photo of the
phone through a native index. UI in French.

- Online: https://yanninho65.github.io/photos-metadonnees/ · APK: https://github.com/yanninho65/photos-metadonnees/releases/download/apk/Photos-meta.apk
- Nothing leaves the device except map tiles, address search text, and the optional library backup (Apps Script).

## Read first (working rules for Claude)

This README is read only by Claude, to start any task without reading all the code. **Every time you edit it, keep it
optimized:** current state only (no history, no "previously", no rationale stories), shortest wording that still lets
you work, no duplication, accurate names. Rewrite rather than append.

Workflow on every request (do it without asking):
1. Change code, run the relevant tests (Node + e2e), push to `main`.
2. Run the site build: `gh api -X POST repos/yanninho65/photos-metadonnees/actions/workflows/pages.yml/dispatches -f ref=main` (pushes never build; `gh workflow run` needs GraphQL, blocked here). It starts `android.yml` by itself.
3. Report to Yann (in French) as soon as it is online — don't mention the README.
4. Then update this README and push it (no build for a README-only change).

Yann's standing wishes:
- **Harmonization (permanent rule, checked by the weekly pass):** every window and list goes through the same engines and
  the same look (see « Harmonization »). Something that does what an existing brick does must use that brick; one code
  per behaviour, one look per kind of element. A visible change that aligns an element on the common model is fine;
  anything else visible: ask Yann.
- Easy on phone and computer alike. Minimal help text in the UI: no explanations of where data is stored, no example
  placeholders in fields, only short hints (« ; », « / »).
- Universal metadata (MWG), Lightroom-compatible; rating stars yes, colour labels no. Photos live in OneDrive: keep
  saving in place (OneDrive version history must survive).
- Proposals (GPS from neighbouring photos, saved keyword changes…) are never applied without his click.
- What the phone does faster by itself goes to the app's native side (see « Done by the phone itself »), with the page's own code as fallback and the same function in browsers.
- Weekly optimization pass (scheduled task, Saturday evening): duplicates, dead code, harmonized dialogs, Android speed, **no loss of
  function** (check with `t_same.py` + e2e). Weekly ExifTool update check (Saturday 19:30).
- Library backup via Google Apps Script, same method as his Pokédex and finance app.
- Workflows delete runs/artifacts/caches older than 48 h.

## Harmonization (shared building blocks)

| Need | Brick (in `src/app.js`) |
|---|---|
| List of cards drawn while scrolled, groups, Shift ranges | `makeList(host, {fast, bar, label, on})`, `listReset`, `listCard`, `listRow`, `listGroups(L, groups, {folded, fkey, isSel(item), onSelect, card, redraw})`, `listFinish`, `listFind`, `cardClick(e, list, it, pos, sel, anchor)` |
| Selection mode (a click anywhere on a card adds / removes) | `cardClick(…, picking)`, `.plist.picking`, `onLongPress(host, run)` (touch; no circles before it), button `FB.pick` (computer only, `.d-only`); grid `setPicking()` / `endPicking()` (`state.picking`), Personnes `fui.picking` / `endFacesPicking()`; ends with the last item removed (phone), Back / Escape |
| Pinch on a list | `onPinch(host)`: columns of the mosaic (`pm.cols`), else thumbnail size |
| Buttons of a section on **one line** (Yann's rule: short labels, full text in `title`) | `.row.one` (`.io` / `.pickbtn` = icon alone, `.shift`); chips compact on phone |
| Photos of a list or of a proposal shown in the grid (`state.pick`) | `showPhotos(items, label, { back, review })`, one photo `showOne(it, back)`. **Every window that opens photos gives a way back** (Yann's rule): `backTo(d, label, open)`, `todoBack()`; library and Personnes by themselves (`libBack()`, `facesBack()`); arrow of `#pickbar`, Back key, Escape → `leavePick(true)`. On a phone a photo opened keeps the selection (`pick.kept`). `review` = proposal: ticks apart from the selection (`review().on`, `isTicked()`), bar `#reviewbar` (`drawReview()`) over the list and the open photo; circle = tick, picture = open. A pick ignores the folder shown; a review also the filters and groups |
| Lists by key, counts, toggles | `addTo(map, k, v)`, `tally(map, k)`, `byCount(map)` (highest first), `flipIn(set, v)`, `flipped(list, v)`; keyword / folder paths `levels(path, own)`, `addLevels(set, path, own)`; French order `byFr`, plain `PLAIN_ORDER` (never `localeCompare`: slow) |
| Stored on the device | `deviceDb(name, version, ...stores)` (every IndexedDB), `idbAll(store)` → Map, `idbReq()`; settings `lsJson(key, default)` |
| Search field, picker line, empty list, last row « Fermer », caption chips | `searchBox(input)`, `pickTools(search, foldBtn)` (sections of a sheet only), `emptyBox(icon, text, …)`, `closeRow(d)`, `capChips()`; keywords offered in a field `tagList(id)`; round « Ignorer » `ignoreBtn(run)` |
| Counts of the place in the header; date and time in a sentence | `showCount()` / `placeCount()`; `fmtStamp(ms)` |
| Message with a button | `toast(msg, kind, { label, run })` (shown over an open window, but its button is inert there) |
| Write a file in the open folder / state after a write on the phone | `putInFolder(it, target, data)` / `writtenHere(it, name, data)` (save and undo) |
| Group header (fold, count, icon-only select) | `groupHead`, `setGroupHeadSel` |
| Menu of an element of a list (long press; right click / menu key on a computer) | `withMenu(el, run)` (`.hasmenu`), `menuHost(host)` once per list; groups: `menu(g)` of `listGroups`; folder rows → `folderMenu(rel, ex, more)`, albums → `albumMenu()` (the same + date) |
| Long work: progress and stop, with or without the notification | `jobStart(kind, total, stop, min)`, `jobTell()`, `stopRun(kind)` (the only way to stop one, also while paused) → `job.runs`, drawn by `drawRuns()`: analyses in `#busy` + `#btn-stop`, a save on `#btn-save` itself (« Arrêter · 3 / 60 », `body.saving`; photo in progress finished, the rest pending) |
| Text to type (never `prompt()`) | `askText(title, { sub, type, value, label, hint, options, empty, scopes })` (`type: 'date'` = a day: `dayField(value, label)` → `{ el, input, get() }`, typed in the device's format `DAY_SHAPE` / `dayParse()`, separators by themselves, or calendar; no keyboard until the field is touched) → `{ v, k }` or null (`.asktext`) |
| Picture of a photo in the panel / edit window | `picFrame(it, old)`: final size before it is loaded (`shownRatio()`, `.fwrap.fit`, `--ph`), element kept for the same photo |
| Fold / unfold all: always **one** button (something folded → unfold all, else fold all) | `foldBtn(any, run(open), cls)`; groups `foldAllBtn(keys, folded, redraw)`, trees `treeFoldBtn(paths, openSet, redraw)` (`.refresh()`), sheets `foldableSections()` (in the last row), panel `updateSectionTools()` |
| Pages of a window and its fold button: always in sight, in the last row (Yann's rule) | `footTools(d, pages, fold)`: `.pages` = `segBtns()` + fold button on their own line; without pages the fold button (icon) at the left of the buttons. Pages of a library list: sticky at the top (`.libbody > .seg`); lists that scroll by themselves (Doublons `.duplevel.pages`, raw tabs): fixed above |
| A save cut short (app closed or updated, tab closed), or stopped | kv `cut:e<photo>` = edits left to write (`cutStart()`, taken off by `undoPut()`, followed by `cutFollow()`), `cut:now` = photo being written (`cutNow()` before **every** write over a photo, contents before + SHA-256 after); start: `cutLoad()` then `undoLoad()`; phone index or folder read: `cutOffer()` → Reprendre (`cutRepair()`, `cutResume()`; undone with its beginning, `undo.more`) / Abandonner / Plus tard; lock `pm-save` = a save running in another tab; undo entries kept one by one (`undo:e…`) |
| Search of a window redrawn whole (« Analyser les mots-clés », « Noms de dossiers ») | `sheetFind(d, label, start, draw)` → `q`, `on`, `hit(…texts)`, `show(head, sections, row, foldKey)`: button at the bottom left (Yann's rule), field above the last row, never taken out while typing; sections without result left out, the rest unfolded; `start` = search kept on return from the photos; Back / Escape close it first (`d.goBack`, `appBack()`) |
| Folder / keyword path whole or last name | `fullPath(kind)` (`pm.fullPath.folder` / `.tag`, whole by default), `dirText(rel)`, `shortPaths(kind, groups)` (parents added when two names are the same; `g.full` = tooltip), `pathSwitch(kind, redraw)` in Vue |
| Header (computer: one line; phone: title + reading state `#busy`, counts below; buttons `.hbtn` icon-only on phone; `setStatus()` splits counts / activity) | `.appbar` (`#appbar`, `facesHead()`); fold button of the groups in `#foldslot` |
| Fast scroll | `fastScrollEl()`, `setupFastScroll(L)`, `fsUpdate(L)`, `fsGoTo(L, el)` (per list) |
| The only bar (bottom: photos, Personnes, every list of the library) | `floatBar({buttons})` (`on`, `cls`), `FB.photos/search/filter/group/view/all/settings`; library: `LIB_BAR[tab]()` = its buttons after Retour and Chercher. **What acts on a list goes in its bar, never at its top** (Yann's rule: still there once scrolled) |
| Photos per value (keyword, person, author, place) | `libUse(kind, of(it) → values)`: one pass, kept until a photo changes; never one pass per value |
| Window with a tree or a list to pick in (`#tagpickdlg`, `pickParent()`, `pickFolder()`, `pickValues()`) | `pickFoot(d, { find, search, fold, buttons, add })`: **Chercher and Ajouter are round buttons in the last row, their field opens above it, preview `.picksum` under the title** (Yann's rule). What is added goes under the element chosen (`add.at()`, chip « dans « … » » → root; whole path typed = kept); searched and not found + Enter → name to add. Computer: search open at once |
| Where to put a keyword | `pickParent(title, { sub, at, paths, leaf, id, ok, no, names, scopes })` → parent, or the new paths (`names`: library ▸ Ajouter, `addTagsAsked()`); `askMoveTags(paths)`, `askNewTag()`, group menu « Déplacer sous » (`scopes`). Picker: `at` = keyword touched last; its tick goes back as it was when a sub-keyword is added there |
| Rename pattern field | `patternInput(value)` (wraps, whole text seen) + `renameTokens(input, upd)` |
| Over the bar | `#actions`: `#savegroup` (only when dirty) + `#tab-edit` (phone: blue pencil + count ↔ back arrow alone), `#act-check` (« Vérifier »: one photo looked at = blue, count; photos selected = plain, no count; always on the line of `#tab-edit`), in the app `.act` round buttons left of it (`#act-share`, `#act-open`, `#act-move`, `#act-rename`, `#act-trash`; `body.files`), on a phone `#btn-all` left of those, and `#totop` first of the line when scrolled (`placeToTop()`); they shrink to fit; phone with pending edits: own line over `#savegroup`; height followed by `placeActions()` (`--fbar-h`). Personnes: `.dock` = select all (phone) + `.ufbar` (selection) + bar |
| Select all; cancels the selection as soon as something is selected | `FB.all`, look `drawAll(b, any, on, off)`, place `placeAll()` (computer: in the bar; phone: round icon in `#actions` / `.dock`) |
| Search box over the bar: × clears; folds with results kept on Enter, touch on the list, Back (then Back clears) | `searchFolds(input, host, fold)`, `foldSearch()`, `setSearchOpen()`; Personnes `fui.searchOpen` |
| Filter summary bar (only when searched « q », filtered or stale) | `facetBarKids({text, onOpen, extra, onClear})` in a `.facetbar` |
| Height of every window | `--sheet-max` (whole screen but a strip), last row (`.frow` / `.cancel`) sticky: never hide the bottom while there is room above |
| One line on phone | fold button as icon beside search or tools (`.secttools`, `.picktools`, `.find`, `.pages`) |
| Several at a time | `eachOf(list, n, run)`; clean-up of a store `dropGone(map, open)` |
| Analysis window while the index is being read | `auditWaits(d, title, icon)` |
| Sheets | `openSheet` (`calm: true` = no field focused, no keyboard), `sheetHead`, `sheetSec`, `fchip(on, label, onclick, {n, title, k})`, `segBtns(opts, cur, onPick, {id, attr})` (every `.seg`), `groupSheetBody` (Regrouper: group chips, Trier par Nom/Date/Taille + sens, Ordre des groupes, Annuler le regroupement), `viewSheetBody` (Vue: `placeSecs()` = places (with Personnes) + Sous-dossiers, in Personnes only: À identifier / Identifiées; extra sections, Grille/Liste, size, captions) |
| Chips of a long list of values (cameras, brands, Personne) | `moreChips(opts, sel, onPick, {id, all, title, one})`: `CHIPS_MAX` (6) most frequent + chosen, « Plus (n)… » → `pickValues()` (`#valuesdlg`, search, check boxes) |
| Put rows in order (never arrows: Yann's rule) | `dragOrder(host, done(rows))`: handle `.grip` at the end of each `.orderrow[data-t]` (finger, mouse, arrow keys; window scrolls near its edges) |
| Last row of a window whose changes wait to be saved | `saveRow(d, dirty, …more)` |
| Strip of photos (tap = left out) / one condition of a rule | `photoStrip(items, off(it), onTap(it))` / `ruleRow(r, { id, loaded, upd, drop })` |
| Many library changes in a row | `libBatch(run)` (window drawn once) |
| Sort values | `name`/`namez`, `date`/`recent`, `size`/`sizez` everywhere (`sortOf(field, desc)`, `sortField`, `sortIsName`, `sortIsDesc`) |
| Keyword and folder trees (names always in full: they wrap, small indent, never an ellipsis; same for folder rows and albums) | `pathTree`, `treeList(m, {matches, isOpen, onToggle, row, node})`, `treeMatcher`, `treeBranches`, `treeFoldBtn` |
| Face frames on a picture | `.faces` layer + `.face` (`.unnamed`, `.sel`), `faceBtnOf(it)` / `faceBoxBtn()` (hide/show all, `pm.faceBoxes`; child of the fixed frame `.pimg` / `.stage`, never of `.fwrap`, so it does not move) |
| Maps (panel `map`, folder `fmap`) | `addTiles`, `pinLayer(m, tip, o)` (points: `.draw(photos, style)`, a canvas above `PINS_SVG`; zoom first, then draw), `fitPoints(m, pts, zoom)`, `gpsPoints(items)`, `centerBtn(m, getItems, done)` (recentre on the photo(s) shown / selected; hidden without position) |
| Confirm one action (never `confirm()`) | `askSheet(title, sub, action, no)` → promise of a bool (`dialog.ask`; `no` = text of the other button when it does something too); `askDelete()`, `askReplace(what)`, `askLose(label)` (pending edits), `askPhotosToo(title, n)` (library change in the open photos too); `confirmHere(title, items, action)` before trash and saving over originals (asks only with all-files access: Android no longer does) |
| Previous / next photo by dragging the picture (finger, mouse) | `onSwipe(host, step, has)` (moves `.fwrap`; panel preview, large view); `photoStep(d)` = step in the view shown (selection of one photo) |
| Redraw while a drop-down list is open | `whenListClosed(run)` (`select:open`; `renderPanel()` waits by itself): any redraw not asked by the user goes through it |
| Zoom of a picture (comparison, faces, large view `viewerZoom`; `onSwipe()` waits while zoomed) | `zoomPic(wrap, inner, z, told)` (pinch, wheel, double tap, drag; `told(z)` after each move) |
| Typing a name on a phone | `typingMode(dialog, selector)` (`.typing` hides what is not needed) |
| Cards | `.card` > `.thumb` (`img`, `.chk`, badges) + `.cap` (`.nm`, `.dt`); CSS of lists on `.plist` (grid/list layout, sizes) |

## Features (current)

- **Folder**: open local folder (header button `#btn-open`); **Sous-dossiers** (Vue sheet, `state.recursive`, `pm.recursive`) re-reads at once (asks if edits pending).
  Metadata cache per file in IndexedDB `photos-meta-cache` (key `root/rel/name`, same size + date → no ExifTool read;
  version `META_CACHE_V` from `READ_TAGS`; embedded thumbnail dropped for JPEG/PNG/WebP; weekly prune > 180 days).
- **Phone (APK only, default home)**: Vue sheet (`#place-chips`, `goPlace()`): **Galerie** (all, default sort **Récentes** + group Mois) /
  **Albums** (`drawAlbums()` on `gridList`, data `albumData()`: one `.card.album` per folder with photos passing the filters, latest photo as cover; search by name or day `dayWords()`; own group day/month/year of the album's date, sort and infos `pm.alb.*`; date = latest photo, or the one chosen (`albumMenu()` → `askAlbumDate()`, `alb.dates` = `pm.alb.dates` `{ folder: YYYY-MM-DD }`, setting: phone's file only; Albums only, the filters keep the dates of the photos; follows renames, moves, merges: `albumDatesFollow()`), `openAlbumGroups()`, `albumCapSec()`; no selection) / **Dossiers** (breadcrumb, sub-folders with counts, check
  boxes → **Afficher** the checked folders together, ⋮ → exclude/include in index); last view remembered
  (`pm.phone.view/album/path/checked`); Back key goes up. Opening an album clears the search, keeps the filters. Dossiers: sub-folder list folds (`.ftoggle`, `pm.phone.fhide`), sorted by name, or with sort Date by the latest photo of each folder (`folderDates()`, `byLast()`; same for folder groups), breadcrumb stays.
  Search/filters/groups apply to the current view. Paramètres ▸ **Téléphone** (`drawPhoneSettings()`): state, **Analyses de nuit** (`openNight()`, `#nightdlg`: switches, last night), what is left to analyse with its button (`PHONE_TODO`, `phoneTodo()`), excluded folders, Mettre à jour, Tout relire.
- **Paramètres** (`openSettings()`, `#moredlg`): Bibliothèque (`#btn-lib`, sync dot; an error also shows on `#btn-more`), theme, Téléphone (app), Ordre des
  rubriques (Modifier / Simple), Copie des originaux, Analyse automatique des visages (`pm.faceAuto`, computer), CSV, shortcuts.
- **Three screens**: computer: panel always on the right. Touch or ≤ 800 px = `isMobile()` (`mobileMq`): photos on the whole width, `setMobileTab()` opens the panel (`body.m-edit`, `editOpen()`): below 600 px (phone, folded) in place of the photos, from 600 px (`isWide()`: tablet, unfolded, phone sideways) beside them (`--panel-w`: half, 340–450 px), Agrandir on the left, windows as on a computer, mosaic = twice `pm.cols`.
  CSS: one block shared by touch, then one for `isWide()`, then one for the phone alone (`max-width: 599.98px`): put a rule in the right one. Folding, turning: `onScreenChange()` (Android does not restart the page: `configChanges`).
- **Grid** drawn progressively (`GRID_FIRST` cards at once, then `GRID_CHUNK` when the end comes near); sort Nom / Date / Taille ×
  Croissant / Décroissant (`pm.sort`: `name`, `namez`, `date`, `recent`; `byName()`, `sortDesc()`; undated last both ways; desc also reverses month/year groups). Layout grille / mosaïque (`mosaic`: pictures alone, phone 2–6 columns `data-cols`) /
  liste (`<html data-layout>`, `pm.layout`; list = thumbnail left, title/name/date right) and size S/M/L
  (`data-thumbs`, `pm.thumbs`, also the list thumbnail width). Fast scroll handle on the right (`#fastscroll`): by row
  (card or group header, `L.rows`, `data-row`) when ≥ 40 rows (`fsByRows()`), else by scroll ratio (albums, few folded groups); bubble = group · month /
  first letter / size, or album name; shown from 2 screens, 1.25 when grouped (folded groups included). Back-to-top arrow (`#totop`, centred over the bar and what floats there, or first of the photo buttons, hidden while dragging the handle) for any list scrolled down (grid, sheets,
  panel; put inside the open dialog).
- **Bar** (`#fbar`, hidden in large view; `.bare` = nothing open): Photos (`showGrid()`: back, or top of the list), Rechercher (field chips `#fscopes`: Tout or
  several of Nom, Titre et légende, Mots-clés, Personnes, Auteur, Lieu, Date, Dossier; `pm.searchIn`), Filtrer (count), Regrouper, Vue, Tout
  sélectionner/désélectionner (computer), Paramètres. Labels `.lg` / short `.sh` when `#left` is narrow (`@container left`, ≤ 940 px). Search key on a
  touch keyboard blurs any `input[type=search]`.
- **Captions** under the photos: `CAPTIONS`, `captions()`, chosen in Vue ▸ Infos sous les photos (`pm.caps`); empty values take no line. Date = `fmtShort()` (`25/12/26 11:30`), time zone = caption `zone`. **Lignes sous les photos** Auto / 1–6 (`#caplines-seg`, `pm.capLines`, `limitLines()`): most lines in all, Auto = one per value; number = filled while there is text, values beyond left out, spare lines to the longest texts (`--n`).
- **File size** `it.size` (bytes; `statOf`, read, phone row), `fmtSize()`; type `typeOf()` (Photo, Photo animée, Vidéo), format `formatOf()`.
- **Filters**: rules (field + condition + value, all/any, counts, values proposed), "Afficher seulement" with value
  (rating, type, period, day / month / year each optional (« Le 15 janvier »; « Ce jour-là » = `has.today`, day and month of today, `followToday()`), keywords/people, brands, cameras (of the chosen brands), folders (tree `folderSection()`: touch = with sub-folders `A/B/*`, again = alone `A/B`, again = off; `inFolders()`), around a place 1–100 km), "sans" (missing value chips with counts).
  Saved filters (**Mes filtres**, library + backup). An edit refreshes the filtered/grouped grid at once
  (`afterEdit` → `refreshFacet()`; edited photos stay selected); photos changed otherwise (re-read) stay until **Actualiser (n)**. Sheet sections fold
  by title + Tout replier/déplier (`foldableSections()`, `pm.filterFold`).
- **Groups** by keyword, person, place fields, time zone, author, rating, day (`dayLabel()`), month, year, camera, brand (`brandOf()`, names in `BRANDS`), type, format, folder; sticky headers,
  select/fold a group, fold all in the header; by folder or keyword: « Chemin complet » switch in Vue (also Personnes by folder, and the caption Dossier; Doublons, details and tooltips keep the whole path); a photo appears in each of its groups. Menu of a group (`groupMenu(kind, g)`, `GROUP_EDIT`; also persons in Identifiées):
  folder → `folderMenu()` (a browser cannot: entries disabled); keyword, person, author, place fields → Renommer, Déplacer (keywords), Retirer, for the photos of the group or all of them (library follows: `moveTags()`, `renamePerson()`, `renameAuthor()`, `renamePlace()`, shared with Bibliothèque), as pending edits; none for the other groupings. Folded groups follow (`refold()`). Keyword grouping:
  **Mots-clés à regrouper** tree (any level, search, counts; `facet.tagRoots`, `pm.groupTags`, open nodes
  `pm.groupTreeOpen`): only keywords in the chosen branches, labelled from the branch down (branch name kept when
  several), parent dropped when a deeper keyword of the same photo matches, a chosen branch's own keyword counts only
  if it has no sub-keywords; last group « Sans mot-clé dans … ». In the button's title and saved filters (`tags`).
- **Map** (Vue ▸ Carte, `renderFolderMap()`): search `mapSearch()` (own places, online, cities offline) → pin, « Placer la sélection ici ».
- **Selection** (click, Ctrl, Shift, Ctrl+A, check box): every panel section edits the whole selection.
- **One photo selected**: ← → and dragging the picture (panel, large view) go to the previous / next one (no arrows on touch screens), also in the phone's edit view (`stepTo()`): scroll kept, picture and info line never shorter than those of the photo left (`floor` in `renderPanel()`), so that nothing moves.
- **Panel sections** (foldable, remembered, orange dot when pending; Tout replier/déplier): Date, Fuseau horaire,
  Titre et légende (+ stars), Auteur (+ copyright, "© année + auteur"), Mots-clés, Localisation, Renommer, Personnes,
  Photo animée. Order of panel sections and simple-view rows set in Paramètres ▸ **Ordre des rubriques** (per device).
- **Date**: set date/time, time only, day only, shift; date from file name (IMG_/PXL_/Screenshot_/WhatsApp/ms stamp) or
  file modified date; camera clock sync (2 photos from 2 cameras).
- **Time zone**: IANA (DST per photo date) or fixed offset; keep local time or keep instant; proposal from GPS per photo;
  labels "Paris (France) — UTC+1 en hiver, UTC+2 en été"; live "Résultat" line.
- **Keywords**: hierarchical (`A/B/C`), add/remove on selection, autocomplete, picker tree (L key, mixed state, staged
  until **Appliquer**, create from search); **Proposés** (`proposedTags()`, `tagPropRows()`), one line per scale (`TAG_SCALES`): a keyword that names a country / region / city (field value or linked keyword of the photo that carries it) goes to the whole country / region / city; anything else to the same precise place (same name, radius of the known place, else `TAG_NEAR` 200 m); then same day, never the name of a place for a photo known to be elsewhere. Added on tap to the photos concerned only.
- **Automatic keywords** (Paramètres, `openAutoTags()`, `#autotagdlg`): start of the keyword per field (`AUTO_FIELDS`: place fields, author, year, brand, camera), library `autotags[field] = { p, s }`. `setEdit()` / `undoChange()` go through `withAutoTags()`: old value's keyword
  removed, new one added (the file's own deeper keyword when there is one). A deeper keyword is right (`autoHas()`: value at any level under the start) but the value's own keyword must be there too (`autoIs()`, `autoPath()`); `findAutoTags()` = Vérifier kinds `auto-<field>` (empty field = no error; fix the keyword or the field). The start follows a rename in the library.
- **À traiter** (Vue ▸ À traiter, `openTodo()`, `#tododlg`; period `pm.todoDays`, 30 days on the phone, all in a folder): `TODO[kind] = { label, find(items) → [{ key, label, items, run(it) | all(items) }] }`, in the order they build on each other: `date` (file name), `habit`, `near` (neighbour < 30 min), `place`, `zone`, `rule`, `cam`, `link`, `event`, `face` (sure ones). New proposal = one entry. What each kind finds is kept (`todoMemo`; also `linkScan()`, `eventScan()`, `frequentPlaces()`) until `dataVer`, the library or the faces move: `find` must depend on nothing else.
  Only empty fields are filled, as pending edits. Accepter / Ignorer per group (`ignAdd('t', …)`), tap = photo left out, « Tout accepter » `todoAll()` (3 passes); kinds not wanted `autotags.boite`. Also frequent places to name (`frequentPlaces()`) and links to the trips and the rules. `todoTell()`: message once a day when the app opens. `takenHere()` leaves out received / captured pictures.
- **Folder names** (Vue ▸ Noms de dossiers, app only, `openFolderAudit()`, `#dirauditdlg`, `folderAudit()`): folders of the same name (`dirKey()`: case, accents, signs left out) and of close names (his folders are named « AA-MM-DD titre »: `dirDate()` reads the date apart, the titles are compared, at most `DIR_DAYS` between the dates; a title on more than `DIR_DATES` dates: same day only; `dirClose()`: words in any order, small words and « (1) » / « copie » left out, plural, a letter or two apart in words of 5+; dates and month names read as numbers; other numbers = other folders) or found in a longer one (`dirWithin()`: « Rome » in « Vacances Rome 2019 »; not when in more than `DIR_COMMON` names; nothing ticked beyond two folders, `loose`). Three lists, a group shown once, in this order: « Même nom », « Même date » (`dated`: names starting with the same date, whatever the title), « Noms proches »; then « Date différente du nom » (`dirWhen()`: `dirSpan()` = days the name speaks of, day / month / year anywhere in it; against the album's chosen date, else the photos' own dates: one folder per day, **no day of tolerance** (Yann's rule), but the photos of the night that go on with the evening count for the day before: `DIR_NIGHT`, `DIR_BREAK`; rename, date the album, ignore `dossier|when|…`). Option « Derniers sous-dossiers seulement » (`pm.dirLast`, on by default): only folders that hold no other one. User's choice: never a new name nor a deletion proposed, only merge and rename by hand. Merge `mergeFolders()` → `apk.mergeDir` (`DirMerge.kt`: sub-folders of the same name merged in turn), rename `renameFolder(rel)`, ignore = `autotags` `dossier|…` (paths follow: `dirKept()` in `foldersAreNow()`).
- **Authors and cameras** (Vue ▸ Auteurs et appareils, also Bibliothèque ▸ Auteurs and À traiter; `openCams()`, `#camsdlg`, `camScan()`): whose camera = told by the user (`appar|…`, one or several authors, `camOwn()`), else `camOwner()` (author of ≥ 80 % of its photos within a month, else ≥ 90 % of all). `odd` = photos whose author is not the camera's (`cam`), an author's other cameras of the same day (`day`: all but told ones and the one he uses most); « Ignorer » = `okapp|…` (days, `camFine()`). Photos without author: `camAuthor()` (kind `cam` of À traiter; not received pictures). `camSet()` also changes the copyright; renames followed by `camsRenamed()`.
- **Names of a position** (`namesOf(gpsZoneOf(it))`): nearest city offline (`geoZones` in the worker: `{ zone, city, region, cc, country, km }`, district → large city around), kept in kv `geoCells` (filled at night), then the spelling most used on the user's own photos near that city (`placeSpelling()`), else French names (`FR_NAMES`, `Intl.DisplayNames`).
- **Usual places**: place template with `r` (m) and `tag` (`habitOf(g)`).
- **Automatic rules** (Paramètres ▸ Règles automatiques, `openAutoRules()`, `#autorulesdlg`): conditions = those of the filters, values `RULE_DO` (`[AAAA]` = year); `guessRules()` proposes camera → author. Used by « À traiter » only.
- **Trips and events** (Vue ▸ Voyages, `openEvents()`, `#eventsdlg`, `eventScan()`): > 60 km from the cell most lived in within ± 3 months, no break > 3 days, ≥ 10 photos; else ≥ 20 photos without a 3 h break. Left out when named (`evt|…`) or carrying a keyword of their own. Naming = one keyword (+ title), later photos of the period proposed.
- **Known places**: every place name read or typed (`learnPlaces()`), proposed while typing with what it is in (`suggestPlaces()`, `inp.more`), list in Bibliothèque ▸ Lieux (`knownPlaces()`: rename, take off).
- **Place → keyword** (`putLink()`, `linkTags()`): `withAutoTags()` adds / removes the keyword of a linked value. Asked once per value after a place is applied (`askPlaceLinks()`, widest first); a name never met before (`newPlaces()`) with no keyword and no automatic start → `askNewTag()` (`#newtagdlg`): make it a keyword, where in the tree (`placeParent()`; not for a bare address, `placeLeaf()`), or all at once in **Lieux et mots-clés** (`openLinks()`, `#linksdlg`; from À traiter, Mots-clés automatiques, Bibliothèque ▸ Lieux): `linkScan()` compares every known place with every keyword = same name, near name (`linkFind()`: words of the place, plural ignored, street names left out), always together on the photos (precise places only), or a whole field under one keyword (→ automatic start). A field with an automatic start proposes only names not found under it.
- **Location**: map, paste coords, online address search (Nominatim → Photon) + offline cities, reverse geocoding,
  place names, GPS proposal from neighbouring photos (gap 10 min–24 h).
- **People**: draw/detect faces, name → `Personnes/<Name>` keyword, suggestions, learn from folder, **Cadres** ↺ 90° / 180° / ↻ 90° (`rotateFaces(items, k)`,
  selection too; ⋮ `peopleMore()`: Visages à identifier, learn from folder; for regions written for another orientation). Unnamed regions are not written.
- **Personnes window** (`openPeople(mode)`, `#facesdlg`, whole screen, not modal: Enregistrer stays usable): same header, filter bar, list and
  bar as the photo grid. Mode **À identifier** / **Identifiées** chosen in the Vue sheet (`#people-seg`, shown only in Personnes, opened by the Personnes chip in the last mode used; `fui.mode`, prefs `pm.uf.*` / `pm.pf.*` via `fuiLoad()`);
  Analyser / Arrêter button in the header (`.ufrun`); `.plist` on `facesList`; Filtrer `openFacesFilter()` (à identifier / propositions sûres / avec / sans proposition / ignorés / pas un visage,
  or Personne); Regrouper `openFacesGroups()` (`FUI_GSORT`); Vue `openFacesView()` (+ Visages / Photos). Checked faces: `.ufbar` in `.dock` over the bar: name +
  Nommer / Renommer, then one line (never two; `.acts`, icons dropped on a phone when Accepter is there) Accepter (n) / Ignorer / Pas un visage (or Rétablir, Retirer le nom) / Ouvrir (eye). No buttons under group titles.
  Cards: `.card.fcard` (face; `.named` = head crop, `data-ck`) or `.card.fphoto` (photo standing for its faces in the group,
  `photoCards()`); a card's check box / Ctrl / Shift select faces (`fui.sel`, `fui.anchor`), a plain tap opens the viewer.
  Groups `faceGroupsOf()` → `{ key, label, items, suggest, none }` (likeness « Ressemble à X » / « Groupe n », proposed person
  « Peut-être X », person, folder, day, month; none = one plain list). Groups fold (`fui.folded`, session only).
- **Identifiées** (`namedFaces()`: named regions of open photos, id `itemId:n<i>`): crops `cropImg()` places the thumbnail
  (`cropBox()`, 1.5 × face) until `cropNext()` draws a 128 px JPEG from `bigPreviewUrl` for cards seen (`cropWatch()`), kept in
  `faceCrops` + IndexedDB `crop` (`cropKey()` = `base|x,y,w,h`; pruned with phone `gone`). `renameFaces()`, `unnameFaces()` (region removed + person
  keyword, name refused for that face); both move the learned descriptor (`relearnFace()`).
- **À identifier** (`openUnknownFaces()` = `openPeople('todo')`; also from panel Personnes): unnamed faces found by
  the analysis; « Ce n'est pas X »: `faceScan[i].no` (stored), never proposed again, nor for an almost identical face (`FACE_REFUSED`).
- **Learned faces**: library `faces[name]` = `{ d: descriptors, x: descKey() of those taken away }` (`x` wins in `libMerge`); `mergeDescriptors()` keeps the 30 most varied.
  `faceMatcher()` → `(desc, no, memo) => { name, sure } | null`: two closest descriptors per person, null when two people are within 0.03; `memo` = compared again only with
  people changed since (`learnedPeople()`). `sure` = filter « Propositions sûres ».
- **Réanalyser** (`faceReview()`; header button when nothing is left to analyse, ⋮ of panel Personnes, night once all photos are analysed and `faceRev()` ≠ `pm.faceRev`):
  photos of older analyses with a named face scanned again (`faceNeedsFull()`, `it.faceFull`), `relearnFaces()` (learn all named faces, drop descriptors the names contradict), compare.
- **Face viewer** (`#faceviewdlg`, `fui.v`, card tap): face crop + photo that zooms (`zoomPic`, magnifier = to the face, state `fui.v.z`) with the shared face frames (named / to do `.unnamed` /
  current `.sel`), ‹ › and arrow keys, « C'est X » / « Ce n'est pas X », name, people already on the photo + duplicate warning;
  after naming, the next one.
- **Face frames**: one round button (`.fbtoggle`) on every picture with faces (panel, large view, viewer) hides / shows them
  everywhere (`pm.faceBoxes`, `<html data-faceboxes>`); a frame being drawn stays visible.
- **Photos that cannot be analysed** (unreadable even by the last engine): kv `faceErrs` (`faceFailed()`, `faceErrOf()`), no longer pending until the file changes; Vérifier kind `face` with « Réessayer » (`faceRetry()`), tried again by Réanalyser; not recorded when nearly everything fails (no access).
- **Face analysis** (`faceScanRun()`, one photo at a time; `withFaceApi()` users wait only for the photo in progress):
  results per photo in IndexedDB `photos-meta-faces` (`st` base → stamp `size:mtime`, `scan` base → faces with 80 px
  thumb); base = `m:<mid>` (phone) or `cacheKeyOf()`; `'*'` = saved here (`faceKeepScans()` in `saveAll`), next stamp
  taken. Auto (`pm.faceAuto`, default on, off under webdriver): computer `faceAutoSoon()` after `readAllMeta`; phone at
  night (`nightRun()`, see Android). Faces put aside: library `nofaces`, key `name#x,y` (match ±0.02), `no: 1` = « Pas un visage », else ignored person; `f.off` = '' / `ign` / `not`, `ignoreFaces(faces, off)`; naming one brings it back; « Détecter les visages » skips `not`.
  On a photo: chip « 2 ignorés » (`asideFaces()`, `asideChip()`, shown `faceUi.off`) shows their frames (`.face.off`) in the viewer (`v.extra` = current one) and in the panel (`asideBox()`, `faceUi.drawOff`); `not` = an error, never mentioned on a photo, only in its list (Filtrer); buttons `faceBtn.ign/not/back`.
- **Motion photos** (Samsung JPEG/HEIC, Pixel): badge, **Supprimer le mouvement** (video already gone but flags left: flags and Samsung leftovers cleared).
  Samsung HEIC: the `sefd` block holds the absolute address of the video (`mpv2`), which ExifTool does not update when the metadata change size: every write puts it right (`repointVideo()` in `write()`, `worker-et.js`); files saved before = Vérifier kind `video` (`movedVideo()`, HEIC only; repair `VIDEO_FIX`: that address alone, without ExifTool).
- **Files of the phone** (app; `fileItems()` = photo shown large, else selection): `shareItems()`, « Ouvrir avec » (`#act-open`, one photo, edit or large view), `trashItems()` (phone's trash = MediaStore `IS_TRASHED`, file hidden in its folder as `.trashed-…`; next photo shown), `renameFile()` (at once; several → `openRowEdit(items, 'Renommer')`, that section alone), `openMove()`/`moveItems()`, whole folder `openMoveFolder()` (`folderMenu()`), both on `pickFolder()` (`#movedlg`: tree, search, « Nouveau dossier dans … » in the chosen place, made by the move);
  `renameFolder()` in `folderMenu()` (Dossiers rows, album title; not `canRenameFolder()` system folders; refused with pending edits inside). Move and folder rename need « Accès à tous les fichiers » (`allFilesAccess()`, asked once).
- **Phone's trash** (Vue ▸ Corbeille, app, `openTrash()`, `#trashdlg`): MediaStore trash only (`apk.trashed()` / `apk.untrash()`), see and restore.
- **Undo of the last save** (`undo`, `undoLast()`; toast button, Paramètres `#btn-undo`, Ctrl+Z): original files kept in IndexedDB (`undo:<n>`, list `undo`), ≤ 1.5 GB, 2 days, until the next save; a file whose SHA-256 is not what was written is left alone; not for copies saved elsewhere. In the save paths: `undoSave()` before the write, `undoKeep()` after.
- **Videos** (MP4/MOV/M4V/3GP): same fields except faces; thumbnail, playback.
- **Views**: large photo (Enter/double-click, Vue ▸ Grande photo, arrows, swipe), folder map (M or Vue ▸ Carte; select zone, place photos by drag), **Détail** = raw
  metadata (I; tabs per group, search, `-n`), **Simple** (V; click a row → edit window with that row's section,
  for that photo only).
- **Vérifier** (Vue ▸ Vérifier, `openCheck()`, `#checkdlg`; photos of the current place): `CHECKS` = problem kinds `{ k, label, find(items) → [{ it, from, to: [{ k, label, text, hint, run }], raw?, texts? }] }`.
  `find` looks at each photo on its own: `problemsOf()` keeps the answers and asks again only for photos changed (`it.v`, `it.fchk`, zones loaded); a check comparing photos needs `whole: true`, one completing its entries with the list `end(entries, list)`; `whole` answers are kept until a photo or the library changes.
  `where` = city / region / country against the position (`findBadPlaces()`, answers of the worker op `placesAround` in `placeSeen`, loaded by `loadPlaces()`): city within 30 km, region / country within 20 km (both sides of a border accepted), French department instead of the region reported, unknown names not reported, overseas parts = their country (`LAND_PARTS`). Region names in French: `FR_NAMES`.
  New check = one entry + its explanation in `CK_INFO` (Erreur / Impact / Correction, detailed at Yann's request: he wants to understand — plain French, every technical word explained, cause, real effect, what the button changes; ExifTool's common sentences translated by `ckRawText()`, tag names in `CK_TAGS`) + its shortcut in `CK_SEC` (panel section). Every problem has a correction or a shortcut.
  From the values read: wrong extension, old-encoding accents (`readable()` decodes ExifTool's `base64:` texts → `meta.lat`), broken accents (`findBrokenTexts()` then `mendAccents()`: mojibake decoded, « � » / « ? » guessed from `ckVocabulary()`, typed by hand),
  GPS 0,0, contradictory copies per field (`conflictsOf()` → `meta.alt`; keywords: `diff` = what each list lacks / has too much, shown by `tagDiff()`, what is left on the buttons; an entry's `from` and `text` make the « Ignorer » signature: change only `diff` / `show`), suspicious date, zone ≠ GPS, impossible position, keyword variants, named face without keyword.
  Whole-file check, by button (`checkFiles()`) or at night (`checkNight()`, strictly after index and faces, `pm.checkAuto`), both through `checkRun()` → `it.fchk = { cut, warn, fix, req, lat? }`, kept in IndexedDB `photos-meta-check`
  (`checkLoad()`; stamp `CHECK_V:size:mtime`, `CHECK_V` + `v` for HEIC motion photos: bump `CHECK_V` when the check changes); `checkFiles(run, files)` in `src/check.js` validates a batch per ExifTool run (`CHECK_MAX` files, `CHECK_BYTES`; several ExifTool workers `checkEngines()`; files from `checkFileOf()`: app = prepared by the phone, `hydrate()` only when `old`; a JPEG is checked without its picture data, `jpegScan()`; next batch read meanwhile; repairs tried per kind for the whole batch, `tryRepair()`): incomplete file and ExifTool `-validate` warnings by kind (`warningKind()`, `CK_TECH`);
  each repair is tried in memory (warnings left, tags lost shown). `minor` kinds hidden until asked (`pm.checkMinor`).
  Corrections are pending edits; those that change no value go in `edits.fix` (`setFix()`: field names rewritten everywhere, a `REPAIRS` key, `required` (missing tags added) or `version` (tags newer than the declared ExifVersion: that number alone raised, `versionArgs()`; results kept without this kind go through `splitVersion()`); `keepsOriginal()`: original copied to `_originaux/` whatever the setting when something could be lost: damaged EXIF, maker data, a loss told on the button; else only with « Copie des originaux »).
  Kind `orig` (« Original gardé, à comparer »): copies in `_originaux/` found by `origLoad()` (app: op `originals`; folder: `origDir()`; read again at each opening of the window, `origDrop()` after a copy), put beside their photo by `origPair()` (same folder first, renames made here followed: kv `origNames`, `origFollow()`); `openOrig()` (`#origdlg`, panes `dupPanes()` shared with Doublons): same picture?, `origDiff()` of all the tags in three tables (`gone`/`other` = « À vérifier », `idle` = « Sans conséquence » with its reason, `new` = « Ajouté »; French names `ORIG_TAGS`; `idleLoss()` = sizes repeated in IFD0/IFD1/ExifIFD of a JPEG, not counted as losses by the repairs either: `realLost()`), conclusion told, deletion of the copy (`trashItems()` / `deleteFiles()`). A copy whose photo is not found is not shown.
  « Ignorer » → library, `ignAdd('c', …)`. A renamed file with a wrong extension takes `meta.realExt`; ExifTool always gets `etExt(it)`.
- **Vérifier, one photo or the selection** (`openCheck(null, it)` → `ck.one`; `openCheck(null, null, items)` → `ck.its`, same window): round button `#act-check` (`#actions`; photo = `checkBtnItem()`, drawn by `drawCheckBtn()`, count found when idle by `checkBtnFind()`, kept in `it.pk`), hidden when there is nothing. Several photos, or one in the phone's grid (`checkBtnItems()`): nothing searched before the press (Yann's rule), `photosReady()` then `partChecks()` (`findProblems(items, true)`: compared with all the open photos). `photoChecks(it)` = `CHECKS` (those with `whole` get the photos of `CK_WITH[k]`: a new `whole` check needs its entry); both + `moreChecks()`: author ≠ camera (`camScan().odd`), `TODO` proposals; + faces to identify (`faceSec()`, by person proposed: `bySugg()` shared with Personnes, titles for several photos only, frames `faceFrame()` shared with the face viewer), + look-alikes whose fingerprint is known (`dupsOf()`, once open, not counted by the button; `dupCompare()`). Same « Ignorer » as the windows of all the photos.
- **Doublons** (Vue ▸ Doublons, `openDups()`, `#dupdlg`, state `dup`): search by date (Du / Au, presets) or by folder (`folderSection()`), `dupScope()`; `dupSearch()` = `dupPrints()` → `dupAlike()` → `dupSure()`: fingerprints from thumbnails (`dupPrint()`, kept in IndexedDB `photos-meta-dups`, stamp `DUP_V:size:mtime`: bump `DUP_V` when `fingerprint()` changes) → `alikePairs()` (≥ `DUP_MIN`) → `dupExact()` (same picture data) for pairs that look identical. App: job `dups` (notification, steps `step`, result `note`) once ≥ 10 photos are to be read; goes on with its window closed (result kept: `dup.kept`, toast « Voir »); app closed → `?quoi=dups` with the scope kept in `pm.dup.scope`, reopened → `resumeJobs()`.
  Night (app, last of all, `pm.dupAuto`, `dupNight()`): fingerprints and exact copies of the whole phone made ready, `pm.dupReady` = '1' once the copies are checked; only the comparison is left for the search.
  Levels `DUP_LEVELS` (`pm.dup.level`: same / near ≥ .94 / close ≥ .85 / wide ≥ .70; unrelated photos ≤ .56 on real pictures) only regroup (`dupGroups()`: best photo first, takes all that look like it). List: circle = to delete, tap = comparison `renderDupView()` (`#dupviewdlg`, best + one other, zoomed together, tap / button = `openDupBig()` (`#dupbigdlg`, whole screen, 1 / 2 at the same zoom, HEIC in full size), differences among the fields chosen in Paramètres (`DUP_ROWS`, `openDupFields()`, `pm.dup.fields`; all but Dimensions by default), Supprimer / Ignorer / Ignorer les n, `dupTake()` copies missing data as pending edits). Ignored pairs: kv `dupOff` (per device).
  `dupDelete()` → `trashItems()` (app) or `deleteFiles()` (open folder: `removeEntry`, copy kept in the undo store as `gone: 1`, put back by `undoLast()` → `fileBack()`).
- **Other**: copy (all data) / paste (asks which fields; Ctrl+Shift+C/V), shortcuts (? list), CSV export, renaming pattern
  (`[AAAA] [AA] [MM] [JJ] [hh] [mm] [ss] [n] [nom] [titre] [auteur] [appareil]`, counter no zero-padding; `[auteur]` = initials, `[appareil]` = short name typed by the user, never guessed (Yann's wish; `camerasToName()` counts those missing), both set in « Abréviations » `openAbbr()`: `autotags['abr|…']`, an author's may be the camera; separators only from the user's pattern, one left at the end without a value is dropped), pending-changes list (undo per
  line/file/kind), **Copie des originaux** (`_originaux/`, off by default), theme, installable PWA,
  share target.
- **Library** (Paramètres): every list has the bar (`libBar()`: search `libUi.filter` kept in `.facetbar`, Ajouter; Lieux: Vue = `openPlaceView()`, `addKnownPlace()`; `.typing` hides it while a field of the list is used). Dock kept as is while its search is typed in. Back key: `libEnd()`.
  Keywords tree (rename/move/drag/ungroup/delete, apply to folder, counts, Voir les photos; long press (touch), **Sélectionner** or ⋮ → check boxes (`libUi.pick`, parent covers its sub-keywords), `libPickBar()` over the bar:
  Déplacer (`askMoveTags()`) / Supprimer / Annuler, drag of a checked row moves all; an existing target is merged; **Deux listes** (computer ≥ 900 px, `pm.libSplit`, `libSplit()`): second tree `#libright` with its own search and folds (`libUi.q2`, `open2`), drag either way),
  **Analyser les mots-clés** (`openTagAudit()`, `#tagauditdlg`, data `tagAudit()`; search `sheetFind()`: only what is seen can be ticked): Anciens mots-clés (photos still carrying the old keyword of a saved change, `tagRuleGroups()` shared with `#rulesdlg`; whole index on the phone, else open folder; Appliquer / Tout appliquer = `applyTagRules()`, pending edits; Oublier = `forgetTagRule()`; such keywords are left out of Même nom), Sans photo (**phone index only**, `state.phone`: 0 photo in the index, pending removals still counted; starts of automatic keywords and `Personnes` left out; check boxes → Supprimer),
  Même nom (`sameNameKey()`: last level without case / accents; per keyword « Déplacer l'autre ici » = `moveTags()`, faces and learned faces follow between two persons, or Supprimer), Ne pas comparer (`tagApart()` = pairs of branches, library `autotags['apart|a|b']` = `{ a, b, s, p }`, so in the backup without a new collection; from a card or typed; follows renames in `rewriteTags()`);
  faces, authors, rename/place templates, filters, saved keyword changes, ignored faces, automatic keywords; online backup to a Google Sheet
  (`sync.old` = labels of collections the deployed script lacks → « Copier le script » notice).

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
`Keys:AndroidTimeZone` (`com.samsung.android.utc_offset`, `+0100`: zone shown by Samsung Gallery) ·
`ItemList:Title/Comment/Artist/Copyright` · GPS `UserData:GPSCoordinates`, `Keys:GPSCoordinates`.

Reading: zone from `EXIF:OffsetTime*`, then date offset, then first XMP date with offset. Video date: XMP, `Keys:CreationDate`,
then `QuickTime:CreateDate` (UTC → `meta.utcOnly`). GPS: `GPS:`, `XMP-exif:`, `Keys:`, `UserData:`, `ItemList:`; empty or
0,0 = none (`gnum()` → NaN, `gok()`); blank GPS tags → `meta.gpsBlank` (Android hides position from browsers; `saveAll()`
confirms when `IS_ANDROID` and not the app).

## Architecture

| File | Role |
|---|---|
| `src/template.html` | skeleton + all CSS (colours: `light-dark()` vars `--surface`, `--surface2`, `--accent`, `--tonal`) |
| `src/app.js` | whole UI and logic (~11,000 lines; map below) |
| `src/readtags.js` | `READ_TAGS` (tag not listed = never reaches `parseMeta`); also the cache key and the Kotlin reader's spec |
| `src/worker-et.js` | ExifTool worker: read batches, write, `readRaw`, `geoSearch`, `geoReverse`, `geoZones`, `placesAround` |
| `src/etcore.mjs` | zeroperl runner (shared with Node tests): argfile `-@` (`#[CSTR]` for newlines), `PERL_DESTRUCT_LEVEL=2`, `recycleIfLarge()` (768 MB, 384 MB phone), trap recovery (`isTrap()`, `trapRecoveries`, `breakForTest()`), `memoryBytes()` |
| `src/worker-heif.js` | HEIC previews (libheif → JPEG); EXIF thumbnail used first |
| `src/motion.js` | `jpegScan()` (picture data of a JPEG, same rules as `JpegScan.kt`), `stripMotionJpeg` (Samsung SEF trailer rebuild / Pixel appended video / orphan block; null = nothing to cut; refuses `QDIOBS`), `stripMotionHeicSef`, `movedVideo()` / `repointVideo()` (address of the video) |
| `src/check.js` | file checks: `isCut()`, `warningsOf()`, `REPAIRS` (one block rewritten, the rest kept, motion video included), `lostTags()`, `checkFiles()` |
| `src/dups.js` | `fingerprint()`, `likeness()`, `alikePairs()`, `groupPairs()`, `jpegPicture()`, `mdatRange()` |
| `src/library.js` | library model + `libMerge()` (shared with Apps Script) |
| `src/raw.js` | `RAW_ARGS`, `rawRows()`, `rawTabs()` |
| `apps-script/Code.gs` | backup backend (build inlines `library.js`) |
| `web/` | manifest (share_target POST `./partage`, field `photos`), `sw.js` (network first; bump `CACHE` if file list changes), icons (`scripts/make-icons.py`) |
| `build.mjs` | bundles to `dist/Photos-metadonnees.html` (~29 MB; big binaries gzip+base64, `DecompressionStream`) |
| `scripts/fetch-exiftool.mjs` | clones ExifTool tag `package.json` `config.exiftool` (13.68) into `.cache/`, packs lib (`#exiftool-lib`, unpacked to `/lib`, first in `@INC`); `$SIG{INT/CONT}` lines commented |
| `scripts/zeroperl-patch.mjs` | esbuild plugin replacing zeroperl `fd_read` (read-ahead cache `node.__c`) and `fd_write` (buffer sized by `globalThis.__etOutHint`), and handing stdout over as bytes (decoded in one stream by `etcore.mjs`); build fails if source not found |
| `scripts/apk-assets.mjs` | built page + `android/shim.js` → `android/app/src/main/assets/index.html`; large binaries out of the page into `assets/parts/` (`data-src`, read by `partBytes()`) so that the app opens faster |
| `scripts/face-onnx.py` | face-api's three networks → `assets/faces/*.onnx` (CI and tests; not committed) |
| `android/` | `MainActivity.kt`, `MediaFiles.kt`, `FaceEngine.kt`, `FaceMath.kt`, `JpegScan.kt`, `MediaWriter.kt`, `PhotoIndex.kt`, `MetaReader.kt`, `Xmp.kt` + `shim.js` (see Android) |
| `tests/kotlin/` | `run.sh`: compiles the reader on the JVM (kotlinc from GitHub) and `compare.mjs` checks it against ExifTool |

Key choices: File System Access API (`showDirectoryPicker` readwrite, `createWritable` in place); ExifTool not a JS lib;
workers from inline blobs; no CDN ever (bundle new libs in `build.mjs`); time offsets via `Intl` for the photo's own date
(only offset stored); faces = `@vladmandic/face-api` (SSD MobileNet, 1280 px, distance < 0.55, WebGL only if available,
`monkeyPatch` with DOM factories, models served by intercepting `fetch`); Leaflet + OSM tiles.

## `src/app.js` map (file order)

| Section | Key names | Notes |
|---|---|---|
| Workers | `WorkerClient`, `startEngines()`, `etCall()`, `etWrite()`, `restartEt()`, `startEt()`, `ENGINE_BROKEN` | `et.call({type})`; broken engine → worker restarted, retried |
| Constants | `EXTS`, `VIDEO_EXTS`, `isVideo()`, `IPTC_EXTS`, `HEIF_EXTS`, `XMP_DATES`, `LOCAL_ZONE`, `FAVORITE_ZONES`, `RENAME_*` | |
| State | `state`, `FIELDS`, `cur()`, `setEdit()`, `isDirty()`, `sel()` | see Data model |
| Parse | `parseMeta(o)`, `parseFaces(o)` | JSON `-G1 -n -struct`; `meta.video`, `duration`, `utcOnly`; tag lists as `PM_*` consts |
| Write | `buildArgs(item)`, `structEsc()` | one `-Group:Tag=value` per line; video branch |
| Dates/zones | `dtParts`, `partsToMs`, `dtMs` (text → ms or null), `msToDt`, `zoneOffsetForLocal`, `zoneOffsetAtInstant` (per UTC day in `zoneDays` when no DST change that day), `zoneOffsetIntl()` | dates `YYYY:MM:DD hh:mm:ss`, offsets `±hh:mm`, ms = wall clock as UTC |
| Rename | `renderPattern`, `plannedNames` | collision-safe |
| DOM | `h()` (`list` → `attachSuggest()`), `$`, `$$`, `toast()`, `openSheet({cls,id,onClose,backdrop,calm})`, `sheetHead()`, `actionSheet()`, `pad()`, `plural()` | every bottom sheet via `openSheet` |
| Open | `openFolder`, `loadFolder`, `resetItems()` (bumps `loadGen`), `addItem()`, `readAllMeta`, `onRecursiveChange()` | batches ≤ 24 files / 64 MB |
| Grid | `gridList` (`makeList(#grid)`, see Harmonization), `cardOf(id)`, `gridAnchor`, `makeThumb`, `videoFrame`, `viewMemo()`, `filteredItems()`/`computeFiltered()` (on `sortedScope()`: scope sorted by `sortList()`, kept for the last 6 places (`sortedMemos`), order reused while same photos + same sort keys; `scopeSig()`; `NAME_ORDER`, `PLAIN_ORDER`, `dateKey()` = date or `it.fileDate`), `visibleItems()`, `renderGrid` (`listGroups` on `gridList`), `fillCard`, `refreshCards()`, `onCardClick`, `syncSelection`, `showPhotos()`, `renderPickbar()` | a photo may have several cards → `$$('.card[data-id=…]')`; cards not drawn yet are not in the DOM; `gridList.order`, `data-pos`, `state.anchorPos`; `state.pick`; grid card queries scoped to `#grid` |
| Filters/groups | `SEARCH_IN`, `searchText()`, `renderSearchIn()`, `facet` (`missing`, `any`, `has`, `rules`, `group`, `keep`, `sig`, `folded`), `MISSING`, `GROUPS`, `RULE_FIELDS`, `RULE_KINDS`, `RULE_NOVALUE`, `ruleTest()` (`fold()`), `matchesRules()`, `rulesSection()`, `facetMatch()`, `setFacet()`, `facetStale()`, `refreshFacet()`, `renderFacetbar()`, `foldAllButton()`, `openFilters()` (numbers: `filterStats()`, one pass, kept until `dataVer` moves), `foldableSections()`, `setupToTop()`, `openGroups()` (`groupSheetBody`), `updateFloatbar()`, `fbLabel()`, fast scroll `fsUpdate(L)`/`fsDragTo(L)`/`setupFastScroll(L)`, `setSearchOpen()`, `toggleSelectAll()`, `selectGroup()`, `keywordsOf()` (no `Personnes/`), `peopleOf()`, `rootName()` | new filter/group/rule field = one entry in `MISSING`/`GROUPS`/`RULE_FIELDS`. Saved filters: `facetSnapshot()`, `facetSummary()`, `saveFilter()`, `applySavedFilter()`, `savedFilterOf()`, `libFilters()`; `sync.old` = script without `filters`. Keyword branches: `tagGroupKeys()`, `tagBranches()`, `groupRootsSig()` (in `viewMemo` and `groupKeysOf` keys), `groupTagSection()`, `noneLabel()` (`none` may be a function) |
| Views/phone | `setView('grid'\|'big')`, `renderViewer()`, `fitViewer()`, `viewerStep()`, `isMobile()`, `isWide()` (same limits in CSS), `setMobileTab()`, `updateTabs()` | `body.big`, `body.m-edit`, `body.dirty`, `body.mapv`; `.d-only`; `#moredlg` |
| Look | `ICONS`, `icon()`, `fillIcons()`, `applyTheme()` (`pm.theme`), `applyThumbs()` (`pm.thumbs`, `pm.layout`), `openViewSheet()` (`#viewdlg`, `viewSheetBody`) | |
| Zone section | `zoneInfo()`, `zoneLabel()`, `zoneOptions()` (built once, copied), `zoneSelect(z)` (only the chosen zone until pointerdown/focus/keydown or idle, then full list; GPS optgroup kept), `loadGpsZones()`, `gpsZoneOf()`, `zoneResult()`, `sectionZone()` | `.tzsugg` button text must not contain "Appliquer le fuseau" (tests) |
| Date helpers | `dateFromName()`, `dateSourceBlock()`, `camOf()`, `cameraSyncBlock()` | |
| GPS neighbours | `nearInTime()` (sorted once per `dataVer`), `gpsNeighbors()` (also « À traiter » `near`), `gpsNeighborBlock()` (`.gpssugg`, `pm.gpsGap`) | |
| Speed | `dataVer`, `touch(it)`, `viewMemos`, `searchFolded()` (`it.sf`), `groupKeysOf()` (`it.gk` = [context id, keys, sig, v]; loops over photos wrap in `withGroupCtx()`), `monthLabel()`, `facetStale()` (`staleMemo`, `facet.sigMemo/sigV`), `panelStale`/`panelHidden()`, `peopleRootV` | see Data model |
| Pending | `pendingOf()`, `undoChange()`, `openPending()`, `renderPending()` (`#pendlg`) | pages Par photo / Par type (`pendBy`), groups fold (`pendFold`) |
| Panel | `renderPanel()`, `buildSection(title, items)`, `common()`, `afterEdit()`, `section()`, `setSectionOpen()`, `SECTION_FIELDS`, `sectionTools()`, `sectionDate/Zone/Text/Author/Tags/Place/Rename/People/PeopleMulti/Motion`, `ratingRow()`, `openTagPicker()`, `mediaEl()`, `countText()`; order `ORDER_DEFAULTS`, `userOrder(kind)`, `setUserOrder()`, `openOrder()` (`#orderdlg`, `pm.order.panel`/`pm.order.simple`) | sections get the whole selection and must accept `it.meta === null`; `h3.shead` title is a direct text node (tests use `h3:text-is()`); new section = entry in `SECTION_FIELDS` + case in `buildSection()`; inside sections use `editHost()` (not `#panel`) for DOM lookups |
| Faces | `dispOrient()` (JPEG/PNG/WebP/HEIC: `meta.orientation`), `storedToDisp`/`dispToStored`/`mapRect()`, `faceLayer()`, `setFaces()`, `selectFace()`, `withFaceApi()` (`faceBusy`, `faceWant`), `facePool()` (workers), `findFaces()`, `detectFacesFor()`, `learnFromFolder()` | no faces on videos; engines: app → `PHONE` (`apk.faces()`, as many photos at once as `native.faces`), what it cannot do → the page's; many photos (`faceScanRun()`) → `facePool()`, 1-4 workers (`worker-face.js` = face-api + `facecore.js`) on TF.js WebAssembly SIMD (`#wasm-tf`, same version as face-api's TF.js, ≈ 20× plain JS, same results), ended after the run; the worker answers the `models/` requests itself (`self.fetch`); picture of the next photo prepared ahead (`pictureOf()`), 2 HEIC decoders when several workers (`heifDecoder()`, `setHeifMore()`); a start failure falls back to the page (console « face workers », `t_facescan.py` fails on it); manual detection → page, WebGL else WASM else CPU; `pm.tfBackend` forces one (no workers) |
| Personnes window | `faceTx()` (DB v2: `st`, `scan`, `crop`), `thumbDb` (thumbnails apart, `faceImg(it, i)`; older records moved by `moveThumbs()`), `lazyStore()` (pictures read by lots when a card is drawn: `faceThumbs`, `faceCrops`), `faceBase()`, `faceStampOf()`, `faceStamps()`, `faceStore()`, `faceUpToDate()`, `faceKeepScans()`, `faceLoad()` (phone: prunes vanished), `facePending()`, `scanOne()` (drops `bigUrl`), `faceRun`, `faceScanRun()`, `faceAutoSoon()`, `ignoredIndex()`, `faceMatcher()` (memo on the face: `near`, `gen`; only people changed since are compared, `distAt()`), `nearSave()`/`nearLoad()` (comparisons and likeness groups kept in `photos-meta`/`kv`/`faceNear`), `facesReady()` (read + `matchAll()` + `likeWarm()` by slices: before the window is drawn, ahead on the phone `facesWarm()`, end of the night), `runAll()`/`runSliced()` (generators), `scanFaceOf()`, `faceReview()`, `unknownFaces()`, `likeWork()` (groups kept from one drawing to the next, `like`; only the `LIKE_MAX` latest faces until `likeFull()` has grouped all of them: end of the night, « Réanalyser »; `LIKE_NEAR` strict, far from the centre = `f.far` « À vérifier », last in the group; a lone face goes with its proposed person, else « Visages isolés » `g0`; an open page takes the night's groups: `nearFresh()`, key `likeAt`), `nameFaces()`, `ignoreFaces()`, `rejectFaces()`, `fui`, `fuiLoad()`, `openPeople()`, `setFacesMode()`, `namedFaces()`, `renameFaces()`, `unnameFaces()`, crops (`faceCrops`, `cropKey()`, `cropBox()`, `cropImg()`, `cropWatch()`, `cropNext()`), `facesModel()` (`named`, search `fui.q`; kept until `dataVer`, `libRev`, `facesVer` or a setting moves: bump `facesVer` when `faceScan` changes), `faceGroupsOf()`, `photoCards()`, `renderFaces()` (list on `facesList`, and the viewer if open), `openFacesFilter/Groups/View()` (`facesSheet()`), `openFaceViewer()`, `closeFaceViewer()`, `stepFaceViewer()`, `renderFaceViewer(m)` | `it.faceScan`, `it.faceScanned`, `it.faceStamp`, `it.stat` (folder) |
| Library | `lib()`, `libPut(kind,key,data,revive)`, `libDel()` (only writers), `syncNow()`, `scheduleSync()`, `setupSync()`, `openLibrary()`, `renderLibrary()`, `refreshLibrary()`, `closeLibrary()`, `LIB_SECTIONS`, `addKnownTag()`, `allKnownTags()`, `tagUsage()`, `rewriteTags()`, `moveTags()`/`relocateTag()`/`relocateTags()`, `pickedTags()`, `askSaveTagRule()` (one rule or an array), `ruleFor()`, `ruleTarget()`, `tagRuleGroups()`, `proposeTagRules()` (`#rulesdlg`), `applyTagRules()`, `applyPlaceTemplate()` | non-modal dialog above bottom bar (`--bar-real`, `#libscrim`) |
| Raw | `rawOf()` (`rawCache`), `openRaw()`, `rawStep()`, `renderRaw()`, `renderRawBody()` (`#rawdlg`, `pm.rawTab`) | |
| Simple | `openSimple()`, `simpleRows()`, `SIMPLE_ROWS`, `SIMPLE_EDIT`, `simpleEditOf()`, `renderSimple()` (`#simpledlg`); edit window `editUi`, `openRowEdit(it or items, title)`, `renderRowEdit()` (`#editdlg`), `editHost()`, `dropMap()` | while `#editdlg` is open `renderPanel()` refreshes it instead (panel rebuilt on close); map markers follow `mapItems` |
| Copy/paste | `clip`, `CLIP_FIELDS`, `copyMeta()`, `pasteMeta()` (`#pastedlg`, `pm.pasteFields`) | |
| Map | `lazyMap()` (panel map built when its box has a size), `initMap()`, `refreshMapMarkers()`, `MAP_ZOOM` (16), `mapRO`, `mapTouched`, `addTiles()`; folder map `renderFolderMap()`, `setMapMode()`, `placeItems()`, `fmap` | |
| Search | `searchPlaces()`, `geocodeOnline()`, `placeResult()` | only on Enter (Nominatim 1 req/s) |
| CSV/keys | `exportCsv()`, `SHORTCUTS`, `onShortcut()`, `setRating()`, `gridStep()`, `openShortcuts()` | shortcuts only when no dialog/field focused |
| Shared | `receiveShare`, `takeSharedFiles`, `loadShared`, `fileOf`, `snapshotOf` (retries stale `getFile`, ≤ 200 MB in memory), `ensureDest`, `chooseDest`, `saveShared`, `inPlaceOf`, `saveInPlace` | dest folder in IndexedDB `photos-meta/kv/dest` |
| Save | `saveAll()`, `askSave()`, `saveShared()`, `saveFolder()`, `endSave()`, `clearEdits()` | every question in `askSave()`, before anything runs (the app may be left at once); backup → write → rename → re-read; phone mode: `hydrate()` by lots on the way (all first when files are renamed), saved via `saveShared`/`saveInPlace` (no `it.file` kept), then `phoneAfterSave()` |
| Phone index | `apkIndex()`, `idx(op)`, `phone` (seq, byMid, view, album, path, checked, folders, excluded, status), `phoneProps(row)`, `phoneUpsert`, `phoneRemove`, `phoneOpen()`, `phoneGo()`, `phonePull()`, `onIndexEvent()`, `phoneScope()`, `phoneGridTop()`, `albumData()`, `drawAlbums()`, `folderBlock()`, `subFolders()`, `setExcluded()`, `drawPhoneSettings()`, `hydrate()`, `hydrateSelection()`, `phoneBack()` | items: `it.mid`, `fileHandle` = `apk.mediaHandle`, `src.media`, `thumbUrl` `/fs/thumb` (fallback `makeThumb`), `meta.light` until read by ExifTool (selection ≤ 400, before save) |
| Boot | `boot()` (`NIGHT` → `nightRun()` only; phone: engines after the index is shown, or at the first need `startEngines()`, `etGeo()`), `setupInstall()` (http(s) only), `window.__photoMeta` (test hooks, `.map()`, `.back()`) | |

## Leave to write thousands of photos

`askWrite(uris)` before every write over originals of many photos: above `WRITE_LOT` (2000) proposes « Accès à tous les fichiers » (`allFilesAccess(why, no)`); native `writeAccess` asks nothing with it, else one system request per `WRITE_MAX` photos, one after the other (`writeLeft`). A single request for ~8,000 photos is refused by Android. Test `tests/android/save.py`.

## Changes made while a save runs

`saveRun = { left, wrote, names, total }` (null: none). A photo still in `left` takes its new changes along (`planOf()` for a name changed since). `written(it)` = what is being written; `savedItem(it, w)` puts it in `it.meta` at once and keeps as pending what changed meanwhile (never on the old values: a keyword list would lose the one just saved). `laterItems()` = pending for the next save: `#btn-pending` « Ensuite (n) » during a save, `#pendlg` in two parts (`pendTick()`), « Tout annuler » for these only. Test `t_savequeue`.

## Saves put off to the night (app)

`saveAll()` → `nqAsk()` (now / tonight; `nqCan()`: photos of the phone, `apk.nightSave`) → `nqLater()` (needs « Accès à tous les fichiers »: nothing can be asked at night) → `nqPut()`: kv `night:<MediaStore id>`, format above `const NQ`; due from 22:00. The changes stay in `it.edits` with `it.nq`: `hasEdits()` = any change, `isDirty()` = still to be validated (not those waiting); `dropEdits()` = back to the waiting ones. `nqFollow()` (every `updateSaveButton()`) drops emptied entries, follows names and folders; `nqLoad()` reads the list again (opening, back in the app, restored photo) and `nqReport()` tells the night's result (kv `nightdone`).
List: `#pendlg` part « Cette nuit », opened by `#act-night` or Vue ▸ Cette nuit; changed there = kept without validating again.
Night: `nightRun()` → `nqNight()` first, then the analyses. `idxFind` = files as MediaStore has them; photo gone = passed over (entry kept 30 days, back if restored), failure = `err` and next night, keywords added / removed on those of the file (`nqEdits()`), new MediaStore = found by folder + name (`nqIs()`). Undo of the whole night (`undo.last.night`).
Stopped by the user: rest of a save `nqRest()`; analysis `stopAsk()` → `pm.nightPlan` (`nightWants()`: over the night settings, both ways).
Native: op `nightSaves {at}` → `PhotoIndex.scheduleSaves()` (one-time work, charging + idle, again 15 min later while something is due, whatever « Mise à jour des photos » is; `holdSaves()` after Arrêter in the notification); `MediaWriter.kt` = writes shared by `MainActivity` and `NightFaces`. App opened in the middle: the photo being written is finished, the page waits for the lock `pm-save` (`saveOver()`).
Tests: `t_nightsave`, `tests/android/night.py` (`background=night`).

## Data model

- `item`: `{ id, name, ext, fileHandle, dirHandle, meta, edits, rename, … }`; shared photo has `file`, no handles → always `fileOf(item)`.
  Phone item: `mid` (MediaStore id), `src.media`, `fileDate` (taken or modified, local), `meta.light`.
- `item.edits` keys = `FIELDS`: `date`, `offset`, `title`, `desc`, `rating`, `author` (array), `rights`, `tags` (array), `gps`, `place`, `faces`, `motion` (only `false`), `fix` (array, see Vérifier).
- Read `cur(item, f)`, write `setEdit(item, f, v)` (dropped if equal to original), then `afterEdit(items)`.
- Speed (40,000 photos on the phone): lists derived from all photos (filtered, sorted, groups, visible) are kept per view
  in `viewMemos` (key = view, filters, sort, `facet.keepVer`, phone scope) and dropped when `dataVer` moves. **Any change
  of a photo's data must call `touch(it)`** (done by `setEdit`, `afterEdit`, `clearEdits`, `takeMeta`, `addItem`,
  `resetItems`, `phoneUpsert/Remove`, `hydrate` when values differ); per-photo caches key on `it.v`. Clear `facet.keep`
  only via `clearKeep()`. Returned lists are shared: never sort/splice them. On phone the hidden panel is drawn when the
  edit view opens. Mixed values, text fields: name kept over the field, `fileValues()` + `fillField()` → « n valeurs », and on touch the values of the files with their count (`attachSuggest(el, vals)`; `run` = custom pick, e.g. a whole position); other fields `common()` → "valeurs différentes". Written only if picked or typed (altitude alone: each photo keeps its position).
- `item.bigUrl` (promise) / `item.bigSrc`, reset after save.
- Prefs in `localStorage` via `lsGet`/`lsSet`, prefix `pm.` (5 MB in all: nothing that grows goes there); library in IndexedDB `photos-meta`/`kv`/`lib` (`libReady()` awaited in `boot()`, `libStore()`; `pm.lib` only without a database, taken in at the next start); backup `pm.syncUrl`, `pm.syncKey`, `pm.syncAt`.
- Library collections `tags`, `faces`, `authors`, `renames`, `places`, `filters`, `nofaces`, `autotags`: key → `{ t, …data }` or `{ t, del: 1 }`; newest `t` wins, face descriptors united. `autotags` also holds, under prefixed keys (`apart|`, `lien|`, `vu|`, `abr|`, `regle|`, `evt|`, `dossier|`, `appar|`, `okapp|`, `coin|`, `debut|`, `boite`; list above `autoMem()`, the memo to read them), everything new the library remembers: no new collection, so the deployed script never has to be replaced. `s`, `p` = its two columns in the sheet. Saved keyword change = `tags[old] = { t, del: 1, rule: { to, kids } }`.
- **« Ignorer » photo by photo** (`ignPut()`/`ignAdd()`/`ignHas()`/`ignBack()`): `autotags['ign|kind|0…31']` = `{ m: { file name: [seconds, choice or 0] } }`, kinds `c` Vérifier, `t` À traiter, `d` Doublons (« a|b »); by file name (shared by phone and computer), `ignFollow()` on a rename (ignored faces too); `libMerge()` → `mergeLots()` keeps the latest of each photo (a deployed older script keeps one lot: the page puts them together and sends again). Old kv `checkOff`/`todoOff`/`dupOff` taken in by `ignTake()`.
- **What goes where** (user's rule: on the computer he only opens folders): online = what serves on both; `phoneOnly()` keys (`ign|d|`, `dossier|`) and the app's settings = the phone's file only. `libForSync()`/`libFromSync()`. Any new thing remembered must be put on one side. Settings of the computer: `reglages|pc` (`settingsUp()`, `settingsTake()`; a device without `pm.setOwn` never writes over those found).
- **Phone's file** (Paramètres ▸ Téléphone, `fileBackup()`, `fileBox()`, `fileRestore()`): `Photos-meta sauvegarde.json` in a chosen folder (kv `fileDir`), whole library + `settingsNow()` (all `pm.*` but `SET_SKIP`, excluded folders, background), one file written over, once a day at the opening if something changed; never the key of the online backup. A file found in the folder is not written over before the user chooses (`pm.fileHold`). Compléter (merge; settings: only those not set here, `pm.alb.dates` merged) / Tout remplacer. A new `pm.*` that is not a choice goes in `SET_SKIP`.
- While Personnes is open the backup waits 15 s after the last change (or the page being left).
- Backup: page POSTs `{ key, action: 'sync', lib }` as `text/plain`; script merges under lock, JSON in 40,000-char cells of hidden "Données" sheet.
- ExifTool JSON groups: `IFD0:…`, `ExifIFD:…` on read; `EXIF:…` is enough on write.

## Conventions

- UI text French; code, comments, README, commits English.
- Text field suggestions: give the input `list: '<datalist id>'` in `h()` → `attachSuggest()` (no browser datalist: chips `.sugglist` under the row after typing, ≤ `SUGG_MAX`, word starts, accent-free, completes after last « ; », arrows/Enter/Escape; picking fires `input` + `change`).
- Reuse: `openSheet()`/`sheetHead()`, `searchPlaces()`, `addTiles()`, `withFaceApi()`/`findFaces()`, `pad()`, `plural()`, `structEsc()`.
- Bar and save buttons: change label with `$('span:not(.ic)', btn)`, never `textContent`. Hover styles inside `@media (hover: hover)`.
- `#grid` keeps `grid-auto-rows: max-content` (`t_layout.py`).
- New metadata field: `READ_TAGS` → `parseMeta()` → `FIELDS` → `buildArgs()` (IPTC under `if (iptc)`) → `section…()` in `renderPanel()` → tests (`exiftool.test.mjs` round trip + e2e).
- E2E: find sections by title (`#panel section:has(h3:text-is("…"))`); set `datetime-local` via `eval_on_selector` (Playwright `fill` rejects seconds).

## Android app

- Computer: `#actions` stays within the panel's width (430 px; « Modifications » is cut first, « Annuler tout » = icon): never over `#fbar`. Test `t_savebar`.
- **Large view layout** (`renderViewer()`): header hidden (`body.big`, back only while `#btn-stop` is shown), `.vbar` = name + « x / y », `.vinfo` = infos chosen (`openViewInfo()`, `viewInfo()` / `setViewInfo()`: library `autotags.infos` = `{on, rows: [{k, t: title, br: new line}]}`, so online and in the phone's file), stage, `.vfoot` (`viewerFoot()`, kept between two draws): `strip` (`.vstrip`, only thumbnails in sight exist; tap, slide or wheel → `viewerGo(it)`) + `.vacts` (Vignettes, Simple, Détail, Lecture (motion photos), Infos). `footRoom()` = room left for `#actions` / `#reviewbar`. Test `t_strip`.
- `MediaFiles.kt`: `/fs/read`, `/fs/thumb` (`intercept()`), `entry()`, `openOriginal()`, `hasOriginal()`; used by both WebViews.
- **Done by the phone itself** (`MediaFiles.kt`; `hello` → `apk.native` = `{faces, picture, check, hdr}`, page side `nat()`, `natUri(it)`, `apk.faces/picture/forCheck` in the shim; any failure → the page's way):
  `/fs/faces` (`ImageDecoder` ≤ 1280 px → `FaceMath.find()`, a step-by-step port of face-api: descriptors compatible with those of browsers → `FaceEngine` = ONNX Runtime, `LANES` photos at once, XNNPACK or plain processor whichever is faster on this phone, freed after a minute),
  `/fs/picture` (HEIC, DNG upright, partial files accepted), `/fs/check` (JPEG without its picture data + `cut`, `old` = text not UTF-8).
  `intercept()` is called for one address at a time: anything slow goes through `answer()` (own threads, `LaterStream`). Only arm64 in the APK (`APK_ABIS`, emulator x86_64).
- **Large view drawn by the phone** (`HdrView.kt`, `apk.native.hdr`; browsers unchanged): a WebView brings HDR down to standard, so every phone photo of `HDR_EXTS` is drawn by Android in a view **under** the page. `hdrShow(it, list, idx)` → `hdrGet()` (op `hdrLoad {uri, key, keep, full}` → `{w, h, whole}` or null = left to the page) at the size of the screen, and ahead for the next two and the previous one (`hdr.map`, dropped on both sides through `keep`): shown at once at their turn, the page's own big picture not read. `full` = whole picture (≤ `MAX` 4608 px) on zoom. `hdrPlace()` (screen pixels, after every zoom / swipe / resize: `hdrSoon()`), then `:root.hdr` = body, `#viewer` transparent and page's `<img>` at opacity 0; `hdrTone()` = page colour painted by the phone; op `hdrHide` when left. Colour mode: raised once per visit (HDR if a gain map), reset when left. **Never give a background to `main`, `#left`, `.stage`** (it would hide the photo). Tests `t_hdr`, `tests/android/hdr.py`.
- **Motion photo played** (large view, page and app): `playMotion()` / `stopMotion()`, `motionVideo(b)` (`src/motion.js`: Samsung block, `mpvd`, MP4 after the JPEG) → `<video class=motionv>` over the picture. Test `t_motionplay`.
- `NightFaces.kt`: `IndexWorker` after `sync()` (≤ 9 min in all, app not on screen: `MainActivity.visible`) loads
  `index.html?nuit=1&fin=<ms>` in an off-screen WebView with ops `hello`, `shared`, `idx*` and `night` (`{n, c, d, why}` →
  `PhotoIndex.noteFaces()` / `noteChecks()` / `noteDups()`, status `facesAt`/`facesN`, `checks…`, `dups…` shown in Analyses de nuit). `nightRun()` order: faces, file check, duplicates, with the time left; answer `more` (work left) and progress made → `IndexWorker` schedules another session 3 min later (`scheduleNext()`, same constraints, ≤ 6 a night, dropped after 10 h; counts added up); stops when unplugged or the app is opened.
- `AnalysisService.kt` (foreground service `dataSync`, notification « Analyse des photos », Arrêter): runs while the page tells op `job` `{kind: faces|checks|dups|saves, state: run|end, done, total, phone, step?, note?}` (`jobStart()`/`jobTell()` in `faceScanRun()`/`checkRun()`, ≥ 10 files; `saveAll()`, ≥ 3: never paused, Arrêter → `state.saveStop`, the rest stays pending; kinds of the app's page (`ofPage`) kept apart from those done off screen; notifications blocked → event `notif` → toast « Autoriser »; app closed → « Enregistrement interrompu », proposed again at the next opening (`cutOffer()`)); answers `window.__photoMetaJob('pause'|'go'|'stop', why)` (`job.gate`). Every 10 s: heat ≥ severe or battery ≤ 15 % unplugged → pause. App closed → `pageGone()`: rest done off screen (`NightFaces`, `&quoi=faces|checks|dups`); reopened meanwhile → `jobResume` → `resumeJobs()`. Night: `IndexWorker` → `startNight()` when the app has no battery restriction (≤ 5 h 30, unplugged or app opened → ends), else the sessions below. Chromium freezes a hidden page after 1–5 min, even with a foreground service: `PageView.kt` (the app's WebView) keeps telling it that it is visible while `AnalysisService.working`, `release()` at the end. App ended by Android: `START_STICKY`, intent null → goes on off screen with what `keep()` stored (prefs `analysis`). Page process ended: `onRenderProcessGone` → `recreate()` / `finish()` → `pageGone()`. Notification: time left (`remaining()`), « rien depuis N min » after 2 min of silence. `takeStored()`: page back on screen reads what was stored without it. Android 15: 6 h/day → `onTimeout()`. Loops must not use timers once the app is left (`breathe()`).
- `MainActivity.kt`: WebView on `https://appassets.androidplatform.net/assets/index.html`; permissions `READ_MEDIA_IMAGES/VIDEO`, `ACCESS_MEDIA_LOCATION` (user must allow **all** photos). Folder picker `ACTION_OPEN_DOCUMENT_TREE`. Read `GET /fs/read?u=` via `MediaStore.setRequireOriginal()` (GPS kept); `GET /fs/thumb?u=&v=` = `loadThumbnail` JPEG (immutable cache). Write: temp file → `openOutputStream(uri,"wt")`. Shared/Open-with URIs → `media` via `mediaUriOf()`/`normalizeMedia()`. In place (Android 11+): `createWriteRequest` (`REQ_WRITE`), `writeBegin/End`, `renameMedia` (`_1` on clash), `backupMedia` (`_originaux/`). Files: `share`/`openWith` (chooser without this app), `trash` / `untrash` (`createTrashRequest`), `trashed` (`MATCH_ONLY`), `allFiles`/`askAllFiles` (`MANAGE_EXTERNAL_STORAGE`), `moveMedia`/`renameDir`/`moveDir` (`relocateDir()`, `File.renameTo`, then `index.reindex()`/`folderRenamed()`), `mergeDir` (`DirMerge.kt`: never overwrites, hidden files stay); `renameMedia` falls back to it when MediaStore refuses the folder (`NeedAllFilesError`). Ops `askPerm`, `appSettings`, `askBattery`, `askNotif`, `job`, `jobResume`, `idx*` (below; `RawJson` result for rows). Back key → `__photoMeta.back()`. Edge to edge insets. MediaStore `ContentObserver` while visible → sync 3 s later; sync on start and after permission.
- `PhotoIndex.kt` (singleton): SQLite `index.db` — `media(id=MediaStore _ID, uri, rel "DCIM/Camera/", name, mime, size, mtime s, gen, taken ms, w, h, dur, meta JSON, seq, parser)`, `gone(id, seq)`, `excl(rel)`, `kv(seq, version, last, bg)`. `sync()`: one at a time (`again`); new `MediaStore.getVersion` → `clearAll()`; lists Files (images+videos, `indexable()`: page extensions, no hidden/`_originaux`/excluded folder); reads rows whose size/mtime/generation/`MetaReader.VERSION` changed (3 threads, newest first, batches of 100), deletes vanished → `gone`. Every row/gone gets `seq` (under `dbLock`). Events `{event:'idx', running, done, total, …status}`. `rows(after, limit)`, `folders()` (MediaStore counts, excluded too), `reindex(uris)`, `reset()`, `setExcluded()`, `setBackground()` → `IndexWorker` (WorkManager, daily, charging + idle, on by default).
- `MetaReader.kt` + `Xmp.kt` (pure Kotlin, JVM-tested): headers only (`ChannelSrc` 64 KB pages) → map with ExifTool `-G1 -n -struct` names of `READ_TAGS` (JPEG APP1/APP13 + Samsung trailer, TIFF/DNG, HEIC `iinf/iloc/idat`, PNG `eXIf/iTXt`, WebP, MP4/MOV `mvhd`, `udta` (`XMP_`, `©xyz`, `meta/ilst`), Apple `keys`, XMP `uuid`); XMP namespaces → groups (`GROUPS`, `RENAMED`), structures with capitalized fields, ISO dates → `YYYY:MM:DD hh:mm:ss±hh:mm`. Change it → bump `VERSION` (all files re-read).
- `android/shim.js`: fake File System Access handles over `PhotosMetaNative` (`{id, op}` ↔ `{id, ok, result|error, errName}`, ArrayBuffer or base64 chunks); `window.PhotosMetaApk` (`ready`, `index`, `original`, `inPlace`, `writeAccess`, `writeMedia`, `renameMedia`, `backupMedia`, `revive()`, `idx(op, args)`, `mediaHandle(entry)`, `onIndex`). Page: `osHidesPosition()` false in app; `inPlaceOf()` → `saveInPlace()`, other shared files → copies folder.
- Build: `android.yml` (workflow_dispatch + `workflow_run` of pages), Gradle 8.10.2, AGP 8.7.3, Kotlin 2.0.21, minSdk 29, target 35, deps `androidx.webkit`, `androidx.work`; replaces release `apk` (1.0.<run>). Signing secrets `APK_KEYSTORE_B64`, `APK_KEYSTORE_PASSWORD`, `APK_KEY_ALIAS`, `APK_KEY_PASSWORD` (workflow stops without them). Android code compiles only in CI (no SDK in the sandbox): check the run.
- CI cleanup: `.github/scripts/cleanup.sh` job in both workflows (> 48 h runs, artifacts, caches; release and site kept).

## Build and test

```bash
npm install
npm run build                       # fetch-exiftool (git) + build.mjs → dist/Photos-metadonnees.html (NOMIN=1 node build.mjs: readable names for profiling)
pip install playwright pillow pillow-heif numpy --break-system-packages   # Chrome at /usr/bin/google-chrome; ffmpeg for videos
python3 tests/e2e/make_fixtures.py
HEIC_FIXTURE=tests/fixtures/IMG_0001.heic npm test    # library + Apps Script sandbox, ExifTool round trip, motion
mkdir -p tests/output && cp dist/Photos-metadonnees.html tests/ && (cd tests && python3 -m http.server 8765 &)
for t in t_motionplay t_savebar t_savequeue t_flow t_flow2 t_rename t_batch t_layout t_library t_tagrules t_tagmulti t_tagpick t_video t_motion t_pending t_sections t_faceorient t_suggest t_filters t_grouptags t_extras t_raw t_rules t_savedfilters t_engine t_draw t_simpleedit t_fastscroll t_people t_check t_multivals t_swipe t_autotags t_dups t_caplines t_libstore; do python3 tests/e2e/$t.py; done
python3 tests/e2e/t_facelearn.py    # corrections, refusals, sure proposals, Réanalyser, speed (synthetic faces)
python3 tests/e2e/t_facescan.py     # real detection: auto analysis, store, reload, save, night (needs apk.html, see below)
(cd tests && python3 e2e/t_floatbar.py)  # writes tests/output via relative paths
# online version: index.html + web/* + fixtures on 8766
mkdir -p /tmp/site && cp dist/Photos-metadonnees.html /tmp/site/index.html && cp web/* /tmp/site/ && cp -r tests/fixtures /tmp/site/
(cd /tmp/site && python3 -m http.server 8766 &) && python3 tests/e2e/t_install.py && python3 tests/e2e/t_share.py
# APK page in Chrome with tests/e2e/mock_native.js
node scripts/apk-assets.mjs && cp android/app/src/main/assets/index.html tests/apk.html && cp -r android/app/src/main/assets/parts tests/
for t in t_strip t_hdr t_nightsave t_photocheck t_checksel t_dirwhen t_cutsave t_stopbar t_paths t_filebackup t_libbar t_cams t_today t_diraudit t_groupmenu t_dupjob t_review t_scales t_newtag t_mapsearch t_zoom t_dupnight t_tablet t_select t_apk t_tagaudit t_todo t_links t_abbr t_files t_apk_share t_apk_inplace t_cache t_checknight t_jobs t_native; do python3 tests/e2e/$t.py http://localhost:8765/apk.html; done
python3 tests/kotlin/faces.py       # native faces = the page's, JpegScan.kt = jpegScan() (pip onnx onnxruntime; after run.sh for kotlinc)
tests/kotlin/merge.sh               # DirMerge.kt on real files (after run.sh for kotlinc)
tests/kotlin/run.sh                 # Kotlin reader = ExifTool on rich JPEG/HEIC/PNG/WebP/TIFF/MP4/MOV (/tmp/readfiles.jar)
python3 tests/e2e/t_phone.py http://localhost:8765/apk.html   # phone mode, rows from the Kotlin reader (needs run.sh first)
python3 tests/e2e/t_perf.py http://localhost:8765/apk.html     # tap times, 40,000 photos (all selected too), CPU ×4 (args: count, slowdown, limit ms)
python3 tests/e2e/t_faceperf.py http://localhost:8765/apk.html # Personnes with 26,000 faces, CPU ×2 (args: faces, slowdown; --measure = no limits)
```

- `tests/android/native.py`: real Android (`android-test.yml`, input `background=false` for this one alone, 8 min, on any branch, publishes nothing): native faces, pictures and check = the page's, time per photo of both. To run after any change to the native side.
- `tests/android/hdr.py` (`background=hdr` for this one alone, 6 min): HDR photo drawn under the page, colour mode. To run after any change to `HdrView` or the large view.
- `tests/android/save.py` (same workflow, `background=save` for this one alone, 6 min): notification of a save (permission asked then), app left from its very start.
- `tests/android/dups.py` (`background=dups` for this one alone, 16 min): search of the duplicates, app left, screen off.
- `tests/android/background.py`: same workflow, about 25 min more: analysis with the app left, screen off, page then app ended by the system. To run after any change to `AnalysisService`, `PageView`, `NightFaces`.
- `mock_native.js`: native side with `window.__mockNative`; phone index served when `window.__mockIndex` is set (rows, gone, excl, `hidden`, `extraFolders`), by pages (`more`).
- `t_video.py` needs `TZ=America/New_York`. `t_library.py` starts `mock_apps_script.mjs` (port 8767). `t_faces.py` and
  `t_facescan.py` need photos with faces in `tests/fixtures/faces/` (not committed; face-api's `demo/sample1-6.jpg` from
  raw.githubusercontent.com work for `t_facescan.py`). OSM tiles may be blocked in the sandbox (not needed).
- `tests/e2e/ask.py`: `auto_ask(pg, answer)` answers the page's questions (`dialog.ask`); a test that clicks them itself must not use it.
- Tests share `tests/output/`: two run at once may overwrite each other's files (run a failure again alone).
- Refactoring check: `t_same.py` compares `base.html` (published page) and `new.html` served with `fixtures/` → must print `EQUIVALENT`.
- ExifTool update: change `config.exiftool`, build (checks version), tests, push, run `pages.yml`.

## Limitations

File System Access API needed (Edge/Chrome); no IPTC in HEIC; videos MP4/MOV/M4V/3GP only, held in memory while
written; phone index = files present on the phone (MediaStore), no extended XMP, faces analysed at night (whole night without battery restriction, else ≤ 6 × 9 min; newest first) or on demand; RAW = DNG only; browser on Android gets blank GPS (use the app); library in browser profile unless backed up;
Sheet is rewritten (edit in page); motion photos tested on Samsung/Pixel-like files.

Bundled: ExifTool (Artistic/GPL), zeroperl-ts, libheif-js (LGPL-3.0), Leaflet (BSD-2), face-api (MIT, TF.js Apache-2.0).
Keep their notices when redistributing. Project licence not chosen yet.
