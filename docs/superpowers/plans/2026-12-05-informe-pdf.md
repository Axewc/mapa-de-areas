# Informe en PDF del cuestionario: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Al terminar el cuestionario, mostrar el bloque «Tu informe», con dos telarañas y una lectura breve, y permitir descargar un PDF académico de 4 a 6 páginas generado en el navegador con pdfmake.

**Architecture:** Los datos (rasgos por opción, lecturas por opción, perfiles por área y referencias) viven en scripts de datos ES5. Las reglas (puntuación de rasgos, lectura, vacante de referencia, plan y preguntas para el tutor) son funciones puras que se prueban con `node --test`. `js/informe.js` contiene `radarSvg` (SVG compartido por la pantalla y el PDF), `informeDoc` (la definición de pdfmake, pura) y la carga de pdfmake bajo demanda desde `vendor/`. La pantalla de resultado gana un bloque que usa todo esto.

**Tech Stack:** JavaScript ES5 en scripts clásicos (sin build), pdfmake 0.2.20 guardado en el repo, Source Serif 4 recortada a latín, `node --test` y Playwright (`tests/e2e.cjs`), y `pdftotext` y `pdftoppm` para revisar el PDF.

**Spec:** `docs/superpowers/specs/2026-12-05-informe-pdf-design.md`

## Global Constraints

- Scripts clásicos ES5 (`var`, `function`, sin módulos ni flechas) en `js/`. Cada archivo termina con `if (typeof module !== 'undefined') module.exports = {…}` para Node, igual que los actuales.
- Sin build ni `package.json`: Vercel sirve la carpeta tal cual.
- pdfmake **0.2.20** (versión exacta) en `vendor/pdfmake/pdfmake.min.js`. No va en `index.html`: se inyecta al tocar el botón. Lo que se carga bajo demanda (librería y fuentes) pesa **≤ 2 MB sin comprimir**.
- Fuente del PDF: Source Serif 4, OFL, en estáticas regular, cursiva, negrita y negrita cursiva, recortadas a latín. Va en `vendor/fonts/` con su `OFL.txt`.
- Rasgos, en este orden y con estas claves: `per` «Trato con personas», `cons` «Construir», `exp` «Explorar», `rig` «Rigor», `inc` «Calma ante la incertidumbre», `ia` «Criterio frente a la IA». Usamos `cons` y no `con`, porque `con` ya es la clave de consultoría en `AREAS`.
- `r` por opción: enteros de 1 a 3, sin claves con 0. `c` por opción: de 80 a 180 caracteres, en segunda persona y sin juicios de valor.
- El nombre del estudiante: se recorta a 60 caracteres y se le quitan los espacios de los extremos. Nunca se guarda en `localStorage`, Supabase ni un SVG. En el PDF va como texto plano.
- Nombre del archivo: `informe-mapa-de-areas-AAAA-MM-DD.pdf`. Tamaño carta, márgenes de 2.5 cm (71 pt), cuerpo de 10.5 pt con interlineado 1.35.
- Pie de página del PDF: `Mapa de áreas · Informe de orientación · página N de M`.
- Brecha en rasgos: solo se menciona si `perfil del área − tú > 25`, y siempre como «el área suele usar más X».
- Etiquetas de estación iguales a las del Mapa: «Vista», «En progreso» y «Sin empezar».
- Mensajes del botón (texto exacto): «Preparando tu informe…», «Listo: revisa tus descargas» y «No se pudo preparar el informe. Revisa tu conexión e inténtalo otra vez».
- Altura del resultado a 390 px, sin abrir «Ver detalle»: el límite e2e sube de 1300 a **1750 px**. El spec habla de «≈1,200 → ≈1,650»; las pruebas actuales ya usan 1300, así que se conserva el mismo margen de +450 px.
- Las referencias solo entran si se abrieron y verificaron durante la tarea. `consultado` es la fecha de esa verificación.
- Español de México, con el tono del resto del sitio.

