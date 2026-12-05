// Pruebas de las reglas puras del hub (js/core.js).
// Correr con: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  reviewItem, stationProgress, lineProgress, isVisited, itemIds,
  currentStation, trainStop, getQuestion, validState, emptyState,
  buildSession, enqueueRepeat, describeSession, nextDue,
  recordAnswer, finishSession, setGoal, totalXp, level, weekKey, streak, mergeState,
  applyShortcut, sessionTail, segmentOffsets, lineasFor,
  mapLabelLines, mapMarkerW, mapLayout, mapVariantFor, lineBox, mapIssues, octiRoute, octiOffset, mapCrossings, mapOverlaps, MAP_GEO, mapTextW, adminRow, adminCompare, streakCurrent,
  SITE_URL, stampsOf, newStamps, stampRings, passportOrder, parseRef, refHeadline, shareUrl
} = require('../js/core.js');
const { LINEAS } = require('../js/data-lineas.js');
const { ESTACIONES } = require('../js/data-estaciones.js');

function q(tag) { return { q: 'P ' + tag, opts: ['a', 'b', 'c', 'd'], ok: 0, why: 'Porque ' + tag }; }
function station(id) {
  return {
    id, name: id, plain: '', why: '',
    steps: [0, 1, 2, 3].map(n => ({ idea: 'idea ' + n, q: q(id + n) })),
    extra: [q(id + '4'), q(id + '5')],
    task: '', res: []
  };
}
const A = station('a');
const B = station('b');
const L = { id: 'l', stations: ['a', 'b'] };
const S = { a: A, b: B };
// Estado con ítems dados como { id: [caja, due] }.
function stWith(m) {
  const items = {};
  for (const id of Object.keys(m)) items[id] = { b: m[id][0], due: m[id][1], t: 0 };
  return { ...emptyState(), items };
}
// Todos los ítems de A y B con la misma caja y fecha.
function allItems(v) {
  const m = {};
  for (const st of [A, B]) for (const id of itemIds(st)) m[id] = [v.b, v.due];
  return m;
}
const REAL = { sql: { name: 'SQL' }, git: { name: 'Git' }, datos: { name: 'Datos' } };
const rev = { kind: 'review', item: 'sql.0', station: 'sql' };
const newSql = { kind: 'new', item: 'sql.1', station: 'sql' };
const newGit = { kind: 'new', item: 'git.1', station: 'git' };
const newDatos = { kind: 'new', item: 'datos.1', station: 'datos' };

test('reviewItem: acierto sube de caja y programa', () => {
  assert.deepEqual({ ...reviewItem(undefined, true, '2026-11-10', 1) }, { b: 1, due: '2026-11-11', t: 1 });
  assert.deepEqual({ ...reviewItem({ b: 2, due: 'x', t: 0 }, true, '2026-11-10', 2) }, { b: 3, due: '2026-11-17', t: 2 });
  assert.equal(reviewItem({ b: 5 }, true, '2026-11-10', 3).b, 5);
  assert.equal(reviewItem({ b: 5 }, true, '2026-11-10', 3).due, '2026-12-15');
});
test('reviewItem: error baja a la caja 1 y vuelve mañana', () => {
  assert.deepEqual({ ...reviewItem({ b: 4 }, false, '2026-12-31', 9) }, { b: 1, due: '2027-01-01', t: 9 });
  assert.deepEqual({ ...reviewItem(undefined, false, '2026-12-31', 9) }, { b: 1, due: '2027-01-01', t: 9, ok: false });
});
test('avance de estación y de línea con pesos por caja', () => {
  const s = { ...emptyState(), items: { 'a.0': { b: 1 }, 'a.1': { b: 5 } } };
  assert.equal(stationProgress(s, A), (0.4 + 1) / 6);
  assert.equal(lineProgress(s, L, { a: A, b: B }), ((0.4 + 1) / 6) / 2);
});
test('visitada: los 6 ítems en caja 1 o más', () => {
  const items = Object.fromEntries(itemIds(A).map(id => [id, { b: 1 }]));
  assert.equal(isVisited({ ...emptyState(), items }, A), true);
  delete items['a.5'];
  assert.equal(isVisited({ ...emptyState(), items }, A), false);
});
test('estación compartida cuenta en las dos líneas', () => {
  const items = Object.fromEntries(itemIds(A).map(id => [id, { b: 5 }]));
  const st = { ...emptyState(), items }, S = { a: A, b: B };
  assert.equal(lineProgress(st, { stations: ['a', 'b'] }, S), 0.5);
  assert.equal(lineProgress(st, { stations: ['a'] }, S), 1);
});
test('currentStation salta estaciones con todos los pasos vistos y las desconocidas', () => {
  const items = { 'a.0': { b: 1 }, 'a.1': { b: 1 }, 'a.2': { b: 1 }, 'a.3': { b: 1 } };
  assert.equal(currentStation({ ...emptyState(), items }, { stations: ['zzz', 'a', 'b'] }, { a: A, b: B }), 'b');
});
test('ítems desconocidos no cambian el avance', () => {
  const s = { ...emptyState(), items: { 'zzz.0': { b: 5 } } };
  assert.equal(stationProgress(s, A), 0);
});
test('getQuestion y validState', () => {
  assert.equal(getQuestion({ a: A }, 'a.4'), A.extra[0]);
  assert.equal(getQuestion({ a: A }, 'a.9'), null);
  assert.equal(validState(emptyState()), true);
  assert.equal(validState({ v: 3, items: {}, days: {} }), false);
});
test('itemIds, getQuestion de pasos y validState estricto', () => {
  assert.deepEqual(itemIds(A), ['a.0', 'a.1', 'a.2', 'a.3', 'a.4', 'a.5']);
  assert.equal(getQuestion({ a: A }, 'a.2'), A.steps[2].q);
  assert.equal(getQuestion({ a: A }, 'zzz.0'), null);
  assert.equal(validState({ v: 2, items: [], days: {} }), false);
  assert.equal(validState(null), false);
});
test('currentStation devuelve null si todo está visto; no muta argumentos', () => {
  const items = {};
  [A, B].forEach(s => [0, 1, 2, 3].forEach(n => { items[s.id + '.' + n] = { b: 2 }; }));
  const st = { ...emptyState(), items };
  const copy = JSON.stringify(st);
  assert.equal(currentStation(st, L, { a: A, b: B }), null);
  const prev = { b: 1, due: 'x', t: 0 };
  reviewItem(prev, true, '2026-11-10', 5);
  assert.deepEqual(prev, { b: 1, due: 'x', t: 0 });
  assert.equal(JSON.stringify(st), copy);
});

test('trainStop: parada en la estación actual, con su nombre en el cartel', () => {
  const line = { id: 'x', n: 3, stations: ['a', 'b', 'c', 'd'] };
  assert.deepEqual(trainStop(line, 'c', { c: { name: 'Ce' } }), { stopIdx: 2, done: false, label: 'L3 · próxima: Ce' });
});
test('trainStop: sin estación actual, la línea está completa y el tren para en la última', () => {
  const line = { id: 'x', n: 3, stations: ['a', 'b', 'c', 'd'] };
  assert.deepEqual(trainStop(line, null, {}), { stopIdx: 3, done: true, label: 'L3 · línea completa' });
});
test('trainStop con datos reales: L1 (edar-dev-jr) con SQL como actual', () => {
  const line = LINEAS.find(l => l.id === 'edar-dev-jr');
  const r = trainStop(line, 'sql', ESTACIONES);
  assert.equal(r.label, 'L1 · próxima: SQL');
  assert.equal(r.stopIdx, line.stations.indexOf('sql'));
  assert.equal(r.done, false);
});

