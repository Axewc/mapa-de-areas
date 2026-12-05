# Informe en PDF del cuestionario: diseño

Fecha: 5 dic 2026 · Estado: decisiones aprobadas en conversación y revisión del constructor incorporada; pendiente de aprobación de Axel

## Por qué

El resultado del cuestionario (entrega 2) orienta en pantalla y luego se pierde: solo queda en el dispositivo y se comparte como una línea de texto («Copiar mi resultado»). El estudiante no tiene nada que llevar a una asesoría.

El informe resuelve eso: un PDF que el estudiante **guarda y comparte con su tutor**. Debe aguantar una conversación de unos 20 minutos, verse serio (estilo académico) y explicar a fondo **el perfil que se busca en esas posiciones, más allá de lo técnico pero sin dejarlo fuera**.

## Objetivo

Al terminar el cuestionario, el estudiante ve una explicación breve de su resultado (con dos telarañas) y puede descargar un PDF de 4 a 6 páginas con estilo académico.

**Éxito:**
- Un toque en «Descargar PDF» baja un archivo `.pdf` real, sin cuenta y sin diálogo de impresión.
- El PDF tiene entre 4 y 6 páginas, con texto seleccionable y figuras nítidas.
- Un tutor que no conoce el sitio entiende el informe sin abrirlo.
- La primera carga del sitio no crece: la librería del PDF solo se descarga al pedir el informe.

### Lo que decidió Axel

- **Destinatario:** el estudiante, para guardarlo y compartirlo con su tutor.
- **Dos telarañas:** una de las 9 áreas (afinidad) y otra de rasgos personales.
- **Secciones**, además de portada y resumen: perfil de la posición; respuestas comentadas con nota de método; brecha con la vacante sugerida y plan de 30, 60 y 90 días; tabla de las tres primeras áreas y referencias.
- **Extensión:** 4 a 6 páginas.
- **Nombre:** opcional.
- **Generación:** en el navegador con pdfmake (enfoque A, abajo).
- **Los seis rasgos** (abajo), confirmados tras la revisión.
- **Brecha y plan contra la meta que ya estudia**, si tiene una; si no, contra la línea sugerida.

### Lo que decidí yo (corregible)

- **El nombre no se guarda.** Se escribe en un campo antes de descargar, solo va en la portada de ese PDF y no toca `localStorage` ni Supabase.
- **Seis rasgos, cada uno una cualidad (no pares de opuestos)**, porque una telaraña representa magnitudes: un eje «personas ↔ sistemas» no tiene un «más» claro hacia afuera. Sustituyen a los pares que propuse en la conversación:
  1. **Trato con personas:** entender necesidades, explicar y negociar.
  2. **Construir:** gusto por terminar algo que otros usan.
  3. **Explorar:** preguntas abiertas, investigar y aprender lo desconocido.
  4. **Rigor:** detalle, verificación y precisión.
  5. **Calma ante la incertidumbre:** decidir con información incompleta, incidentes y riesgo.
  6. **Criterio frente a la IA:** revisar, cuestionar y supervisar lo que propone un asistente.
- **Sección extra breve: «Para la conversación con tu tutor»**, con 3 o 4 preguntas generadas del resultado. Encaja con el porqué y cuesta media página. Si sobra, es lo primero que se recorta.
- **Contenido escrito por mí, revisado por Axel** antes del merge, con fuentes verificables. No se cita nada que no se haya abierto y confirmado.
- **Tamaño carta**, porque es el estándar en México.

## Enfoques considerados

| Enfoque | Qué es | A favor | En contra |
|---|---|---|---|
| **A. pdfmake en el navegador (elegido)** | Una librería describe el documento (párrafos, tablas, SVG, saltos) y descarga el archivo | Descarga directa; texto seleccionable; paginación automática; SVG nítido; sin servidor ni cuenta | Unos 1.5 MB entre librería y fuente (se carga solo al pedir el informe); el diseño del PDF es un segundo «molde» aparte del HTML |
| B. Hoja de impresión + `window.print()` | Vista «Informe» con estilos de impresión | Sin dependencias; el informe también se lee en pantalla | No es una descarga directa; en teléfono el flujo de imprimir confunde; márgenes y encabezados cambian según el navegador |
| C. Generarlo en el servidor | Función de Supabase con navegador sin interfaz | Idéntico en todos los dispositivos | Exige red y cuenta; el cuestionario hoy funciona sin cuenta |
| Descartado: html2pdf | Convierte la página en imagen | — | Texto borroso y no seleccionable; archivo pesado |

