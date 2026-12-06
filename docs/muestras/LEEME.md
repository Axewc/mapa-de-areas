# Muestras del informe PDF

Tres informes de ejemplo, generados con las trayectorias de respuestas que más favorecen a cada área y el nombre «Ana Pérez» (fecha fija 2026-12-05). Sirven para revisar el contenido antes de publicar. Cada uno tiene 6 páginas.

- `informe-muestra-backend.pdf`: primera área, Backend.
- `informe-muestra-investigacion.pdf`: primera área, Investigación.
- `informe-muestra-consultoria.pdf`: primera área, Consultoría tecnológica.

## Qué revisar

1. **Perfiles por área (`PERFILES` en `js/data-perfiles.js`).** Para cada área: `dia`, `equipo`, `exito`, `blandas`, `tecnicas`, `cansa` e `ia`. Están escritos para un puesto de entrada en México. Revisa que el día de trabajo, lo que cansa y el efecto de la IA se sientan reales, y que no prometan sueldos ni resultados. Aparecen en la sección «2. Perfil de la posición».
2. **Lecturas (`c` en cada opción de `SETS[3]`, `js/data-areas.js`).** Es la frase que el PDF muestra en «3. Tus respuestas comentadas». Deben estar en segunda persona, sin juicios de valor (ninguna respuesta es «mejor»). Los límites son 80 a 180 caracteres.
3. **Rasgos (`r` en cada opción).** Cuánto suma cada respuesta a Trato con personas, Construir, Explorar, Rigor, Calma ante la incertidumbre y Criterio frente a la IA (enteros de 1 a 3). De ahí salen la figura 2 y el «perfil típico» de cada área, que es la trayectoria que más favorece a esa área. Revisa que la figura 2 no sugiera diferencias que el cuestionario no puede sostener.
4. **Referencias pendientes.** `REFS` está vacío y `REFS_PENDIENTES = true` en `js/data-perfiles.js`: los textos no atribuyen nada a ninguna fuente y la sección «Referencias» no aparece. Para agregar una hay que abrir la fuente, verificar que dice lo que se le atribuye y fechar la consulta (ver «Informe en PDF» en el README).
5. **Tono general.** El informe debe sonar a conversación con un tutor, no a veredicto: «Resumen», «5. Brecha y plan» y «6. Para la conversación con tu tutor» son donde más se nota.

Para regenerar las muestras, sirve el repositorio por http (`python3 -m http.server`) o usa `INFORME_DIR=/ruta node tests/e2e.cjs`, que guarda los PDF de las pruebas.
