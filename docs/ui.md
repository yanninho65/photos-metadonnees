# Screens, grid, filters, groups, panel

## Screens and bar

- **Paramètres** (`openSettings()`, `#moredlg`, sections of the template folded and searched by `drawSettings()`: they all stay in the page): Bibliothèque (`#btn-lib`, sync dot; an error also shows on `#btn-more`), theme, Téléphone (app), Ordre des
  rubriques (Modifier / Simple), Copie des originaux, Analyse automatique des visages (`pm.faceAuto`, computer), CSV, shortcuts.
- **Outils** (Vue ▸ Outils, `openTools()`, `#toolsdlg`): À traiter, Vérifier, Photos incomplètes, Voyages à nommer, Auteurs et appareils, Doublons, Noms de dossiers, Prochaine charge, Corbeille; counts worked out while it is open (`toolCounts()`, kept for their windows). A new tool = one row there + `goPlace()`.
- **Three screens**: computer: panel always on the right. Touch or ≤ 800 px = `isMobile()` (`mobileMq`): photos on the whole width, `setMobileTab()` opens the panel (`body.m-edit`, `editOpen()`): below 600 px (phone, folded) in place of the photos, from 600 px (`isWide()`: tablet, unfolded, phone sideways) beside them (`--panel-w`: half, 340–450 px), Agrandir on the left, windows as on a computer, mosaic = twice `pm.cols`.
  CSS: one block shared by touch, then one for `isWide()`, then one for the phone alone (`max-width: 599.98px`): put a rule in the right one. Folding, turning: `onScreenChange()` (Android does not restart the page: `configChanges`).
- **Bar** (`#fbar`, hidden in large view; `.bare` = nothing open): Photos (`showGrid()`: back, or top of the list), Rechercher (field chips `#fscopes`: Tout or
  several of `SEARCH_IN`, « Tout » = all of them (values as in `RULE_FIELDS`; not size, dimensions, position: any number would find them; a new field = one entry); `pm.searchIn`; texts got ready while the box is open (`searchWarm()`); everything reads pending values with `cur()`, a waiting rename is found by both names (`bothNames()`) and sorted by the new one (`newNameOf()`); an edited photo no longer found leaves at once, `searchStale()`), Filtrer (count), Regrouper, Vue, Tout
  sélectionner/désélectionner (computer), Paramètres. Labels `.lg` / short `.sh` when `#left` is narrow (`@container left`, ≤ 940 px). Search key on a
  touch keyboard blurs any `input[type=search]`. **Keyboard on a touch screen** (`touchMq`; Yann's rule): only a field touched brings it up; a suggestion chosen puts it away (`pick()` in `attachSuggest()`), and after a button use `refocus(el, typing)`, never `el.focus()`.
- Computer: `#actions` stays within the panel's width (430 px; « Modifications » is cut first, « Annuler tout » = icon): never over `#fbar`. Test `t_savebar`.

## Places of the phone (app, default home)

- **Phone (APK only, default home)**: Vue sheet (`#place-chips`, `goPlace()`): **Galerie** (all, default sort **Récentes** + group Mois) /
  **Albums** (`drawAlbums()` on `gridList`, data `albumData()`: one `.card.album` per folder with photos passing the filters, latest photo as cover; search by name or day `dayWords()`; own group day/month/year of the album's date, sort and infos `pm.alb.*`; date = latest photo, or the one chosen (`albumMenu()` → `askAlbumDate()`, `alb.dates` = `pm.alb.dates` `{ folder: YYYY-MM-DD }`, setting: phone's file only; Albums only, the filters keep the dates of the photos; follows renames, moves, merges: `albumDatesFollow()`), `openAlbumGroups()`, `albumCapSec()`; no selection) / **Dossiers** (breadcrumb, sub-folders with counts, check
  boxes → **Afficher** the checked folders together, ⋮ → exclude/include in index); last view remembered
  (`pm.phone.view/album/path/checked`); Back key goes up. Opening an album clears the search, keeps the filters. Dossiers: sub-folder list folds (`.ftoggle`, `pm.phone.fhide`), sorted by name, or with sort Date by the latest photo of each folder (`folderDates()`, `byLast()`; same for folder groups), breadcrumb stays.
  Search/filters/groups apply to the current view. Paramètres ▸ **Téléphone** (`drawPhoneSettings()`): state, **Prochaine charge** (`openNight()`, `#nightdlg`: `#charge-level` = battery level from which it starts, switches, what was done last), what is left to analyse with its button (`PHONE_TODO`, `phoneTodo()`), excluded folders, Mettre à jour, Tout relire.

## Grid, captions, selection