Axel eligió A porque «descargar» debe ser literal y la calidad tiene que ser la que espera un tutor.

## Alcance

**Entra:**
- Capa de rasgos: etiquetas por opción del cuestionario v3 y puntuación de rasgos.
- Contenido nuevo por área: perfil de la posición, rasgos típicos y referencias.
- Lectura comentada por opción del cuestionario v3.
- Bloque «Tu informe» en la pantalla de resultado (dos telarañas pequeñas, lectura breve, nombre opcional y botón).
- Generador de telarañas en SVG, compartido por la pantalla y el PDF.
- Generación del PDF con pdfmake cargado bajo demanda.
- Pruebas unitarias, de contenido y e2e; README.

**No entra:** guardar el nombre, enviar el PDF por correo, un portal para tutores, cambios a la vista docente, cambios a la puntuación de áreas (`p`), cambios de esquema en Supabase, otros idiomas.

**Antimetas** (cosas que harían fracasar la función aunque técnicamente sirva):
- Que suene a veredicto o a prueba psicométrica: nada de «eres introvertido» ni «no sirves para X». El tono es «tus respuestas apuntan a…».
- Citar referencias inventadas o enlaces que no se abrieron.
- Que el resultado en pantalla se vuelva largo otra vez (el problema que resolvió la entrega 2).
- Que un fallo al cargar la librería bloquee o rompa el resultado.

## Datos nuevos

### Rasgos en el cuestionario (`js/data-areas.js`)

Cada opción de `SETS[3]` gana un campo `r` junto a `p`: `r: { per: 2, cri: 1 }`. Las claves son `per` (trato con personas), `con` (construir), `exp` (explorar), `rig` (rigor), `inc` (calma ante la incertidumbre) e `ia` (criterio frente a la IA). Los valores son enteros de 0 a 3, y las claves en 0 se omiten. **Decisión mía:** van en la misma opción que su texto y sus puntos `p`, para editarlos juntos. La clave `con` ya existe en `AREAS` (consultoría), pero en `r` es otro espacio de nombres; si confunde, el constructor la renombra a `cons`.

- `RASGOS` (en el mismo archivo): orden y nombres de los seis ejes, más una frase de una línea para cada uno.
- `MAXR[3][rasgo]`: máximo posible por rasgo, igual que `MAXP`.
- `traitScores(answers, v)` en `core.js`: porcentaje de cada rasgo contra su máximo, en el orden de `RASGOS`.
- **Perfil típico del área en rasgos (decisión mía, tras la revisión):** no se escribe a mano. Es `traitScores` de la trayectoria que más puntos da al área (en cada pregunta, la opción con mayor `p[área]`; a igualdad, la de mayor suma de `r`, luego la primera). Así el estudiante y el área están en la misma escala: los dos son «lo que sale de responder el cuestionario». Un valor escrito a mano de 0 a 100 no se compara con un porcentaje que nadie puede llenar en los seis ejes a la vez, y casi siempre diría «el área pide más».
- **Brecha en rasgos:** solo se menciona el rasgo con la mayor diferencia a favor del área si supera 25 puntos, y siempre como «el área suele usar más X», nunca como carencia. Si ninguna diferencia supera 25, la lectura dice que el perfil se parece al del área.
- Las etiquetas **no cambian** la puntuación de áreas ni el texto de las preguntas. `validQuiz` y `mapa.quiz` no cambian: los rasgos se recalculan a partir de las respuestas guardadas.

### Lectura por opción

Cada opción de `SETS[3]` gana `c`: una frase en segunda persona que interpreta esa elección («Te fijas primero en quién va a usarlo; eso pesa mucho en producto y consultoría»). Sin juicios de valor; entre 80 y 180 caracteres.

### Perfiles por área (`js/data-perfiles.js`, archivo nuevo)

`PERFILES[areaKey]` para las 9 áreas:

