// Pruebas de las reglas del informe (js/core.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { AREAS, RASGOS } = require('../js/data-areas.js');
const { LINEAS } = require('../js/data-lineas.js');
const { ESTACIONES } = require('../js/data-estaciones.js');
const core = require('../js/core.js');
const { lineForArea, traitGap, informeReading, stationStatus, referenceLine, informePlan, tutorQuestions, emptyState, itemIds } = core;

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
  assert.ok(a[1].includes(RASGOS[2].nom) && a[1].includes(RASGOS[0].nom));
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

test('informeReading usa nom y respeta el orden de RASGOS en empates', () => {
  const mine = mk([50, 50, 50, 10, 10, 10]);
  const a = informeReading(ranked('web', 'bak'), mine, mk([50, 50, 50, 10, 10, 90]), AREAS, RASGOS);
  assert.equal(a[1], 'En rasgos, destacas en ' + RASGOS[0].nom + ' y ' + RASGOS[1].nom + '.');
  assert.equal(a[2], 'El área suele usar más ' + RASGOS[5].nom + '.');
});

test('tutorQuestions: pregunta de brecha con nom', () => {
  const q = tutorQuestions(ranked('web', 'bak'), { key: 'exp', diff: 30 }, null, AREAS, RASGOS);
  assert.equal(q[2], 'Donde más me alejo del perfil del área es en exploración: ¿qué actividad lo trabaja?');
});

test('referenceLine: meta igual a la sugerida', () => {
  const r = ranked('bak', 'web');
  const sug = core.suggestLine(r, LINEAS).line;
  const x = referenceLine({ ...emptyState(), goal: sug }, r, LINEAS);
  assert.equal(x.fromGoal, true); assert.equal(x.line, sug); assert.equal(x.suggested, sug);
});

test('referenceLine: inv sugiere la línea de la siguiente área con línea', () => {
  const r = [{ key: 'inv', pct: 90 }, { key: 'bak', pct: 50 }, { key: 'web', pct: 40 }];
  assert.equal(referenceLine(emptyState(), r, LINEAS).suggested, lineForArea('bak', LINEAS));
});

test('informePlan d60 y d90', () => {
  const line = LINEAS.find(l => l.id === 'edar-dev-jr');
  const r = ranked('bak', 'web');
  const p = informePlan(emptyState(), line, r, AREAS, ESTACIONES);
  assert.ok(p.d60[0].includes(AREAS.bak.projects.find(x => x.t.includes('2 semanas')).n));
  assert.ok(p.d60.includes('Haz esta pregunta a alguien del área: ' + AREAS.bak.ask));
  const rest = line.stations.slice(2).map(id => ESTACIONES[id].name);
  rest.forEach(n => assert.ok(p.d90.join('|').includes(n)));
  assert.ok(p.d90.join('|').includes(AREAS.web.projects[0].n));
  const done = emptyState();
  line.stations.slice(2).forEach(id => itemIds(ESTACIONES[id]).forEach(i => { done.items[i] = { b: 1 }; }));
  assert.ok(informePlan(done, line, r, AREAS, ESTACIONES).d90.includes('Repasa las estaciones de la línea.'));
});

test('informePlan: d30 y d60 nunca repiten proyecto', () => {
  const mkA = (ts) => ({ ask: 'q', projects: ts.map((t, i) => ({ n: 'P' + i, d: '', t })) });
  const areas = { a: mkA(['1 semana', '1 mes', '3 semanas']), b: mkA(['1 mes']) };
  const r = [{ key: 'a', pct: 9 }, { key: 'b', pct: 8 }];
  const p = informePlan(emptyState(), null, r, areas, ESTACIONES);
  assert.ok(p.d30[0].includes('P0') && p.d60[0].includes('P1'));
  const areas2 = { a: mkA(['2 semanas', '1 semana']), b: mkA(['1 mes']) };
  const q = informePlan(emptyState(), null, r, areas2, ESTACIONES);
  assert.ok(q.d30[0] !== q.d60[0]);
});

test('toda área tiene proyectos suficientes', () => {
  Object.keys(AREAS).forEach(k => assert.ok(AREAS[k].projects.length >= 2));
});

// ---- radarSvg ----
const { radarSvg } = require('../js/informe.js');
const NUEVE = ['Web', 'Ciencia de datos y aprendizaje automático', 'a', 'b', 'c', 'd', 'e', 'f', 'g'];
const SEIS = RASGOS.map(r => r.name);
const cuenta = (s, re) => (s.match(re) || []).length;

