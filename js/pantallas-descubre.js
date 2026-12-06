// Entrada (primera visita, con dos puertas) y pestaña Descubre (invitación al cuestionario o el último resultado).
// Script clásico (ES5). Usa las globales de app.js (storage, session), de ui.js y de las demás pantallas-*.js.

// ---------- Entrada ----------
function renderEntrada(keep) {
  var root = screens.entrada;
  root.textContent = '';
  root.append(hubHead(), el('div', { class: 'hub-title' },
    el('h1', { text: '¿Por dónde empiezas?' }),
    el('p', { class: 'lede', text: 'Descubre qué área de computación va contigo o elige directo la vacante que quieres alcanzar.' })));
  root.append(board('SALIDAS', [
    { lead: '01', text: 'No sé qué área me va', tail: '8 preguntas · 5 minutos · sin cuenta', id: 'door-quiz',
      onClick: function () { withDir('forward', function () { startQuiz(); }); } },
    { lead: '02', text: 'Ya sé qué quiero', tail: 'Elige una vacante real como meta', id: 'door-goal',
      onClick: function () { withDir('forward', function () { renderPick(); }); } }
  ], { flap: true, id: 'salidas-h' }));
  // Las 12 líneas, solo como adorno informativo (no interactivo).
  var strip = el('ul', { class: 'line-strip' });
  LINEAS.forEach(function (l) {
    strip.append(el('li', { class: 'l' + l.n, 'aria-label': 'L' + l.n + ' · ' + l.title, text: 'L' + l.n }));
  });
  root.append(strip);
  // Quien ya tiene cuenta puede entrar antes de elegir, para traer su meta de la nube sin pisarla.
  if (!session) root.append(el('div', { class: 'pick-login' }, signInBlock('pick-', '¿Ya tienes cuenta? Entra', true)));
  show('entrada', keep);
}

// ---------- Descubre ----------
// Con un resultado guardado (o de esta visita) muestra ese resultado (#s-result, sin volver a guardarlo);
// si no, la invitación con «Empezar».
function renderDescubre(keep) {
  var saved = savedQuiz();
  if (saved) { renderResult(saved, { fresh: false, keep: !!keep }); return; }
  var root = screens.descubre;
  root.textContent = '';
  var start = el('button', { class: 'btn', id: 'descubre-start', type: 'button', text: 'Empezar' });
  start.addEventListener('click', function () { withDir('forward', function () { startQuiz(); }); });
  root.append(hubHead(), el('div', { class: 'hub-title' },
    el('p', { class: 'mono', text: '8 preguntas · 5 minutos · sin cuenta' }),
    el('h1', { text: '¿Qué área de computación va contigo?' }),
    el('p', { class: 'lede', text: 'Contesta qué harías en situaciones de todos los días. Te sugerimos un área y una vacante real para empezar a estudiar. No hay respuestas correctas.' })),
    el('div', null, start));
  show('descubre', keep);
}
