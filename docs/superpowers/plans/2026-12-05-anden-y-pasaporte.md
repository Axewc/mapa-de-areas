# Andén y Pasaporte Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The departures-board look reaches Entrada, Hoy, Elegir meta and the end of a session. Each station you visit leaves a stamp in a passport, and the result, a stamp or the passport can be shared as an image, with a link preview for each area (that has a line), station and line.

**Architecture:**
- **Pure logic in `js/core.js`, unit-tested:** stamps, rings, passport order, `?ref` parsing, share URLs and `SITE_URL`. Stamps are derived from the existing state, so the state schema does not change.
- **Rendering:** stamp SVGs in a new `js/sellos.js`, the Pasaporte screen in `js/pantallas-pasaporte.js`, and canvas share images in `js/compartir.js`.
- **Link previews:** a Node tool, `tools/generar-compartir.mjs`, pre-renders 58 static pages plus their PNG previews with Playwright. It reuses `compartir.js` inside `index.html` to draw them.

**Tech Stack:**
- Classic ES5 scripts, no build. The site opens from `file://`.
- `node --test` for unit tests; Playwright (preinstalled Chromium) for e2e and for generating the previews.
- Vercel serves the folder as-is.

**Spec:** `docs/superpowers/specs/2026-12-01-anden-y-pasaporte-design.md`; shared goals and anti-goals are in `docs/superpowers/specs/2026-12-01-mapa-navegable-design.md`.

## Global Constraints

- **Code and dependencies:** classic ES5 only (`var`, `function`; no arrow functions, `let`, modules or template literals) in `js/`. No new client dependencies and no build step. `index.html` must still work from `file://`.
- **Exports:** every `js/` file that holds pure logic ends with `if (typeof module !== 'undefined') module.exports = {...}`.
- **Privacy:**
  - Nothing asks for an account.
  - "Sin cuenta, nada sale de tu dispositivo."
  - `?ref` is never stored or sent anywhere.
  - Share images and pages carry no email and no name.
- **State:** no changes to `mapa.v2`, `mergeState` or Supabase. Stamps are always derived with `stampsOf`.
- **Stamps are never lost or taken away.** A stamp is ink when the station is visited (`isVisited`) and gold when all 6 items are in box ≥ 4. A line stamp appears when all its stations have a stamp.
- **Motion:** split-flap and the stamping animation only under `@media (prefers-reduced-motion: no-preference)`; without that, the final state is shown statically.
- **Accessibility:**
  - 0 axe violations.
  - Keyboard access to everything, with targets ≥ 44 px.
  - Board text is real text, not images.
  - Stamp level is distinguishable without color (gold has a second inner ring and the text "dorado" in its accessible name).
- **Copy, in Spanish (Mexico), exact:**
  - board titles `SALIDAS`, `PRÓXIMA SALIDA`;
  - button `Abordar`;
  - ref banner `Alguien salió {área}. ¿Y tú?` for areas, `Alguien selló {estación}. ¿Y tú?` for stations, `Alguien completó la L{n} · {puesto}. ¿Y tú?` for lines;
  - session close heading `Llegaste a {estación}`;
  - buttons `Compartir sello`, `Compartir resultado`, `Compartir pasaporte`, `Compartir línea`.