test('primera sesión: 5 pasos nuevos de la primera estación de la meta', () => {
  const c = buildSession(emptyState(), '2026-11-10', [L], S);
  assert.deepEqual(c.map(x => x.item), ['a.0', 'a.1', 'a.2', 'a.3', 'b.0']);
  assert.ok(c.every(x => x.kind === 'new'));
});
test('mezcla: hasta 3 repasos vencidos, del más atrasado al menos', () => {
  const st = stWith({ 'b.0': [1, '2026-11-09'], 'b.1': [1, '2026-11-01'], 'b.2': [1, '2026-11-10'], 'b.3': [1, '2026-11-05'], 'a.0': [2, '2026-11-20'] });
  const c = buildSession(st, '2026-11-10', [L], S);
  assert.deepEqual(c.slice(0, 3).map(x => x.item), ['b.1', 'b.3', 'b.0']);
  assert.deepEqual(c.slice(3).map(x => x.kind), ['new', 'new']);
});
test('sin pasos nuevos se completa con más repasos; luego extras', () => {
  const m = allItems({ b: 2, due: '2026-12-01' });
  delete m['a.4']; delete m['a.5']; delete m['b.4']; delete m['b.5'];
  m['a.0'] = [2, '2026-11-01'];
  m['a.1'] = [2, '2026-11-05'];
  const c = buildSession(stWith(m), '2026-11-10', [L], S);
  assert.deepEqual(c.map(x => x.item), ['a.0', 'a.1', 'a.4', 'a.5', 'b.4']);
  assert.deepEqual(c.map(x => x.kind), ['review', 'review', 'extra', 'extra', 'extra']);
  assert.equal(c[2].station, 'a');
  // con pocos pasos nuevos y muchos repasos, el resto de D completa
  const m2 = { 'a.0': [1, '2026-11-01'], 'a.1': [1, '2026-11-02'], 'a.2': [1, '2026-11-03'], 'a.3': [1, '2026-11-04'], 'b.0': [1, '2026-11-05'], 'b.1': [1, '2026-11-06'] };
  for (const id of ['a.4', 'a.5', 'b.2', 'b.3', 'b.4', 'b.5']) m2[id] = [1, '2026-12-01'];
  assert.deepEqual(buildSession(stWith(m2), '2026-11-10', [L], S).map(x => x.item), ['a.0', 'a.1', 'a.2', 'a.3', 'b.0']);
});
test('todo al día: [] y nextDue da la fecha más cercana', () => {
  const st = stWith(allItems({ b: 5, due: '2026-12-01' }));
  assert.deepEqual(buildSession(st, '2026-11-10', [L], S), []);
  assert.equal(nextDue(st, '2026-11-10'), '2026-12-01');
  assert.equal(nextDue(emptyState(), '2026-11-10'), null);
});
test('ahead adelanta repasos no vencidos; sin ítems vistos sigue en []', () => {
  const st = stWith(allItems({ b: 5, due: '2026-12-01' }));
  assert.equal(buildSession(st, '2026-11-10', [L], S, { ahead: true }).length, 5);
  assert.deepEqual(buildSession(stWith({}), '2026-11-10', [], S, { ahead: true }), []);
});
test('meta: usa la línea de state.goal; sin duplicados ni estaciones desconocidas', () => {
  const L2 = { id: 'l2', stations: ['zzz', 'b', 'a'] };
  const st = { ...emptyState(), goal: 'l2' };
  assert.deepEqual(buildSession(st, '2026-11-10', [L, L2], S).map(x => x.item), ['b.0', 'b.1', 'b.2', 'b.3', 'a.0']);
  const st2 = { ...emptyState(), goal: 'nada' };
  assert.equal(buildSession(st2, '2026-11-10', [L, L2], S)[0].item, 'a.0');
  assert.deepEqual(buildSession(stWith({ 'zzz.0': [1, '2026-01-01'] }), '2026-11-10', [], S), []);
});
test('enqueueRepeat solo repite errores y una vez', () => {
  const c = { kind: 'new', item: 'a.0', station: 'a' };
  assert.equal(enqueueRepeat([c], c, true).length, 1);
  const q = enqueueRepeat([c], c, false);
  assert.deepEqual(q[1], { ...c, repeat: true });
  assert.equal(enqueueRepeat(q, q[1], false).length, 2);
});
test('describeSession', () => {
  assert.equal(describeSession([rev, rev, rev, newSql, newSql], REAL), '5 min · 3 repasos · 2 pasos nuevos de SQL');
  assert.equal(describeSession([newGit, newGit, newGit, newGit, newDatos], REAL), '5 min · 5 pasos nuevos de Git y más');
  assert.equal(describeSession([rev], REAL), '1 min · 1 repaso');
  assert.equal(describeSession([], REAL), '');
});

function daysDone(list) {
  const days = {};
  for (const d of list) days[d] = { xp: 20, done: true };
  return { ...emptyState(), days };
}

