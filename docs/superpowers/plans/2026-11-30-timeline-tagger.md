# Timeline Tagger Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Windows desktop app that writes locations from a Google Maps Timeline export into the camera JPEGs in a folder, shows them on a map, and makes wrong locations easy to fix.

**Architecture:** Tauri 2 shell with a plain-JS (Vite) front end. All decision logic lives in pure, unit-tested modules under `src/core/` (Timeline parsing, time resolution, matching, provenance, planning, ExifTool protocol). Thin adapters under `src/platform/` call Tauri plugins (fs, dialog, shell sidecar, store, http). UI modules under `src/ui/` wire state to the gallery, Leaflet map and panels. ExifTool runs as a `-stay_open` sidecar and is the only thing that writes to photos.

**Tech Stack:** Tauri 2 (plugins: dialog, fs, shell, store, http), Vite, vanilla JS (ES modules), Leaflet + OSM tiles, exifr, countries-and-timezones, ExifTool (Windows 64-bit), Vitest; dev-only: sharp (fixture JPEGs).

**Spec:** `docs/superpowers/specs/2026-11-30-timeline-tagger-design.md`

## Global Constraints

- Windows only. JPEG only (`.jpg`/`.jpeg`, case-insensitive), via one `SUPPORTED_EXTENSIONS` constant so RAW can be added later.
- Folder scan is top level only, no subfolders.
- Photo writes go through ExifTool only and touch only `GPSLatitude`, `GPSLatitudeRef`, `GPSLongitude`, `GPSLongitudeRef`, `GPSMapDatum` (= `WGS-84`). Every write uses `-overwrite_original -P`. No backups, no `_original` files.
- "Removing a location" deletes exactly those five tags and nothing else.
- No hand-written Rust beyond what `tauri init` / `tauri add <plugin>` generate.
- The user's real Timeline export and real photos are never committed. `.gitignore` already has `Timeline*.json`; on Windows git ignores case, so committed fixtures must not start with "timeline" (use `tests/fixtures/synthetic-export.json`).
- Nominatim: search only on Enter, a real `User-Agent`, at most 1 request per second.
- Internet only for map tiles and search; tagging works offline.
- Matching gaps start at 15 min (interpolation) and 30 min (nearest point).
- Provenance lives only in the app data folder, keyed by path + size + mtime. Unknown photo with a location = `pre-existing`.
- User-facing copy (exact): "3 of 48 selected", "Tag 3 photos", "4 of 12 already have a location", "Overwrite all", "Tag only the ones without a location" (default), "Cancel", "42 tagged, 6 had no Timeline data", "3 locations removed", "Set 12 photos to Belém Tower", "Set only the 8 without a location" (default), "12 photos set".

## Review Focus

1. **Non-ASCII paths** (Hebrew or accented folder/file names) → ExifTool must read and write them. Pinned in Task 7 (`writes a file with a Hebrew name`).
2. **Provenance key goes stale after our own write** (file size changes) → a photo the app tagged must still count as `timeline` on re-tag and after restart. Pinned in Task 8 (`re-keys provenance after write`).
3. **One file fails mid-batch** (read-only, or locked by another app) → the rest still get written, the summary reports the failure, and the failed photo's provenance is unchanged. Pinned in Task 8 (`continues after a failed write`).
4. **Photo without `DateTimeOriginal`** (screenshot, edited export) → never matched, never touched, counted separately. Pinned in Task 6 (`photo without capture time is skipped and counted`).
5. **UTC offset changes inside the Timeline** (DST, or crossing zones in "follows local time" mode) → the photo's wall time resolves through the offset in effect at that moment, including the repeated autumn hour. Pinned in Task 3 (`DST spring-forward` / `DST repeated hour`).

---

## File Structure

```
package.json, vite.config.js, index.html
src/
  main.js                    app bootstrap: load settings/provenance, mount UI
  styles.css
  core/                      pure, no Tauri imports, all unit-tested
    coords.js                parseLatLng
    timeline.js              parseTimeline -> TimelineIndex
    time.js                  EXIF time parsing, zone conversion, photoUtcMs
    correction.js            Correction type helpers, parseDrift, effectiveCorrection
    match.js                 matchLocation
    provenance.js            Provenance store, locationSource, statusColor
    plan.js                  confirmation sets, planTag, planBulkSet, makeLocator
    apply.js                 applyOps executor
    copy.js                  all user-facing strings with counts
    exiftool-protocol.js     arg builders + stay_open ExifTool class
    photo-meta.js            readPhotoMeta (exifr), SUPPORTED_EXTENSIONS
    timezones.js             searchZones, zoneLabel
    rate-limit.js            createRateLimiter
  platform/                  Tauri adapters, verified manually
    storage.js               settings + provenance via plugin-store
    photos.js                listPhotos, loadFallbackThumb
    exiftool-tauri.js        createTauriExifTool (sidecar transport)
    timeline-loader.js       loadTimeline (file read + worker)
    timeline-worker.js       JSON.parse + parseTimeline off the main thread
    nominatim.js             searchPlace
  ui/
    state.js                 createState
    selection.js             applyClick, selectAll (pure)
    virtual-grid.js          visibleRange (pure) + mountVirtualGrid
    pins.js                  pinsToShow (pure)
    toolbar.js, gallery.js, map.js, dialog.js,
    correction-panel.js, search-panel.js, timeline-banner.js
tests/
  fixtures/synthetic-export.json
  helpers/exiftool-path.js, helpers/fixtures.js, helpers/exiftool-node.js
  core/*.test.js, ui/*.test.js
scripts/inspect-timeline.mjs
src-tauri/                   generated; binaries/ holds ExifTool (gitignored)
private/                     gitignored: user's real export + photo copies
```

### Shared types (used across tasks)

```js
// Photo (in memory, built by platform/photos.js, mutated by core/apply.js)
{ path, name, size, mtimeMs, wallMs /* camera DateTimeOriginal as if UTC, or null */,
  offsetMin /* OffsetTimeOriginal in minutes, or null */,
  gps /* {lat, lon} | null */, thumbUrl /* string | null */ }

// Correction
{ zone: { mode: 'local' } | { mode: 'fixed', tz: 'Asia/Jerusalem' | 'UTC+02:00' }, driftMin: number }

// TimelineIndex
{ visits: [{ startMs, endMs, lat, lon, offsetMin }],   // sorted by startMs
  points: [{ t, lat, lon, offsetMin }] }               // sorted by t, unique t

// Provenance entry
{ source?: 'timeline' | 'manual' | 'removed', correction?: Correction }
```

---

### Task 1: Project scaffold

**Files:**
- Create: `package.json`, `vite.config.js`, `index.html`, `src/main.js`, `src/styles.css`, `tests/smoke.test.js`, `src-tauri/**` (generated)
- Modify: `.gitignore`

**Interfaces:**
- Produces: `npm run dev` (Vite on port 5173), `npm run build`, `npm test` (= `vitest run`), `npm run tauri dev`.

Prerequisites on the machine: Node 20+, Rust stable (`rustup`), MSVC build tools, WebView2 (preinstalled on Windows 11).

- [ ] **Step 1: Create the JS project**

```bash
npm init -y
npm i -D vite vitest @tauri-apps/cli@^2 sharp
npm i @tauri-apps/api@^2 leaflet exifr countries-and-timezones
```
Set `"type": "module"` and scripts `dev: vite`, `build: vite build`, `test: vitest run`, `tauri: tauri` in `package.json`. `vite.config.js`: `server: { port: 5173, strictPort: true }`, `clearScreen: false`, `build.target: 'es2022'`.

- [ ] **Step 2: Generate the Tauri shell**

```bash
npx tauri init --ci --app-name "Timeline Tagger" --window-title "Timeline Tagger" --frontend-dist ../dist --dev-url http://localhost:5173 --before-dev-command "npm run dev" --before-build-command "npm run build"
npx tauri add dialog && npx tauri add fs && npx tauri add shell && npx tauri add store && npx tauri add http
```
In `src-tauri/tauri.conf.json` set `identifier` to `app.timelinetagger`, window size 1400×900.

