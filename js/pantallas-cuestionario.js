// Cuestionario de áreas (versión 3, 8 preguntas), resultado corto y Mis respuestas. Se entra desde la entrada, Descubre,
// la tarjeta de Hoy o Mis respuestas. Elegir meta, Hoy, Sesión, Mapa, Línea, Estación, Yo y la vista docente viven en los
// demás pantallas-*.js. Script clásico (ES5). Usa las globales de app.js (storage, session, state, sb).
var body = document.getElementById('quiz-body');
var ticks = document.getElementById('ticks');
var counter = document.getElementById('counter');
var backBtn = document.getElementById('back');
var QUESTIONS = SETS[3].qs;
var answers = [];
var current = 0;
var locked = false;   // true entre un toque y la pregunta siguiente, y desde la última respuesta hasta el próximo startQuiz()
var quizFrom = null;  // pantalla desde la que se empezó: a ella vuelve «← Atrás» en la primera pregunta

// Último resultado en memoria ({ v: 3, t, answers }): lo único que queda sin localStorage (se pierde al recargar).
var quizMem = null;
// «Ahora no» de la tarjeta de Hoy, en memoria (sin localStorage no se puede recordar entre visitas).
var tipHidden = false;

// Resultado en pantalla (respuestas y t de su intento, si lo hay), avisos del guardado en la cuenta por intento
// (llave: su t) y el párrafo del aviso en pantalla.
var resultShown = null;
var resultT = null;
var saveNotes = {}; // llave: «uid:t» (el aviso de una cuenta no vale para otra)
// Intentos que esta pestaña subió, aunque no se haya podido escribir la marca (t -> uid). Cuenta igual que up/uid.
var upMem = {};
var saveNode = null;
var uploadingT = null; // t del intento que esta pestaña está subiendo
var uploadingUid = null; // y a qué cuenta (otra cuenta lo sube aparte, aunque sea el mismo intento)
var uploadingP = null; // promesa de esa subida (la devuelve uploadQuiz() si se pide otra vez el mismo intento y cuenta)
var copyTimer = null;
var informeEnCurso = false; // hay un PDF preparándose: el botón (aunque se redibuje el resultado) no pide otro
var informeAns = null; // respuestas del PDF que se prepara: el aviso solo se muestra en el resultado de esas respuestas
var informeVisto = null; // respuestas del bloque «Tu informe» que está en pantalla
var SAVED_NOTE = 'Guardado en tu cuenta.';
var OTHER_NOTE = 'Este resultado se guardó en otra cuenta; no se sube a la tuya.';
var QUIZ_LOCK = 'mapa.quiz.upload'; // Web Lock que hace exclusiva la subida entre pestañas
// Tras marcar el intento, el lock se suelta QUIZ_SETTLE_MS después: un cambio de localStorage tarda unos milisegundos
// en llegar a las otras pestañas (procesos distintos), y la siguiente en tomar el lock debe ya ver la marca.
var QUIZ_SETTLE_MS = 300;
// Un insert que no responde en QUIZ_UPLOAD_TIMEOUT_MS cuenta como fallo: se suelta el lock (o el reclamo), no se marca
// y se avisa; si después responde bien, se marca entonces (ver uploadInsert).
var QUIZ_UPLOAD_TIMEOUT_MS = 20000;

// Respuestas del último resultado: las del dispositivo si son válidas; si no, las de esta visita; si no, null.
function savedQuiz() {
  var q = loadQuiz(storage, SETS[3]);
  if (q) return q.answers.slice();
  return quizMem ? quizMem.answers.slice() : null;
}

// Cuenta de la sesión actual (o null).
function sessionUid() { return session && session.user ? session.user.id : null; }

// ¿El intento q ya se subió a alguna cuenta? Por su marca (up: 1, sea cual sea su uid o aunque no tenga) o porque
// esta pestaña lo subió aunque no pudo escribir la marca (upMem). Un intento subido no se vuelve a subir a otra cuenta.
function isUploaded(q) {
  return !!q && (q.up === 1 || upMem.hasOwnProperty(String(q.t)));
}

// Cuenta a la que se subió el intento q (su uid o el de upMem), o null si no se sabe o no se subió.
function uploadedUid(q) {
  if (!q) return null;
  if (upMem.hasOwnProperty(String(q.t))) return upMem[q.t];
  return q.up === 1 && typeof q.uid === 'string' ? q.uid : null;
}

// Intento guardado (dispositivo o memoria) que aún no está en ninguna cuenta; si no hay: null.
function pendingQuiz() {
  var q = loadQuiz(storage, SETS[3]) || quizMem;
  return q && !isUploaded(q) ? q : null;
}

// Olvida el resultado y la tarjeta en memoria («Borrar mis datos», cerrar sesión borrando y borrado desde otra pestaña).
function forgetQuiz() {
  quizMem = null;
  tipHidden = false;
  resultShown = null;
  resultT = null;
  saveNotes = {};
  upMem = {};
  saveNode = null;
}

