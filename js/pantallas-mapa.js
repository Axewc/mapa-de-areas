// Pantallas del mapa: Mapa (3D con js/mapa-3d.js o SVG de líneas y estaciones), Línea (ficha de la vacante) y Estación (con el atajo).
// Script clásico (ES5). Usa las globales de app.js (state, commit, syncNow, syncAndRefresh), de ui.js y de pantallas-estudio.js.

// A dónde regresa «Volver» desde una estación: al mapa o a la línea desde la que se abrió.
var estBack = { screen: 'mapa' };
// Atajo respondido en esta visita a la estación: { id, answers, passed }. Se conserva al redibujar.
var estShortcut = null;
var lineaShown = null; // línea abierta (para redibujar tras sincronizar)
// A dónde regresa «Volver» desde una línea: 'mapa' u 'hoy' (Otras líneas).
var lineaBack = 'mapa';
// Región viva (role=status) del atajo: se crea vacía con la tarjeta y sobrevive al redibujo de la estación,
// así el resultado se anuncia al escribirlo en ella.
var estLive = null;
var estShown = null;   // estación abierta

function stationPct(st) { return Math.round(100 * stationProgress(state, st)); }

function stationState(st) {
  if (isVisited(state, st)) return 'Vista';
  return stationProgress(state, st) > 0 ? 'En progreso' : 'Sin empezar';
}

function linesThrough(id) {
  return LINEAS.filter(function (l) { return l.stations.indexOf(id) !== -1; });
}

function backButton(text, fn) {
  var b = el('button', { class: 'linkbtn', type: 'button', text: text });
  b.addEventListener('click', fn);
  return el('div', { class: 'topnav' }, b);
}

function progressBar(pct, label) {
  var bar = el('div', { class: 'pbar', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) }, el('b'));
  bar.firstChild.style.width = pct + '%';
  return bar;
}

// ---------- Mapa ----------
// Abre una estación con el teclado (Enter o Espacio) o con un clic.
function activateOnKeys(node, fn) {
  node.addEventListener('click', fn);
  node.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); fn(); }
  });
}

// Estado de una estación del mapa y su etiqueta para lectores de pantalla (la misma en el SVG y en el 3D).
function mapNodeInfo(n, goal, cur) {
  var st = ESTACIONES[n.id];
  var visited = isVisited(state, st);
  var isCur = n.id === cur;
  var pct = stationPct(st);
  // Las líneas se nombran por su número, no solo por su color: «SQL, líneas L1, L2, L4, L6 y L8, 40% de avance».
  var nums = n.lines.map(function (lid) { return 'L' + lineById(lid).n; });
  var named = nums.length === 1 ? 'línea ' + nums[0] : 'líneas ' + nums.slice(0, -1).join(', ') + ' y ' + nums[nums.length - 1];
  return { visited: visited, isCur: isCur, onGoal: !!goal && goal.stations.indexOf(n.id) !== -1,
    label: st.name + ', ' + named + ', ' + pct + '% de avance' + (visited ? ', vista' : '') + (isCur ? ', vas aquí' : '') };
}