- [ ] **Step 3: Extend `.gitignore`**

Append: `node_modules/`, `dist/`, `src-tauri/target/`, `src-tauri/binaries/`, `private/`.

- [ ] **Step 4: Smoke test** — `tests/smoke.test.js`: `expect(1 + 1).toBe(2)`. Run `npm test` → 1 passed. Run `npm run tauri dev` → a window titled "Timeline Tagger" opens showing `index.html`.

- [ ] **Step 5: Commit**

```bash
git add -A ':!private' && git commit -m "chore: scaffold Tauri 2 + Vite + Vitest"
```

---

### Task 2: Timeline parser

**Files:**
- Create: `scripts/inspect-timeline.mjs`, `src/core/coords.js`, `src/core/timeline.js`, `tests/fixtures/synthetic-export.json`, `tests/core/coords.test.js`, `tests/core/timeline.test.js`

**Interfaces:**
- Produces: `parseLatLng(s: string) -> {lat, lon} | null`; `parseIsoOffsetMin(iso: string) -> number`; `parseTimeline(json: object) -> TimelineIndex` (throws `Error('Unrecognized Timeline format')` when no `semanticSegments`).

- [ ] **Step 1: Inspect the user's real export (with the user)**

Ask the user to copy their `Timeline.json` to `private/Timeline.json`. Write `scripts/inspect-timeline.mjs <path>` that prints **structure only, never coordinates or times**: top-level keys; count of `semanticSegments` by kind (`visit`/`timelinePath`/`activity`); the key paths seen under each kind; one example of each coordinate string with digits replaced by `#`; one timestamp with digits replaced by `#`; `rawSignals` count and key paths. Run `node scripts/inspect-timeline.mjs private/Timeline.json`.
Expected: shape matches the spec (`visit.topCandidate.placeLocation.latLng`, `timelinePath[].point/time`, `activity.start.latLng`/`end.latLng`, `rawSignals[].position.LatLng`/`timestamp`, coords like `##.####°, ##.####°`). If it differs, adapt the fixture and parser to the real shape and record what differed in the commit message.

- [ ] **Step 2: Write the synthetic fixture** `tests/fixtures/synthetic-export.json` (same shape as the real one):
  - visit `2024-05-01T10:00:00.000+01:00`–`11:00:00.000+01:00` at `"38.6916°, -9.2160°"`
  - segment `11:00–11:30+01:00` with `timelinePath` points `"38.6950°, -9.2000°"` @ `11:10+01:00` and `"38.7000°, -9.1800°"` @ `11:20+01:00`
  - segment `11:00–11:30+01:00` with `activity` start `"38.6916°, -9.2160°"`, end `"38.7100°, -9.1400°"`
  - visit `2024-05-02T15:00:00.000+02:00`–`16:00:00.000+02:00` at `"40.4168°, -3.7038°"`
  - `rawSignals: [{ position: { LatLng: "38.7050°, -9.1600°", timestamp: "2024-05-01T11:25:00.000+01:00" } }]`

- [ ] **Step 3: Write failing tests**

```js
// coords.test.js
expect(parseLatLng('48.1374°, 11.5755°')).toEqual({ lat: 48.1374, lon: 11.5755 });
expect(parseLatLng('-33.9°, -70.6°')).toEqual({ lat: -33.9, lon: -70.6 });
expect(parseLatLng('garbage')).toBeNull();
expect(parseLatLng('95°, 10°')).toBeNull(); // out of range

// timeline.test.js
const idx = parseTimeline(fixture);
test('visits', () => {
  expect(idx.visits).toHaveLength(2);
  expect(idx.visits[0]).toEqual({ startMs: Date.parse('2024-05-01T09:00:00Z'),
    endMs: Date.parse('2024-05-01T10:00:00Z'), lat: 38.6916, lon: -9.216, offsetMin: 60 });
  expect(idx.visits[1].offsetMin).toBe(120);
});
test('path, activity, raw and visit endpoints become points', () => {
  const at = iso => idx.points.find(p => p.t === Date.parse(iso));
  expect(at('2024-05-01T10:10:00Z')).toMatchObject({ lat: 38.695, lon: -9.2 });
  expect(at('2024-05-01T10:30:00Z')).toMatchObject({ lat: 38.71, lon: -9.14 });  // activity end
  expect(at('2024-05-01T10:25:00Z')).toMatchObject({ lat: 38.705, lon: -9.16 }); // rawSignal
  expect(at('2024-05-01T09:00:00Z')).toMatchObject({ lat: 38.6916 });            // visit start
});
test('points sorted and unique by t', () => { /* t strictly increasing */ });
test('rejects unknown format', () => expect(() => parseTimeline({})).toThrow('Unrecognized Timeline format'));
test('skips segments with unparseable coords instead of throwing', ...);
```

- [ ] **Step 4: Run** `npx vitest run tests/core/coords.test.js tests/core/timeline.test.js` → FAIL (modules missing).

- [ ] **Step 5: Implement** `parseLatLng`, `parseIsoOffsetMin` (from the `±HH:MM`/`Z` suffix of the ISO string), `parseTimeline`. Visits contribute a visit entry plus start and end points; activity contributes start point at segment `startTime` and end point at `endTime`; on duplicate `t` keep the first.

- [ ] **Step 6: Run** the tests → PASS. Also run the parser on `private/Timeline.json` in a one-off node REPL and print only counts (visits, points) to confirm it parses the real export.

- [ ] **Step 7: Commit** `feat: parse on-device Timeline export into a time index`

---

### Task 3: Time resolution and clock correction

**Files:**
- Create: `src/core/time.js`, `src/core/correction.js`, `tests/core/time.test.js`, `tests/core/correction.test.js`

**Interfaces:**
- Consumes: `TimelineIndex` (Task 2).
- Produces:
  - `parseExifDateTime(s) -> wallMs | null` (wall clock encoded as if UTC)
  - `parseOffset(s) -> minutes | null`
  - `zonedWallToUtc(wallMs, zone: string) -> utcMs` (IANA name or `UTC±HH:MM`)
  - `offsetAt(index, utcMs) -> minutes | null` (containing visit, else nearest point)
  - `resolveLocalWall(wallMs, index) -> utcMs | null`
  - `photoUtcMs(photo: {wallMs, offsetMin}, correction, index) -> utcMs | null`
  - `DEFAULT_CORRECTION = { zone: { mode: 'local' }, driftMin: 0 }`
  - `parseDrift(text) -> minutes | null`; `formatDrift(min) -> string`; `effectiveCorrection(entry, folderCorrection) -> Correction`

Precedence in `photoUtcMs`: apply drift to the wall time first (`wall + driftMin`), then: `OffsetTimeOriginal` present → `wall − offset` (exact, overrides zone mode); else fixed zone → `zonedWallToUtc`; else local mode → `resolveLocalWall`.

`resolveLocalWall` algorithm: for each distinct `offsetMin` in the index, candidate `u = wall − offset`; keep candidates where `offsetAt(index, u) === offset`; pick the candidate with the smallest distance to its nearest index entry (ties → earlier). No consistent candidate → use `wall − offsetAt(index, wall)`. Empty index → `null`.

- [ ] **Step 1: Write failing tests**

