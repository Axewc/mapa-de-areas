# Mapa navegable: plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usa superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para implementar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`) para el seguimiento.

**Meta:** Que la pestaña Mapa sea un mapa a pantalla completa que se mueve y se acerca como un mapa de verdad, con dos trazos (vertical y horizontal), sin cartulina de fondo y con un tren protagonista que marca tu avance.

**Arquitectura:**
- Un módulo nuevo de gestos (`js/mapa-gestos.js`) traduce el puntero, la rueda y el teclado a órdenes de mover, acercar, girar e inclinar. Lo usan el 3D (`js/mapa-3d.js`) y el 2D (SVG con `viewBox`).
- `mapLayout` en `js/core.js` recibe una variante `'v'` u `'h'`, que lee `map`/`bends`/`badge` o `mapH`/`bendsH`/`badgeH` de `js/data-lineas.js`.
- `renderMapa` (`js/pantallas-mapa.js`) arma un escenario de alto fijo con cabecera, mapa y panel inferior, y elige el trazo según la proporción del escenario.

**Tecnología:** JS clásico ES5 sin build, Three.js r159 UMD bajo demanda, `node --test`, Playwright (`tests/e2e.cjs`).

**Spec:** `docs/superpowers/specs/2026-12-01-mapa-navegable-design.md`

## Restricciones globales
- Scripts clásicos ES5 que abren desde `file://`. Sin build ni dependencias nuevas en el cliente. Los archivos de lógica exportan con `module.exports` en Node.
- Three.js r159 UMD bajo demanda. El SVG es el respaldo sin WebGL, sin Three.js o con movimiento reducido (si no se eligió otra cosa).
- Zoom de **0.8× a 4×**. Se puede mover desde zoom 1, con tope en el borde del trazo. Giro topado en **±90°** (`Math.PI / 2`).
- Toda estación tiene un área táctil de **al menos 44 × 44 px** en el encuadre inicial. La etiqueta nunca baja de **12 px** en pantalla al zoom de encuadre; si no cabe, se oculta con `tiny`, salvo las de la línea meta.
- Toda animación nueva respeta movimiento reducido. Con `prefers-reduced-motion: reduce`, el tren queda quieto en la estación actual, con su cartel.
- Revisión de axe con 0 violaciones. El orden de Tab entre estaciones es el de las líneas, L1 a L12, igual en los dos trazos.
- Textos de la interfaz en español:
  - "Mapa", "Líneas y leyenda", "Acercar", "Alejar", "Reencuadrar", "Seguir al tren";
  - cartel del tren: `L{n} · próxima: {estación}`;
  - con la línea terminada: `L{n} · línea completa`.
- Commits que terminen con las líneas `Co-Authored-By` y `Claude-Session` de la sesión. Rama `claude/gracious-allen-svnupf`.

## Foco de revisión
Estos casos no los cubre ninguna prueba de las tareas y son los que más pueden afectar a quien use el sitio. Cada uno tiene su prueba agregada en la tarea indicada.
1. **Girar el teléfono con el mapa acercado:** al cambiar de trazo, la estación que estaba al centro sigue al centro y no se pierde el foco del teclado (Tarea 4).
2. **Un toque corto sobre una estación** con el gesto nuevo de mover abre la estación; un arrastre de más de 6 px no la abre (Tarea 3).
3. **Sin meta** (primera visita): la cámara encuadra todo el trazo y no aparece tren, cartel ni "Seguir al tren" (Tareas 5 y 6).
4. **Línea meta terminada** (todas las estaciones visitadas): el tren se detiene en la última estación con "línea completa" (Tarea 6).
5. **Rueda del ratón sobre el panel inferior abierto:** desplaza la lista y no acerca el mapa (Tarea 4).

---

### Tarea 1: `mapLayout` con dos trazos y elección de trazo

**Archivos:**
- Modificar: `js/core.js` (`MAP_GEO`, `mapLayout` alrededor de las líneas 515-610, exports en la línea 841).
- Prueba: `tests/core.test.mjs`.