function mapSvg(lay) {
  var goal = lineById(state.goal);
  var cur = goal ? currentStation(state, goal, ESTACIONES) : null;
  var svg = elNS('svg', { class: 'metro', viewBox: '0 0 ' + lay.width + ' ' + lay.height, role: 'group', 'aria-label': 'Mapa de líneas y estaciones' });

  // Líneas: la meta se dibuja al final (encima) y con más fuerza que las demás.
  var tracks = elNS('g', { class: 'tracks', 'aria-hidden': 'true' });
  var order = LINEAS.filter(function (l) { return l.id !== state.goal; });
  if (goal) order.push(goal);
  order.forEach(function (l) {
    var pts = [];
    (lay.paths[l.id] || []).forEach(function (s) { pts.push(s[0] + ',' + s[1], s[2] + ',' + s[3]); });
    if (pts.length) tracks.append(elNS('polyline', { class: 'trk ' + l.color + (l.id === state.goal ? ' goal' : ''), points: pts.join(' '), 'data-line': l.id }));
  });
  svg.append(tracks);

  // Estaciones, en el orden de las líneas (L1 a L12): así las recorre Tab.
  var G = MAP_GEO;
  var colorOf = {};
  LINEAS.forEach(function (l) { colorOf[l.id] = l.color; });
  lay.nodes.forEach(function (n) {
    var info = mapNodeInfo(n, goal, cur);
    var visited = info.visited, onGoal = info.onGoal, isCur = info.isCur, label = info.label;
    var g = elNS('g', { class: 'st' + (visited ? ' done' : '') + (isCur ? ' cur' : '') + (onGoal ? ' on-goal' : ''),
      role: 'link', tabindex: '0', 'data-station': n.id, 'aria-label': label });
    g.append(elNS('circle', { class: 'hit', cx: n.x, cy: n.y, r: 22 }));
    if (n.lines.length > 1) {
      var w = n.w, h = n.h;
      if (isCur) g.append(elNS('rect', { class: 'halo', x: n.x - w / 2 - 4, y: n.y - h / 2 - 4, width: w + 8, height: h + 8, rx: h / 2 + 4 }));
      ['ring-gap', 'ring', 'ring-dash'].forEach(function (k) {
        g.append(elNS('rect', { class: k, x: n.x - w / 2 - 7, y: n.y - h / 2 - 7, width: w + 14, height: h + 14, rx: h / 2 + 7 }));
      });
      g.append(elNS('rect', { class: 'pill', x: n.x - w / 2, y: n.y - h / 2, width: w, height: h, rx: h / 2 }));
      n.lines.forEach(function (lid, i) {
        var cx = n.x - (n.lines.length - 1) * G.dotGap / 2 + i * G.dotGap;
        g.append(elNS('circle', { class: 'pdot ' + colorOf[lid], cx: cx, cy: n.y, r: 2.9 }));
      });
    } else {
      var c = colorOf[n.lines[0]];
      if (isCur) g.append(elNS('circle', { class: 'halo', cx: n.x, cy: n.y, r: G.r + 4 }));
      ['ring-gap', 'ring', 'ring-dash'].forEach(function (k) { g.append(elNS('circle', { class: k, cx: n.x, cy: n.y, r: G.r + 7 })); });
      g.append(elNS('circle', { class: 'dot ' + c, cx: n.x, cy: n.y, r: G.r - 1.5 }));
    }
    var t = elNS('text', { class: 'lab', x: n.label.x, 'text-anchor': n.label.anchor, 'aria-hidden': 'true' });
    var lines = n.label.lines;
    lines.forEach(function (s, i) {
      // Centrado vertical: la línea de base queda ~4.2 debajo del centro del renglón.
      var dy = n.label.cy + (i - (lines.length - 1) / 2) * G.lineH + 4.2;
      t.append(elNS('tspan', { x: n.label.x, y: dy.toFixed(1), text: s }));
    });
    g.append(t);
    activateOnKeys(g, function () { openEstacion(n.id, { screen: 'mapa' }); });
    svg.append(g);
  });

  // Insignias «L#» donde empieza cada línea: número más color. Son decorativas para lectores de pantalla
  // (la etiqueta de cada estación y la lista de líneas ya dicen los números).
  var badges = elNS('g', { class: 'badges', 'aria-hidden': 'true' });
  lay.badges.forEach(function (b) {
    badges.append(elNS('g', { class: 'badge ' + colorOf[b.line], 'data-badge': b.line },
      elNS('rect', { x: b.box.x0, y: b.box.y0, width: G.badgeW, height: G.badgeH, rx: G.badgeH / 2 }),
      elNS('text', { x: b.x, y: (b.y + 3.6).toFixed(1), 'text-anchor': 'middle', text: 'L' + b.n })));
  });
  svg.append(badges);
  return svg;
}

function lineRow(line) {
  var pct = pctOf(line);
  var b = el('button', { class: 'line-row ' + line.color, type: 'button', 'data-line': line.id },
    lineBadge(line),
    el('span', { class: 'lr-t' }, el('b', { text: line.title }),
      el('span', { class: 'small', text: line.company }),
      el('span', { class: 'lvl' + (line.level === 'Para empezar' ? ' start' : ''), text: line.level })),
    el('span', { class: 'pct', text: pct + '% listo' }));
  if (line.id === state.goal) b.append(el('span', { class: 'sr-only', text: ', tu meta' }));
  b.addEventListener('click', function () { openLinea(line.id, false, 'mapa'); });
  return b;
}

// ---------- Vista 3D ----------
// Preferencia 2D/3D de este navegador. Sin elegir: 3D, salvo con «reducir movimiento».
var MAP_VIEW_KEY = 'mapa.vista';
function mapView() {
  var v = null;
  try { v = localStorage.getItem(MAP_VIEW_KEY); } catch (e) { v = null; }
  if (v === '2d' || v === '3d') return v;
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? '2d' : '3d';
}
function setMapView(v) {
  try { localStorage.setItem(MAP_VIEW_KEY, v); } catch (e) { /* sin almacenamiento: solo esta vez */ }
}

function viewSwitch(is3d) {
  var mk = function (v, text, label) {
    var b = el('button', { type: 'button', class: 'vs-b', 'aria-pressed': String((v === '3d') === is3d), 'aria-label': label, text: text });
    b.addEventListener('click', function () {
      if ((v === '3d') === is3d) return;
      setMapView(v);
      renderMapa(true);
      var again = screens.mapa.querySelector('.view-switch .vs-b[aria-pressed=true]');
      if (again) again.focus({ preventScroll: true });
    });
    return b;
  };
  return el('div', { class: 'view-switch', role: 'group', 'aria-label': 'Vista del mapa' },
    mk('3d', '3D', 'Mapa en 3D'), mk('2d', '2D', 'Mapa plano'));
}

// ---------- Mapa 2D navegable ----------
// Alto del panel «Líneas y leyenda» recogido: el encuadre deja libre esa franja al pie del escenario.
var SHEET_H = 56;