function sameAnswers(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// ---------- Preguntas ----------
function renderQuestion(focus) {
  var q = QUESTIONS[current];
  counter.textContent = 'Pregunta ' + (current + 1) + ' de ' + QUESTIONS.length;
  ticks.setAttribute('aria-valuenow', String(current));
  ticks.setAttribute('aria-valuemax', String(QUESTIONS.length));
  ticks.textContent = '';
  ticks.style.gridTemplateColumns = 'repeat(' + QUESTIONS.length + ', 1fr)';
  for (var i = 0; i < QUESTIONS.length; i++) ticks.append(el('div', { class: 'tick' + (i < current ? ' done' : '') }));
  body.textContent = '';
  var list = el('div', { class: 'opts' });
  q.opts.forEach(function (o, idx) {
    var b = el('button', { class: 'opt', type: 'button', 'aria-pressed': answers[current] === idx ? 'true' : 'false' }, el('span', { class: 'k', text: String(idx + 1) }), el('span', { text: o.t }));
    b.addEventListener('click', function () { choose(idx, b); });
    list.append(b);
  });
  body.append(el('h1', { text: q.q }), list,
    el('p', { class: 'hint', text: 'Puedes responder con las teclas 1 a ' + q.opts.length + '. Nada de esto te encasilla: es para empezar a explorar.' }));
  if (focus) focusHeading(screens.quiz);
}

document.addEventListener('keydown', function (e) {
  if (currentScreen !== 'quiz' || screens.quiz.hidden || locked || e.ctrlKey || e.metaKey || e.altKey) return;
  var n = parseInt(e.key, 10);
  var btns = body.querySelectorAll('.opt');
  if (n >= 1 && n <= btns.length) btns[n - 1].click();
});

function choose(idx, btn) {
  if (locked) return;
  locked = true;
  answers[current] = idx;
  Array.prototype.forEach.call(body.querySelectorAll('.opt'), function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
  setTimeout(function () {
    if (current < QUESTIONS.length - 1) { locked = false; current++; renderQuestion(true); }
    else withDir('forward', function () { renderResult(answers.slice(), { fresh: true }); }); // locked sigue en true: un solo resultado
  }, 170);
}

// Empieza el cuestionario desde la pregunta 1. Recuerda de qué pantalla se vino.
function startQuiz() {
  quizFrom = currentScreen;
  answers = [];
  current = 0;
  locked = false;
  renderQuestion(false);
  show('quiz');
}

// «← Atrás»: a la pregunta anterior; en la primera, a la pantalla desde la que se empezó.
backBtn.addEventListener('click', function () {
  if (locked) return;
  if (current > 0) { current--; renderQuestion(true); return; }
  withDir('backward', function () {
    if (quizFrom === 'hoy' && lineById(state.goal)) renderHoy();
    else if (quizFrom === 'history' && session) renderHistory();
    else if (quizFrom === 'entrada') renderInicio();
    else renderDescubre();
  });
});

// ---------- Resultado corto ----------
// Línea del mapa como botón-enlace (con su insignia si badge). Abre la pantalla Línea; «← Mapa» vuelve al mapa.
function lineLink(line, label, badge) {
  var b = el('button', { class: 'linkbtn line-link', type: 'button', 'data-line': line.id }, badge ? lineBadge(line) : null, el('span', { class: 'll-t', text: label }));
  b.addEventListener('click', function () { withDir('forward', function () { openLinea(line.id, false, 'mapa'); }); });
  return b;
}

// Tarjeta de la línea sugerida: insignia, nivel, título, empresa, «Elegir como meta» (o «Ir a Hoy» si ya es la meta) y «Ver en el mapa».
function suggestedCard(line) {
  var mine = line.id === state.goal;
  var pick = el('button', { class: 'btn', id: 'result-goal', type: 'button', text: mine ? 'Ir a Hoy' : 'Elegir como meta' });
  pick.addEventListener('click', function () {
    if (line.id === state.goal) renderHoy();
    else chooseGoal(line.id, true);
  });
  return el('div', { class: 'line-card sugg ' + line.color, 'data-line': line.id },
    el('span', { class: 'lc-top' }, lineBadge(line),
      el('span', { class: 'lvl' + (line.level === 'Para empezar' ? ' start' : ''), text: line.level }),
      mine ? el('span', { class: 'lvl mine', text: 'Tu meta actual' }) : null),
    el('h3', { class: 'lc-title', text: line.title }),
    el('span', { class: 'lc-meta', text: line.company }),
    el('div', { class: 'actions' }, pick, lineLink(line, 'Ver en el mapa', false)));
}

// Texto que copia «Copiar mi resultado».
function resultSummary(ranked, line) {
  var top = ranked.slice(0, 3).map(function (r, i) { return (i + 1) + ') ' + AREAS[r.key].name + ' (' + r.pct + '%)'; }).join(', ');
  return 'Mi mapa de áreas: ' + top + '.' + (line ? ' Línea sugerida: L' + line.n + ' ' + line.title + ', ' + line.company + '.' : '');
}

// Detalle plegado: afinidad de las 9 áreas, las tres primeras a fondo, las otras seis y los pasos.
function resultMore(ranked, open, telas) {
  var bars = el('div', { class: 'bars' });
  ranked.forEach(function (r, i) {
    var fill = el('div', { class: 'bar-fill' });
    fill.style.width = r.pct + '%';
    bars.append(el('div', { class: 'bar-row' + (i < 3 ? ' top' : '') },
      el('div', { class: 'bar-name', text: AREAS[r.key].name }),
      el('div', { class: 'bar-track' }, fill),
      el('div', { class: 'bar-pct', text: r.pct + '%' })));
  });
  var deep = el('div', { class: 'stack' });
  ranked.slice(0, 3).forEach(function (r) {
    var a = AREAS[r.key];
    var tryList = el('ul', { class: 'projects' });
    a.projects.forEach(function (pr) {
      tryList.append(el('li', null, el('b', { text: pr.n }), ' — ' + pr.d, el('span', { class: 'mono meta', text: 'Tiempo estimado: ' + pr.t })));
    });
    deep.append(el('article', { class: 'area' },
      el('h3', { text: a.name }),
      el('p', { text: a.short }),
      el('div', { class: 'block' }, el('p', { class: 'mono', text: 'Proyectos para probarla' }), tryList),
      el('div', { class: 'block' }, el('p', { class: 'mono', text: 'Materias que ayudan' }), el('p', { text: a.courses })),
      el('div', { class: 'block' }, el('p', { class: 'mono', text: 'Pregunta para alguien que ya trabaja ahí' }), el('p', { class: 'ask', text: a.ask }))));
  });
  var rest = el('div', { class: 'stack' });
  ranked.slice(3).forEach(function (r) {
    rest.append(el('div', { class: 'other' }, el('h3', { text: AREAS[r.key].name }), el('p', { class: 'small', text: AREAS[r.key].short })));
  });
  var steps = el('ol', { class: 'steps' },
    el('li', { text: 'Elige dos áreas de tu lista, aunque una no sea la primera.' }),
    el('li', { text: 'Elige un proyecto corto de cada una (los de un fin de semana son buen comienzo) y haz el primero esta semana.' }),
    el('li', { text: 'Habla con una persona que trabaje en cada área y hazle la pregunta que te dejamos.' }));
  var d = el('details', { class: 'result-more' }, el('summary', { id: 'result-more-sum', text: 'Ver detalle' }),
    el('div', { class: 'more-body' },
      el('section', { class: 'stack', id: 'informe-telas', 'aria-labelledby': 'more-figs-h' }, el('h2', { id: 'more-figs-h', text: 'Tus telarañas' }), telas),
      el('section', { class: 'stack', 'aria-labelledby': 'more-bars-h' }, el('h2', { id: 'more-bars-h', text: 'Afinidad por área' }), bars,
        el('p', { class: 'fine', text: '100% significaría que en cada pregunta elegiste la respuesta que más se parece a esa área.' })),
      el('section', { class: 'stack', 'aria-labelledby': 'more-deep-h' }, el('h2', { id: 'more-deep-h', text: 'Tus tres áreas, a fondo' }), deep),
      el('section', { class: 'stack', 'aria-labelledby': 'more-rest-h' }, el('h2', { id: 'more-rest-h', text: 'Las otras seis áreas' }), rest),
      el('section', { class: 'stack', 'aria-labelledby': 'more-steps-h' }, el('h2', { id: 'more-steps-h', text: 'Cómo usar este resultado' }), steps)));
  if (open) d.open = true;
  return d;
}

// Pie: copiar (con un único role="status" y respaldo seleccionable), volver a hacerlo, Mis respuestas y la línea del guardado.
function resultFooter(summary, card) {
  var copyStatus = el('span', { class: 'copy-status', id: 'copy-status', role: 'status' });
  var shareBox = el('div', { class: 'share-box' });
  var say = function (text) {
    clearTimeout(copyTimer);
    copyStatus.textContent = text;
    copyTimer = setTimeout(function () { copyStatus.textContent = ''; }, 2000);
  };
  var fallback = function () {
    shareBox.textContent = '';
    var ta = el('textarea', { class: 'share', id: 'share-text', readonly: 'readonly', 'aria-label': 'Tu resultado para copiar' });
    ta.value = summary;
    shareBox.append(ta);
    ta.focus();
    ta.select();
    say('No se pudo copiar. Selecciona el texto de abajo y cópialo.');
  };
  var copyBtn = el('button', { class: 'btn ghost', id: 'copy-result', type: 'button', text: 'Copiar mi resultado' });
  copyBtn.addEventListener('click', function () {
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) { fallback(); return; }
      navigator.clipboard.writeText(summary).then(function () { shareBox.textContent = ''; say('Copiado'); }, fallback);
    } catch (e) { fallback(); }
  });
  var again = el('button', { class: 'btn ghost', id: 'quiz-again', type: 'button', text: 'Volver a hacerlo' });
  again.addEventListener('click', function () { withDir('forward', function () { startQuiz(); }); });
  var actions = el('div', { class: 'actions' }, copyBtn, card ? shareButton('Compartir resultado', card) : null, again);
  var foot = el('div', { class: 'result-foot' }, actions, copyStatus, shareBox);
  if (session) {
    // Con sesión: el aviso del guardado y, en el mismo renglón, «Mis respuestas» como enlace (ahorra una fila de botones).
    var hist = el('button', { class: 'linkbtn', id: 'result-history', type: 'button', text: 'Mis respuestas' });
    hist.addEventListener('click', function () { withDir('forward', function () { renderHistory(); }); });
    saveNode = el('span', { id: 'save-note', 'aria-live': 'polite', text: saveNoteFor(resultT) });
    foot.append(el('p', { class: 'small save-row' }, saveNode, ' ', hist));
  } else {
    saveNode = null;
    var toYo = el('button', { class: 'linkbtn', type: 'button', text: 'Crear una cuenta en Yo' });
    toYo.addEventListener('click', function () { renderYo(); });
    foot.append(el('p', { class: 'small', id: 'device-note' },
      storage ? 'Tu resultado queda en este dispositivo. Con cuenta lo conservas en todos. ' : 'Este navegador no guarda datos: tu resultado se pierde al cerrar. Con cuenta lo conservas. ',
      toYo));
  }
  return foot;
}

