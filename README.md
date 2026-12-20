# Photos — métadonnées

A photo and video metadata editor that is **one HTML file**. Open it in Microsoft Edge or Google Chrome,
point it at a folder, edit dates, time zones, keywords, titles, captions, authors, copyright, locations
and the people in your photos (and the same fields, faces excepted, in MP4/MOV videos) — one photo at a time or a whole selection at once — then press **Save**: the files are rewritten in place, in the same
metadata fields that [digiKam](https://www.digikam.org/) uses.

Nothing is installed and no photo ever leaves the computer: the page carries its own copy of
[ExifTool](https://exiftool.org/) compiled to WebAssembly, a HEIC decoder and a face detector. Only the map tiles,
the address search (the typed text) and the optional online backup of the library use the Internet.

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
| Folder | Open a local folder; the **Sous-dossiers** switch next to the folder name (remembered) includes the sub-folders and reads the open folder again at once (asks first when edits are pending). Thumbnails. |
| Floating bar | A floating bar over the thumbnails (computer and phone, hidden in the large view and when no folder is open): **Rechercher** opens a search field in the bar (name, title, author, keyword, place; ✕ or Escape clears and closes it), **Filtrer** (with the number of active criteria), **Regrouper** (shows the current grouping; the sheet also holds **Trier par** Nom / Date, remembered), **Tout sélectionner** / **Tout désélectionner** (the photos shown). On a phone it sits above the floating Save group. |
| Filters and groups | **Filtrer** (floating bar) has **Règles**: one line per rule, *field* + *condition* + *value* (the values met in the folder are proposed), each with the number of photos that meet it; **Toutes les règles** or **Au moins une**. Fields: camera, keywords, people, author, title, caption, copyright, place, city, region, country, GPS position, date, time zone, rating, type (photo, motion photo, video), file name, folder. Conditions: *contient*, *ne contient pas*, *est*, *n'est pas*, *est vide*, *n'est pas vide*; for keywords, people and authors *contient* / *ne contient pas* look inside each one, *a* / *n'a pas* match the value or its sub-keywords, *aucun* / *au moins un*; dates *après le*, *avant le*, *le*; rating *au moins*, *au plus*, *égale à*. Case and accents are ignored (e.g. camera contains « S26 » and keywords do not contain « téléphone »). It also has **Afficher seulement les photos…** with a value: minimum rating, shooting period, keywords or people (all of them; a parent keyword includes its children, a bare word matches any level or a person), camera, around a place (search by name, or around the selected photo; 1, 5, 25 or 100 km). It also shows only the photos **without** a value: people, keywords (people excluded), place, city, region, country (each place field on its own), GPS, date, time zone, title, caption, author, rating; each chip shows how many photos of the folder lack it. Several criteria: all of them, or **au moins un**. **Regrouper** (floating bar) by keyword, person, place, city, region, country, time zone, author, rating, month, year, camera or folder: the grid gets a header per group (the title wraps on several lines when long, never cut with "…"; photo count, **Sélectionner** to select the group, Ctrl to add it; touch the title to fold it), photos without a value last ("Sans …"); a photo with several keywords/people/authors appears in each of its groups. A bar above the grid sums up the filters (touch it to change them, ✕ to remove them). Grouping by folder labels the top-level photos with the open folder's name. **Mes filtres** (top of the sheet): **Enregistrer ce filtre** keeps every current criterion (rules included) and the grouping under a name; touching a saved filter applies it again (touching it again clears it); they are listed, applied, renamed and deleted in **Bibliothèque ▸ Filtres** and backed up online with the library. Edited photos stay where they are until **Actualiser** (shown with the number of photos that no longer match), so filling the missing value of a selection does not make it vanish. The grouping is remembered. |
| Videos | MP4, MOV, M4V and 3GP are listed with the photos: thumbnail taken from the video, ▶ badge with the duration, playable in the panel and the large view. Date, time zone, title, caption, author, copyright, keywords, place, GPS and renaming work as for photos (faces do not). |
| Folder map | **Carte** (bottom bar, M key; **Plus ▸ Carte du dossier** on a phone) shows the photos of the folder (search, filters and groups apply) on a map in place of the thumbnails; touch a point to select its photo (Ctrl to add). **Sélectionner une zone**: draw a rectangle to select the photos inside it (Ctrl to add). Photos without a position are listed in a strip under the map: drag one onto the map (the whole selection goes if it belongs to it), or select photos and use **Placer la sélection**, then touch the map. Positions are pending edits. |
| Large view | **Grande photo** (toolbar), **Agrandir** (panel) or double-click a thumbnail: the selected photo is shown large in place of the thumbnails, the edit panel stays on the right. Arrows / ← → browse the folder (or only the selection when several photos are selected), swipe on a phone; face regions can be drawn on the large photo; **← Vignettes** or Escape goes back. |
| Look | Samsung One UI-inspired: large title, rounded cards, filled fields, pill buttons, switches, icons. A bottom bar with big icon buttons holds the actions (computer: Ouvrir, Grande photo, Carte, Bibliothèque, Réglages, Annuler tout, Enregistrer). **Thème** (Réglages): automatic (follows the system), light or dark. **Taille des vignettes** (Réglages): small, medium or large thumbnails (on a phone 3, 2 or 1 column); file names wrap on two lines under each thumbnail (four with large thumbnails). |
| Phone | Responsive layout below 800 px: two thumbnails per row by default (one or three with **Taille des vignettes**), the bottom bar becomes the navigation: **Photos**, **Modifier (n)**, **Bibliothèque**, **Plus** (open a folder, large photo, folder map, settings, theme); **Enregistrer** / **Annuler tout** float above it when edits are pending. Tapping a photo opens its edit panel, the round check box adds it to the selection without leaving the grid. |
| Edit panel | Every section (Date, Fuseau horaire, Titre et légende, Auteur, Mots-clés, Localisation, Renommer, Personnes, Photo animée) folds by touching its title (chevron; Enter/Space with the keyboard). **Tout replier** / **Tout déplier** above the sections. Folded sections stay folded for the next photos and after a reload; a folded section with unsaved changes shows an orange dot. |
| Selection | Click, Ctrl+click, Shift+click, Ctrl+A, **Tout sélectionner** / **Tout désélectionner** in the floating bar, or the round check box on each thumbnail (adds/removes without Ctrl). Every section of the panel works on the whole selection ("Modification groupée"). |
| Date & time | Set the same date and time on a selection, or only the time (each photo keeps its day), or only the day (each photo keeps its time); shift a selection by days/hours/minutes/seconds. **Dater d'après une autre source**: the date written in the file name (`IMG_20231225_143022`, `PXL_…`, `Screenshot_2023-12-25-14-30-22`, `IMG-20231225-WA0001` from WhatsApp: day only, time taken from the file's modified date when it is the same day, else 12:00; a 13-digit millisecond time stamp), or the file's modified date; by default only on photos without a date. **Recaler l'heure d'un appareil** (two photos selected, from two cameras, taken at the same moment): choose which one has the right time; every photo of the folder from the other camera is shifted by the difference (optionally given the reference's time zone). |
| Time zone | **Proposed from GPS and date:** when the selected photos have a GPS position, the section starts with the zone of that place (nearest city of ExifTool's database) and the offset each photo gets on its own date, e.g. "1 photo en UTC+2 (heure d'été), 1 en UTC+1 (heure d'hiver)"; one button applies to each photo the zone of its own place (local time kept), and that zone is also preselected at the top of the list. Every zone is labelled with its place, winter and summer offsets and French name ("Paris (France) — UTC+1 en hiver, UTC+2 en été"), grouped by continent; the current offset is shown with frequent zones that use it at the photo's date; a live "Résultat" line shows what applying the chosen zone will give. Pick an IANA zone (DST-aware for each photo's date) or a fixed offset. Either keep the displayed local time and only record the zone, or keep the same instant and recompute the local time. Can propose the zone of the photo's GPS position. A video that only holds UTC dates (Android) is shown in the computer's time zone, with a note in the panel. |
| Title & caption | Single or batch editing; mixed values are shown as such and only overwritten if you type. |
| Author & copyright | One or several authors (separated by `;`), suggestions from the folder and the last author used; copyright text, or "© année + auteur" filled per photo from its shooting year; clear buttons. |
| Rating | 1 to 5 stars under the caption (touch the current rating again, or **Effacer**, to remove it), on one photo or a whole selection. |
| Keywords | Hierarchical keywords (`Lieux/France/Paris`), add/remove on a whole selection, partial keywords shown with their count, autocomplete from the folder. **Choisir dans la liste…** (L key) opens every known keyword (library, folder, selection) as a tree with check boxes: ticked when every selected photo has it, mixed (with `1/3`) when some have it; search (opens folded branches), ▸ / ▾ per level, **Tout déplier** / **Tout replier** (folding remembered; the selection's keywords are unfolded); a search that matches no keyword offers **Créer « … »** (Enter). Ticks are only staged ("2 à ajouter · 1 à retirer") until **Appliquer**; **Annuler** drops them, closing otherwise asks. |
| Location | **Position d'après les photos voisines** (a proposal, nothing changes before the button): a photo without a position is offered the one of the photo of the folder taken closest in time, within a chosen gap (10 min to 24 h, remembered; instants compared when both photos have a time zone, local times otherwise), with its place names if it has none. GPS coordinates (map zoomed to street level on the photo's position, or framing all the photos of the selection, paste from Google Maps, search by address or place name online, or offline city search), altitude, place names (sub-location, city, region, country, country code), reverse geocoding from GPS. |
| People | Draw face regions, name them, automatic face detection, name suggestions learned from faces already named (including faces named in digiKam). Naming a face adds the `Personnes/<Name>` keyword, as digiKam does. **Visages inconnus** (People section, or **Réglages ▸ Visages inconnus**): analyses the photos of the folder once, groups the faces that have no name by likeness (with the name they look like, if any), shows each group as small face pictures; touch a face to leave it out, type a name, **Nommer**: every face of the group gets its region and person keyword (pending edits). **Ignorer ce groupe**, **Voir les photos**. |
| Raw metadata | **Brut** (top of the panel, one photo selected), **Métadonnées brutes** (large view bar) or the I key: every tag of the file as ExifTool lists it, read only, to check what is really written. One tab per ExifTool group the file holds (EXIF, IPTC, XMP first, then MakerNotes, QuickTime, Composite, File, ICC_Profile…; no empty tab) plus **Tout**, each with its count; choosing a tab leaves the tab strip where it is; inside a tab one card per sub-group (IFD0, ExifIFD, GPS, XMP-dc, XMP-digiKam…), each line the tag description, its name when it differs, and the value (the numerical value beside it when it differs, e.g. GPS). The search box looks in tag names, descriptions and values of every tab at once ("date" finds the date tags, "chat" the keywords holding it), matches highlighted; only the tabs with matches stay (plus the open one). **Valeurs numériques** shows values unconverted (`exiftool -n`); **Copier** copies the lines shown. ‹ › or ← → go to the previous / next photo (the selection follows). Values are those of the file on disk: a note says when edits are pending. |
| Copy and paste | **Copier** (top of the panel, one photo selected; Ctrl+Shift+C) keeps that photo's values; **Coller** (Ctrl+Shift+V) on a selection opens the list of fields (date, time zone, title, caption, rating, authors, copyright, keywords, person keywords, GPS, place names) with their values, the ticked ones are pasted; keywords are added, or replace the existing ones with the switch. The fields ticked last time are remembered. |
| Keyboard | 1–5 rating, 0 no rating, ← → previous / next photo (thumbnails and large view), Enter large view, Escape back, K keyword field, L keyword picker, R adds again the last keyword added, M map, I raw metadata, Ctrl+Shift+C / V copy / paste, Ctrl+A, Ctrl+S, ? the list (also **Réglages ▸ Raccourcis clavier**). Not while typing in a field. |
| CSV export | **Réglages ▸ Exporter en CSV**: one line per shown photo (or per selected photo when several are selected): folder, file, date, time zone, title, caption, rating, authors, copyright, keywords, people, GPS, place names, camera, size, duration, motion photo, unsaved. `;`-separated UTF-8 with BOM (opens directly in Excel); pending edits included. |
| Renaming | Free pattern with your own text and tokens `[AAAA] [AA] [MM] [JJ] [hh] [mm] [ss] [n] [nom] [titre]`; counter `[n]` with a chosen start value, step 1, no leading zeros; collision-safe. |
| Share from the gallery | On Android, once the online page is installed from Chrome, **Photos méta** appears in the Share menu of the Gallery (or any app sharing images). The shared photos open in the editor; **Enregistrer** writes the edited versions into a folder you choose once (button **Copies dans : …**, remembered); a file of the same name there can be replaced (pick the original folder, e.g. `DCIM/Camera`, to update the originals) or kept alongside (`_1`). Without folder access the edited photos are downloaded. **Android app:** a photo of the phone shared from the Gallery (or opened with *Open with*) is saved **over its original**, where it is: Android asks once per save ("Autoriser"), no folder to choose (the **Copies dans** button is hidden); a rename renames it in its folder, **Copie des originaux** copies it first to `_originaux/` next to it. Only a file that is not on the phone (cloud, converted copy) still goes to the copies folder. |
| App | The online page can be installed as an application (own window, Start menu / desktop icon, works offline): **Installer l'application** button in the header, or the install icon in the Edge/Chrome address bar. |
| Library | **Bibliothèque** (bottom bar) opens above the bottom bar, which stays visible, on large tiles, one per list. It keeps, across folders: every keyword met or added, the learned faces, the authors, rename templates and place templates. Keywords are shown as a collapsible tree (▸ / ▾, expand/collapse all, search) with, for each one, the number of photos of the open folder that carry it; **Dans le dossier ouvert** shows only those, including keywords that are on the photos but not in the library. Touching the count, or **Voir les photos** in the ⋮ menu, shows just those photos and selects them (a bar above the grid clears the filter); the same exists for people and authors. Every keyword (⋮ menu) can be renamed (its sub-keywords follow), moved under another one (button or drag and drop), given a sub-keyword, ungrouped (its children move up a level) or deleted; renames and deletions can also be applied to the photos of the open folder (as pending edits). After each rename, move, ungroup or deletion, **Enregistrer ce changement ?**: a saved change is proposed later on any photo that still carries the old keyword (see *Saved keyword changes*); the saved changes are listed under the keyword tree (**Changements enregistrés**, *Oublier* to drop one). People, authors and templates can be renamed, edited and deleted the same way. |
| Saved keyword changes | When photos are read (folder opened, photos shared), those that still carry a keyword renamed, moved, ungrouped or deleted in the library with a saved change trigger **Anciens mots-clés**: one line per change ("Renommer « Animaux » en « Faune »", "Supprimer « Brouillon »") with the number of photos, examples (`Animaux/Chat → Faune/Chat`), *Voir* and *Oublier*. **Appliquer** adds the checked changes as pending edits (nothing is written before **Enregistrer**); **Pas maintenant** does not ask again for that folder. Adding an old keyword again (typed or chosen) forgets its saved change. Saved changes are backed up online with the library. |
| Templates | **Renommer**: *Enregistrer ce modèle* keeps the pattern and the counter start; *Mes modèles* brings it back. **Localisation**: *Enregistrer comme modèle* keeps the place names (and the GPS position if filled); choosing it in *Mes lieux* applies it at once to the selection. |
| Online backup | The library can be backed up to a Google Sheet of your own through a small Google Apps Script web app (set-up steps and the script, key included, in **Bibliothèque ▸ Sauvegarde en ligne**). Sync is automatic (on change, on start, when coming back to the page); several computers/phones merge their changes. *Copier le lien pour un autre appareil* gives a link that sets up another device. The sheet shows keywords as a tree (one column per level), people, authors, templates and saved filters. Photos are never sent. A script deployed before saved filters existed drops them (they stay on the device): **Sauvegarde en ligne** then asks to paste the new script and deploy a new version of the same deployment (the URL does not change). |
| Motion photos | Samsung (JPEG, HEIC) and Google Pixel motion photos carry a **◉ Animée** badge. The **Photo animée** section (shown when the selection holds some) has **Supprimer le mouvement**: on saving, the embedded video is removed and only the still photo remains (smaller file, all metadata kept); **Garder le mouvement** cancels it. Works on a whole selection. |
| Simple view | **Vue simple** (panel, large view, key **V**): the editable data of a photo on one screen, without tabs: file (and its new name), folder, date and time, time zone, camera, type, rating, title, caption, author, copyright, keywords, people, place, city, region, country, GPS position. Values include the pending edits, marked ●; ← → go to the previous / next photo (within the selection when several are selected); copy as text. |
| Pending changes | **Modifications (n)** (bottom bar, list icon on a phone; also **Voir le détail** in the panel) lists every unsaved change, **par photo** or **par type de modification**, as "before → after" (keywords as `+ added` / `− removed`, one line each). Each line can be undone (↶) on its own; a whole file, or a whole kind of change (e.g. one keyword added to 40 photos, or the title of all of them), in one click. Touching a file name shows that photo. **Enregistrer** and **Tout annuler** are also in the list. |
| Saving | All edits stay pending (marked on the thumbnails) until **Enregistrer** / Ctrl+S. **Copie des originaux** (off by default) copies the originals to `_originaux/` first. |

## Using it

**Online:** https://yanninho65.github.io/photos-metadonnees/ (published by the GitHub Actions workflow
`pages.yml`, run on request only: Actions ▸ *Build and publish to GitHub Pages* ▸ *Run workflow*, or
`gh workflow run pages.yml`; a push alone publishes nothing, so a README-only change starts no build). Running it also starts the Android app build (`android.yml`), so the APK is rebuilt with the same page. The page is static: photos are read and written on your own computer, nothing is
uploaded. To use it offline, either install it as an application (**Installer l'application** in the
header, or the install icon in the address bar; in Edge also menu ▸ Apps ▸ Install this site as an app),
or save it with the browser menu (Save page as…) and open the file.

1. Open the online page, or download `Photos-metadonnees.html` (from `dist/` after a build).
2. Open it in **Edge or Chrome** (the layout adapts to a phone; writing files there depends on the
   browser supporting folder access). Firefox and Safari lack the File System Access API
   needed to write files in place.
3. Click **Ouvrir un dossier**, allow editing when the browser asks.
4. Select photos (click, Ctrl+click, Shift+click, Ctrl+A, **Tout sélectionner**, or the round check box on a thumbnail), edit in
   the right-hand panel; with several photos selected, every change applies to all of them.
5. Click **Enregistrer** (or Ctrl+S).

**From the phone's gallery (Android):** open the online page in **Chrome**, menu ⋮ ▸ *Add to home
screen* ▸ *Install*. **Photos méta** then appears in the Share menu. Select photos in the Gallery,
Share ▸ Photos méta, edit, **Enregistrer**; the first time, choose the folder that receives the edited
photos. If the app was installed before this feature, uninstall it and install it again so Android
picks up the share target. Samsung Gallery can convert HEIC to JPEG and strip the location when
sharing: check its sharing options if those matter.

The first folder takes a few seconds while ExifTool starts. Face detection loads its models on
first use (a few more seconds) and is much faster on a computer with a GPU.

## What is written where

Keywords, title, caption and rating follow the [Metadata Working Group](https://en.wikipedia.org/wiki/Metadata_Working_Group)
guidelines (the same value in every EXIF / IPTC / XMP field that carries it, so that any program reads it),
with the keyword hierarchy kept for digiKam and Lightroom. digiKam must be set up the same way
(Settings ▸ Metadata ▸ Advanced: `TagsList`, `hierarchicalSubject` with `|`, `dc:subject` and IPTC `Keywords`
without the tag path; title `dc:title` + `ObjectName`; caption `dc:description` + `ImageDescription` + IPTC `Caption`;
rating `xmp:Rating` + `MicrosoftPhoto:Rating` + EXIF `Rating` / `RatingPercent`).

| Edit | Tags written |
|---|---|
| Keywords | `XMP-digiKam:TagsList` (path, `/`) · `XMP-lr:HierarchicalSubject` (path, `\|`) · `XMP-dc:Subject` and `IPTC:Keywords` (last level only, e.g. `Paris`; IPTC on JPEG/TIFF, 64 chars). Emptied: `XMP-microsoft:LastKeywordXMP`, `LastKeywordIPTC`, `EXIF:XPKeywords`, `XMP-acdsee:Categories`, `XMP-mediapro:CatalogSets` |
| Title | `XMP-dc:Title` · `IPTC:ObjectName` (JPEG/TIFF, 64 chars). Emptied: `EXIF:XPTitle` (read first by Windows Explorer), `XMP-acdsee:Caption` |
| Caption | `XMP-dc:Description` · `EXIF:ImageDescription` · `IPTC:Caption-Abstract` (JPEG/TIFF). `EXIF:UserComment`, `XPComment`, `XMP-exif:UserComment`, `XMP-tiff:ImageDescription`, `XMP-acdsee:Notes` are emptied only when they hold the previous caption (`meta.descCopies`); otherwise (camera data, another comment) they are left alone |
| Rating | `XMP-xmp:Rating` (1-5) · `XMP-microsoft:RatingPercent` and `EXIF:RatingPercent` (1, 25, 50, 75, 99) · `EXIF:Rating`; 0 stars clears them all. No colour label |
| Author | `XMP-dc:Creator` (one entry per author) · `EXIF:Artist`, `EXIF:XPAuthor` (Windows Explorer), `XMP-tiff:Artist` (authors joined with `; `) · `IPTC:By-line` (one per author, 32 chars, JPEG/TIFF) |
| Copyright | `XMP-dc:Rights` · `EXIF:Copyright` · `IPTC:CopyrightNotice` (128 chars, JPEG/TIFF) |
| Date | `EXIF:DateTimeOriginal`, `CreateDate`, `ModifyDate` · `XMP-exif:DateTimeOriginal`, `DateTimeDigitized` · `XMP-photoshop:DateCreated` · `XMP-tiff:DateTime` · `XMP-xmp:CreateDate`, `ModifyDate`, `MetadataDate` · `IPTC:DateCreated/TimeCreated`, `DigitalCreationDate/Time` (JPEG/TIFF) |
| Time zone | `EXIF:OffsetTimeOriginal`, `OffsetTimeDigitized`, `OffsetTime`, and the offset appended to every XMP and IPTC date/time above |
| GPS | `GPS:GPSLatitude/Ref`, `GPSLongitude/Ref`, `GPSAltitude/Ref`, `GPSMapDatum` · `XMP-exif:GPSLatitude`, `GPSLongitude`, `GPSAltitude/Ref` |
| Place names | `XMP-iptcCore:Location`, `CountryCode` · `XMP-photoshop:City`, `State`, `Country` · IPTC `Sub-location`, `City`, `Province-State`, `Country-PrimaryLocationName`, `Country-PrimaryLocationCode` (3 letters) |
| Motion removed | `XMP-GCamera:MotionPhoto`, `MotionPhotoVersion`, `MotionPhotoPresentationTimestampUs`, `MicroVideo*` emptied · `XMP-GContainer:ContainerDirectory` emptied (rewritten without the video item when other items, e.g. an HDR gain map, exist) · HEIC: `QuickTime:MotionPhotoVideo` (`mpvd` box) deleted · video bytes cut by `src/motion.js` (see below) |
| People | `XMP-mwg-rs:RegionInfo` (MWG regions, type Face, normalized, plus `AppliedToDimensions`) · `XMP-MP:RegionInfoMP` (Microsoft Photo regions) · keyword `Personnes/<Name>` in all keyword fields |
| Any IPTC write (JPEG/TIFF) | `IPTC:CodedCharacterSet` = UTF8 · `Photoshop:IPTCDigest` = `new` (recomputed, created when missing, gone when the IPTC is emptied) · when the date and zone were not edited but are known: `IPTC:DateCreated/TimeCreated`, `DigitalCreationDate/Time` rewritten from them |

**IPTC digest and IPTC time.** Adobe programs and MWG readers compare `Photoshop:IPTCDigest` with the IPTC
block: a stale digest means "IPTC edited by a program unaware of XMP", and they then prefer IPTC to XMP.
So every write that touches IPTC recomputes it. In the same write, the IPTC date and time are set again from the
photo's date and zone: older programs (Microsoft Pro Photo Tools) left `TimeCreated` at `+00:00` while EXIF and
XMP said `+01:00`, and with a stale digest Adobe would read the photo an hour late. Only when the zone is known
(no IPTC time is written without one).

**Videos (MP4, MOV, M4V, 3GP)** have no EXIF or IPTC. They get the XMP tags above (stored by ExifTool
inside the video; digiKam 8 reads them there and writes the same way when its ExifTool backend is enabled),
plus the QuickTime fields read by phones, Windows and Google Photos:

| Edit | Tags written in videos |
|---|---|
| Date | `QuickTime:CreateDate`, `ModifyDate`, `TrackCreateDate`, `TrackModifyDate`, `MediaCreateDate`, `MediaModifyDate` (every track) in **UTC** · `Keys:CreationDate` (local time + offset, as iPhones write it) · the XMP dates of the photo table, with the offset |
| Time zone | the offset in `Keys:CreationDate` and the XMP dates; the UTC values are recomputed from it (no offset recorded: this computer's zone) |
| Keywords, place | the XMP tags of the photo table |
| Title · Caption · Rating | XMP as for photos · `ItemList:Title` · `ItemList:Comment` |
| Author · Copyright | `XMP-dc:Creator`, `XMP-tiff:Artist` · `ItemList:Artist` · `XMP-dc:Rights` · `ItemList:Copyright` |
| GPS | `UserData:GPSCoordinates` (Android `©xyz`) · `Keys:GPSCoordinates` (Apple) · `XMP-exif:GPSLatitude/Longitude/Altitude` |

Reading a photo's time zone: EXIF `OffsetTimeOriginal`, `OffsetTime`, `OffsetTimeDigitized`, then the offset of
the date found, then the first XMP date with an offset (`XMP-exif:DateTimeOriginal`, `XMP-photoshop:DateCreated`,
`XMP-xmp:CreateDate`, then `XMP-exif:DateTimeDigitized`, the only one where Microsoft Pro Photo Tools wrote it).

Reading a video's date: XMP dates first, then `Keys:CreationDate`, then `QuickTime:CreateDate` (UTC, shown in
the computer's time zone, `meta.utcOnly`).

Reading GPS: `GPS:` (EXIF) first, then `XMP-exif:`, then (videos) `Keys:`, `UserData:`, `ItemList:GPSCoordinates`.
An empty value or the point 0,0 counts as no position and the next source is tried: Samsung phones leave empty
placeholder GPS tags (ExifTool gives `""`, which `Number()` turns into 0), and without this the page showed
0, 0 and proposed the time zone of the Gulf of Guinea. Blank GPS tags set `meta.gpsBlank`: the Localisation section then shows a
warning. On Android this is what the system leaves when it hides a photo's position from an app that has no
media-location permission (the browser): the Gallery may still show the place, but the file the page receives
has none, and saving would replace the original without it, so `saveAll()` asks for confirmation first
(`IS_ANDROID`).

Reading follows digiKam's order (keywords from `TagsList`, then `HierarchicalSubject`, `LastKeywordXMP`,
`dc:Subject`, IPTC, `XPKeywords`; title from `dc:Title`, then `ObjectName`, `XPTitle`; caption from `dc:Description`,
then `ImageDescription`, IPTC; rating from `xmp:Rating`, then EXIF `Rating`, then the percentages; authors from `dc:Creator`, then `Artist`, `By-line`, `tiff:Artist`, `XPAuthor`). Only the groups you actually changed are rewritten.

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
WebAssembly). `zeroperl.wasm` embeds an older Image::ExifTool (13.42), so the build takes the official
ExifTool distribution instead: the version is pinned in `package.json` (`"config": { "exiftool": "13.68" }`),
`scripts/fetch-exiftool.mjs` clones that tag of [github.com/exiftool/exiftool](https://github.com/exiftool/exiftool)
into `.cache/`, strips the documentation after `__END__`, and writes the `exiftool` script
(`.cache/exiftool_script.js`) and the library (`.pm`/`.pl` modules and `Geolocation.dat`, without the `Lang/`
translations) packed and gzipped (`.cache/exiftool_lib.gz`, about 4.4 MB). The page carries the library as base64
(`#exiftool-lib`); at start-up `etcore.init()` unpacks it under `/lib`, which the `exiftool` script puts first in
`@INC`, so the embedded copy is never used. The two `$SIG{INT}` / `$SIG{CONT}` lines of the script are commented out
(WASI has no signals; they printed "No such signal" on every run). The runtime is driven directly (`src/etcore.mjs`) to:
- read metadata for several files in one ExifTool run (the Perl start-up dominates the cost);
- pass every argument through an argfile (`-@`), with `#[CSTR]` lines for values containing
  line breaks, so any character is safe;
- treat warnings as warnings (the package wrapper fails on any stderr output);
- keep memory flat over a long session: the interpreter runs with `PERL_DESTRUCT_LEVEL=2` (full clean-up at
  each `reset()`; without it every run left about 13 MB behind, and past 2 GB WebAssembly pointers reach
  JavaScript as negative numbers, so every save failed with "offset is out of bounds"). As a safety net,
  `run()` recreates the interpreter when its memory passes 768 MB, 384 MB on a phone (`recycleIfLarge()`, limit given
  by the worker to `init()`); `memoryBytes()` is checked by `tests/exiftool.test.mjs` (40 writes in a row stay below
  160 MB);
- survive a WebAssembly trap ("memory access out of bounds", seen on a phone saving 228 HEIC after reading about
  1,000 files: once trapped, the interpreter failed every later file): `run()` recognizes it (`isTrap()`), recreates the
  interpreter and runs once more (`trapRecoveries`, `breakForTest()` for the unit test). If a call still fails that way,
  the page's `etCall()` (reads and writes; `etWrite()`) terminates the ExifTool worker, starts a new one (`restartEt()`,
  `startEt()`, `ENGINE_BROKEN`) and tries again (`tests/e2e/t_engine.py`);
- use ExifTool's built-in geolocation database (`-listgeo`, `-api geolocation=…`) for offline
  city search, reverse geocoding and time-zone lookup;
- read and write large files (videos) in reasonable time. `scripts/zeroperl-patch.mjs`, an esbuild plugin
  used by `build.mjs`, replaces two WASI functions of zeroperl-ts in the bundle (the build fails if their
  code is not found after a zeroperl-ts update; Node tests use the unpatched module, and written files are
  byte-identical either way):
  - `fd_read`: the original is async and reads a `Blob` with one `slice().arrayBuffer()` per call; Perl
    reads 8 KB at a time, so a 100 MB video meant 12,000 asynchronous reads and Asyncify unwinds (minutes
    on a phone). The patch reads ahead into a block cached on the file node (`node.__c`, 64 KB doubling
    to 16 MB while reading stays in order) and answers from it synchronously; only a miss returns a promise.
  - `fd_write`: the original reallocates and copies the whole file on every write that extends it
    (quadratic: a 300 MB video never finished). The patch grows the output in a buffer reserved once
    from the input size (`globalThis.__etOutHint`, set by `src/etcore.mjs`), else ×1.5. The output buffer
    is handed to the page without a copy.

  A 300 MB video is written in about 3 s by Node, a few seconds in Chrome on a computer.

**Reading before saving.** A `File` from `getFile()` is a snapshot: reading it throws `NotReadableError` ("state had
changed") if the file changed on disk in between, as happens with a photo the phone's camera or gallery is still
finishing. `snapshotOf(it)` reads the contents into memory (files up to 200 MB; larger ones are passed as is) and retries
with a fresh `getFile()` up to three times; `saveAll()` and `saveShared()` use it, so the backup copy and ExifTool see the
same bytes. Shared photos are copied into memory when taken from the share cache (`takeSharedFiles()`), since the cache
entry is deleted right after.

**Web Workers.** ExifTool and the HEIC decoder each run in a worker created from an inline blob,
so the interface stays responsive; Perl calls are serialized in the worker.

**HEIC previews.** Chromium cannot display HEIC, so `libheif-js` decodes previews in a worker
(OffscreenCanvas → JPEG). If the file has an EXIF thumbnail it is used for the grid instead,
which is much faster.

**Video previews.** `videoFrame()` loads the video in a hidden `<video>`, seeks to a third of it (at
most 1 s) and draws that frame on a canvas (JPEG thumbnail). The panel and the large view show a
`<video controls>` on an object URL of the file (`mediaEl()`). Codecs are the browser's: H.264 always,
HEVC only where the computer has the decoder; otherwise no thumbnail, but the metadata can be edited.

**Time zones.** Offsets are computed with `Intl.DateTimeFormat` for the photo's own local date,
so a July photo in `Europe/Paris` gets `+02:00` and a December one `+01:00`. Only the offset is stored (EXIF has
no field for the zone name). Zone labels (`zoneLabel()`) take the offsets of 15 January and 15 July (smaller =
winter/standard, larger = summer) and the French `longGeneric` name from `Intl`. The zone of a GPS position comes
from the worker's `geoZones` call: ExifTool's city database is loaded once (`-listgeo`) and the nearest city is
found in JavaScript for all points at once (positions rounded to 0.01°, cached in `gpsZoneCache`).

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

**Installable app (online version only).** `web/` holds a web app manifest, the icons and a service
worker; the Pages workflow copies them next to `index.html`. `setupInstall()` adds the manifest link and
registers the service worker only over http(s), so a copy opened from a file is unaffected. The service
worker answers same-origin requests network first and falls back to its cache, so a newly published
version is used as soon as it is online and the last one keeps working offline. The install button
appears when the browser fires `beforeinstallprompt` (Edge/Chrome, not in private windows, not once
installed). Icons are drawn by `scripts/make-icons.py`.

**Share target (online version only).** `web/manifest.webmanifest` declares a `share_target`
(POST, multipart, field `photos`, action `./partage`). `web/sw.js` answers that POST: it stores each
file in the `photos-meta-shared` cache (name and date in `x-name` / `x-modified` headers) and redirects
(303) to `./?partage`. On boot, `receiveShare()` sees the parameter, `takeSharedFiles()` empties the
cache and `loadShared()` builds items that hold a `File` (`item.file`) instead of folder handles;
`state.shared` is then true. `fileOf(item)` returns the file in both cases. `saveAll()` hands shared
items to `saveShared()`: no backup copy (the originals are not touched), the edited file is written
to `state.dest`, a folder chosen with `showDirectoryPicker` and kept in IndexedDB (`photos-meta` / `kv`
/ `dest`) so later shares reuse it after a permission prompt; without the File System Access API the
files are downloaded. `ensureDest()` runs first in the click handler because the permission prompt and
the picker need the user's gesture.

**Library and online backup.** `src/library.js` defines the library: collections `tags`, `faces`,
`authors`, `renames`, `places`, `filters`, each a map from a key (keyword path, person, author, template or filter name) to
`{ t, …data }` or a deletion marker `{ t, del: 1 }`; `t` is the time of the last change. `libMerge()` keeps
the newest entry per key and unites the face descriptors of a person alive on both sides, so merging is
order-independent and nothing is lost between devices. The page keeps it in `localStorage` (`pm.lib`).
The backend is a Google Apps Script web app (`apps-script/Code.gs`, deployed by the user from a Google
Sheet, "Execute as me", "Anyone"): the build inlines `src/library.js` into it (`export` removed) and puts
the result in `<script id="apps-script">`, from which the page copies it with its key (`pm.syncKey`,
random) filled in. The page POSTs `{ key, action: 'sync', lib }` as `text/plain` (no CORS preflight,
which Apps Script cannot answer); the script merges under a lock, stores the JSON in 40,000-character
cells of a hidden "Données" sheet, rewrites the readable sheets only when something changed, and
returns the merged library, which the page merges again. Keywords found while reading a folder are
added without reviving ones the user deleted; keywords typed or chosen revive them.

**Saved keyword changes.** `rewriteTags(f, what, rule)` ends with `askSaveTagRule(rule)` (an `actionSheet`). A saved change
lives in the deletion marker of the old keyword: `tags[old] = { t, del: 1, rule: { to, kids } }`, with `to` the new path
or `null` (removed) and `kids` where its sub-keywords go (a path, `''` = first level, `null` = removed with it): rename/move
`{ to: new, kids: new }`, delete `{ to: null, kids: null }`, ungroup `{ to: null, kids: parent }`. Being an ordinary entry,
it is merged and backed up as is (an Apps Script deployed earlier keeps the extra field, no redeployment needed), and
`libPut` with revive (the keyword added again) replaces it, which forgets the change; `addKnownTag(t, true)` also forgets
changes saved on t's parents. `ruleFor(t)` finds the closest change at t or above, `ruleTarget(t, only)` follows chained
changes (A → B, then B → C). At the end of `readAllMeta(items)` (not after saving: `{ propose: false }`),
`proposeTagRules(items)` opens `#rulesdlg`; `applyTagRules()` sets the new keyword lists with `setEdit`. Changes the user
put off are kept in `state.rulesSkipped` (cleared when a folder or shared photos are loaded). Keywords read from a file
that a saved change covers are not added to the library.

**Motion photos.** Read: `XMP-GCamera:MotionPhoto` / `MicroVideo`, `XMP-GContainer:ContainerDirectory` (item
`Semantic=MotionPhoto`) and `Samsung:EmbeddedVideoType` (`MotionPhoto_Data`) → `meta.motion`, `meta.motionDir`. Removing is
the pending edit `motion: false`; `saveAll()` / `saveShared()` then call the worker with `stripMotion: true`, and
`src/motion.js` edits the bytes before ExifTool runs (ExifTool cannot delete one item of a JPEG trailer):
- JPEG: the primary image ends at its EOI (`jpegEnd`). The video is either inside the Samsung trailer block `0x0a30`
  "MotionPhoto_Data" (SEF: blocks, then `SEFH` index with each block's negative offset and size, its length, `SEFT`),
  or appended after the image (Google), with the Samsung block then holding only `mpv2` + offset + size. The video bytes
  and every `MotionPhoto_*` block (`0x0a30` Data, `0x0a31` Version, `0x0a33` AutoPlay, a second short video) are cut and
  the SEF index is rebuilt for the remaining blocks (e.g. `Image_UTC_Data`), so the rest of the Samsung trailer is kept. Samsung "Sound & shot" files (`QDIOBS` trailer) are refused.
- HEIC: ExifTool deletes the `mpvd` box; `stripMotionHeicSef()` only drops the `MotionPhoto_*` entries of a Samsung `sefd` box
  when that box ends the file (resizing it then shifts nothing).
- EXIF (GPS included) is not touched: `tests/motion.test.mjs` checks that the position survives. A position lost
  on a phone comes from Android hiding it in the copy the browser receives (see `meta.gpsBlank`).

**Map.** Leaflet is embedded; only the OpenStreetMap tiles need Internet. Without it, the map is
hidden and coordinates can still be typed, pasted or found with the offline city search.

**Address search.** The Localisation search box (and the "around a place" filter) runs two searches at once through `searchPlaces()`: `geocodeOnline()` (addresses, buildings,
monuments) and the worker's offline `geoSearch` (cities of ExifTool's database, > 2000 inhabitants). `geocodeOnline()`
asks [Nominatim](https://nominatim.org/release-docs/latest/api/Search/) (`format=jsonv2&addressdetails=1&limit=6&accept-language=fr`,
8 s timeout) and falls back to [Photon](https://photon.komoot.io/) (also OpenStreetMap data) if Nominatim fails; both allow
browser requests (CORS). Only on Enter / **Chercher**, so Nominatim's one-request-per-second policy is respected.
`placeResult()` normalises both answers: `sublocation` = place name + "number street" (e.g. "Musée du Louvre, 99 Rue de
Rivoli"), else the district; `city` from city/town/village; `state`; `country`; `countryCode` upper-cased. Choosing a
result fills every place field (clearing ones the result lacks), zooms the map (18 for an address), and preselects the
time zone of the nearest city (`geoZones`). Offline, or when both services fail, only cities are listed, with a note.

## Working on the code

This section is meant to be enough to start a change (by a person or an AI assistant) without
reading all of `src/app.js` first. Keep it up to date when the structure changes.

### Code map (`src/app.js`, sections in file order)

| Section | Main functions | What it does |
|---|---|---|
| Workers | `WorkerClient`, `startEngines()` | Starts the ExifTool and HEIC workers; `et.call({ type: 'read' \| 'write' \| 'geoReverse' \| … })`. |
| Constants | `EXTS`, `VIDEO_EXTS`, `isVideo(it)`, `IPTC_EXTS`, `LOCAL_ZONE`, `FAVORITE_ZONES`, `RENAME_*` | Supported file types (videos included), IPTC-capable types, the computer's time zone, UI presets. |
| State | `state`, `FIELDS`, `cur()`, `setEdit()`, `isDirty()`, `sel()` | See "Data model" below. |
| Metadata parsing | `parseMeta(o)`, `parseFaces(o)` | ExifTool JSON (`-G1 -n -struct`) → `item.meta`. GPS: `gnum()` turns an empty value into NaN (never 0) and `gok()` rejects 0,0, so the next source is used. Videos are recognised by `File:FileType` (`meta.video`); they also get `meta.duration` and, when only the UTC QuickTime date exists, `meta.utcOnly`. |
| Writing | `buildArgs(item)` | `item.edits` → ExifTool arguments: one `-Group:Tag=value` per line, one line per list value, empty value clears. Only edited field groups are written; any IPTC write adds `IPTCDigest=new` and the IPTC date/time from the known date and zone. For a video (`isVideo(item)`) no EXIF/IPTC/faces: XMP + QuickTime/Keys/ItemList/UserData (see "What is written where"). |
| Dates and time zones | `dtParts`, `partsToMs`, `msToDt`, `zoneOffsetForLocal`, `zoneOffsetAtInstant` | Dates are `YYYY:MM:DD hh:mm:ss` strings, offsets `±hh:mm`; millisecond values are the wall-clock time treated as UTC. |
| Renaming | `renderPattern`, `plannedNames` | Tokens → new names, collision-safe. |
| DOM helpers | `h(tag, attrs, ...kids)`, `$`, `$$`, `toast()`, `openSheet()`, `sheetHead()`, `pad()`, `plural()` | `h()` builds elements; `on…` attributes become listeners. `openSheet({ cls, id, onClose, backdrop })` creates every bottom-sheet dialog (`dialog.sheet`, removed when closed, closed by a click on the backdrop unless `backdrop: false`); the caller fills it and calls `showModal()`. `sheetHead(title, sub)` is its header. `pad(n, l = 2)` zero-pads, `plural(n, 'photo')` gives "1 photo" / "3 photos". |
| Opening a folder | `openFolder`, `loadFolder`, `resetItems()`, `addItem()`, `readAllMeta`, `onRecursiveChange()` | `resetItems()` / `addItem()` are shared with `loadShared()`; `resetItems()` bumps `loadGen`, so a `readAllMeta()` still running for the previous load stops. `#opt-recursive` (header switch `#subdirs`, hidden for shared photos) is kept in `pm.recursive`; changing it calls `loadFolder(state.root)` again. Scans the folder, reads metadata in batches of up to 24 files and 64 MB per ExifTool run (Perl's start-up dominates a small file; the size cap keeps a phone's memory safe, so a video goes alone), fills `state.knownTags` and `state.knownAuthors` (autocomplete). |
| Thumbnails, Grid | `makeThumb`, `videoFrame`, `fmtDuration`, `filteredItems()`, `visibleItems()`, `renderGrid`, `fillCard`, `onCardClick`, `syncSelection`, `showPhotos()`, `renderPickbar()` | Grid cards and selection (including the `.chk` check box). `filteredItems()` applies the search box, `state.pick` and the filters, then the sort; `visibleItems()` is the same list in display order (grouped: order of first appearance), each photo once (select all, large view arrows). `state.pick` (`{ label, ids }`, set by `showPhotos()` from the library) limits the grid to some photos; `#pickbar` shows it with a button to clear it. A photo can have several cards (grouping), so cards are found with `$$('.card[data-id=…]')`; `gridOrder` lists the cards in display order and each card has `data-pos`, used with `state.anchorPos` for Shift+click ranges. |
| Filters and groups | `facet`, `MISSING`, `matchesMissing()`, `facet.has` / `matchesHas()` / `hasCount()` / `hasFilterSection()` (with a value: `{ minRating, from, to, tags, words, camera, near: { lat, lon, label, km } }`; `words` [{ q, not }] only comes from filters saved before the rules and is turned into rules by `savedFilterOf()`). Rules: `facet.rules = { any, list: [{ f, op, v }] }`, `RULE_FIELDS` (label, kind, `get(it)`; a new field only needs an entry), `RULE_KINDS` (conditions per kind: text, list, date, num, enum, bool), `RULE_NOVALUE`, `ruleActive()` (a rule needing a value and without one is ignored), `ruleTest()` (`fold()` drops case and accents), `matchesRules()`, `ruleCount()`, `filterRuleText()`, `ruleSuggestions()`, `rulesSection()` (`#facet-rules`). `facetFiltering()` and `clearFacet()` cover missing values, values and rules, `facetMatch()`, `GROUPS`, `groupKeysOf()`, `gridGroups()`, `setFacet()`, `facetStale()`, `refreshFacet()`, `renderFacetbar()`, `openFilters()` / `renderFilters()` (no grouping there), `openGroups()` (`#groupdlg`: `#facet-group` chips and `#sort-seg`, sort in `pm.sort`), `updateFloatbar()` / `setSearchOpen()` / `toggleSelectAll()` (`#fbar`: `#fsearch` with the `#filter` input, `#btn-search`, `#btn-filter`, `#btn-group`, `#btn-all`; refreshed by `updateFilterButton()` and `syncSelection()`), `selectGroup()`, `syncGroupHeads()`, `keywordsOf()`, `peopleOf()` | `facet.missing` (keys of `MISSING`, each with a `test(it)` that is true when the value is missing), `facet.any`, `facet.group` (key of `GROUPS`, saved in `pm.group`). `facet.keep`: ids that matched once; they stay shown after an edit until `refreshFacet()`. `facet.sig`: each photo's group keys when the grid was drawn; `facetStale()` compares both with the current values for the **Actualiser (n)** button of `#facetbar`. `GROUPS[k].keys(it)` returns `[{ key, label, sort? }]` (numbers sort numerically); a new filter or grouping only needs an entry in `MISSING` or `GROUPS`. Group headers are `.ghead` elements spanning the grid row (sticky); folded groups in `facet.folded`. `setFacet()` drops from the selection the photos it hides. `keywordsOf()` excludes `Personnes/…`; `peopleOf()` merges named faces and person keywords. Folder groups: `rootName()`. Saved filters: `facetSnapshot()` (`{ missing, any, has, group }`), `facetSummary(f)` (also used for the current filters), `saveFilter()` → `libPut('filters', name, { f, s })` (`s`: summary, shown in the library and the Google sheet), `applySavedFilter()`, `savedFiltersSection()` (`#facet-saved`), `libFilters()`. `sync.old`: the script's answer has no `filters` collection (deployed before it), shown in `syncStatusText()` and `#sync-old`. |
| Large view, phone layout | `setView('grid' \| 'big')`, `renderViewer()`, `queueViewer()`, `fitViewer()`, `viewerStep()`, `isMobile()`, `setMobileTab()`, `updateTabs()` | `state.view` + `body.big` show `#viewer` instead of `#grid`; `renderPanel()` queues a viewer re-render, so every edit refreshes both. The viewer image is sized in JS to fit `.stage` (ResizeObserver) so the face layer matches it. Phone (`max-width: 800px`, same value in CSS and `mobileMq`): `body.m-edit` shows the panel, otherwise the left side; `#mtabs` (the bottom bar) switches. Bottom bar buttons marked `.d-only` show on a computer only, `.m-only` on a phone only; `#moredlg` is the Plus / Réglages sheet (`data-act` buttons); `body.dirty` shows the floating save group on a phone. |
| Icons, theme, thumbnail size | `ICONS`, `icon(name)`, `fillIcons()`, `applyTheme()`, `applyThumbs()` | Inline SVG icons (`<i data-ic="…">` in the template is replaced at boot); theme in `pm.theme` (`auto` / `light` / `dark` → `<html data-theme>`); thumbnail size in `pm.thumbs` (`s` / `m` / `l` → `<html data-thumbs>`; the CSS sets `--tmin` on a computer, the column count on a phone). |
| Time zone section | `ZONE_NAMES`, `zoneInfo()`, `zoneLabel()`, `seasonOf()`, `fmtOff()`, `zoneOptions()`, `loadGpsZones()`, `gpsZoneOf()`, `zoneResult()`, `sectionZone()` | Labels (place, winter/summer offsets), the GPS proposal block `.tzsugg` (filled asynchronously; its button must not contain "Appliquer le fuseau", which tests click), the "Résultat" preview `.tzprev`. `zoneResult(it, zone, convert, srcZone)` is the single computation used by the preview and by **Appliquer le fuseau**. `zoneOptions()` builds the ~600 options once and returns a copy (the panel is redrawn after every edit). |
| Date sources, camera clock | `dateFromName()`, `localDt()`, `dateSourceBlock()`, `camOf()`, `cameraSyncBlock()`, `fmtDelta()` | Blocks at the end of `sectionDate()`. `dateFromName(name)` → `{ date, dayOnly, offset? }`. `cameraSyncBlock()` only appears with exactly two selected photos with dates and different `meta.camera`. |
| GPS from neighbours | `timeOf()`, `timeGap()`, `gpsNeighbors(items, maxMin)`, `gpsNeighborBlock()` | Proposal block `.gpssugg` at the top of Localisation; gap in `pm.gpsGap` (minutes). |
| Pending changes | `FIELD_LABELS`, `pendingOf(it, plan)`, `undoChange(it, ch)`, `showVal()`, `openPending()`, `renderPending()`, `pendingTotal()` | `pendingOf` turns `item.edits` (+ `item.rename`) into displayable changes, one per keyword added/removed. `undoChange` reverts one (a keyword list equal, as a set, to the original drops the edit). The dialog `#pendlg` re-renders from `updateSaveButton()` while open. |
| Edit panel | `renderPanel()`, `common()`, `afterEdit()`, `section()`, `section…()`, `mediaEl()`, `sectionTools()` | `section(title, ...kids)` builds a card: `<section data-title>` with an `h3.shead` (the title is a direct text node of the `h3`, which `h3:text-is()` in tests relies on; dot `.sdot` and chevron in `span.send`) and the content in `div.sbody`. Folding: `collapsed` (Set of titles, `pm.collapsed`), `setSectionOpen()` toggles the class `closed` in place without re-rendering (and calls `map.invalidateSize()` when Localisation opens); `SECTION_FIELDS` maps a title to its `FIELDS` for the pending dot (`sectionPending()`). A new section only needs an entry there. `sectionTools()` / `updateSectionTools()`: Tout replier / Tout déplier. One `section…(items)` function per panel block, always given the whole selection: `sectionDate`, `sectionZone`, `sectionText` (title, caption and `ratingRow()` stars), `sectionAuthor`, `sectionTags` (keyword picker `openTagPicker(items)`, `#tagpickdlg`: tree from `allKnownTags()` + the selection's keywords, per-keyword count `has`, staged ticks `want` (true add / false remove) applied by `apply()` with `setEdit`; check boxes updated in place by `show()`, tree redrawn only on search / fold; folding in `pm.pickOpen`), `sectionPlace`, `sectionRename`, `sectionPeople` / `sectionPeopleMulti` (photos of the selection only; hidden for videos). `mediaEl(it, url)` gives an `<img>` or a `<video controls>`; the viewer and `fitViewer()` handle both. `countText()` gives the "n photos · n vidéos" status. |
| People | `faceLayer`, `setFaces`, `withFaceApi()`, `findFaces()`, `detectFacesFor`, `learnFromFolder` | Face regions, face-api.js, name library in `localStorage`. `withFaceApi(fn)` loads the models and runs one analysis at a time (status line, error toast); `findFaces(fa, it)` is the detection shared by `detectFacesFor()` and `scanFacesFor()`. `faceLayer()` returns nothing for a video and `detectFacesFor()` skips videos. |
| Library, online backup | `lib()`, `libPut()`, `libDel()`, `libChanged()`, `syncNow()`, `scheduleSync()`, `setupSync()`, `openLibrary(tab)`, `renderLibrary()`, `libHome()`, `libTags()` … `libSync()`, `actionSheet()`, `tagUsage()`, `rewriteTags()`, `relocateTag()`, `tagRule()`, `ruleFor()`, `ruleTarget()`, `saveTagRule()`, `forgetTagRule()`, `proposeTagRules()` | See "Library and online backup" above. `libPut(kind, key, data, revive)` / `libDel(kind, key)` are the only writers; they save (debounced) and schedule a sync. `addKnownTag(t, explicit)` / `addKnownAuthor()` feed it; `allKnownTags()` gives autocomplete. `rewriteTags(f)` renames/moves/removes keywords in the library and, if confirmed, in the open folder. `refreshLibrary()` re-renders the window unless the user is typing in it. `libTab` is `'home'` (tiles, `LIB_SECTIONS`) or a list. The library is a non-modal `<dialog>` placed above the bottom bar (`--bar-real`, measured by a ResizeObserver) with a `#libscrim` behind it on a computer, so the bar stays usable; `closeLibrary()` is called by the other bar buttons and Escape. `actionSheet(title, sub, actions, { cancel })` shows a menu of large buttons (bottom sheet on a phone); its actions run after it closes. `tagUsage()` maps every keyword path (and parent level) to the photos of the open folder carrying it. Place templates: `applyPlaceTemplate()`. |
| Motion photos | `sectionMotion(moving, total)`; `buildArgs()` (`e.motion === false`); `src/motion.js` (`stripMotionJpeg`, `stripMotionHeicSef`) | Badge `.vid.motion` on cards; section shown above « Personnes » when the selection holds motion photos. |
| Raw metadata | `rawOf(it)` (cache `rawCache`, key id + size + modified), `openRaw(it)`, `loadRaw()`, `rawStep(d)`, `renderRaw()` / `renderRawBody()` (`#rawdlg`), `rawUi`; `src/raw.js` (`RAW_ARGS`, `rawRows()`, `rawTabs()`) | The worker's `readRaw` runs `-json -a -G0:1 -l -m` on one file; `rawRows()` turns each `Group0:Group1:Tag` → `{ desc, val, num }` into `{ g0, g1, tag, desc, val, num }` (real file name and modified date restored, in-memory file-system tags dropped, binary data in French); `rawTabs()` orders the tabs of the groups present (EXIF, IPTC, XMP first, ExifTool last); `rawTabsOf()` keeps, while searching, the tabs with matches and the open one. `renderRawBody()` restores the tab strip's `scrollLeft` after redrawing it. `renderRaw()` draws the header and tools once per photo, `renderRawBody()` the tabs and list (so typing in the search keeps the focus). Tab in `pm.rawTab`; a search switches to **Tout**. Buttons `data-k=raw` in `.secttools` and `.vbar`. |
| Simple view | `openSimple(it)`, `simpleList()`, `simpleStep(d)`, `simpleRows(it)`, `renderSimple()` (`#simpledlg`, sheet `raw simple`), `simpleUi` | Rows from `cur()` (pending edits included; ● when the field is in `it.edits`); the type comes from `RULE_FIELDS.type`. With one photo selected the selection follows the arrows (`gridStep` / `viewerStep`); with several, the arrows browse the selection without changing it. Buttons `data-k=simple` in `.secttools` (which wraps) and `.vbar`; key V. |
| Copy / paste | `clip`, `CLIP_FIELDS`, `copyMeta()`, `pasteMeta()` (`#pastedlg`) | `clip.v.tags` holds the keywords without people, `clip.v.people` the person keywords; ticked fields in `pm.pasteFields`. Buttons `data-k=copy` / `paste` in `.secttools`. |
| Unknown faces | `scanFacesFor()`, `unknownFaceGroups()`, `nameFaceGroup()`, `openUnknownFaces()` / `renderUnknownFaces()` (`#facesdlg`), `faceIgnored` | Analysis stores `it.faceScan` (`{ x, y, w, h, desc, thumb }`, stored rectangles, 96 px JPEG data URL) and `it.faceScanned`; faces overlapping a named face are learned, not listed. Grouping: greedy on centroids (distance < 0.5) then each face to its nearest centroid. Naming writes `faces` (+ person keyword) through `setFaces()`; nothing is pending before that. |
| Folder map | `renderFolderMap()`, `refreshFolderMap()`, `queueFolderMap()`, `setMapMode('' \| 'zone' \| 'place')`, `placeItems()`; `fmap` | `state.view === 'map'` + `body.mapv` show `#mapview` (`.mvbar`, `#fmap`, `.mvstrip`) in place of the grid. Refreshed after `afterEdit()`, `syncSelection()` and every grid render (`renderFacetbar()`). Zone drawing uses pointer events in the capture phase with Leaflet dragging off; strip thumbnails drag with the `text/x-photo` type. |
| CSV, shortcuts | `exportCsv()`, `SHORTCUTS`, `onShortcut(e)`, `setRating()`, `gridStep()`, `focusKeywords()`, `openTagPicker()` (L), `openShortcuts()` (`#keysdlg`), `lastTags` | `onShortcut` is called by the document `keydown` handler when no dialog is open and no field has the focus. |
| Shared photos | `receiveShare`, `takeSharedFiles`, `loadShared`, `fileOf`, `snapshotOf`, `ensureDest`, `chooseDest`, `saveShared`, `inPlaceOf`, `saveInPlace` | Share target: photos received from the service worker, destination folder (IndexedDB), saving the edited copies. |
| Saving | `saveAll()`, `saveShared()`, `saveStatus()`, `savedItem()`, `endSave()`, `clearEdits()` | Backup to `_originaux/`, `et.call({ type: 'write' })`, rename, then re-read the saved files (shared photos: `saveShared()`). Both end with `endSave()` (read back, redraw, report); `clearEdits(it)` drops every pending edit of a photo (also used by the undo buttons). |
| Boot | `boot()`, `setupInstall()`, `window.__photoMeta` | Event wiring; manifest + service worker + install button (online only); `__photoMeta` exposes internals to the end-to-end tests. |

Other files: `src/library.js` holds the library merge rules (shared with the Apps Script);
`apps-script/Code.gs` the backend; `web/` holds what only the online version needs (manifest, icons, `sw.js`; bump `CACHE`
in `sw.js` if the cached file list changes); `src/worker-et.js` holds `READ_TAGS`, the tags read from every file (a tag missing from
that list never reaches `parseMeta`); `src/template.html` holds the page skeleton and all the CSS (colours are CSS variables defined with
`light-dark()`, so every new rule should use them, e.g. `var(--surface)`, `var(--surface2)`, `var(--accent)`, `var(--tonal)`).

Map (`initMap()`, `refreshMapMarkers()`): one photo → `setView(…, MAP_ZOOM)` (16, street level); several → `fitBounds` with `maxZoom: MAP_ZOOM`. A `ResizeObserver` (`mapRO`) re-measures the map and zooms again each time its box gets a new non-zero size (folded section opened, phone tab, layout), unless the user touched the map (`mapTouched`, pointerdown/wheel). `__photoMeta.map()` returns the Leaflet map for tests.

### Data model

- One `item` per file: `{ id, name, ext, fileHandle, dirHandle, meta, edits, rename, … }`; a shared photo has
  `file` (a `File`) and no handles. Always read the contents with `fileOf(item)`.
- `item.meta` holds the values read from the file; `item.edits` the pending changes, keyed by the field
  names in `FIELDS`: `date`, `offset`, `title`, `desc`, `rating` (0-5), `author` (array), `rights`, `tags` (array),
  `gps`, `place`, `faces`, `motion` (only ever set to `false`: remove the video).
- Read a value with `cur(item, field)` (pending edit if any, else the file's value); change it with
  `setEdit(item, field, value)` (the edit is dropped when it equals the original); then call
  `afterEdit(items)` to refresh cards, panel and the Save button.
- Batch editing is the default: every `section…` loops over `items`. `common(items, field)` says whether all
  selected photos share a value; if not, the field shows "valeurs différentes" and is only written when
  the user types something.
- `item.bigUrl` is the promise of the large preview URL (cached), `item.bigSrc` the resolved URL once loaded
  (used directly by the panel and the large view to avoid flicker); both are reset after saving.
- Two face layers can be on screen at once (panel preview and large view): `faceLayer(it)` builds one per call,
  and `selectFace()` updates every `.faces` layer.
- Small preferences live in `localStorage` through `lsGet` / `lsSet`, keys prefixed `pm.`; the library in `pm.lib`
  (read it with `lib()`, change it only with `libPut` / `libDel`), the backup settings in `pm.syncUrl`, `pm.syncKey`, `pm.syncAt`.
- ExifTool group names in the JSON (`-G1`): EXIF IFD0 tags come back as `IFD0:…` (e.g. `IFD0:Artist`),
  Exif sub-IFD tags as `ExifIFD:…`; when writing, `EXIF:…` is enough.

### Adding a metadata field (checklist)

1. `src/worker-et.js`: add the tags to `READ_TAGS`.
2. `parseMeta()`: set `m.<field>`, reading the tags in digiKam's order.
3. Add the field name to `FIELDS`.
4. `buildArgs()`: add `if ('<field>' in e) { … }`; put IPTC tags under `if (iptc)` (JPEG/TIFF only).
5. Write a `section<Name>(items)` function and add it in `renderPanel()`.
6. README: "Features" and "What is written where" tables.
7. Tests: extend `tests/exiftool.test.mjs` (round trip) and add or extend an end-to-end script.

### Conventions

- Interface text in French; code, comments, README and commit messages in English.
- One code per behaviour: a new bottom sheet uses `openSheet()` / `sheetHead()`, a new place search `searchPlaces()`, a new map
  `addTiles()`, a new face analysis `withFaceApi()` / `findFaces()`; reuse `pad()`, `plural()`, `HEIF_EXTS`, `XMP_DATES`, `structEsc()`.
- Grid cards are refreshed with `refreshCards(items)` (one pass over the cards); `fillCard()` computes `plannedNames()` only for a
  photo being renamed.
- The page stays one self-contained file: new libraries are bundled by `build.mjs`, never loaded from a CDN.
- Buttons of the bottom bar have an icon and a `<span>` label: change the label with `$('span:not(.ic)', button)`,
  never `textContent` on the button. Hover styles go inside `@media (hover: hover)` (they stick on touch screens).
- In end-to-end scripts, find panel sections by their title, e.g.
  `#panel section:has(h3:text-is("Fuseau horaire"))`, never by position (sections are added over time).
- `#grid` must keep `grid-auto-rows: max-content`: without it Chrome shrinks the rows to the grid's height (cards have
  `overflow: hidden`, hence no minimum height) and, with many photos, every card becomes a thin strip. `t_layout.py` checks it.
- `datetime-local` inputs with seconds: set them with
  `page.eval_on_selector(sel, "e => { e.value = '2026-12-01T08:15:00'; }")`; Playwright's `fill` rejects them.

### Development environment from scratch (Linux, e.g. a cloud sandbox)

```bash
npm install
pip install playwright pillow pillow-heif numpy   # (--break-system-packages if needed)    # scripts expect Chrome at /usr/bin/google-chrome; ffmpeg for the video fixtures
python3 tests/e2e/make_fixtures.py
npm run build && HEIC_FIXTURE=tests/fixtures/IMG_0001.heic npm test
mkdir -p tests/output && cp dist/Photos-metadonnees.html tests/
(cd tests && python3 -m http.server 8765 &)
for t in t_flow t_flow2 t_rename t_batch t_layout t_library t_tagrules t_tagpick t_video t_motion t_pending t_sections t_filters t_floatbar t_extras t_raw; do python3 tests/e2e/$t.py; done
# online version (as on GitHub Pages): index.html + web/*
mkdir -p /tmp/site && cp dist/Photos-metadonnees.html /tmp/site/index.html && cp web/* /tmp/site/
cp -r tests/fixtures /tmp/site/
(cd /tmp/site && python3 -m http.server 8766 &) && python3 tests/e2e/t_install.py && python3 tests/e2e/t_share.py
```

OpenStreetMap tiles may be blocked in a sandbox; the tests do not need them. `t_faces.py` also needs
portrait photos in `tests/fixtures/faces/`.

## Android app

**Why.** Android hides the GPS position of photos from apps that do not hold `ACCESS_MEDIA_LOCATION`, and a
browser never does: the page in Chrome receives photos with blank GPS tags, and saving them from the phone
replaced the originals without their position. The Android app runs the same page in a WebView and reads the
originals itself.

**Install.** Download <https://github.com/yanninho65/photos-metadonnees/releases/download/apk/Photos-meta.apk>
on the phone and open it (allow installing from the browser or Files). At first launch, allow access to
**all** photos and videos ("Toujours tout autoriser"): with "selected photos only" or a refusal, Android still
hides the positions (the page then shows its blank-GPS warning). The app also appears in the Gallery's Share
menu and in "Open with".

**How it works.**
- `android/app/src/main/java/com/yann/photosmeta/MainActivity.kt`: WebView on
  `https://appassets.androidplatform.net/assets/index.html` (`WebViewAssetLoader`), permissions
  `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `ACCESS_MEDIA_LOCATION`. Folders are chosen with the system folder picker
  (`ACTION_OPEN_DOCUMENT_TREE`, starts in DCIM, persisted read/write grant). Reading: `GET /fs/read?u=<content uri>`
  is served by `shouldInterceptRequest`, through `MediaStore.getMediaUri()` + `MediaStore.setRequireOriginal()` (the
  original bytes, GPS included) and the document itself as a fallback. Writing: chunks into a temporary file, then
  copied over the document (`openOutputStream(uri, "wt")`); create / mkdir / rename / delete with `DocumentsContract`.
  Share and Open-with intents keep their URIs until the page asks for them (`shared`). Each shared entry gets
  `media`, its MediaStore address (`content://media/<volume>/images|video/media/<id>`, `mediaUriOf()`): a media URI as
  is, a document URI through `MediaStore.getMediaUri()`, a photo-picker URI of the local provider by its id, an address
  embedded in another app's URI (Google Photos), else the one photo or video with the same name and size (exactly one,
  so a converted copy never matches); `normalizeMedia()` maps it to the images or video collection. The shim reads the
  shared photo through `media` (original bytes, GPS) and keeps the entry on the `File` (`__src` → `item.src`).
  **Saving over the originals** (`inPlace`, Android 11+): `writeAccess` → `MediaStore.createWriteRequest()` for the URIs
  without a write grant (one system confirmation, `REQ_WRITE`; true/false), then `writeBegin/writeEnd` on the media URI
  (MediaScanner rescan), `renameMedia` (updates `DISPLAY_NAME`; a name taken in the same `RELATIVE_PATH` gets `_1`…),
  `backupMedia` (inserts a copy of the original, GPS included, in `<RELATIVE_PATH>/_originaux/`, `IS_PENDING` while copying). The back key asks the page
  (`__photoMetaBack()` → `__photoMeta.back()`: closes a dialog, the large view or the edit tab), else the app goes to
  the background. Edge to edge: system bars and keyboard insets are applied as padding.
- `android/shim.js`, inserted at the top of `<head>` by `scripts/apk-assets.mjs`: `window.showDirectoryPicker` and
  the handle methods the page uses (`entries/values/keys`, `getFileHandle/getDirectoryHandle` with `create`,
  `removeEntry`, `getFile`, `createWritable().write/close/abort`, `move`, `queryPermission/requestPermission`),
  over the `PhotosMetaNative` channel (`WebViewCompat.addWebMessageListener`): JSON requests `{id, op, ...}` →
  replies `{id, ok, result | error, errName}` (DOMException names, e.g. `NotFoundError` for a missing child); write
  data as `ArrayBuffer` messages (base64 `chunk` messages on WebViews without ArrayBuffer support), one write at a
  time; events `shared` and `perm`. It sets `window.PhotosMetaApk` (`original`: positions readable; `inPlace`; methods
  `writeAccess`, `writeMedia`, `renameMedia`, `backupMedia`; `revive()` turns the copies folder kept in IndexedDB, which
  comes back as a plain object, into a handle again). In the page,
  `osHidesPosition()` is false when `PhotosMetaApk.original`, so no blank-GPS confirmation; `setupInstall()` does
  nothing in the app. Shared photos open with `__photoMeta.loadShared()`, as with the web share target. In the page,
  `inPlaceOf(it)` (app with `inPlace` and `it.src.media`) sends a shared photo to `saveInPlace()` from `saveShared()`;
  the others go to the copies folder (`ensureDest()` only when there are some). Android refusing leaves every edit pending.
- `.github/workflows/android.yml`: never on a push; run on request (*Run workflow*, or `gh workflow run android.yml`) and started automatically (`workflow_run`, type `requested`) each time `pages.yml` is run, so the APK always carries the published page; builds the page, the assets and the APK
  (`gradle -p android assembleRelease`, Gradle 8.10.2, AGP 8.7.3, Kotlin 2.0.21, `androidx.webkit` 1.12.1,
  minSdk 29, target 35) and replaces the release `apk` (fixed download URL above; version 1.0.<run number>).
- Signing: the secrets `APK_KEYSTORE_B64` (base64 of a .jks), `APK_KEYSTORE_PASSWORD`, `APK_KEY_ALIAS`,
  `APK_KEY_PASSWORD` give the permanent key; the workflow stops if `APK_KEYSTORE_B64` is missing, because an APK
  signed with another key does not install over the previous one. A local build without them uses the debug key.
- Storage: both workflows end with a `cleanup` job (`.github/scripts/cleanup.sh`, also when the build fails) that
  deletes workflow runs (and their logs), artifacts and caches older than 48 hours. The release `apk` and the published
  site are kept; the Pages artifact is uploaded with a one-day retention.
- Test without a phone: `tests/e2e/t_apk.py` runs the APK page in Chrome with `tests/e2e/mock_native.js` (an
  in-memory stand-in for MainActivity): open a folder, read GPS, save with backups, read back. `t_apk_share.py` shares one
  photo at start-up (`window.__mockShared`, paths of `__mockFs`) and checks it is read: a single shared photo is selected
  before its metadata exist, so every `section…()` must accept `it.meta === null` (`loadShared()` also reads on even if
  drawing the panel fails). `t_apk_inplace.py` shares two photos with a media address (`window.__mockMedia`): no copies
  button, refusal keeps the edits, then save with backup and a rename: written over the originals, `_originaux/` copies,
  renamed in the folder, no folder picker.

```bash
npm run build && node scripts/apk-assets.mjs     # → android/app/src/main/assets/index.html
gradle -p android assembleRelease                 # needs the Android SDK (or let GitHub Actions build it)
cp android/app/src/main/assets/index.html tests/apk.html && (cd tests && python3 -m http.server 8765 &)
python3 tests/e2e/t_apk.py http://localhost:8765/apk.html
python3 tests/e2e/t_apk_share.py http://localhost:8765/apk.html
python3 tests/e2e/t_apk_inplace.py http://localhost:8765/apk.html
```

## Project layout

```
src/
  template.html      page skeleton and CSS (placeholders filled by the build)
  app.js             user interface, reading/writing logic, renaming, faces
  worker-et.js       ExifTool worker (read batches, write, geolocation)
  etcore.mjs         minimal ExifTool runner on zeroperl (shared with Node tests; full clean-up between runs)
  worker-heif.js     HEIC preview worker (libheif)
  motion.js          removes the video of motion photos (JPEG trailer, Samsung SEF index, HEIC sefd)
  library.js         library merge rules (page + Apps Script)
  raw.js             raw metadata view: ExifTool long JSON → rows and tabs (worker + Node tests)
apps-script/
  Code.gs            Google Apps Script backend of the online backup (src/library.js inlined by the build)
web/
  manifest.webmanifest, sw.js, icon-*.png   installable app and share target (copied next to index.html on GitHub Pages)
scripts/
  fetch-exiftool.mjs     downloads the pinned ExifTool version, packs script + library into .cache/
  zeroperl-patch.mjs     esbuild plugin: fast in-place growth of files written by ExifTool (large videos)
  make-icons.py          draws the icons in web/ (cairocffi)
  apk-assets.mjs         copies the built page into the Android app's assets with android/shim.js
tests/
  exiftool.test.mjs  Node test: writes every field group with buildArgs-like arguments and reads them back
  motion.test.mjs    Node test: motion-photo video removal (in-memory files; fixtures too when present)
  library.test.mjs   Node test: library merge, and the Apps Script run in a sandbox (apps-script-sandbox.mjs)
  e2e/               Playwright (Python) end-to-end scripts used during development
android/             Android app (WebView + native file access), shim.js = page side of the bridge
build.mjs            bundles everything into dist/Photos-metadonnees.html
```

## Building

Requires Node.js 20+.

```bash
npm install
npm run build          # runs scripts/fetch-exiftool.mjs (needs git and GitHub access the first time), then build.mjs
# → dist/Photos-metadonnees.html (about 29 MB)
```

### Updating ExifTool

1. Check the latest production release on [ExifTool's version history](https://exiftool.sourceforge.net/history.html)
   (the tags of [github.com/exiftool/exiftool](https://github.com/exiftool/exiftool) match the version numbers).
2. Change `config.exiftool` in `package.json`.
3. `npm run build && npm test` (the build checks the downloaded script and library report that version; the test prints it).
   With the fixtures of `tests/e2e/make_fixtures.py`, also run `HEIC_FIXTURE=tests/fixtures/IMG_0001.heic npm test`
   and the end-to-end scripts.
4. Push to `main`, then run the `pages.yml` workflow (it does not start on a push); it starts `android.yml` by itself.

If a new zeroperl release changes the WASI file code, `scripts/zeroperl-patch.mjs` stops the build with a message.

## Tests

```bash
npm test               # Node: library merge + Apps Script backend, ExifTool round-trip on generated fixtures, IPTC digest and IPTC time zone, raw view rows and tabs, motion-photo removal
```

The end-to-end scripts in `tests/e2e/` drive headless Chrome with Playwright (Python). They copy
fixtures into the browser's Origin Private File System, open it as if it were a user folder,
edit through the UI, save, and verify the written files with ExifTool. `t_library.py` starts
`tests/e2e/mock_apps_script.mjs` (the real `Code.gs` in a sandbox, port 8767) and routes
`script.google.com` to it. Fixtures are generated by
`tests/e2e/make_fixtures.py` (Pillow + pillow-heif; ffmpeg for the videos `VID_0001.mp4`, an Android-like
MP4 with UTC dates only, `IMG_0005.mov`, an iPhone-like MOV with `Keys:CreationDate`, and the motion photos
`MOTION_0006.jpg` (Samsung, video in the SEF block), `PXL_0007.MP.jpg` (Pixel, appended video), `MOTION_0008.heic`
(Samsung HEIC, `mpvd` + `sefd` with `mpv2`)). `t_motion.py` checks the badge, the section, removal on one photo and on a
selection, saving, and that the written files decode, hold no video and keep their other metadata. `t_pending.py` checks the
time zone proposed from GPS (summer and winter photos), the zone labels and the pending changes list (undo one keyword,
one kind of change, one field of one photo, then save from the list). `t_rules.py` checks the rules (camera contains, keywords do not contain / have not, all / at least one, counts, saved and applied again, an older saved filter turned into a rule) and the simple view (fields, pending marks, arrows, V, phone width). `t_savedfilters.py` checks a keyword rule (accents), saving, applying, renaming and deleting filters, and the folder name in folder groups. `t_filters.py` checks the filters (missing people,
keywords, region, city, time zone; all / at least one; photos kept after an edit until **Actualiser**) and the groups (keyword with a
photo in two groups, select and fold a group, Shift+click across groups, city, person, time zone, phone layout). `t_floatbar.py` checks the floating bar (search opened and cleared with Escape, select / deselect all, grouping and sort remembered, hidden in the large view, phone sizes and position above the Save group) and the Sous-dossiers switch (reads the folder again, remembered, asks when edits are pending). `t_extras.py` checks the date from file names, the GPS proposal from neighbouring photos (gap widened), the camera clock sync and
grouping, the "Afficher seulement" filters (rating, keyword, camera, period, around a photo), copy and paste, keyboard shortcuts, the folder map
(place by tapping, select a zone, drag from the strip), the CSV export, and unknown faces (synthetic descriptors: grouping, leaving a face
out, naming a group), then saves and reads back. `t_raw.py` checks the raw metadata view (tabs, no empty tab, tab strip not scrolled back, search in names and values across tabs, numerical values, pending-edit note, previous/next photo, large view button, phone layout) and that long group titles wrap. `t_sections.py` checks folding (kept across selections
and reloads, pending dot, keyboard, fold/unfold all) and the address search (Nominatim and Photon mocked with Playwright
routes, then no Internet: offline cities only). `t_tagpick.py` checks the keyword picker (mixed state and its cycle on → off → mixed, fold / unfold, search in a folded branch, create from the search, nothing applied before **Appliquer**, **Annuler**, Escape asks, L key, phone width), then saves and reads back. `t_tagrules.py` checks saved keyword changes (ask after a rename and a deletion in the library, "Ne pas enregistrer",
proposal when the folder is reopened, applying and saving, "Pas maintenant", a keyword added again forgets its change,
*Oublier*); `t_library.py` answers the question after each library change and checks that a saved change reaches the
other device. `t_video.py` checks
video listing, thumbnails, dates and time zones, saving, and reads the written videos back with ExifTool in
Node; run it with `TZ=America/New_York`, as it expects that zone for the UTC-only video. `npm test` also
round-trips the video tags when those fixtures exist (skipped otherwise, as on GitHub).

**Checking a refactoring.** `t_same.py` compares two builds that should behave the same (keep the published page as
`base.html`, put the new build next to it as `new.html`, with `fixtures/`, and serve the directory): ExifTool write
arguments for many edits and file types, `parseMeta`, time zones, dates from file names, the edit panel for each fixture
and for selections, the grid after edits and the main dialogs must be identical (prints `EQUIVALENT`). Together with
the end-to-end scripts above (their output should only differ in timings), this is the check for an optimization pass.

## Known limitations

- Editing a folder in place needs the File System Access API (Edge or Chrome on a computer, recent Chrome on Android).
- Online version: photos shared from the gallery are copies: the edited versions are saved as new files unless you pick the original folder and accept to replace them. The share menu entry needs the app installed from Chrome on Android. The Android app saves them over the originals (Android 11 or later).
- IPTC cannot be stored in HEIC files; HEIC gets EXIF + XMP only (digiKam does the same).
- Videos: MP4, MOV, M4V and 3GP only (ExifTool cannot write AVI or MKV); no face regions. The thumbnail and
  playback depend on the browser's codecs (HEVC needs a hardware/OS decoder). A video is held in memory
  while it is written, so very large files (several GB) may fail with "fichier trop volumineux". digiKam
  reads the XMP of videos from version 8.0; for videos already in its database, use "Relire les métadonnées
  depuis les fichiers".
- The file's "modified" date in the file explorer becomes the save date; the shooting date is
  what the metadata holds.
- Motion photos were tested on files built like Samsung's and Google's, not on files from every phone model.
- RAW files are listed only for DNG; other RAW formats are not handled.
- The library (keywords, faces, authors, templates) lives in the browser profile; clearing browser data
  erases it unless the online backup is set up (the names in the photos are not affected).
- The online backup needs a Google account; edit the library in the page, not in the sheet (the
  sheets are rewritten). Two devices changing the same entry at the same time: the latest change wins.
- If an IT policy disables the File System Access API in Edge, folders cannot be opened.
- On Android, the system hides the GPS position of photos handed to the browser (blank GPS tags). The page cannot get it back; use the Android app (see above), edit such photos on a computer, or enter the position before saving.

## Third-party components

| Component | Use | License |
|---|---|---|
| [ExifTool](https://exiftool.org/) by Phil Harvey | metadata engine | Perl (Artistic / GPL) |
| [zeroperl](https://github.com/uswriting/zeroperl) / `@6over3/zeroperl-ts` | Perl in WebAssembly | see package |
| [libheif-js](https://github.com/catdad-experiments/libheif-js) | HEIC decoding | LGPL-3.0 |
| [Leaflet](https://leafletjs.com/) | map | BSD-2-Clause |
| [face-api](https://github.com/vladmandic/face-api) (TensorFlow.js inside) | face detection/recognition | MIT (TF.js: Apache-2.0) |
| [Google Apps Script](https://developers.google.com/apps-script) | online backup (your own Google account, optional) | — |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) tiles | map background (online) | ODbL data |

The built HTML file bundles these components; keep their notices when redistributing it.

## License

To be chosen by the author before publishing (the bundled components above are compatible with
common open-source licenses such as GPL-3.0; check LGPL obligations for libheif if you pick a
permissive license).