- **`SITE_URL`** is defined once, in `js/core.js`, with the provisional value `'https://mapa-de-areas.vercel.app'` (no domain yet; the README says how to change it and regenerate).
- **Preview pages:** `r/<área>.html` for the 8 areas that have a line (`inv` has none, so the spec's 59 becomes 58), `s/<estación>.html` (38), `l/<línea>.html` (12). Each has `<meta name="robots" content="noindex">` and redirects to `/?ref=<kind>-<id>`. Images are 1200×630 at `og/<kind>-<id>.png` and are committed. `vercel.json` sets `{"cleanUrls": true}`.
- **Share images:** canvas 1080×1920. Share with `navigator.share({ files })` when `navigator.canShare({ files })` is true; otherwise download the PNG and copy the link.

## Review Focus

- **A hostile or broken `?ref`** (unknown id, `ref=` empty, `%3Cscript%3E`, repeated `ref`, uppercase, `s-` with no id) gives no banner and no error, and the app starts normally. Tests go in Task 1 (unit) and Task 2 (e2e).
- **A gold station that later gets an answer wrong** drops to box 1 and shows as ink again. It must never show as missing: box ≥ 1 keeps it visited. Tests go in Task 1.
- **Stations that no line passes through, and stations missing from `ESTACIONES`,** still draw a valid stamp: one neutral `--ink` ring, and no crash in `stampsOf`, the Pasaporte or the share card. Tests go in Task 1 and Task 4.
- **Progress that arrives from the cloud sync in the middle of a session** must not be announced as a stamp "won in this session." Tests go in Task 5.
- **Share in browsers without `navigator.share`, or where the user cancels the sheet:**
  - no `navigator.share`, or `canShare` false: download plus copy, with a status message;
  - the user cancels (`AbortError`): no error message and no download.
  Tests go in Task 6.

---

### Task 1: Stamps, rings, refs and share URLs in core

**Files:**
- Modify: `js/core.js` (new functions before the exports at `:861`; add them to the exports)
- Test: `tests/core.test.mjs`

**Interfaces:**
- Produces:
  - `SITE_URL` (string constant).
  - `stampsOf(state, lines, stations) -> { stations: { [stationId]: 'ink'|'gold' }, lines: { [lineId]: true } }`. Only stamped entries are present. A line counts only stations that exist in `stations`; a line with no existing stations is never stamped.
  - `newStamps(before, after) -> Array<{ kind: 'station'|'line', id: string, level?: 'ink'|'gold' }>`. Both arguments are `stampsOf` results. It returns stations that are new or went from ink to gold (in the key order of `after.stations`), then new lines (in the key order of `after.lines`). Lines carry no `level`.
  - `stampRings(stationId, lines) -> string[]`. The color classes (`'l1'`…`'l12'`) of lines whose `stations` include the id, sorted by `n`. Returns `[]` when no line passes.
  - `passportOrder(goalLine, stations) -> string[]`. The stations of `goalLine` that exist in `stations`, in line order, then the remaining keys of `stations` in object order. With `goalLine` null, just the object order.
  - `parseRef(search, areas, stations, lines) -> { kind: 'r'|'s'|'l', id: string } | null`. `search` is `location.search` (`''` or `'?…'`). It uses the first `ref` param only, and the value must match `/^(r|s|l)-([a-z0-9-]{1,40})$/` exactly (case-sensitive). The id must exist: `areas[id]` for `r` but excluding areas with no line (`lineForArea(id, lines) === null`), `stations[id]` for `s`, and a line with that `id` for `l`. Never throws.
  - `refHeadline(ref, areas, stations, lines) -> string` with the exact copy from Global Constraints (area `name`, station `name`, line `n` and `title`).
  - `shareUrl(ref) -> string`, equal to `SITE_URL + '/' + ref.kind + '/' + ref.id`.

- [ ] **Step 1: Write failing tests in `tests/core.test.mjs`** (load `LINEAS`, `ESTACIONES`, `AREAS` the way the file already does):

```js
test('stampsOf: ink when visited, gold when all six in box >= 4', () => {
  const s = emptyState();
  for (const id of itemIds(ESTACIONES.git)) s.items[id] = { b: 1, due: '2026-12-05', t: 1 };
  assert.deepEqual(stampsOf(s, LINEAS, ESTACIONES).stations, { git: 'ink' });
  for (const id of itemIds(ESTACIONES.git)) s.items[id] = { b: 4, due: '2026-12-05', t: 1 };
  assert.equal(stampsOf(s, LINEAS, ESTACIONES).stations.git, 'gold');
  s.items['git.5'] = { b: 1, due: '2026-12-05', t: 2, ok: false }; // error later: back to ink, never missing
  assert.equal(stampsOf(s, LINEAS, ESTACIONES).stations.git, 'ink');
  s.items['git.5'] = { b: 0 }; // box 0: not visited
  assert.equal(stampsOf(s, LINEAS, ESTACIONES).stations.git, undefined);
});
test('stampsOf: line stamp when every existing station has a stamp', () => {
  const s = emptyState(), l1 = LINEAS.find(l => l.id === 'edar-dev-jr');
  for (const st of l1.stations) for (const id of itemIds(ESTACIONES[st])) s.items[id] = { b: 1, due: 'x', t: 1 };
  assert.equal(stampsOf(s, LINEAS, ESTACIONES).lines['edar-dev-jr'], true);
  const fake = [{ id: 'vacia', n: 99, color: 'l1', stations: ['no-existe'] }];
  assert.deepEqual(stampsOf(s, fake, ESTACIONES).lines, {});
});
test('newStamps: new stations, upgrades to gold, new lines; nothing for equal input', () => {
  const a = { stations: { git: 'ink' }, lines: {} };
  const b = { stations: { git: 'gold', sql: 'ink' }, lines: { 'edar-dev-jr': true } };
  assert.deepEqual(newStamps(a, b), [
    { kind: 'station', id: 'git', level: 'gold' }, { kind: 'station', id: 'sql', level: 'ink' },
    { kind: 'line', id: 'edar-dev-jr' }]);
  assert.deepEqual(newStamps(b, b), []);
  assert.deepEqual(newStamps(b, a), []); // going down never counts
});
test('stampRings: colors of lines through a station, by n', () => {
  const r = stampRings('sql', LINEAS);
  assert.ok(r.length >= 2);
  assert.deepEqual(r, r.slice().sort((x, y) => +x.slice(1) - +y.slice(1)));
  assert.deepEqual(stampRings('no-existe', LINEAS), []);
});
test('passportOrder: goal line first, then the rest, 38 unique', () => {
  const l1 = LINEAS.find(l => l.id === 'edar-dev-jr');
  const o = passportOrder(l1, ESTACIONES);
  assert.deepEqual(o.slice(0, 5), l1.stations);
  assert.equal(o.length, 38); assert.equal(new Set(o).size, 38);
  assert.deepEqual(passportOrder(null, ESTACIONES), Object.keys(ESTACIONES));
});
test('parseRef: valid refs', () => {
  assert.deepEqual(parseRef('?ref=r-dat', AREAS, ESTACIONES, LINEAS), { kind: 'r', id: 'dat' });
  assert.deepEqual(parseRef('?x=1&ref=s-sql', AREAS, ESTACIONES, LINEAS), { kind: 's', id: 'sql' });
  assert.deepEqual(parseRef('?ref=l-edar-dev-jr', AREAS, ESTACIONES, LINEAS), { kind: 'l', id: 'edar-dev-jr' });
});
test('parseRef: anything else is null and never throws', () => {
  for (const q of ['', '?', '?ref=', '?ref=s-', '?ref=S-SQL', '?ref=s-nada', '?ref=r-inv', '?ref=%3Cscript%3E',
    '?ref=s-sql%22', '?ref=x-sql', '?ref=%E0%A4%A', '?ref=l-' + 'a'.repeat(41)])
    assert.equal(parseRef(q, AREAS, ESTACIONES, LINEAS), null, q);
  assert.deepEqual(parseRef('?ref=s-sql&ref=r-dat', AREAS, ESTACIONES, LINEAS), { kind: 's', id: 'sql' });
});
test('refHeadline and shareUrl', () => {
  assert.equal(refHeadline({ kind: 'r', id: 'dat' }, AREAS, ESTACIONES, LINEAS), 'Alguien salió Analítica e ingeniería de datos. ¿Y tú?');
  assert.equal(refHeadline({ kind: 's', id: 'git' }, AREAS, ESTACIONES, LINEAS), 'Alguien selló Git. ¿Y tú?');
  assert.equal(refHeadline({ kind: 'l', id: 'edar-dev-jr' }, AREAS, ESTACIONES, LINEAS), 'Alguien completó la L1 · Desarrollador de Software Jr. ¿Y tú?');
  assert.equal(shareUrl({ kind: 's', id: 'sql' }), SITE_URL + '/s/sql');
});
```

The `l` headline must not double the final period: when the title already ends in `.`, add no extra `.`.

- [ ] **Step 2: Run and confirm failure.** Run `node --test tests/core.test.mjs`. Expected: FAIL (`stampsOf is not a function`, and so on).
- [ ] **Step 3: Implement the functions in `js/core.js`** with the signatures above and add them to `module.exports`. `parseRef` splits `search` on `&` after the leading `?` and decodes the value with `decodeURIComponent` inside `try/catch` (return `null` on error).
- [ ] **Step 4: Run all unit tests.** Run `node --test tests/*.test.mjs`. Expected: all pass (203 + the new ones).
- [ ] **Step 5: Commit** `js/core.js` and `tests/core.test.mjs` with the message "Sellos, anillos, ref y enlaces para compartir en core".

---

### Task 2: Board component, SALIDAS on Entrada, and `?ref` banner

**Files:**
- Modify:
  - `css/app.css`: the `.board` block next to the other components, and the split-flap inside the `no-preference` block at `:452`;
  - `js/ui.js`: `board()`;
  - `js/pantallas-descubre.js:15-31` (`renderEntrada`);
  - `js/app.js:161-170` (`renderInicio`, boot).
- Test:
  - `tests/e2e.cjs`: new `andenScenarios(browser)`, `E2E_ONLY=anden` branch at `:2581`, a call in the main flow near `:3074`;
  - `openHome` option `query` appended to `INDEX_URL` in `page.goto` (`:79`).

**Interfaces:**
- Consumes: `parseRef`, `refHeadline` (Task 1).
- Produces, all of which later tasks use:
  - `board(title, rows, opts) -> HTMLElement` in `js/ui.js`.
    - `title` is a string, rendered as an `h2.board-title` with `id` from `opts.id`.
    - `rows` is an `Array<{ lead: string, text: string, tail?: string, color?: 'l1'…'l12', onClick?: function, id?: string }>`, rendered as a `ul.board-rows` of `li`. A row with `onClick` is a `button.board-row` (≥ 44 px); otherwise it is a `div.board-row`.
    - `lead` is the mono yellow column (time / L#), `text` the main text, and `tail` the right column.
    - `opts.flap` (boolean) adds the `.flap` class so CSS animates each row once on insert.
  - `.board` CSS:
    - background `var(--ink)`, row text `var(--mark)` in `var(--f-mono)`, `tail` in a muted mono;
    - in dark mode it uses a slightly lifted panel, so it reads as a board and not a hole: `#0B0F0E` with a 1 px `var(--line)` border;
    - contrast ≥ 4.5:1 for all text.
  - `#ref-banner` (`p` inside a `.board` with role `status`) is shown on the screen the app opens on at boot. It has a button `Hacer el cuestionario` (`#ref-quiz`) that calls `startQuiz()`.

- [ ] **Step 1: Write the failing e2e in `andenScenarios`.**
  - Entrada (no state):
    - `#s-entrada .board .board-title` has text `SALIDAS`;
    - two `button.board-row` exist with the old door texts `No sé qué área me va` and `Ya sé qué quiero`, and they open the quiz and Elegir meta;
    - `.line-strip` has 12 `li` with classes `l1`…`l12`, each with an `aria-label` `L{n} · {title}`.
  - `?ref=r-dat`:
    - `#ref-banner` text equals `Alguien salió Analítica e ingeniería de datos. ¿Y tú?`;
    - `#ref-quiz` opens the quiz;
    - after boot, `localStorage` has no key or value containing `ref`.
  - `?ref=s-nada` and `?ref=%3Cscript%3E`: no `#ref-banner`, no `pageerror`.
  - With a goal set (Hoy opens) and `?ref=s-sql`, the banner shows on Hoy with `Alguien selló SQL. ¿Y tú?`.
  - Reduced motion: no `.board-row` has a running animation (`getAnimations().length === 0`).
- [ ] **Step 2: Run and confirm failure.** Run `E2E_ONLY=anden node tests/e2e.cjs`. Expected: FAIL at the first assertion.
- [ ] **Step 3: Implement.**
  - `board()` and the CSS as specified.
  - `renderEntrada` replaces `.doors` with `board('SALIDAS', [...2 rows], { flap: true, id: 'salidas-h' })` and adds `.line-strip`, a `ul` of 12 colored chips, `L{n}` visible, title in `aria-label`, not interactive.
  - The `doorButton` ids `door-quiz` and `door-goal` stay on the new row buttons, so existing tests still find them.
  - At boot, `var REF = parseRef(location.search, AREAS, ESTACIONES, LINEAS)` is read once, and `renderInicio` puts the banner on top of whichever screen it opens.
  - The banner disappears after the first navigation and is never written to storage.
- [ ] **Step 4: Run the new group and the regressions.** Run `E2E_ONLY=anden node tests/e2e.cjs && E2E_ONLY=entrada node tests/e2e.cjs && E2E_ONLY=descubre node tests/e2e.cjs`. Expected: all OK.
- [ ] **Step 5: Commit** with the message "Tablero de andén: SALIDAS en la entrada y aviso de ?ref".

---

### Task 3: PRÓXIMA SALIDA on Hoy, and departures list on Elegir meta

**Files:**
- Modify:
  - `js/pantallas-estudio.js`: `renderHoy` `:160-226`, `miniLine` `:102-158`, `renderPick` `:26-70`;
  - `css/app.css`.
- Test: `tests/e2e.cjs` (`andenScenarios`, plus existing Hoy/pick assertions updated only where text changed).

**Interfaces:**
- Consumes:
  - `board()` from Task 2;
  - `stampsOf` from Task 1;
  - `describeSession(cards, stations)` and `buildSession(...)` from `js/core.js`.
- Produces:
  - The goal stamps row, which Task 4 later fills with `stampSvg`: a `ul.goal-stamps` with one `li` per goal station, class `ink`, `gold` or `none`, and an `aria-label` `{estación}: sello de tinta`, `sello dorado` or `sin sello`.
  - `#hoy-abordar` is the button that starts the session. It replaces `.session-cta` and keeps its handler, plus `.session-cta` as a second class so existing tests keep working.

- [ ] **Step 1: Write the failing e2e.**
  - Hoy with a goal and due cards:
    - `#s-hoy .board-title` = `PRÓXIMA SALIDA`;
    - the board row text equals `describeSession(...)`'s string (read the same string through `page.evaluate` with the same globals);
    - `#hoy-abordar` has text `Abordar` and opens `#s-sesion`.
  - The route strip `.mini-nodes` contains exactly one `.mini-train` (`aria-hidden`), positioned on the `now` node.
  - With `allDoneState` there is no `.mini-train`; the train sits on the last node with class `arrived` instead.
  - `.goal-stamps li` count equals the goal's station count, and the classes match `stampsOf` for `progressState`.
  - Elegir meta: each `button.line-card` contains `.lc-dots` with one dot per station (`.dot.ink`, `.dot.gold` or `.dot`) and an `aria-label` on the dots group `{k} de {n} estaciones con sello`. L#, title, company and level are still present.
- [ ] **Step 2: Run and confirm failure.** Run `E2E_ONLY=anden node tests/e2e.cjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Hoy:** the PRÓXIMA SALIDA board has a row with lead `L{n}`, text from `describeSession` and tail `{min} min`, followed by `#hoy-abordar`. It shows only when the session has cards; the existing "Estás al día" stays otherwise.
  - **Route strip:** `.mini-train` inside `miniLine` is a small 3-car CSS train (`--ink` cab with `--mark` front, cars with a `--lc` stripe). It moves across only under `no-preference`; under reduced motion it is static.
  - **Goal stamps row:** the `.goal-stamps` row goes under the goal card.
  - **Elegir meta:** `renderPick` rows gain a left color stripe (`border-inline-start: 6px solid var(--lc)`), the mono `L#` and `.lc-dots`.
- [ ] **Step 4: Run tests.** Run `E2E_ONLY=anden node tests/e2e.cjs && node tests/e2e.cjs`. Expected: OK. Update an existing assertion only if it asserted removed copy, and name each one in the report.
- [ ] **Step 5: Commit** with the message "Hoy con PRÓXIMA SALIDA y Abordar; Elegir meta como lista de salidas".

---

### Task 4: Stamp SVG and the Pasaporte screen

**Files:**
- Create:
  - `js/sellos.js`, which defines `stampSvg` and is loaded in `index.html` before the `pantallas-*` scripts;
  - `js/pantallas-pasaporte.js`.
- Modify:
  - `index.html`: add `<section id="s-pasaporte" class="hub" hidden>` and the two script tags before `app.js`;
  - `js/ui.js:36-40`: `TAB_OF.pasaporte = 'yo'`, `SCREEN_TITLE.pasaporte = 'Pasaporte'`;
  - `js/app.js:116-126`: the `refreshScreen` branch;
  - `js/pantallas-cuenta.js:155-190`: the Yo entry after the goal card;
  - `js/pantallas-estudio.js`: the Hoy entry next to `.goal-stamps`, and `.goal-stamps li` now renders `stampSvg`;
  - `css/app.css`.
- Test: `tests/e2e.cjs` (`andenScenarios`).

**Interfaces:**
- Consumes: `stampsOf`, `stampRings`, `passportOrder` (Task 1); `.goal-stamps` (Task 3).
- Produces:
  - `stampSvg(stationId, level, opts) -> SVGElement`.
    - `level` is `'ink'|'gold'|'none'`; `opts.size` is CSS px, default 96.
    - Deterministic for the same input. Built with `elNS`, with `role="img"` and an `aria-label` of `{nombre}: sello de tinta`, `sello dorado` or `sin sello`.
    - **Shape:**
      - an outer ring in `--ink`;
      - one concentric ring per `stampRings` color (`stroke: var(--lN)`), or one neutral `--ink` ring if there are none;
      - the station name in mono uppercase on a circular path;
      - gold adds a second inner ring in `--mark`, with fill `--mark` at 25 %;
      - `none` is a dashed outline only.
    - Rotation is a deterministic function of the station id (a char-code sum mod 360, within ±8°).
  - `renderPasaporte(keep)`:
    - heading `Pasaporte`;
    - counter `{k} de 38 sellos`;
    - line-stamp row: the 12 `L{n}` chips, filled when the line is stamped;
    - grid of 38 `stampSvg` in `passportOrder(goalLine, ESTACIONES)` order;
    - ends with `show('pasaporte', keep)`.
    - The `Compartir pasaporte` button slot is `#pas-share`, an empty `div` that Task 6 fills.

- [ ] **Step 1: Write the failing e2e.**
  - From Yo, a link or button `Pasaporte` opens `#s-pasaporte`, and the tab `yo` is `aria-current`.
  - From Hoy, the same entry exists next to the goal stamps.
  - With `progressState`:
    - 38 `svg[role=img]` are shown;
    - the first N `aria-label`s are the goal stations in line order;
    - the counter text matches the number of `ink` plus `gold` stamps;
    - a station that no line passes through (choose one with `stampRings(...).length === 0` through `page.evaluate`; skip with a log if none) renders without error.
  - Rendering the same state twice gives the same `outerHTML` for one stamp.
  - axe on `#s-pasaporte`: 0 violations (reuse the axe injection already used in `visualPass`).
- [ ] **Step 2: Run and confirm failure.** Run `E2E_ONLY=anden node tests/e2e.cjs`. Expected: FAIL.
- [ ] **Step 3: Implement** as specified. Missing stamps use `level 'none'`. The grid is `repeat(auto-fill, minmax(96px, 1fr))` and scales at 360 px without horizontal scroll.
- [ ] **Step 4: Run tests.** Run `E2E_ONLY=anden node tests/e2e.cjs && node --test tests/*.test.mjs`. Expected: OK.
- [ ] **Step 5: Commit** with the message "Pasaporte: sellos SVG deterministas y pantalla desde Yo y Hoy".

---

### Task 5: "Llegaste a…" and stamping at session end and on the shortcut

**Files:**
- Modify:
  - `js/pantallas-estudio.js`: `sesTally` `:376-382`, the `sesRun` object `:288`, `sesEnd` `:456-499`;
  - `js/pantallas-mapa.js:576-624` (`shortcutCard`, `shortcutResult`);
  - `css/app.css`: the stamping keyframes in the `no-preference` block.
- Test: `tests/e2e.cjs` (`andenScenarios`).

**Interfaces:**
- Consumes: `stampsOf`, `newStamps` (Task 1); `stampSvg` (Task 4); `board()` (Task 2).
- Produces:
  - `r.stamps`, an `Array` of `newStamps` entries accumulated across the session.
  - The `#ses-stamp-share` button slot (an empty `div`) and `#short-stamp-share` on the shortcut result. Task 6 fills both.

- [ ] **Step 1: Write the failing e2e.**
  - Run a session that visits a new station (use the existing `finishAllRight` helper on a state where one station is one answer from visited). Then:
    - `#s-sesion h2` contains `Llegaste a {estación}`;
    - `.stamp-new svg[role=img]` has `aria-label` `{estación}: sello de tinta`.
  - With `motion: 'no-preference'`, the stamp has a finished `stamp-in` animation. Under reduced motion it has none.
  - **Sync mid-session:** before the last answer, inject cloud progress through the existing fake Supabase or by calling `commit(mergeState(state, other))` in `page.evaluate`, so that it visits a different station. The end screen must not list that station.
  - A session that visits no new station shows the old "Sesión terminada" heading and no `.stamp-new`.
  - **Shortcut:** passing the "¿Ya sabes esto?" check on an unvisited station shows `.stamp-new` with `sello de tinta`. Failing it shows none.
- [ ] **Step 2: Run and confirm failure.** Run `E2E_ONLY=anden node tests/e2e.cjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **`sesTally(prev, next, …)`:** push `newStamps(stampsOf(prev,…), stampsOf(next,…))` into `r.stamps` and drop duplicates by `kind+id` (keep the highest level). It compares the state before and after each answer, so cloud merges between answers are never counted.
  - **`sesEnd`:**
    - When `r.stamps` has a station, show the heading `Llegaste a {last stamped station name}`, a `.stamp-new` with `stampSvg` for each stamped station (max 3, then `y {k} más`), and a line stamp chip if one was won.
    - Then the existing summary list, unchanged.
  - **Shortcut:** compare `stampsOf(state)` before `commit(r.state)` with after, and show `.stamp-new` in `shortcutResult`.
- [ ] **Step 4: Run tests.** Run `E2E_ONLY=anden node tests/e2e.cjs && node tests/e2e.cjs`. Expected: OK.
- [ ] **Step 5: Commit** with the message "Cierre de sesión con sello nuevo y sello por atajo".

---

### Task 6: Share images in the browser

**Files:**
- Create: `js/compartir.js`, loaded in `index.html` before the `pantallas-*` scripts.
- Modify:
  - `js/pantallas-cuestionario.js:224-267` (`resultFooter`): add `Compartir resultado` next to `Copiar mi resultado`;
  - `js/pantallas-estudio.js`: `#ses-stamp-share`;
  - `js/pantallas-mapa.js`: `#short-stamp-share`, and `Compartir línea` on the goal line screen;
  - `js/pantallas-pasaporte.js`: `#pas-share`.
- Test: `tests/e2e.cjs` (`andenScenarios`).

**Interfaces:**
- Consumes: `stampsOf`, `stampRings`, `shareUrl`, `SITE_URL` (Task 1).
- Produces, used by Task 7:
  - `drawCard(card, w, h) -> HTMLCanvasElement`.
    - `card` is one of:
      - `{ type: 'result', area: areaId, line?: lineId }`;
      - `{ type: 'stamp', station: id, level: 'ink'|'gold' }`;
      - `{ type: 'passport', count: k, total: 38, lines: [lineId…] }` (stamped lines);
      - `{ type: 'line', line: lineId, pct: 0..100 }`.
    - The default size is 1080×1920; `drawCard(card, 1200, 630)` draws the landscape preview.
    - It reads colors from `getComputedStyle(document.documentElement)` (`--paper`, `--ink`, `--mark`, `--l1..12`).
    - It draws the stamp with the same geometry as `stampSvg` (outer ring, one ring per `stampRings` color, gold inner ring), mono text, and the footer text `SITE_URL` without `https://`.
    - It never draws an email, a name or a date.
  - `cardRef(card) -> { kind, id }`, the ref for the link: `result` gives `r`, `stamp` gives `s`, `line` gives `l`, and `passport` gives the first stamped line or else `r` of the user's quiz area or else `null`. With `null`, the share link is `SITE_URL`.
  - `shareCard(card, statusEl) -> Promise<'shared'|'downloaded'|'cancelled'>`.
    - It builds a PNG `File` named `mapa-{type}-{id}.png` with `canvas.toBlob`.
    - If `navigator.canShare && navigator.canShare({ files: [file] })`, it calls `navigator.share({ files: [file], url, text })`. `AbortError` gives `'cancelled'` and writes nothing to `statusEl`.
    - Otherwise it downloads through `a[download]` with an object URL, then `navigator.clipboard.writeText(url)` (an error there is ignored). `statusEl` (`aria-live="polite"`) says `Imagen descargada y enlace copiado.`
  - `shareButton(label, card) -> HTMLElement`: a button plus status, used by every caller.

- [ ] **Step 1: Write the failing e2e.**
  - In each case, override `navigator.share`/`canShare` through `addInitScript` before load.
  - **`share` available:**
    - clicking `Compartir resultado` on the quiz result calls `share` once with one file, `type` `image/png`, name `mapa-result-{area}.png`, and `url === SITE_URL + '/r/{area}'`;
    - the decoded image is 1080×1920 (read the file through `createImageBitmap` inside the stub and record its size).
  - **`share` missing:** clicking triggers a Playwright `download` named `mapa-result-{area}.png`, and the status text equals `Imagen descargada y enlace copiado.`
  - **`share` rejects with `AbortError`:** no download and the status is empty.
  - **Every button exists:** `Compartir sello` after a session with a stamp, `Compartir pasaporte` on Pasaporte, and `Compartir línea` on the goal line.
  - **No personal data:** with a signed-in fake session (`session` option), the canvas from `drawCard({type:'passport',…})` contains no email. Spy on `CanvasRenderingContext2D.prototype.fillText` in `addInitScript`, collect every string, and assert none contains `@`.
- [ ] **Step 2: Run and confirm failure.** Run `E2E_ONLY=anden node tests/e2e.cjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `js/compartir.js` and wire the buttons into the slots from Tasks 4–5. The layout of the 1080×1920 cards:
  - a board strip at the top (ink panel, mono `--mark` title such as `NUEVO SELLO`);
  - the big subject in the middle (stamp drawing, or the area or line name);
  - the footer with the site host.
  - Fine design is the builder's choice within the tokens.
- [ ] **Step 4: Run tests.** Run `E2E_ONLY=anden node tests/e2e.cjs && E2E_ONLY=descubre node tests/e2e.cjs`. Expected: OK.
- [ ] **Step 5: Commit** with the message "Compartir: tarjetas en canvas con navigator.share y descarga".

---

### Task 7: Link-preview pages, images and `vercel.json`

**Files:**
- Create:
  - `tools/generar-compartir.mjs`;
  - `r/*.html` (9), `s/*.html` (38), `l/*.html` (12);
  - `og/*.png` (58);
  - `vercel.json`.
- Test: `tests/content.test.mjs`.

**Interfaces:**
- Consumes: `drawCard(card, 1200, 630)` and `cardRef` (Task 6); `SITE_URL`, `lineForArea`, `AREAS`, `ESTACIONES`, `LINEAS` through `require` of the `js/` files.
- Produces: generated files only, for the areas that have a line (8; `inv` is excluded the way `parseRef` excludes it), the 38 stations and the 12 lines = 58. The test asserts the computed count, not a literal.

- [ ] **Step 1: Write the failing content test in `tests/content.test.mjs`.** For every area with a line, every station and every line:
  - `r|s|l/<id>.html` exists;
  - it contains `<meta name="robots" content="noindex">`;
  - `og:title` is non-empty;
  - `og:image` equals `SITE_URL + '/og/<kind>-<id>.png'`, `og:url` equals `shareUrl(ref)`, and `twitter:card` is `summary_large_image`;
  - it redirects to `/?ref=<kind>-<id>` through both `<meta http-equiv="refresh" content="0; url=/?ref=…">` and a link `<a href="/?ref=…">`;
  - `og/<kind>-<id>.png` exists and its PNG IHDR width/height (bytes 16–23) is 1200×630.
  - No other files exist in `r/`, `s/`, `l/`, `og/`.
  - `vercel.json` parses and has `cleanUrls: true`.
  - Every `og:title`/`og:description` comes from the data; there are no email-like strings.
- [ ] **Step 2: Run and confirm failure.** Run `node --test tests/content.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement `tools/generar-compartir.mjs`.**
  - It starts Chromium with `require('playwright')`, opens `index.html` through `file://` at 1200×630 with Google Fonts blocked (same routes as `tests/e2e.cjs`), and for each ref calls `drawCard(card,1200,630).toDataURL('image/png')`.
  - It writes the PNG and the HTML page, deletes stale files in the four folders, and writes `vercel.json`.
  - **Titles and descriptions:**
    - area: `og:title` `{name}`, description `AREAS[id].short`;
    - station: `og:title` `Sello: {name}`, description `ESTACIONES[id].plain`;
    - line: `og:title` `L{n} · {title} · {company}`, description `line.summary`.
  - Everything is HTML-escaped.
  - It is idempotent: running it twice gives no git diff.
- [ ] **Step 4: Generate and run the tests.**
  - Run `node tools/generar-compartir.mjs && node --test tests/*.test.mjs && git status --short | wc -l`. Expected: the tests pass, and running the generator a second time changes no file.
  - Then run a quick e2e check inside `andenScenarios`: opening `s/sql.html` through `file://` lands on a URL ending in `?ref=s-sql`. Under `file://` the absolute `/` points to the filesystem root, so test the pages over Playwright's `page.route` on an `http://local.test/` origin that maps paths to repo files, and assert the banner shows `Alguien selló SQL. ¿Y tú?`.
- [ ] **Step 5: Commit** with the message "Vistas previas por enlace: 58 páginas, imágenes 1200×630 y vercel.json".

---

### Task 8: README, visual pass and axe

**Files:**
- Modify:
  - `README.md`: features, file table (`js/sellos.js`, `js/pantallas-pasaporte.js`, `js/compartir.js`, `tools/generar-compartir.mjs`, `r/ s/ l/ og/`, `vercel.json`), how to change `SITE_URL` and regenerate, known limits (the preview has no personal %; `SITE_URL` is provisional), test counts;
  - `tests/e2e.cjs`: `visualPass` adds Entrada, Hoy, Pasaporte and the session end at 360, 390 and 1280 px, light and dark, with axe.

- [ ] **Step 1: Extend `visualPass`.** Cover the 4 screens × {360×780, 390×844, 1280×900} × {light, dark}. Assertions:
  - no horizontal scroll (`scrollWidth <= innerWidth`);
  - axe 0 violations;
  - every `.board-row` button ≥ 44 px tall;
  - board text contrast is checked by axe.
  - Take screenshots when `SHOTS_DIR` is set.
- [ ] **Step 2: Run.** Run `E2E_ONLY=visual SHOTS_DIR=/tmp/shots node tests/e2e.cjs`. Expected: OK. Fix any violation in the owning file.
- [ ] **Step 3: Update `README.md`.**
- [ ] **Step 4: Run the full verification.** Run `node --test tests/*.test.mjs && node tests/e2e.cjs`. Expected: all pass, and `e2e: OK`.
- [ ] **Step 5: Commit** with the message "README y pasada visual del andén y el pasaporte".