// Mover y acercar el SVG cambiando su viewBox. La escala s son px de pantalla por unidad del mapa; el viewBox tiene
// siempre la proporción del escenario. Topes: de 0.8× a 4× la escala que muestra todo el trazo, y el centro de la vista
// no sale de la caja del trazo. Sin giro. El encuadre de inicio (la meta o, sin meta, todo el trazo) no baja de 1 px por
// unidad; «todo el trazo» (fitAll) y el zoom del usuario sí pueden.
// opts: { goal (id de la línea meta), start(view) (encuadre al conocer el tamaño; sin él, la meta), change(moved), gestures (false: sin gestos) }.
var MapView2D = (function () {
  var MIN = 0.8, MAX = 4;
  function r2(v) { return Math.round(v * 100) / 100; }

  function bind(svg, lay, stage, opts) {
    var o = opts || {};
    var W = 0, H = 0, s = 1, cx = lay.width / 2, cy = lay.height / 2;
    var framed = false, moved = false, unbind = null;
    var all = { x0: -8, y0: -8, x1: lay.width + 8, y1: lay.height + 8 };
    var home = (o.goal && lineBox(lay, o.goal, 40)) || all;

    function fitScale(b) { return Math.min(W / (b.x1 - b.x0), Math.max(1, H - SHEET_H) / (b.y1 - b.y0)); }
    function base() { return fitScale(all); }
    function clampS() { var b = base(); s = Math.max(b * MIN, Math.min(b * MAX, s)); }
    function clampC() { cx = Math.max(0, Math.min(lay.width, cx)); cy = Math.max(0, Math.min(lay.height, cy)); }
    function apply() {
      if (!W || !H) return;
      var w = W / s, h = H / s;
      svg.setAttribute('viewBox', r2(cx - w / 2) + ' ' + r2(cy - h / 2) + ' ' + r2(w) + ' ' + r2(h));
      if (o.change) o.change(moved);
    }
    // Pone (x, y) del mapa en el centro de la parte visible (arriba de la franja del panel).
    function center(x, y) { cx = x; cy = y + SHEET_H / 2 / s; clampC(); }
    // natural: al menos 1 px por unidad del mapa (encuadre de inicio y «Reencuadrar»): así cada estación tiene su área
    // táctil de 44 px (radio 22) y las etiquetas, 12 px. Si la caja no cabe a esa escala, queda centrada.
    function fit(b, natural) {
      if (!W || !H) return;
      s = fitScale(b);
      if (natural) s = Math.max(s, 1);
      clampS();
      center((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
      moved = false;
      apply();
    }
    function pan(dx, dy) { cx -= dx / s; cy -= dy / s; clampC(); moved = true; apply(); }
    function zoom(f, x, y) {
      var mx = cx + (x - W / 2) / s, my = cy + (y - H / 2) / s;
      s *= f; clampS();
      cx = mx - (x - W / 2) / s; cy = my - (y - H / 2) / s;
      clampC(); moved = true; apply();
    }

    var api = {
      ready: function () { return framed; },
      fitGoal: function () { fit(home, true); },
      fitAll: function () { fit(all); },
      zoomBy: function (f) { zoom(f, W / 2, (H - SHEET_H) / 2); },
      // Estado para redibujar: centro visible en unidades del mapa y escala relativa a «todo el trazo».
      state: function () { return { x: cx, y: cy - SHEET_H / 2 / s, k: s / base(), moved: moved }; },
      restore: function (x, y, k) { s = k * base(); clampS(); center(x, y); moved = true; apply(); },
      // Si (x, y) cae fuera de la parte visible (con margen), la vista se centra ahí. Para Tab entre estaciones.
      ensureVisible: function (x, y) {
        if (!W || !H) return;
        var px = (x - cx) * s + W / 2, py = (y - cy) * s + H / 2, m = 28;
        if (px < m || px > W - m || py < m || py > H - SHEET_H - m) { center(x, y); moved = true; apply(); }
      },
      // Lee el tamaño del escenario. La primera vez con tamaño, encuadra; después conserva centro y escala.
      size: function () {
        var w = stage.clientWidth, h = stage.clientHeight;
        if (!w || !h || (w === W && h === H)) return;
        W = w; H = h;
        if (!framed) {
          framed = true;
          if (o.start) o.start(api); else fit(home, true);
        } else { clampS(); clampC(); apply(); }
      },
      gestures: function () {
        if (unbind) return;
        unbind = MapGestures.bind(stage, { pan: pan, zoom: zoom, reset: function () { fit(home, true); } });
        stage.setAttribute('role', 'group'); // la etiqueta de los gestos va en un grupo, no en un div sin papel
      },
      destroy: function () { if (unbind) unbind(); unbind = null; }
    };
    if (o.gestures !== false) api.gestures();
    return api;
  }

  return { bind: bind };
})();

// Para las pruebas y los controles: variante del trazo en uso y encuadres de la meta y de todo el trazo.
var MapStage = { variant: 'v', ready: false, fitGoal: function () {}, fitAll: function () {} };
var mapView2d = null;      // vista 2D de la pantalla Mapa dibujada
var mapRO = null;          // ResizeObserver del escenario
var mapSheetOpen = false;  // el panel se conserva abierto al redibujar (keep)

// Estación del trazo más cercana a (x, y).
function nearestStation(lay, x, y) {
  var best = null, bd = Infinity;
  lay.nodes.forEach(function (n) {
    var d = (n.x - x) * (n.x - x) + (n.y - y) * (n.y - y);
    if (d < bd) { bd = d; best = n; }
  });
  return best;
}

// Monta el 3D encima del SVG, dentro del escenario. El SVG se ve mientras llega Three.js y se queda si no llega o falla
// WebGL; entonces el 2D toma los gestos y los botones. La cámara encuadra la meta (o todo el trazo) y deja libre la franja
// del panel. prev (redibujo): con el mismo trazo, Metro3D conserva la cámara; con otro, la estación más cercana al centro
// anterior queda en el centro, con el mismo zoom y giro.
function mount3d(stage, svg, lay, tools, reset, view, prev, followBtn) {
  var host = el('div', { class: 'metro-3d', hidden: '' });
  stage.append(host);
  stage.classList.add('is-3d');
  tools.hidden = true;

  var goal = lineById(state.goal);
  var cur = goal ? currentStation(state, goal, ESTACIONES) : null;
  var model = {
    width: lay.width, height: lay.height, paths: lay.paths, badges: lay.badges, goal: goal ? goal.id : null,
    variant: lay.variant, focus: (goal && lineBox(lay, goal.id, 40)) || null, bottom: SHEET_H, keep: !!prev,
    goalStations: goal ? goal.stations.slice() : [], train: goal ? trainStop(goal, cur, ESTACIONES) : null,
    lines: LINEAS.map(function (l) { return { id: l.id, n: l.n, color: l.color, goal: l.id === state.goal }; }),
    nodes: lay.nodes.map(function (n) {
      var info = mapNodeInfo(n, goal, cur);
      return { id: n.id, x: n.x, y: n.y, w: n.w, h: n.h, side: n.side, lines: n.lines, labelLines: n.label.lines,
        label: info.label, done: info.visited, cur: info.isCur, onGoal: info.onGoal };
    })
  };
  var sync = true; // Three.js ya estaba: go() corre dentro de renderMapa, antes de show('mapa')
  var go = function () {
    if (!host.isConnected) return; // la pantalla ya se redibujó o cambió
    // Three.js llegó tarde y el usuario ya dejó el Mapa: no se monta en la pantalla oculta (al volver, renderMapa monta).
    if (!sync && stage.closest('[hidden]') && currentScreen !== 'mapa') return;
    host.hidden = false;
    var ok = false;
    try {
      ok = Metro3D.mount(host, model, {
        open: function (id) { openEstacion(id, { screen: 'mapa' }); },
        onFollowChange: function (on) { if (followBtn) followBtn.setAttribute('aria-pressed', String(!!on)); },
        firstFrame: function () {
          // Si el foco estaba en una estación del SVG, pasa a la misma estación en 3D.
          var had = document.activeElement && svg.contains(document.activeElement) ? document.activeElement.getAttribute('data-station') : null;
          svg.setAttribute('hidden', '');
          tools.hidden = false;
          reset.hidden = true;
          if (followBtn) followBtn.hidden = false;
          if (had) { var b = host.querySelector('[data-station="' + had + '"]'); if (b) b.focus({ preventScroll: true }); }
        }
      });
    } catch (e) { ok = false; }
    if (!ok) { fail(); return; }
    Metro3D.setResetButton(reset);
    if (prev && prev.c3 && prev.c3.moved && prev.variant !== model.variant) {
      var n = nearestStation(prev.oldLay, prev.c3.x, prev.c3.y);
      var to = n && lay.byId[n.id];
      if (to) Metro3D.centerOn(to.x, to.y, true);
    } else if (prev && !prev.c3 && prev.view && (prev.view.moved || Metro3D.state().moved)) {
      // Del 2D al 3D: la cámara guardada del 3D puede ser de otro trazo (se giró el teléfono en 2D); el 3D se centra
      // donde miraba el 2D (mismas unidades del trazo; si el trazo cambió, en la estación más cercana).
      var p = prev.view;
      if (prev.variant !== model.variant) { var q = nearestStation(prev.oldLay, p.x, p.y); p = q && lay.byId[q.id]; }
      if (p) Metro3D.centerOn(p.x, p.y, true);
    }
  };
  var fail = function () {
    Metro3D.destroy();
    if (followBtn) followBtn.hidden = true;
    if (host.parentNode) host.parentNode.removeChild(host);
    stage.classList.remove('is-3d');
    svg.removeAttribute('hidden');
    tools.hidden = false;
    view.gestures();
    view.fitGoal();
  };
  Metro3D.load(go, fail);
  sync = false;
}

// Botones de la cabecera: acercar, alejar y reencuadrar. Actúan sobre el 3D si está a la vista; si no, sobre el SVG.
// Con meta, también «Seguir al tren» (solo en 3D: se muestra al pintar el primer cuadro).
function mapTools(stage, hasGoal) {
  var on3d = function () { return stage.classList.contains('is-3d'); };
  var zin = el('button', { type: 'button', class: 'm3-tool', 'aria-label': 'Acercar', text: '+' });
  var zout = el('button', { type: 'button', class: 'm3-tool', 'aria-label': 'Alejar', text: '−' });
  var ico = el('span', { class: 'm3-ico', 'aria-hidden': 'true' }); // esquinas de encuadre, dibujadas en css/app.css
  var reset = el('button', { type: 'button', class: 'm3-tool m3-reset', hidden: '', 'aria-label': 'Reencuadrar' },
    ico, el('span', { class: 'm3-txt', text: 'Reencuadrar' }));
  zin.addEventListener('click', function () { if (on3d()) Metro3D.zoomBy(1.35); else if (mapView2d) mapView2d.zoomBy(1.35); });
  zout.addEventListener('click', function () { if (on3d()) Metro3D.zoomBy(1 / 1.35); else if (mapView2d) mapView2d.zoomBy(1 / 1.35); });
  // El botón se oculta al reencuadrar (en 2D y en 3D): el foco pasa a «Acercar».
  reset.addEventListener('click', function () {
    if (on3d()) Metro3D.resetView();
    else if (mapView2d) mapView2d.fitGoal();
    zin.focus({ preventScroll: true });
  });
  var follow = null;
  if (hasGoal) {
    follow = el('button', { type: 'button', class: 'm3-tool m3-follow', hidden: '', 'aria-pressed': 'false', 'aria-label': 'Seguir al tren' },
      el('span', { class: 'm3-ico m3-ico-train', 'aria-hidden': 'true' }), el('span', { class: 'm3-txt', text: 'Seguir al tren' }));
    follow.addEventListener('click', function () {
      var on = follow.getAttribute('aria-pressed') !== 'true';
      on = Metro3D.follow(on);
      follow.setAttribute('aria-pressed', String(!!on));
    });
  }
  var box = el('div', { class: 'm3-tools' }, follow, reset, zin, zout);
  return { box: box, reset: reset, follow: follow };
}

// Panel inferior «Líneas y leyenda»: un botón con aria-expanded y, después, la leyenda y la lista de líneas.
function mapSheet() {
  var key = el('p', { class: 'small map-key' },
    el('span', { class: 'k-dot done', 'aria-hidden': 'true' }), 'vista  ',
    el('span', { class: 'k-dot', 'aria-hidden': 'true' }), 'por visitar  ',
    el('span', { class: 'k-pill', 'aria-hidden': 'true' }), 'compartida  ',
    el('span', { class: 'k-cur', 'aria-hidden': 'true' }), 'vas aquí');
  var list = el('ul', { class: 'line-list' });
  LINEAS.forEach(function (l) {
    var row = lineRow(l);
    // En 3D, pasar por una fila (o enfocarla) resalta su línea en el mapa.
    var on = function () { Metro3D.highlightLine(l.id); }, off = function () { Metro3D.highlightLine(null); };
    row.addEventListener('pointerenter', on); row.addEventListener('pointerleave', off);
    row.addEventListener('focus', on); row.addEventListener('blur', off);
    list.append(el('li', null, row));
  });
  var body = el('div', { class: 'sheet-body', id: 'map-sheet-body' },
    el('p', { class: 'small', text: 'Cada vacante es una línea. Las habilidades son estaciones; donde se cruzan dos líneas, lo que aprendes cuenta para las dos.' }),
    key,
    el('section', { class: 'lines-sec', 'aria-labelledby': 'lines-h' },
      el('h2', { id: 'lines-h', text: 'Las líneas' }),
      el('p', { class: 'small', text: LINEAS.length + ' líneas · ' + Object.keys(ESTACIONES).length + ' estaciones. Toca una línea para ver la vacante y sus estaciones.' }),
      list));
  var toggle = el('button', { type: 'button', class: 'sheet-toggle', 'aria-expanded': 'false', 'aria-controls': 'map-sheet-body' },
    el('span', { class: 'sheet-grip', 'aria-hidden': 'true' }), 'Líneas y leyenda');
  var sheet = el('div', { class: 'map-sheet' }, toggle, body);
  var set = function (open) {
    mapSheetOpen = open;
    toggle.setAttribute('aria-expanded', String(open));
    sheet.classList.toggle('open', open);
    body.hidden = !open;
  };
  set(mapSheetOpen);
  toggle.addEventListener('click', function () { set(!mapSheetOpen); });
  sheet.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && mapSheetOpen) { e.preventDefault(); set(false); toggle.focus({ preventScroll: true }); }
  });
  return sheet;
}