// Guarda el resultado recién terminado en el dispositivo (o en memoria). Lo sube uploadQuiz().
function saveResult(ans) {
  var t = Date.now();
  quizMem = { v: 3, t: t, answers: ans.slice() };
  saveQuiz(storage, ans, t);
}

// Aviso del guardado en la cuenta del intento t: el de su última subida en esta visita; si ya está en la cuenta de la
// sesión, «Guardado…»; si se subió a otra cuenta conocida, que se guardó en otra cuenta; si la cuenta no se sabe, nada.
function saveNoteFor(t) {
  if (t === null) return '';
  var key = sessionUid() + ':' + t;
  if (saveNotes[key]) return saveNotes[key];
  var q = loadQuiz(storage, SETS[3]) || quizMem;
  if (!q || q.t !== t || !isUploaded(q)) return '';
  var owner = uploadedUid(q);
  if (owner === null) return '';
  return owner === sessionUid() ? SAVED_NOTE : OTHER_NOTE;
}

// Aviso de la subida del intento t a la cuenta uid; se muestra solo si es el intento en pantalla y la cuenta actual.
function putSaveNote(t, text, uid) {
  saveNotes[uid + ':' + t] = text;
  if (saveNode && resultT === t && sessionUid() === uid) saveNode.textContent = text;
}