test('recordAnswer suma XP y mueve la caja; la repetición solo suma XP', () => {
  let s = recordAnswer(emptyState(), 'a.0', true, '2026-11-10', 1);
  assert.equal(s.items['a.0'].b, 1); assert.equal(s.days['2026-11-10'].xp, 10);
  s = recordAnswer(s, 'a.0', false, '2026-11-10', 2, { repeat: true });
  assert.equal(s.items['a.0'].b, 1); assert.equal(s.days['2026-11-10'].xp, 12);
});
test('finishSession marca el día y suma 20', () => {
  const s = finishSession(emptyState(), '2026-11-10');
  assert.deepEqual({ ...s.days['2026-11-10'] }, { xp: 20, done: true });
});
test('setGoal, totalXp, level y weekKey', () => {
  const s = setGoal(emptyState(), 'l', 7);
  assert.equal(s.goal, 'l'); assert.equal(s.goalT, 7);
  assert.equal(totalXp({ ...emptyState(), days: { x: { xp: 30, done: true }, y: { xp: 12, done: false } } }), 42);
  assert.equal(level(0), 1); assert.equal(level(199), 1); assert.equal(level(200), 2);
  assert.equal(weekKey('2026-11-10'), '2026-11-09');
  assert.equal(weekKey('2026-11-08'), '2026-11-02');
  assert.equal(weekKey('2026-11-09'), '2026-11-09');
});
test('racha: hoy pendiente no la rompe', () => {
  assert.equal(streak(daysDone(['2026-11-08', '2026-11-09']), '2026-11-10').current, 2);
});
test('racha: un día faltante por semana se tolera, dos no', () => {
  // semana del lunes 2: cumplidos lun 2, mar 3, jue 5 y vie 6; falta mié 4 → 4
  assert.equal(streak(daysDone(['2026-11-02', '2026-11-03', '2026-11-05', '2026-11-06']), '2026-11-06').current, 4);
  assert.equal(streak(daysDone(['2026-11-02', '2026-11-05', '2026-11-06']), '2026-11-06').current, 2);
});
test('racha: el descanso es por semana de lunes a domingo', () => {
  // dom 8 falta (semana del 2) y lun 9 falta (semana del 9): sigue
  assert.equal(streak(daysDone(['2026-11-06', '2026-11-07', '2026-11-10']), '2026-11-10').current, 3);
});
test('racha: sin días cumplidos es 0', () => {
  assert.deepEqual({ ...streak(emptyState(), '2026-11-10') }, { current: 0, best: 0, rest: [] });
});
test('best toma la racha más larga del historial', () => {
  // 5 días (1 a 5), hueco de 3 (6 a 8, misma semana), 2 días (9 y 10) → best 5, current 2
  const s = daysDone(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-09', '2026-11-10']);
  const r = streak(s, '2026-11-10');
  assert.equal(r.best, 5); assert.equal(r.current, 2);
});
test('mergeState: ítem más reciente, XP máximo, done si cualquiera, meta más reciente, desconocidos se conservan', () => {
  const a = { ...emptyState(), goal: 'x', goalT: 5, items: { 'a.0': { b: 1, due: 'd', t: 10 }, 'zzz.0': { b: 2, due: 'd', t: 1 } }, days: { '2026-11-10': { xp: 30, done: false } } };
  const b = { ...emptyState(), goal: 'y', goalT: 9, items: { 'a.0': { b: 3, due: 'e', t: 20 } }, days: { '2026-11-10': { xp: 12, done: true } } };
  const m = mergeState(a, b);
  assert.equal(m.items['a.0'].b, 3); assert.ok(m.items['zzz.0']);
  assert.deepEqual({ ...m.days['2026-11-10'] }, { xp: 30, done: true });
  assert.equal(m.goal, 'y');
});
test('mergeState: estado inválido se ignora', () => {
  const a = { ...emptyState(), goal: 'x', goalT: 5 };
  assert.equal(mergeState(a, { v: 9 }).goal, 'x');
  assert.equal(mergeState(null, a).goal, 'x');
  assert.deepEqual(mergeState(null, null), emptyState());
});
test('atajo: dos aciertos llevan los 6 ítems a la caja 3 con repaso en 7 días', () => {
  const r = applyShortcut(emptyState(), A, [A.extra[0].ok, A.extra[1].ok], '2026-11-10', 1);
  assert.equal(r.passed, true);
  assert.ok(itemIds(A).every(id => r.state.items[id].b === 3 && r.state.items[id].due === '2026-11-17'));
});
test('atajo: un error estudia normal y cuenta esas dos respuestas', () => {
  const r = applyShortcut(emptyState(), A, [A.extra[0].ok, (A.extra[1].ok + 1) % 4], '2026-11-10', 1);
  assert.equal(r.passed, false);
  assert.equal(r.state.items['a.4'].b, 1); assert.equal(r.state.items['a.5'].b, 1); assert.equal(r.state.items['a.0'], undefined);
});
test('sessionTail: racha y repasos de mañana', () => {
  const items = {};
  for (const id of itemIds(A)) items[id] = { b: 1, due: '2026-11-11', t: 0 };
  items['a.4'].due = '2026-11-12'; items['a.5'].due = '2026-11-12';
  items['zzz.0'] = { b: 1, due: '2026-11-11', t: 0 };
  items['b.0'] = { b: 0, due: '2026-11-11', t: 0 };
  const s = { ...emptyState(), items, days: { '2026-11-10': { xp: 30, done: true } } };
  assert.deepEqual({ ...sessionTail(s, S, '2026-11-10') }, { streak: 1, dueTomorrow: 4 });
  assert.deepEqual({ ...sessionTail(emptyState(), S, '2026-11-10') }, { streak: 0, dueTomorrow: 0 });
});
test('las funciones no mutan sus argumentos', () => {
  const s = emptyState(); const frozen = JSON.stringify(s);
  recordAnswer(s, 'a.0', true, '2026-11-10', 1); finishSession(s, '2026-11-10');
  assert.equal(JSON.stringify(s), frozen);
});

test('segmentOffsets separa tramos compartidos', () => {
  const o = segmentOffsets([{ id: 'p', stations: ['a', 'b', 'c'] }, { id: 'q', stations: ['x', 'a', 'b'] }]);
  assert.equal(o.p['a|b'], -3.5); assert.equal(o.q['a|b'], 3.5); assert.equal(o.p['b|c'], 0);
  assert.equal(o.q['a|x'], 0);
});
test('segmentOffsets: tres líneas en el mismo tramo, en cualquier sentido', () => {
  const o = segmentOffsets([{ id: 'p', stations: ['a', 'b'] }, { id: 'q', stations: ['b', 'a'] }, { id: 'r', stations: ['c', 'a', 'b'] }]);
  assert.deepEqual([o.p['a|b'], o.q['a|b'], o.r['a|b']], [-7, 0, 7]);
});
test('lineasFor', () => {
  const { LINEAS } = require('../js/data-lineas.js');
  // L1 a L4: solo SatoriTech tiene infraestructura (las líneas de la Tarea 6 también pueden tenerla)
  assert.deepEqual([...lineasFor(['inf'], LINEAS.slice(0, 4))], ['satori-cloud-jr']);
  assert.deepEqual([...lineasFor(['web', 'dat'], LINEAS.slice(0, 4))], ['edar-dev-jr', 'sears-datos-jr', 'mvs-tester-jr']);
  assert.deepEqual([...lineasFor(['rsk'], LINEAS.slice(0, 4))], []);
});
test('lineasFor usa la global LINEAS si no recibe líneas', () => {
  globalThis.LINEAS = [{ id: 'u', areas: ['ml'] }, { id: 'w', areas: ['dat', 'ml'] }];
  try { assert.deepEqual([...lineasFor(['ml'])], ['u', 'w']); } finally { delete globalThis.LINEAS; }
});

const ST = { a: { name: 'Aa' }, b: { name: 'Bb' }, c: { name: 'Cc' }, d: { name: 'Dd' } };

test('mapLabelLines: corta en 2 renglones solo los nombres largos, donde el renglón más largo queda más corto', () => {
  assert.deepEqual(mapLabelLines('SQL'), ['SQL']);
  assert.deepEqual(mapLabelLines('LLM y embeddings'), ['LLM y embeddings']);
  assert.deepEqual(mapLabelLines('Pruebas automáticas'), ['Pruebas', 'automáticas']);
  assert.deepEqual(mapLabelLines('Amenazas y vulnerabilidades'), ['Amenazas y', 'vulnerabilidades']);
  assert.deepEqual(mapLabelLines('Respuesta a incidentes'), ['Respuesta a', 'incidentes']);
});

test('mapTextW: las mayúsculas y la m pesan más que la i', () => {
  assert.ok(mapTextW('SQL') > mapTextW('sql'));
  assert.ok(mapTextW('mm') > mapTextW('ii'));
  assert.equal(mapTextW(''), 0);
});

test('mapLayout: etiqueta arriba o abajo, centrada en la estación', () => {
  const L = mapLayout([{ id: 'p', stations: ['a', 'b'], map: { a: [100, 100, 't'], b: [200, 100, 'b'] } }], ST);
  const a = L.byId.a.label, b = L.byId.b.label;
  assert.equal(a.anchor, 'middle');
  assert.ok(a.box.y1 <= 100 - MAP_GEO.r && Math.abs((a.box.x0 + a.box.x1) / 2 - 100) < 0.01);
  assert.ok(b.box.y0 >= 100 + MAP_GEO.r);
});

test('mapMarkerW: círculo para una línea, píldora que crece con cada línea', () => {
  assert.equal(mapMarkerW(1), 2 * MAP_GEO.r);
  assert.ok(mapMarkerW(2) > mapMarkerW(1));
  assert.equal(mapMarkerW(5) - mapMarkerW(4), MAP_GEO.dotGap);
});

test('mapLayout: estaciones sin repetir, alto = y mayor + 40 y tramos compartidos desplazados en paralelo', () => {
  const lines = [
    { id: 'p', stations: ['a', 'b'], map: { a: [100, 20], b: [100, 120, 'l'] } },
    { id: 'q', stations: ['b', 'a', 'c'], map: { b: [100, 120, 'l'], a: [100, 20], c: [200, 20] } }
  ];
  const L = mapLayout(lines, ST);
  assert.deepEqual(L.nodes.map((n) => n.id), ['a', 'b', 'c']);
  assert.deepEqual(L.byId.a.lines, ['p', 'q']);
  assert.equal(L.height, 160);
  // Tramo vertical a-b: p a un lado (x = 103.5) y q al otro (x = 96.5), aunque q lo recorra al revés.
  assert.deepEqual(L.paths.p[0].map((v) => +v.toFixed(2)), [103.5, 20, 103.5, 120]);
  assert.deepEqual(L.paths.q[0].map((v) => +v.toFixed(2)), [96.5, 120, 96.5, 20]);
  assert.deepEqual(L.paths.q[1], [100, 20, 200, 20]);
  // Etiqueta a la izquierda: termina antes de la píldora.
  assert.equal(L.byId.b.label.anchor, 'end');
  assert.ok(L.byId.b.label.box.x1 <= 100 - mapMarkerW(2) / 2);
  assert.equal(L.byId.c.label.anchor, 'start');
});

const octi = (s) => { const dx = Math.abs(s[2] - s[0]), dy = Math.abs(s[3] - s[1]); return dx < 0.01 || dy < 0.01 || Math.abs(dx - dy) < 0.01; };

test('octiRoute: tramos rectos o a 45° quedan igual; los demás se parten en diagonal y recto', () => {
  assert.deepEqual(octiRoute([0, 0], [0, 50]), [[0, 0], [0, 50]]);
  assert.deepEqual(octiRoute([0, 0], [40, 0]), [[0, 0], [40, 0]]);
  assert.deepEqual(octiRoute([0, 0], [-30, 30]), [[0, 0], [-30, 30]]);
  // 'd' (por defecto): primero la diagonal desde p; 's': primero el recto y la diagonal llega a q.
  assert.deepEqual(octiRoute([0, 0], [20, 60]), [[0, 0], [20, 20], [20, 60]]);
  assert.deepEqual(octiRoute([0, 0], [20, 60], 's'), [[0, 0], [0, 40], [20, 60]]);
  assert.deepEqual(octiRoute([100, 100], [20, 70], 'd'), [[100, 100], [70, 70], [20, 70]]);
});

test('octiOffset: las paralelas de un quiebre se juntan en el inglete y siguen siendo octilineales', () => {
  const segs = octiOffset(octiRoute([0, 0], [20, 60]), 3.5);
  assert.equal(segs.length, 2);
  assert.ok(segs.every(octi), JSON.stringify(segs));
  assert.deepEqual(segs[0].slice(2), segs[1].slice(0, 2), 'sin hueco en el quiebre');
  // Recto: igual que el desplazamiento de siempre.
  assert.deepEqual(octiOffset([[100, 20], [100, 120]], 3.5).map((s) => s.map((v) => +v.toFixed(2))), [[96.5, 20, 96.5, 120]]);
});

test('mapLayout: con quiebres, todos los sub-tramos son octilineales y un tramo compartido usa el mismo quiebre', () => {
  const lines = [
    { id: 'p', stations: ['a', 'b'], map: { a: [40, 40], b: [80, 160] } },
    { id: 'q', stations: ['b', 'a'], map: { b: [80, 160], a: [40, 40] } },
    { id: 'r', stations: ['a', 'c'], map: { a: [40, 40], c: [200, 80] }, bends: { 'a|c': 's' } }
  ];
  const L = mapLayout(lines, ST);
  for (const id of ['p', 'q', 'r']) assert.ok(L.paths[id].every(octi), id);
  assert.equal(L.paths.p.length, 2);
  // q recorre el mismo tramo al revés: su quiebre está en el mismo lugar (a la otra mano por el desplazamiento).
  const bend = (segs) => segs[0].slice(2).map((v) => Math.round(v));
  assert.ok(Math.hypot(bend(L.paths.p)[0] - bend(L.paths.q)[0], bend(L.paths.p)[1] - bend(L.paths.q)[1]) < 10);
  // r con 's': sale de a en recto (horizontal) y llega a c en diagonal.
  assert.equal(L.paths.r[0][1], L.paths.r[0][3]);
});

test('mapOverlaps encuentra tramos distintos sobre la misma recta, no los paralelos separados', () => {
  const ST4 = { a: { name: 'A' }, b: { name: 'B' }, c: { name: 'C' }, d: { name: 'D' } };
  const sep = [{ id: 'p', stations: ['a', 'b'], map: { a: [40, 40], b: [40, 200] } }, { id: 'q', stations: ['c', 'd'], map: { c: [90, 40], d: [90, 200] } }];
  assert.deepEqual(mapOverlaps(mapLayout(sep, ST4), sep), []);
  const col = [{ id: 'p', stations: ['a', 'b'], map: { a: [40, 40], b: [40, 200] } }, { id: 'q', stations: ['c', 'd'], map: { c: [40, 100], d: [40, 300] } }];
  assert.deepEqual(mapOverlaps(mapLayout(col, ST4), col), ['a|b sobre c|d']);
  // Dos tramos que salen de la misma estación en la misma dirección también cuentan.
  const sal = [{ id: 'p', stations: ['a', 'b'], map: { a: [40, 40], b: [40, 200] } }, { id: 'q', stations: ['a', 'c'], map: { a: [40, 40], c: [100, 200] }, bends: { 'a|c': 's' } }];
  assert.deepEqual(mapOverlaps(mapLayout(sal, ST4), sal), ['a|b sobre a|c']);
  // … salvo que el trecho junto sea corto y se pida perdonarlo (aquí corren juntos 100).
  assert.deepEqual(mapOverlaps(mapLayout(sal, ST4), sal, 110), []);
  assert.deepEqual(mapOverlaps(mapLayout(sal, ST4), sal, 30), ['a|b sobre a|c']);
});

test('mapCrossings cuenta los tramos que se cruzan, no los que comparten estación', () => {
  const ST4 = { a: { name: 'A' }, b: { name: 'B' }, c: { name: 'C' }, d: { name: 'D' } };
  const x = [{ id: 'p', stations: ['a', 'b'], map: { a: [40, 40], b: [140, 140] } }, { id: 'q', stations: ['c', 'd'], map: { c: [140, 40], d: [40, 140] } }];
  assert.deepEqual(mapCrossings(mapLayout(x, ST4), x), ['a|b x c|d']);
  const y = [{ id: 'p', stations: ['a', 'b'], map: { a: [40, 40], b: [140, 140] } }, { id: 'q', stations: ['a', 'c'], map: { a: [40, 40], c: [140, 40] } }];
  assert.deepEqual(mapCrossings(mapLayout(y, ST4), y), []);
});

test('mapIssues encuentra etiquetas encimadas, tramos sobre estaciones ajenas y estaciones juntas', () => {
  const ok = mapLayout([{ id: 'p', stations: ['a', 'b'], map: { a: [40, 40], b: [40, 120] } }], ST);
  assert.deepEqual(mapIssues(ok, 44), []);
  const juntas = mapLayout([{ id: 'p', stations: ['a', 'b'], map: { a: [40, 40], b: [40, 70] } }], ST);
  assert.ok(mapIssues(juntas, 44).some((m) => /estaciones juntas: a y b/.test(m)));
  const encima = mapLayout([
    { id: 'p', stations: ['a', 'b'], map: { a: [40, 40], b: [40, 120] } },
    { id: 'q', stations: ['c', 'd'], map: { c: [90, 46, 'l'], d: [200, 200] } }
  ], ST);
  const m = mapIssues(encima, 0);
  assert.ok(m.some((x) => /etiquetas encimadas: a y c/.test(x)), m.join('; '));
  const cruza = mapLayout([
    { id: 'p', stations: ['a', 'b'], map: { a: [40, 40], b: [40, 200] } },
    { id: 'q', stations: ['c'], map: { c: [40, 120] } }
  ], ST);
  assert.ok(mapIssues(cruza, 0).some((x) => /línea sobre estación: p cruza c/.test(x)));
  const fuera = mapLayout([{ id: 'p', stations: ['a'], map: { a: [350, 40] } }], ST);
  assert.ok(mapIssues(fuera, 0).some((x) => /etiqueta fuera: a/.test(x)));
});

test('mapLayout: insignia «L#» de cada línea junto a su primera estación (line.badge o 24 arriba) y mapIssues la revisa', () => {
  const lines = [
    { id: 'p', n: 1, stations: ['a', 'b'], map: { a: [100, 100], b: [100, 200] } },
    { id: 'q', n: 2, stations: ['c', 'd'], map: { c: [250, 100], d: [250, 200] }, badge: [225, 100] }
  ];
  const L = mapLayout(lines, ST);
  assert.deepEqual(L.badges.map((b) => [b.line, b.n, b.x, b.y]), [['p', 1, 100, 76], ['q', 2, 225, 100]]);
  assert.equal(L.badges[0].box.x1 - L.badges[0].box.x0, MAP_GEO.badgeW);
  assert.deepEqual(mapIssues(L, 44), []);
  // Sobre la etiqueta de c (a la derecha de c), sobre un tramo y encima de otra insignia.
  lines[1].badge = [282, 100];
  assert.ok(mapIssues(mapLayout(lines, ST), 44).some((m) => /insignia L2 sobre la etiqueta de c/.test(m)));
  lines[1].badge = [250, 150];
  assert.ok(mapIssues(mapLayout(lines, ST), 44).some((m) => /insignia L2 sobre línea: q/.test(m)));
  lines[1].badge = [110, 76];
  assert.ok(mapIssues(mapLayout(lines, ST), 44).some((m) => /insignia L1 sobre insignia L2/.test(m)));
  lines[1].badge = [350, 20];
  assert.ok(mapIssues(mapLayout(lines, ST), 44).some((m) => /insignia L2 fuera/.test(m)));
});

// Vista docente: el estado lo escribe el navegador del alumno, así que adminRow trata todo como no confiable.
const TODAY = '2026-11-12';
const addDaysUtc = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const mk = (o) => ({ v: 2, goal: null, goalT: 0, items: {}, days: {}, ...o });
const row = (st) => adminRow(st, TODAY, LINEAS, ESTACIONES);
const INVALID = { valid: false, goalId: null, pct: null, streak: null, xp: null, lastDay: null };

test('adminRow: estado válido con meta, avance, racha, XP y último día', () => {
  const items = {};
  for (let n = 0; n < 6; n++) items['git.' + n] = { b: 5, due: '2026-12-01', t: 1 };
  const r = row(mk({
    goal: 'safe-soc', items,
    days: { '2026-11-10': { xp: 40, done: true }, '2026-11-11': { xp: 30, done: true }, '2026-11-12': { xp: 20, done: true } }
  }));
  const line = LINEAS.find((l) => l.id === 'safe-soc');
  assert.equal(r.valid, true);
  assert.equal(r.goalId, 'safe-soc');
  assert.equal(r.pct, Math.round(100 * lineProgress(mk({ items }), line, ESTACIONES)));
  assert.equal(r.streak, 3);
  assert.equal(r.xp, 90);
  assert.equal(r.lastDay, '2026-11-12');
});

test('adminRow: estados de otra versión o con forma rara no son válidos', () => {
  for (const bad of [{ v: 9 }, { v: 1, items: {}, days: {} }, [], null, 'x', 7, mk({ items: [] }), mk({ days: null }), { v: 2 }]) {
    assert.deepEqual(row(bad), INVALID);
  }
});

test('adminRow: sin meta, o con meta desconocida o con nombre de prototipo, da goalId y pct nulos', () => {
  for (const goal of [null, undefined, '', 'no-existe', 'constructor', '__proto__', 'toString', 5, {}, ['safe-soc']]) {
    const r = row(mk({ goal, days: { '2026-11-12': { xp: 10, done: false } } }));
    assert.equal(r.valid, true);
    assert.equal(r.goalId, null);
    assert.equal(r.pct, null);
    assert.equal(r.xp, 10);
  }
});

test('adminRow: números basura se vuelven 0 y el avance se mantiene entre 0 y 100', () => {
  const items = {};
  for (const id of itemIds(ESTACIONES.git)) items[id] = { b: 'mucho' };
  items['sql.0'] = { b: 1e12 };
  items['sql.1'] = { b: -3 };
  items['sql.2'] = { b: NaN };
  items['sql.3'] = { b: 2.5 };
  items['datos.0'] = null;
  items['datos.1'] = 'x';
  const r = row(mk({
    goal: 'edar-dev-jr', items,
    days: {
      '2026-11-10': { xp: 'abc', done: true }, '2026-11-11': { xp: null, done: 'sí' }, '2026-11-12': { xp: -50, done: 1 },
      '2026-11-09': null, '2026-11-08': 'x', '2026-11-07': [3], '2026-11-06': { xp: Infinity, done: false }
    }
  }));
  assert.equal(r.valid, true);
  assert.ok(Number.isFinite(r.pct) && r.pct >= 0 && r.pct <= 100);
  assert.equal(r.xp, 0); // 'abc', null, -50 e Infinity valen 0: nunca NaN
  assert.equal(r.streak, 1); // solo '2026-11-10' tiene done === true
  assert.equal(r.lastDay, '2026-11-10');
});

test('adminRow: el XP de cada día se limita a 0…1000 y el total nunca es NaN', () => {
  const r = row(mk({ days: { '2026-11-12': { xp: 1e12, done: true }, '2026-11-11': { xp: 400, done: false }, '2026-11-10': { xp: '2e9' } } }));
  assert.equal(r.xp, 1000 + 400 + 1000);
  assert.equal(row(mk({ days: { '2026-11-12': { xp: 1e308 * 10 } } })).xp, 0);
});

test('adminRow: ignora días con llave que no es fecha real ni razonable', () => {
  const big = '{ "xp": 500, "done": true }';
  // JSON.parse crea '__proto__' como llave propia, igual que en una fila remota.
  const days = JSON.parse('{"__proto__": ' + big + ', "constructor": ' + big + ', "x": ' + big + ', "2026-13-45": ' + big +
    ', "2026-02-30": ' + big + ', "26-11-10": ' + big + ', "2026-11-10x": ' + big + ', "0001-01-01": ' + big +
    ', "2999-01-01": ' + big + ', "2026-11-10": { "xp": 10, "done": true }}');
  assert.ok(Object.prototype.hasOwnProperty.call(days, '__proto__'));
  const r = row(mk({ days }));
  assert.equal(r.xp, 10);
  assert.equal(r.lastDay, '2026-11-10');
  assert.equal(r.streak, 1);
});

test('adminRow: el último día es el más reciente con done === true o XP mayor a 0', () => {
  const r = row(mk({ days: {
    '2026-11-12': { xp: 0, done: false }, '2026-11-11': { xp: 0, done: 'true' }, '2026-11-09': { xp: 5, done: false },
    '2026-11-03': { xp: 0, done: true }
  } }));
  assert.equal(r.lastDay, '2026-11-09');
  assert.equal(row(mk({ days: { '2026-11-12': { xp: 0, done: false } } })).lastDay, null);
  assert.equal(row(mk()).lastDay, null);
  assert.deepEqual([row(mk()).xp, row(mk()).streak], [0, 0]);
});

test('adminRow: miles de llaves de día no frenan el cálculo y la racha es la esperada', () => {
  const days = {};
  for (let i = 0; i < 3000; i++) days[new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10)] = { xp: 5, done: true };
  const t0 = Date.now();
  const r = row(mk({ days }));
  assert.ok(Date.now() - t0 < 2000, 'tarda demasiado');
  // Días seguidos desde 2020 hasta hoy y mañana: la racha actual llega al tope de 400 días.
  assert.equal(r.streak, 400);
  assert.equal(r.lastDay, '2026-11-13'); // mañana todavía se acepta (zona horaria del alumno)
  assert.equal(row(mk({ days: { '2026-11-01': { xp: 5, done: true } } })).streak, 0);
});

