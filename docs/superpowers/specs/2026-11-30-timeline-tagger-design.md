# Timeline Tagger — Design

Date: 2026-11-30
Status: approved by the user, 2026-11-30

## Intent

The user shoots with a camera that has no GPS. Their Android phone records
where they've been through Google Maps Timeline. They want a Windows desktop
app that adds locations to their camera photos: it matches each photo's capture
time to where the phone was at that moment, and writes that location into the
photo. The app should make this a one-button job for a folder of 100+ photos,
show the results on a map, and make wrong locations easy to fix.

## Goals

- Open a folder of JPEGs and show them in a gallery.
- Select photos and press one button: every selected photo gets a location from
  Timeline, written straight into the file. There is no preview step.
- A map beside the gallery. With photos selected, it shows only their pins.
  With nothing selected, it shows a pin for every photo in the folder that has
  a location.
- Three ways to fix locations afterwards:
  1. drag a photo's pin to the right spot;
  2. set a camera-clock correction for the folder (e.g. "+20 min", "−2 h") and
     re-tag;
  3. search for a place or address and assign it to the selected photos.
- Handle 100+ photos per run comfortably.

## Non-goals (for now)

- RAW files (.CR3, .NEF, .ARW, …) and companion XMP files. JPEG only.
  RAW is a likely future addition, so don't design it out.
- Mac and Linux. Windows only.
- Editing anything other than location (captions, ratings, dates).
- Undo history or backup copies of photos (see "Writing to photos").
- Live sync with Google. Timeline comes in as an exported file.

## Anti-goals

- **Damaging or corrupting the user's original photos.** Writing must only
  touch location fields, preserve all other metadata, and never leave a
  half-written file.
- **Silently overwriting a location the user cares about.** That means a
  location that was already there, or one the user placed by hand.
- **Confident wrong answers.** If Timeline has no data near a photo's time,
  leave the photo untagged instead of guessing.

## Constraints

- **Timeline data lives on the phone.** Google moved Timeline onto the device
  in 2024–25. Takeout and the web no longer have it. The user exports it on the
  phone (Settings → Location → Location services → Timeline → Export Timeline
  data), which produces a `Timeline.json` file, and copies it to the PC. The
  format is undocumented by Google, so the parser must be checked against the
  user's real export.
- **Camera clocks have no time zone and drift.** Most cameras write
  `DateTimeOriginal` as local wall-clock time with no offset.
- **Timeline is coarse.** Visits (time at one place) are accurate. Movement
  between visits is a sparse path, so photos taken while moving get approximate
  locations.
- **The user knows JavaScript, not Rust.**

## Approaches considered

| | What it is | Trade-off |
|---|---|---|
| A. Electron | JS desktop app, Leaflet map, ExifTool for writing | Simplest all-JS path. ~150 MB install, ~250–300 MB RAM. |
| B. Python local server + browser tab | Python backend, UI in a browser tab | Easy to build, but it lives in a tab and the folder picker is clunky. |
| **C. Tauri (chosen)** | JS front end in a native window. Tauri's plugins (dialog, fs, shell) are called from JS. | ~10 MB install, roughly half of Electron's RAM (~100–150 MB on Windows with WebView2). Needs the Rust toolchain to build, but no hand-written Rust. |

**Chosen: C.** The user picked it for the lower memory use. Speed was
discussed and isn't a deciding factor: tagging 100+ photos is limited by disk
and ExifTool, so A and C perform the same. All app logic is JavaScript. The
only Rust is the scaffold Tauri generates. If something ever truly needs Rust,
keep it small and contained.

## Decided with the user

### Layout
```
┌──────────────────────────────────────────────────────────────┐
│ [📁 D:\Photos\Lisbon]   3 of 48 selected    [Tag 3 photos]   │
├──────────────────────────┬───────────────────────────────────┤
│ ▢ ▣ ▣ ▢                  │  [ search place…            ]     │
│ ▣ ▢ ▢ ▢   gallery        │                                   │
│ ▢ ▢ ▢ ▢   (thumbnails,   │        map with pins              │
│ ▢ ▢ ▢ ▢    status dot)   │                                   │
│                          │  clock correction: [+0 min]       │
└──────────────────────────┴───────────────────────────────────┘
```
- The gallery opens on start, with the map beside it.
- Map pins: the selected photos, or all photos when nothing is selected.

