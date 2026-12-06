// Reglas puras del hub de estudio: cajas, avance, fechas, sesión, racha y geometría del mapa.
// Script clásico (ES5): define globales y se exporta para las pruebas con Node.

var BOX_DAYS = [0, 1, 3, 7, 16, 35];
var BOX_WEIGHT = [0, 0.4, 0.6, 0.8, 0.9, 1];

function pad2(n) { return (n < 10 ? '0' : '') + n; }

// Fecha local del dispositivo como 'AAAA-MM-DD'.
function todayYmd(date) {
  var d = date || new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

// Suma n días a 'AAAA-MM-DD' con aritmética en UTC.
function addDays(ymd, n) {
  var p = ymd.split('-');
  var t = Date.UTC(+p[0], +p[1] - 1, +p[2]) + n * 86400000;
  var d = new Date(t);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
}

function emptyState() {
  return { v: 2, goal: null, goalT: 0, items: {}, days: {} };
}

function isPlainObj(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

function validState(x) {
  return isPlainObj(x) && x.v === 2 && isPlainObj(x.items) && isPlainObj(x.days);
}

function itemIds(station) {
  var out = [];
  for (var n = 0; n < 6; n++) out.push(station.id + '.' + n);
  return out;
}

function getQuestion(stations, itemId) {
  var i = String(itemId).lastIndexOf('.');
  if (i < 0) return null;
  var st = stations[itemId.slice(0, i)];
  var s = itemId.slice(i + 1);
  if (!st || !/^[0-9]+$/.test(s)) return null;
  var n = +s;
  if (n < 4) return st.steps && st.steps[n] ? st.steps[n].q : null;
  if (n < 6) return st.extra && st.extra[n - 4] ? st.extra[n - 4] : null;
  return null;
}

// Un error baja el ítem a la caja 1. Si el ítem nunca se había acertado (sin caja o ya marcado), queda con ok:false:
// cuenta como visto, pero no suma al avance hasta que se acierte. Un error en un ítem que ya se había acertado
// no lleva marca y pesa como la caja 1. Un ítem sin el campo (estados guardados antes) se asume acertado.
function reviewItem(prev, correct, today, now) {
  var b = 1;
  var pb = prev && prev.b > 0 ? prev.b : 0;
  if (correct) b = Math.min(5, pb + 1);
  var out = { b: b, due: addDays(today, BOX_DAYS[b]), t: now };
  if (!correct && (pb === 0 || prev.ok === false)) out.ok = false;
  return out;
}

function boxOf(state, id) {
  var it = state.items[id];
  var b = it && it.b > 0 ? it.b : 0;
  return b > 5 ? 5 : b;
}

// Peso de un ítem en el avance: el de su caja, o 0 si su último resultado fue un error.
function coreWeight(state, id) {
  var it = state.items[id];
  return it && it.ok === false ? 0 : BOX_WEIGHT[boxOf(state, id)];
}

function stationProgress(state, station) {
  var ids = itemIds(station), sum = 0;
  for (var i = 0; i < ids.length; i++) sum += coreWeight(state, ids[i]);
  return sum / ids.length;
}

function isVisited(state, station) {
  var ids = itemIds(station);
  for (var i = 0; i < ids.length; i++) if (boxOf(state, ids[i]) < 1) return false;
  return true;
}

function lineProgress(state, line, stations) {
  var sum = 0, n = 0;
  for (var i = 0; i < line.stations.length; i++) {
    var st = stations[line.stations[i]];
    if (!st) continue;
    sum += stationProgress(state, st);
    n++;
  }
  return n ? sum / n : 0;
}

function currentStation(state, line, stations) {
  for (var i = 0; i < line.stations.length; i++) {
    var st = stations[line.stations[i]];
    if (!st) continue;
    for (var n = 0; n < 4; n++) {
      if (boxOf(state, st.id + '.' + n) === 0) return st.id;
    }
  }
  return null;
}

// Parada del tren de la meta en el mapa 3D: el índice de la estación actual en la línea (o el de la última, si ya no hay
// actual), si la línea está completa y el cartel («L1 · próxima: SQL» o «L1 · línea completa»). stations da los nombres.
function trainStop(line, curId, stations) {
  var last = line.stations.length - 1;
  var done = curId === null || curId === undefined;
  var i = done ? -1 : line.stations.indexOf(curId);
  var st = !done && stations ? stations[curId] : null;
  return { stopIdx: i >= 0 ? i : last, done: done,
    label: 'L' + line.n + (done ? ' · línea completa' : ' · próxima: ' + (st ? st.name : curId)) };
}

// Ítems con caja 1 o más cuya estación existe y cuyo índice es 0 a 5.
function coreSeenItems(state, stations) {
  var out = [];
  for (var id in state.items) {
    if (!Object.prototype.hasOwnProperty.call(state.items, id)) continue;
    var it = state.items[id];
    if (!it || !(it.b >= 1) || typeof it.due !== 'string') continue;
    var i = id.lastIndexOf('.');
    if (i < 0 || !stations[id.slice(0, i)] || !/^[0-5]$/.test(id.slice(i + 1))) continue;
    out.push({ id: id, due: it.due });
  }
  return out;
}

function coreByDue(a, b) {
  if (a.due !== b.due) return a.due < b.due ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function coreStationOf(id) { return id.slice(0, id.lastIndexOf('.')); }

// Sesión de hasta 5 tarjetas: hasta 3 repasos vencidos, el resto pasos nuevos.
function buildSession(state, today, lines, stations, opts) {
  var seen = coreSeenItems(state, stations);
  var due = seen.filter(function (x) { return x.due <= today; }).sort(coreByDue);
  var goal = null, order = [], i, j, k;
  for (i = 0; i < lines.length; i++) if (lines[i].id === state.goal) { goal = lines[i]; break; }
  if (!goal && lines.length) goal = lines[0];
  if (goal) order.push(goal);
  for (i = 0; i < lines.length; i++) if (lines[i] !== goal) order.push(lines[i]);

  var fresh = [], inFresh = {};
  function add(id) {
    if (inFresh[id] || boxOf(state, id) >= 1) return;
    inFresh[id] = true;
    fresh.push(id);
  }
  function addRange(line, from, to) {
    for (j = 0; j < line.stations.length; j++) {
      var st = stations[line.stations[j]];
      if (!st) continue;
      for (k = from; k < to; k++) add(st.id + '.' + k);
    }
  }
  if (goal) { addRange(goal, 0, 4); addRange(goal, 4, 6); }
  for (i = 1; i < order.length; i++) { addRange(order[i], 0, 4); addRange(order[i], 4, 6); }

  var cards = [], used = {};
  function push(id, kind) {
    used[id] = true;
    cards.push({ kind: kind, item: id, station: coreStationOf(id) });
  }
  for (i = 0; i < due.length && i < 3; i++) push(due[i].id, 'review');
  for (i = 0; i < fresh.length && cards.length < 5; i++) {
    push(fresh[i], +fresh[i].slice(fresh[i].lastIndexOf('.') + 1) < 4 ? 'new' : 'extra');
  }
  for (i = 3; i < due.length && cards.length < 5; i++) push(due[i].id, 'review');
  if (opts && opts.ahead && cards.length < 5) {
    var later = seen.filter(function (x) { return x.due > today && !used[x.id]; }).sort(coreByDue);
    for (i = 0; i < later.length && cards.length < 5; i++) { push(later[i].id, 'review'); cards[cards.length - 1].ahead = true; }
  }
  return cards;
}

// Agrega al final una repetición del error; la repetición no se vuelve a repetir.
function enqueueRepeat(queue, card, correct) {
  if (correct || card.repeat) return queue.slice();
  var again = { kind: card.kind, item: card.item, station: card.station, repeat: true };
  if (card.ahead) again.ahead = true;
  return queue.concat([again]);
}

function coreCount(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

function coreWhere(cards, kind, stations) {
  var first = null, more = false;
  for (var i = 0; i < cards.length; i++) {
    if (cards[i].kind !== kind) continue;
    if (first === null) first = cards[i].station;
    else if (cards[i].station !== first) more = true;
  }
  var st = stations[first];
  return ' de ' + (st && st.name ? st.name : first) + (more ? ' y más' : '');
}

function describeSession(cards, stations) {
  if (!cards.length) return '';
  var n = { review: 0, 'new': 0, extra: 0 }, i;
  for (i = 0; i < cards.length; i++) n[cards[i].kind]++;
  var parts = [cards.length + ' min'];
  if (n.review) parts.push(coreCount(n.review, 'repaso', 'repasos'));
  if (n['new']) parts.push(coreCount(n['new'], 'paso nuevo', 'pasos nuevos') + coreWhere(cards, 'new', stations));
  if (n.extra) parts.push(coreCount(n.extra, 'pregunta extra', 'preguntas extra') + coreWhere(cards, 'extra', stations));
  return parts.join(' \u00b7 ');
}

// Fecha más cercana entre los ítems con caja 1 o más; null si no hay.
function nextDue(state, today) {
  var best = null;
  for (var id in state.items) {
    if (!Object.prototype.hasOwnProperty.call(state.items, id)) continue;
    var it = state.items[id];
    if (!it || !(it.b >= 1) || typeof it.due !== 'string') continue;
    if (best === null || it.due < best) best = it.due;
  }
  return best;
}

var XP = { right: 10, wrong: 2, done: 20 };

// Día normalizado: xp es un número finito y no negativo (acepta números en texto); cualquier otra cosa vale 0.
// Un día que no es un objeto (null, número, texto) vale { xp: 0, done: false }.
function coreDay(state, ymd) {
  var d = state.days[ymd];
  if (!isPlainObj(d)) return { xp: 0, done: false };
  var x = Number(d.xp);
  return { xp: isFinite(x) && x > 0 ? x : 0, done: d.done === true };
}

function coreWithDay(state, ymd, day) {
  var days = {};
  for (var k in state.days) if (Object.prototype.hasOwnProperty.call(state.days, k)) days[k] = state.days[k];
  days[ymd] = day;
  return { v: state.v, goal: state.goal, goalT: state.goalT, items: state.items, days: days };
}

// Registra una respuesta: mueve la caja (salvo en repeticiones y en repasos adelantados) y suma XP al día.
function recordAnswer(state, itemId, correct, today, now, opts) {
  var items = {}, k;
  for (k in state.items) if (Object.prototype.hasOwnProperty.call(state.items, k)) items[k] = state.items[k];
  if (!(opts && (opts.repeat || opts.ahead))) items[itemId] = reviewItem(state.items[itemId], correct, today, now);
  var day = coreDay(state, today);
  var next = coreWithDay(state, today, { xp: day.xp + (correct ? XP.right : XP.wrong), done: day.done });
  next.items = items;
  return next;
}

// Marca el día como cumplido. El bono de XP se da una sola vez por día.
function finishSession(state, today) {
  var day = coreDay(state, today);
  return coreWithDay(state, today, { xp: day.xp + (day.done ? 0 : XP.done), done: true });
}

function setGoal(state, lineId, now) {
  return { v: state.v, goal: lineId, goalT: now, items: state.items, days: state.days };
}

function totalXp(state) {
  var sum = 0;
  for (var k in state.days) {
    if (Object.prototype.hasOwnProperty.call(state.days, k)) sum += coreDay(state, k).xp;
  }
  return sum;
}

function level(xp) { return 1 + Math.floor(xp / 200); }

// Lunes de la semana de esa fecha.
function weekKey(ymd) {
  var p = ymd.split('-');
  var dow = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay();
  return addDays(ymd, -((dow + 6) % 7));
}

function coreIsDone(state, ymd) {
  return coreDay(state, ymd).done;
}

// Racha que termina en E (o en el día anterior si E no está cumplido).
function coreStreakAt(state, end, oldest) {
  var d = coreIsDone(state, end) ? end : addDays(end, -1);
  var count = 0, rest = [], used = {}, pending = [];
  while (oldest !== null && d >= oldest) {
    if (coreIsDone(state, d)) {
      count++;
      rest = rest.concat(pending);
      pending = [];
    } else {
      var wk = weekKey(d);
      if (used[wk]) break;
      used[wk] = true;
      pending.push(d);
    }
    d = addDays(d, -1);
  }
  return { count: count, rest: rest };
}

function streak(state, today) {
  var oldest = null, done = [], k;
  for (k in state.days) {
    if (Object.prototype.hasOwnProperty.call(state.days, k) && coreIsDone(state, k)) {
      done.push(k);
      if (oldest === null || k < oldest) oldest = k;
    }
  }
  if (!done.length) return { current: 0, best: 0, rest: [] };
  var cur = coreStreakAt(state, today, oldest);
  var best = cur.count;
  for (var i = 0; i < done.length; i++) {
    var c = coreStreakAt(state, done[i], oldest).count;
    if (c > best) best = c;
  }
  return { current: cur.count, best: best, rest: cur.rest };
}

// Solo la racha actual (igual a streak().current) sin calcular la mejor, que es O(n²) en días cumplidos.
function streakCurrent(state, today) {
  var oldest = null, k;
  for (k in state.days) {
    if (Object.prototype.hasOwnProperty.call(state.days, k) && coreIsDone(state, k) && (oldest === null || k < oldest)) oldest = k;
  }
  return oldest === null ? 0 : coreStreakAt(state, today, oldest).count;
}

function coreCopyState(s) {
  var items = {}, days = {}, k;
  for (k in s.items) if (Object.prototype.hasOwnProperty.call(s.items, k)) items[k] = s.items[k];
  for (k in s.days) if (Object.prototype.hasOwnProperty.call(s.days, k)) days[k] = coreDay(s, k);
  return { v: 2, goal: s.goal === undefined ? null : s.goal, goalT: s.goalT > 0 ? s.goalT : 0, items: items, days: days };
}

// Combina dos estados: ítem más reciente, XP máximo, done si cualquiera, meta más reciente.
function mergeState(a, b) {
  var va = validState(a), vb = validState(b);
  if (!va && !vb) return emptyState();
  if (!vb) return coreCopyState(a);
  if (!va) return coreCopyState(b);
  var out = coreCopyState(a), k;
  for (k in b.items) {
    if (!Object.prototype.hasOwnProperty.call(b.items, k)) continue;
    var cur = out.items[k], bt = b.items[k] && b.items[k].t > 0 ? b.items[k].t : 0;
    if (!cur || bt > (cur.t > 0 ? cur.t : 0)) out.items[k] = b.items[k];
  }
  for (k in b.days) {
    if (!Object.prototype.hasOwnProperty.call(b.days, k)) continue;
    var d = coreDay(b, k), e = out.days[k];
    out.days[k] = e ? { xp: Math.max(coreDay(out, k).xp, d.xp), done: coreDay(out, k).done || d.done } : { xp: d.xp, done: d.done };
  }
  if ((b.goalT > 0 ? b.goalT : 0) > out.goalT) { out.goal = b.goal === undefined ? null : b.goal; out.goalT = b.goalT; }
  return out;
}

// Atajo de una estación: dos aciertos en las preguntas extra la dan por sabida.
function applyShortcut(state, station, answers, today, now) {
  var ok0 = answers[0] === station.extra[0].ok, ok1 = answers[1] === station.extra[1].ok;
  var items = {}, k, ids = itemIds(station);
  for (k in state.items) if (Object.prototype.hasOwnProperty.call(state.items, k)) items[k] = state.items[k];
  var passed = ok0 && ok1;
  if (passed) {
    for (var i = 0; i < ids.length; i++) items[ids[i]] = { b: 3, due: addDays(today, BOX_DAYS[3]), t: now };
  } else {
    items[station.id + '.4'] = reviewItem(state.items[station.id + '.4'], ok0, today, now);
    items[station.id + '.5'] = reviewItem(state.items[station.id + '.5'], ok1, today, now);
  }
  return {
    state: { v: state.v, goal: state.goal, goalT: state.goalT, items: items, days: state.days },
    passed: passed
  };
}

// Lo que muestra el cierre de la sesión y depende del estado final: la racha y los repasos que tocan mañana.
function sessionTail(state, stations, today) {
  var tomorrow = addDays(today, 1), due = 0;
  for (var id in state.items) {
    if (!Object.prototype.hasOwnProperty.call(state.items, id)) continue;
    var it = state.items[id];
    if (!it || !(it.b >= 1) || typeof it.due !== 'string' || it.due > tomorrow) continue;
    if (stations[coreStationOf(id)]) due++;
  }
  return { streak: streak(state, today).current, dueTomorrow: due };
}

// Geometría del mapa: los tramos que comparten varias líneas (misma pareja de estaciones)
// se separan (i - (n - 1) / 2) * 7 px, en el orden de `lines`. Clave: pareja ordenada unida con '|'.
function coreSegKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }

function segmentOffsets(lines) {
  var by = {}, out = {}, i, j, k, l;
  for (i = 0; i < lines.length; i++) {
    l = lines[i];
    for (j = 1; j < l.stations.length; j++) {
      k = coreSegKey(l.stations[j - 1], l.stations[j]);
      if (!by[k]) by[k] = [];
      if (by[k].indexOf(l.id) === -1) by[k].push(l.id);
    }
  }
  for (i = 0; i < lines.length; i++) {
    l = lines[i];
    out[l.id] = {};
    for (j = 1; j < l.stations.length; j++) {
      k = coreSegKey(l.stations[j - 1], l.stations[j]);
      out[l.id][k] = (by[k].indexOf(l.id) - (by[k].length - 1) / 2) * 7;
    }
  }
  return out;
}

// Trazado de metro: cada tramo va en horizontal, vertical o a 45°. Si de p a q no es así, se parte en dos con un
// quiebre: bend 'd' (por defecto) sale de p en diagonal y llega a q en recto; 's' sale en recto y llega en diagonal.
// Devuelve los puntos [p, (quiebre), q].
function octiRoute(p, q, bend) {
  var dx = q[0] - p[0], dy = q[1] - p[1], ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax < 0.5 || ay < 0.5 || Math.abs(ax - ay) < 0.5) return [p, q];
  var m = Math.min(ax, ay), gx = (dx > 0 ? 1 : -1) * m, gy = (dy > 0 ? 1 : -1) * m;
  return bend === 's' ? [p, [q[0] - gx, q[1] - gy], q] : [p, [p[0] + gx, p[1] + gy], q];
}

// Desplaza en paralelo (o a la izquierda del sentido de avance) una ruta de puntos y la devuelve como sub-tramos
// [x1, y1, x2, y2]. En un quiebre, los dos sub-tramos se encuentran donde se cruzan sus paralelas (inglete).
function octiOffset(pts, o) {
  var n = pts.length - 1, segs = [], i;
  var off = [];
  for (i = 0; i < n; i++) {
    var dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], len = Math.sqrt(dx * dx + dy * dy) || 1;
    off.push([-dy / len * o, dx / len * o, dx / len, dy / len]);
  }
  var start = [pts[0][0] + off[0][0], pts[0][1] + off[0][1]];
  for (i = 0; i < n; i++) {
    var end;
    if (i === n - 1) end = [pts[n][0] + off[i][0], pts[n][1] + off[i][1]];
    else {
      // Cruce de la paralela i (start + t·d1) con la paralela i+1 (que pasa por pts[i+1] + off[i+1]).
      var d1 = [off[i][2], off[i][3]], d2 = [off[i + 1][2], off[i + 1][3]];
      var p2 = [pts[i + 1][0] + off[i + 1][0], pts[i + 1][1] + off[i + 1][1]];
      var den = d1[0] * d2[1] - d1[1] * d2[0];
      if (Math.abs(den) < 1e-9) end = p2;
      else {
        var t = ((p2[0] - start[0]) * d2[1] - (p2[1] - start[1]) * d2[0]) / den;
        end = [start[0] + d1[0] * t, start[1] + d1[1] * t];
      }
    }
    segs.push([start[0], start[1], end[0], end[1]]);
    start = end;
  }
  return segs;
}

// Cruces entre tramos de estaciones distintas (sin contar los que comparten una estación ni los paralelos de un mismo
// tramo): cada par de pares de estaciones se cuenta una vez. Es la medida de qué tan enredado está el mapa.
// Los quiebres salen de bends o, si layout es del trazo horizontal, de bendsH.
function mapRoutes(layout, lines) {
  var routes = [], seen = {}, i, j, a, b;
  for (i = 0; i < lines.length; i++) {
    var l = lines[i], bends = (layout.variant === 'h' ? l.bendsH : l.bends) || {};
    for (j = 1; j < l.stations.length; j++) {
      a = layout.byId[l.stations[j - 1]]; b = layout.byId[l.stations[j]];
      if (!a || !b) continue;
      var k = coreSegKey(a.id, b.id);
      if (seen[k]) continue;
      seen[k] = 1;
      var p = a.id < b.id ? a : b, q = a.id < b.id ? b : a;
      routes.push({ k: k, a: p.id, b: q.id, pts: octiRoute([p.x, p.y], [q.x, q.y], bends[k]) });
    }
  }
  return routes;
}

function mapCrossings(layout, lines) {
  var routes = mapRoutes(layout, lines), i, j;
  var cross = function (p1, p2, p3, p4) {
    var d = function (o, u, v) { return (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]); };
    return d(p1, p2, p3) * d(p1, p2, p4) < -1e-6 && d(p3, p4, p1) * d(p3, p4, p2) < -1e-6;
  };
  var out = [];
  for (i = 0; i < routes.length; i++) for (j = i + 1; j < routes.length; j++) {
    var r = routes[i], s2 = routes[j];
    if (r.a === s2.a || r.a === s2.b || r.b === s2.a || r.b === s2.b) continue;
    var hit = false;
    for (var x = 0; x < r.pts.length - 1 && !hit; x++) for (var y = 0; y < s2.pts.length - 1 && !hit; y++) {
      if (cross(r.pts[x], r.pts[x + 1], s2.pts[y], s2.pts[y + 1])) hit = true;
    }
    if (hit) out.push(r.k + ' x ' + s2.k);
  }
  return out;
}