| Campo | Contenido |
|---|---|
| `dia` | Cómo es un día o una semana típica (2 a 4 frases) |
| `equipo` | Con quién trabajas y cómo (1 a 2 frases) |
| `exito` | Cómo se mide si lo haces bien (1 a 2 frases) |
| `blandas` | 4 o 5 habilidades no técnicas, cada una con su porqué en una línea |
| `tecnicas` | 4 o 5 habilidades técnicas, alineadas con los `asks` de las líneas del área cuando existen |
| `cansa` | Antiperfil honesto: qué suele cansar o frustrar en el área (1 a 2 frases, sin desalentar) |
| `ia` | Cómo está cambiando el puesto con la IA (2 a 3 frases) |
| `refs` | 1 a 3 claves de `REFS` |

`REFS[clave] = { autor, anio, titulo, editorial?, url, consultado }`: bibliografía compartida. Incluye fuentes generales (O*NET OnLine, los currículos de ACM/IEEE) y las específicas de cada área. Cada entrada se verifica abriéndola; `consultado` es la fecha de esa verificación. El archivo se carga con los demás scripts porque la pantalla de resultado usa `rasgos` en la telaraña pequeña (pesa unos pocos KB).

**Investigación** también tiene perfil, aunque no tenga línea.

## Pantalla de resultado: bloque «Tu informe»

Va después de «Tus otras dos áreas» y la nota de afinidad, y antes de «Ver detalle»:

```
Tu informe
[telaraña de áreas]   [telaraña de rasgos: tú vs. el área #1]
Tus respuestas se parecen más a Desarrollo backend. En rasgos, destacas en
Rigor y Construir; el área pide además Calma ante la incertidumbre.
Tu nombre (opcional) [______________]
[ Descargar PDF ]   4 a 6 páginas · para guardarlo o llevarlo a tu tutor
```

- **Telarañas pequeñas:** unos 160 px cada una, lado a lado a partir de 360 px de ancho. A 320 px se apilan. Llevan colores del tema, claro y oscuro.
- **Lectura:** 2 o 3 frases generadas con reglas fijas: área #1, los dos rasgos más altos y la brecha en rasgos (ver «Datos nuevos»).
- **Accesibilidad:** cada SVG lleva `role="img"` y un `aria-label` que resume las cifras. Hay también una lista oculta visualmente con los seis rasgos y sus porcentajes. Las barras de áreas del detalle siguen siendo la alternativa en texto de la primera telaraña.
- **Altura:** el límite del resultado sube de unos 1,200 px a **unos 1,650 px** a 390 px de ancho, y la prueba e2e se ajusta a ese número. Si no cabe, las telarañas pasan a «Ver detalle» y en el bloque quedan la lectura y el botón.
- **El bloque también aparece en Descubre** cuando hay un resultado guardado, porque es la misma pantalla.

### Botón «Descargar PDF»

1. Al tocarlo, se desactiva y una región `aria-live` dice «Preparando tu informe…».
2. Si pdfmake no está cargado, se inyectan sus scripts (`vendor/pdfmake/…`) y se espera su `load`. Un segundo toque mientras carga no inyecta nada más.
3. Se arma el documento con `informeDoc(datos)` y se descarga como `informe-mapa-de-areas-AAAA-MM-DD.pdf`.
4. Al terminar dice «Listo: revisa tus descargas». Si falla la carga (sin red o CDN bloqueado), dice «No se pudo preparar el informe. Revisa tu conexión e inténtalo otra vez», y el botón vuelve a funcionar. El resto del resultado no se ve afectado.

El nombre se recorta a 60 caracteres, se quitan espacios al inicio y al final, y se usa como texto plano (pdfmake no interpreta HTML).

## El PDF

Tamaño carta, márgenes de 2.5 cm, fuente con serifas (Source Serif 4: regular, cursiva y negrita; licencia OFL) en 10.5 pt con interlineado 1.35. Pie de página: «Mapa de áreas · Informe de orientación · página N de M». Encabezados numerados.

**Contenido, en orden (objetivo: 5 páginas):**