test('adminRow: la racha mira solo los últimos 400 días (tope deliberado, para acotar el costo)', () => {
  const run = (n) => {
    const days = {};
    for (let i = 0; i < n; i++) days[addDaysUtc(TODAY, -i)] = { xp: 5, done: true };
    return row(mk({ days })).streak;
  };
  assert.equal(run(399), 399);
  assert.equal(run(400), 400);
  assert.equal(run(500), 400);
});

test('adminRow: valores anidados miles de veces (xp, caja, done, meta) no lanzan ni cuentan', () => {
  let deep = 1;
  for (let i = 0; i < 6000; i++) deep = [deep];
  assert.throws(() => Number(deep), RangeError, 'la premisa: Number() lanza con este valor');
  const items = {};
  for (const id of itemIds(ESTACIONES.git)) items[id] = { b: deep };
  let r;
  assert.doesNotThrow(() => {
    r = row(mk({ goal: 'edar-dev-jr', items, days: { '2026-11-10': { xp: deep, done: deep }, '2026-11-11': { xp: 30, done: true } }, goalT: deep }));
  });
  assert.equal(r.valid, true);
  assert.equal(r.pct, 0);
  assert.equal(r.xp, 30);
  assert.equal(r.streak, 1);
  assert.equal(r.lastDay, '2026-11-11');
  assert.deepEqual(row(mk({ goal: deep, days: { '2026-11-10': { xp: deep } } })), { valid: true, goalId: null, pct: null, streak: 0, xp: 0, lastDay: null });
});