- **Grid** drawn progressively (`GRID_FIRST` cards at once, then `GRID_CHUNK` when the end comes near); sort Nom / Date / Taille ×
  Croissant / Décroissant (`pm.sort`: `name`, `namez`, `date`, `recent`; `byName()`, `sortDesc()`; undated last both ways; desc also reverses month/year groups). Layout grille / mosaïque (`mosaic`: pictures alone, phone 2–6 columns `data-cols`) /
  liste (`<html data-layout>`, `pm.layout`; list = thumbnail left, title/name/date right) and size S/M/L
  (`data-thumbs`, `pm.thumbs`, also the list thumbnail width). Fast scroll handle on the right (`#fastscroll`): by row
  (card or group header, `L.rows`, `data-row`) when ≥ 40 rows (`fsByRows()`), else by scroll ratio (albums, few folded groups); bubble = group · month /
  first letter / size, or album name; shown from 2 screens, 1.25 when grouped (folded groups included). Back-to-top arrow (`#totop`, centred over the bar and what floats there, or first of the photo buttons, hidden while dragging the handle) for any list scrolled down (grid, sheets,
  panel; put inside the open dialog).
- **Captions** under the photos: `CAPTIONS`, `captions()`, chosen in Vue ▸ Infos sous les photos (`pm.caps`); empty values take no line. Date = `fmtShort()` (`25/12/26 11:30`), time zone = caption `zone`. **Lignes sous les photos** Auto / 1–6 (`#caplines-seg`, `pm.capLines`, `limitLines()`): most lines in all, Auto = every value in full, no limit (`.cap.full`); number = filled while there is text, values beyond left out, spare lines to the longest texts (`--n`).
- **File size** `it.size` (bytes; `statOf`, read, phone row), `fmtSize()`; type `typeOf()` (Photo, Photo animée, Vidéo), format `formatOf()`.
- **Selection** (click, Ctrl, Shift, Ctrl+A, check box): every panel section edits the whole selection.
- **One photo selected**: ← → and dragging the picture (panel, large view) go to the previous / next one (no arrows on touch screens), also in the phone's edit view (`stepTo()`): scroll kept, picture and info line never shorter than those of the photo left (`floor` in `renderPanel()`), so that nothing moves.

## Filters and groups

- **Filters**: rules (field + condition + value, all/any, counts, values proposed), "Afficher seulement" with value (« Avec des modifications » = `has.wait`, `WAITS`: all / to be saved / next charge; a photo saved or undone leaves at once, `updateSaveButton()`; test `t_waitfilter`)
  (rating, type, period, day / month / year each optional (« Le 15 janvier »; « Ce jour-là » = `has.today`, day and month of today, `followToday()`), keywords/people, brands, cameras (of the chosen brands), folders (tree `folderSection()`: touch = with sub-folders `A/B/*`, again = alone `A/B`, again = off; `inFolders()`), around a place 1–100 km), "sans" (missing value chips with counts).
  Saved filters (**Mes filtres**, library + backup). An edit refreshes the filtered/grouped grid at once
  (`afterEdit` → `refreshFacet()`; edited photos stay selected); photos changed otherwise (re-read) stay until **Actualiser (n)**. Sheet sections fold
  by title + Tout replier/déplier (`foldableSections()`, `pm.filterFold`).
- **Groups** by keyword, person, place fields, time zone, author, rating, day (`dayLabel()`), month, year, camera, brand (`brandOf()`, names in `BRANDS`), type, format, folder; sticky headers,
  select/fold a group, fold all in the header; by folder or keyword: « Chemin complet » switch in Vue (also Personnes by folder, and the caption Dossier; Doublons, details and tooltips keep the whole path); a photo appears in each of its groups. Menu of a group (`groupMenu(kind, g)`, `GROUP_EDIT`; also persons in Identifiées):
  folder → `folderMenu()` (a browser cannot: entries disabled); keyword, person, author, place fields → Renommer, Déplacer (keywords), Retirer, for the photos of the group or all of them (library follows: `moveTags()`, `renamePerson()`, `renameAuthor()`, `renamePlace()`, shared with Bibliothèque), as pending edits; none for the other groupings. Folded groups follow (`refold()`). Keyword grouping:
  **Mots-clés à regrouper** tree (any level, search, counts), one per level, `groupTagSection(at)`, `rootsAt(at)`: groups (`gk`) =
  `facet.tagRoots`, `pm.groupTags`, `pm.groupTreeOpen`; groups inside (`gs`) = `facet.subRoots`, `pm.groupSubTags`, `pm.groupSubTreeOpen`: only keywords in the chosen branches, labelled from the branch down (branch name kept when
  several), parent dropped when a deeper keyword of the same photo matches, a chosen branch's own keyword counts only
  if it has no sub-keywords; last group « Sans mot-clé dans … ». In the button's title and saved filters (`tags`, `subTags`).