**Interfaces:**
- Produce:
  - `MAP_GEO.widthH = 760`;
  - `mapLayout(lines, stations, variant)`, donde `variant` es `'v'` (por omisión) o `'h'`. Con `'h'` lee `l.mapH`, `l.bendsH` y `l.badgeH`, y `width` es `MAP_GEO.widthH`. Devuelve la misma forma de hoy, más `variant`;
  - `mapVariantFor(w, h)`: `'h'` si `w > h`; si no, `'v'`;
  - `lineBox(layout, lineId, pad)`: `{ x0, y0, x1, y1 }`, la caja de los tramos y las estaciones de la línea, agrandada en `pad`. Si la línea no existe, `null`.

- [ ] **Paso 1: Escribir las pruebas que fallan**, en `tests/core.test.mjs`, con líneas ficticias (como las demás pruebas de geometría de ese archivo):
  - `mapLayout(…, 'h')` usa `mapH` y su `width` es 760;
  - sin variante es igual que `'v'`, con `deepEqual` contra la llamada con `'v'` sin contar `variant`;
  - `mapVariantFor(844, 390) === 'h'`, `mapVariantFor(390, 844) === 'v'` y `mapVariantFor(500, 500) === 'v'`;
  - `lineBox` de una línea de dos estaciones en `[40,40]` y `[100,40]` con `pad` 10 da `{x0: 30, y0: 30 - h/2, …}`, comprobado con los valores numéricos exactos que salen de `MAP_GEO.r`;
  - `lineBox(lay, 'no-existe', 0) === null`.
- [ ] **Paso 2:** `node --test tests/core.test.mjs`. Debe fallar con "mapVariantFor is not a function".
- [ ] **Paso 3: Implementar.** `mapLayout` elige `map`, `bends`, `badge` y el ancho según la variante. `mapIssues` ya usa `layout.width`, así que no cambia.
- [ ] **Paso 4:** `node --test tests/*.test.mjs`. Todas pasan.
- [ ] **Paso 5:** commit con el mensaje "mapLayout con trazo vertical y horizontal".

### Tarea 2: Trazo horizontal y vertical más holgado (datos, herramienta y pruebas de contenido)

**Archivos:**
- Modificar: `tools/acomodar-mapa.mjs`, `js/data-lineas.js` (`mapH`, `bendsH`, `badgeH` en las 12 líneas; `map`, `bends` y `badge` reacomodados).
- Modificar las pruebas: `tests/content.test.mjs` (líneas 197-280).

**Interfaces:**
- Consume: `mapLayout(lines, stations, variant)` y `MAP_GEO.widthH` (Tarea 1).
- Produce: las 12 líneas con `mapH` (las mismas llaves que `stations`) y `badgeH`; `bendsH` es opcional.

- [ ] **Paso 1: Parametrizar las pruebas de contenido del mapa** sobre `for (const v of ['v', 'h'])`, leyendo `map`/`mapH`, `bends`/`bendsH` y `badge`/`badgeH`, con `W = v === 'h' ? 760 : 360`:
  - coordenadas en `16 ≤ x ≤ W − 16`;
  - compartidas iguales en todas sus líneas;
  - separación de 44 o más;
  - insignia a 20 o menos;
  - tramos a 45°;
  - claves de `bends`;
  - `mapOverlaps(…, 30)` vacío;
  - a lo más 3 cruces;
  - `mapIssues(…, 44)` vacío.
  - Prueba nueva: "el trazo horizontal es más ancho que alto": `mapLayout(LINEAS, ESTACIONES, 'h').height <= 440`.
  - Prueba nueva: "centro con aire": en el trazo vertical, entre `git`, `sql`, `datos` y `pruebas-auto`, cada par queda a 56 o más.
- [ ] **Paso 2:** `node --test tests/content.test.mjs`. Falla: no existe `mapH` y el centro está apretado.
- [ ] **Paso 3: Herramienta.** Agregar a `tools/acomodar-mapa.mjs`:
  - `--variant v|h` (por omisión `v`), `--width` (por omisión 360 o 760) y `--maxy` (por omisión 900 en `v` y 420 en `h`).
  - Con `h`, si una línea no tiene `mapH`, se arranca de `map` escalado ×2 en x y ×0.45 en y, con `snap`.
  - Lee y escribe solo las llaves de su variante. El tope de x pasa de 344 a `width − 16`.
  - La densidad cuenta franjas de 100 sobre el eje largo: x en `h`, y en `v`.
  - Costo nuevo "aire": por cada par de estaciones a menos de 56, sumar `(56 − d) * 40`.
