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
  // Tope de 3: las 2 fijas y, si hay brecha, la de brecha (si no, la de la línea).
  const full = tutorQuestions(r, gap, LINEAS[0], AREAS, RASGOS);
  assert.equal(full.length, 3);
  assert.ok(full[2].startsWith('Donde más me alejo del perfil del área'));
  assert.ok(!full.some(q => q.includes(LINEAS[0].title)));
  const conLinea = tutorQuestions(r, null, LINEAS[0], AREAS, RASGOS);
  assert.equal(conLinea.length, 3);
  assert.ok(conLinea[2].includes(LINEAS[0].title));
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
  assert.equal(q[2], 'Donde más me alejo del perfil del área es en exploración: ¿qué actividad me ayudaría con eso?');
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

test('radarSvg ajustado (pantalla): renglones de linea caracteres, lienzo ceñido y etiquetas sin encimarse', () => {
  const ejes = Object.keys(AREAS).map((k) => AREAS[k].name);
  const o = { ejes, series: [{ valores: [10, 20, 30, 40, 50, 60, 70, 80, 90], trazo: 'solido', color: '#000' }], tam: 88, fuente: 12, etiqueta: 'x' };
  const normal = radarSvg(o), aj = radarSvg(Object.assign({}, o, { linea: 11, ajustado: true }));
  const ancho = (s) => Number(/viewBox="0 0 ([\d.]+) /.exec(s)[1]);
  assert.ok(ancho(aj) < ancho(normal), ancho(aj) + ' < ' + ancho(normal));
  assert.ok(ancho(aj) <= 282, 'cabe a 320 px con etiquetas de 12: ' + ancho(aj));
  // Renglones: hasta 11 caracteres o la palabra más larga de la etiqueta; ningún texto se pierde.
  const tspans = (svg) => [...svg.matchAll(/<text [^>]*>(.*?)<\/text>/g)].map((m) => [...m[1].matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((t) => t[1]));
  tspans(aj).forEach((ls, i) => {
    assert.equal(ls.join(' '), ejes[i]);
    const tope = Math.max(11, ...ejes[i].split(' ').map((w) => w.length));
    ls.forEach((l) => assert.ok(l.length <= tope, l));
  });
  // Renglones equilibrados: sin una palabra corta sola («Calma ante la / incertidumbre», no «Calma ante / la / …»).
  const r6 = tspans(radarSvg({ ejes: SEIS, series: [], tam: 130, fuente: 12, linea: 11, ajustado: true, etiqueta: 'x' }));
  assert.deepEqual(r6[SEIS.indexOf('Calma ante la incertidumbre')], ['Calma ante la', 'incertidumbre']);
  r6.forEach((ls) => { if (ls.length > 1) ls.forEach((l) => assert.ok(l.length > 3, 'renglón suelto: ' + ls.join(' / '))); });
});

test('AREAS: cada área tiene un nombre corto para la telaraña en pantalla', () => {
  Object.keys(AREAS).forEach((k) => {
    assert.equal(typeof AREAS[k].corto, 'string', k);
    assert.ok(AREAS[k].corto.trim().length > 0, k);
    assert.ok(AREAS[k].corto.length < AREAS[k].name.length || AREAS[k].corto === AREAS[k].name, k);
  });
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

// ---- informeDoc ----
const { informeDoc, nombreLimpio, nombreArchivo } = require('../js/informe.js');
const { SETS, scoreAnswers } = require('../js/data-areas.js');
const perf = require('../js/data-perfiles.js');

const FUENTES = { AREAS, SETS, RASGOS, LINEAS, ESTACIONES, PERFILES: perf.PERFILES, REFS: perf.REFS, REFS_GENERALES: perf.REFS_GENERALES };
// En cada pregunta, la opción con más puntos para el área; a igualdad, la primera.
const keysFor = (area) => SETS[3].qs.map(q => {
  let best = 0;
  q.opts.forEach((o, i) => { if ((o.p[area] || 0) > (q.opts[best].p[area] || 0)) best = i; });
  return best;
});
const docDe = (o = {}) => informeDoc({ answers: keysFor('bak'), state: emptyState(), nombre: '', hoy: '2026-12-05', fuentes: FUENTES, ...o });
// Todo el texto de un nodo de pdfmake, en orden.
function textoDe(n) {
  if (n === null || n === undefined) return '';
  if (typeof n === 'string' || typeof n === 'number') return String(n);
  if (Array.isArray(n)) return n.map(textoDe).join(' ');
  if (typeof n !== 'object') return '';
  const partes = [];
  ['text', 'stack', 'ul', 'ol', 'columns'].forEach(k => { if (n[k] !== undefined) partes.push(textoDe(n[k])); });
  if (n.table) partes.push(textoDe(n.table.body));
  return partes.join(' ');
}
const nodo = (doc, id) => doc.content.find(n => n.id === id);
const txt = (doc, id) => textoDe(nodo(doc, id));
const IDS = ['portada', 'resumen', 's1', 's2', 's3', 's4', 's5', 's6', 's7'];

test('informeDoc: estructura, ids en orden y sin referencias si no hay', () => {
  const d = docDe();
  assert.equal(d.pageSize, 'LETTER');
  assert.equal(d.pageMargins, 71);
  assert.deepEqual(d.defaultStyle, { font: 'SourceSerif', fontSize: 10.5, lineHeight: 1.35 });
  assert.equal(d.info.title, 'Informe de orientación vocacional en computación');
  assert.equal(textoDe(d.footer(2, 5)), 'Mapa de áreas · Informe de orientación · página 2 de 5');
  assert.deepEqual(d.content.map(n => n.id), IDS);
  assert.ok(txt(d, 's7').includes('Las referencias bibliográficas de este informe están en revisión y se añadirán en una versión posterior.'));
  assert.ok(txt(d, 's1').startsWith('1. Resultados'));
  assert.ok(txt(d, 's2').startsWith('2. Perfil de la posición: ' + AREAS[scoreAnswers(keysFor('bak'), 3)[0].key].name));
  assert.ok(txt(d, 's7').startsWith('7. Método y límites'));
});

test('informeDoc: figuras en SVG con colores hex, pies y leyenda', () => {
  const d = docDe();
  const svgs = [];
  (function walk(n) { if (n && typeof n === 'object') { if (typeof n.svg === 'string') svgs.push(n.svg); Object.values(n).forEach(walk); } })(nodo(d, 's1'));
  assert.equal(svgs.length, 2);
  svgs.forEach(s => { assert.ok(!s.includes('currentColor') && !s.includes('var(')); assert.ok(s.includes('#B3261E')); });
  assert.ok(svgs[1].includes('#222222') && svgs[1].includes('stroke-dasharray'));
  const s1 = txt(d, 's1');
  assert.ok(s1.includes('Figura 1.') && s1.includes('Figura 2.'));
  const top = AREAS[scoreAnswers(keysFor('bak'), 3)[0].key].name;
  assert.ok(s1.includes('Línea continua: tus respuestas. Línea discontinua: perfil típico de ' + top + '.'));
});

test('informeDoc: sin nombre no hay «Preparado para»', () => {
  ['', '   '].forEach(nombre => assert.ok(!txt(docDe({ nombre }), 'portada').includes('Preparado para')));
});

test('informeDoc: el nombre va tal cual, recortado a 60', () => {
  const crudo = 'Ana <b>&</b> 😀' + 'x'.repeat(200);
  const limpio = nombreLimpio(crudo);
  assert.ok(limpio.length <= 60);
  assert.ok(limpio.startsWith('Ana <b>&</b> 😀'));
  assert.ok(txt(docDe({ nombre: crudo }), 'portada').includes('Preparado para ' + limpio));
});

test('nombreLimpio y nombreArchivo', () => {
  assert.equal(nombreLimpio('  Ana  '), 'Ana');
  assert.equal(nombreLimpio('   '), '');
  assert.equal(nombreLimpio(undefined), '');
  const s = nombreLimpio('x'.repeat(59) + '😀');
  assert.equal(s, 'x'.repeat(59));
  assert.equal(nombreLimpio('x'.repeat(58) + '😀'), 'x'.repeat(58) + '😀');
  assert.equal(nombreArchivo('2026-12-05'), 'informe-mapa-de-areas-2026-12-05.pdf');
});

test('informeDoc: Investigación como área #1', () => {
  const ans = keysFor('inv');
  assert.equal(scoreAnswers(ans, 3)[0].key, 'inv');
  const d = docDe({ answers: ans });
  assert.ok(txt(d, 's5').includes('Aún no tenemos una vacante de investigación'));
  assert.ok(txt(d, 's2').includes(AREAS.inv.name));
});

test('informeDoc: meta distinta de la sugerida', () => {
  const ranked = scoreAnswers(keysFor('bak'), 3);
  const sug = core.suggestLine(ranked, LINEAS).line;
  const meta = LINEAS.find(l => l.id !== sug);
  const d = docDe({ state: { ...emptyState(), goal: meta.id } });
  const s5 = txt(d, 's5');
  assert.ok(s5.includes(meta.title));
  assert.ok(s5.includes('El cuestionario sugiere también L'));
  const sl = LINEAS.find(l => l.id === sug);
  assert.ok(s5.includes('El cuestionario sugiere también L' + sl.n + ' ' + sl.title + ', ' + sl.company));
  meta.stations.forEach(id => assert.ok(s5.includes(ESTACIONES[id].name)));
});

test('informeDoc: sin meta usa la sugerida; estado vacío o nulo no falla', () => {
  const ranked = scoreAnswers(keysFor('bak'), 3);
  const sl = LINEAS.find(l => l.id === core.suggestLine(ranked, LINEAS).line);
  [emptyState(), null, undefined].forEach(state => {
    const d = docDe({ state });
    const s5 = txt(d, 's5');
    assert.ok(s5.includes('aún no empiezas esta línea'));
    assert.ok(s5.includes(sl.title));
    assert.ok(!s5.includes('El cuestionario sugiere también'));
  });
  const s = emptyState();
  itemIds(ESTACIONES[sl.stations[0]]).forEach(i => { s.items[i] = { b: 1 }; });
  const s5 = txt(docDe({ state: s }), 's5');
  assert.ok(!s5.includes('aún no empiezas esta línea') && s5.includes('Vista'));
});

test('informeDoc: s3 tiene 8 respuestas y marca las de «por qué te salió»', () => {
  const ans = keysFor('sec');
  const d = docDe({ answers: ans });
  const entradas = nodo(d, 's3').stack.filter(n => /^r\d$/.test(n.id || ''));
  assert.equal(entradas.length, 8);
  const why = core.whyAnswers(SETS[3], ans, scoreAnswers(ans, 3)[0].key);
  assert.equal(why.length, 2);
  entradas.forEach((e, i) => {
    const t = textoDe(e);
    assert.ok(t.includes(SETS[3].qs[i].q) && t.includes(SETS[3].qs[i].opts[ans[i]].c));
    assert.equal(t.includes('(por qué te salió)'), why.includes(i), 'pregunta ' + i);
  });
});

test('informeDoc: tabla de tres áreas, plan y preguntas', () => {
  const d = docDe();
  const ranked = scoreAnswers(keysFor('bak'), 3);
  const tabla = (function find(n) { if (!n || typeof n !== 'object') return null; if (n.table) return n; for (const v of Object.values(n)) { const r = find(v); if (r) return r; } return null; })(nodo(d, 's4'));
  assert.equal(tabla.table.body.length, 4);
  ranked.slice(0, 3).forEach((r, i) => assert.ok(textoDe(tabla.table.body[i + 1]).includes(AREAS[r.key].name)));
  const s5 = txt(d, 's5');
  ['A 30 días', 'A 60 días', 'A 90 días', AREAS[ranked[0].key].ask].forEach(x => assert.ok(s5.includes(x), x));
  assert.ok(txt(d, 's6').includes('¿Qué materias o proyectos de la carrera me acercan a ' + AREAS[ranked[0].key].name + '?'));
});

test('informeDoc: solo cita referencias de las áreas #1–#3 y generales, sin repetir, en APA', () => {
  const ans = keysFor('bak');
  const ranked = scoreAnswers(ans, 3).map(r => r.key);
  const REFS = {};
  const mkRef = (k, extra = {}) => { REFS[k] = { autor: 'Autor ' + k, anio: 2024, titulo: 'Título ' + k, editorial: 'Editorial ' + k, url: 'https://ejemplo.org/' + k, consultado: '2026-11-20', ...extra }; };
  ['a1', 'a2', 'b1', 'b2', 'c1', 'c2', 'z1', 'g1', 'g2'].forEach(k => mkRef(k));
  mkRef('g3', { editorial: undefined, autor: 'Organización G.' });
  const PERFILES = {};
  Object.keys(perf.PERFILES).forEach(k => { PERFILES[k] = { ...perf.PERFILES[k], refs: ['z1'] }; });
  PERFILES[ranked[0]].refs = ['a1', 'a2', 'g1'];
  PERFILES[ranked[1]].refs = ['b1', 'b2'];
  PERFILES[ranked[2]].refs = ['c1', 'c2'];
  const fuentes = { ...FUENTES, PERFILES, REFS, REFS_GENERALES: ['g1', 'g2', 'g3'] };
  const d = informeDoc({ answers: ans, state: emptyState(), nombre: '', hoy: '2026-12-05', fuentes });
  assert.deepEqual(d.content.map(n => n.id), [...IDS, 'refs']);
  const refs = txt(d, 'refs');
  assert.ok(refs.startsWith('Referencias'));
  const veces = (k) => refs.split('Título ' + k + '').length - 1;
  ['a1', 'a2', 'b1', 'c1', 'g1', 'g2', 'g3'].forEach(k => assert.equal(veces(k), 1, k));
  ['b2', 'c2', 'z1'].forEach(k => assert.equal(veces(k), 0, k));
  assert.ok(!txt(d, 's7').includes('en revisión'));
  // APA: Autor. (Año). *Título*. Editorial. Consultado el …, de URL
  const entrada = nodo(d, 'refs').stack.find(n => textoDe(n).includes('Título a1'));
  assert.ok(Array.isArray(entrada.text));
  assert.ok(entrada.text.some(p => p.text === 'Título a1' && p.italics === true));
  assert.equal(textoDe(entrada).replace(/\s+/g, ' '), 'Autor a1. (2024). Título a1 . Editorial a1. Consultado el 20 de noviembre de 2026, de https://ejemplo.org/a1');
  const g3 = textoDe(nodo(d, 'refs').stack.find(n => textoDe(n).includes('Título g3'))).replace(/\s+/g, ' ');
  assert.ok(g3.startsWith('Organización G. (2024). Título g3 . Consultado el'), g3);
  // citas en el texto: #1 en s2, #2 y #3 en la tabla, generales en s7
  assert.ok(txt(d, 's2').includes('(Autor a1, 2024)'));
  assert.ok(txt(d, 's4').includes('(Autor b1, 2024)') && txt(d, 's4').includes('(Autor c1, 2024)'));
  assert.ok(txt(d, 's7').includes('(Autor g2, 2024)'));
});

test('traitHighlights: dos más altos con empate por orden y brecha', () => {
  const h = core.traitHighlights(mk([50, 50, 50, 10, 10, 10]), mk([50, 50, 50, 10, 10, 90]));
  assert.deepEqual(h.top, ['per', 'cons']);
  assert.deepEqual(h.gap, { key: 'ia', diff: 80 });
  assert.equal(core.traitHighlights(mk([10, 20, 30, 40, 50, 60]), mk([10, 20, 30, 40, 50, 60])).gap, null);
  assert.deepEqual(core.traitHighlights(mk([10, 20, 30, 40, 50, 60]), mk([0, 0, 0, 0, 0, 0])).top, ['ia', 'inc']);
});

test('traitHighlights: la brecha nunca es uno de los dos rasgos en los que destacas', () => {
  // Investigación con 14441211: tú [25,17,46,37,37,44], el área [19,25,92,47,42,44]. Antes salía
  // «destacas en exploración y criterio frente a la IA. El área suele usar más exploración.»
  const da = require('../js/data-areas.js');
  const ans = [0, 3, 3, 3, 0, 1, 0, 0];
  const r = da.scoreAnswers(ans, 3);
  assert.equal(r[0].key, 'inv');
  const mine = da.traitScores(ans, 3), prof = da.areaTraitProfile('inv', 3);
  assert.deepEqual(mine.map(m => m.pct), [25, 17, 46, 37, 37, 44]);
  assert.deepEqual(prof.map(m => m.pct), [19, 25, 92, 47, 42, 44]);
  const h = core.traitHighlights(mine, prof);
  assert.deepEqual(h.top, ['exp', 'ia']);
  assert.equal(h.gap, null, 'exploración destaca: no puede ser la brecha, y ningún otro rasgo supera 25');
  assert.deepEqual(informeReading(r, mine, prof, AREAS, RASGOS).slice(1),
    ['En rasgos, destacas en exploración y criterio frente a la IA.', 'Tu perfil de rasgos se parece al del área.']);
  // Con otra brecha posible, se elige entre los cuatro restantes.
  assert.deepEqual(core.traitHighlights(mk([90, 80, 10, 10, 10, 10]), mk([100, 100, 50, 10, 10, 10])).gap, { key: 'exp', diff: 40 });
  // Sweep: ninguna trayectoria completa repite el rasgo.
  const qs = da.SETS[3].qs;
  const rec = (i, a) => {
    if (i === qs.length) {
      const rk = da.scoreAnswers(a, 3), m = da.traitScores(a, 3), hh = core.traitHighlights(m, da.areaTraitProfile(rk[0].key, 3));
      if (hh.gap) assert.ok(!hh.top.includes(hh.gap.key), a.join(''));
      return;
    }
    for (let o = 0; o < qs[i].opts.length; o++) rec(i + 1, a.concat(o));
  };
  rec(0, []);
});

test('informeDoc: resumen y pie de la figura 1', () => {
  const ans = keysFor('bak');
  const ranked = scoreAnswers(ans, 3);
  const a1 = AREAS[ranked[0].key].name;
  const da = require('../js/data-areas.js');
  const mine = da.traitScores(ans, 3), prof = da.areaTraitProfile(ranked[0].key, 3);
  const h = core.traitHighlights(mine, prof);
  const r = txt(docDe(), 'resumen');
  assert.ok(r.includes('de afinidad), seguido de ' + AREAS[ranked[1].key].name));
  const nom = (k) => RASGOS.find(x => x.key === k).nom;
  assert.ok(r.includes('destacas en ' + nom(h.top[0]) + ' y ' + nom(h.top[1])));
  assert.ok(h.gap, 'la muestra backend tiene brecha');
  assert.ok(r.includes(a1 + ' suele usar más ' + nom(h.gap.key) + '.'));
  assert.ok(!r.includes('el área suele usar más'));
  assert.ok(txt(docDe(), 's1').includes('Figura 1. Afinidad con las nueve áreas: para cada área, el porcentaje de sus puntos posibles que sumaron tus respuestas.'));
});

test('informeDoc: referencia sin url ni consultado no imprime undefined', () => {
  const ans = keysFor('bak');
  const k1 = scoreAnswers(ans, 3)[0].key;
  const REFS = {
    s1: { autor: 'Sin URL', anio: 2023, titulo: 'Título s1', editorial: 'Ed', consultado: '2026-11-20' },
    s2: { autor: 'Sin fecha', anio: 2022, titulo: 'Título s2', url: 'https://ejemplo.org/s2' },
    s3: { autor: 'Nada', anio: 2021, titulo: 'Título s3' }
  };
  const PERFILES = { ...perf.PERFILES, [k1]: { ...perf.PERFILES[k1], refs: ['s1', 's2', 's3'] } };
  const d = informeDoc({ answers: ans, state: emptyState(), nombre: '', hoy: '2026-12-05', fuentes: { ...FUENTES, PERFILES, REFS, REFS_GENERALES: [] } });
  const refs = txt(d, 'refs');
  assert.ok(!refs.includes('undefined'));
  const e = (t) => textoDe(nodo(d, 'refs').stack.find(n => textoDe(n).includes(t))).replace(/\s+/g, ' ');
  assert.equal(e('Título s1'), 'Sin URL. (2023). Título s1 . Ed. Consultado el 20 de noviembre de 2026.');
  assert.equal(e('Título s2'), 'Sin fecha. (2022). Título s2 . https://ejemplo.org/s2');
  assert.equal(e('Título s3'), 'Nada. (2021). Título s3 .');
});

test('informeDoc: el texto de las figuras se imprime a 8 pt o más', () => {
  ['bak', 'inv', 'con', 'ml'].forEach(area => {
    const figs = [];
    (function walk(n) { if (n && typeof n === 'object') { if (typeof n.svg === 'string') figs.push(n); Object.values(n).forEach(walk); } })(nodo(docDe({ answers: keysFor(area) }), 's1'));
    assert.equal(figs.length, 2);
    figs.forEach((f, i) => {
      const vbAncho = Number(/viewBox="0 0 ([\d.]+) /.exec(f.svg)[1]);
      const letra = Number(/font-size="([\d.]+)"/.exec(f.svg)[1]);
      const pt = letra * f.width / vbAncho;
      assert.ok(pt >= 8, area + ', figura ' + (i + 1) + ': ' + pt.toFixed(2) + ' pt');
    });
  });
});