// Tamaño del escenario: el del que ya está dibujado o, si no hay (o está oculto), el de la ventana menos cabecera y barra.
function mapStageSize(root) {
  var old = root.querySelector('.map-stage');
  if (old && old.clientWidth && old.clientHeight) return [old.clientWidth, old.clientHeight];
  return [document.documentElement.clientWidth || window.innerWidth, window.innerHeight - 126];
}

// keep: redibujo de la misma pantalla (sincronización, conmutador 2D/3D o cambio de trazo al girar). Conserva la estación
// enfocada, el panel y la vista (2D o 3D, si se movió): con el mismo trazo, el mismo centro y zoom; con otro trazo, la estación más
// cercana al centro anterior queda en el centro, con el mismo zoom relativo.
function renderMapa(keep) {
  var root = screens.mapa;
  var prev = null;
  if (keep && mapView2d) {
    var a = document.activeElement;
    prev = { variant: MapStage.variant, view: mapView2d.state(), c3: Metro3D.active() ? Metro3D.state() : null,
      station: a && root.contains(a) && a.getAttribute ? a.getAttribute('data-station') : null };
  }
  if (!keep) mapSheetOpen = false;
  if (mapRO) { mapRO.disconnect(); mapRO = null; }
  if (mapView2d) { mapView2d.destroy(); mapView2d = null; }
  var sz = mapStageSize(root);
  var variant = mapVariantFor(sz[0], sz[1]);
  var oldLay = prev ? mapLayout(LINEAS, ESTACIONES, prev.variant) : null;
  root.textContent = '';

  var lay = mapLayout(LINEAS, ESTACIONES, variant);
  var svg = mapSvg(lay);
  var stage = el('div', { class: 'map-stage' }, svg);
  var tools = mapTools(stage, !!lineById(state.goal));
  var use3d = Metro3D.supported() && mapView() === '3d';
  var head = el('div', { class: 'map-head' }, el('h1', { text: 'Mapa' }));
  if (Metro3D.supported()) head.append(viewSwitch(use3d));
  head.append(tools.box);
  root.append(head, stage, mapSheet());

  var view = MapView2D.bind(svg, lay, stage, {
    goal: lineById(state.goal) ? state.goal : null,
    gestures: !use3d,
    change: function (moved) { if (!stage.classList.contains('is-3d')) tools.reset.hidden = !moved; },
    start: function (v) {
      if (prev && prev.view.moved) {
        if (prev.variant === variant) v.restore(prev.view.x, prev.view.y, prev.view.k);
        else {
          var n = nearestStation(oldLay, prev.view.x, prev.view.y);
          var m = n && lay.byId[n.id];
          if (m) v.restore(m.x, m.y, prev.view.k); else v.fitGoal();
        }
      } else v.fitGoal();
      if (prev && prev.station && lay.byId[prev.station]) v.ensureVisible(lay.byId[prev.station].x, lay.byId[prev.station].y);
    }
  });
  mapView2d = view;
  // Tab entre estaciones: la enfocada se trae a la vista.
  svg.addEventListener('focusin', function (e) {
    var g = e.target.closest ? e.target.closest('[data-station]') : null;
    var n = g && lay.byId[g.getAttribute('data-station')];
    if (n) view.ensureVisible(n.x, n.y);
  });
  var on3d = function () { return stage.classList.contains('is-3d'); };
  MapStage.variant = variant;
  MapStage.ready = false;
  MapStage.fitGoal = function () { if (on3d()) Metro3D.resetView(); else view.fitGoal(); };
  MapStage.fitAll = function () { if (on3d()) Metro3D.fitAll(); else view.fitAll(); };

  // El trazo se elige por la forma del escenario; si cambia (girar el teléfono, cambiar la ventana), se redibuja.
  if (typeof ResizeObserver !== 'undefined') {
    mapRO = new ResizeObserver(function () {
      if (!stage.isConnected || !stage.clientWidth || !stage.clientHeight) return; // pantalla oculta
      if (mapVariantFor(stage.clientWidth, stage.clientHeight) !== variant) { renderMapa(true); return; }
      view.size();
      MapStage.ready = view.ready();
    });
    mapRO.observe(stage);
  }

  if (use3d) mount3d(stage, svg, lay, tools.box, tools.reset, view, prev && { variant: prev.variant, c3: prev.c3, view: prev.view, oldLay: oldLay }, tools.follow);
  else Metro3D.destroy();
  lineaShown = null; estShown = null;
  // La estación enfocada antes del redibujo conserva el foco (antes de show(), que si no lo mandaría al título).
  if (prev && prev.station) {
    var again = root.querySelector('[data-station="' + prev.station + '"]');
    if (again) again.focus({ preventScroll: true });
  }
  show('mapa', keep);
  if (!mapRO) { view.size(); MapStage.ready = view.ready(); }
}