## Panel

- **Panel sections** (foldable, remembered, orange dot when pending; Tout replier/déplier): Date, Fuseau horaire,
  Titre et légende (+ stars), Auteur (+ copyright, "© année + auteur"), Mots-clés, Localisation, Renommer, Personnes,
  Photo animée. Order of panel sections and simple-view rows set in Paramètres ▸ **Ordre des rubriques** (per device).
- **Date**: set date/time, time only, day only, shift; date from file name (IMG_/PXL_/Screenshot_/WhatsApp/ms stamp) or
  file modified date; camera clock sync (2 photos from 2 cameras).
- **Time zone**: IANA (DST per photo date) or fixed offset; keep local time or keep instant; proposal from GPS per photo;
  labels "Paris (France) — UTC+1 en hiver, UTC+2 en été"; live "Résultat" line.

## Large view and other views

- **Views**: large photo (Enter/double-click, Vue ▸ Grande photo, arrows, swipe), folder map (M or Vue ▸ Carte; select zone, place photos by drag), **Détail** = raw
  metadata (I; tabs per group, search, `-n`), **Simple** (V; click a row → edit window with that row's section,
  for that photo only).
- **Large view layout** (`renderViewer()`): header hidden (`body.big`, back only while `#btn-stop` is shown), `.vbar` = name + « x / y », `.vinfo` = infos chosen (`openViewInfo()`, `viewInfo()` / `setViewInfo()`: library `autotags.infos` = `{on, rows: [{k, t: title, br: new line}]}`, so online and in the phone's file), stage, `.vfoot` (`viewerFoot()`, kept between two draws): `strip` (`.vstrip`, only thumbnails in sight exist; tap, slide or wheel → `viewerGo(it)`) + `.vacts` (Vignettes, Simple, Détail, Ajouter une personne, motion photos only (`.mo`): Lecture, Extraire, Supprimer / Garder le mouvement; Infos; shrink to fit one line on a phone). `footRoom()` = room left for `#actions` / `#reviewbar`. Test `t_strip`.
- **Other**: copy (all data) / paste (asks which fields, and which levels of the place; Ctrl+Shift+C/V), shortcuts (? list), CSV export, renaming pattern
  (`[AAAA] [AA] [MM] [JJ] [hh] [mm] [ss] [n] [nom] [titre] [auteur] [appareil]`, counter no zero-padding; `[auteur]` = initials, `[appareil]` = short name typed by the user, never guessed (Yann's wish; `camerasToName()` counts those missing), both set in « Abréviations » `openAbbr()`: `autotags['abr|…']`, an author's may be the camera; separators only from the user's pattern, one left at the end without a value is dropped), pending-changes list (undo per
  line/file/kind), **Copie des originaux** (`_originaux/`, off by default), theme, installable PWA,
  share target. App: photo received → arrow `#btn-back` in the header (`leaveShared()`: all the photos of the phone); Back key = the other app.

## In `src/app.js`

| Section | Key names | Notes |
|---|---|---|
| DOM | `h()` (`list` → `attachSuggest()`), `$`, `$$`, `toast()`, `openSheet({cls,id,onClose,backdrop,calm})`, `sheetHead()`, `actionSheet()`, `pad()`, `plural()` | every bottom sheet via `openSheet` |
| Grid | `gridList` (`makeList(#grid)`, see `bricks.md`), `cardOf(id)`, `gridAnchor`, `makeThumb`, `videoFrame`, `viewMemo()`, `filteredItems()`/`computeFiltered()` (on `sortedScope()`: scope sorted by `sortList()`, kept for the last 6 places (`sortedMemos`), order reused while same photos + same sort keys; `scopeSig()`; `NAME_ORDER`, `PLAIN_ORDER`, `dateKey()` = date or `it.fileDate`), `visibleItems()`, `renderGrid` (`listGroups` on `gridList`), `fillCard`, `refreshCards()`, `onCardClick`, `syncSelection`, `showPhotos()`, `renderPickbar()` | a photo may have several cards → `$$('.card[data-id=…]')`; cards not drawn yet are not in the DOM; `gridList.order`, `data-pos`, `state.anchorPos`; `state.pick`; grid card queries scoped to `#grid` |
| Filters/groups | `SEARCH_IN`, `searchText()`, `renderSearchIn()`, `facet` (`missing`, `any`, `has`, `rules`, `group`, `keep`, `sig`, `folded`), `MISSING`, `GROUPS`, `RULE_FIELDS`, `RULE_KINDS`, `RULE_NOVALUE`, `ruleTest()` (`fold()`), `matchesRules()`, `rulesSection()`, `facetMatch()`, `setFacet()`, `facetStale()`, `refreshFacet()`, `renderFacetbar()`, `foldAllButton()`, `openFilters()` (numbers: `filterStats()`, one pass, kept until `dataVer` moves), `foldableSections()`, `setupToTop()`, `openGroups()` (`groupSheetBody`), `updateFloatbar()`, `fbLabel()`, fast scroll `fsUpdate(L)`/`fsDragTo(L)`/`setupFastScroll(L)`, `setSearchOpen()`, `toggleSelectAll()`, `selectGroup()`, `keywordsOf()` (no `Personnes/`), `peopleOf()`, `rootName()` | new filter/group/rule field = one entry in `MISSING`/`GROUPS`/`RULE_FIELDS`. Saved filters: `facetSnapshot()`, `facetSummary()`, `saveFilter()`, `applySavedFilter()`, `savedFilterOf()`, `libFilters()`; `sync.old` = script without `filters`. Keyword branches: `tagGroupKeys()`, `tagBranches()`, `groupRootsSig()` (in `viewMemo` and `groupKeysOf` keys), `groupTagSection()`, `noneLabel()` (`none` may be a function) |
| Views/phone | `setView('grid'\|'big')`, `renderViewer()`, `fitViewer()`, `viewerStep()`, `isMobile()`, `isWide()` (same limits in CSS), `setMobileTab()`, `updateTabs()` | `body.big`, `body.m-edit`, `body.dirty`, `body.mapv`; `.d-only`; `#moredlg` |
| Look | `ICONS`, `icon()`, `fillIcons()`, `applyTheme()` (`pm.theme`), `applyThumbs()` (`pm.thumbs`, `pm.layout`), `openViewSheet()` (`#viewdlg`, `viewSheetBody`) | |
| Zone section | `zoneInfo()`, `zoneLabel()`, `zoneOptions()` (built once, copied), `zoneSelect(z)` (only the chosen zone until pointerdown/focus/keydown or idle, then full list; GPS optgroup kept), `loadGpsZones()`, `gpsZoneOf()`, `zoneResult()`, `sectionZone()` | `.tzsugg` button text must not contain "Appliquer le fuseau" (tests) |
| Date helpers | `dateFromName()`, `dateSourceBlock()`, `camOf()`, `cameraSyncBlock()` | |
| Speed | `dataVer`, `touch(it)`, `viewMemos`, `searchFolded()` (`it.sf`), `groupKeysOf()` (`it.gk` = [context id, keys, sig, v]; loops over photos wrap in `withGroupCtx()`), `monthLabel()`, `facetStale()` (`staleMemo`, `facet.sigMemo/sigV`), `panelStale`/`panelHidden()`, `peopleRootV` | see README, Data model |
| Panel | `renderPanel()`, `buildSection(title, items)`, `common()`, `afterEdit()`, `section()`, `setSectionOpen()`, `SECTION_FIELDS`, `sectionTools()`, `sectionDate/Zone/Text/Author/Tags/Place/Rename/People/PeopleMulti/Motion`, `ratingRow()`, `openTagPicker()`, `mediaEl()`, `countText()`; order `ORDER_DEFAULTS`, `userOrder(kind)`, `setUserOrder()`, `openOrder()` (`#orderdlg`, `pm.order.panel`/`pm.order.simple`) | sections get the whole selection and must accept `it.meta === null`; `h3.shead` title is a direct text node (tests use `h3:text-is()`); new section = entry in `SECTION_FIELDS` + case in `buildSection()`; inside sections use `editHost()` (not `#panel`) for DOM lookups |
| Raw | `rawOf()` (`rawCache`), `openRaw()`, `rawStep()`, `renderRaw()`, `renderRawBody()` (`#rawdlg`, `pm.rawTab`) | |
| Simple | `openSimple()`, `simpleRows()`, `SIMPLE_ROWS`, `SIMPLE_EDIT`, `simpleEditOf()`, `renderSimple()` (`#simpledlg`); edit window `editUi`, `openRowEdit(it or items, title)`, `renderRowEdit()` (`#editdlg`), `editHost()`, `dropMap()` | while `#editdlg` is open `renderPanel()` refreshes it instead (panel rebuilt on close); map markers follow `mapItems` |
| Copy/paste | `clip`, `CLIP_FIELDS`, `CLIP_PLACE`, `copyMeta()`, `pasteMeta()` (`#pastedlg`, `pm.pasteFields`, `pm.pastePlaceOff` = levels left out) | place: one chip per level (quartier included, only under the same city); all levels with a city = whole place replaced, else the others stay; keywords of a level left out (`placeTagLevels()`) are neither pasted nor taken off. Test `t_pasteplace` |
| CSV/keys | `exportCsv()`, `SHORTCUTS`, `onShortcut()`, `setRating()`, `gridStep()`, `openShortcuts()` | shortcuts only when no dialog/field focused |