- [ ] **Paso 4: Correr la herramienta.**
  - `node tools/acomodar-mapa.mjs --variant v --iter 400000 --write`
  - `node tools/acomodar-mapa.mjs --variant h --iter 400000 --write`
  - Si la salida no dice "reglas rotas 0", subir `--iter` o cambiar `--seed` hasta lograrlo. Anotar en el commit la semilla que funcionó.
- [ ] **Paso 5:** `node --test tests/*.test.mjs`. Todas pasan.
- [ ] **Paso 6:** comparar las capturas del 2D antes y después: `E2E_ONLY=visual SHOTS_DIR=… node tests/e2e.cjs`.
- [ ] **Paso 7:** commit con el mensaje "Trazo horizontal y centro con más aire en el vertical".

### Tarea 3: Módulo de gestos

**Archivos:**
- Crear: `js/mapa-gestos.js` (global `MapGestures`; exporta en Node).
- Modificar: `index.html`, para cargarlo antes de `js/mapa-3d.js`.
- Prueba: `tests/gestos.test.mjs` (nuevo; la lógica pura se prueba con eventos falsos).

**Interfaces:**
- Produce `MapGestures.bind(host, h)`, que devuelve una función `unbind()`.
- `h` es `{ pan(dxPx, dyPx), zoom(f, xPx, yPx), rotate(dRad), tilt(dRad), tap(target), reset() }`. Las coordenadas son relativas al `host`. `rotate` y `tilt` son opcionales: el 2D no los pasa.
- Reglas:
  - **un puntero** (ratón izquierdo o un dedo): `pan`;
  - **ratón derecho o Mayús**: horizontal → `rotate(-dx * 0.006)`, vertical → `tilt(dy * 0.004)`;
  - **dos dedos**: el cambio de distancia da `zoom` alrededor del punto medio, el movimiento del punto medio da `pan`, el cambio de ángulo da `rotate` y, si los dos dedos se mueven en vertical en el mismo sentido (más de 70 % vertical), `tilt(dy * 0.004)`;
  - **rueda**: `zoom(Math.exp(-deltaY * 0.0015), x, y)`, con `preventDefault`. Si `deltaMode === 1`, se multiplica `deltaY` por 16;
  - **doble clic**: `zoom(1.6, x, y)`;
  - **teclado**, con el foco en el `host`: flechas → `pan(±60, 0)` o `pan(0, ±60)`; `+`/`=` → `zoom(1.35)` al centro; `-` → `zoom(1/1.35)` al centro; `0` → `reset()`;
  - un arrastre de más de **6 px** marca `dragged`, y el `click` que le sigue se cancela en captura. Un toque corto deja pasar el clic.
- `bind` pone `touch-action: none` y `tabindex="0"` en el `host`, con `aria-label="Mapa: arrastra para mover, pellizca o usa la rueda para acercar"`.

- [ ] **Paso 1: Escribir las pruebas que fallan** en `tests/gestos.test.mjs`, con un `host` falso (EventTarget de Node con `getBoundingClientRect`):
  - `wheel deltaY 100 → zoom(f<1)` con `f ≈ exp(-0.15)`;
  - `pointerdown`/`pointermove` 20 px/`pointerup` → `pan(20, 0)` acumulado, y el `click` siguiente cancelado;
  - un movimiento de 3 px → no hay `pan` y el `click` pasa;
  - dos punteros que se separan al doble → `zoom(2)` alrededor del punto medio;
  - `keydown ArrowLeft` → `pan(60, 0)`;
  - `keydown 0` → `reset()`;
  - `unbind()` quita todos los listeners: después, `wheel` ya no llama a nada.
- [ ] **Paso 2:** `node --test tests/gestos.test.mjs`. Debe fallar con "Cannot find module".
- [ ] **Paso 3:** implementar `js/mapa-gestos.js`.
- [ ] **Paso 4:** `node --test tests/*.test.mjs`. Pasan. Agregar `tests/gestos.test.mjs` a la lista de pruebas del README en la Tarea 7.
- [ ] **Paso 5:** commit con el mensaje "Gestos del mapa: mover, acercar, girar e inclinar".