// Sube a mapa_respuestas, una sola vez, el último intento que aún no está en la cuenta (hecho con o sin sesión).
// Se llama al mostrar un resultado, al iniciar sesión y al arrancar con sesión. uploadingT evita que esta pestaña lo
// suba dos veces. Entre pestañas (solo si está en localStorage): con Web Locks, el tramo «releer la marca → insertar
// → marcar» es exclusivo; sin ellos, reclamo con ficha propia, espera aleatoria y relectura. Si el insert falla no
// se marca: se reintenta en la siguiente ocasión.
// Devuelve una promesa que se cumple (nunca se rechaza) cuando termina este intento de subida, o enseguida si no hay
// nada que hacer; quien necesite saber si quedó subido mira pendingQuiz() después («Cerrar sesión»).
function uploadQuiz() {
  var q = pendingQuiz();
  if (!session || deleting || !q) return Promise.resolve();
  if (uploadingT === q.t && uploadingUid === sessionUid()) return uploadingP;
  var t = q.t, ans = q.answers.slice(), uid = sessionUid();
  var p;
  if (!loadQuiz(storage, SETS[3])) {
    p = uploadInsert(t, ans, false, uid); // solo en memoria: una pestaña
  } else if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
    // Si request lanza o su promesa se rechaza (p. ej. SecurityError en un origen opaco), sigue por el reclamo con ficha.
    var viaClaim = function () { return uploadByClaim(t, ans, uid); };
    try {
      p = navigator.locks.request(QUIZ_LOCK, function () {
        var cur = loadQuiz(storage, SETS[3]);
        if (!cur || cur.t !== t || isUploaded(cur)) return null; // otra pestaña ya lo subió (o ya hay otro intento)
        return uploadInsert(t, ans, true, uid).then(function (ok) {
          if (ok) return new Promise(function (resolve) { setTimeout(resolve, QUIZ_SETTLE_MS); });
          return null;
        });
      }).then(null, viaClaim);
    } catch (e) {
      p = viaClaim();
    }
  } else {
    p = uploadByClaim(t, ans, uid);
  }
  var end = function () { // otro intento (u otra cuenta) pudo empezar mientras tanto
    if (uploadingT === t && uploadingUid === uid) { uploadingT = null; uploadingUid = null; uploadingP = null; }
  };
  uploadingT = t;
  uploadingUid = uid;
  uploadingP = p.then(end, end);
  return uploadingP;
}