## Review Focus

1. **Nombres con caracteres raros** (`<b>`, `&`, emoji, 200 caracteres, solo espacios): el PDF los muestra tal cual, recortados a 60. Solo espacios cuenta como sin nombre. → Tarea 6.
2. **Doble toque o toque durante la carga lenta de pdfmake:** se descarga un solo archivo y no se inyectan dos `<script>`. → Tarea 7.
3. **Resultado sin meta, con meta igual a la sugerida, o con meta de una línea que ya no existe** (un id viejo en `state.goal`): la vacante de referencia cae en la sugerida, sin error. → Tarea 4.
4. **Área #1 = Investigación (sin línea) con meta vacía:** la sección 5 usa la línea más cercana con la frase de la entrega 2, y el plan no falla. → Tareas 4 y 6.
5. **Pantalla de 320 px y tema oscuro:** las telarañas se apilan, las etiquetas no se cortan y los colores salen de variables del tema. → Tarea 8.

---

### Task 1: Rasgos en el cuestionario v3

**Files:**
- Modify: `js/data-areas.js` (opciones de `SETS[3]`, a partir de la línea 358; `RASGOS`, `MAXR`, `traitScores` y `areaTraitProfile` junto a `scoreAnswers`; exportaciones)
- Test: `tests/quiz.test.mjs`

**Interfaces:**
- Produces:
  - `RASGOS`: `[{ key: 'per'|'cons'|'exp'|'rig'|'inc'|'ia', name: string, short: string }]`, en el orden de Global Constraints.
  - `MAXR[3][rasgo]`: número.
  - `traitScores(answers: number[], v: 3) -> [{ key, pct }]`, en el orden de `RASGOS`; `pct` es un entero de 0 a 100 contra `MAXR`.
  - `areaTraitProfile(areaKey: string, v: 3) -> [{ key, pct }]`: `traitScores` de la trayectoria del área.

**Nota:** `traitScores` y `areaTraitProfile` viven en `data-areas.js`, junto a `scoreAnswers` (necesitan `SETS` y `MAXR`), no en `core.js` como dice la tabla del spec. Es la misma decisión de ubicación que ya tiene `scoreAnswers`.

- [ ] **Step 1: Write the failing tests** en `tests/quiz.test.mjs`:
  - `'RASGOS: seis ejes en orden'`: `RASGOS.map(r => r.key)` es `['per','cons','exp','rig','inc','ia']`.
  - `'cada opción v3 tiene r válido'`: para cada opción, `r` es un objeto con claves de `RASGOS` y valores enteros del 1 al 3, con al menos una clave.
  - `'cada rasgo aparece en al menos 3 preguntas'`.
  - `'cada rasgo puede llegar a 100'`: eligiendo en cada pregunta la opción con mayor `r[k]`, `traitScores(...)` da 100 para `k`.
  - `'traitScores: respuestas vacías o inválidas dan 0'`: `traitScores([], 3)` da 6 entradas con `pct` 0.
  - `'areaTraitProfile es determinista y tiene un rasgo > 50'`: para las 9 áreas, dos llamadas dan el mismo resultado y `max(pct) > 50`.
  - Actualizar `'data-areas.js solo exporta…'`: claves `['AREAS','GLOSS','MAXP','MAXR','RASGOS','SETS','areaTraitProfile','scoreAnswers','traitScores']`.
- [ ] **Step 2: Run** `node --test tests/quiz.test.mjs`. Expected: FAIL (`RASGOS` no está definido).
- [ ] **Step 3: Etiquetar las opciones.** Agrega `r` a cada opción de `SETS[3]` con criterio de contenido: lo que la elección revela del estilo de trabajo, sin copiar `p`. Las opciones que mencionan IA llevan `ia`. Las de preguntar a personas llevan `per`. Las de vigilar y responder a fallas llevan `inc`. Las de revisar línea por línea llevan `rig`.
- [ ] **Step 4: Implementa** `RASGOS`, `MAXR` (como `MAXP`), `traitScores` y `areaTraitProfile`. La trayectoria toma, en cada pregunta, la opción con mayor `p[areaKey]`; a igualdad, la de mayor suma de `r`; luego, la primera.
- [ ] **Step 5: Run** `node --test tests/*.test.mjs`. Expected: PASS, todas las pruebas, incluidas las anteriores del cuestionario (no se tocó `p` ni el texto).
- [ ] **Step 6: Commit** `Cuestionario v3: rasgos por opción y su puntuación`.