### Tarea 4: Pantalla Mapa a pantalla completa, panel inferior y 2D navegable

**Archivos:**
- Modificar: `js/pantallas-mapa.js` (`renderMapa`, `mount3d`, `mapSvg`), `css/app.css` (bloque del mapa, líneas 470-560) e `index.html` (si hace falta una clase en `#s-mapa`).
- Prueba: `tests/e2e.cjs` (`mapaScenarios`, `mapLabelProblems` y la revisión visual).

**Interfaces:**
- Consume: `MapGestures.bind` (Tarea 3), y `mapLayout(…, variant)`, `mapVariantFor` y `lineBox` (Tarea 1).
- Produce:
  - estructura DOM: `#s-mapa.map-full` > `.map-head` (h1 "Mapa", `.view-switch`, `.m3-tools`) + `.map-stage` (contiene el SVG o el 3D) + `.map-sheet` (botón `.sheet-toggle[aria-expanded]` con el texto "Líneas y leyenda", y `.sheet-body` con `.map-key` y la `section.lines-sec` actual);
  - global `MapStage` con `{ variant, fitGoal(), fitAll() }`, para los controles y las pruebas;
  - `MapView2D.bind(svg, lay, stage)`: mover y acercar cambiando el `viewBox`, con los mismos topes de la spec, sin giro.

- [ ] **Paso 1: Escribir las pruebas e2e que fallan** en `mapaScenarios` (390×844, sin movimiento, así que 2D):
  - `#s-mapa .map-stage` llena el alto visible: `stage.bottom ≤ tabbar.top + 1`, `document.scrollingElement.scrollHeight ≤ innerHeight + 1`;
  - arrastrar 80 px con `page.mouse` sobre el escenario cambia `viewBox` x en un valor negativo, y `scrollY` sigue en 0;
  - `page.mouse.wheel(0, -300)` sobre el mapa achica el ancho del `viewBox`;
  - con el foco en `.map-stage`, `ArrowRight` mueve y `0` vuelve al encuadre de la meta;
  - `.sheet-toggle` empieza con `aria-expanded="false"`; tras el clic queda en `"true"` y `.sheet-body` es visible; la lista tiene 12 `[data-line]`;
  - rueda sobre el panel abierto: el `viewBox` no cambia (Foco 5);
  - `page.setViewportSize({ width: 844, height: 390 })` → `MapStage.variant === 'h'` y el SVG tiene `viewBox` `0 0 760 …`; la estación enfocada antes del giro conserva el foco y queda dentro del escenario (Foco 1);
  - un toque (clic sin arrastre) en `[data-station=sql]` abre la estación (Foco 2);
  - las pruebas que ya existen y miden el dibujo completo (insignias que no roban toques, `mapLabelProblems`) llaman primero a `MapStage.fitAll()`. Conservan sus aserciones.
- [ ] **Paso 2:** `E2E_ONLY= node tests/e2e.cjs` (completo; `mapaScenarios` no tiene filtro propio). Las pruebas nuevas fallan.
- [ ] **Paso 3: Implementar `renderMapa`.**
  - El escenario mide `100dvh` menos la cabecera y la barra. Se usa `height: calc(100dvh - var(--tabbar-h) - var(--map-head-h))` con variables CSS, y `body` sin el relleno inferior en esta pantalla.
  - Un `ResizeObserver` sobre `.map-stage` decide la variante con `mapVariantFor`. Si cambia, guarda el id de la estación enfocada y el centro en unidades del mapa, y vuelve a llamar `renderMapa(true)`.
  - El panel recogido mide 56 px de alto y abierto, 50 % del escenario.
  - Encuadre inicial: `lineBox(lay, state.goal, 40)`; sin meta, todo el trazo.
- [ ] **Paso 4:** correr todo el e2e; pasa. Revisar a ojo las capturas de 360, 390, 844×390 y 1280×900, en claro y oscuro, agregadas a `visualPass`.
- [ ] **Paso 5:** commit con el mensaje "Mapa a pantalla completa con panel de líneas y 2D navegable".