```js
const U = (...a) => Date.UTC(...a);
expect(parseExifDateTime('2024:05:01 11:15:00')).toBe(U(2024,4,1,11,15));
expect(parseExifDateTime('0000:00:00 00:00:00')).toBeNull();
expect(parseOffset('-05:30')).toBe(-330);
expect(zonedWallToUtc(U(2024,6,1,12), 'Asia/Jerusalem')).toBe(U(2024,6,1,9));
expect(zonedWallToUtc(U(2024,0,15,12), 'Asia/Jerusalem')).toBe(U(2024,0,15,10));
expect(zonedWallToUtc(U(2024,0,15,12), 'UTC-05:00')).toBe(U(2024,0,15,17));

const idx = parseTimeline(fixture); const local = DEFAULT_CORRECTION;
test('local mode, Lisbon day', () => expect(photoUtcMs({ wallMs: U(2024,4,1,11,15), offsetMin: null }, local, idx)).toBe(U(2024,4,1,10,15)));
test('local mode, Madrid day', () => expect(photoUtcMs({ wallMs: U(2024,4,2,15,30), offsetMin: null }, local, idx)).toBe(U(2024,4,2,13,30)));
test('OffsetTimeOriginal wins over fixed zone', () => expect(photoUtcMs({ wallMs: U(2024,4,1,11,15), offsetMin: 60 },
  { zone: { mode: 'fixed', tz: 'Asia/Jerusalem' }, driftMin: 0 }, idx)).toBe(U(2024,4,1,10,15)));
test('fixed zone: camera on Israel time', () => expect(photoUtcMs({ wallMs: U(2024,4,1,13,15), offsetMin: null },
  { zone: { mode: 'fixed', tz: 'Asia/Jerusalem' }, driftMin: 0 }, idx)).toBe(U(2024,4,1,10,15)));
test('drift', () => expect(photoUtcMs({ wallMs: U(2024,4,1,10,55), offsetMin: null }, { zone: { mode: 'local' }, driftMin: 20 }, idx)).toBe(U(2024,4,1,10,15)));
test('no capture time', () => expect(photoUtcMs({ wallMs: null, offsetMin: null }, local, idx)).toBeNull());
test('empty index in local mode', () => expect(photoUtcMs({ wallMs: U(2024,4,1), offsetMin: null }, local, { visits: [], points: [] })).toBeNull());

// Review Focus 5
const pts = (...a) => ({ visits: [], points: a.map(([iso, offsetMin]) => ({ t: Date.parse(iso), lat: 0, lon: 0, offsetMin })) });
test('DST spring-forward', () => {
  const i = pts(['2024-03-30T12:00:00Z', 60], ['2024-03-31T12:00:00Z', 120]);
  expect(resolveLocalWall(U(2024,2,31,14), i)).toBe(U(2024,2,31,12));
  expect(resolveLocalWall(U(2024,2,30,13), i)).toBe(U(2024,2,30,12));
});
test('DST repeated hour picks the instant with data', () => {
  const i = pts(['2024-10-27T00:10:00Z', 120], ['2024-10-27T01:30:00Z', 60]);
  expect(resolveLocalWall(U(2024,9,27,2,30), i)).toBe(Date.parse('2024-10-27T01:30:00Z'));
});

// correction.test.js
expect(parseDrift('+20 min')).toBe(20); expect(parseDrift('−2 h')).toBe(-120);
expect(parseDrift('-2h')).toBe(-120); expect(parseDrift('15')).toBe(15); expect(parseDrift('abc')).toBeNull();
expect(formatDrift(20)).toBe('+20 min'); expect(formatDrift(-120)).toBe('−2 h'); expect(formatDrift(0)).toBe('+0 min');
expect(effectiveCorrection({ correction: C1 }, C2)).toBe(C1); expect(effectiveCorrection(undefined, C2)).toBe(C2);
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `zonedWallToUtc` for IANA zones: guess `u = wall`, compute the zone's offset at `u` with `Intl.DateTimeFormat(..., { timeZone, hourCycle: 'h23', ... }).formatToParts`, set `u = wall − offset`, repeat once more to settle DST edges.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: resolve photo capture time to UTC with clock correction`

---

### Task 4: Location matching

**Files:**
- Create: `src/core/match.js`, `tests/core/match.test.js`

**Interfaces:**
- Consumes: `TimelineIndex`.
- Produces: `DEFAULT_GAPS = { interpolateMs: 15 * 60_000, nearestMs: 30 * 60_000 }`; `matchLocation(index, utcMs, gaps = DEFAULT_GAPS) -> { lat, lon, how: 'visit' | 'interpolated' | 'nearest' } | null`.

Priority (spec): inside a visit → visit place; else previous and next points both within `interpolateMs` of `utcMs` → linear interpolation by time; else the nearest point within `nearestMs`; else `null`. Use binary search over `points`.

- [ ] **Step 1: Write failing tests** (fixture index from Task 2)

```js
const at = iso => matchLocation(idx, Date.parse(iso));
expect(at('2024-05-01T09:30:00Z')).toEqual({ lat: 38.6916, lon: -9.216, how: 'visit' });
const m = at('2024-05-01T10:15:00Z');
expect(m.how).toBe('interpolated'); expect(m.lat).toBeCloseTo(38.6975, 6); expect(m.lon).toBeCloseTo(-9.19, 6);
expect(at('2024-05-01T10:50:00Z')).toEqual({ lat: 38.71, lon: -9.14, how: 'nearest' });
expect(at('2024-05-01T11:30:00Z')).toBeNull();          // 60 min from any data
expect(at('2024-05-02T13:00:00Z').how).toBe('visit');   // visit start boundary is inclusive
expect(matchLocation({ visits: [], points: [] }, 0)).toBeNull();
expect(matchLocation(idx, Date.parse('2024-05-01T10:50:00Z'), { interpolateMs: 15*60e3, nearestMs: 10*60e3 })).toBeNull();
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: match a UTC time to a Timeline location`

---

### Task 5: Provenance store

**Files:**
- Create: `src/core/provenance.js`, `tests/core/provenance.test.js`

**Interfaces:**
- Produces:
  - `fileKey({ path, size, mtimeMs }) -> string` = `` `${path}|${size}|${mtimeMs}` ``
  - `class Provenance { constructor(data = {}); get(file) -> Entry | undefined; set(file, patch: Partial<Entry>); rekey(oldFile, newFile); toJSON() -> object }` (`patch` merges; `correction: undefined` removes the override)
  - `locationSource(photo, entry) -> 'timeline' | 'manual' | 'pre-existing' | 'removed' | 'none'`: gps present → entry source if `timeline`/`manual`, otherwise `pre-existing`; gps absent → `removed` if entry source is `removed`, otherwise `none`.
  - `statusColor(source) -> 'green' | 'blue' | 'grey' | 'red'`: timeline/pre-existing green, manual blue, none grey, removed red.

- [ ] **Step 1: Write failing tests**

```js
const f = { path: 'D:\\a.jpg', size: 10, mtimeMs: 5 };
expect(fileKey(f)).toBe('D:\\a.jpg|10|5');
const p = new Provenance(); p.set(f, { source: 'timeline' });
expect(locationSource({ ...f, gps: { lat: 1, lon: 2 } }, p.get(f))).toBe('timeline');
expect(locationSource({ ...f, gps: { lat: 1, lon: 2 } }, p.get({ ...f, size: 11 }))).toBe('pre-existing'); // stale key
expect(locationSource({ ...f, gps: null }, p.get(f))).toBe('none');
expect(locationSource({ ...f, gps: null }, { source: 'removed' })).toBe('removed');
expect(locationSource({ ...f, gps: { lat: 1, lon: 2 } }, { source: 'manual' })).toBe('manual');
p.rekey(f, { ...f, size: 99 }); expect(p.get(f)).toBeUndefined(); expect(p.get({ ...f, size: 99 }).source).toBe('timeline');
expect(new Provenance(JSON.parse(JSON.stringify(p))).get({ ...f, size: 99 }).source).toBe('timeline');
expect(['timeline','pre-existing','manual','none','removed'].map(statusColor)).toEqual(['green','green','blue','grey','red']);
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: provenance record keyed by path, size and mtime`

---

### Task 6: Tag planner and copy

**Files:**
- Create: `src/core/plan.js`, `src/core/copy.js`, `tests/core/plan.test.js`, `tests/core/copy.test.js`

**Interfaces:**
- Consumes: `locationSource` (Task 5), `photoUtcMs` (Task 3), `effectiveCorrection` (Task 3), `matchLocation` (Task 4).
- Produces:
  - `makeLocator(index, folderCorrection, prov) -> (photo) => {lat, lon} | null`
  - `needsTagConfirmation(photos, prov) -> Photo[]` (has gps and source is not `timeline`)
  - `needsSetConfirmation(photos) -> Photo[]` (has gps, any source)
  - `planTag(photos, { prov, locate, choice: 'all' | 'without' }) -> { ops: Op[], counts: { tagged, noData, noDate, removed, skipped } }`
  - `planBulkSet(photos, { lat, lon }, choice: 'all' | 'without') -> Op[]`
  - `Op = { photo, kind: 'write', lat, lon, source: 'timeline' | 'manual' } | { photo, kind: 'remove' }`
  - copy: `selectionLabel(n, total)`, `tagButtonLabel(n)`, `confirmMessage(affected, total)`, `tagSummary({ tagged, noData, noDate, removed, failed })`, `setButtonLabel(n, place)`, `setOnlyWithoutLabel(n)`, `setDone(n)`