// ---------- Línea ----------
// from: 'mapa' u 'hoy'. Sin from (al redibujar o al volver desde una estación) se conserva el anterior.
function openLinea(id, keep, from) {
  var line = lineById(id);
  if (!line) { renderMapa(); return; }
  if (from) lineaBack = from;
  lineaShown = id; estShown = null;
  var root = screens.linea;
  root.textContent = '';
  var toHoy = lineaBack === 'hoy';
  root.append(backButton(toHoy ? '← Hoy' : '← Mapa', function () {
    withDir('backward', function () { if (toHoy) renderHoy(); else renderMapa(); });
  }));
  var pct = pctOf(line);
  var mine = line.id === state.goal;
  root.append(el('div', { class: 'hub-title ' + line.color },
    el('p', { class: 'mono goal-tag' }, lineBadge(line), ' · ' + line.level),
    el('h1', { text: line.title }),
    el('p', { class: 'small', text: line.company + ' · ' + line.place }),
    el('p', { text: line.summary })));

  var cur = currentStation(state, line, ESTACIONES);
  root.append(el('article', { class: 'card ' + line.color },
    el('div', { class: 'pct-row' }, el('span', { class: 'big', text: pct + '%' }), el('span', { class: 'small pct-note', text: 'listo para aplicar' })),
    progressBar(pct, 'Avance de la línea')));

  var goalBtn;
  if (mine) {
    goalBtn = el('button', { class: 'btn', type: 'button', disabled: '', 'aria-current': 'true', text: 'Es tu meta' });
  } else {
    goalBtn = el('button', { class: 'btn', type: 'button', text: 'Elegir como meta' });
    goalBtn.addEventListener('click', function () { chooseGoal(line.id, true); });
  }
  root.append(el('div', { class: 'actions' }, goalBtn, mine ? shareButton('Compartir línea', { type: 'line', line: line.id, pct: pct }) : null));

  var asks = el('ul', { class: 'asks' });
  line.asks.forEach(function (a) { asks.append(el('li', { text: a })); });
  var ficha = el('section', { class: 'card stack', 'aria-labelledby': 'asks-h' },
    el('h2', { class: 'mono card-h', id: 'asks-h', text: 'Lo que pide la vacante' }), asks);
  if (line.note) ficha.append(el('p', { class: 'note', text: line.note }));
  var a = extLink(line.url, 'Ver la vacante original');
  a.className = 'vacante';
  ficha.append(el('p', null, a, el('br'), el('span', { class: 'small', text: 'leída el ' + fmtDay(line.seen) + ' · la publicación puede haber cambiado' })));
  root.append(ficha);

  var rows = el('ol', { class: 'st-rows' });
  line.stations.forEach(function (sid) {
    var st = ESTACIONES[sid];
    if (!st) return;
    var p = stationPct(st);
    var isCur = sid === cur;
    var bar = el('span', { class: 'mbar', 'aria-hidden': 'true' }, el('b'));
    bar.firstChild.style.width = p + '%';
    var b = el('button', { class: 'st-row' + (isVisited(state, st) ? ' done' : '') + (isCur ? ' cur' : ''), type: 'button', 'data-station': sid },
      el('span', { class: 'st-dot', 'aria-hidden': 'true' }),
      el('span', { class: 'st-t' }, el('b', { text: st.name }),
        el('span', { class: 'small' }, stationState(st) + ' · ' + p + '%', isCur ? el('span', { class: 'here', text: 'Vas aquí' }) : null)),
      bar);
    b.addEventListener('click', function () { openEstacion(sid, { screen: 'linea', id: line.id }); });
    rows.append(el('li', null, b));
  });
  root.append(el('section', { class: 'card ' + line.color, 'aria-labelledby': 'st-h' },
    el('h2', { class: 'mono card-h', id: 'st-h', text: 'Estaciones en orden' }), rows));

  // Con from se abre (hacia delante); sin from, se vuelve desde una estación (hacia atrás). Con keep, show() la ignora.
  show('linea', keep, from ? 'forward' : 'backward');
}