// Sin Web Locks (o si fallan): reclamo con ficha propia, espera aleatoria y relectura. Nunca rechaza.
function uploadByClaim(t, ans, uid) {
  var cid = String(Math.random()).slice(2) + '-' + Date.now();
  if (!claimQuizUpload(storage, t, Date.now(), cid)) return Promise.resolve(); // otra pestaña lo está subiendo
  return new Promise(function (resolve) { setTimeout(resolve, 50 + Math.floor(Math.random() * 101)); }).then(function () {
    if (!ownsQuizClaim(storage, t, cid)) return null; // otra pestaña reclamó después: sube ella
    return uploadInsert(t, ans, true, uid);
  });
}

// Inserta el intento t, lo marca (en localStorage si stored y en memoria) y deja el aviso. Resuelve true si se subió;
// nunca rechaza. Si el insert no responde en QUIZ_UPLOAD_TIMEOUT_MS, resuelve como fallo (sin marca); si más tarde
// responde bien, marca el intento entonces, para que el siguiente reintento no lo vuelva a subir.
function uploadInsert(t, ans, stored, uid) {
  putSaveNote(t, 'Guardando tu resultado en tu cuenta…', uid);
  var insert = saveAttempt(ans, scoreAnswers(ans, 3), 3).then(function () { return { ok: true }; }, function (e) { return { ok: false, e: e }; });
  var timer = null;
  var limit = new Promise(function (resolve) {
    timer = setTimeout(function () { resolve({ ok: false, late: true, e: { message: 'no respondió a tiempo' } }); }, QUIZ_UPLOAD_TIMEOUT_MS);
  });
  insert.then(function () { clearTimeout(timer); });
  return Promise.race([insert, limit]).then(function (r) {
    if (r.late) insert.then(function (r2) {
      if (!r2.ok) return;
      if (stored) finishQuizUpload(storage, t, true, uid);
      upMem[t] = uid;
      putSaveNote(t, SAVED_NOTE, uid);
    });
    if (stored) finishQuizUpload(storage, t, r.ok, uid);
    if (r.ok) upMem[t] = uid; // cuenta aunque el almacenamiento no deje escribir la marca
    putSaveNote(t, r.ok ? SAVED_NOTE : 'No se pudo guardar en tu cuenta (' + (r.e && r.e.message ? r.e.message : 'error') + '). Se reintentará; tu resultado sigue aquí.', uid);
    return r.ok;
  });
}

// ---------- Bloque «Tu informe» ----------
var TELA_AREAS = 112, TELA_RASGOS = 130; // diámetro de cada telaraña en unidades del lienzo (ver informeFigs)
var INFORME_MSG = { prep: 'Preparando tu informe…', listo: 'Listo: revisa tus descargas',
  error: 'No se pudo preparar el informe. Revisa tu conexión e inténtalo otra vez' };

// Una telaraña con su pie. svg: cadena de radarSvg (solo números y nombres escapados, nunca el nombre del estudiante).
function informeFig(svg, caption) {
  var f = el('figure', { class: 'informe-fig' });
  f.innerHTML = svg;
  f.append(el('figcaption', { text: caption }));
  return f;
}