test('streakCurrent: igual a streak().current y 0 sin días cumplidos', () => {
  const days = {};
  for (const d of ['2026-11-12', '2026-11-11', '2026-11-09', '2026-11-05', '2026-11-04', '2026-10-20']) days[d] = { xp: 1, done: true };
  days['2026-11-10'] = { xp: 3, done: false };
  for (const st of [mk({ days }), mk(), mk({ days: { '2026-11-12': { xp: 9, done: false } } })]) {
    for (const t of ['2026-11-12', '2026-11-13', '2026-11-20']) assert.equal(streakCurrent(st, t), streak(st, t).current);
  }
});

test('adminCompare: último día más reciente primero, sin día al final y empates por correo', () => {
  const rows = [
    { email: 'z@t.mx', row: { lastDay: null } }, { email: 'b@t.mx', row: { lastDay: '2026-11-10' } },
    { email: 'a@t.mx', row: { lastDay: '2026-11-10' } }, { email: 'c@t.mx', row: { lastDay: '2026-11-12' } },
    { email: 'a@t.mx', row: { lastDay: null } }
  ];
  assert.deepEqual(rows.sort(adminCompare).map((r) => r.email + ':' + r.row.lastDay),
    ['c@t.mx:2026-11-12', 'a@t.mx:2026-11-10', 'b@t.mx:2026-11-10', 'a@t.mx:null', 'z@t.mx:null']);
});

// ---- Revisión final: error desde la caja 0, días raros, XP como texto, repasos adelantados ----

test('un error no suma peso al avance, pero el ítem cuenta como visto', () => {
  const wrong = recordAnswer(emptyState(), 'a.0', false, '2026-11-10', 1);
  assert.deepEqual({ ...wrong.items['a.0'] }, { b: 1, due: '2026-11-11', t: 1, ok: false });
  const right = recordAnswer(emptyState(), 'a.0', true, '2026-11-10', 1);
  assert.equal(right.items['a.0'].ok, undefined);
  assert.equal(stationProgress(wrong, A), 0);
  assert.ok(Math.abs(stationProgress(right, A) - 0.4 / 6) < 1e-9);
  // Visto: los 6 ítems en caja 1 o más, aunque todos hayan fallado.
  const all = { ...emptyState(), items: Object.fromEntries(itemIds(A).map(id => [id, { b: 1, due: 'x', t: 0, ok: false }])) };
  assert.equal(isVisited(all, A), true);
  assert.equal(stationProgress(all, A), 0);
  assert.equal(lineProgress(all, L, S), 0);
  // Un acierto posterior sube de caja y vuelve a pesar; un estado guardado sin el campo se asume acierto.
  const later = recordAnswer(wrong, 'a.0', true, '2026-11-11', 2);
  assert.deepEqual({ ...later.items['a.0'] }, { b: 2, due: '2026-11-14', t: 2 });
  assert.ok(Math.abs(stationProgress(later, A) - 0.6 / 6) < 1e-9);
  assert.ok(Math.abs(stationProgress({ ...emptyState(), items: { 'a.0': { b: 1 } } }, A) - 0.4 / 6) < 1e-9);
});

test('ok:false: mergeState lo respeta según el ítem más reciente y adminRow lo cuenta como cero', () => {
  const old = { ...emptyState(), items: { 'a.0': { b: 3, due: '2026-11-17', t: 1 } } };
  const failed = { ...emptyState(), items: { 'a.0': { b: 1, due: '2026-11-11', t: 5, ok: false } } };
  assert.equal(mergeState(old, failed).items['a.0'].ok, false);
  assert.equal(mergeState(failed, old).items['a.0'].ok, false);
  const redone = { ...emptyState(), items: { 'a.0': { b: 2, due: '2026-11-14', t: 9 } } };
  assert.equal(mergeState(failed, redone).items['a.0'].ok, undefined);
  const real = LINEAS[0], st0 = ESTACIONES[real.stations[0]];
  const items = {};
  for (const id of itemIds(st0)) items[id] = { b: 1, due: '2026-11-11', t: 1, ok: false };
  const row = adminRow({ v: 2, goal: real.id, goalT: 1, items, days: {} }, '2026-11-10', LINEAS, ESTACIONES);
  assert.equal(row.pct, 0);
  for (const id of itemIds(st0)) items[id] = { b: 1, due: '2026-11-11', t: 1 };
  assert.ok(adminRow({ v: 2, goal: real.id, goalT: 1, items, days: {} }, '2026-11-10', LINEAS, ESTACIONES).pct > 0);
});