`planTag` rules, per photo: `wallMs == null` → `noDate`, no op. Protected (in `needsTagConfirmation`) and `choice === 'without'` → `skipped`. Else `locate(photo)`: match → write op (`source: 'timeline'`), `tagged`. No match → if source is `timeline` → remove op, `removed`; otherwise no op, `noData` (never remove `manual`/`pre-existing`).

- [ ] **Step 1: Write failing tests**

```js
// photos: A no gps; B pre-existing gps; C timeline gps; D timeline gps, no data; E no date; F manual gps, no data
const locate = p => (p === D || p === F) ? null : { lat: 1, lon: 2 };
expect(needsTagConfirmation([A,B,C,D,E,F], prov)).toEqual([B, F]);
test('without', () => {
  const { ops, counts } = planTag([A,B,C,D,E,F], { prov, locate, choice: 'without' });
  expect(ops.map(o => [o.photo, o.kind])).toEqual([[A,'write'],[C,'write'],[D,'remove']]);
  expect(counts).toEqual({ tagged: 2, noData: 0, noDate: 1, removed: 1, skipped: 2 });
});
test('all keeps manual photo with no data', () => {
  const { ops, counts } = planTag([B, F], { prov, locate, choice: 'all' });
  expect(ops.map(o => o.photo)).toEqual([B]); expect(counts.noData).toBe(1); expect(counts.removed).toBe(0);
});
test('photo without capture time is skipped and counted', () => { /* E alone → ops [], counts.noDate 1, locate never called */ });
test('makeLocator uses per-photo correction override', ...); // entry.correction drift moves the match
expect(planBulkSet([A,B,C], { lat: 3, lon: 4 }, 'without').map(o => o.photo)).toEqual([A]);
expect(planBulkSet([A,B], { lat: 3, lon: 4 }, 'all').every(o => o.source === 'manual')).toBe(true);

// copy.test.js
expect(selectionLabel(3, 48)).toBe('3 of 48 selected');
expect(tagButtonLabel(3)).toBe('Tag 3 photos'); expect(tagButtonLabel(1)).toBe('Tag 1 photo'); expect(tagButtonLabel(0)).toBe('Tag photos');
expect(confirmMessage(4, 12)).toBe('4 of 12 already have a location');
expect(confirmMessage(1, 12)).toBe('1 of 12 already has a location');
expect(tagSummary({ tagged: 42, noData: 6, noDate: 0, removed: 0, failed: 0 })).toBe('42 tagged, 6 had no Timeline data');
expect(tagSummary({ tagged: 40, noData: 0, noDate: 2, removed: 3, failed: 1 })).toBe('40 tagged, 3 locations removed, 2 had no capture time, 1 could not be written');
expect(tagSummary({ tagged: 0, noData: 0, noDate: 0, removed: 1, failed: 0 })).toBe('0 tagged, 1 location removed');
expect(setButtonLabel(12, 'Belém Tower')).toBe('Set 12 photos to Belém Tower');
expect(setOnlyWithoutLabel(8)).toBe('Set only the 8 without a location');
expect(setDone(12)).toBe('12 photos set'); expect(setDone(1)).toBe('1 photo set');
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: plan tag and bulk-set runs; user-facing copy`

---

### Task 7: ExifTool protocol and write-path tests

**Files:**
- Create: `src/core/exiftool-protocol.js`, `tests/helpers/exiftool-path.js`, `tests/helpers/exiftool-node.js`, `tests/helpers/fixtures.js`, `tests/core/exiftool.test.js`
- Add (gitignored): `src-tauri/binaries/exiftool-x86_64-pc-windows-msvc.exe`, `src-tauri/binaries/exiftool_files/`

**Interfaces:**
- Produces:
  - `gpsWriteArgs(path, lat, lon) -> string[]`, `gpsRemoveArgs(path) -> string[]`
  - `class ExifTool { constructor(transport); run(args: string[]) -> Promise<{ stdout: string, stderr: string }>; close() -> Promise<void> }`
  - `Transport = { write(text: string), onStdout(cb: (line) => void), onStderr(cb: (line) => void), kill() }`
  - `writeSucceeded({ stdout }) -> boolean` (stdout matches `/\b1 image files updated\b/`)
  - tests: `createNodeExifTool() -> ExifTool`, `makeFixtureJpeg(dir, name, { gps?, noDate? }) -> Promise<path>`, `readAllTags(path) -> object` (`exiftool -j -a -G1 -b`)

Protocol: process started with `-stay_open True -@ -`. `run` serializes calls; each command is its args one per line followed by `-execute{n}`; it resolves when a stdout line equals `{ready{n}}`, with stderr lines collected since the command started. `close` sends `-stay_open\nFalse\n`.

- [ ] **Step 1: Get ExifTool.** Download the current Windows 64-bit zip from https://exiftool.org/, rename `exiftool(-k).exe` to `src-tauri/binaries/exiftool-x86_64-pc-windows-msvc.exe` and put `exiftool_files/` beside it. Check: `src-tauri/binaries/exiftool-x86_64-pc-windows-msvc.exe -ver` prints a version. Add a "Building" section to `README.md` with these steps. `exiftool-path.js` exports `process.env.EXIFTOOL_PATH ?? 'src-tauri/binaries/exiftool-x86_64-pc-windows-msvc.exe'`.

- [ ] **Step 2: Fixture helper.** `makeFixtureJpeg` creates a 320×240 JPEG and a 160×120 thumbnail with sharp, then runs ExifTool once with `-Make=TestCam -Model=TC-1 -DateTimeOriginal=2024:05:01 11:15:00 -OffsetTimeOriginal=+01:00 -ISO=200 -Artist=Test -XMP:Rating=4 -IPTC:Keywords=lisbon -ThumbnailImage<=<thumb> -overwrite_original` (plus GPS for `gps`, minus the date for `noDate`).

- [ ] **Step 3: Write failing tests**

```js
expect(gpsWriteArgs('C:\\x\\a.jpg', 38.6916, -9.216)).toEqual(['-charset', 'filename=utf8', '-overwrite_original', '-P',
  '-GPSLatitude=38.6916', '-GPSLatitudeRef=N', '-GPSLongitude=9.216', '-GPSLongitudeRef=W', '-GPSMapDatum=WGS-84', 'C:\\x\\a.jpg']);
expect(gpsRemoveArgs('C:\\x\\a.jpg')).toEqual(['-charset', 'filename=utf8', '-overwrite_original', '-P',
  '-GPSLatitude=', '-GPSLatitudeRef=', '-GPSLongitude=', '-GPSLongitudeRef=', '-GPSMapDatum=', 'C:\\x\\a.jpg']);

const NON_GPS = tags => omitKeys(tags, k => k.startsWith('GPS:') || k.startsWith('System:') || k.startsWith('Composite:'));
test('write touches only GPS and keeps mtime', async () => {
  const f = await makeFixtureJpeg(tmp, 'a.jpg'); const before = readAllTags(f); const mtime = statSync(f).mtimeMs;
  expect(writeSucceeded(await et.run(gpsWriteArgs(f, 38.6916, -9.216)))).toBe(true);
  const after = readAllTags(f);
  expect(NON_GPS(after)).toEqual(NON_GPS(before));          // includes IFD1 ThumbnailImage, XMP, IPTC
  expect(after['GPS:GPSMapDatum']).toBe('WGS-84');
  expect(statSync(f).mtimeMs).toBe(mtime);
  expect(readdirSync(tmp)).toEqual(['a.jpg']);               // no _original / temp files
});
test('read back with numeric output', ...);                  // exiftool -n -GPSLatitude -GPSLongitude ≈ 38.6916, -9.216
test('remove deletes only the GPS tags', ...);               // NON_GPS equal to pre-write, no GPS:* keys left
test('writes a file with a Hebrew name', ...);              // 'תמונה.jpg' → writeSucceeded true, GPS present
test('commands are serialized', ...);                        // two run() calls without awaiting resolve in order with their own stdout
test.runIf(process.env.TT_REAL_JPEG_DIR)('real camera JPEGs keep all metadata', ...); // copies each *.jpg into tmp, same assertions as first test
```