// Las dos telarañas de «Ver detalle», a todo lo ancho y con etiquetas en los ejes (las áreas, con su nombre corto; el
// aria-label lleva los nombres completos). Los trazos los pinta el CSS (.informe-fig) según el tema; currentColor es
// solo el valor que radarSvg pide. fuente 12, renglones de hasta 11 caracteres y lienzo ceñido: a 320 px el lienzo cabe
// sin reducirse (etiquetas de 12 px o más); en pantallas más anchas crece. mine/prof: traitScores y areaTraitProfile.
function informeFigs(ranked, mine, prof) {
  var k1 = ranked[0].key, keys = Object.keys(AREAS), pct = {};
  ranked.forEach(function (r) { pct[r.key] = r.pct; });
  var lista = function (xs) { return xs.map(function (m) { return rasgoName(RASGOS, m.key, 'name') + ' ' + m.pct + '%'; }).join(', '); };
  var fig1 = radarSvg({ ejes: keys.map(function (k) { return AREAS[k].corto; }), tam: TELA_AREAS, fuente: 12, linea: 11, ajustado: true,
    series: [{ valores: keys.map(function (k) { return pct[k]; }), trazo: 'solido', color: 'currentColor', relleno: 'currentColor' }],
    etiqueta: 'Tu afinidad con las nueve áreas: ' + ranked.map(function (r) { return AREAS[r.key].name + ' ' + r.pct + '%'; }).join(', ') });
  var fig2 = radarSvg({ ejes: RASGOS.map(function (r) { return r.name; }), tam: TELA_RASGOS, fuente: 12, linea: 11, ajustado: true,
    series: [{ valores: mine.map(function (m) { return m.pct; }), trazo: 'solido', color: 'currentColor', relleno: 'currentColor' },
      { valores: prof.map(function (m) { return m.pct; }), trazo: 'discontinuo', color: 'currentColor' }],
    etiqueta: 'Tus rasgos: ' + lista(mine) + '. Perfil típico de ' + AREAS[k1].name + ': ' + lista(prof) + '.' });
  return el('div', { class: 'informe-figs' },
    informeFig(fig1, 'Tu afinidad con cada área: cuanto más lejos del centro, más se parecen tus respuestas a esa área.'),
    informeFig(fig2, 'Tus rasgos (línea continua) y el perfil típico de ' + AREAS[k1].name + ' (línea punteada).'));
}

// nombre: lo que ya estaba escrito (al redibujar la misma pantalla); vive solo en el campo, nunca se guarda.
function informeBlock(ans, ranked, mine, prof, nombre) {
  var rasgos = el('ul', { class: 'sr-only', id: 'informe-rasgos' });
  mine.forEach(function (m) { rasgos.append(el('li', { text: rasgoName(RASGOS, m.key, 'name') + ': ' + m.pct + '%' })); });

  var input = el('input', { class: 'field', id: 'informe-nombre', type: 'text', maxlength: '60', autocomplete: 'name', spellcheck: 'false' });
  if (nombre) input.value = nombre;
  var btn = el('button', { class: 'btn', id: 'informe-descargar', type: 'button', text: 'Descargar PDF' });
  var estado = el('p', { class: 'small', id: 'informe-estado', 'aria-live': 'polite' });
  informeVisto = ans;
  // aria-disabled y no disabled: un botón desactivado pierde el foco del teclado (se va a <body>).
  if (informeEnCurso && sameAnswers(informeAns, ans)) { btn.setAttribute('aria-disabled', 'true'); estado.textContent = INFORME_MSG.prep; }
  btn.addEventListener('click', function () { informeDescargar(ans); });

  return el('section', { class: 'stack tight informe', id: 'informe', 'aria-labelledby': 'informe-h' },
    el('h2', { id: 'informe-h', text: 'Tu informe' }),
    rasgos,
    el('p', { id: 'informe-lectura', text: informeReading(ranked, mine, prof, AREAS, RASGOS).join(' ') }),
    el('div', { class: 'informe-nombre' }, el('label', { for: 'informe-nombre', text: 'Tu nombre (opcional)' }), input),
    el('div', { class: 'informe-acc' }, btn, el('p', { class: 'fine', text: '4 a 6 páginas · para guardarlo o llevarlo a tu tutor' })),
    estado);
}

// Se buscan los nodos al terminar: el resultado pudo redibujarse mientras se preparaba el PDF.
// Si en pantalla ya hay otro resultado (se volvió a hacer el cuestionario), no se le pone el aviso de este PDF.
function informeAviso(msg, busy) {
  if (!informeVisto || !sameAnswers(informeAns, informeVisto)) return;
  var b = document.getElementById('informe-descargar'), e = document.getElementById('informe-estado');
  if (b) { if (busy) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); }
  if (e) e.textContent = msg;
}

function informeDescargar(ans) {
  if (informeEnCurso) return;
  informeEnCurso = true;
  informeAns = ans.slice();
  informeAviso(INFORME_MSG.prep, true);
  var input = document.getElementById('informe-nombre');
  var fin = function (msg) { informeEnCurso = false; informeAviso(msg, false); };
  var p;
  try {
    p = descargarInforme({ answers: ans.slice(), state: state, nombre: nombreLimpio(input ? input.value : ''), hoy: todayYmd(),
      fuentes: { AREAS: AREAS, SETS: SETS, RASGOS: RASGOS, LINEAS: LINEAS, ESTACIONES: ESTACIONES, PERFILES: PERFILES, REFS: REFS, REFS_GENERALES: REFS_GENERALES } });
  } catch (e) {
    p = Promise.reject(e);
  }
  p.then(function () { fin(INFORME_MSG.listo); }, function () { fin(INFORME_MSG.error); });
}