// Tramos de estaciones distintas que corren uno encima del otro (en la misma recta, compartiendo más de 6 de largo):
// se verían como una sola vía. Los paralelos de un mismo tramo compartido no cuentan. Con maxShared, se perdonan los
// que salen juntos de una estación en común por un trecho de ese largo o menos (como en un metro, antes de separarse).
function mapOverlaps(layout, lines, maxShared) {
  var routes = mapRoutes(layout, lines), out = [], i, j, x, y, lim = maxShared || 0;
  for (i = 0; i < routes.length; i++) for (j = i + 1; j < routes.length; j++) {
    var r = routes[i], q = routes[j], hit = false, run = 0;
    var shared = r.a === q.a || r.a === q.b || r.b === q.a || r.b === q.b;
    for (x = 0; x < r.pts.length - 1 && !hit; x++) for (y = 0; y < q.pts.length - 1 && !hit; y++) {
      var a0 = r.pts[x], a1 = r.pts[x + 1], b0 = q.pts[y], b1 = q.pts[y + 1];
      var dx = a1[0] - a0[0], dy = a1[1] - a0[1], len = Math.sqrt(dx * dx + dy * dy);
      if (len < 1e-6) continue;
      var ux = dx / len, uy = dy / len;
      var ex = b1[0] - b0[0], ey = b1[1] - b0[1];
      if (Math.abs(ux * ey - uy * ex) > 1e-6 * (Math.abs(ex) + Math.abs(ey) + 1)) continue; // no son paralelos
      if (Math.abs(-uy * (b0[0] - a0[0]) + ux * (b0[1] - a0[1])) > 4) continue;            // paralelos, pero separados
      var t0 = ux * (b0[0] - a0[0]) + uy * (b0[1] - a0[1]), t1 = ux * (b1[0] - a0[0]) + uy * (b1[1] - a0[1]);
      var ov = Math.min(len, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1));
      if (ov > 6) { run += ov; if (!shared || run > lim) hit = true; }
    }
    if (hit) out.push(r.k + ' sobre ' + q.k);
  }
  return out;
}