test('días con valores raros (null, número, texto, arreglo) no lanzan y se normalizan', () => {
  const weird = { v: 2, goal: null, goalT: 0, items: {}, days: { '2026-11-01': null, '2026-11-02': 7, '2026-11-03': 'x', '2026-11-04': [1], '2026-11-05': { xp: 5, done: true } } };
  const other = { ...emptyState(), days: { '2026-11-01': { xp: 30, done: true } } };
  for (const m of [mergeState(weird, other), mergeState(other, weird), mergeState(weird, weird), mergeState(weird, emptyState())]) {
    assert.deepEqual({ ...m.days['2026-11-02'] }, { xp: 0, done: false });
    assert.deepEqual({ ...m.days['2026-11-05'] }, { xp: 5, done: true });
  }
  assert.deepEqual({ ...mergeState(weird, other).days['2026-11-01'] }, { xp: 30, done: true });
  assert.equal(totalXp(weird), 5);
  assert.equal(streak(weird, '2026-11-05').current, 1);
  const s = recordAnswer(weird, 'a.0', true, '2026-11-01', 1);
  assert.equal(s.days['2026-11-01'].xp, 10);
  assert.equal(finishSession(weird, '2026-11-02').days['2026-11-02'].xp, 20);
});

test('xp como texto o inválido se trata como número válido o cero', () => {
  const s = { ...emptyState(), days: { '2026-11-10': { xp: '50', done: false }, '2026-11-09': { xp: -4 }, '2026-11-08': { xp: 'mucho' }, '2026-11-07': { xp: null } } };
  assert.equal(totalXp(s), 50);
  assert.equal(recordAnswer(s, 'a.0', true, '2026-11-10', 1).days['2026-11-10'].xp, 60);
  assert.equal(finishSession(s, '2026-11-10').days['2026-11-10'].xp, 70);
  assert.equal(recordAnswer(s, 'a.0', true, '2026-11-09', 1).days['2026-11-09'].xp, 10);
  assert.equal(mergeState(s, emptyState()).days['2026-11-10'].xp, 50);
});

test('repaso adelantado: no mueve la caja (ni con error), da XP y marca la tarjeta', () => {
  const s = { ...emptyState(), items: { 'a.0': { b: 2, due: '2026-11-20', t: 1 } } };
  const full = { ...s, items: { ...s.items } };
  for (const st of [A, B]) for (const id of itemIds(st)) if (!full.items[id]) full.items[id] = { b: 1, due: '2026-12-31', t: 1 };
  const reviews = buildSession(full, '2026-11-10', [L], S, { ahead: true });
  assert.equal(reviews.length, 5);
  assert.ok(reviews.every(c => c.kind === 'review' && c.ahead === true));
  assert.equal(buildSession(stWith({ 'a.0': [2, '2026-11-10'] }), '2026-11-10', [L], S, { ahead: true }).find(c => c.kind === 'review').ahead, undefined);
  const ok = recordAnswer(s, 'a.0', true, '2026-11-10', 5, { ahead: true });
  assert.deepEqual({ ...ok.items['a.0'] }, { b: 2, due: '2026-11-20', t: 1 });
  assert.equal(ok.days['2026-11-10'].xp, 10);
  const bad = recordAnswer(s, 'a.0', false, '2026-11-10', 5, { ahead: true });
  assert.deepEqual({ ...bad.items['a.0'] }, { b: 2, due: '2026-11-20', t: 1 });
  assert.equal(bad.days['2026-11-10'].xp, 2);
});

test('el bono de fin de sesión se da una sola vez al día', () => {
  const once = finishSession(emptyState(), '2026-11-10');
  const twice = finishSession(once, '2026-11-10');
  assert.deepEqual({ ...twice.days['2026-11-10'] }, { xp: 20, done: true });
  assert.equal(finishSession(twice, '2026-11-11').days['2026-11-11'].xp, 20);
});

test('adelantar repasos todo un día no lleva L1 a 100 %', () => {
  let s = { ...emptyState(), goal: LINEAS[0].id, goalT: 1 };
  const today = '2026-11-10';
  let answers = 0;
  for (let i = 0; i < 80; i++) {
    const cards = buildSession(s, today, LINEAS, ESTACIONES, { ahead: true });
    if (!cards.length) break;
    for (const c of cards) {
      s = recordAnswer(s, c.item, true, today, i + 1, { repeat: !!c.repeat, ahead: !!c.ahead });
      answers++;
    }
    s = finishSession(s, today);
  }
  assert.ok(answers > 5);
  assert.ok(lineProgress(s, LINEAS[0], ESTACIONES) <= 0.4 + 1e-9, 'avance ' + lineProgress(s, LINEAS[0], ESTACIONES));
  assert.equal(s.days[today].done, true);
  assert.equal(s.days[today].xp, 10 * answers + 20, 'el bono de fin de sesión entra una sola vez');
});

test('enqueueRepeat conserva la marca de repaso adelantado', () => {
  const card = { kind: 'review', item: 'a.0', station: 'a', ahead: true };
  assert.equal(enqueueRepeat([card], card, false)[1].ahead, true);
  assert.equal(enqueueRepeat([rev], rev, false)[1].ahead, undefined);
});

test('ok:false solo si el ítem nunca se ha acertado: un error en un repaso pesa como antes', () => {
  // Desde la caja 2 en adelante, el error baja a la caja 1 y pesa 0.4 (sin marca), no 0.
  for (const b of [1, 2, 3, 4, 5]) {
    const r = reviewItem({ b, due: '2026-11-01', t: 1 }, false, '2026-11-10', 5);
    assert.deepEqual({ ...r }, { b: 1, due: '2026-11-11', t: 5 }, 'desde la caja ' + b);
  }
  // Sin ítem previo o de la caja 0, el error sí lleva la marca; si ya la traía, la conserva.
  assert.equal(reviewItem(undefined, false, '2026-11-10', 5).ok, false);
  assert.equal(reviewItem({ b: 0 }, false, '2026-11-10', 5).ok, false);
  assert.equal(reviewItem({ b: 1, ok: false }, false, '2026-11-10', 5).ok, false);
  // Un acierto posterior la limpia.
  assert.equal(reviewItem({ b: 1, ok: false }, true, '2026-11-10', 5).ok, undefined);
  // Estación con los 6 ítems en caja 5 y un error en un repaso: (5 x 1 + 0.4) / 6 = 0.9, como antes.
  const full = { ...emptyState(), items: Object.fromEntries(itemIds(A).map(id => [id, { b: 5, due: '2026-11-01', t: 1 }])) };
  assert.ok(Math.abs(stationProgress(full, A) - 1) < 1e-9);
  const after = recordAnswer(full, 'a.0', false, '2026-11-10', 9);
  assert.equal(after.items['a.0'].ok, undefined);
  assert.ok(Math.abs(stationProgress(after, A) - (5 + 0.4) / 6) < 1e-9);
  // Un ítem visto y acertado en la caja 2 que falla: baja a 0.4 (antes del cambio también), no a 0.
  const two = recordAnswer({ ...emptyState(), items: { 'a.0': { b: 2, due: '2026-11-01', t: 1 } } }, 'a.0', false, '2026-11-10', 9);
  assert.ok(Math.abs(stationProgress(two, A) - 0.4 / 6) < 1e-9);
  // Y si un ítem sin acertar nunca (ok:false) vuelve a fallar, sigue en 0; al acertarlo pesa de nuevo.
  const never = recordAnswer(recordAnswer(emptyState(), 'a.0', false, '2026-11-10', 1), 'a.0', false, '2026-11-11', 2);
  assert.equal(never.items['a.0'].ok, false);
  assert.equal(stationProgress(never, A), 0);
  // mergeState y adminRow siguen coherentes: gana el más reciente y la marca viaja con él.
  assert.equal(mergeState(never, full).items['a.0'].ok, false);
  assert.equal(mergeState(full, after).items['a.0'].ok, undefined);
});

// --- Resultado del cuestionario (Tarea 1) ---
const { lineForArea, suggestLine, whyAnswers, validQuiz } = require('../js/core.js');
const { AREAS, SETS, scoreAnswers } = require('../js/data-areas.js');

// Set sintético de 8 preguntas con distinto número de opciones (SETS[3] aún no existe).
const o = p => ({ t: 'op', p });
const Q8 = { name: 'Prueba', qs: [
  { q: 'P0', opts: [o({ dat: 1 }), o({ web: 2 }), o({})] },
  { q: 'P1', opts: [o({ dat: 3 }), o({ web: 1 }), o({ ml: 1 }), o({})] },
  { q: 'P2', opts: [o({ dat: 3 }), o({ web: 3 })] },
  { q: 'P3', opts: [o({ dat: 2, ml: 2 }), o({}), o({ inv: 1 }), o({}), o({})] },
  { q: 'P4', opts: [o({}), o({ web: 2 })] },
  { q: 'P5', opts: [o({}), o({ web: 2 })] },
  { q: 'P6', opts: [o({}), o({ web: 2 })] },
  { q: 'P7', opts: [o({}), o({ web: 2 })] }
] };
const ok8 = () => ({ v: 3, t: 1762905600000, answers: [0, 0, 0, 0, 0, 0, 0, 0] });
const withAns = (i, a) => { const q = ok8(); q.answers[i] = a; return q; };