// Resultado corto. opts.fresh: recién terminado (guarda e inserta una vez); si no, reabierto desde Descubre (no inserta).
// opts.keep: redibujar la misma pantalla (tras iniciar sesión o sincronizar) sin mover el scroll y conservando el detalle abierto.
function renderResult(ans, opts) {
  var o = opts || {};
  var root = screens.result;
  var same = !o.fresh && sameAnswers(resultShown, ans);
  var oldMore = root.querySelector('details.result-more');
  var wasOpen = !!(o.keep && same && oldMore && oldMore.open);
  var oldName = root.querySelector('#informe-nombre');
  var nombre = o.keep && same && oldName ? oldName.value : '';
  resultShown = ans.slice();
  var ranked = scoreAnswers(ans, 3);
  if (o.fresh) saveResult(ans);
  var rec = loadQuiz(storage, SETS[3]) || quizMem;
  resultT = rec && sameAnswers(rec.answers, ans) ? rec.t : null;
  uploadQuiz();
  var top = AREAS[ranked[0].key];
  var sugg = suggestLine(ranked, LINEAS);
  var line = sugg.line ? lineById(sugg.line) : null;
  root.textContent = '';

  root.append(el('div', { class: 'hub-title' },
    el('p', { class: 'mono', text: 'Tu resultado' }),
    el('h1', { text: top.name }),
    el('p', { text: top.short })));

  // Casi siempre son dos respuestas; en 33 de las 160,000 combinaciones, una. Ninguna combinación da cero (el área #1
  // siempre recibió puntos), pero si pasara, la sección no se muestra.
  var whyIdx = whyAnswers(SETS[3], ans, ranked[0].key);
  var why = el('ul', { class: 'why-list' });
  whyIdx.forEach(function (i) {
    why.append(el('li', { title: QUESTIONS[i].q }, el('span', { class: 'sr-only', text: QUESTIONS[i].q + ': ' }), el('span', { class: 'why-a', text: QUESTIONS[i].opts[ans[i]].t })));
  });
  if (whyIdx.length) root.append(el('section', { class: 'stack tight', 'aria-labelledby': 'why-h' }, el('h2', { id: 'why-h', text: 'Por qué te salió' }),
    el('p', { class: 'small', id: 'why-intro', text: whyIdx.length === 1 ? 'La respuesta que más te acercó a esta área:' : 'Las dos respuestas que más te acercaron a esta área:' }), why));

  var lineSec = el('section', { class: 'stack tight', 'aria-labelledby': 'sugg-h' }, el('h2', { id: 'sugg-h', text: 'Tu línea sugerida' }));
  if (line && !sugg.exact) lineSec.append(el('p', { class: 'small', id: 'no-vacancy', text: 'Aún no tenemos una vacante de ' +
    (ranked[0].key === 'inv' ? 'investigación' : top.name.toLowerCase()) + '; te sugerimos la de ' + AREAS[sugg.area].name.toLowerCase() + ', tu siguiente área.' }));
  lineSec.append(line ? suggestedCard(line) : el('p', { class: 'small', text: 'Por ahora no hay vacantes para tus áreas.' }));
  // Las líneas «Meta a …» piden experiencia: se dice cuánto falta, sin desanimar.
  var lvl = line ? /^Meta a (.+)$/.exec(line.level) : null;
  if (lvl) lineSec.append(el('p', { class: 'small', id: 'sugg-level', text: 'Es una meta a mediano plazo: empiezas por lo básico y llegas en ' + lvl[1] + '.' }));
  root.append(lineSec);

  var others = el('ul', { class: 'res-others' });
  ranked.slice(1, 3).forEach(function (r) {
    var a = AREAS[r.key];
    var lid = lineForArea(r.key, LINEAS);
    var l = lid ? lineById(lid) : null;
    others.append(el('li', { class: 'res-other' },
      el('h3', { text: a.name }),
      el('p', { class: 'small one-line', text: a.short }),
      !l ? el('p', { class: 'small', text: 'Aún sin vacante en el mapa.' })
        : line && l.id === line.id ? el('p', { class: 'small', text: 'Es la línea sugerida arriba.' })
        : lineLink(l, l.title, true)));
  });
  root.append(el('section', { class: 'stack tight', 'aria-labelledby': 'others-h2' }, el('h2', { id: 'others-h2', text: 'Tus otras dos áreas' }), others));

  root.append(el('p', { class: 'fine', text: 'Es una afinidad para empezar a explorar, no un veredicto.' }));
  var mine = traitScores(ans, 3), prof = areaTraitProfile(ranked[0].key, 3);
  root.append(informeBlock(ans, ranked, mine, prof, nombre));
  root.append(resultMore(ranked, wasOpen, informeFigs(ranked, mine, prof)));
  root.append(resultFooter(resultSummary(ranked, line), { type: 'result', area: ranked[0].key }));
  show('result', !!o.keep);
}