- [ ] **Step 4: Run** `npx vitest run tests/core/exiftool.test.js` → FAIL. **Step 5: Implement** the protocol module and Node transport (`child_process.spawn` with stdio pipes, `readline` on stdout/stderr). **Step 6: Run** → PASS.
- [ ] **Step 7: Real JPEGs.** Ask the user for a few camera JPEGs copied into `private/real-jpegs/`; run `TT_REAL_JPEG_DIR=private/real-jpegs npx vitest run tests/core/exiftool.test.js` → PASS (MakerNotes survive).
- [ ] **Step 8: Commit** `feat: ExifTool stay_open protocol with GPS-only write and remove`

---

### Task 8: Apply executor

**Files:**
- Create: `src/core/apply.js`, `tests/core/apply.test.js`

**Interfaces:**
- Consumes: `Op` (Task 6), `ExifTool`, `gpsWriteArgs`, `gpsRemoveArgs`, `writeSucceeded` (Task 7), `Provenance` (Task 5).
- Produces: `applyOps(ops, { exiftool, prov, statFile: (path) => Promise<{ size, mtimeMs }>, onProgress?: (done, total) => void }) -> Promise<{ done: number, failed: Array<{ path, error }> }>`

Per op, in order: run the write/remove; on failure record it and leave photo and provenance untouched; on success `statFile`, `prov.rekey(old, new)`, `prov.set(new, { source })` (`'removed'` for remove ops), update `photo.size/mtimeMs` and `photo.gps` (`{lat, lon}` or `null`). Never throws for a single file.

- [ ] **Step 1: Write failing tests** (real ExifTool via `createNodeExifTool`, real `fs.stat`)

```js
test('writes and records timeline source', ...); // photo.gps set, locationSource(photo, prov.get(photo)) === 'timeline'
test('re-keys provenance after write', async () => {
  const before = { ...photo }; await applyOps([op], ctx);
  expect(photo.size).not.toBe(before.size);
  expect(prov.get(before)).toBeUndefined(); expect(prov.get(photo).source).toBe('timeline');
});
test('keeps a per-photo correction across the re-key', ...);
test('remove op marks removed', ...); // photo.gps null, locationSource === 'removed'
test('continues after a failed write', async () => {
  chmodSync(ro, 0o444); // read-only file first in the batch
  const r = await applyOps([opOn(ro), opOn(ok)], ctx);
  expect(r.failed.map(f => f.path)).toEqual([ro]); expect(r.done).toBe(1);
  expect(prov.get(roPhoto)).toBeUndefined(); expect(okPhoto.gps).not.toBeNull();
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: apply planned GPS writes and update provenance`

---

### Task 9: Reading photo metadata

**Files:**
- Create: `src/core/photo-meta.js`, `tests/core/photo-meta.test.js`

**Interfaces:**
- Consumes: `parseExifDateTime`, `parseOffset` (Task 3).
- Produces: `SUPPORTED_EXTENSIONS = ['.jpg', '.jpeg']`; `isSupported(name) -> boolean`; `HEAD_BYTES = 256 * 1024`; `readPhotoMeta(bytes: Uint8Array) -> Promise<{ wallMs, offsetMin, gps: {lat, lon} | null, thumbnail: Uint8Array | null }>`

