// Sello SVG de una estación: determinista (mismo id y nivel, mismo dibujo). Usa elNS de ui.js.
// level: 'ink' | 'gold' | 'none'. opts.size: px CSS (96 por omisión); con menos de 56 no lleva texto.
function stampRotation(stationId) {
  var sum = 0, i;
  for (i = 0; i < stationId.length; i++) sum += stationId.charCodeAt(i);
  return sum % 17 - 8; // entre -8 y 8 grados
}

// Parte el nombre (en mayúsculas) en una o dos líneas, la mayor lo más corta posible.
function stampNameLines(name) {
  var label = String(name).toUpperCase(), words = label.split(/\s+/).filter(Boolean), best = [label], bestMax = label.length, i;
  for (i = 1; i < words.length; i++) {
    var a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    var m = Math.max(a.length, b.length);
    if (m < bestMax) { best = [a, b]; bestMax = m; }
  }
  return best;
}

// Geometría compartida por el SVG y el canvas (compartir.js), en un viewBox de 100: rotación, anillos, círculo interior y texto.
function stampGeometry(stationId, lines) {
  var st = ESTACIONES[stationId], name = st ? st.name : stationId;
  var colors = stampRings(stationId, lines), n = colors.length || 1, i;
  // Cada anillo mide al menos 2 de trazo; con muchas líneas la banda crece hacia adentro.
  var step = n <= 3 ? 3.6 : 2.5, stroke = step - 0.5, rings = [];
  for (i = 0; i < n; i++) rings.push({ color: colors.length ? colors[i] : null, r: Math.round((42 - i * step) * 100) / 100 });
  var ri = 42 - (n - 1) * step - stroke / 2 - 1.5; // radio libre dentro del último anillo
  var tl = stampNameLines(name), longest = 0, fs = 8;
  tl.forEach(function (t) { if (t.length > longest) longest = t.length; });
  var rt = ri - 2;
  while (fs > 3) { // el bloque de texto debe caber en el círculo interior
    var half = (tl.length * fs * 1.15) / 2, w = longest * fs * 0.6;
    if (Math.sqrt(half * half + (w / 2) * (w / 2)) <= rt) break;
    fs -= 0.25;
  }
  var ys = tl.map(function (t, k) { return Math.round((50 + (k - (tl.length - 1) / 2) * fs * 1.15 + fs * 0.35) * 100) / 100; });
  return { name: name, rotation: stampRotation(stationId), stroke: stroke, rings: rings, goldR: Math.round(ri * 100) / 100,
    fontSize: fs, textLines: tl, textYs: ys };
}

function stampSvg(stationId, level, opts) {
  var size = (opts && opts.size) || 96;
  var geo = stampGeometry(stationId, LINEAS), name = geo.name;
  var what = level === 'gold' ? 'sello dorado' : level === 'ink' ? 'sello de tinta' : 'sin sello';
  var svg = elNS('svg', { class: 'stamp ' + level, viewBox: '0 0 100 100', width: String(size), height: String(size),
    role: 'img', 'aria-label': name + ': ' + what, focusable: 'false' });
  var g = elNS('g', { transform: 'rotate(' + geo.rotation + ' 50 50)' });
  svg.append(g);
  if (level === 'none') {
    g.append(elNS('circle', { class: 's-none', cx: '50', cy: '50', r: '46', 'stroke-dasharray': '5 4' }));
    return svg;
  }
  g.append(elNS('circle', { class: 's-out', cx: '50', cy: '50', r: '47' }));
  geo.rings.forEach(function (ring) {
    g.append(elNS('circle', { class: 's-ring' + (ring.color ? ' ' + ring.color : ''), cx: '50', cy: '50',
      r: String(ring.r), 'stroke-width': String(geo.stroke) }));
  });
  if (level === 'gold') g.append(elNS('circle', { class: 's-gold', cx: '50', cy: '50', r: String(geo.goldR) }));
  if (size >= 56) {
    var text = elNS('text', { class: 's-text', 'font-size': String(geo.fontSize), 'text-anchor': 'middle' });
    geo.textLines.forEach(function (t, k) {
      text.append(elNS('tspan', { x: '50', y: String(geo.textYs[k]), text: t }));
    });
    svg.append(text);
  }
  return svg;
}

if (typeof module !== 'undefined') module.exports = { stampRotation: stampRotation, stampNameLines: stampNameLines, stampGeometry: stampGeometry };
