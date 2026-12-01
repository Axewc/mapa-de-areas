# Mapa navegable (pieza 1 de 3)

Spec hermana: `2026-12-01-anden-y-pasaporte-design.md` (pieza 2). Ligas (pieza 3): diseño aparte.

## Contexto y porqué

El objetivo es **más engagement** y que el sitio **se vea menos genérico**. La identidad de "mapa de transporte sobre papel" (`css/app.css`) hoy solo vive en la pestaña Mapa, y ahí mismo el mapa cuesta usarlo:
- Arrastrar **gira** el mapa en lugar de moverlo, y solo ±25°.
- Moverlo de lugar pide zoom más Mayús o el botón derecho del ratón.
- La rueda del ratón hace scroll de la página.
- En el teléfono, arrastrar en vertical hace scroll de la página, no mueve el mapa.
- El mapa es más alto que la pantalla del teléfono; en escritorio queda encerrado en 480 px.
- En modo oscuro, la "cartulina" del mapa se ve como una tarjeta pegada sobre la página.
- El tren casi no se ve.

Lo que pidió Axel:
- Arreglar la navegación del mapa, el contraste en oscuro, darle protagonismo al tren y revisar la geometría entre dispositivos.
- Competir con otros, con un **ranking global**.
- Recompensas con **sellos de pasaporte** y **rangos y ascensos**.
- Compartir el **resultado**, el **sello nuevo** y el **pasaporte o la línea**, como imagen y con vista previa del enlace.
- Estilo **tablero de andén**.

Decisiones de Axel en esta conversación:
- **Mapa a pantalla completa**, con **dos trazos** (vertical y horizontal).
- Identidad y Pasaporte se hacen **juntos**; las **ligas van después**.
- Imágenes generadas **en el navegador**, con **vista previa propia del enlace**.

## Orden (mi decisión, corregible)
1. **Mapa navegable.** Va antes porque arregla un problema de uso que ya existe, se puede hacer aparte (`js/mapa-3d.js`, `js/pantallas-mapa.js`, `js/data-lineas.js`) y su tren se reusa en la franja de Hoy.
2. **Andén y Pasaporte:** tablero, sellos y compartir.
3. **Ligas semanales.** Necesitan su propio diseño: alias, XP semanal calculado en el servidor, ligas Local → Expreso → Directo con descenso suave.

## Metas, no metas y anti-metas (todas las piezas)

**Metas**
- El mapa se explora como un mapa de verdad, en teléfono y en escritorio.
- La metáfora del metro se nota en todo el recorrido.
- Cada estación ganada deja algo coleccionable y presumible.
- Cada imagen compartida trae gente nueva.

**No metas**
- Ligas (pieza 3).
- Notificaciones, cuenta obligatoria, analítica.

**Anti-metas**
- Romper "nada pide cuenta".
- Culpa o castigo: los sellos no se pierden.
- Imágenes compartidas con datos personales.
- Perder la accesibilidad actual: 0 violaciones de axe, teclado, lectores de pantalla y movimiento reducido.
- Agregar un paso de build o dependencias en el cliente.

**Restricciones**
- ES5 clásico, sin build, que abre desde `file://`. Three.js r159 UMD bajo demanda, con el SVG como respaldo.
- Promesa de privacidad "Sin cuenta, nada sale de tu dispositivo".
- Hábito sin manipulación.
- Vercel sirve la carpeta tal cual.

---

## Pieza 1: Mapa navegable

### Enfoques considerados
- **Navegación:** Axel eligió **pantalla completa**. Se descartaron:
  - una vista previa con un botón "Explorar": dos pasos para llegar al mapa;
  - quedarse en la página con gestos nuevos: en el teléfono sigue peleando con el scroll.
- **Geometría:** Axel eligió **dos trazos**. Se descartaron:
  - un solo trazo más holgado: no aprovecha el escritorio;
  - dejar el trazo como está.
  - Costo aceptado: cada línea o estación nueva se acomoda dos veces. La herramienta lo hace sola.

### Pantalla Mapa a pantalla completa
- `#s-mapa` ocupa el alto visible (`100dvh`) entre una cabecera compacta y la barra inferior, sin scroll de página.
  - La cabecera lleva el título "Mapa", el conmutador 3D/2D y los controles: +, −, "Reencuadrar" y "Seguir al tren".
- **Panel inferior "Líneas y leyenda":**
  - Recogido, muestra una franja con su asa. Al tocarla o arrastrarla sube a media pantalla.
  - Contiene la leyenda actual y la lista de líneas con su %. Pasar por una línea la resalta (reusa `highlightLine`).
  - Es un botón con `aria-expanded`, y su contenido va en el DOM después del mapa.
- **Gestos con el dedo:**
  - un dedo: mover;
  - pellizco: zoom hacia el punto entre los dedos;
  - dos dedos girando: girar;
  - dos dedos en vertical: inclinar.
  - El lienzo usa `touch-action: none`, así que ya no compite con el scroll.
- **Gestos con ratón:** arrastrar mueve; la rueda hace zoom hacia el cursor (ya sin Ctrl); botón derecho o Mayús + arrastrar gira e inclina; doble clic acerca.
- **Teclado:** con el mapa enfocado, las flechas mueven, `+` y `−` hacen zoom y `0` reencuadra. Tab sigue recorriendo las estaciones con `ensureVisible`.
- **Límites:**
  - zoom de 0.8× a 4×;
  - se puede mover desde zoom 1, con tope en el borde del trazo;
  - el giro deja de estar topado en ±25°; se topa en ±90° para que el texto no quede al revés.