0. **Portada y resumen** (página 1): título «Informe de orientación vocacional en computación», nombre (si se dio), fecha, versión del cuestionario. Debajo, un **Resumen** de unas 120 palabras: área #1, las dos siguientes, rasgos destacados, línea sugerida y una frase de alcance («Este informe describe afinidades, no aptitudes»).
1. **Resultados.** *Figura 1:* telaraña de las 9 áreas (porcentaje de afinidad). *Figura 2:* telaraña de los seis rasgos, con tu perfil y el perfil típico del área #1 superpuestos. Leyenda distinguible sin color (línea continua contra discontinua). Cada figura lleva pie y un párrafo de lectura.
2. **Perfil de la posición: {área #1}.** 2.1 Un día de trabajo · 2.2 Con quién trabajas · 2.3 Cómo se mide el éxito · 2.4 Habilidades no técnicas · 2.5 Habilidades técnicas (incluye lo que pide la vacante sugerida) · 2.6 Lo que suele cansar · 2.7 Cómo lo está cambiando la IA.
3. **Tus respuestas comentadas.** Las 8 preguntas: pregunta en cursiva, tu respuesta y su lectura (`c`). Marca las dos de «Por qué te salió».
4. **Tus tres áreas.** Tabla: área, afinidad, rasgo más pedido, línea sugerida, un proyecto para probarla.
5. **Brecha y plan.**
   5.1 **Vacante de referencia:** la meta del estudiante (`state.goal`) si tiene una; si no, la línea sugerida. Si la meta y la sugerida son distintas, una línea aparte dice «El cuestionario sugiere también L# {título}, {empresa}». Se muestra título, empresa, nivel y fecha en que se leyó. Lista de sus estaciones con tu avance, con las mismas etiquetas que el Mapa (`js/pantallas-mapa.js`): «Vista» (`isVisited`), «En progreso» (`stationProgress` > 0) o «Sin empezar». Sin avance, se dice «aún no empiezas esta línea». Si el área #1 es Investigación, se usa la frase de la entrega 2 sobre la línea más cercana.
   5.2 **Plan de 30, 60 y 90 días**, armado con reglas fijas: a los 30 días, un proyecto corto del área #1 y las dos primeras estaciones que no estén «Vista»; a los 60, un proyecto de dos semanas y la conversación con alguien del área (la pregunta `ask`); a los 90, el resto de las estaciones y un proyecto del área #2.
6. **Para la conversación con tu tutor.** Tres o cuatro preguntas generadas del resultado (por ejemplo: «Mi rasgo más bajo frente al área es X: ¿qué materia o actividad lo trabaja?»).
7. **Método y límites.** Cómo se calcula la afinidad (8 preguntas, puntos por opción, porcentaje contra el máximo posible) y cómo se calculan los rasgos. Límites: pocas preguntas, autorreporte, no mide aptitud ni conocimiento, y las vacantes son de una fecha concreta.
- **Referencias** en formato APA 7, solo las citadas en el texto: las del área #1, las de las áreas #2 y #3 que aparezcan en la tabla, y las generales.

El documento se describe en una función pura `informeDoc(datos)` (en `js/informe.js`, archivo nuevo) que devuelve la definición de pdfmake. `datos` = `{ answers, state, nombre, hoy }`. Sin DOM, para probarla con Node.

## Telarañas: `radarSvg`

Función pura en `js/informe.js`: `radarSvg({ ejes: [{ etiqueta }], series: [{ valores: [0..100], estilo }], tam, tema })` devuelve una cadena SVG. Una sola implementación para la pantalla y el PDF (pdfmake acepta SVG). Incluye anillos de referencia en 25, 50, 75 y 100, etiquetas que no se salen del lienzo, y valores fuera de rango recortados a 0 o 100. La pantalla inserta la cadena (los datos son estáticos y numéricos; el nombre nunca entra en un SVG).

## Archivos

| Archivo | Cambio |
|---|---|
| `js/data-areas.js` | `r` y `c` en cada opción de `SETS[3]`; `RASGOS`, `MAXR` |
| `js/data-perfiles.js` | Nuevo: `PERFILES`, `REFS` |
| `js/core.js` | `traitScores`, reglas de lectura y plan (funciones puras) |
| `js/informe.js` | Nuevo: `radarSvg`, `informeDoc`, carga bajo demanda y descarga |
| `js/pantallas-cuestionario.js` | Bloque «Tu informe» en el resultado |
| `css/app.css` | Estilos del bloque |
| `index.html` | Los dos scripts nuevos; pdfmake **no** se incluye aquí |
| `vendor/pdfmake/` | pdfmake fijado a una versión exacta, más la fuente Source Serif 4 y su licencia |
| `tests/` | Pruebas nuevas (abajo) |
| `README.md` | Sección del informe |

**pdfmake y la fuente:** se guardan en el repo (no CDN), con versión exacta, y Vercel los sirve tal cual. El sitio sigue sin build. Si la versión elegida carga fuentes por URL, se usan los `.ttf` directo; si no, un archivo `vfs` generado una vez con un script en `tools/` y guardado en el repo. Lo decide el constructor, con un límite: **2 MB en total cargados bajo demanda**.

## Pruebas

**Unitarias y de contenido** (`node --test tests/*.test.mjs`):
- Cada opción de `SETS[3]` tiene `r` válido (claves conocidas, enteros de 0 a 3) y `c` de 80 a 180 caracteres.
- Cada rasgo aparece en al menos 3 preguntas y puede llegar a 100%.
- `traitScores`: trayectorias conocidas y respuestas vacías.
- Perfil típico en rasgos: determinista para cada área, y cada área tiene al menos un rasgo por encima de 50.
- `PERFILES`: las 9 áreas con todos los campos; cada `refs` apunta a una entrada de `REFS` con `url` https y `consultado`.
- `radarSvg`: número de ejes y vértices; recorte de valores; SVG bien formado (se valida con un parser XML).
- `informeDoc`: con meta distinta de la sugerida, usa la meta y menciona la sugerida; sin meta, usa la sugerida; contiene todas las secciones; sin nombre no aparece el campo vacío; con nombre aparece tal cual (incluidos `<`, `&` y acentos); maneja Investigación como área #1; sin estado de estudio no falla; solo cita referencias usadas.

**e2e** (`node tests/e2e.cjs`):
- Termina el cuestionario y ve «Tu informe» con dos SVG, la lectura y el botón; la altura está bajo el nuevo límite a 390 px.
- «Descargar PDF» produce una descarga `.pdf`: empieza con `%PDF`, tiene de 4 a 6 páginas, y el nombre escrito aparece en el texto extraído.
- Con `vendor/pdfmake` bloqueado: aparece el mensaje de error, el botón se puede reintentar y el resto del resultado sigue igual.
- La primera carga del sitio no pide nada de `vendor/pdfmake`.
- El bloque aparece en Descubre con un resultado guardado.
- Accesibilidad: botón de al menos 44 px, campo con etiqueta, `aria-label` en las telarañas, mensajes en `aria-live`.

**Revisión visual:** páginas del PDF convertidas a PNG (por ejemplo con `pdftoppm`) para dos o tres perfiles distintos (backend, investigación, consultoría); bloque en pantalla a 320, 360 y 390 px, en claro y oscuro.

**Revisión de contenido:** Axel lee los 9 perfiles, las lecturas `c` y las referencias antes del merge.

## Riesgos

- **Calidad del contenido:** perfiles genéricos o etiquetas de rasgos mal puestas hacen que el informe suene a horóscopo. Mitigación: basarlo en fuentes, aplicar la prueba de alcanzabilidad de rasgos y la revisión de Axel.
- **Rasgos con 8 preguntas:** la resolución es baja. Se dice en «Método y límites», y la telaraña muestra afinidades, no medidas.
- **iOS Safari y las descargas:** pdfmake abre el PDF o lo descarga según la versión. Se prueba en WebKit con Playwright y se documenta el comportamiento.
- **Peso:** la fuente con serifas y la librería suman alrededor de 1.5 MB. Se cargan solo bajo demanda y se mide en e2e.
- **Más de 6 páginas:** el perfil o las respuestas comentadas pueden alargarse. Hay una prueba que cuenta páginas en los perfiles más largos; si se pasa, se recorta primero la sección 6.

## Lo que queda para el constructor

- La versión exacta de pdfmake y cómo cargar la fuente (URL o `vfs`), dentro del límite de 2 MB.
- La geometría y los colores de la telaraña, dentro del tema actual.
- La redacción final, revisada por Axel.
