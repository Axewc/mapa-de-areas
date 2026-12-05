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