// Dibujo del mapa (unidades del viewBox de 360 de ancho; a 390 px de pantalla 1 unidad ≈ 1 px).
// Etiquetas de 12 con interlineado 14. Una estación normal es un círculo de radio r; una compartida,
// una píldora con un punto por línea. Lado de la etiqueta: 'l', 'r' (por defecto), 't' (arriba) o 'b' (abajo).
var MAP_GEO = { width: 360, font: 12, lineH: 14, r: 7, dotGap: 8, pillH: 18, gap: 7, stroke: 7, wrapW: 120, badgeW: 26, badgeH: 16, widthH: 760 };

// Ancho estimado de un texto a 12 px, holgado: el mayor entre IBM Plex Sans e Inter en negrita (la estación actual va en negrita).
function mapTextW(t) {
  var w = 0;
  for (var i = 0; i < t.length; i++) {
    var ch = t.charAt(i);
    if (ch === ' ') w += 2.9;
    else if ('ijlíI'.indexOf(ch) !== -1) w += ch === 'I' ? 5.2 : 3.7;
    else if ('frt'.indexOf(ch) !== -1) w += 4.9;
    else if (ch === 'm' || ch === 'M' || ch === 'w' || ch === 'W') w += 11.2;
    else if (ch !== ch.toLowerCase()) w += 9.4;
    else w += 7.6;
  }
  return w;
}