test('lineForArea con las líneas reales', () => {
  const esperado = {
    dat: 'sears-datos-jr', ml: 'banorte-ds-jr', bak: 'edar-dev-jr', web: 'toku-software-eng', rsk: 'mapfre-suscriptor-jr',
    con: 'liverpool-negocio-jr', sec: 'safe-soc', inf: 'satori-cloud-jr', inv: null
  };
  assert.deepEqual(Object.keys(esperado), Object.keys(AREAS));
  for (const k of Object.keys(esperado)) assert.equal(lineForArea(k, LINEAS), esperado[k], k);
});
test('lineForArea: gana el índice menor en areas, aunque la otra sea Para empezar y de menor n', () => {
  const ls = [
    { id: 'a', n: 1, level: 'Para empezar', areas: ['x', 'k'] },
    { id: 'b', n: 2, level: 'Meta a 2 años', areas: ['k'] }
  ];
  assert.equal(lineForArea('k', ls), 'b');
});
test('lineForArea: a igual índice, gana Para empezar aunque tenga mayor n', () => {
  const ls = [
    { id: 'a', n: 1, level: 'Meta a 2 años', areas: ['k'] },
    { id: 'b', n: 2, level: 'Para empezar', areas: ['k'] }
  ];
  assert.equal(lineForArea('k', ls), 'b');
});
test('lineForArea: a igual índice, gana Para empezar aunque la otra tenga menor n, en cualquier orden', () => {
  const meta = { id: 'meta', n: 1, level: 'Meta a 2 años', areas: ['x'] };
  const pe = { id: 'pe', n: 5, level: 'Para empezar', areas: ['x'] };
  assert.equal(lineForArea('x', [meta, pe]), 'pe');
  assert.equal(lineForArea('x', [pe, meta]), 'pe');
});
test('lineForArea: a igual índice y nivel, gana el menor n', () => {
  assert.equal(lineForArea('k', [
    { id: 'a', n: 5, level: 'Para empezar', areas: ['k'] },
    { id: 'b', n: 3, level: 'Para empezar', areas: ['k'] }
  ]), 'b');
  assert.equal(lineForArea('k', [
    { id: 'a', n: 7, level: 'Meta', areas: ['k'] },
    { id: 'b', n: 6, level: 'Otra meta', areas: ['k'] }
  ]), 'b');
});
test('lineForArea: líneas sin areas, entradas nulas y listas vacías', () => {
  assert.equal(lineForArea('k', [{ id: 'a', n: 1 }, { id: 'b', n: 2, areas: null }, null, { id: 'c', n: 3, areas: ['k'] }]), 'c');
  assert.equal(lineForArea('k', [{ id: 'a', n: 1 }]), null);
  assert.equal(lineForArea('k', []), null);
  assert.equal(lineForArea('k', undefined), null);
});

const NADA = { line: null, area: null, exact: false };
test('suggestLine: la primera área con línea es exacta', () => {
  assert.deepEqual(suggestLine([{ key: 'bak', pct: 80 }, { key: 'dat', pct: 40 }], LINEAS),
    { line: 'edar-dev-jr', area: 'bak', exact: true });
});
test('suggestLine: con inv primero, sugiere la línea de la segunda y no es exacta', () => {
  assert.deepEqual(suggestLine([{ key: 'inv', pct: 90 }, { key: 'rsk', pct: 50 }, { key: 'dat', pct: 40 }], LINEAS),
    { line: 'mapfre-suscriptor-jr', area: 'rsk', exact: false });
});
test('suggestLine: todo en 0 % toma la primera área por orden', () => {
  const ranked = Object.keys(AREAS).map(k => ({ key: k, pct: 0 }));
  assert.deepEqual(suggestLine(ranked, LINEAS), { line: 'sears-datos-jr', area: 'dat', exact: true });
});
test('suggestLine: sin áreas con línea, ranked vacío o no arreglo', () => {
  assert.deepEqual(suggestLine([{ key: 'inv', pct: 100 }], LINEAS), NADA);
  assert.deepEqual(suggestLine([], LINEAS), NADA);
  assert.deepEqual(suggestLine(undefined, LINEAS), NADA);
  assert.deepEqual(suggestLine([null, { key: 'sec', pct: 10 }], LINEAS), { line: 'safe-soc', area: 'sec', exact: false });
});
test('suggestLine con SETS[2] real: valores fijados a mano (datos del repo)', () => {
  const esperado = [
    { line: 'banorte-ds-jr', area: 'ml', exact: true },
    { line: 'liverpool-negocio-jr', area: 'con', exact: true },
    { line: 'banorte-ds-jr', area: 'ml', exact: true },
    { line: 'edar-dev-jr', area: 'bak', exact: true },
    { line: 'liverpool-negocio-jr', area: 'con', exact: true }
  ];
  for (let c = 0; c < 5; c++) {
    const ans = SETS[2].qs.map(() => c);
    assert.deepEqual(suggestLine(scoreAnswers(ans, 2), LINEAS), esperado[c], 'opción ' + c);
  }
});
test('suggestLine: empate total de 0 % en orden de AREAS; si la primera no tiene línea, no es exacta', () => {
  const orden = Object.keys(AREAS).map(k => ({ key: k, pct: 0 }));
  assert.deepEqual(suggestLine(orden, LINEAS), { line: 'sears-datos-jr', area: 'dat', exact: true });
  const invPrimero = [{ key: 'inv', pct: 0 }].concat(orden.filter(r => r.key !== 'inv'));
  assert.deepEqual(suggestLine(invPrimero, LINEAS), { line: 'sears-datos-jr', area: 'dat', exact: false });
});

test('whyAnswers: más puntos primero; a igualdad, la pregunta más temprana', () => {
  assert.deepEqual(whyAnswers(Q8, [0, 0, 0, 0, 0, 0, 0, 0], 'dat'), [1, 2]);
  assert.deepEqual(whyAnswers(Q8, [1, 1, 1, 0, 1, 1, 1, 1], 'web'), [2, 0]);
  assert.deepEqual(whyAnswers(Q8, [0, 2, 0, 0, 0, 0, 0, 0], 'ml'), [3, 1]);
});
test('whyAnswers: omite las que dieron 0', () => {
  assert.deepEqual(whyAnswers(Q8, [2, 3, 0, 1, 0, 0, 0, 0], 'dat'), [2]);
  assert.deepEqual(whyAnswers(Q8, [2, 3, 1, 1, 0, 0, 0, 0], 'dat'), []);
  assert.deepEqual(whyAnswers(Q8, [0, 0, 0, 0, 0, 0, 0, 0], 'sec'), []);
});
test('whyAnswers: answers no arreglo da []', () => {
  assert.deepEqual(whyAnswers(Q8, null, 'dat'), []);
  assert.deepEqual(whyAnswers(Q8, '00000000', 'dat'), []);
});

test('validQuiz acepta intentos válidos, también con el índice más alto de cada pregunta', () => {
  assert.equal(validQuiz(ok8(), Q8), true);
  assert.equal(validQuiz({ v: 3, t: 0, answers: [2, 3, 1, 4, 1, 1, 1, 1] }, Q8), true);
});
test('validQuiz rechaza longitudes e índices inválidos', () => {
  const corto = ok8(); corto.answers.pop();
  const largo = ok8(); largo.answers.push(0);
  assert.equal(validQuiz(corto, Q8), false, 'longitud 7');
  assert.equal(validQuiz(largo, Q8), false, 'longitud 9');
  assert.equal(validQuiz(withAns(1, 9), Q8), false, 'índice 9');
  assert.equal(validQuiz(withAns(0, -1), Q8), false, '-1');
  assert.equal(validQuiz(withAns(0, 1.5), Q8), false, '1.5');
  assert.equal(validQuiz(withAns(0, '0'), Q8), false, "'0'");
  assert.equal(validQuiz(withAns(0, NaN), Q8), false, 'NaN');
  assert.equal(validQuiz(withAns(0, null), Q8), false, 'null');
  // P2 tiene 2 opciones y P3 tiene 5: el mismo índice vale en una y no en la otra.
  assert.equal(validQuiz(withAns(3, 4), Q8), true);
  assert.equal(validQuiz(withAns(2, 2), Q8), false);
});
test('validQuiz rechaza otra versión, t no finito y formas que no son intento', () => {
  assert.equal(validQuiz({ ...ok8(), v: 2 }, Q8), false);
  assert.equal(validQuiz({ ...ok8(), v: '3' }, Q8), false);
  assert.equal(validQuiz({ v: 3, answers: ok8().answers }, Q8), false, 'sin t');
  assert.equal(validQuiz({ ...ok8(), t: NaN }, Q8), false);
  assert.equal(validQuiz({ ...ok8(), t: Infinity }, Q8), false);
  assert.equal(validQuiz({ ...ok8(), t: '1762905600000' }, Q8), false);
  assert.equal(validQuiz({ ...ok8(), answers: '00000000' }, Q8), false);
  assert.equal(validQuiz({ ...ok8(), answers: { length: 8 } }, Q8), false);
  assert.equal(validQuiz(null, Q8), false);
  assert.equal(validQuiz('hola', Q8), false);
  assert.equal(validQuiz([ok8()], Q8), false);
  assert.equal(validQuiz(ok8(), null), false);
  assert.equal(validQuiz(ok8(), SETS[2]), false, 'set de 10 preguntas');
});