// ---------- Estación ----------
function shortcutCard(st) {
  var answers = [null, null];
  var check = el('button', { class: 'btn check', type: 'button', disabled: '', text: 'Comprobar' });
  var card = el('section', { class: 'card shortcut', 'aria-labelledby': 'sc-h' },
    el('h2', { id: 'sc-h', text: '¿Ya sabes esto?' }),
    el('p', { class: 'small', text: 'Contesta 2 preguntas. Si aciertas las dos, la estación queda vista y la repasas en 7 días. Si no, la estudias paso a paso en tus sesiones.' }));
  st.extra.forEach(function (q, qi) {
    var qid = 'sc-q' + qi;
    var opts = el('div', { class: 'opts', role: 'group', 'aria-labelledby': qid });
    q.opts.forEach(function (t, i) {
      var b = el('button', { class: 'opt', type: 'button', 'aria-pressed': 'false' }, el('span', { class: 'k', text: String.fromCharCode(65 + i) }), el('span', { class: 'ot', text: t }));
      b.addEventListener('click', function () {
        answers[qi] = i;
        Array.prototype.forEach.call(opts.children, function (o, j) { o.setAttribute('aria-pressed', j === i ? 'true' : 'false'); });
        if (answers[0] !== null && answers[1] !== null) check.removeAttribute('disabled');
      });
      opts.append(b);
    });
    card.append(el('div', { class: 'rq', 'data-q': String(qi) }, el('p', { class: 'qtext', id: qid, text: (qi + 1) + '. ' + q.q }), opts));
  });
  check.addEventListener('click', function () {
    if (answers[0] === null || answers[1] === null || estShortcut) return;
    var before = stampsOf(state, LINEAS, ESTACIONES);
    var r = applyShortcut(state, st, answers, todayYmd(), Date.now());
    commit(r.state);
    var won = r.passed ? newStamps(before, stampsOf(state, LINEAS, ESTACIONES)) : [];
    syncNow();
    estShortcut = { id: st.id, answers: answers.slice(), passed: r.passed, stamps: won };
    openEstacion(st.id, null, true);
    var h = screens.estacion.querySelector('.shortcut-result h2');
    if (h) h.focus({ preventScroll: false });
    // El anuncio no depende del foco: se escribe en la región viva que ya estaba en la página.
    if (estLive) estLive.textContent = shortcutSummary(st, estShortcut);
  });
  card.append(el('div', { class: 'actions' }, check));
  return card;
}