// Nombre en 1 renglón o, si mide más de wrapW, en 2: se corta en el espacio que deja el renglón más largo más corto,
// sin empezar el segundo renglón con una palabra de 1 o 2 letras («Respuesta a / incidentes», no «Respuesta / a incidentes»).
function mapLabelLines(name) {
  if (mapTextW(name) <= MAP_GEO.wrapW) return [name];
  var best = -1, bestW = Infinity;
  for (var i = 0; i < name.length; i++) {
    if (name.charAt(i) !== ' ') continue;
    var next = name.slice(i + 1).split(' ')[0];
    if (next.length <= 2) continue;
    var w = Math.max(mapTextW(name.slice(0, i)), mapTextW(name.slice(i + 1)));
    if (w < bestW) { bestW = w; best = i; }
  }
  return best === -1 ? [name] : [name.slice(0, best), name.slice(best + 1)];
}

function mapMarkerW(n) { return n > 1 ? (n - 1) * MAP_GEO.dotGap + MAP_GEO.pillH : 2 * MAP_GEO.r; }

// Geometría completa: estaciones (en orden de línea, sin repetir), tramos de cada línea con su desplazamiento
// paralelo (segmentOffsets, perpendicular al tramo en el sentido de su clave) y caja estimada de cada etiqueta.
function mapLayout(lines, stations, variant) {
  var G = MAP_GEO, hz = variant === 'h', offs = segmentOffsets(lines), nodes = [], byId = {}, paths = {}, maxY = 0, i, j;
  for (i = 0; i < lines.length; i++) {
    var l = lines[i];
    for (j = 0; j < l.stations.length; j++) {
      var id = l.stations[j], c = (hz ? l.mapH : l.map)[id];
      if (!c || !stations[id]) continue;
      if (!byId[id]) {
        byId[id] = { id: id, x: c[0], y: c[1], side: c[2] || 'r', lines: [] };
        nodes.push(byId[id]);
      }
      byId[id].lines.push(l.id);
    }
  }
  for (i = 0; i < nodes.length; i++) {
    var nd = nodes[i], w = mapMarkerW(nd.lines.length), h = nd.lines.length > 1 ? G.pillH : 2 * G.r;
    nd.w = w; nd.h = h;
    var txt = mapLabelLines(stations[nd.id].name), tw = 0;
    for (j = 0; j < txt.length; j++) tw = Math.max(tw, mapTextW(txt[j]));
    var th = txt.length * G.lineH, side = nd.side, lab;
    if (side === 't' || side === 'b') {
      var ty0 = side === 't' ? nd.y - h / 2 - 4 - th : nd.y + h / 2 + 4;
      lab = { x: nd.x, anchor: 'middle', cy: ty0 + th / 2, box: { x0: nd.x - tw / 2, x1: nd.x + tw / 2, y0: ty0, y1: ty0 + th } };
    } else {
      var lx = side === 'l' ? nd.x - w / 2 - G.gap : nd.x + w / 2 + G.gap;
      lab = { x: lx, anchor: side === 'l' ? 'end' : 'start', cy: nd.y,
        box: { x0: side === 'l' ? lx - tw : lx, x1: side === 'l' ? lx : lx + tw, y0: nd.y - th / 2, y1: nd.y + th / 2 } };
    }
    lab.lines = txt;
    nd.label = lab;
    if (nd.y > maxY) maxY = nd.y;
  }
  for (i = 0; i < lines.length; i++) {
    var ln = lines[i], segs = [], bends = (hz ? ln.bendsH : ln.bends) || {};
    for (j = 1; j < ln.stations.length; j++) {
      var a = byId[ln.stations[j - 1]], b = byId[ln.stations[j]];
      if (!a || !b) continue;
      var k = coreSegKey(a.id, b.id), o = offs[ln.id][k] || 0;
      // El tramo se traza siempre de la estación de id menor a la mayor: así el quiebre y el lado del desplazamiento
      // son los mismos para todas las líneas que lo comparten, en cualquier sentido.
      var p = a.id < b.id ? a : b, q = a.id < b.id ? b : a;
      var sub = octiOffset(octiRoute([p.x, p.y], [q.x, q.y], bends[k]), o);
      if (p !== a) sub = sub.reverse().map(function (s) { return [s[2], s[3], s[0], s[1]]; });
      for (var t = 0; t < sub.length; t++) segs.push(sub[t]);
    }
    paths[ln.id] = segs;
  }
  // Insignia «L#» junto a la estación donde empieza cada línea: en line.badge [x, y] (centro) o, si no hay, 24 arriba.
  var badges = [];
  for (i = 0; i < lines.length; i++) {
    var bl = lines[i], first = byId[bl.stations[0]];
    if (!first) continue;
    var bc = (hz ? bl.badgeH : bl.badge) || [first.x, first.y - 24];
    badges.push({ line: bl.id, n: bl.n, x: bc[0], y: bc[1],
      box: { x0: bc[0] - G.badgeW / 2, x1: bc[0] + G.badgeW / 2, y0: bc[1] - G.badgeH / 2, y1: bc[1] + G.badgeH / 2 } });
    if (bc[1] > maxY) maxY = bc[1];
  }
  return { width: hz ? G.widthH : G.width, height: maxY + 40, nodes: nodes, byId: byId, paths: paths, badges: badges, variant: hz ? 'h' : 'v' };
}

