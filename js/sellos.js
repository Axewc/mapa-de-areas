// Sello SVG de una estación: determinista (mismo id y nivel, mismo dibujo). Usa elNS de ui.js.
// level: 'ink' | 'gold' | 'none'. opts.size: px CSS (96 por omisión). opts.scope: prefijo del id del trazo del texto,
// para que dos sellos de la misma estación en pantallas distintas no repitan id.
function stampRotation(stationId) {
  var sum = 0, i;
  for (i = 0; i < stationId.length; i++) sum += stationId.charCodeAt(i);
  return sum % 17 - 8; // entre -8 y 8 grados
}

function stampSvg(stationId, level, opts) {
  var size = (opts && opts.size) || 96;
  var scope = (opts && opts.scope) || 'x';
  var st = ESTACIONES[stationId];
  var name = st ? st.name : stationId;
  var what = level === 'gold' ? 'sello dorado' : level === 'ink' ? 'sello de tinta' : 'sin sello';
  var svg = elNS('svg', { class: 'stamp ' + level, viewBox: '0 0 100 100', width: String(size), height: String(size),
    role: 'img', 'aria-label': name + ': ' + what, focusable: 'false' });
  var g = elNS('g', { transform: 'rotate(' + stampRotation(stationId) + ' 50 50)' });
  svg.append(g);
  if (level === 'none') {
    g.append(elNS('circle', { class: 's-none', cx: '50', cy: '50', r: '46', 'stroke-dasharray': '5 4' }));
    return svg;
  }
  g.append(elNS('circle', { class: 's-out', cx: '50', cy: '50', r: '47' }));
  var rings = stampRings(stationId, LINEAS), i;
  if (!rings.length) g.append(elNS('circle', { class: 's-ring', cx: '50', cy: '50', r: '40', 'stroke-width': '3' }));
  // Los anillos de línea caben en la banda de radio 43 a 33, sea cual sea su número.
  var step = Math.min(4, 10 / rings.length);
  for (i = 0; i < rings.length; i++) g.append(elNS('circle', { class: 's-ring ' + rings[i], cx: '50', cy: '50', r: String(Math.round((42 - i * step) * 100) / 100), 'stroke-width': String(Math.round(step * 75) / 100) }));
  if (level === 'gold') g.append(elNS('circle', { class: 's-gold', cx: '50', cy: '50', r: '16' }));
  if (size >= 56) {
    var pid = 'stp-' + scope + '-' + stationId;
    var label = name.toUpperCase();
    var fs = Math.max(4.2, Math.min(7, 160 / (label.length * 0.62)));
    fs = Math.round(fs * 10) / 10;
    g.append(elNS('path', { id: pid, fill: 'none', d: 'M24,50 a26,26 0 1,1 52,0 a26,26 0 1,1 -52,0' }));
    var tp = elNS('textPath', { href: '#' + pid, startOffset: '25%', 'text-anchor': 'middle', text: label });
    g.append(elNS('text', { class: 's-text', 'font-size': String(fs) }, tp));
  }
  return svg;
}