### Tagging
- One button tags the selected photos and **saves immediately**.
- If any selected photos already have a location the user should be asked
  about, a popup asks first:
  - **Overwrite all**: tag every selected photo.
  - **Tag only the ones without a location**: the highlighted default.
  - **Cancel**: my call.
  The popup says how many photos are affected ("4 of 12 already have a
  location").

### Corrections
Drag a pin, set a clock correction and re-tag, or search for a place. All
three were asked for.

### Files
JPEG only, for now.

## My calls (the user hasn't confirmed these)

- **Folder picker** at the top chooses the gallery's folder. Top level only,
  no subfolders. The last folder is remembered.
- **Status dot on each thumbnail**: green = has a location, grey = none,
  red = location was removed on re-tag (user's decision; see below).
  (Builder may add a state for "placed by hand".)
- **Removing a location** deletes the GPS tags this app writes, and nothing
  else.
- **The button label counts**: "Tag 3 photos".
- **Loading Timeline**: on first run, the app asks for `Timeline.json` and
  remembers its path. A menu item or button replaces it with a newer export.
  **Replace, not merge** (user's decision). The app uses only the latest
  export. Trips older than the phone's Timeline retention can't be re-tagged
  after a new export, and that's accepted.
- **Re-tag finds no match for a photo the app tagged from Timeline**
  (user's decision): **remove its location and mark it with a red dot**,
  meaning "location removed — needs attention". This applies only to
  `timeline` provenance, never to `manual` or `pre-existing` photos. The
  post-tag summary counts these separately ("3 locations removed").
- **Time zones**: Timeline timestamps carry their local UTC offset. Treat the
  camera's time as local wall-clock time *where the user was*. Match it against
  Timeline's local times, using the offset in effect at that moment. If the
  camera was set to local time, this works with no correction. If the camera
  kept home time on a trip, the clock correction fixes it (e.g. "−2 h"). If a
  photo has `OffsetTimeOriginal`, use it to get an exact UTC time instead.
  (Fixed-zone mode is described below.)
- **What the popup asks about**: photos whose location came from somewhere
  other than this app's Timeline tagging. That covers locations that were
  already there and ones placed by drag or search. Photos this app tagged from
  Timeline are re-tagged silently, so re-tagging after changing the clock
  correction doesn't nag. "Overwrite all" includes the hand-placed ones.
- **Provenance tracking**: the app keeps its own record (JSON in the app's data
  folder, keyed by file path plus size/modified time) of how each photo got its
  location: `timeline`, `manual`, or `pre-existing`.
- **No Timeline data near the photo's time → leave it untagged** (grey dot),
  and report the count after tagging ("42 tagged, 6 had no Timeline data").
- **Search** uses OpenStreetMap Nominatim (free, no key). It runs on
  Enter, not on every keystroke, sends a proper User-Agent, and stays at or
  under 1 request per second, per Nominatim's usage policy.
  **Bulk set** (user's request): select any number of photos, search, and pick
  a result. The result shows a pin on the map and a button that counts, e.g.
  **"Set 12 photos to Belém Tower"**. Pressing it writes that location to every
  selected photo and marks them `manual`. **The overwrite popup appears here
  too** (user's decision). If any selected photos already have a location
  from any source (Timeline, manual or pre-existing), it asks first: "4 of 12
  photos already have a location". The choices are **Overwrite all** / **Set
  only the 8 without a location** (highlighted default) / **Cancel**. A short
  "12 photos set" message confirms it afterwards.
- **Dragging a pin** writes the new location on drop and marks the photo
  `manual`. Pins can only be dragged when exactly one photo is selected, to
  avoid moving the wrong one.
- **Internet** is needed for map tiles and search only. Tagging works offline.
- **No backup copies.** The user chose save-now and fix-later. ExifTool writes
  with `-overwrite_original`: write a temp file, then rename it over the
  original, so a crash can't leave a half-written JPEG. It also uses `-P` to
  keep the modified date. No `_original` files are left in the folder. (The
  in-place variant was considered and rejected: its copy-back step can
  truncate the file on a crash.)
- **Clock correction handles multi-time-zone trips** (the user said this
  happens). It's set per folder and has two parts:
  - **Camera time zone**: either *"follows local time"* (default; the camera
    was reset in each zone) or *"fixed at UTC±X"* (e.g. left on home time all
    trip). In fixed mode the photo time converts to an absolute UTC time.
    Timeline is matched in UTC, so a trip crossing any number of zones needs
    one setting, not one per leg.
    **Picking the zone is by place, not by offset** (user's request). The
    user types a country or city ("Israel", "New York", "Lisbon") into a
    searchable picker and gets matching time zones, e.g. "Israel — Jerusalem
    (UTC+2/+3)". A country with several zones lists its main cities ("United
    States — New York / Chicago / Denver / Los Angeles"). Internally it's an
    IANA zone (`Asia/Jerusalem`), not a raw offset, so daylight-saving changes
    during a trip are handled automatically. A raw "UTC±X" entry stays
    available for odd cases. The country-to-zone list is a small offline
    dataset (e.g. the `countries-and-timezones` package) plus
    `Intl.supportedValuesOf('timeZone')`. It doesn't need internet. The most
    recently used zones appear at the top.
  - **Drift**: ± minutes for a camera clock that's simply fast or slow.
  The correction can also be applied to just the selected photos, overriding
  the folder setting. That covers a trip where the camera was reset late, or
  a folder mixing two cameras. The per-photo value is stored in the app's
  provenance record.
- **Provenance is best-effort.** It lives in the app's data folder only.
  Nothing extra is written into photos. If photos are moved or renamed, or the
  app data is lost, they fall back to `pre-existing`. That's safe: the user
  just gets asked before overwriting.
- **The user's real Timeline export is personal location data.** It is never
  committed. The first plan step inspects it (gitignored) to confirm the
  format. Committed tests use small synthetic fixtures in the same shape.

## Technical shape

- **Shell**: Tauri 2. Plugins: `dialog` (folder/file picker), `fs` (reading
  JPEGs and Timeline), `shell` (ExifTool sidecar), `store` or `fs` for app
  data.
- **UI**: plain JS or a light framework (builder's choice). Map: Leaflet with
  OpenStreetMap tiles.
- **Reading photos**: `exifr` for `DateTimeOriginal`, `OffsetTimeOriginal`,
  existing GPS, and the embedded thumbnail. Fall back to a downscaled full
  decode only when there's no embedded thumbnail. Virtualize the gallery grid
  so large folders stay fast.
- **Writing photos**: ExifTool bundled as a Tauri sidecar, kept running with
  `-stay_open` for batch speed. It writes `GPSLatitude`, `GPSLongitude`, and
  their `Ref` tags (optionally `GPSMapDatum` = WGS-84), and nothing else.
- **Timeline parsing**: the on-device export's `semanticSegments`:
  - `visit.topCandidate.placeLocation.latLng` with `startTime`/`endTime`
  - `timelinePath[]` points (`point`, `time`)
  - `activity.start`/`end`
  Coordinates come as strings like `"48.1374°, 11.5755°"`. Also use
  `rawSignals[].position` if present, since it's denser. Build one time-sorted
  index on load. Files can be tens of MB, so parse once and cache.
- **Matching** a photo time to a location, in priority order:
  1. inside a visit's time range → the visit's place;
  2. between two path/raw points → interpolate linearly, if both are within
     the max gap;
  3. nearest single point within the max gap → that point;
  4. otherwise → untagged.

## Left to the builder

- The max gap for interpolating or snapping to the nearest point. Suggested
  starting values: 15 min for interpolation, 30 min for nearest point. Tune
  them on the user's data.
- Whether to support older Timeline formats (Takeout `Records.json` with
  `latitudeE7`/`longitudeE7`, or the older on-device format). Nice to have.
  First, check which format the user's export actually is.
- Selection behavior (click, Ctrl/Shift-click, Ctrl+A), whether clicking a
  pin selects its photo, and map zoom-to-fit behavior.
- Exact clock-correction controls (zone picker, drift input, the "apply to
  selected" action).
- Visual styling.
- Testing approach. Write-path tests must run on copies of real JPEGs and
  verify that all other metadata survives.
