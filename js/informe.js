/* Informe de orientación: telarañas en SVG y (más adelante) documento PDF.
   ES5 clásico. El SVG usa solo elementos básicos para que lo entienda
   svg-to-pdfkit (pdfmake) y también el navegador. */
(function () {
  var INF = {};

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function num(n) { return Math.round(n * 100) / 100; }

  var OBJETIVO = 18, MAX_LINEAS = 3;

  // Parte una etiqueta de más de 14 caracteres en 2 o 3 líneas equilibradas,
  // cortando solo en espacios y sin truncar nada. Con tope (pantalla): el menor número de renglones equilibrados en
  // que ninguno pasa de tope caracteres (o de la palabra más larga, si es mayor), sin límite de renglones.
  function partir(txt, tope) {
    txt = String(txt);
    if (txt.length <= (tope || 14)) return [txt];
    var pal = txt.split(' '), n = pal.length;
    var k = Math.min(MAX_LINEAS, Math.max(2, Math.ceil(txt.length / OBJETIVO)), n);
    if (n < 2) return [txt];
    // Programación dinámica: reparte las palabras en k líneas minimizando la línea más larga.
    var len = function (i, j) { return pal.slice(i, j).join(' ').length; };
    var memo = {};
    var mejor = function (i, r) {
      var key = i + ':' + r;
      if (memo[key]) return memo[key];
      var res;
      if (r === 1) res = { max: len(i, n), cortes: [] };
      else {
        res = { max: Infinity, cortes: [] };
        for (var j = i + 1; j <= n - r + 1; j++) {
          var sub = mejor(j, r - 1), m = Math.max(len(i, j), sub.max);
          if (m < res.max) res = { max: m, cortes: [j].concat(sub.cortes) };
        }
      }
      memo[key] = res;
      return res;
    };
    if (tope) {
      var meta = tope;
      pal.forEach(function (w) { if (w.length > meta) meta = w.length; });
      for (k = 2; k < n && mejor(0, k).max > meta; k++);
    }
    var cortes = mejor(0, k).cortes, out = [], ini = 0, c;
    for (c = 0; c < cortes.length; c++) { out.push(pal.slice(ini, cortes[c]).join(' ')); ini = cortes[c]; }
    out.push(pal.slice(ini).join(' '));
    return out;
  }

  // Opciones solo para la pantalla: o.linea (tope de caracteres por renglón de las etiquetas, con partir) y o.ajustado
  // (el lienzo se ciñe a lo que ocupa cada etiqueta, en vez de dejar el margen de la más larga en los cuatro lados).
  function radarSvg(o) {
    var ejes = o.ejes, n = ejes.length, series = o.series || [];
    var R = o.tam / 2, f = o.fuente || 11, ct = o.texto || 'currentColor', cg = o.rejilla || '#999999', lh = f * 1.2, gap = 6;
    var lineas = ejes.map(function (t) { return partir(t, o.linea); });
    var maxLen = 0;
    lineas.forEach(function (ls) { ls.forEach(function (l) { if (l.length > maxLen) maxLen = l.length; }); });
    var mx = maxLen * 0.55 * f + gap + 4;
    var maxL = 1;
    lineas.forEach(function (ls) { if (ls.length > maxL) maxL = ls.length; });
    var my = maxL * lh + gap + 4;
    var W = num(o.tam + 2 * mx), H = num(o.tam + 2 * my);
    var cx = W / 2, cy = H / 2;
    var ang = function (i) { return -Math.PI / 2 + 2 * Math.PI * i / n; };
    // Hasta qué seno la etiqueta se centra en vertical junto a su eje (más allá va arriba o abajo). Ajustado: 0.6, para
    // que las etiquetas de varios renglones de los ejes laterales no bajen sobre las de abajo.
    var tv = o.ajustado ? 0.6 : 0.3;
    // Línea base del primer renglón de una etiqueta de nl renglones, con ly = posición del eje (relativa o absoluta).
    var base = function (sn, ly, nl) {
      if (sn < -tv) return ly - (nl - 1) * lh;
      if (sn > tv) return ly + f;
      return ly - (nl - 1) * lh / 2 + f * 0.35;
    };
    var dys = ejes.map(function () { return 0; }); // corrimiento vertical de cada etiqueta (solo ajustado)
    if (o.ajustado) {
      // Caja de cada etiqueta respecto al centro (misma colocación que abajo; ancho estimado con 0.55 por carácter).
      var caja = function (e) {
        var ce = Math.cos(ang(e)), se = Math.sin(ang(e)), le = lineas[e], w = 0;
        le.forEach(function (l) { w = Math.max(w, l.length * 0.55 * f); });
        var lx = (R + gap) * ce, ty = base(se, (R + gap) * se, le.length) + dys[e];
        var ax = ce > 0.3 ? lx : (ce < -0.3 ? lx - w : lx - w / 2);
        return { x0: ax, x1: ax + w, y0: ty - f, y1: ty + (le.length - 1) * lh + f * 0.3, sn: se };
      };
      // Si dos etiquetas vecinas se tocan, la que está más arriba o más abajo se aleja en su dirección.
      for (var pasada = 0; pasada < 20; pasada++) {
        var movio = false;
        for (var e = 0; e < n; e++) {
          var a = caja(e), en = (e + 1) % n, b = caja(en);
          if (!(a.x0 < b.x1 + 2 && b.x0 < a.x1 + 2 && a.y0 < b.y1 + 2 && b.y0 < a.y1 + 2)) continue;
          var mueve = Math.abs(a.sn) >= Math.abs(b.sn) ? e : en, m = mueve === e ? a : b, otra = mueve === e ? b : a;
          dys[mueve] += m.sn >= 0 ? otra.y1 + 2 - m.y0 : -(m.y1 + 2 - otra.y0);
          movio = true;
        }
        if (!movio) break;
      }
      var x0 = -R, x1 = R, y0 = -R, y1 = R;
      for (e = 0; e < n; e++) {
        var cj = caja(e);
        x0 = Math.min(x0, cj.x0); x1 = Math.max(x1, cj.x1); y0 = Math.min(y0, cj.y0); y1 = Math.max(y1, cj.y1);
      }
      W = num(x1 - x0 + 8); H = num(y1 - y0 + 8);
      cx = num(4 - x0); cy = num(4 - y0);
    }
    var out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.etiqueta) + '">'];
    var i, k;

    [25, 50, 75, 100].forEach(function (v) {
      out.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + num(R * v / 100) + '" fill="none" stroke="' + cg + '" stroke-opacity="0.45" stroke-width="0.75"/>');
    });
    for (i = 0; i < n; i++) {
      out.push('<line x1="' + cx + '" y1="' + cy + '" x2="' + num(cx + R * Math.cos(ang(i))) + '" y2="' + num(cy + R * Math.sin(ang(i))) +
        '" stroke="' + cg + '" stroke-opacity="0.45" stroke-width="0.75"/>');
    }
    series.forEach(function (s) {
      var pts = [];
      for (k = 0; k < n; k++) {
        var v = Number(s.valores[k]);
        if (!(v > 0)) v = 0;
        if (v > 100) v = 100;
        pts.push(num(cx + R * v / 100 * Math.cos(ang(k))) + ',' + num(cy + R * v / 100 * Math.sin(ang(k))));
      }
      out.push('<polygon points="' + pts.join(' ') + '" fill="' + (s.relleno || 'none') + '"' + (s.relleno ? ' fill-opacity="0.2"' : '') +
        ' stroke="' + s.color + '" stroke-width="1.5" stroke-linejoin="round"' +
        (s.trazo === 'discontinuo' ? ' stroke-dasharray="4 3"' : '') + '/>');
    });
    for (i = 0; i < n; i++) {
      var c = Math.cos(ang(i)), sn = Math.sin(ang(i)), ls = lineas[i];
      var x = num(cx + (R + gap) * c), y0 = cy + (R + gap) * sn;
      var anchor = c > 0.3 ? 'start' : (c < -0.3 ? 'end' : 'middle');
      var y = base(sn, y0, ls.length) + dys[i];
      var t = '<text x="' + x + '" y="' + num(y) + '" font-size="' + f + '" text-anchor="' + anchor + '" fill="' + ct + '">';
      ls.forEach(function (l, j) {
        t += '<tspan x="' + x + '" dy="' + (j === 0 ? 0 : num(lh)) + '">' + esc(l) + '</tspan>';
      });
      out.push(t + '</text>');
    }
    out.push('</svg>');
    return out.join('');
  }

  // ---------- Documento PDF (pdfmake) ----------
  // Funciones de core.js y data-areas.js: con require en Node, globales en el navegador (se buscan al usarlas,
  // así no importa el orden de carga de los scripts).
  var depCache = null;
  function deps() {
    if (depCache) return depCache;
    var d = {}, src, k, i;
    if (typeof module !== 'undefined' && typeof require === 'function') {
      src = [require('./core.js'), require('./data-areas.js')];
      for (i = 0; i < src.length; i++) for (k in src[i]) d[k] = src[i][k];
    } else {
      /* global whyAnswers, suggestLine, lineForArea, traitGap, informeReading, stationStatus, referenceLine,
         informePlan, tutorQuestions, emptyState, traitHighlights, scoreAnswers, traitScores, areaTraitProfile */
      d = { whyAnswers: whyAnswers, traitHighlights: traitHighlights, suggestLine: suggestLine, lineForArea: lineForArea, traitGap: traitGap,
        informeReading: informeReading, stationStatus: stationStatus, referenceLine: referenceLine,
        informePlan: informePlan, tutorQuestions: tutorQuestions, emptyState: emptyState,
        scoreAnswers: scoreAnswers, traitScores: traitScores, areaTraitProfile: areaTraitProfile };
    }
    depCache = d;
    return d;
  }

  var TITULO = 'Informe de orientación vocacional en computación';
  var COLOR = { tu: '#B3261E', area: '#222222', rejilla: '#BBBBBB', texto: '#222222' };
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var SIN_REFS = 'Las referencias bibliográficas de este informe están en revisión y se añadirán en una versión posterior.';

  // '2026-12-05' -> '5 de diciembre de 2026'
  function fechaLarga(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    if (!m) return String(ymd || '');
    return Number(m[3]) + ' de ' + MESES[Number(m[2]) - 1] + ' de ' + m[1];
  }

  // Recorta espacios, deja 60 unidades sin partir un par sustituto; '' si no queda nada.
  function nombreLimpio(s) {
    var t = typeof s === 'string' ? s.replace(/^\s+|\s+$/g, '') : '';
    if (t.length > 60) {
      var c = t.charCodeAt(59);
      t = t.slice(0, c >= 0xD800 && c <= 0xDBFF ? 59 : 60);
    }
    return t;
  }

  function nombreArchivo(hoy) { return 'informe-mapa-de-areas-' + hoy + '.pdf'; }

  // headlineLevel: lo usa pageBreakBefore para no dejar títulos solos al pie de una página.
  function h1(t) { return { text: t, style: 'h1', headlineLevel: 1 }; }
  function h2(t) { return { text: t, style: 'h2', headlineLevel: 2 }; }
  function p(t) { return { text: t, style: 'p' }; }
  function lineaPorId(lines, id) {
    for (var i = 0; i < lines.length; i++) if (lines[i].id === id) return lines[i];
    return null;
  }
  function nombreLinea(l) { return 'L' + l.n + ' ' + l.title + ', ' + l.company; }
  function sinPunto(s) { return String(s).replace(/[.\s]+$/, ''); }
  function cita(r) { return '(' + sinPunto(r.autor) + ', ' + r.anio + ')'; }
  function citas(keys, REFS) {
    var out = [];
    for (var i = 0; i < keys.length; i++) if (REFS[keys[i]]) out.push(cita(REFS[keys[i]]));
    return out.join('; ');
  }
  function listaRasgo(rasgos, key) {
    for (var i = 0; i < rasgos.length; i++) if (rasgos[i].key === key) return rasgos[i];
    return { name: key, nom: key };
  }
  // Rasgo con el porcentaje más alto; a igualdad, el primero del orden de RASGOS.
  function rasgoMayor(prof) {
    var best = prof[0];
    for (var i = 1; i < prof.length; i++) if (prof[i].pct > best.pct) best = prof[i];
    return best.key;
  }
  function habilidades(list) {
    return { ul: (list || []).map(function (h) { return { text: [{ text: h.n + ': ', bold: true }, h.d] }; }), style: 'lista' };
  }

  // Referencias citadas: todas las del área #1, la primera de #2 y #3, y las generales; sin repetir y existentes.
  function refsCitadas(ranked, PERFILES, REFS, generales) {
    var keys = [], i;
    function add(k) { if (k && REFS[k] && keys.indexOf(k) === -1) keys.push(k); }
    var r1 = (PERFILES[ranked[0].key] || {}).refs || [];
    for (i = 0; i < r1.length; i++) add(r1[i]);
    for (i = 1; i < 3 && i < ranked.length; i++) add(((PERFILES[ranked[i].key] || {}).refs || [])[0]);
    for (i = 0; i < (generales || []).length; i++) add(generales[i]);
    return keys;
  }

  // APA 7: Autor. (Año). *Título*. Editorial. Consultado el D de mes de AAAA, de URL
  function refApa(r) {
    var tit = sinPunto(r.titulo);
    var resto = '. ' + (r.editorial ? sinPunto(r.editorial) + '. ' : '');
    if (r.consultado && r.url) resto += 'Consultado el ' + fechaLarga(r.consultado) + ', de ' + r.url;
    else if (r.url) resto += r.url;
    else if (r.consultado) resto += 'Consultado el ' + fechaLarga(r.consultado) + '.';
    resto = resto.replace(/\s+$/, '');
    return { text: [sinPunto(r.autor) + '. (' + r.anio + '). ', { text: tit, italics: true }, resto], style: 'ref' };
  }

  function informeDoc(datos) {
    var D = deps(), F = datos.fuentes;
    var AREAS = F.AREAS, SETS = F.SETS, RASGOS = F.RASGOS, LINEAS = F.LINEAS, ESTACIONES = F.ESTACIONES;
    var PERFILES = F.PERFILES || {}, REFS = F.REFS || {};
    var answers = datos.answers || [];
    var state = datos.state && datos.state.items ? datos.state : D.emptyState();
    var nombre = nombreLimpio(datos.nombre);
    var set = SETS[3];

    var ranked = D.scoreAnswers(answers, 3);
    var k1 = ranked[0].key, a1 = AREAS[k1], a2 = AREAS[ranked[1].key], a3 = AREAS[ranked[2].key];
    var mine = D.traitScores(answers, 3);
    var prof1 = D.areaTraitProfile(k1, 3);
    var hl = D.traitHighlights(mine, prof1), gap = hl.gap;
    var lectura = D.informeReading(ranked, mine, prof1, AREAS, RASGOS);
    var alto1 = listaRasgo(RASGOS, hl.top[0]).nom, alto2 = listaRasgo(RASGOS, hl.top[1]).nom;
    var sug = D.suggestLine(ranked, LINEAS);
    var ref = D.referenceLine(state, ranked, LINEAS);
    var refObj = ref.line ? lineaPorId(LINEAS, ref.line) : null;
    var sugObj = sug.line ? lineaPorId(LINEAS, sug.line) : null;
    var citadas = refsCitadas(ranked, PERFILES, REFS, F.REFS_GENERALES);
    var pf = PERFILES[k1] || {};
    var c = [];

    // ---- Portada ----
    var portada = [{ text: TITULO, style: 'titulo' }];
    if (nombre) portada.push({ text: 'Preparado para ' + nombre, style: 'portadaDato' });
    portada.push({ text: fechaLarga(datos.hoy) + ' · Cuestionario «' + set.name + '», versión 3 · Mapa de áreas', style: 'portadaDato' });
    c.push({ id: 'portada', stack: portada, margin: [0, 16, 0, 16] });

    // ---- Resumen ----
    var pct = function (r) { return r.pct + '%'; };
    var res = 'Tus respuestas se parecen más a ' + a1.name + ' (' + pct(ranked[0]) + ' de afinidad), seguido de ' +
      a2.name + ' (' + pct(ranked[1]) + ') y ' + a3.name + ' (' + pct(ranked[2]) + '). ' +
      'En los seis rasgos de estilo de trabajo destacas en ' + alto1 + ' y ' + alto2 +
      (gap ? '; ' + a1.name + ' suele usar más ' + listaRasgo(RASGOS, gap.key).nom + '. ' : ', y tu perfil se parece al típico del área. ');
    if (sugObj) {
      res += sug.exact ? 'Como vacante de referencia te sugerimos ' + nombreLinea(sugObj) + '. ' :
        'Como aún no tenemos una vacante de ' + (k1 === 'inv' ? 'investigación' : a1.name.toLowerCase()) +
        ', te sugerimos una de tu siguiente área, ' + AREAS[sug.area].name.toLowerCase() + ': ' + nombreLinea(sugObj) + '. ';
      if (ref.fromGoal && ref.line !== sug.line && refObj) res += 'Ya estudias para ' + nombreLinea(refObj) + ', y el plan usa esa meta. ';
    }
    res += 'Este informe describe afinidades, no aptitudes: resume lo que elegiste en ocho preguntas y sirve para conversar y explorar, no para decidir por ti.';
    c.push({ id: 'resumen', stack: [h1('Resumen'), p(res)] });

    // ---- 1. Resultados ----
    var keys = Object.keys(AREAS);
    var pctArea = {};
    ranked.forEach(function (r) { pctArea[r.key] = r.pct; });
    var fig1 = radarSvg({
      ejes: keys.map(function (k) { return AREAS[k].name; }),
      series: [{ valores: keys.map(function (k) { return pctArea[k]; }), trazo: 'solido', color: COLOR.tu, relleno: COLOR.tu }],
      tam: 168, fuente: 10, texto: COLOR.texto, rejilla: COLOR.rejilla,
      etiqueta: 'Afinidad con las nueve áreas'
    });
    var fig2 = radarSvg({
      ejes: RASGOS.map(function (r) { return r.name; }),
      series: [
        { valores: mine.map(function (m) { return m.pct; }), trazo: 'solido', color: COLOR.tu, relleno: COLOR.tu },
        { valores: prof1.map(function (m) { return m.pct; }), trazo: 'discontinuo', color: COLOR.area }
      ],
      tam: 170, fuente: 12, texto: COLOR.texto, rejilla: COLOR.rejilla,
      etiqueta: 'Tus rasgos y el perfil típico de ' + a1.name
    });
    // Sin salto forzado: la sección 1 sigue al resumen. Tamaños pensados para el papel: el texto de las figuras queda a
    // 8 pt o más (fuente × ancho / ancho del viewBox; lo comprueba una prueba). Con nueve ejes, el radio de la figura 1
    // debe ser unas 9 veces la letra para que las etiquetas de arriba no se encimen (tam 168, fuente 10).
    // Figura 1 sola, con el pie al costado; abajo, la figura 2 con su pie y su leyenda, y junto a ella las dos lecturas.
    var lectura2 = /^En rasgos, /.test(lectura[1]) ? lectura[1].replace(/^En rasgos, /, 'En la figura 2, ') : 'En la figura 2: ' + lectura[1];
    c.push({ id: 's1', stack: [
      { stack: [
        h1('1. Resultados'),
        { columns: [
          { width: 340, svg: fig1 },
          { width: '*', text: 'Figura 1. Afinidad con las nueve áreas: para cada área, el porcentaje de sus puntos posibles que sumaron tus respuestas.', style: 'pie', margin: [0, 24, 0, 0] }
        ], columnGap: 12 }
      ], unbreakable: true },
      { columns: [
        { width: 250, stack: [
          { svg: fig2, width: 250 },
          { text: 'Figura 2. Tus seis rasgos de estilo de trabajo frente al perfil típico de ' + a1.name + '.', style: 'pie' },
          { text: 'Línea continua: tus respuestas. Línea discontinua: perfil típico de ' + a1.name + '.', style: 'leyenda' }
        ] },
        { width: '*', stack: [
          p('En la figura 1, cada eje es un área. Tus tres primeras son ' + a1.name + ' (' + pct(ranked[0]) + '), ' + a2.name + ' (' + pct(ranked[1]) + ') y ' +
            a3.name + ' (' + pct(ranked[2]) + '). Un valor alto no es una calificación: dice que elegiste opciones parecidas a lo que se hace en esa área.'),
          // Cómo se arma el perfil típico lo explica la sección 7; aquí basta con decir qué muestra la comparación.
          p(lectura2 + ' ' + lectura[2] + ' Compararte con el perfil típico muestra en qué se parece tu forma de trabajar a la del área, no si te falta algo.')
        ] }
      ], columnGap: 14, unbreakable: true, margin: [0, 6, 0, 0] }
    ] });

    // ---- 2. Perfil de la posición ----
    var s2 = [h1('2. Perfil de la posición: ' + a1.name)];
    // Subtítulos de la sección 2 en línea con su párrafo («2.1 Un día de trabajo. Tu día…»); antes de una lista, solos.
    var sec2 = function (t, body) {
      if (!body) return;
      if (typeof body === 'string') s2.push({ text: [{ text: t + '. ', bold: true }, body], style: 'p' });
      else { s2.push({ text: t, bold: true, style: 'sub', headlineLevel: 2 }); s2.push(body); }
    };
    sec2('2.1 Un día de trabajo', pf.dia);
    sec2('2.2 Con quién trabajas', pf.equipo);
    sec2('2.3 Cómo se mide el éxito', pf.exito);
    // 2.4 y 2.5 lado a lado: son listas de frases cortas y en dos columnas ocupan menos alto.
    var hab = [];
    if (pf.blandas) hab.push({ width: '*', stack: [{ text: '2.4 Habilidades no técnicas', bold: true, style: 'sub' }, habilidades(pf.blandas)] });
    if (pf.tecnicas) hab.push({ width: '*', stack: [{ text: '2.5 Habilidades técnicas', bold: true, style: 'sub' }, habilidades(pf.tecnicas)] });
    if (hab.length) s2.push({ columns: hab, columnGap: 16 });
    if (pf.tecnicas) {
      var lineaA1 = D.lineForArea(k1, LINEAS);
      var lo = lineaA1 ? lineaPorId(LINEAS, lineaA1) : null;
      if (lo && lo.asks && lo.asks.length) {
        // En un párrafo, una frase tras otra (cada una ya termina en punto y empieza con mayúscula, que puede ser un
        // nombre propio como Excel o Python): en lista ocupaban varios renglones más.
        s2.push(p('Lo que pide la vacante sugerida, ' + nombreLinea(lo) + ': ' +
          lo.asks.map(function (x) { return sinPunto(x) + '.'; }).join(' ')));
      }
    }
    sec2('2.6 Lo que suele cansar', pf.cansa);
    sec2('2.7 Cómo lo está cambiando la IA', pf.ia);
    var c1 = citas(pf.refs || [], REFS);
    if (c1) s2.push({ text: 'Fuentes: ' + c1 + '.', style: 'nota' });
    c.push({ id: 's2', stack: s2 });

    // ---- 3. Tus respuestas comentadas ----
    var why = D.whyAnswers(set, answers, k1);
    var s3 = [h1('3. Tus respuestas comentadas'),
      p('Para cada pregunta, la opción que elegiste y lo que suele indicar. La lectura describe esa elección, no a ti; ' +
        'las marcadas con «(por qué te salió)» son las que más te acercaron a ' + a1.name + '.')];
    set.qs.forEach(function (q, i) {
      var o = q.opts[answers[i]];
      // Un párrafo por pregunta: la pregunta en cursiva, tu opción en negritas y su lectura. Así no quedan renglones
      // casi vacíos al final de cada pregunta.
      var e = [{ text: (i + 1) + '. ' + q.q + ' ', italics: true }, { text: o ? o.t : 'Sin respuesta', bold: true }];
      if (why.indexOf(i) !== -1) e.push({ text: ' (por qué te salió)', italics: true });
      if (o && o.c) e.push({ text: '. ' + o.c });
      // Sin «unbreakable»: un párrafo puede seguir en la página siguiente, como cualquier otro; irrompible dejaba huecos.
      s3.push({ id: 'r' + (i + 1), stack: [{ text: e }], style: 'respuesta' });
    });
    c.push({ id: 's3', stack: s3 });

    // ---- 4. Tus tres áreas ----
    var body = [[
      { text: 'Área', style: 'th' }, { text: 'Afinidad', style: 'th' }, { text: 'Rasgo más pedido', style: 'th' },
      { text: 'Línea sugerida', style: 'th' }, { text: 'Un proyecto para probarla', style: 'th' }
    ]];
    ranked.slice(0, 3).forEach(function (r, i) {
      var a = AREAS[r.key];
      var cit = i === 0 ? '' : citas((((PERFILES[r.key] || {}).refs) || []).slice(0, 1), REFS);
      var lid = D.lineForArea(r.key, LINEAS), l = lid ? lineaPorId(LINEAS, lid) : null;
      var pr = (a.projects || [])[0];
      body.push([
        a.name + (cit ? ' ' + cit : ''),
        pct(r),
        listaRasgo(RASGOS, rasgoMayor(D.areaTraitProfile(r.key, 3))).name,
        l ? nombreLinea(l) : 'Aún sin vacante',
        pr ? pr.n + ' (' + pr.t + ')' : ''
      ]);
    });
    c.push({ id: 's4', stack: [
      { text: '4. Tus tres áreas', style: 'h1', headlineLevel: 1, id: 'h-s4' },
      { table: { headerRows: 1, keepWithHeaderRows: 1, dontBreakRows: true, widths: ['21%', '12%', '17%', '25%', '25%'], body: body }, layout: 'lightHorizontalLines', style: 'tabla' },
      { text: 'Rasgo más pedido: el más alto del perfil típico del área. Proyecto: de la ficha del área en el sitio.', style: 'nota' }
    ] });

    // ---- 5. Brecha y plan ----
    var s5 = [h1('5. Brecha y plan'), h2('5.1 Vacante de referencia')];
    if (sugObj && !sug.exact) {
      s5.push(p('Aún no tenemos una vacante de ' + (k1 === 'inv' ? 'investigación' : a1.name.toLowerCase()) +
        '; te sugerimos la de ' + AREAS[sug.area].name.toLowerCase() + ', tu siguiente área.'));
    }
    if (refObj) {
      s5.push({ text: [{ text: (ref.fromGoal ? 'Tu meta: ' : 'Línea sugerida: ') }, { text: nombreLinea(refObj), bold: true },
        '. Nivel: ' + refObj.level + '. Vacante leída el ' + fechaLarga(refObj.seen) + '; la publicación puede haber cambiado.'], style: 'p' });
      if (ref.fromGoal && sugObj && sugObj.id !== refObj.id) s5.push(p('El cuestionario sugiere también ' + nombreLinea(sugObj) + '.'));
      var est = refObj.stations.map(function (id) { return ESTACIONES[id]; }).filter(Boolean);
      var algo = false;
      var items = est.map(function (st) {
        var s = D.stationStatus(state, st);
        if (s !== 'Sin empezar') algo = true;
        return [st.name + ': ', { text: s, bold: s === 'Vista' }];
      });
      // En un solo párrafo, separadas por «·». Si ninguna está empezada, sin repetir «Sin empezar» en cada una.
      if (algo) {
        s5.push({ text: ['Tu avance en sus estaciones del mapa: '].concat(items.reduce(function (acc, x, j) { return acc.concat(j ? [' · '] : [], x); }, []), '.'), style: 'p' });
      } else {
        s5.push(p('Como aún no empiezas esta línea (sus estaciones están «Sin empezar»), el plan arranca por las primeras. En orden de estudio: ' +
          est.map(function (st) { return st.name; }).join(' · ') + '.'));
      }
    } else {
      s5.push(p('Por ahora no hay vacantes para tus áreas.'));
    }
    var plan = D.informePlan(state, refObj, ranked, AREAS, ESTACIONES);
    // Los tres plazos lado a lado, en una tabla sin rayas de una fila. No es irrompible: si no cabe, la fila se parte
    // entre páginas en lugar de dejar un hueco; el título no se queda solo (pageBreakBefore).
    var cols = [['A 30 días', plan.d30], ['A 60 días', plan.d60], ['A 90 días', plan.d90]].filter(function (x) { return x[1].length; });
    if (cols.length) {
      s5.push(h2('5.2 Plan de 30, 60 y 90 días'));
      s5.push({ table: {
        widths: cols.map(function () { return '*'; }),
        body: [cols.map(function (x) { return { stack: [{ text: x[0], style: 'h3' }, { ul: x[1].slice(), style: 'planLista' }] }; })]
      }, layout: 'noBorders', margin: [0, 0, 0, 4] });
    }
    c.push({ id: 's5', stack: s5 });

    // ---- 6. Para la conversación con tu tutor ----
    c.push({ id: 's6', stack: [
      h1('6. Para la conversación con tu tutor'),
      p('Preguntas para llevar a la plática. No tienen respuesta correcta; sirven para empezar.'),
      { ol: D.tutorQuestions(ranked, gap, refObj, AREAS, RASGOS), style: 'lista' }
    ] });

    // ---- 7. Método y límites ----
    var s7 = [h1('7. Método y límites'),
      p('Afinidad. El cuestionario tiene ocho preguntas. Cada opción da puntos a una o más de las nueve áreas, y la afinidad con un área ' +
        'es el porcentaje de los puntos que sumaron tus respuestas frente al máximo posible para esa área.'),
      p('Rasgos. Cada opción suma también de 1 a 3 puntos a uno o más de los seis rasgos, y cada rasgo se calcula igual, contra su máximo posible. ' +
        'El perfil típico de un área sale de elegir, en cada pregunta, la opción que más puntos le da a esa área.'),
      p('Límites. Son pocas preguntas y es autorreporte: describe lo que prefieres hoy y no mide aptitud ni conocimiento. ' +
        'Con ocho preguntas, una sola respuesta mueve bastante un rasgo. Las vacantes se leyeron en una fecha concreta y pueden haber cambiado.')];
    var cg = citas(F.REFS_GENERALES || [], REFS);
    if (cg) s7.push({ text: 'Fuentes generales: ' + cg + '.', style: 'nota' });
    if (!citadas.length) s7.push(p(SIN_REFS));
    c.push({ id: 's7', stack: s7 });

    // ---- Referencias ----
    if (citadas.length) {
      var lista = citadas.map(function (k) { return REFS[k]; }).sort(function (x, y) {
        var ax = sinPunto(x.autor).toLowerCase(), ay = sinPunto(y.autor).toLowerCase();
        return ax < ay ? -1 : ax > ay ? 1 : (x.anio - y.anio);
      });
      c.push({ id: 'refs', stack: [h1('Referencias')].concat(lista.map(refApa)) });
    }

    return {
      pageSize: 'LETTER',
      pageMargins: 71,
      info: { title: TITULO },
      defaultStyle: { font: 'SourceSerif', fontSize: 10.5, lineHeight: 1.35 },
      footer: function (current, count) {
        return { text: 'Mapa de áreas · Informe de orientación · página ' + current + ' de ' + count, style: 'pie', alignment: 'center', margin: [71, 24, 71, 0] };
      },
      content: c,
      // Títulos sin quedar solos al pie: si un título de sección empieza en el último 12 % de la altura útil (unos 78 pt,
      // lo justo para el título y unos renglones), pasa a la página siguiente; un subtítulo, en el último 8 %. El de la
      // sección 4 pide el 22 % (unos 143 pt): la tabla no parte filas y su encabezado más la primera fila miden hasta 110 pt.
      // verticalRatio es la fracción de la altura útil ya ocupada donde empieza el nodo.
      pageBreakBefore: function (node) {
        var r = node.startPosition ? node.startPosition.verticalRatio : 0;
        if (node.id === 'h-s4') return r > 0.78;
        if (node.headlineLevel === 1) return r > 0.88;
        if (node.headlineLevel === 2) return r > 0.92;
        return false;
      },
      styles: {
        titulo: { fontSize: 18, bold: true, lineHeight: 1.15, margin: [0, 0, 0, 8] },
        portadaDato: { fontSize: 11, margin: [0, 0, 0, 2] },
        h1: { fontSize: 13, bold: true, lineHeight: 1.2, margin: [0, 8, 0, 3] },
        h2: { fontSize: 11, bold: true, margin: [0, 4, 0, 1] },
        sub: { margin: [0, 2, 0, 1] },
        h3: { italics: true, margin: [0, 4, 0, 1] },
        p: { margin: [0, 0, 0, 4] },
        pie: { fontSize: 9, italics: true, lineHeight: 1.2, margin: [0, 2, 0, 4] },
        leyenda: { fontSize: 9, lineHeight: 1.2, margin: [0, 0, 0, 6] },
        nota: { fontSize: 9, lineHeight: 1.2, margin: [0, 2, 0, 4] },
        lista: { margin: [0, 0, 0, 4] },
        planLista: { fontSize: 9.5, lineHeight: 1.25 },
        respuesta: { margin: [0, 0, 0, 4] },
        tabla: { fontSize: 9, lineHeight: 1.2, margin: [0, 0, 0, 4] },
        th: { bold: true },
        ref: { fontSize: 9.5, margin: [0, 0, 0, 4] }
      }
    };
  }

  // ---------- Carga bajo demanda y descarga ----------
  var PDFMAKE_SRC = 'vendor/pdfmake/pdfmake.min.js';
  var FUENTES = { normal: 'SourceSerif4-Regular.ttf', italics: 'SourceSerif4-It.ttf', bold: 'SourceSerif4-Semibold.ttf', bolditalics: 'SourceSerif4-SemiboldIt.ttf' };
  var cargando = null;
  var colgadas = 0; // cargas de pdfmake que vencieron sin load ni error

  function inyectarScript() {
    return new Promise(function (ok, mal) {
      if (window.pdfMake && window.pdfMake.createPdf) { ok(); return; }
      var s = document.querySelector('script[data-pdfmake]');
      if (!s) {
        s = document.createElement('script');
        // Tras una carga colgada, otra dirección: el navegador uniría la nueva petición a la que sigue sin responder.
        s.src = PDFMAKE_SRC + (colgadas ? '?r=' + colgadas : '');
        s.setAttribute('data-pdfmake', '');
        s.async = true;
        document.head.appendChild(s);
      }
      s.addEventListener('load', function () { ok(); });
      s.addEventListener('error', function () {
        if (s.parentNode) s.parentNode.removeChild(s); // así otro intento vuelve a pedirlo
        mal(new Error('No se pudo cargar pdfmake'));
      });
    });
  }

  function bajarFuente(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('No se pudo bajar ' + url);
      return r.arrayBuffer();
    });
  }

  // -> Promise<pdfMake>. Un solo <script> aunque se llame varias veces; si falla, se olvida para permitir otro intento.
  // pdfMake.fonts lleva las URL absolutas de vendor/fonts/. Las fuentes se bajan aquí y se dejan en pdfMake.vfs con esa
  // misma URL como nombre: pdfmake 0.2.20 ya no las pide, y un fallo de red rechaza esta promesa en lugar de perderse
  // dentro de pdfmake (que no avisa a quien llamó a download).
  // Si el <script> o las fuentes no responden (ni load ni error), la carga se rechaza a los cargarPdfmake.esperaMs (60 s)
  // y se quita el <script> colgado: así descargarInforme también termina, y el siguiente intento pide el script y las
  // fuentes con otra dirección (?r=N), porque el navegador uniría la petición nueva a la que sigue colgada.
  function cargarPdfmake() {
    if (cargando) return cargando;
    var reloj;
    var limite = new Promise(function (ok, mal) {
      reloj = setTimeout(function () {
        if (!(window.pdfMake && window.pdfMake.createPdf)) {
          var s = document.querySelector('script[data-pdfmake]');
          if (s && s.parentNode) s.parentNode.removeChild(s);
        }
        colgadas++; // también si lo colgado eran las fuentes
        mal(new Error('pdfmake no cargó a tiempo'));
      }, cargarPdfmake.esperaMs);
    });
    var carga = inyectarScript().then(function () {
      var fonts = {}, urls = [], k;
      for (k in FUENTES) {
        fonts[k] = new URL('vendor/fonts/' + FUENTES[k], document.baseURI).href;
        urls.push(fonts[k]);
      }
      return Promise.all(urls.map(function (u) { return bajarFuente(colgadas ? u + '?r=' + colgadas : u); })).then(function (bufs) {
        var pm = window.pdfMake, vfs = pm.vfs || {};
        for (var i = 0; i < urls.length; i++) vfs[urls[i]] = new Uint8Array(bufs[i]);
        pm.vfs = vfs;
        pm.fonts = { SourceSerif: fonts };
        return pm;
      });
    });
    carga.then(function () { clearTimeout(reloj); }, function () { clearTimeout(reloj); });
    var esta = cargando = Promise.race([carga, limite]);
    esta.then(null, function () { if (cargando === esta) cargando = null; });
    return esta;
  }
  cargarPdfmake.esperaMs = 60000;

  // ¿El rechazo sin atender viene de pdfmake? pdfmake 0.2 lanza cadenas ('File ... not found in virtual file system') o
  // errores cuya pila pasa por pdfmake.min.js; los de otras partes de la página (otra cadena, otro error) no cuentan.
  function dePdfmake(r) {
    if (typeof r === 'string') return /virtual file system|pdfmake/i.test(r);
    return !!(r && typeof r.stack === 'string' && r.stack.indexOf('pdfmake') !== -1);
  }

  // Carga pdfmake, arma el informe y lo descarga como informe-mapa-de-areas-AAAA-MM-DD.pdf. Siempre termina:
  // se rechaza si algo falla, también si el error ocurre dentro de pdfmake después de llamar a download (sale como
  // promesa rechazada sin atender) o si pdfmake no avisa en descargarInforme.esperaMs (30 s). Una carga colgada la
  // corta cargarPdfmake.esperaMs (60 s, aparte: bajar 1.6 MB en una red lenta puede tardar).
  function descargarInforme(datos) {
    return cargarPdfmake().then(function (pm) {
      return new Promise(function (ok, mal) {
        var reloj = setTimeout(function () { fin(new Error('pdfmake no terminó a tiempo')); }, descargarInforme.esperaMs);
        var hecho = false;
        function fin(e) {
          if (hecho) return;
          hecho = true;
          clearTimeout(reloj);
          window.removeEventListener('unhandledrejection', alFallar);
          if (e) mal(e); else ok();
        }
        function alFallar(ev) {
          if (!dePdfmake(ev.reason)) return;
          ev.preventDefault();
          fin(ev.reason instanceof Error ? ev.reason : new Error(String(ev.reason)));
        }
        window.addEventListener('unhandledrejection', alFallar);
        try {
          pm.createPdf(informeDoc(datos)).download(nombreArchivo(datos.hoy), function () { fin(); });
        } catch (e) {
          fin(e);
        }
      });
    });
  }
  descargarInforme.esperaMs = 30000;

  INF.radarSvg = radarSvg;
  INF.informeDoc = informeDoc;
  INF.nombreLimpio = nombreLimpio;
  INF.nombreArchivo = nombreArchivo;
  INF.cargarPdfmake = cargarPdfmake;
  INF.descargarInforme = descargarInforme;
  if (typeof module !== 'undefined') module.exports = INF;
  else {
    var g = typeof window !== 'undefined' ? window : this;
    g.radarSvg = radarSvg; g.informeDoc = informeDoc; g.nombreLimpio = nombreLimpio; g.nombreArchivo = nombreArchivo;
    g.cargarPdfmake = cargarPdfmake; g.descargarInforme = descargarInforme;
  }
})();