// Trazo horizontal si la pantalla es más ancha que alta; si no, vertical.
function mapVariantFor(w, h) { return w > h ? 'h' : 'v'; }

// Caja de los tramos y las estaciones de una línea, agrandada en pad; null si la línea no existe.
function lineBox(layout, lineId, pad) {
  var segs = layout.paths[lineId];
  if (!segs) return null;
  var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, i;
  function add(ax, ay, bx, by) { x0 = Math.min(x0, ax); y0 = Math.min(y0, ay); x1 = Math.max(x1, bx); y1 = Math.max(y1, by); }
  for (i = 0; i < segs.length; i++) {
    add(Math.min(segs[i][0], segs[i][2]), Math.min(segs[i][1], segs[i][3]), Math.max(segs[i][0], segs[i][2]), Math.max(segs[i][1], segs[i][3]));
  }
  for (i = 0; i < layout.nodes.length; i++) {
    var n = layout.nodes[i];
    if (n.lines.indexOf(lineId) < 0) continue;
    add(n.x - n.w / 2, n.y - n.h / 2, n.x + n.w / 2, n.y + n.h / 2);
  }
  if (x0 === Infinity) return null;
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
}

// ¿El tramo (x1,y1)-(x2,y2) toca la caja (agrandada en pad)? Recorte de Liang-Barsky.
function coreSegHitsBox(s, b, pad) {
  var x0 = b.x0 - pad, x1 = b.x1 + pad, y0 = b.y0 - pad, y1 = b.y1 + pad;
  var dx = s[2] - s[0], dy = s[3] - s[1], t0 = 0, t1 = 1;
  var P = [-dx, dx, -dy, dy], Q = [s[0] - x0, x1 - s[0], s[1] - y0, y1 - s[1]];
  for (var i = 0; i < 4; i++) {
    if (P[i] === 0) { if (Q[i] < 0) return false; continue; }
    var t = Q[i] / P[i];
    if (P[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
    else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}
function coreBoxesHit(a, b, pad) { return a.x0 - pad < b.x1 && b.x0 - pad < a.x1 && a.y0 - pad < b.y1 && b.y0 - pad < a.y1; }
function coreMarkerBox(n) { return { x0: n.x - n.w / 2, x1: n.x + n.w / 2, y0: n.y - n.h / 2, y1: n.y + n.h / 2 }; }

// Problemas de legibilidad del mapa (lista vacía = limpio): estaciones más cerca de minDist, etiquetas que se enciman
// entre sí, con una estación o con un tramo, tramos que cruzan una estación ajena y cosas fuera del lienzo.
function mapIssues(layout, minDist) {
  var out = [], ns = layout.nodes, half = MAP_GEO.stroke / 2, i, j, k, lid, segs;
  var md = minDist || 0;
  for (i = 0; i < ns.length; i++) {
    var a = ns[i], lb = a.label.box, mb = coreMarkerBox(a);
    if (lb.x0 < 2 || lb.x1 > layout.width - 2 || lb.y0 < 2) out.push('etiqueta fuera: ' + a.id);
    if (mb.x0 < 2 || mb.x1 > layout.width - 2 || mb.y0 < 2) out.push('estación fuera: ' + a.id);
    for (j = 0; j < ns.length; j++) {
      if (i === j) continue;
      var b = ns[j];
      if (j > i && Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)) < md) out.push('estaciones juntas: ' + a.id + ' y ' + b.id);
      if (j > i && coreBoxesHit(lb, b.label.box, 2)) out.push('etiquetas encimadas: ' + a.id + ' y ' + b.id);
      if (coreBoxesHit(lb, coreMarkerBox(b), 2)) out.push('etiqueta sobre estación: ' + a.id + ' sobre ' + b.id);
    }
    for (lid in layout.paths) {
      segs = layout.paths[lid];
      for (k = 0; k < segs.length; k++) {
        if (coreSegHitsBox(segs[k], lb, half + 1)) { out.push('etiqueta sobre línea: ' + a.id + ' y ' + lid); break; }
      }
    }
  }
  // Insignias de línea: dentro del lienzo y sin tocar etiquetas, estaciones, tramos ni otras insignias.
  var bs = layout.badges || [];
  for (i = 0; i < bs.length; i++) {
    var bx = bs[i].box, bn = 'insignia L' + bs[i].n;
    if (bx.x0 < 2 || bx.x1 > layout.width - 2 || bx.y0 < 2) out.push(bn + ' fuera');
    for (j = 0; j < ns.length; j++) {
      if (coreBoxesHit(bx, ns[j].label.box, 2)) out.push(bn + ' sobre la etiqueta de ' + ns[j].id);
      if (coreBoxesHit(bx, coreMarkerBox(ns[j]), 2)) out.push(bn + ' sobre la estación ' + ns[j].id);
    }
    for (j = i + 1; j < bs.length; j++) if (coreBoxesHit(bx, bs[j].box, 2)) out.push(bn + ' sobre insignia L' + bs[j].n);
    for (lid in layout.paths) {
      segs = layout.paths[lid];
      for (k = 0; k < segs.length; k++) {
        if (coreSegHitsBox(segs[k], bx, half + 1)) { out.push(bn + ' sobre línea: ' + lid); break; }
      }
    }
  }
  // Un tramo no pasa por encima de una estación que no es la suya.
  for (lid in layout.paths) {
    segs = layout.paths[lid];
    for (k = 0; k < segs.length; k++) {
      for (i = 0; i < ns.length; i++) {
        var n = ns[i];
        if (Math.abs(segs[k][0] - n.x) < 8 && Math.abs(segs[k][1] - n.y) < 8) continue;
        if (Math.abs(segs[k][2] - n.x) < 8 && Math.abs(segs[k][3] - n.y) < 8) continue;
        if (coreSegHitsBox(segs[k], coreMarkerBox(n), half)) out.push('línea sobre estación: ' + lid + ' cruza ' + n.id);
      }
    }
  }
  return out;
}

// Líneas cuyas áreas coinciden con las del cuestionario, en el orden de LINEAS.
// `lines` es opcional: sin él usa la global LINEAS (js/data-lineas.js).
function lineasFor(topKeys, lines) {
  var ls = lines !== undefined ? lines : (typeof LINEAS !== 'undefined' ? LINEAS : []);
  var out = [];
  for (var i = 0; i < ls.length; i++) {
    var a = ls[i].areas || [];
    for (var j = 0; j < a.length; j++) if (topKeys.indexOf(a[j]) !== -1) { out.push(ls[i].id); break; }
  }
  return out;
}

// Línea sugerida para un área: entre las líneas cuyo `areas` incluye areaKey, gana la que la tiene más al frente;
// a igualdad, la de nivel 'Para empezar'; luego, la de menor n. Sin ninguna: null.
function lineForArea(areaKey, lines) {
  if (!Array.isArray(lines)) return null;
  var best = null, bestIdx = -1, bestStart = false;
  for (var i = 0; i < lines.length; i++) {
    var l = lines[i];
    if (!l || !Array.isArray(l.areas)) continue;
    var idx = l.areas.indexOf(areaKey);
    if (idx === -1) continue;
    var start = l.level === 'Para empezar';
    var wins = best === null ||
      idx < bestIdx ||
      (idx === bestIdx && start && !bestStart) ||
      (idx === bestIdx && start === bestStart && l.n < best.n);
    if (wins) { best = l; bestIdx = idx; bestStart = start; }
  }
  return best === null ? null : best.id;
}

// ranked: [{ key, pct }] ya ordenado (scoreAnswers). Primera área con línea; exact: si fue la primera del orden.
function suggestLine(ranked, lines) {
  if (Array.isArray(ranked)) {
    for (var i = 0; i < ranked.length; i++) {
      var id = ranked[i] ? lineForArea(ranked[i].key, lines) : null;
      if (id !== null) return { line: id, area: ranked[i].key, exact: i === 0 };
    }
  }
  return { line: null, area: null, exact: false };
}

// ---------- Reglas del informe ----------
// campo: 'nom' (en minúsculas, para frases; por omisión) o 'name' (el nombre del eje).
function rasgoName(rasgos, key, campo) {
  for (var i = 0; i < rasgos.length; i++) if (rasgos[i].key === key) return rasgos[i][campo || 'nom'];
  return key;
}

// (No se llama pctOf: ese nombre global ya es de pantallas-estudio.js y en el navegador lo pisaría.)
function traitPct(list, key) {
  for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i].pct;
  return 0;
}

