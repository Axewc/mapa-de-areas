# Task 4 report: Sello SVG y Pasaporte

## Implemented
- `js/sellos.js`: `stampSvg(stationId, level, opts)` (elNS, role=img, aria-label "{nombre}: sello de tinta|sello dorado|sin sello", rotation = char-code sum mod 17 - 8, deterministic). Outer ring `--ink`; one ring per `stampRings` color (`--lN` via line class), one neutral ink ring if none; name on circular path (mono uppercase, omitted below 56px); gold adds an inner ring + 25% fill with `--gold` (decision overrides the brief's `--mark`); `none` is dashed outline. Ring band (r 43..33) is divided by ring count so up to 12 rings fit. `opts.scope` prefixes the textPath id so Hoy and Pasaporte never share ids.
- `js/pantallas-pasaporte.js`: `renderPasaporte(keep)`: navBack, h1 Pasaporte, "{k} de 38 sellos", empty `#pas-share`, 12 line chips (filled + check + sr-only text when stamped), grid of 38 stamps in `passportOrder` order with aria-hidden caption.
- index.html section + scripts; ui.js TAB_OF/SCREEN_TITLE; app.js refreshScreen branch; Yo button `#to-pasaporte` right after goal card; Hoy button `#hoy-pasaporte` in a row with "Sellos de tu meta" (both min-height 44); Hoy `.goal-stamps li` now render `stampSvg` (size 40), li aria-label removed.
- CSS: stamp, grid (`repeat(auto-fill, minmax(96px, 1fr))`), chips; old li border rules removed.
- e2e: Task 3 li assertion now reads the svg aria-label; new scenario "Pasaporte desde Hoy y desde Yo"; section list assertion (line 844) includes `s-pasaporte`.

## TDD
- RED (new tests, source stashed): `E2E_ONLY=anden node tests/e2e.cjs` -> `FALLÓ en «anden: Hoy con PRÓXIMA SALIDA...»  TypeError: Cannot read properties of null (reading 'getAttribute')` (li has no svg yet). Expected. (Source was written before the RED run; RED was demonstrated by stashing it.)
- GREEN: `E2E_ONLY=anden node tests/e2e.cjs` -> `e2e (solo anden): OK`; `node --test tests/*.test.mjs` -> pass 211, fail 0; full `node tests/e2e.cjs` -> `e2e: OK`.
- Orphan station (no line): none exists in data, so that case logs "se omite" in the e2e (stampSvg orphan branch is therefore only exercised by code reading, not by data).

## axe (scratch script, not in repo; wcag2a/aa/21/22aa + best-practice)
Pasaporte (git gold, sql ink): 390 light 0, 390 dark 0, 1280 light 0, 1280 dark 0 violations on `#s-pasaporte`; whole document also 0 in all four. No horizontal scroll at 390/1280.

## Visual check
Screenshots of Pasaporte at 390 and 1280, light and dark, plus Hoy at 390 dark. First pass had the text overlapping the many rings of SQL; fixed by the band allocation above. Now: rings/gold/dashed readable in both themes, text legible on 96px stamps, grid wraps to 3 cols at 390 and 5 at 1280. SQL (8+ lines) rings are thin but distinguishable. Hoy row looks right (the Hoy shot was caught mid-fade).

## Concerns
- Brief said `--mark` for gold; used `--gold` per decision.
- Gold stamp on tiny Hoy size (40px) has no text; distinguishable by inner ring.

## Fix round 1
1. e2e now clicks `#hoy-pasaporte`, waits for `#s-pasaporte:not([hidden])`, asserts Yo tab `aria-current=page`.
2. `navBack(back)` takes an optional function (default `renderYo`). `renderPasaporte(keep, from)` remembers `pasaporteFrom` ('hoy'|'yo'); entries pass it. e2e covers Hoy -> Pasaporte -> Volver = Hoy, and Yo -> Pasaporte -> Volver = Yo.
3. `js/sellos.js` exports `stampRotation` and the pure `stampNameLines`; new `tests/sellos.test.mjs` (range -8..8 for all 38 ids, stable, ids differ, name wrapping <= 2 lines, no words lost).
4. e2e: `stampSvg('no-existe','ink')` has exactly 1 `circle.s-ring`, none with an `lN` class, its computed stroke equals the `--ink` color, label `no-existe: sello de tinta`.
5. Circular `textPath` and ids removed (`scope` option gone). Name is straight mono uppercase, up to 2 lines (`stampNameLines`), font auto-shrunk (8 down to 3) until the block fits the inner circle; upright (only the rings rotate). Ink: `var(--ink)`; gold keeps its `--gold` ring + 25% fill behind the text. No text at 40px. e2e asserts no `textPath`, no text at 40px, and that every station's text bbox fits within the gold inner circle.
6. Ring stroke min 2 (step 3.6/stroke 3.1 for <=3 lines, step 2.5/stroke 2 beyond); band grows inward (6 rings max -> inner radius ~27), text sized to the remaining circle.

## Commands and output
- `node --test tests/*.test.mjs` -> pass 213, fail 0
- `E2E_ONLY=anden node tests/e2e.cjs` -> `e2e (solo anden): OK`
- `node tests/e2e.cjs` -> `e2e: OK`
- Scratch axe on `#s-pasaporte` (not in repo), state with Git gold, SQL/Pruebas automáticas/Amenazas ink, Linux gold:
  390 light [] / 390 dark [] / 1280 light [] / 1280 dark [] (0 violations; whole document also []), no horizontal scroll.
- Screenshots at 390px light and dark (full page): names GIT, SQL, PRUEBAS / AUTOMÁTICAS, AMENAZAS Y / VULNERABILIDADES centered and inside the rings in both themes; gold fill behind Git; SQL's 6 rings distinguishable (not hairlines); dashed empties intact. Text is small at 96px (~7px) for the 2-line long names but legible.