- **Cámara inicial:** encuadra la línea meta (su caja más margen). Sin meta, todo el trazo. "Reencuadrar" vuelve a ese encuadre.
- **2D (SVG):** el mismo modelo de mover y hacer zoom sobre el `viewBox`, sin giro. Sigue siendo el respaldo sin WebGL o con movimiento reducido.

### Fondo y modo oscuro
- **Se quita la cartulina** (`boardShape`, `matBoard` y `matEdge` en `buildScene`). El lienzo es transparente sobre `--paper`, y la sombra se proyecta sobre el papel con baja opacidad. No queda ningún rectángulo de otro tono.
- En oscuro, `recolor` baja la luz del cielo y el brillo propio de los materiales, para que las vías no se vean fosforescentes sobre `#141917`.
- **Interpretación mía:** "muy contrastante" se refiere al bloque de la cartulina, no a las líneas. Se valida con capturas de claro y oscuro lado a lado.

### Tren protagonista
- **Forma:** tren de 3 vagones articulados que siguen la curva de la vía.
  - La cabina va en tinta con frente amarillo (`--mark`) y faros.
  - Los vagones llevan franja del color de la línea y ventanas encendidas.
  - Es unas 2.5 veces más grande que hoy.
- **Qué representa:** tu avance. Sale de la primera estación de la meta, recorre lo que ya visitaste, llega a tu estación actual (`currentStation`) y se detiene con una pausa y un pequeño frenado.
  - Encima lleva un cartel HTML: "L1 · próxima: SQL". Es `aria-hidden`; la información ya está en la etiqueta de la estación.
  - Pasado un rato vuelve a salir. Ya no va y viene de punta a punta.
- **Seguir al tren:** la cámara lo sigue con un acercamiento suave. Tocar el mapa o mover la cámara lo suelta.
- **Movimiento reducido:** el tren queda quieto en tu estación actual, con su cartel.

### Dos trazos
- **Datos** (`js/data-lineas.js`): cada línea guarda `map`, `bends` y `badge` (vertical, 360 de ancho, como hoy) y además `mapH`, `bendsH` y `badgeH` (horizontal, unos 760 × 420).
- **Lógica:** `mapLayout(lines, stations, variant)` en `js/core.js` toma `'v'` o `'h'`. `mapIssues`, `mapCrossings` y `mapOverlaps` funcionan igual con las dos.
- **Herramienta:** `tools/acomodar-mapa.mjs --variant h` busca el trazo horizontal con el mismo recocido (ancho y alto por opción).
  - Al reacomodar el vertical, se le da más aire al centro (Git, SQL, Datos, Pruebas): separación mínima entre fichas y entre etiquetas como penalización nueva.
- **Cuál se usa:** el horizontal si el área del mapa es más ancha que alta; si no, el vertical.
  - Al girar el teléfono o cambiar el tamaño de la ventana, se cambia de trazo y se conserva la estación al centro.
- **Accesibilidad:**
  - toda estación tiene un área táctil de al menos 44 × 44 px en el encuadre inicial;
  - la etiqueta nunca baja de 12 px en pantalla al zoom de encuadre (si no cabe, se ocultan nombres como hoy con `tiny`, salvo la ruta meta);
  - el orden de Tab es el mismo en los dos trazos.

### Archivos
- Modificar:
  - `js/mapa-3d.js`: controles, cámara, tren, fondo y cambio de trazo;
  - `js/pantallas-mapa.js`: pantalla completa, panel inferior, gestos en 2D y elección de trazo;
  - `css/app.css`: alto de pantalla, panel, cabecera y cartel del tren;
  - `js/core.js`: `mapLayout` con variante;
  - `js/data-lineas.js`: `mapH`, `bendsH`, `badgeH` y el vertical reacomodado;
  - `tools/acomodar-mapa.mjs`: `--variant` y la penalización de aire;
  - `README.md`.
- Reusar: `mapNodeInfo`, `highlightLine`, `ensureVisible`, `fitDistance`, `placeOverlay`, `octiRoute` y `mapIssues`.

### Verificación (pieza 1)
- `node --test tests/*.test.mjs`:
  - `content.test.mjs` corre `mapIssues` sobre los **dos** trazos;
  - prueba nueva: toda estación de cada línea tiene coordenadas en `map` y en `mapH`;
  - `core.test.mjs` cubre `mapLayout(…, 'h')`.
- `E2E_ONLY=mapa3d SHOTS_DIR=… node tests/e2e.cjs`, con escenarios nuevos:
  - arrastrar con un dedo mueve el mapa y la página no hace scroll;
  - la rueda hace zoom;
  - pellizco simulado con CDP touch;
  - flechas y `+`/`−`;
  - el panel inferior abre y cierra, y su lista resalta la línea;
  - al pasar de 390×844 a 844×390 cambia al trazo horizontal;
  - "Seguir al tren";
  - con movimiento reducido el tren queda en la estación actual.
- Capturas en claro y oscuro a 360, 390, 844×390 y 1280×900: sin rectángulo de fondo y sin scroll horizontal.
- axe sobre Mapa con el panel abierto y cerrado: 0 violaciones.
- Revisión a mano en un teléfono real si es posible: Safari y Chrome no se han probado (límite ya documentado).

---

## Lo que queda para quien construya
- El modelado exacto del tren y los vagones, y el tiempo de pausa.
- Las medidas del panel inferior.
- El ancho y alto exactos del trazo horizontal.