### Task 2: Lectura comentada por opción

**Files:**
- Modify: `js/data-areas.js` (campo `c` en cada opción de `SETS[3]`)
- Test: `tests/content.test.mjs`

**Interfaces:**
- Produces: `SETS[3].qs[i].opts[j].c`, de tipo string.

- [ ] **Step 1: Write the failing test** `'cada opción v3 tiene una lectura c'`: `c` es un string de 80 a 180 caracteres; no contiene «eres», «no sirves», «deberías» ni «mal» como palabra (con `\b`); y es distinto en todas las opciones.
- [ ] **Step 2: Run** `node --test tests/content.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Escribe las ~37 lecturas.** Forma: qué hace la persona y hacia qué áreas suele pesar. Ejemplo: «Te fijas primero en quién va a usarlo; eso pesa mucho en producto y consultoría».
- [ ] **Step 4: Run** `node --test tests/*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `Cuestionario v3: lectura comentada por opción`.

### Task 3: Perfiles por área y referencias

**Files:**
- Create: `js/data-perfiles.js`
- Modify: `index.html` (`<script src="js/data-perfiles.js">` después de `data-lineas.js`)
- Test: `tests/content.test.mjs`

**Interfaces:**
- Produces:
  - `PERFILES[areaKey] = { dia, equipo, exito, blandas: [{ n, d }], tecnicas: [{ n, d }], cansa, ia, refs: [refKey] }`, para las 9 áreas de `AREAS`.
  - `REFS[refKey] = { autor, anio, titulo, editorial?, url, consultado: 'AAAA-MM-DD' }`.
  - `REFS_GENERALES: [refKey]`: siempre se citan en «Método».

- [ ] **Step 1: Write the failing tests:**
  - `'PERFILES tiene las 9 áreas con todos los campos'`: strings no vacíos; `blandas` y `tecnicas` con 4 o 5 elementos `{ n, d }`; `refs` con 1 a 3 claves.
  - `'cada ref de PERFILES y REFS_GENERALES existe en REFS'`.
  - `'REFS: url https, anio numérico o "s. f.", consultado con formato AAAA-MM-DD y no futuro'`.
  - `'las técnicas de cada área con línea comparten al menos una palabra clave con los asks de sus líneas'`: normaliza a minúsculas sin acentos y busca alguna palabra de 5 letras o más de `n` dentro de los `asks`. Sirve de alerta: si falla, alinea el texto.
  - `'data-perfiles.js exporta PERFILES, REFS y REFS_GENERALES'`.
- [ ] **Step 2: Run** `node --test tests/content.test.mjs`. Expected: FAIL (el módulo no existe).
- [ ] **Step 3: Investiga y verifica las fuentes.** Abre cada URL candidata (O*NET OnLine para las ocupaciones de cada área; ACM/IEEE CS2023 y CC2020; las guías de carrera de organismos públicos o asociaciones profesionales de cada área). Solo entran las que abriste y que dicen lo que se les atribuye. Anota la fecha en `consultado`.
- [ ] **Step 4: Escribe** `js/data-perfiles.js`: los 9 perfiles, con base en esas fuentes y en `AREAS[k]` y los `asks` de `LINEAS`. Investigación también lleva perfil. El campo `cansa` es honesto sin desalentar.
- [ ] **Step 5: Run** `node --test tests/*.test.mjs`. Expected: PASS.
- [ ] **Step 6: Commit** `Perfiles de las 9 áreas y referencias verificadas`.

### Task 4: Reglas del informe (funciones puras)

**Files:**
- Modify: `js/core.js` (funciones nuevas y exportaciones)
- Test: `tests/informe.test.mjs` (nuevo)

**Interfaces:**
- Consumes: `traitScores` y `areaTraitProfile` (Tarea 1), `suggestLine`, `lineForArea`, `stationProgress`, `isVisited` (en `core.js`) y `PERFILES` (Tarea 3), que se pasa como parámetro.
- Produces (todas en `core.js`):
  - `traitGap(mine: [{key,pct}], area: [{key,pct}]) -> { key, diff } | null`: la mayor diferencia `area − mine`, si es mayor que 25; a igualdad, el primero en orden de `RASGOS`.
  - `informeReading(ranked, mine, areaProf, areas, rasgos) -> string[]`: 2 o 3 frases. 1) «Tus respuestas se parecen más a {área #1}.» 2) «En rasgos, destacas en {r1} y {r2}.» (los dos `pct` más altos; a igualdad, por orden). 3) Con brecha: «El área suele usar más {rasgo}.» Sin brecha: «Tu perfil de rasgos se parece al del área.»
  - `stationStatus(state, station) -> 'Vista'|'En progreso'|'Sin empezar'`. Mueve la lógica de `js/pantallas-mapa.js:18-20` aquí y haz que el Mapa la use.
  - `referenceLine(state, ranked, lines) -> { line: id|null, suggested: id|null, fromGoal: boolean, exact: boolean }`. Si `state.goal` es una línea que existe, `line = goal` y `fromGoal = true`. Si no, `line = suggested`. `exact` viene de `suggestLine`.
  - `informePlan(state, lineObj|null, ranked, areas, stations) -> { d30: string[], d60: string[], d90: string[] }`. 30 días: el primer proyecto de `areas[#1].projects` cuyo `t` contenga «fin de semana» (si no hay, el primero) y las dos primeras estaciones de la línea que no estén en «Vista». 60 días: el primer proyecto con «2 semanas» (si no hay, el segundo) y «Haz esta pregunta a alguien del área: {ask}». 90 días: las demás estaciones que no estén en «Vista» (o «Repasa las estaciones de la línea» si no queda ninguna) y el primer proyecto del área #2. Sin línea, se omiten las estaciones.
  - `tutorQuestions(ranked, gap, refLine, areas, rasgos) -> string[]`: 3 o 4 preguntas. Siempre: «¿Qué materias o proyectos de la carrera me acercan a {área #1}?» y «¿Conoces a alguien en {área #1} o {área #2} con quien pueda platicar?». Con brecha: «Mi rasgo más lejos del área es {rasgo}: ¿qué actividad lo trabaja?». Con línea: «¿Qué opinas de {título} como meta para los próximos meses?». Si hay menos de 3, agrega «¿Qué te llamó la atención de este informe?».

- [ ] **Step 1: Write the failing tests** en `tests/informe.test.mjs`:
  - `traitGap`: diff de 26 da el rasgo; diff de 25 da `null`; el empate lo gana el primero de `RASGOS`.
  - `informeReading`: con brecha, 3 frases y la tercera contiene «suele usar más»; sin brecha, la tercera es «Tu perfil de rasgos se parece al del área.».
  - `stationStatus`: estado vacío da «Sin empezar»; un ítem con caja ≥ 1 da «En progreso»; todos los ítems con caja ≥ 1 dan «Vista».
  - `referenceLine`: meta válida distinta de la sugerida (`fromGoal: true`, con las dos ids); sin meta (`line === suggested`); meta con id inexistente (`'no-existe'`, cae en la sugerida); área #1 = `inv` (`exact: false` y `suggested` de la siguiente área).
  - `informePlan`: con estado vacío y la línea `edar-dev-jr`, `d30` incluye los nombres de `ESTACIONES['git']` y `ESTACIONES['datos']`; con `git` en «Vista», incluye `datos` y `sql`; con `line` null, ninguna lista menciona estaciones y nada falla.
  - `tutorQuestions`: con brecha y línea, 4 preguntas (las 2 fijas, la de brecha y la de línea); sin brecha y sin línea, 3 (las 2 fijas y «¿Qué te llamó la atención de este informe?»); nunca más de 4.
- [ ] **Step 2: Run** `node --test tests/informe.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** las seis funciones en `core.js`, expórtalas y cambia `js/pantallas-mapa.js:18-20` para que llame a `stationStatus`.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `Reglas del informe: brecha, lectura, vacante de referencia, plan y preguntas`.

### Task 5: Telarañas en SVG

**Files:**
- Create: `js/informe.js` (por ahora solo `radarSvg`)
- Test: `tests/informe.test.mjs`

**Interfaces:**
- Produces: `radarSvg(o) -> string`. `o = { ejes: string[], series: [{ valores: number[], trazo: 'solido'|'discontinuo', color: string, relleno?: string }], tam: number, fuente?: number, etiqueta: string }`. Devuelve un `<svg xmlns=… viewBox="0 0 W H" role="img" aria-label="{etiqueta}">` con anillos en 25, 50, 75 y 100, un radio por eje, un `<polygon>` por serie y un `<text>` por eje. Los valores se recortan a [0, 100] y `NaN` cuenta como 0. Los colores llegan como parámetro (en pantalla, `var(--…)` no sirve en pdfmake; el llamador pasa hex en el PDF y `currentColor` o variables en pantalla). Las etiquetas largas se parten en dos líneas con `<tspan>` (más de 14 caracteres). El `viewBox` deja margen para que ninguna etiqueta se salga: ancho estimado con 0.55 × fuente por carácter.
- `aria-label` y las etiquetas se escapan (`&`, `<`, `>`, `"`).

- [ ] **Step 1: Write the failing tests:**
  - 9 ejes y 1 serie: 4 anillos, 9 radios, 1 polígono con 9 puntos y 9 `<text>`.
  - 6 ejes y 2 series: 2 polígonos, el segundo con `stroke-dasharray`.
  - Valores `[-10, 150, NaN, …]`: los puntos quedan dentro del radio y en el centro donde corresponde.
  - `etiqueta: 'A & <B>'` sale escapada.
  - Etiquetas bien formadas: un contador de apertura y cierre por nombre de elemento da 0 (prueba simple sin dependencias; e2e valida con `DOMParser`).
- [ ] **Step 2: Run** `node --test tests/informe.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `radarSvg` en `js/informe.js`. Empieza en −90° y gira en sentido horario. Exporta con `module.exports`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `Telaraña en SVG compartida por pantalla y PDF`.

### Task 6: Definición del documento (`informeDoc`)

**Files:**
- Modify: `js/informe.js`
- Test: `tests/informe.test.mjs`

**Interfaces:**
- Consumes: todo lo de las Tareas 1 a 5, y `AREAS`, `SETS`, `LINEAS`, `ESTACIONES`, `PERFILES`, `REFS` y `REFS_GENERALES`, que se pasan en `datos.fuentes` para poder probar en Node sin globales.
- Produces: `informeDoc(datos) -> docDefinition` de pdfmake. `datos = { answers: number[], state, nombre: string, hoy: 'AAAA-MM-DD', fuentes: { AREAS, SETS, RASGOS, LINEAS, ESTACIONES, PERFILES, REFS, REFS_GENERALES } }`. También `nombreLimpio(s) -> string` (recorta los espacios de los extremos, deja 60 caracteres sin partir pares sustitutos y devuelve `''` si no queda nada) y `nombreArchivo(hoy) -> 'informe-mapa-de-areas-AAAA-MM-DD.pdf'`.
- Estructura (ver spec, «El PDF»): `pageSize: 'LETTER'`, `pageMargins: 71`, `defaultStyle: { font: 'SourceSerif', fontSize: 10.5, lineHeight: 1.35 }`, `footer(current, count)` con el texto de Global Constraints, `info: { title: 'Informe de orientación vocacional en computación' }`. Los nodos de primer nivel llevan `id` para las pruebas: `portada`, `resumen`, `s1`…`s7`, `refs`. La figura 1 y la figura 2 son nodos `{ svg: radarSvg(…) }` con colores hex y su pie «Figura N. …». Los encabezados se numeran «1. Resultados», «2. Perfil de la posición: {área}», …, «7. Método y límites», y luego «Referencias».
- Referencias citadas: `PERFILES[#1].refs`, los `refs[0]` de #2 y #3 (aparecen en la tabla) y `REFS_GENERALES`, sin repetir. Formato APA 7: `Autor. (Año). *Título*. Editorial. URL`, más «Consultado el D de mes de AAAA».

- [ ] **Step 1: Write the failing tests:**
  - Todos los ids existen, en orden.
  - Sin nombre (`''` o `'   '`): ningún texto de la portada contiene «Preparado para».
  - Con nombre `'Ana <b>&</b> 😀' + 'x'.repeat(200)`: la portada contiene `'Preparado para ' + nombreLimpio(...)`; el texto literal conserva `<b>` y su longitud es ≤ 60.
  - Área #1 `inv` (usa `keysFor('inv')`, igual que en e2e: elige en cada pregunta la opción con mayor `p.inv`): `s5` contiene «Aún no tenemos una vacante de investigación».
  - Meta distinta de la sugerida: `s5` contiene «El cuestionario sugiere también L».
  - Estado vacío y sin meta: no lanza error, y `s5` contiene «aún no empiezas esta línea».
  - Cada clave de `REFS` que aparece en `refs` sale de las áreas #1–#3 o de las generales, y no se repite.
  - `s3` tiene 8 entradas. Las dos de `whyAnswers` llevan la marca «(por qué te salió)».
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `informeDoc`, `nombreLimpio` y `nombreArchivo`. Usa las funciones de la Tarea 4. No toca el DOM.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `Definición del informe para pdfmake`.

### Task 7: pdfmake bajo demanda y descarga

**Files:**
- Create: `vendor/pdfmake/pdfmake.min.js` (0.2.20, desde `npm pack pdfmake@0.2.20`), `vendor/pdfmake/LICENSE`, `vendor/fonts/SourceSerif4-{Regular,It,Semibold,SemiboldIt}.ttf` (recortadas), `vendor/fonts/OFL.txt`, `tools/recortar-fuentes.sh`
- Modify: `js/informe.js` (`cargarPdfmake`, `descargarInforme`), `index.html` (`<script src="js/informe.js">` después de `ui.js`)
- Test: `tests/e2e.cjs` (función nueva `informeScenarios`, también con `E2E_ONLY=informe`)

**Interfaces:**
- Produces:
  - `cargarPdfmake() -> Promise<pdfMake>`. Inyecta **un solo** `<script src="vendor/pdfmake/pdfmake.min.js">` y memoriza la promesa mientras carga. Si falla, la olvida para permitir otro intento. Al cargar, configura `pdfMake.fonts = { SourceSerif: { normal, italics, bold, bolditalics } }` con URLs absolutas a `vendor/fonts/…` (resueltas con `new URL(rel, document.baseURI)`); pdfmake 0.2.20 las descarga por URL.
  - `descargarInforme(datos) -> Promise<void>`: carga, arma la definición con `informeDoc(datos)` y llama a `pdfMake.createPdf(doc).download(nombreArchivo(datos.hoy))`. Se rechaza si algo falla.
- El recorte de fuentes: `tools/recortar-fuentes.sh` usa `pyftsubset` (fonttools; el script lo instala con `pip install fonttools` si falta) con `--unicodes=U+0000-00FF,U+2010-2027,U+2030-203A,U+20AC,U+2190-2193,U+2212` sobre las TTF estáticas de Source Serif 4 del lanzamiento oficial de Adobe (`github.com/adobe-fonts/source-serif`, versión fijada en el script). La cursiva y la negrita cursiva usan Semibold/SemiboldIt como «bold», para no mezclar demasiados pesos.

- [ ] **Step 1: Write the failing e2e** `informeScenarios` (sirve `vendor/` desde el disco con `file://`, como el resto):
  - `'la primera carga no pide vendor/'`: escucha `page.on('request')` desde la entrada hasta el resultado; ninguna URL contiene `/vendor/`.
  - `'descargar el informe'`: con un resultado guardado (`quiz` en `openHome`), ejecuta `page.evaluate(() => descargarInforme({ answers, state, nombre: 'Ana Pérez', hoy: '2026-12-05', fuentes: {...globales} }))` dentro de `page.waitForEvent('download')`. El archivo empieza con `%PDF`; `pdftotext` contiene «Ana Pérez» y «Informe de orientación»; `pdfinfo` (o contar `/Type /Page\b`) da de 4 a 6 páginas; el nombre sugerido es `informe-mapa-de-areas-2026-12-05.pdf`.
  - Lo mismo con las trayectorias de `keysFor('inv')`, `keysFor('con')` y la de máximo texto (en cada pregunta, la opción con `c` más larga): de 4 a 6 páginas en las tres.
  - `'pdfmake bloqueado'`: `page.route(/vendor\/pdfmake/, r => r.abort())`; `descargarInforme` se rechaza; al quitar el bloqueo, un segundo intento descarga.
  - `'dos llamadas seguidas'`: con la ruta retenida 500 ms, dos `cargarPdfmake()` dejan un solo `<script src*="vendor/pdfmake">` en el DOM.
- [ ] **Step 2: Run** `E2E_ONLY=informe node tests/e2e.cjs`. Expected: FAIL (`descargarInforme` no está definido).
- [ ] **Step 3: Agrega** pdfmake 0.2.20 y su licencia. Corre `tools/recortar-fuentes.sh`. Comprueba con `du -cb vendor/pdfmake/pdfmake.min.js vendor/fonts/*.ttf` que el total es ≤ 2 MB (2,097,152 bytes).
- [ ] **Step 4: Implement** `cargarPdfmake` y `descargarInforme`. Agrega el script a `index.html`.
- [ ] **Step 5: Run** `E2E_ONLY=informe node tests/e2e.cjs` y `node --test tests/*.test.mjs`. Expected: PASS. Si pasa de 6 páginas, recorta primero la sección 6 a 3 preguntas, después acorta las lecturas `c`, y documenta lo que se hizo.
- [ ] **Step 6: Revisión visual:** `pdftoppm -r 60 -png` de los tres PDF a `$SHOTS_DIR`. Revisa que las figuras estén nítidas, que no haya huérfanas en los títulos (usa `headlineLevel` y `pageBreakBefore` de pdfmake si una sección queda partida justo tras su título) y que la tabla quepa.
- [ ] **Step 7: Commit** `pdfmake bajo demanda, fuente Source Serif 4 y descarga del informe`.

### Task 8: Bloque «Tu informe» en el resultado

**Files:**
- Modify: `js/pantallas-cuestionario.js` (`renderResult`, línea 374: el bloque va después de la nota «Es una afinidad…» y antes de `resultMore`), `css/app.css`
- Test: `tests/e2e.cjs` (en `informeScenarios`; también se ajustan las 4 aserciones `<= 1300` de las líneas 874, 1016, 1030 y 1043 a `<= 1750`)

**Interfaces:**
- Consumes: `traitScores`, `areaTraitProfile`, `RASGOS`, `informeReading`, `traitGap`, `radarSvg`, `descargarInforme` y `nombreLimpio`.
- Produces: el DOM `section#informe` con `h2#informe-h` «Tu informe», `.informe-figs` (dos SVG), una `ul.sr-only#informe-rasgos` con los 6 rasgos («Rigor: 83%»), `p#informe-lectura`, `label[for=informe-nombre]` «Tu nombre (opcional)», `input#informe-nombre` (`maxlength=60`, `autocomplete="name"`), `button#informe-descargar` «Descargar PDF», `p.fine` «4 a 6 páginas · para guardarlo o llevarlo a tu tutor» y `p#informe-estado` con `aria-live="polite"`.

- [ ] **Step 1: Write the failing e2e:**
  - Termina el cuestionario: existe `#informe`; dentro de `.informe-figs` hay 2 `svg`, y `DOMParser` los valida como `image/svg+xml` sin `parsererror`; los `aria-label` contienen «%»; `#informe-lectura` coincide con `informeReading` calculado en Node.
  - Altura del resultado ≤ 1750 a 390 px (actualiza las 4 aserciones).
  - A 320 px, `.informe-figs` apila: el `top` del segundo SVG es mayor que el `bottom` del primero. Sin scroll horizontal (`noHScroll`).
  - Tema oscuro: el trazo del polígono «tú» tiene un color computado distinto del fondo.
  - El nombre `'  Ana  '` y un clic en «Descargar PDF» dan la descarga; el texto del PDF contiene «Preparado para Ana»; `#informe-estado` pasa por «Preparando tu informe…» y termina en «Listo: revisa tus descargas»; el botón queda `disabled` durante la generación.
  - Doble clic rápido: un solo evento `download` en 3 s.
  - Con pdfmake bloqueado: `#informe-estado` muestra el mensaje de error; el botón vuelve a estar habilitado; `h1` y `.result-more` siguen ahí.
  - Después de descargar, `localStorage` no contiene «Ana» en ninguna llave.
  - Descubre con resultado guardado: aparece `#informe`.
  - Accesibilidad: el botón mide ≥ 44 px de alto y el `input` tiene etiqueta.
- [ ] **Step 2: Run** `E2E_ONLY=informe node tests/e2e.cjs`. Expected: FAIL.
- [ ] **Step 3: Implement** el bloque. En pantalla, las series usan `currentColor` y una variable del tema; el área es discontinua. Usa los estilos de `.informe-figs`: una cuadrícula de 2 columnas a partir de 340 px y de 1 columna debajo, con SVG de unos 160 px. El botón llama a `descargarInforme`, con `fuentes` armadas de las globales y `hoy` de `todayYmd()`.
- [ ] **Step 4: Run** `node tests/e2e.cjs` (completo) y `node --test tests/*.test.mjs`. Expected: PASS. Si la altura no cabe en 1750, mueve `.informe-figs` dentro de «Ver detalle», como dice el spec, y deja la lectura y el botón.
- [ ] **Step 5: Revisión visual:** capturas del bloque a 320, 360 y 390 px, en claro y oscuro (agrégalo a `visualPass`).
- [ ] **Step 6: Commit** `Resultado: bloque «Tu informe» con telarañas y descarga del PDF`.

### Task 9: README y revisión de contenido

**Files:**
- Modify: `README.md`

- [ ] **Step 1:** Agrega al README una sección «Informe en PDF» con estos temas: qué contiene, de dónde sale cada parte (`r`, `c`, `PERFILES`, `REFS`), cómo se calcula el perfil típico, la carga bajo demanda, cómo actualizar pdfmake y las fuentes (`tools/recortar-fuentes.sh`), cómo añadir una referencia (verificarla y fecharla) y que el nombre no se guarda.
- [ ] **Step 2:** Genera tres PDF de muestra (backend, investigación y consultoría) en la carpeta de capturas y compártelos con Axel junto con un resumen de `PERFILES`, las lecturas `c` y `REFS`, para su revisión de contenido antes del merge.
- [ ] **Step 3: Run** `node --test tests/*.test.mjs && node tests/e2e.cjs`. Expected: PASS.
- [ ] **Step 4: Commit** `README: informe en PDF`.