// Mayor diferencia área − estudiante, solo si pasa de 25; a igualdad, el primero de `mine` (orden de RASGOS).
// skip: claves que no cuentan (traitHighlights deja fuera los dos rasgos en los que destacas).
function traitGap(mine, area, skip) {
  var best = null;
  for (var i = 0; i < mine.length; i++) {
    if (skip && skip.indexOf(mine[i].key) !== -1) continue;
    var d = traitPct(area, mine[i].key) - mine[i].pct;
    if (d > 25 && (best === null || d > best.diff)) best = { key: mine[i].key, diff: d };
  }
  return best;
}

// Los dos rasgos más altos del estudiante (a igualdad, el orden de RASGOS) y la brecha con el área, elegida entre los
// otros cuatro: así «destacas en X» y «el área suele usar más X» nunca nombran el mismo rasgo.
function traitHighlights(mine, areaProf) {
  var idx = [];
  for (var i = 0; i < mine.length; i++) idx.push(i);
  idx.sort(function (a, b) { return mine[b].pct - mine[a].pct || a - b; });
  var top = [mine[idx[0]].key, mine[idx[1]].key];
  return { top: top, gap: traitGap(mine, areaProf, top) };
}

function informeReading(ranked, mine, areaProf, areas, rasgos) {
  var out = ['Tus respuestas se parecen más a ' + areas[ranked[0].key].name + '.'];
  var h = traitHighlights(mine, areaProf);
  out.push('En rasgos, destacas en ' + rasgoName(rasgos, h.top[0]) + ' y ' + rasgoName(rasgos, h.top[1]) + '.');
  out.push(h.gap ? 'El área suele usar más ' + rasgoName(rasgos, h.gap.key) + '.' : 'Tu perfil de rasgos se parece al del área.');
  return out;
}

function stationStatus(state, station) {
  if (isVisited(state, station)) return 'Vista';
  return stationProgress(state, station) > 0 ? 'En progreso' : 'Sin empezar';
}

function referenceLine(state, ranked, lines) {
  var sug = suggestLine(ranked, lines);
  var goal = state && state.goal;
  var ok = false;
  if (goal && Array.isArray(lines)) for (var i = 0; i < lines.length; i++) if (lines[i].id === goal) ok = true;
  return { line: ok ? goal : sug.line, suggested: sug.line, fromGoal: ok, exact: sug.exact };
}

function informePlan(state, lineObj, ranked, areas, stations) {
  var a1 = areas[ranked[0].key], a2 = areas[ranked[1].key];
  var p1 = a1.projects || [], p2 = a2.projects || [];
  var pick = function (list, token, fallbackIdx, skip) {
    var i;
    for (i = 0; i < list.length; i++) if (list[i] !== skip && list[i].t.indexOf(token) !== -1) return list[i];
    if (list[fallbackIdx] && list[fallbackIdx] !== skip) return list[fallbackIdx];
    for (i = 0; i < list.length; i++) if (list[i] !== skip) return list[i];
    return null;
  };
  var pend = [];
  if (lineObj) {
    for (var i = 0; i < lineObj.stations.length; i++) {
      var st = stations[lineObj.stations[i]];
      if (st && stationStatus(state, st) !== 'Vista') pend.push(st);
    }
  }
  var d30 = [], d60 = [], d90 = [];
  var a = pick(p1, 'fin de semana', 0);
  if (a) d30.push('Proyecto: ' + a.n + ' (' + a.t + ').');
  for (var j = 0; j < pend.length && j < 2; j++) d30.push('Estación: ' + pend[j].name + '.');
  var b = pick(p1, '2 semanas', 1, a);
  if (b) d60.push('Proyecto: ' + b.n + ' (' + b.t + ').');
  d60.push('Haz esta pregunta a alguien del área: ' + a1.ask);
  if (lineObj) {
    if (pend.length > 2) for (var k = 2; k < pend.length; k++) d90.push('Estación: ' + pend[k].name + '.');
    else d90.push('Repasa las estaciones de la línea.');
  }
  if (p2[0]) d90.push('Proyecto: ' + p2[0].n + ' (' + p2[0].t + ').');
  return { d30: d30, d60: d60, d90: d90 };
}