Use exifr with `reviveValues: false` so `DateTimeOriginal` stays the raw wall-clock string (exifr would otherwise convert using the PC's time zone). Works on the first `HEAD_BYTES` of a file.

- [ ] **Step 1: Write failing tests** (fixtures from Task 7 helper)

```js
const m = await readPhotoMeta(readFileSync(await makeFixtureJpeg(tmp, 'a.jpg')));
expect(m.wallMs).toBe(Date.UTC(2024,4,1,11,15)); expect(m.offsetMin).toBe(60);
expect(m.gps).toBeNull(); expect([...m.thumbnail.slice(0,2)]).toEqual([0xFF, 0xD8]);
const g = await readPhotoMeta(readFileSync(await makeFixtureJpeg(tmp, 'g.jpg', { gps: { lat: 38.6916, lon: -9.216 } })));
expect(g.gps.lat).toBeCloseTo(38.6916, 5); expect(g.gps.lon).toBeCloseTo(-9.216, 5);
expect((await readPhotoMeta(readFileSync(await makeFixtureJpeg(tmp, 'n.jpg', { noDate: true })))).wallMs).toBeNull();
expect(await readPhotoMeta(new Uint8Array([1,2,3]))).toEqual({ wallMs: null, offsetMin: null, gps: null, thumbnail: null });
expect(isSupported('IMG_1.JPG')).toBe(true); expect(isSupported('a.cr3')).toBe(false);
test.runIf(process.env.TT_REAL_JPEG_DIR)('real JPEG head is enough', ...); // first HEAD_BYTES → wallMs not null, thumbnail not null
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS (and the real-JPEG case with `TT_REAL_JPEG_DIR`).
- [ ] **Step 5: Commit** `feat: read capture time, offset, GPS and thumbnail from JPEG head`

---

### Task 10: Time zone search

**Files:**
- Create: `src/core/timezones.js`, `tests/core/timezones.test.js`

**Interfaces:**
- Produces: `searchZones(query: string, recent: string[] = []) -> Array<{ tz, label }>` (max 20); `zoneLabel(tz) -> string`.

Labels: `"<Country> — <City> (UTC<std>/<dst>)"`, single offset when no DST, minus sign `−` (U+2212), half hours as `+5:30`. Raw `UTC±H[:MM]` queries yield `{ tz: 'UTC+02:00', label: 'UTC+02:00 (fixed)' }`. Country match lists its **main** zones: dedupe the country's zones by (std, dst) offset pair, preferring `PREFERRED_ZONES` (at least `America/New_York`, `America/Chicago`, `America/Denver`, `America/Los_Angeles`, `America/Phoenix`, `America/Anchorage`, `Pacific/Honolulu`), then the package's order; skip deprecated/alias zones. City match searches every zone's city (last IANA segment, `_` → space), case-insensitive. Recent zones that match (or all recent when query is empty) come first. Zones not in `countries-and-timezones` but in `Intl.supportedValuesOf('timeZone')` are searchable by city with label `"<City> (UTC…)"`.

- [ ] **Step 1: Write failing tests**

```js
expect(searchZones('Israel')[0]).toEqual({ tz: 'Asia/Jerusalem', label: 'Israel — Jerusalem (UTC+2/+3)' });
const us = searchZones('United States').map(z => z.tz);
expect(us).toEqual(expect.arrayContaining(['America/New_York','America/Chicago','America/Denver','America/Los_Angeles']));
expect(us.length).toBeLessThanOrEqual(8);
expect(searchZones('new york')[0].tz).toBe('America/New_York');
expect(searchZones('Lisbon')[0]).toEqual({ tz: 'Europe/Lisbon', label: 'Portugal — Lisbon (UTC+0/+1)' });
expect(zoneLabel('Asia/Tokyo')).toBe('Japan — Tokyo (UTC+9)');
expect(zoneLabel('Asia/Kolkata')).toBe('India — Kolkata (UTC+5:30)');
expect(zoneLabel('America/New_York')).toBe('United States — New York (UTC−5/−4)');
expect(searchZones('UTC+2')[0]).toEqual({ tz: 'UTC+02:00', label: 'UTC+02:00 (fixed)' });
expect(searchZones('', ['Europe/Lisbon'])).toEqual([{ tz: 'Europe/Lisbon', label: 'Portugal — Lisbon (UTC+0/+1)' }]);
expect(searchZones('Portugal', ['Atlantic/Azores'])[0].tz).toBe('Atlantic/Azores');
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: offline time zone search by country or city`

---

### Task 11: Place search client

**Files:**
- Create: `src/core/rate-limit.js`, `src/platform/nominatim.js`, `tests/core/rate-limit.test.js`, `tests/core/nominatim.test.js`

**Interfaces:**
- Produces: `createRateLimiter(minIntervalMs, { now = Date.now, sleep }) -> (fn) => Promise` (calls run in order, starts ≥ `minIntervalMs` apart); `USER_AGENT = 'TimelineTagger/0.1 (personal desktop app)'`; `searchPlace(query, { fetch } = {}) -> Promise<Array<{ name, displayName, lat, lon }>>` (default `fetch` from `@tauri-apps/plugin-http`, because a WebView `fetch` cannot set `User-Agent`).

- [ ] **Step 1: Write failing tests**

```js
test('spaces calls 1 s apart', async () => { /* fake clock: 3 calls at t=0 start at 0, 1000, 2000 */ });
test('builds the request', async () => {
  const fetch = vi.fn(async () => ({ ok: true, json: async () => [{ name: 'Belém Tower', display_name: 'Torre de Belém, Lisboa, Portugal', lat: '38.6916', lon: '-9.2160' }] }));
  const r = await searchPlace('Belém Tower', { fetch });
  expect(fetch.mock.calls[0][0]).toBe('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&q=Bel%C3%A9m%20Tower');
  expect(fetch.mock.calls[0][1].headers['User-Agent']).toBe(USER_AGENT);
  expect(r).toEqual([{ name: 'Belém Tower', displayName: 'Torre de Belém, Lisboa, Portugal', lat: 38.6916, lon: -9.216 }]);
});
test('empty name falls back to first part of display_name', ...);
test('blank query returns [] without a request', ...);
test('HTTP error throws Error with the status', ...);
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (module-level limiter at 1000 ms shared by all calls). **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: rate-limited Nominatim place search`

---

### Task 12: App shell and gallery

**Files:**
- Create: `src/platform/storage.js`, `src/platform/photos.js`, `src/ui/state.js`, `src/ui/selection.js`, `src/ui/virtual-grid.js`, `src/ui/toolbar.js`, `src/ui/gallery.js`, `tests/ui/selection.test.js`, `tests/ui/virtual-grid.test.js`
- Modify: `index.html`, `src/main.js`, `src/styles.css`, `src-tauri/capabilities/default.json`

**Interfaces:**
- Consumes: `readPhotoMeta`, `isSupported`, `HEAD_BYTES` (Task 9); `Provenance`, `locationSource`, `statusColor` (Task 5); `selectionLabel`, `tagButtonLabel` (Task 6).
- Produces:
  - `loadSettings() -> Promise<{ lastFolder, timelinePath, recentZones, folderCorrections }>`, `saveSettings(patch)`, `loadProvenance() -> Promise<Provenance>`, `saveProvenance(prov)` (plugin-store files `settings.json`, `provenance.json`)
  - `listPhotos(folder, { onProgress }) -> Promise<Photo[]>` (sorted by `wallMs` then name; concurrency 4; reads `HEAD_BYTES` via fs `open`/`read`); `statFile(path) -> Promise<{ size, mtimeMs }>`; `loadFallbackThumb(path) -> Promise<string>` (full read → `createImageBitmap` resized to 256 px → blob URL)
  - `createState(initial) -> { get(), set(patch), subscribe(fn) -> unsubscribe }`; state: `{ folder, photos, selected: Set<path>, anchor, timeline, timelinePath, folderCorrection, prov, settings, busy, message }`
  - `applyClick(selected, orderedPaths, path, { ctrl, shift }, anchor) -> { selected, anchor }`; `selectAll(orderedPaths) -> Set`
  - `visibleRange({ scrollTop, viewportHeight, rowHeight, columns, count, overscanRows }) -> { start, end }` (end exclusive)

Capabilities: `dialog:allow-open`, `fs:allow-read-dir`, `fs:allow-stat`, `fs:allow-open`, `fs:allow-read`, `fs:allow-read-file`, `fs:allow-read-text-file` with scope `[{ "path": "**" }]` (read-only; a remembered folder must be readable after restart), `store:default`.

Layout per spec: toolbar (folder button showing the path, `selectionLabel`, Tag button using `tagButtonLabel`, disabled when nothing selected), gallery left, map pane right (empty div until Task 14). Thumbnails show a status dot coloured by `statusColor(locationSource(...))`. A visible cell whose photo has `thumbUrl === null` calls `loadFallbackThumb` once (at most 2 at a time) and caches the result on the photo. Selection: click, Ctrl-click toggle, Shift-click range from anchor, Ctrl+A all, Esc clears.

- [ ] **Step 1: Write failing tests**

```js
const P = ['a','b','c','d','e'];
expect([...applyClick(new Set(['a']), P, 'c', {}, 'a').selected]).toEqual(['c']);
expect([...applyClick(new Set(['a']), P, 'c', { ctrl: true }, 'a').selected].sort()).toEqual(['a','c']);
expect([...applyClick(new Set(['a','c']), P, 'c', { ctrl: true }, 'a').selected]).toEqual(['a']);
expect([...applyClick(new Set(['b']), P, 'd', { shift: true }, 'b').selected]).toEqual(['b','c','d']);
expect(applyClick(new Set(), P, 'd', { shift: true }, null).anchor).toBe('d');
expect(visibleRange({ scrollTop: 0, viewportHeight: 400, rowHeight: 200, columns: 4, count: 100, overscanRows: 1 })).toEqual({ start: 0, end: 12 });
expect(visibleRange({ scrollTop: 1000, viewportHeight: 400, rowHeight: 200, columns: 4, count: 30, overscanRows: 1 })).toEqual({ start: 16, end: 30 });
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the pure modules, then storage, photos and the UI. Last folder is reopened on start.
- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Manual check** with `npm run tauri dev` on `private/real-jpegs` plus a copy of a 100+ photo folder: thumbnails appear, scrolling stays smooth, folder with a Hebrew name opens, non-JPEG files are ignored, subfolders ignored, selection gestures work, restart reopens the folder, status dots green for photos that already have GPS.
- [ ] **Step 6: Commit** `feat: folder picker and virtualized gallery with selection`

---

### Task 13: Loading Timeline

**Files:**
- Create: `src/platform/timeline-loader.js`, `src/platform/timeline-worker.js`, `src/ui/timeline-banner.js`
- Modify: `src/main.js`, `src/ui/toolbar.js`

**Interfaces:**
- Consumes: `parseTimeline` (Task 2), storage (Task 12).
- Produces: `loadTimeline(path) -> Promise<TimelineIndex>` (reads text with fs `readTextFile` on the main thread, parses in the worker; rejects with the parser's error); `pickAndLoadTimeline(state) -> Promise<boolean>` (dialog filtered to `*.json`, loads, saves `timelinePath`; false when cancelled).

Behaviour: on start, if `settings.timelinePath` is set, load it once and keep the index in state for the session. If it's unset, missing, or fails to parse, show a banner "Load your Timeline export (Timeline.json)" with a button that calls `pickAndLoadTimeline`, plus the error text when there is one. A toolbar "Replace Timeline…" button calls `pickAndLoadTimeline` (replace, never merge). The banner states the loaded range ("Timeline: 12 Mar 2023 – 28 Nov 2026").

- [ ] **Step 1: Implement.** Add a `timelineRange(index) -> { fromMs, toMs } | null` to `src/core/timeline.js` with a test in `tests/core/timeline.test.js` (`fromMs` = first visit/point time, `toMs` = last; empty index → null). Run it red, implement, run green.
- [ ] **Step 2: Manual check:** first run shows the banner; loading `private/Timeline.json` shows the range and the UI stays responsive while parsing; restart loads it silently; renaming the file then restarting shows the banner with an error; a non-Timeline JSON shows "Unrecognized Timeline format".
- [ ] **Step 3: Commit** `feat: load and replace the Timeline export`

---

### Task 14: Tag flow

**Files:**
- Create: `src/platform/exiftool-tauri.js`, `src/ui/dialog.js`
- Modify: `src/ui/toolbar.js`, `src/main.js`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`

**Interfaces:**
- Consumes: `ExifTool` (Task 7), `applyOps` (Task 8), `makeLocator`, `needsTagConfirmation`, `planTag`, copy (Task 6), `statFile`, `saveProvenance` (Task 12), `pickAndLoadTimeline` (Task 13).
- Produces:
  - `getExifTool() -> Promise<ExifTool>` (lazy singleton; `Command.sidecar('binaries/exiftool', ['-stay_open', 'True', '-@', '-'])`, transport over `child.write`, `stdout`/`stderr` `data` events split into lines; closed on window close)
  - `confirmDialog({ message, choices: Array<{ id, label, default? }> }) -> Promise<id>` (Esc → `'cancel'`; Enter → default; default visually highlighted and focused)
  - `runTag(state) -> Promise<void>`

Config: `bundle.externalBin: ["binaries/exiftool"]`, `bundle.resources: { "binaries/exiftool_files/": "exiftool_files/" }` so ExifTool finds its Perl runtime beside the sidecar. Capability `shell:allow-spawn` and `shell:allow-stdin-write` for sidecar `binaries/exiftool` with `args: true`.

`runTag`: no Timeline → `pickAndLoadTimeline`, stop if cancelled. `affected = needsTagConfirmation(selected)`; if any, `confirmDialog({ message: confirmMessage(affected.length, selected.length), choices: [{ id: 'all', label: 'Overwrite all' }, { id: 'without', label: 'Tag only the ones without a location', default: true }, { id: 'cancel', label: 'Cancel' }] })`. `planTag` → `applyOps` with progress in the toolbar ("Tagging 12 of 48…", Tag button disabled) → `saveProvenance` → message `tagSummary({ ...counts, failed })`; failed file names listed in a details popover.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Sidecar check:** `npm run tauri dev`, tag one copied photo; confirm it gets GPS (`exiftool -n -GPSLatitude -GPSLongitude <file>`), no `_original` file appears, and the dot turns green.
- [ ] **Step 3: Manual flow check** on a copy of a real trip folder: untagged photos get tagged with no popup; a photo with pre-existing GPS triggers "1 of N already has a location" with the middle option focused; Cancel writes nothing; a Timeline-tagged photo re-tags silently; a read-only file shows in "could not be written"; restart keeps green dots and still re-tags silently (provenance re-keyed).
- [ ] **Step 4: Commit** `feat: one-button tagging via ExifTool sidecar`

---

### Task 15: Map panel and pin drag

**Files:**
- Create: `src/ui/pins.js`, `src/ui/map.js`, `tests/ui/pins.test.js`
- Modify: `src/main.js`, `src/styles.css`

**Interfaces:**
- Consumes: state (Task 12), `applyOps` (Task 8), `getExifTool` (Task 14), `statusColor`/`locationSource` (Task 5).
- Produces: `pinsToShow(photos, selected) -> Photo[]` (photos with gps among the selected; all photos with gps when nothing is selected); `mountMap(el, state) -> { showSearchResult({ lat, lon, name }), clearSearchResult() }`.

Leaflet with `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, OSM attribution. Pins as circle markers coloured like the status dots; refit bounds (max zoom 16) when the pin set changes. Clicking a pin selects only that photo. When exactly one photo is selected its pin is a draggable marker; on drop, `applyOps([{ photo, kind: 'write', lat, lon, source: 'manual' }])`, save provenance, message "Location set". Failure → move the pin back and show the error.

- [ ] **Step 1: Write failing tests**

```js
expect(pinsToShow([A_gps, B_nogps, C_gps], new Set())).toEqual([A_gps, C_gps]);
expect(pinsToShow([A_gps, B_nogps, C_gps], new Set([B_nogps.path, C_gps.path]))).toEqual([C_gps]);
expect(pinsToShow([A_gps], new Set([B_nogps.path]))).toEqual([]);
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Manual check:** tiles load (if OSM returns "Access blocked", set the tile layer's `referrerPolicy: 'strict-origin-when-cross-origin'` and re-check); pins follow selection; drag is only possible with exactly one selected; dropped location persists and the dot turns blue; a later Tag run on that photo asks first.
- [ ] **Step 6: Commit** `feat: map with selection-aware pins and drag to fix`

---

### Task 16: Clock correction panel

**Files:**
- Create: `src/ui/correction-panel.js`
- Modify: `src/main.js`, `src/ui/gallery.js`

**Interfaces:**
- Consumes: `searchZones`, `zoneLabel` (Task 10); `parseDrift`, `formatDrift`, `DEFAULT_CORRECTION` (Task 3); storage (Task 12); `Provenance.set` (Task 5).
- Produces: `mountCorrectionPanel(el, state)`.

Under the map: camera time zone picker (text input; typing shows `searchZones(query, settings.recentZones)`; first option always "Follows local time"; choosing a zone stores `{ mode: 'fixed', tz }` and pushes it to the front of `recentZones`, max 5) and a drift input (`parseDrift` on blur/Enter; invalid text reverts and shows the hint "e.g. +20 min or −2 h"). These edit the folder correction, saved to `settings.folderCorrections[folder]`. With photos selected, "Apply to 3 selected" stores the current values as each photo's `correction` override in provenance, and "Use folder setting" clears it. Thumbnails with an override show a small clock badge. Changing a correction never writes photos; the user presses Tag to re-tag.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Manual check:** on a copy of a trip folder, set drift "+20 min" and re-tag — locations move and no popup appears for Timeline-tagged photos; a photo that loses its match turns red and the summary says "1 location removed"; set zone "Israel" on a folder shot on home time abroad and re-tag; apply an override to two photos and confirm only they move; folder setting survives restart.
- [ ] **Step 3: Commit** `feat: per-folder and per-photo clock correction`

---

### Task 17: Place search and bulk set

**Files:**
- Create: `src/ui/search-panel.js`
- Modify: `src/main.js`, `src/ui/map.js`, `src-tauri/capabilities/default.json`

**Interfaces:**
- Consumes: `searchPlace` (Task 11); `needsSetConfirmation`, `planBulkSet`, `confirmMessage`, `setButtonLabel`, `setOnlyWithoutLabel`, `setDone` (Task 6); `applyOps` (Task 8); `confirmDialog` (Task 14); `showSearchResult` (Task 15).
- Produces: `mountSearchPanel(el, state, map)`.

Capability: `http:default` with allow `[{ "url": "https://nominatim.openstreetmap.org/*" }]`.

Search box above the map; searches on Enter only; results in a dropdown; picking one calls `map.showSearchResult` and shows the button `setButtonLabel(selected.length, result.name)` (disabled with no selection). Pressing it: `affected = needsSetConfirmation(selected)`; if any, `confirmDialog({ message: confirmMessage(affected.length, selected.length), choices: [{ id: 'all', label: 'Overwrite all' }, { id: 'without', label: setOnlyWithoutLabel(selected.length - affected.length), default: true }, { id: 'cancel', label: 'Cancel' }] })`; then `planBulkSet` → `applyOps` → save provenance → message `setDone(done)`. Offline/HTTP errors show "Search needs an internet connection" / the error, and tagging keeps working.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Manual check:** "Belém Tower" + Enter returns results; typing without Enter sends nothing (devtools network); rapid Enters are spaced ≥1 s; set 12 photos with 4 already located → "4 of 12 already have a location" and "Set only the 8 without a location" is focused; result "8 photos set", dots blue; Wi-Fi off → error message, Tag still works.
- [ ] **Step 3: Commit** `feat: place search with bulk set`

---

### Task 18: Tune on real data, acceptance, installer

**Files:**
- Modify: `src/core/match.js` (only if gaps change), `README.md`

- [ ] **Step 1: Tune gaps.** On a copy of a real trip folder with the user's Timeline, tag everything and review with the user the photos reported as "no Timeline data" and those placed by interpolation/nearest. Adjust `DEFAULT_GAPS` only if the user agrees; update the Task 4 tests to the new values and run `npm test` → PASS.
- [ ] **Step 2: Acceptance walk-through** against the spec's Goals list: open folder → gallery + map; select and tag in one press; map shows selected pins / all pins; drag, clock correction re-tag, and search bulk set each fix a location; a 100+ photo folder tags without UI freezes. Note anything that fails and fix it before continuing.
- [ ] **Step 3: Build** `npm run tauri build`. Install the NSIS installer, run the installed app, tag one copied photo (proves `exiftool_files` was bundled beside the sidecar). Record installer size and idle memory in `README.md`.
- [ ] **Step 4: Run** `npm test` → all PASS; `git status` shows nothing under `private/` or any `Timeline*.json`.
- [ ] **Step 5: Commit** `chore: tune matching gaps and document build`

---

## Addendum (2026-11-30): user requests after Task 17

The user asked for three changes before running the acceptance checklist. These decisions are the user's own and override the spec's non-goal "Undo history":
- Undo and redo for photo writes **and** correction changes, with toolbar buttons and Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y.
- History lasts for the current session and folder only.
- Pinch must work on both touchpad and touchscreen. On the map it zooms; in the gallery it resizes thumbnails.
- Opening a folder must show feedback and photos immediately.

### Task 19: Progressive folder loading

**Files:**
- Modify: `src/platform/photos.js`, `src/main.js`, `src/ui/gallery.js`, `src/ui/toolbar.js`, `src/styles.css`
- Test: `tests/ui/*.test.js` for pure helpers

**Interfaces:**
- Produces: `listPhotos(folder, { onListed(photos), onPhoto(photo, index), onProgress })`.
  - `onListed` fires right after `readDir` with placeholder photos sorted by name: `{ path, name, size: null, mtimeMs: null, wallMs: null, offsetMin: null, gps: null, thumbUrl: null, loading: true }`.
  - Each placeholder is then filled **in place** (the same object, with `loading` set to false) and `onPhoto` fires.
  - The final `comparePhotos` sort runs once, after all photos are filled.
  - The return value is unchanged.

Behaviour:
- The gallery shows the new folder's tiles at once: a placeholder first, then the thumbnail as it arrives.
- A visible progress indicator in the gallery reads "Reading photos… 12 of 48".
- State updates are batched to at most one every 100 ms.
- Tag, Set and drag stay disabled until loading finishes (`busy`). Selection is allowed while loading.
- Speed:
  - Read the first 64 KB of each file (an EXIF APP1 segment is at most 64 KB). Only re-read at `HEAD_BYTES` (256 KB) when the 64 KB read yields no date or no thumbnail.
  - Cut the file calls per photo where possible (e.g. take size and mtime from the open handle's `stat()`, or skip `stat` if `readDir` already provides them).
  - Report the calls per photo before and after.
- The `openSeq` stale-open guard stays.
- Pure helpers (batching, placeholder creation, the head-size decision) get unit tests.
- Measure before and after on `private/test-copy` (32 files): time to first tiles and total time, in Node, through the same core code where possible. Report the numbers.

### Task 20: Pinch to zoom (map and gallery)

**Files:**
- Modify: `src/ui/map.js`, `src/ui/gallery.js`, `src/ui/virtual-grid.js`, `src/styles.css`, `src/platform/storage.js` (the `thumbSize` setting), possibly `src-tauri/tauri.conf.json`
- Test: `tests/ui/*.test.js` for pure helpers

Behaviour:
- **Find out first why pinch doesn't reach the map**, with evidence:
  - Check how wry and Tauri set up WebView2 pinch zoom and browser accelerator keys (the sources are in `~/.cargo/registry`).
  - Check the Tauri window config options (e.g. `zoomHotkeysEnabled`).
  - Check whether a CSS `touch-action` or a document-level wheel/touch handler swallows the events.
  - Report the cause before fixing.
- **Map:**
  - Touchpad pinch arrives as `wheel` events with `ctrlKey: true`. Touchscreen pinch arrives as pointer or touch events, which Leaflet's `touchZoom` handles.
  - Make both zoom the map smoothly. Touchpad pinch must not feel sluggish: handle ctrl+wheel with proportional zoom.
  - The whole page must never zoom.
- **Gallery:**
  - Touchpad pinch (ctrl+wheel), mouse ctrl+wheel, and a two-finger touchscreen pinch all change the thumbnail cell size. The touchscreen pinch uses pointer events, with `touch-action: pan-y` on the gallery so one-finger vertical scrolling still works.
  - The size is clamped to 80–320 px and saved to settings as `thumbSize`.
  - The scroll position stays anchored to the photo under the pinch.
- Pure helpers (size step and clamp, scroll anchoring) get unit tests.
- The real gesture check is left to the user's acceptance pass.

### Task 21: Undo and redo

**Files:**
- Create: `src/core/history.js`, `tests/core/history.test.js`
- Modify: `src/core/apply.js` (restore op), `src/core/provenance.js` (`delete`, if missing), `src/ui/run-writes.js`, `src/ui/map.js`, `src/ui/correction-panel.js`, `src/ui/toolbar.js`, `src/main.js`

**Interfaces:**
- `src/core/history.js` (pure):
  - `createHistory({ limit = 50 }) -> { push(record), canUndo(), canRedo(), peekUndo(), peekRedo(), markUndone(), markRedone(), clear() }`. Pushing a new record clears the redo stack.
  - Photos record: `{ kind: 'photos', label, folder, items: [{ path, before: { gps, entry, size, mtimeMs }, after: { gps, entry, size, mtimeMs } }] }`. `entry` is a deep clone of the provenance entry, or `undefined`.
    - `captureBefore(photos, prov)` snapshots the photos before a write.
    - `finishRecord(label, folder, beforeSnapshots, photos, prov, succeededPaths)` builds the record. Only successfully written photos become items, and a record with no items isn't pushed.
  - `planRestore(record, direction: 'undo' | 'redo', photosByPath) -> { ops, skipped: [{ path, reason }] }`.
    - Target state: `before` for undo, `after` for redo.
    - A photo is skipped and reported when its current `size`/`mtimeMs` doesn't match the opposite snapshot (meaning the file changed outside the app), or when it isn't in the current folder.
  - Correction record: `{ kind: 'correction', label, folder, before: { folderCorrection, overrides: { [path]: correction | undefined } }, after: { … } }`. Undo and redo change settings and provenance only, never photos.
- `src/core/apply.js` gains op `{ photo, kind: 'restore', gps: {lat, lon} | null, entry }`:
  - It writes `gps` (with `gpsWriteArgs`) or removes it (with `gpsRemoveArgs`).
  - It then re-keys provenance and sets the entry to exactly `entry`. When `entry` is undefined it deletes the entry.

Behaviour:
- Every photo-writing action pushes one record: a Tag run, a bulk set and a pin drag. The pin drag moves onto `withWriteLock` + `runWrites` so it shares the lock and the recording.
- Every correction change pushes one record: a folder zone or drift change, "Apply to N selected", and "Use folder setting".
- Toolbar Undo and Redo buttons have titles that name the action, e.g. "Undo: Tag 31 photos". They are disabled when unavailable or while busy/tagging.
- Shortcuts: Ctrl+Z undoes; Ctrl+Shift+Z and Ctrl+Y redo. They are ignored while focus is in a text input.
- Photo undo and redo run through `withWriteLock` + `runWrites`, with progress "Undoing 3 of 31…" / "Redoing 3 of 31…".
  - Messages: "Undid: Tag 31 photos" / "Redid: …", plus "N skipped (changed since)" and "N could not be written" when they apply.
  - A redo after an undo puts back exactly the state the action produced, including provenance.
- History is cleared when the folder changes. It isn't persisted.
- Precision: restoring a previous location rewrites the decimal value exifr read, within about 1e-7°. That is accepted; state it in the report.
- TDD for `history.js`, `planRestore`, and the restore op. The restore op is tested with real ExifTool on a fixture: write, then undo, gives the previous GPS (or none), exactly the previous provenance, and NON_GPS unchanged. Redo gives the written state again.