function shortcutHeadline(res) {
  return res.passed ? 'Listo: la estación queda vista y la repasas en 7 días' : 'Vamos paso a paso: esta estación entra en tus sesiones';
}

function shortcutSummary(st, res) {
  var parts = [shortcutHeadline(res) + '.'];
  st.extra.forEach(function (q, qi) {
    parts.push('Pregunta ' + (qi + 1) + ': ' + (res.answers[qi] === q.ok ? 'correcto.' : 'casi; la correcta es ' + q.opts[q.ok] + '.'));
  });
  return parts.join(' ');
}

function shortcutResult(st, res) {
  var card = el('section', { class: 'card shortcut-result' + (res.passed ? ' good' : ''), 'aria-labelledby': 'scr-h' },
    el('h2', { id: 'scr-h', tabindex: '-1', text: shortcutHeadline(res) }));
  if (!res.passed) card.append(el('p', { class: 'small', text: 'Lo que contestaste cuenta: las dos preguntas vuelven en tus repasos.' }));
  var why = el('div', { class: 'stack' });
  st.extra.forEach(function (q, qi) {
    var mine = res.answers[qi], right = mine === q.ok;
    why.append(el('div', { class: 'rq' },
      el('p', { class: 'qtext', text: (qi + 1) + '. ' + q.q }),
      el('p', null, el('b', { text: right ? 'Correcto: ' : 'Casi. ' }), right ? q.opts[q.ok] : 'Tu respuesta: ' + q.opts[mine] + '. La correcta: ' + q.opts[q.ok] + '.'),
      el('p', { class: 'why', text: q.why })));
  });
  card.append(why);
  var won = res.passed && res.stamps && res.stamps.length ? stampsWon(res.stamps) : null;
  if (won) {
    card.insertBefore(won.node, why);
    var mine = res.stamps.filter(function (x) { return x.kind === 'station' && x.id === st.id; })[0] || won.share && { id: won.share.station, level: won.share.level };
    card.insertBefore(el('div', { id: 'short-stamp-share' }, mine ? shareButton('Compartir sello', { type: 'stamp', station: mine.id, level: mine.level }) : null), why);
  }
  return card;
}

