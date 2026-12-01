# Andén y Pasaporte (pieza 2 de 3)

Va después de `2026-12-01-mapa-navegable-design.md` (pieza 1), cuyo tren reusa la franja de Hoy. Contexto, metas y anti-metas comunes están en esa spec.

## Pieza 2: Andén y Pasaporte (resumen del diseño; spec propia)

### Tablero de andén
- **Componente `.board`:** panel de tinta con texto mono amarillo y split-flap solo con `prefers-reduced-motion: no-preference`. El texto es real.
- **Entrada:** tablero "SALIDAS" donde cada puerta es una fila, más la franja de las 12 líneas.
  - Con `?ref=`: "Alguien salió X. ¿Y tú?", que lleva directo al cuestionario.
- **Hoy:**
  - "PRÓXIMA SALIDA" (reusa `describeSession`) con el botón "Abordar";
  - franja de ruta con el tren de la pieza 1 en 2D;
  - fila de sellos de la meta.
- **Elegir meta:** lista de salidas, cada fila con franja de color, L#, puesto, empresa, puntos por estación y nivel.
- **Cierre de sesión:** "Llegaste a…", animación de sellar si hay sello nuevo y "Compartir sello".

### Pasaporte
- `stampsOf(state, lines, stations)` en `js/core.js`, **derivado del estado**: sin cambios a `mapa.v2`, `mergeState` ni Supabase.
- **Sello de estación**, con dos niveles:
  - **tinta:** estación visitada (`isVisited`);
  - **dorado:** los 6 ítems en caja ≥ 4.
- **Sello de línea:** cuando todas sus estaciones tienen sello.
- **Diseño:** SVG determinista por estación, con anillos del color de cada línea que pasa por ella. Sin fecha (mi decisión: no cambia el esquema).
- **Sello nuevo:** se detecta comparando `stampsOf` antes y después de la sesión o del atajo.
- **Pantalla `#s-pasaporte`**, desde Yo y desde Hoy: 38 sellos, primero los de la meta; los que faltan, en contorno punteado.

### Compartir
- **`js/compartir.js`:** canvas 1080×1920 con tres tarjetas: resultado, sello y pasaporte. Sin correo.
  - Se comparte con `navigator.share({ files })`; si no se puede, se descarga el PNG y se copia el enlace.
- **Vista previa sin servidor (mi decisión, corregible):** `tools/generar-compartir.mjs` genera de antemano las páginas `/r/<área>`, `/s/<estación>` y `/l/<línea>` (59 en total), con `og:image` de 1200×630 hecha con Playwright. Cada una redirige a `/?ref=…`.
  - `vercel.json` con `cleanUrls`.
  - Límite: la vista previa del enlace no muestra tu % personal; la imagen sí.
- **Botones:** en el resultado, en el cierre con sello nuevo, en el Pasaporte y en la Línea meta.

### Verificación (pieza 2)
- Pruebas de `stampsOf` y del sello nuevo.
- Prueba de contenido: existe la página y la `og:image` de cada área, estación y línea.
- e2e: entrada con tablero y con `?ref`, Hoy con "Abordar", sello al cerrar sesión, Pasaporte, y compartir con `navigator.share` simulado y con el respaldo de descarga.
- Revisión visual a 360, 390 y 1280 px, claro y oscuro; axe con 0 violaciones.

## Lo que queda para quien construya
- La tipografía y la duración del split-flap.
- Las formas de los sellos y el diseño fino de las tarjetas para compartir.