function saveAttempt(ans, ranked, v) {
  if (!session) return Promise.reject(new Error('no hay sesión'));
  var scores = {};
  ranked.forEach(function (r) { scores[r.key] = r.pct; });
  return sb.from('mapa_respuestas').insert({ answers: ans, scores: scores, quiz_version: v }).then(function (r) { if (r.error) throw r.error; });
}


function topOf(scores) {
  return Object.keys(AREAS).map(function (k, i) { return { key: k, pct: scores[k] || 0, idx: i }; })
    .sort(function (a, b) { return b.pct - a.pct || a.idx - b.idx; });
}

function topLine(scores) {
  return topOf(scores).slice(0, 3).map(function (r, i) { return (i + 1) + ') ' + AREAS[r.key].name; }).join('   ');
}

// Preguntas y respuestas de un intento guardado; v es su quiz_version (1, 2 o 3; otra cosa se lee como 1).
function qaList(ans, v) {
  var ul = el('ul', { class: 'qa' });
  var qs = (SETS[v] || SETS[1]).qs;
  ans.forEach(function (c, i) {
    var q = qs[i];
    if (!q || !q.opts[c]) return;
    ul.append(el('li', null, el('p', { class: 'q', text: q.q }), el('p', { class: 'a', text: q.opts[c].t })));
  });
  return ul;
}


function renderHistory() {
  var root = screens.history;
  root.textContent = '';
  root.append(navBack(), el('p', { class: 'status', text: 'Cargando tus respuestas…' }));
  show('history');
  sb.from('mapa_respuestas').select('id,created_at,answers,scores,quiz_version').eq('user_id', session.user.id).order('created_at', { ascending: false }).then(function (r) {
    root.textContent = '';
    root.append(navBack());
    if (r.error) { root.append(el('div', { class: 'note', text: 'No se pudieron cargar tus respuestas: ' + r.error.message })); return; }
    var rows = r.data || [];
    root.append(el('div', null,
      el('p', { class: 'mono', text: 'Tu historial' }),
      el('h1', { text: 'Mis respuestas' }),
      el('p', { class: 'sub', text: rows.length ? 'Cada intento queda guardado con su fecha. Compara cómo cambian tus áreas a medida que pruebas cosas.' : 'Todavía no has terminado el cuestionario.' })
    ));
    if (!rows.length) {
      var go = el('button', { class: 'btn', type: 'button', text: 'Hacer el cuestionario' });
      go.addEventListener('click', function () { withDir('forward', function () { startQuiz(); }); });
      root.append(el('div', null, go));
      return;
    }
    var asc = rows.slice().reverse();
    var latest = topOf(rows[0].scores);
    var thead = el('tr', null, el('th', { text: 'Área' }));
    asc.forEach(function (row) { thead.append(el('th', { text: new Date(row.created_at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) })); });
    var tbody = el('tbody');
    latest.forEach(function (a) {
      var tr = el('tr', null, el('td', { text: AREAS[a.key].name }));
      asc.forEach(function (row) {
        var t3 = topOf(row.scores).slice(0, 3).map(function (x) { return x.key; });
        tr.append(el('td', { class: 'num' + (t3.indexOf(a.key) !== -1 ? ' hi' : ''), text: ((row.scores[a.key] || 0)) + '%' }));
      });
      tbody.append(tr);
    });
    root.append(el('div', null,
      el('div', { class: 'tablewrap' }, el('table', null, el('thead', null, thead), tbody)),
      el('p', { class: 'legend', text: 'El fondo resaltado marca las tres áreas con más afinidad en cada intento.' })
    ));
    var list = el('div', { class: 'attempts' });
    rows.forEach(function (row) {
      var del = el('button', { class: 'btn ghost', type: 'button', text: 'Borrar este intento' });
      var armed = false;
      del.addEventListener('click', function () {
        if (!armed) { armed = true; del.textContent = 'Confirmar borrado'; return; }
        del.disabled = true;
        sb.from('mapa_respuestas').delete().eq('id', row.id).then(function (d) {
          if (d.error) { del.disabled = false; del.textContent = 'No se pudo borrar. Intentar de nuevo'; armed = false; }
          else renderHistory();
        });
      });
      list.append(el('details', { class: 'attempt' },
        el('summary', null, el('span', { class: 'mono when', text: fmtDate(row.created_at) + ' · ' + (SETS[row.quiz_version] || SETS[1]).name }), topLine(row.scores)),
        qaList(row.answers, row.quiz_version),
        el('div', { class: 'bar-tools' }, del)
      ));
    });
    root.append(el('div', null, el('p', { class: 'mono', text: 'Cada intento' }), el('div', { style: 'height:10px' }), list));
    var again = el('button', { class: 'btn', type: 'button', text: 'Hacer el cuestionario otra vez' });
    again.addEventListener('click', function () { withDir('forward', function () { startQuiz(); }); });
    root.append(el('div', null, again));
  });
}