// from: { screen: 'mapa' } o { screen: 'linea', id }. Sin from (al redibujar) se conserva el anterior.
function openEstacion(id, from, keep) {
  var st = ESTACIONES[id];
  if (!st) { renderMapa(); return; }
  // Llegar de nuevo (con from) empieza una visita: el resultado del atajo anterior ya no se muestra.
  if (from) { estBack = from; estShortcut = null; }
  estShown = id; lineaShown = null;
  var root = screens.estacion;
  // Al redibujar la misma visita, la región viva del atajo se queda en su lugar; lo demás se rehace.
  var keepLive = !from && !!estLive && estLive.parentNode === root;
  Array.prototype.slice.call(root.childNodes).forEach(function (c) { if (!keepLive || c !== estLive) root.removeChild(c); });
  if (!keepLive) estLive = null;
  var back = estBack;
  var backLine = back.screen === 'linea' ? lineById(back.id) : null;
  root.append(backButton(backLine ? '← L' + backLine.n + ' · ' + backLine.title : '← Mapa', function () {
    withDir('backward', function () { if (backLine) openLinea(backLine.id); else renderMapa(); });
  }));

  var through = linesThrough(id);
  var chips = el('ul', { class: 'st-lines', 'aria-label': 'Líneas que pasan por aquí' });
  through.forEach(function (l) {
    var b = el('button', { class: 'lchip', type: 'button', 'aria-label': 'L' + l.n + ': ' + l.title }, lineBadge(l));
    b.addEventListener('click', function () { openLinea(l.id, false, 'mapa'); });
    chips.append(el('li', null, b));
  });
  root.append(el('div', { class: 'hub-title' },
    el('p', { class: 'mono', text: 'Estación · ' + plural(through.length, 'línea', 'líneas') }),
    el('h1', { text: st.name }),
    chips));

  var pct = stationPct(st);
  root.append(el('div', { class: 'card st-prog' },
    el('div', { class: 'pct-row' }, el('span', { class: 'big', text: pct + '%' }), el('span', { class: 'small pct-note', text: stationState(st) })),
    progressBar(pct, 'Avance de la estación'),
    through.length > 1 ? el('p', { class: 'small', text: 'Lo que aprendas aquí cuenta para las ' + through.length + ' líneas.' }) : null));

  if (estShortcut && estShortcut.id === id) root.append(shortcutResult(st, estShortcut));
  else if (stationProgress(state, st) === 0) {
    if (!estLive) estLive = el('div', { class: 'sr-only', role: 'status', 'aria-live': 'polite', 'data-live': 'atajo' });
    root.append(estLive, shortcutCard(st));
  }

  var shown = [st.plain, st.why, st.task.d];
  var steps = el('ol', { class: 'st-steps' });
  st.steps.forEach(function (s, n) {
    var seen = boxOf(state, id + '.' + n) >= 1;
    if (seen) shown.push(s.idea);
    steps.append(el('li', { class: seen ? '' : 'todo' }, seen ? s.idea : 'Por descubrir en tu próxima sesión'));
  });
  var res = el('ul', { class: 'res' });
  st.res.forEach(function (r) { res.append(el('li', null, extLink(r.u, r.n))); });
  root.append(
    el('section', { class: 'card stack', 'aria-labelledby': 'qe-h' },
      el('h2', { class: 'mono card-h', id: 'qe-h', text: 'Qué es' }), el('p', { text: st.plain }),
      el('h2', { class: 'mono card-h', text: 'Para qué sirve' }), el('p', { text: st.why })),
    el('section', { class: 'card stack', 'aria-labelledby': 'ps-h' },
      el('h2', { class: 'mono card-h', id: 'ps-h', text: 'Pasos' }), steps),
    el('section', { class: 'card stack', 'aria-labelledby': 'ej-h' },
      el('h2', { class: 'mono card-h', id: 'ej-h', text: 'Ejercicio' }),
      el('h3', { text: st.task.n }), el('p', { text: st.task.d }), el('p', { class: 'small', text: 'Tiempo: ' + st.task.t })),
    el('section', { class: 'card stack', 'aria-labelledby': 'rs-h' },
      el('h2', { class: 'mono card-h', id: 'rs-h', text: 'Para leer más' }), res),
    glossFor(shown, '¿Hay términos que no conoces? Aquí se explican'));
  show('estacion', keep, from ? 'forward' : null);
}
