// Pasaporte: contador, fila de sellos de línea y la rejilla de los sellos de todas las estaciones.
// Pantalla desde la que se abrió el pasaporte ('hoy' o 'yo'): «← Volver» regresa ahí.
var pasaporteFrom = 'yo';
function renderPasaporte(keep, from) {
  if (from) pasaporteFrom = from;
  var root = screens.pasaporte;
  root.textContent = '';
  var sp = stampsOf(state, LINEAS, ESTACIONES);
  var order = passportOrder(lineById(state.goal), ESTACIONES);
  var k = 0;
  order.forEach(function (id) { if (sp.stations[id]) k++; });
  root.append(navBack(pasaporteFrom === 'hoy' ? function () { renderHoy(); } : renderYo), el('h1', { text: 'Pasaporte' }),
    el('p', { class: 'mono pas-count', text: k + ' de ' + order.length + ' sellos' }),
    el('div', { id: 'pas-share' }, shareButton('Compartir pasaporte', { type: 'passport', count: k, total: order.length,
      lines: LINEAS.filter(function (l) { return sp.lines[l.id]; }).map(function (l) { return l.id; }) })));
  var strip = el('ul', { class: 'pas-lines', 'aria-label': 'Sellos de línea' });
  LINEAS.forEach(function (l) {
    var done = !!sp.lines[l.id];
    var li = el('li', { class: l.color + (done ? ' stamped' : '') }, 'L' + l.n);
    if (done) li.append(el('span', { 'aria-hidden': 'true', text: ' ✓' }), el('span', { class: 'sr-only', text: ' (sellada)' }));
    else li.append(el('span', { class: 'sr-only', text: ' (sin sellar)' }));
    strip.append(li);
  });
  root.append(strip);
  var grid = el('ul', { class: 'pas-grid' });
  order.forEach(function (id) {
    var kind = sp.stations[id] || 'none';
    grid.append(el('li', { class: kind }, stampSvg(id, kind, { scope: 'pas' }),
      el('span', { class: 'pas-name', 'aria-hidden': 'true', text: ESTACIONES[id].name })));
  });
  root.append(grid);
  show('pasaporte', keep);
}