function tutorQuestions(ranked, gap, refLine, areas, rasgos) {
  var n1 = areas[ranked[0].key].name, n2 = areas[ranked[1].key].name;
  var q = ['¿Qué materias o proyectos de la carrera me acercan a ' + n1 + '?',
    '¿Conoces a alguien en ' + n1 + ' o ' + n2 + ' con quien pueda platicar?'];
  // Tres preguntas como máximo (la sección 6 es lo primero que se recorta): la de la brecha si la hay, si no la de la línea.
  if (gap) q.push('Donde más me alejo del perfil del área es en ' + rasgoName(rasgos, gap.key) + ': ¿qué actividad me ayudaría con eso?');
  else if (refLine) q.push('¿Qué opinas de ' + refLine.title + ' como meta para los próximos meses?');
  else q.push('¿Qué te llamó la atención de este informe?');
  return q;
}

// Índices de las (hasta) 2 preguntas cuya opción elegida dio más puntos a areaKey, de mayor a menor;
// a igualdad, la más temprana. Las que dieron 0 no cuentan.
function whyAnswers(set, answers, areaKey) {
  var qs = set && Array.isArray(set.qs) ? set.qs : [];
  var found = [];
  if (!Array.isArray(answers)) return [];
  for (var i = 0; i < qs.length && i < answers.length; i++) {
    var opt = qs[i] && Array.isArray(qs[i].opts) ? qs[i].opts[answers[i]] : undefined;
    var pts = opt && opt.p ? opt.p[areaKey] : 0;
    if (typeof pts === 'number' && pts > 0) found.push({ i: i, pts: pts });
  }
  found.sort(function (a, b) { return b.pts - a.pts || a.i - b.i; });
  var out = [];
  for (var j = 0; j < found.length && j < 2; j++) out.push(found[j].i);
  return out;
}

// ¿q es un intento guardado ({ v: 3, t, answers }) que encaja con set?
function validQuiz(q, set) {
  if (!isPlainObj(q) || q.v !== 3) return false;
  if (typeof q.t !== 'number' || !isFinite(q.t)) return false;
  if (!set || !Array.isArray(set.qs) || !Array.isArray(q.answers)) return false;
  if (q.answers.length !== set.qs.length) return false;
  for (var i = 0; i < q.answers.length; i++) {
    var a = q.answers[i], opts = set.qs[i] && set.qs[i].opts;
    if (!Array.isArray(opts)) return false;
    if (typeof a !== 'number' || Math.floor(a) !== a || a < 0 || a >= opts.length) return false;
  }
  return true;
}

// Vista docente. El estado de cada alumno lo escribe su navegador: nada de él es confiable.
// Todo número se coerciona (no finito: 0), el XP de cada día se limita a 0…1000 y solo cuentan
// días con llave 'AAAA-MM-DD' real entre 2020-01-01 y mañana; la racha mira solo los últimos 400 días (hoy incluido).
var ADMIN_XP_DAY = 1000;
var ADMIN_STREAK_DAYS = 400; // tope deliberado: una racha de más de 400 días se muestra como 400

// Solo acepta primitivos: Number() sobre un arreglo anidado miles de veces desborda la pila (y lanzaría).
function adminNum(x) {
  var n = typeof x === 'number' ? x : typeof x === 'string' ? Number(x) : 0;
  return isFinite(n) ? n : 0;
}

// today: 'AAAA-MM-DD'. lines y stations: LINEAS y ESTACIONES (se reciben para poder probar sin globales).
// Devuelve { valid, goalId, pct, streak, xp, lastDay }; con estado inválido, valid false y lo demás null.
function adminRow(state, today, lines, stations) {
  var out = { valid: false, goalId: null, pct: null, streak: null, xp: null, lastDay: null };
  if (!validState(state)) return out;
  out.valid = true;
  var hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  var line = null, i, j, k;
  if (typeof state.goal === 'string') {
    for (i = 0; i < lines.length; i++) if (lines[i].id === state.goal) { line = lines[i]; break; }
  }
  if (line) {
    out.goalId = line.id;
    var items = {};
    for (i = 0; i < line.stations.length; i++) {
      var st = stations[line.stations[i]];
      if (!st || !hasOwn(stations, line.stations[i])) continue;
      var ids = itemIds(st);
      for (j = 0; j < ids.length; j++) {
        if (!hasOwn(state.items, ids[j]) || !isPlainObj(state.items[ids[j]])) continue;
        var b = Math.floor(adminNum(state.items[ids[j]].b));
        items[ids[j]] = { b: b < 0 ? 0 : b > 5 ? 5 : b, ok: state.items[ids[j]].ok === false ? false : undefined };
      }
    }
    var p = Math.round(100 * lineProgress({ v: 2, items: items, days: {} }, line, stations));
    out.pct = p < 0 ? 0 : p > 100 ? 100 : p;
  }

  var minDay = '2020-01-01', maxDay = addDays(today, 1), streakFrom = addDays(today, 1 - ADMIN_STREAK_DAYS);
  var recent = {}, xp = 0, last = null;
  var keys = Object.keys(state.days);
  for (k = 0; k < keys.length; k++) {
    var key = keys[k], d = state.days[key];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || key < minDay || key > maxDay || addDays(key, 0) !== key || !isPlainObj(d)) continue;
    var dxp = adminNum(d.xp);
    dxp = dxp < 0 ? 0 : dxp > ADMIN_XP_DAY ? ADMIN_XP_DAY : dxp;
    var done = d.done === true;
    xp += dxp;
    if ((done || dxp > 0) && (last === null || key > last)) last = key;
    if (key >= streakFrom) recent[key] = { xp: dxp, done: done };
  }
  out.xp = Math.round(xp);
  out.lastDay = last;
  out.streak = streakCurrent({ v: 2, items: {}, days: recent }, today);
  return out;
}

// Orden de la tabla docente: último día de estudio más reciente primero, sin día al final y, a igualdad, por correo.
// a y b: { email, row: { lastDay } }.
function adminCompare(a, b) {
  var da = a.row.lastDay, db = b.row.lastDay;
  if (da !== db) {
    if (da === null) return 1;
    if (db === null) return -1;
    return da < db ? 1 : -1;
  }
  return a.email < b.email ? -1 : a.email > b.email ? 1 : 0;
}