test('mapLayout: variante h usa mapH/bendsH/badgeH y ancho 760; sin variante es v', () => {
  const STx = { a: { name: 'A' }, b: { name: 'B' } };
  const lines = [{ id: 'p', n: 1, stations: ['a', 'b'], map: { a: [10, 10], b: [20, 20] }, mapH: { a: [50, 60], b: [150, 60] }, badge: [5, 5], badgeH: [30, 30] }];
  const h = mapLayout(lines, STx, 'h');
  assert.equal(h.variant, 'h');
  assert.equal(h.width, 760);
  assert.equal(h.byId.a.x, 50);
  assert.equal(h.byId.b.y, 60);
  assert.equal(h.badges[0].x, 30);
  const v = mapLayout(lines, STx, 'v'), d = mapLayout(lines, STx);
  assert.equal(v.variant, 'v');
  assert.equal(v.width, MAP_GEO.width);
  assert.equal(d.variant, 'v');
  assert.deepEqual({ ...d, variant: 0 }, { ...v, variant: 0 });
});

test('mapCrossings y mapOverlaps leen bendsH con el trazo horizontal', () => {
  // a(0,0)→b(100,50): con 'd' sale en diagonal a (50,50) y sigue recto; con 's' va recto a (50,0) y baja en diagonal.
  // c(60,-10)→d(60,30) es vertical en x = 60: solo cruza la ruta 's'.
  const ST = { a: { name: 'A' }, b: { name: 'B' }, c: { name: 'C' }, d: { name: 'D' } };
  const m = { a: [100, 100], b: [200, 150], c: [160, 90], d: [160, 130] };
  const lines = [
    { id: 'p', n: 1, stations: ['a', 'b'], map: m, mapH: m, bends: {}, bendsH: { 'a|b': 's' } },
    { id: 'q', n: 2, stations: ['c', 'd'], map: m, mapH: m }
  ];
  assert.deepEqual(mapCrossings(mapLayout(lines, ST, 'v'), lines), []);
  assert.deepEqual(mapCrossings(mapLayout(lines, ST, 'h'), lines), ['a|b x c|d']);
  const sob = [{ id: 'p', n: 1, stations: ['a', 'b'], map: { a: [0, 0], b: [100, 0] }, mapH: { a: [0, 0], b: [100, 0] } },
    { id: 'q', n: 2, stations: ['c', 'd'], map: { c: [20, 40], d: [80, 40] }, mapH: { c: [20, 0], d: [80, 0] } }];
  assert.deepEqual(mapOverlaps(mapLayout(sob, ST, 'v'), sob), []);
  assert.deepEqual(mapOverlaps(mapLayout(sob, ST, 'h'), sob), ['a|b sobre c|d']);
});

test('mapVariantFor: horizontal solo si es más ancho que alto', () => {
  assert.equal(mapVariantFor(844, 390), 'h');
  assert.equal(mapVariantFor(390, 844), 'v');
  assert.equal(mapVariantFor(500, 500), 'v');
});

test('lineBox: caja de tramos y estaciones de la línea, con margen; null si no existe', () => {
  const STx = { a: { name: 'A' }, b: { name: 'B' } };
  const lay = mapLayout([{ id: 'p', n: 1, stations: ['a', 'b'], map: { a: [40, 40], b: [100, 40] } }], STx);
  assert.deepEqual(lineBox(lay, 'p', 10), { x0: 23, y0: 23, x1: 117, y1: 57 });
  assert.equal(lineBox(lay, 'no-existe', 0), null);
});

test('stampsOf: ink when visited, gold when all six in box >= 4', () => {
  const s = emptyState();
  for (const id of itemIds(ESTACIONES.git)) s.items[id] = { b: 1, due: '2026-12-05', t: 1 };
  assert.deepEqual(stampsOf(s, LINEAS, ESTACIONES).stations, { git: 'ink' });
  for (const id of itemIds(ESTACIONES.git)) s.items[id] = { b: 4, due: '2026-12-05', t: 1 };
  assert.equal(stampsOf(s, LINEAS, ESTACIONES).stations.git, 'gold');
  s.items['git.5'] = { b: 1, due: '2026-12-05', t: 2, ok: false }; // error later: back to ink, never missing
  assert.equal(stampsOf(s, LINEAS, ESTACIONES).stations.git, 'ink');
  s.items['git.5'] = { b: 0 }; // box 0: not visited
  assert.equal(stampsOf(s, LINEAS, ESTACIONES).stations.git, undefined);
});
test('stampsOf: line stamp when every existing station has a stamp', () => {
  const s = emptyState(), l1 = LINEAS.find(l => l.id === 'edar-dev-jr');
  for (const st of l1.stations) for (const id of itemIds(ESTACIONES[st])) s.items[id] = { b: 1, due: 'x', t: 1 };
  assert.equal(stampsOf(s, LINEAS, ESTACIONES).lines['edar-dev-jr'], true);
  const fake = [{ id: 'vacia', n: 99, color: 'l1', stations: ['no-existe'] }];
  assert.deepEqual(stampsOf(s, fake, ESTACIONES).lines, {});
});
test('newStamps: new stations, upgrades to gold, new lines; nothing for equal input', () => {
  const a = { stations: { git: 'ink' }, lines: {} };
  const b = { stations: { git: 'gold', sql: 'ink' }, lines: { 'edar-dev-jr': true } };
  assert.deepEqual(newStamps(a, b), [
    { kind: 'station', id: 'git', level: 'gold' }, { kind: 'station', id: 'sql', level: 'ink' },
    { kind: 'line', id: 'edar-dev-jr' }]);
  assert.deepEqual(newStamps(b, b), []);
  assert.deepEqual(newStamps(b, a), []); // going down never counts
});
test('stampRings: colors of lines through a station, by n', () => {
  const r = stampRings('sql', LINEAS);
  assert.ok(r.length >= 2);
  assert.deepEqual(r, r.slice().sort((x, y) => +x.slice(1) - +y.slice(1)));
  assert.deepEqual(stampRings('no-existe', LINEAS), []);
});
test('passportOrder: goal line first, then the rest, 38 unique', () => {
  const l1 = LINEAS.find(l => l.id === 'edar-dev-jr');
  const o = passportOrder(l1, ESTACIONES);
  assert.deepEqual(o.slice(0, 5), l1.stations);
  assert.equal(o.length, 38); assert.equal(new Set(o).size, 38);
  assert.deepEqual(passportOrder(null, ESTACIONES), Object.keys(ESTACIONES));
});
test('parseRef: valid refs', () => {
  assert.deepEqual(parseRef('?ref=r-dat', AREAS, ESTACIONES, LINEAS), { kind: 'r', id: 'dat' });
  assert.deepEqual(parseRef('?x=1&ref=s-sql', AREAS, ESTACIONES, LINEAS), { kind: 's', id: 'sql' });
  assert.deepEqual(parseRef('?ref=l-edar-dev-jr', AREAS, ESTACIONES, LINEAS), { kind: 'l', id: 'edar-dev-jr' });
});
test('parseRef: anything else is null and never throws', () => {
  for (const q of ['', '?', '?ref=', '?ref=s-', '?ref=S-SQL', '?ref=s-nada', '?ref=r-inv', '?ref=%3Cscript%3E',
    '?ref=s-sql%22', '?ref=x-sql', '?ref=%E0%A4%A', '?ref=l-' + 'a'.repeat(41)])
    assert.equal(parseRef(q, AREAS, ESTACIONES, LINEAS), null, q);
  assert.deepEqual(parseRef('?ref=s-sql&ref=r-dat', AREAS, ESTACIONES, LINEAS), { kind: 's', id: 'sql' });
});
test('refHeadline and shareUrl', () => {
  assert.equal(refHeadline({ kind: 'r', id: 'dat' }, AREAS, ESTACIONES, LINEAS), 'Alguien salió Analítica e ingeniería de datos. ¿Y tú?');
  assert.equal(refHeadline({ kind: 's', id: 'git' }, AREAS, ESTACIONES, LINEAS), 'Alguien selló Git. ¿Y tú?');
  assert.equal(refHeadline({ kind: 'l', id: 'edar-dev-jr' }, AREAS, ESTACIONES, LINEAS), 'Alguien completó la L1 · Desarrollador de Software Jr. ¿Y tú?');
  assert.equal(shareUrl({ kind: 's', id: 'sql' }), SITE_URL + '/s/sql');
});