### Tarea 5: 3D con los gestos nuevos, cámara que encuadra la meta y sin cartulina

**Archivos:**
- Modificar: `js/mapa-3d.js` (`bindControls`, `clampWant`, constantes, `buildScene`, `recolor`, `mount`, `resetView`) y `js/pantallas-mapa.js` (`mount3d`).
- Prueba: `tests/e2e.cjs` (`mapa3dScenarios`).

**Interfaces:**
- Consume: `MapGestures.bind`, `lineBox`, `MapStage`.
- Produce:
  - `Metro3D.mount(host, model, handlers)`, con `model.focus = { x0, y0, x1, y1 }` (caja que encuadrar) y `model.variant`;
  - `Metro3D.resetView()` vuelve a encuadrar `model.focus`;
  - `Metro3D.centerOn(x, y)` y `Metro3D.center()`, que da `{ x, y }` en unidades del mapa (para conservar el centro al cambiar de trazo).
- Cambios:
  - `ZOOM_MIN = 0.8`, `ZOOM_MAX = 4`, `AZ_MAX = Math.PI / 2`;
  - `clampWant` permite mover desde zoom 1, con tope en el borde del trazo;
  - `fitDistance` encuadra `model.focus` en lugar de todo el tablero;
  - el `pan` en píxeles se convierte a unidades del mapa con la escala actual y el giro, como en `onMove` de hoy;
  - el `zoom` hacia un punto proyecta ese punto antes y después, y corrige `tx`/`tz` para que quede fijo bajo el cursor;
  - se quitan `boardShape`, `matBoard` y `matEdge`. Queda solo el `ShadowMaterial` del suelo, con opacidad 0.10 en claro y 0.22 en oscuro, y el lienzo transparente;
  - en oscuro: `hemi.intensity = 1.2` y brillo propio de las líneas `× 0.12`. El aro del foco se conserva.

- [ ] **Paso 1: Actualizar `mapa3dScenarios`.**
  - Reemplazar "arrastrar gira" por: arrastrar 80 px con el ratón mueve la cámara (la posición en pantalla de `[data-station=sql]` se corre unos 80 px, ±15) y no abre la estación.
  - La rueda acerca: la distancia en pantalla entre `git` y `sql` crece.
  - Con botón derecho y arrastre, el giro cambia: `Metro3D.center()` se queda igual y la posición en pantalla de `sql` cambia.
  - La prueba "todas las estaciones dentro del lienzo" pasa a ser "las estaciones de la meta dentro del lienzo, y ninguna etiqueta menor a 12 px salvo las ocultas con `.tiny`".
  - Nueva: ningún píxel del borde del escenario difiere del color de `--paper` en más de 6 por canal. Se toma una captura y se revisan las 4 esquinas, a 4 px del borde, en claro y oscuro.
  - Nueva: sin meta, la cámara encuadra el trazo completo, con las 38 estaciones dentro (Foco 3).
  - Nueva: cada `.m3-st` mide 44 o más en `getBoundingClientRect` en el encuadre inicial.
- [ ] **Paso 2:** `E2E_ONLY=mapa3d node tests/e2e.cjs`. Falla.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** `E2E_ONLY=mapa3d SHOTS_DIR=… node tests/e2e.cjs`. Pasa. Revisar las capturas de claro y oscuro lado a lado: sin bloque de fondo.
- [ ] **Paso 5:** commit con el mensaje "Mapa 3D: gestos de mapa, encuadre en la meta y sin cartulina".

### Tarea 6: Tren protagonista

**Archivos:**
- Modificar: `js/mapa-3d.js` (construcción del tren en `buildScene`, animación en `frame`, cartel en `placeOverlay`), `js/pantallas-mapa.js` (`model.train` y el botón "Seguir al tren") y `css/app.css` (`.m3-train-tag`).
- Prueba: `tests/core.test.mjs` y `tests/e2e.cjs`.