test('radarSvg: 9 ejes y 1 serie', () => {
  const s = radarSvg({ ejes: NUEVE, series: [{ valores: [10, 20, 30, 40, 50, 60, 70, 80, 90], trazo: 'solido', color: '#123456' }], tam: 300, etiqueta: 'Mapa' });
  assert.ok(s.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '));
  assert.ok(s.includes('role="img"') && s.includes('aria-label="Mapa"'));
  assert.equal(cuenta(s, /<circle /g), 4);
  assert.equal(cuenta(s, /<line /g), 9);
  assert.equal(cuenta(s, /<polygon /g), 1);
  assert.equal(cuenta(s, /<text /g), 9);
  assert.equal(s.match(/<polygon points="([^"]+)"/)[1].trim().split(' ').length, 9);
  assert.ok(!s.includes('stroke-dasharray'));
});

test('radarSvg: 6 ejes y 2 series, la segunda discontinua', () => {
  const s = radarSvg({ ejes: SEIS, series: [
    { valores: [1, 2, 3, 4, 5, 6], trazo: 'solido', color: '#000' },
    { valores: [6, 5, 4, 3, 2, 1], trazo: 'discontinuo', color: '#f00', relleno: '#f00' }], tam: 260, etiqueta: 'x' });
  assert.equal(cuenta(s, /<polygon /g), 2);
  const pol = s.match(/<polygon [^>]*>/g);
  assert.ok(!pol[0].includes('stroke-dasharray'));
  assert.ok(pol[1].includes('stroke-dasharray'));
});

test('radarSvg: valores se recortan y NaN cuenta como 0', () => {
  const s = radarSvg({ ejes: SEIS, series: [{ valores: [-10, 150, NaN, 100, 0, 50], trazo: 'solido', color: '#000' }], tam: 200, etiqueta: 'x' });
  const vb = s.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const cx = Number(vb[1]) / 2, cy = Number(vb[2]) / 2;
  const pts = s.match(/<polygon points="([^"]+)"/)[1].trim().split(' ').map(p => p.split(',').map(Number));
  const d = pts.map(p => Math.hypot(p[0] - cx, p[1] - cy));
  assert.ok(d[0] < 0.01 && d[2] < 0.01 && d[4] < 0.01);
  assert.ok(Math.abs(d[1] - 100) < 0.01 && Math.abs(d[3] - 100) < 0.01);
  assert.ok(Math.abs(d[5] - 50) < 0.01);
  assert.ok(!s.includes('NaN'));
});

test('radarSvg: escapa etiqueta y ejes', () => {
  const s = radarSvg({ ejes: ['A & <B>', 'x', 'y'], series: [{ valores: [1, 2, 3], trazo: 'solido', color: '#000' }], tam: 200, etiqueta: 'A & <B> "q"' });
  assert.ok(s.includes('aria-label="A &amp; &lt;B&gt; &quot;q&quot;"'));
  assert.ok(s.includes('A &amp; &lt;B&gt;'));
  assert.ok(!s.includes('<B>'));
});

// Cuadro estimado de cada <text>: 0.55 × fuente por carácter.
function cajas(s, f) {
  const out = [];
  (s.match(/<text [^>]*>.*?<\/text>/g) || []).forEach(t => {
    const x = Number(t.match(/ x="([\d.-]+)"/)[1]);
    let y = Number(t.match(/ y="([\d.-]+)"/)[1]);
    const anc = t.match(/text-anchor="(\w+)"/)[1];
    const ls = [...t.matchAll(/<tspan [^>]*dy="([\d.-]+)"[^>]*>(.*?)<\/tspan>/g)];
    const ancho = Math.max(...ls.map(m => m[2].length)) * 0.55 * f;
    const x0 = anc === 'start' ? x : anc === 'end' ? x - ancho : x - ancho / 2;
    let yy = y; ls.forEach(m => { yy += Number(m[1]); });
    out.push({ x0, x1: x0 + ancho, y0: y - f, y1: yy + f * 0.25, texto: ls.map(m => m[2]).join(' ') });
  });
  return out;
}

test('radarSvg: nombres reales completos, sin elipsis y dentro del viewBox', () => {
  [[Object.keys(AREAS).map(k => AREAS[k].name), 300], [RASGOS.map(r => r.name), 260]].forEach(([ejes, tam]) => {
    const s = radarSvg({ ejes, series: [{ valores: ejes.map(() => 50), trazo: 'solido', color: '#000' }], tam, etiqueta: 'x' });
    assert.ok(!s.includes('…'));
    const vb = s.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    const cs = cajas(s, 11);
    assert.equal(cs.length, ejes.length);
    cs.forEach((c, i) => {
      assert.equal(c.texto, ejes[i]);
      assert.ok(c.x0 >= 0 && c.x1 <= Number(vb[1]) && c.y0 >= 0 && c.y1 <= Number(vb[2]), ejes[i]);
    });
    // sin solapes entre etiquetas
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i], b = cs[j];
      assert.ok(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0, a.texto + ' / ' + b.texto);
    }
  });
});

test('radarSvg: etiquetas bien formadas', () => {
  const s = radarSvg({ ejes: Object.keys(AREAS).map(k => AREAS[k].name), series: [{ valores: Object.keys(AREAS).map(() => 50), trazo: 'solido', color: '#000' }], tam: 300, etiqueta: 'x' });
  const abre = {}, cierra = {};
  (s.match(/<[a-z]+/g) || []).forEach(t => { const n = t.slice(1); abre[n] = (abre[n] || 0) + 1; });
  (s.match(/<\/[a-z]+>/g) || []).forEach(t => { const n = t.slice(2, -1); cierra[n] = (cierra[n] || 0) + 1; });
  (s.match(/<[a-z]+[^>]*\/>/g) || []).forEach(t => { const n = t.match(/<([a-z]+)/)[1]; cierra[n] = (cierra[n] || 0) + 1; });
  Object.keys(abre).forEach(n => assert.equal(abre[n], cierra[n] || 0, n));
});
