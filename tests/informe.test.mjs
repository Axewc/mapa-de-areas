// Pruebas de las reglas del informe (js/core.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { AREAS, RASGOS } = require('../js/data-areas.js');
const { LINEAS } = require('../js/data-lineas.js');
const { ESTACIONES } = require('../js/data-estaciones.js');
const core = require('../js/core.js');
const { traitGap, informeReading, stationStatus, referenceLine, informePlan, tutorQuestions, emptyState, itemIds } = core;

const mk = (vals) => RASGOS.map((r, i) => ({ key: r.key, pct: vals[i] }));
const ranked = (a, b) => [{ key: a, pct: 80 }, { key: b, pct: 60 }];
const withBox = (st, ids, b) => { const s = emptyState(); ids.forEach(id => { s.items[id] = { b }; }); return s; };

test('traitGap: 26 da el rasgo, 25 da null, empate al primero', () => {
  assert.deepEqual(traitGap(mk([0, 0, 0, 0, 0, 0]), mk([0, 26, 0, 0, 0, 0])), { key: 'cons', diff: 26 });
  assert.equal(traitGap(mk([0, 0, 0, 0, 0, 0]), mk([0, 25, 0, 0, 0, 0])), null);
  assert.equal(traitGap(mk([0, 0, 0, 0, 0, 0]), mk([0, 30, 30, 0, 0, 0])).key, 'cons');
});

test('informeReading: con y sin brecha', () => {
  const mine = mk([50, 40, 60, 10, 10, 10]);
  const a = informeReading(ranked('web', 'bak'), mine, mk([50, 80, 60, 10, 10, 10]), AREAS, RASGOS);
  assert.equal(a.length, 3);
  assert.ok(a[2].includes('suele usar más'));
  assert.ok(a[1].includes(RASGOS[2].name) && a[1].includes(RASGOS[0].name));
  const b = informeReading(ranked('web', 'bak'), mine, mine, AREAS, RASGOS);
  assert.equal(b[2], 'Tu perfil de rasgos se parece al del área.');
});

test('stationStatus', () => {
  const st = ESTACIONES.git, ids = itemIds(st);
  assert.equal(stationStatus(emptyState(), st), 'Sin empezar');
  assert.equal(stationStatus(withBox(null, [ids[0]], 1), st), 'En progreso');
  assert.equal(stationStatus(withBox(null, ids, 1), st), 'Vista');
});

test('referenceLine', () => {
  const r = ranked('bak', 'web');
  const sug = core.suggestLine(r, LINEAS).line;
  const other = LINEAS.find(l => l.id !== sug).id;
  const s = emptyState();
  assert.deepEqual(referenceLine({ ...s, goal: other }, r, LINEAS), { line: other, suggested: sug, fromGoal: true, exact: true });
  const n = referenceLine(s, r, LINEAS);
  assert.equal(n.line, n.suggested); assert.equal(n.fromGoal, false);
  assert.equal(referenceLine({ ...s, goal: 'no-existe' }, r, LINEAS).line, sug);
  const inv = referenceLine(s, [{ key: 'inv', pct: 90 }, { key: 'bak', pct: 50 }], LINEAS);
  assert.equal(inv.exact, false); assert.ok(inv.suggested);
});

test('informePlan', () => {
  const line = LINEAS.find(l => l.id === 'edar-dev-jr');
  const r = ranked('web', 'bak');
  const p = informePlan(emptyState(), line, r, AREAS, ESTACIONES);
  const t30 = p.d30.join('|');
  assert.ok(t30.includes(ESTACIONES.git.name) && t30.includes(ESTACIONES.datos.name));
  const s = withBox(null, itemIds(ESTACIONES.git), 1);
  const q = informePlan(s, line, r, AREAS, ESTACIONES).d30.join('|');
  assert.ok(!q.includes(ESTACIONES.git.name) && q.includes(ESTACIONES.datos.name) && q.includes(ESTACIONES.sql.name));
  const none = informePlan(emptyState(), null, r, AREAS, ESTACIONES);
  const all = [...none.d30, ...none.d60, ...none.d90].join('|');
  Object.values(ESTACIONES).forEach(e => assert.ok(!all.includes(e.name)));
  assert.ok(none.d60.join('').includes(AREAS.web.ask));
});

test('tutorQuestions', () => {
  const r = ranked('web', 'bak');
  const gap = { key: 'rig', diff: 30 };
  const full = tutorQuestions(r, gap, LINEAS[0], AREAS, RASGOS);
  assert.equal(full.length, 4);
  assert.ok(full[3].includes(LINEAS[0].title));
  const min = tutorQuestions(r, null, null, AREAS, RASGOS);
  assert.equal(min.length, 3);
  assert.equal(min[2], '¿Qué te llamó la atención de este informe?');
  assert.equal(tutorQuestions(r, gap, null, AREAS, RASGOS).length, 3);
});