// Sellos del pasaporte. Tinta: estación visitada (sus seis ítems en caja >= 1). Oro: los seis en caja >= 4.
// El oro se deriva: un error posterior lo baja a tinta, pero la tinta no se pierde (un error deja el ítem en caja 1).
// Sello de línea: todas sus estaciones existentes tienen sello; una línea sin estaciones existentes nunca se sella.
var SITE_URL = 'https://mapa-de-areas.vercel.app';

function stampsOf(state, lines, stations) {
  var out = { stations: {}, lines: {} }, k, i, j;
  for (k in stations) {
    if (!Object.prototype.hasOwnProperty.call(stations, k)) continue;
    var ids = itemIds(stations[k]), low = 5;
    for (i = 0; i < ids.length; i++) { var b = boxOf(state, ids[i]); if (b < low) low = b; }
    if (low >= 4) out.stations[k] = 'gold';
    else if (low >= 1) out.stations[k] = 'ink';
  }
  for (i = 0; i < lines.length; i++) {
    var l = lines[i], n = 0, all = true;
    for (j = 0; j < l.stations.length; j++) {
      if (!Object.prototype.hasOwnProperty.call(stations, l.stations[j])) continue;
      n++;
      if (!out.stations[l.stations[j]]) all = false;
    }
    if (n > 0 && all) out.lines[l.id] = true;
  }
  return out;
}

// Sellos nuevos entre dos resultados de stampsOf: estaciones nuevas o que pasan de tinta a oro, luego líneas nuevas.
function newStamps(before, after) {
  var out = [], k;
  for (k in after.stations) {
    if (!Object.prototype.hasOwnProperty.call(after.stations, k)) continue;
    var a = after.stations[k], b = before.stations[k];
    if (!b || (b === 'ink' && a === 'gold')) out.push({ kind: 'station', id: k, level: a });
  }
  for (k in after.lines) {
    if (!Object.prototype.hasOwnProperty.call(after.lines, k)) continue;
    if (!before.lines[k]) out.push({ kind: 'line', id: k });
  }
  return out;
}

// Clases de color de las líneas que pasan por la estación, por n.
function stampRings(stationId, lines) {
  var hit = [], i;
  for (i = 0; i < lines.length; i++) {
    if (lines[i].stations.indexOf(stationId) !== -1) hit.push(lines[i]);
  }
  hit.sort(function (x, y) { return x.n - y.n; });
  return hit.map(function (l) { return l.color; });
}

// Orden del pasaporte: primero las estaciones de la línea meta (en su orden), luego el resto.
function passportOrder(goalLine, stations) {
  var out = [], seen = {}, i, k;
  if (goalLine) {
    for (i = 0; i < goalLine.stations.length; i++) {
      var id = goalLine.stations[i];
      if (Object.prototype.hasOwnProperty.call(stations, id) && !seen[id]) { seen[id] = true; out.push(id); }
    }
  }
  for (k in stations) {
    if (Object.prototype.hasOwnProperty.call(stations, k) && !seen[k]) { seen[k] = true; out.push(k); }
  }
  return out;
}

// ?ref=r-<área> | s-<estación> | l-<línea>. Solo el primer ref; el id debe existir. Nunca lanza.
function parseRef(search, areas, stations, lines) {
  try {
    var q = String(search || '');
    if (q.charAt(0) === '?') q = q.slice(1);
    var parts = q.split('&'), val = null, i;
    for (i = 0; i < parts.length; i++) {
      var eq = parts[i].indexOf('=');
      if (eq === -1 || parts[i].slice(0, eq) !== 'ref') continue;
      val = decodeURIComponent(parts[i].slice(eq + 1));
      break;
    }
    if (val === null) return null;
    var m = /^(r|s|l)-([a-z0-9-]{1,40})$/.exec(val);
    if (!m) return null;
    var kind = m[1], id = m[2], has = Object.prototype.hasOwnProperty;
    if (kind === 'r') {
      if (!areas || !has.call(areas, id) || lineForArea(id, lines) === null) return null;
    } else if (kind === 's') {
      if (!stations || !has.call(stations, id)) return null;
    } else {
      var found = false;
      for (i = 0; i < lines.length; i++) if (lines[i].id === id) found = true;
      if (!found) return null;
    }
    return { kind: kind, id: id };
  } catch (e) {
    return null;
  }
}

function refHeadline(ref, areas, stations, lines) {
  if (ref.kind === 'r') return 'Alguien salió ' + areas[ref.id].name + '. ¿Y tú?';
  if (ref.kind === 's') return 'Alguien selló ' + stations[ref.id].name + '. ¿Y tú?';
  for (var i = 0; i < lines.length; i++) {
    if (lines[i].id === ref.id) {
      var t = lines[i].title;
      return 'Alguien completó la L' + lines[i].n + ' · ' + t + (/\.$/.test(t) ? '' : '.') + ' ¿Y tú?';
    }
  }
  return '';
}

function shareUrl(ref) {
  return SITE_URL + '/' + ref.kind + '/' + ref.id;
}

if (typeof module !== 'undefined') module.exports = {
  SITE_URL: SITE_URL, stampsOf: stampsOf, newStamps: newStamps, stampRings: stampRings, passportOrder: passportOrder,
  parseRef: parseRef, refHeadline: refHeadline, shareUrl: shareUrl,
  traitHighlights: traitHighlights, rasgoName: rasgoName,
  adminRow: adminRow, adminCompare: adminCompare,
  BOX_DAYS: BOX_DAYS, BOX_WEIGHT: BOX_WEIGHT, todayYmd: todayYmd, addDays: addDays,
  emptyState: emptyState, validState: validState, itemIds: itemIds, getQuestion: getQuestion,
  reviewItem: reviewItem, stationProgress: stationProgress, isVisited: isVisited,
  lineProgress: lineProgress, currentStation: currentStation, trainStop: trainStop,
  buildSession: buildSession, enqueueRepeat: enqueueRepeat, describeSession: describeSession,
  nextDue: nextDue,
  XP: XP, recordAnswer: recordAnswer, finishSession: finishSession, setGoal: setGoal,
  totalXp: totalXp, level: level, weekKey: weekKey, streak: streak, streakCurrent: streakCurrent, mergeState: mergeState,
  applyShortcut: applyShortcut, sessionTail: sessionTail,
  segmentOffsets: segmentOffsets, lineasFor: lineasFor,
  lineForArea: lineForArea, suggestLine: suggestLine,
  traitGap: traitGap, informeReading: informeReading, stationStatus: stationStatus, referenceLine: referenceLine, informePlan: informePlan, tutorQuestions: tutorQuestions, whyAnswers: whyAnswers, validQuiz: validQuiz,
  MAP_GEO: MAP_GEO, mapTextW: mapTextW, coreSegHitsBox: coreSegHitsBox, mapLabelLines: mapLabelLines, mapMarkerW: mapMarkerW, mapLayout: mapLayout, mapVariantFor: mapVariantFor, lineBox: lineBox, mapIssues: mapIssues, octiRoute: octiRoute, octiOffset: octiOffset, mapCrossings: mapCrossings, mapOverlaps: mapOverlaps
};