**Interfaces:**
- Consume: `currentStation(state, line, stations)`, el `path` de la meta en `m.tracks`, y `Metro3D.centerOn`.
- Produce:
  - `trainStop(line, curId, layout)` en `js/core.js`: `{ stopIdx, done, label }`.
    - `stopIdx` es el índice de la estación actual en `line.stations`, o el último si no hay actual.
    - `done` es `true` si `curId` es `null`.
    - `label` es `'L' + n + ' · próxima: ' + nombre`, o `'L' + n + ' · línea completa'`.
  - `model.train = { stopIdx, done, label }`; `null` si no hay meta.
  - `Metro3D.follow(on)` y el evento `onFollowChange(on)` en `handlers`, para el `aria-pressed` del botón.
- Comportamiento:
  - El tren tiene **3 vagones**: cabina en tinta con frente `--mark` y dos faros, y dos vagones con franja del color de la línea y ventanas `--mark`. Cada vagón se coloca en `path.getPointAt(u - k*gap)`, así siguen la curva. Escala ×2.5 respecto a hoy.
  - Ciclo: sale de `u = 0.01`, llega con frenado (*ease-out*) a la fracción de la estación de parada en 4 s, espera 5 s, se desvanece en 0.4 s y vuelve a empezar.
  - La fracción de parada sale de buscar en `path` el punto más cercano a esa estación: se muestrea `path.getPointAt` en 200 pasos una sola vez al montar.
  - El cartel `.m3-train-tag` (`aria-hidden="true"`) sigue al tren en pantalla.
  - "Seguir al tren" (`.m3-tool`, `aria-pressed`): la cámara lleva `tx`/`tz` hacia el tren con zoom mínimo de 2.2. Cualquier `pan`, `rotate` o `zoom` del usuario lo apaga.
  - Con movimiento reducido: el tren queda quieto en la parada y el cartel se ve.

- [ ] **Paso 1: Escribir las pruebas que fallan.**
  - `core.test.mjs`: `trainStop` con la actual en el índice 2, con `curId` `null` (`done`, último índice, "línea completa") y la etiqueta exacta `L1 · próxima: SQL` con datos reales (`edar-dev-jr`, actual `sql`).
  - e2e:
    - con meta y movimiento, `.m3-train-tag` existe con el texto `L1 · próxima: …`;
    - con `reducedMotion: 'reduce'` y 3D elegido (`mapa.vista = '3d'`), el cartel queda a 40 px o menos de la estación actual en pantalla;
    - "Seguir al tren" pasa a `aria-pressed="true"` y un arrastre lo regresa a `"false"`;
    - sin meta no hay tren, cartel ni botón;
    - con toda la línea visitada, el cartel dice "línea completa" (Foco 4).
- [ ] **Paso 2:** `node --test tests/core.test.mjs` y `E2E_ONLY=mapa3d node tests/e2e.cjs`. Fallan.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** correr las dos y pasan. Captura del tren en claro y oscuro.
- [ ] **Paso 5:** commit con el mensaje "Tren de tres vagones que marca tu avance y botón Seguir al tren".

### Tarea 7: Accesibilidad, README y verificación final

**Archivos:**
- Modificar: `README.md` ("Cómo se usa" punto 7, "Estructura de archivos", "Pruebas", "Decisiones y límites conocidos") y `tools/acomodar-mapa.mjs` (comentario de uso).

- [ ] **Paso 1: axe.** Correr axe-core sobre Mapa (2D y 3D, panel abierto y cerrado, claro y oscuro, a 360 y 1280 px) con un script desechable en el scratchpad, como en entregas anteriores. Esperado: 0 violaciones. Si hay alguna, se arregla en el archivo que corresponda.
- [ ] **Paso 2: README.**
  - Describir los gestos, el panel, los dos trazos (cómo correr la herramienta con `--variant`), el tren y "Seguir al tren".
  - Agregar `js/mapa-gestos.js` y `tests/gestos.test.mjs`.
  - Límite nuevo: los gestos de dos dedos solo se probaron con CDP en Chromium.
- [ ] **Paso 3:** `node --test tests/*.test.mjs` y `node tests/e2e.cjs`. Todo pasa. Revisar las capturas de `SHOTS_DIR` de las pantallas de Mapa.
- [ ] **Paso 4:** commit con el mensaje "README del mapa navegable" y push a `origin claude/gracious-allen-svnupf`.
