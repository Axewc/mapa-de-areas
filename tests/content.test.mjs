// Pruebas del contenido del hub: estaciones (js/data-estaciones.js) y líneas (js/data-lineas.js).
// Corren sobre lo que exista en ESTACIONES y LINEAS. Correr con: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ESTACIONES } = require('../js/data-estaciones.js');
const { LINEAS } = require('../js/data-lineas.js');
const { AREAS, GLOSS, SETS } = require('../js/data-areas.js');
const GETNET = require('./fixtures/getnet-preguntas.json');
const { glossHits } = require('../js/ui.js');
const { mapLayout, mapIssues, mapCrossings, mapOverlaps } = require('../js/core.js');

const ids = Object.keys(ESTACIONES);
const preguntas = (st) => [...st.steps.map(s => s.q), ...st.extra];
const todas = ids.flatMap(id => preguntas(ESTACIONES[id]).map(q => ({ ...q, st: id })));

test('cada estación: plain, why, 4 pasos con idea y pregunta, 2 extra, tarea y de 1 a 3 recursos https', () => {
  assert.ok(ids.length > 0);
  for (const id of ids) {
    const st = ESTACIONES[id];
    assert.equal(st.id, id, id);
    for (const k of ['name', 'plain', 'why']) assert.ok(typeof st[k] === 'string' && st[k].length > 2, id + '.' + k);
    assert.ok(st.plain.length > 20 && st.why.length > 20, id);
    assert.equal(st.steps.length, 4, id);
    st.steps.forEach((s, n) => {
      assert.ok(typeof s.idea === 'string' && s.idea.length > 20, id + ' paso ' + n);
      assert.ok(s.idea.length <= 280, id + ' paso ' + n + ' mide ' + s.idea.length);
      assert.ok(s.q && typeof s.q.q === 'string', id + ' paso ' + n);
    });
    assert.equal(st.extra.length, 2, id);
    assert.ok(st.task && st.task.n && st.task.d && st.task.t === '1 tarde', id);
    assert.ok(Array.isArray(st.res) && st.res.length >= 1 && st.res.length <= 3, id);
    st.res.forEach(r => { assert.ok(r.n, id); assert.match(r.u, /^https:\/\/\S+$/, id); });
  }
});

test('preguntas: 4 opciones, ok de 0 a 3, why de más de 20 caracteres', () => {
  for (const q of todas) {
    assert.ok(typeof q.q === 'string' && q.q.length > 10, q.st);
    assert.equal(q.opts.length, 4, q.st + ': ' + q.q);
    q.opts.forEach(o => assert.ok(typeof o === 'string' && o.length > 0, q.st));
    assert.equal(new Set(q.opts).size, 4, q.st + ': opciones repetidas');
    assert.ok(Number.isInteger(q.ok) && q.ok >= 0 && q.ok <= 3, q.st + ': ' + q.q);
    assert.ok(typeof q.why === 'string' && q.why.length > 20, q.st + ': ' + q.q);
  }
});

test('la longitud de las opciones no delata la respuesta correcta', () => {
  // sobre todas las preguntas: la correcta es la más larga en ≤ 40% y la más corta en ≤ 40%
  const isLongest = q => q.opts.every((o, i) => i === q.ok || o.length < q.opts[q.ok].length);
  const isShortest = q => q.opts.every((o, i) => i === q.ok || o.length > q.opts[q.ok].length);
  const L = todas.filter(isLongest).length, S = todas.filter(isShortest).length;
  assert.ok(L <= 0.4 * todas.length, 'la correcta es la más larga en ' + L + ' de ' + todas.length);
  assert.ok(S <= 0.4 * todas.length, 'la correcta es la más corta en ' + S + ' de ' + todas.length);
  // y tampoco va casi siempre en medio: si nunca es la más larga ni la más corta, descartar esas dos ayuda a adivinar
  assert.ok(L >= 0.1 * todas.length, 'la correcta es la más larga solo en ' + L + ' de ' + todas.length);
  assert.ok(S >= 0.1 * todas.length, 'la correcta es la más corta solo en ' + S + ' de ' + todas.length);
});

test('la correcta no siempre va en la misma posición dentro de cada estación', () => {
  // en cada estación, las 6 preguntas usan al menos 3 posiciones distintas
  for (const id of ids) assert.ok(new Set(preguntas(ESTACIONES[id]).map(q => q.ok)).size >= 3, id);
});

test('líneas: ids únicos, n consecutivos desde 1, areas válidas, URL https, seen AAAA-MM-DD', () => {
  assert.ok(LINEAS.length > 0);
  assert.equal(new Set(LINEAS.map(l => l.id)).size, LINEAS.length);
  LINEAS.forEach((l, i) => {
    assert.equal(l.n, i + 1, l.id);
    assert.equal(l.color, 'l' + l.n, l.id);
    for (const k of ['title', 'company', 'place', 'level', 'summary']) assert.ok(typeof l[k] === 'string' && l[k].length > 2, l.id + '.' + k);
    assert.ok(l.areas.length > 0 && l.areas.every(k => k in AREAS), l.id);
    assert.match(l.url, /^https:\/\/\S+$/, l.id);
    assert.match(l.seen, /^\d{4}-\d{2}-\d{2}$/, l.id);
    assert.ok(l.asks.length >= 3 && l.asks.length <= 5, l.id);
    assert.equal(new Set(l.stations).size, l.stations.length, l.id);
    if (l.note !== undefined) assert.ok(typeof l.note === 'string' && l.note.length > 5, l.id);
  });
});

test('L1 a L4: vacantes y estaciones de la tabla del spec', () => {
  const by = Object.fromEntries(LINEAS.map(l => [l.id, l]));
  const exp = {
    'edar-dev-jr': [['bak', 'web'], 'https://to.indeed.com/aatdz7r8llx4', ['git', 'datos', 'sql', 'apis', 'pruebas-auto']],
    'sears-datos-jr': [['dat'], 'https://to.indeed.com/aaldbdtkrfpw', ['hojas', 'datos', 'sql', 'tableros', 'indicadores']],
    'mvs-tester-jr': [['bak', 'web'], 'https://to.indeed.com/aa4ldtjsjhgg', ['casos-prueba', 'defectos', 'hojas', 'pruebas-auto']],
    'satori-cloud-jr': [['inf'], 'https://to.indeed.com/aadcj6rbvmmm', ['linux', 'nube', 'monitoreo', 'sql', 'git']]
  };
  Object.keys(exp).forEach((id, i) => {
    const l = by[id];
    assert.ok(l, id);
    assert.equal(l.n, i + 1, id);
    assert.equal(l.level, 'Para empezar', id);
    assert.equal(l.seen, '2026-11-10', id);
    assert.deepEqual([...l.areas], exp[id][0], id);
    assert.equal(l.url, exp[id][1], id);
    assert.deepEqual([...l.stations], exp[id][2], id);
  });
});

test('hay 38 estaciones y 12 líneas, en orden L1 a L12', () => {
  assert.equal(Object.keys(ESTACIONES).length, 38);
  assert.deepEqual(LINEAS.map(l => l.id), ['edar-dev-jr', 'sears-datos-jr', 'mvs-tester-jr', 'satori-cloud-jr', 'safe-soc', 'banorte-ds-jr', 'getnet-ai-deploy', 'liverpool-negocio-jr', 'mapfre-suscriptor-jr', 'clivi-growth-ai', 'toku-software-eng', 'nubank-ai-design']);
});

test('todas las áreas salvo inv tienen al menos una línea', () => {
  const cubiertas = new Set(LINEAS.flatMap(l => l.areas));
  Object.keys(AREAS).filter(k => k !== 'inv').forEach(k => assert.ok(cubiertas.has(k), k));
});

test('L8 y L9: vacantes y estaciones de la tabla del spec', () => {
  const by = Object.fromEntries(LINEAS.map(l => [l.id, l]));
  const exp = {
    'liverpool-negocio-jr': [8, ['con', 'web'], 'https://to.indeed.com/aapw7vcyjhrb', ['requerimientos', 'diagramas', 'agil', 'sql', 'hojas']],
    'mapfre-suscriptor-jr': [9, ['rsk'], 'https://to.indeed.com/aaj9dyj24vr8', ['hojas', 'estadistica', 'seguros', 'riesgo']]
  };
  for (const id of Object.keys(exp)) {
    const l = by[id];
    assert.ok(l, id);
    assert.equal(l.n, exp[id][0], id);
    assert.equal(l.level, 'Para empezar', id);
    assert.equal(l.seen, '2026-11-10', id);
    assert.deepEqual([...l.areas], exp[id][1], id);
    assert.equal(l.url, exp[id][2], id);
    assert.deepEqual([...l.stations], exp[id][3], id);
  }
  // la de MAPFRE avisa que pide una ingeniería afín e inglés B2
  assert.match(by['mapfre-suscriptor-jr'].note, /ingenier/i);
  assert.match(by['mapfre-suscriptor-jr'].note, /B2/);
});

test('L5 a L7: vacantes y estaciones de la tabla del spec', () => {
  const by = Object.fromEntries(LINEAS.map(l => [l.id, l]));
  const exp = {
    'safe-soc': [5, 'Meta a 2 años', ['sec', 'inf'], 'https://to.indeed.com/aabbr778kp7b', ['redes', 'linux', 'monitoreo', 'amenazas', 'incidentes']],
    'banorte-ds-jr': [6, 'Meta a 2 o 3 años', ['ml', 'dat'], 'https://to.indeed.com/aa2js7jv6y78', ['python', 'sql', 'estadistica', 'ml', 'llm', 'rag', 'evaluacion']],
    'getnet-ai-deploy': [7, 'Meta a 2 o 3 años', ['ml', 'bak', 'inf'], 'https://job-boards.eu.greenhouse.io/getnet/jobs/5019637101', ['agentes', 'multiagente', 'guardrails', 'mcp', 'observabilidad', 'rag', 'evaluacion']]
  };
  for (const id of Object.keys(exp)) {
    const l = by[id];
    assert.ok(l, id);
    assert.equal(l.n, exp[id][0], id);
    assert.equal(l.level, exp[id][1], id);
    assert.equal(l.seen, '2026-11-10', id);
    assert.deepEqual([...l.areas], exp[id][2], id);
    assert.equal(l.url, exp[id][3], id);
    assert.deepEqual([...l.stations], exp[id][4], id);
  }
});

test('L5 a L7 declaran la experiencia que piden', () => {
  for (const id of ['safe-soc', 'banorte-ds-jr', 'getnet-ai-deploy']) assert.match(LINEAS.find(l => l.id === id).note, /año/);
});

test('L10 a L12: vacantes y estaciones del diseño del 15 de noviembre', () => {
  const by = Object.fromEntries(LINEAS.map(l => [l.id, l]));
  const exp = {
    'clivi-growth-ai': [10, 'Para empezar', ['dat', 'ml'], 'https://www.linkedin.com/jobs/view/4481760468/', ['estadistica', 'experimentos', 'embudo', 'seo-geo', 'tableros']],
    'toku-software-eng': [11, 'Para empezar', ['web', 'bak'], 'https://jobs.ashbyhq.com/Toku/2ab175a3-eda8-48a4-bee0-4e1db97fa007', ['frontend', 'apis', 'sql', 'git', 'pruebas-auto', 'requerimientos']],
    'nubank-ai-design': [12, 'Meta a 4 o 5 años', ['ml', 'web'], 'https://jobs.ashbyhq.com/nubank/fac13a25-9ede-43a9-b644-ad0e2760cb6d', ['sistemas-diseno', 'llm', 'rag', 'costo-latencia', 'mcp', 'agentes', 'observabilidad']]
  };
  for (const id of Object.keys(exp)) {
    const l = by[id];
    assert.ok(l, id);
    assert.equal(l.n, exp[id][0], id);
    assert.equal(l.color, 'l' + exp[id][0], id);
    assert.equal(l.level, exp[id][1], id);
    assert.equal(l.seen, '2026-11-15', id);
    assert.deepEqual([...l.areas], exp[id][2], id);
    assert.equal(l.url, exp[id][3], id);
    assert.deepEqual([...l.stations], exp[id][4], id);
  }
  // Clivi se postula con Easy Apply de LinkedIn y pide buen inglés; Nubank es una meta y dice la experiencia que pide
  assert.match(by['clivi-growth-ai'].note, /Easy Apply/);
  assert.match(by['clivi-growth-ai'].note, /inglés/);
  assert.match(by['nubank-ai-design'].note, /año/);
  // la frase de meta a mediano plazo del resultado sale del nivel: todos son «Para empezar» o «Meta a …»
  for (const l of LINEAS) assert.match(l.level, /^(Para empezar|Meta a .+)$/, l.id);
});

test('las 21 preguntas de Getnet se conservan', () => {
  // tests/fixtures/getnet-preguntas.json guarda la pregunta y el texto de la opción correcta de las 21 preguntas
  // de la ruta vieja de Getnet. Cada una sigue en alguna estación, con la misma correcta. Los distractores y el why se pueden pulir.
  assert.equal(GETNET.length, 21);
  const todasQ = ids.flatMap(id => preguntas(ESTACIONES[id]));
  for (const { q, correct } of GETNET) {
    const got = todasQ.find(x => x.q === q);
    assert.ok(got, 'falta «' + q + '»');
    assert.equal(got.opts[got.ok], correct, q);
  }
  const enGetnet = ['agentes', 'multiagente', 'evaluacion', 'guardrails', 'rag', 'mcp', 'observabilidad'].flatMap(id => preguntas(ESTACIONES[id]).map(x => x.q));
  for (const { q } of GETNET) assert.ok(enGetnet.includes(q), 'no está en una estación de Getnet: «' + q + '»');
});

// El mapa tiene dos trazos: vertical ('v': map, bends, badge; 360 de ancho) y horizontal ('h': mapH, bendsH, badgeH; 760).
// Las mismas reglas valen para los dos.
for (const v of ['v', 'h']) {
  const W = v === 'h' ? 760 : 360;
  const M = v === 'h' ? 'mapH' : 'map', B = v === 'h' ? 'bendsH' : 'bends', BG = v === 'h' ? 'badgeH' : 'badge';
  const T = '[' + v + '] ';
  const lay = () => mapLayout(LINEAS, ESTACIONES, v);

  test(T + 'cada estación de cada línea existe y tiene coordenadas dentro del lienzo (16 ≤ x ≤ ' + (W - 16) + ', y ≥ 16)', () => {
    for (const l of LINEAS) {
      assert.ok(l[M], l.id + ': falta ' + M);
      assert.deepEqual(Object.keys(l[M]).sort(), [...l.stations].sort(), l.id + ': ' + M + ' y stations no coinciden');
      for (const s of l.stations) {
        assert.ok(ESTACIONES[s], l.id + ': falta la estación ' + s);
        const c = l[M][s];
        assert.ok(Array.isArray(c) && (c.length === 2 || c.length === 3), l.id + '.' + s);
        assert.ok(c[0] >= 16 && c[0] <= W - 16 && c[1] >= 16, l.id + '.' + s + ' fuera del lienzo');
        if (c.length === 3) assert.ok(['l', 'r', 't', 'b'].includes(c[2]), l.id + '.' + s);
      }
    }
  });

  test(T + 'una estación compartida tiene las mismas coordenadas en todas sus líneas', () => {
    const pos = {};
    for (const l of LINEAS) for (const s of l.stations) {
      const c = l[M][s], k = c[0] + ',' + c[1] + ',' + (c[2] || 'r');
      if (s in pos) assert.equal(k, pos[s], s + ' en ' + l.id); else pos[s] = k;
    }
  });

  test(T + 'dos estaciones distintas quedan al menos a 44 px (un objetivo táctil cada una)', () => {
    const pos = {};
    for (const l of LINEAS) for (const s of l.stations) pos[s] = l[M][s];
    const ks = Object.keys(pos);
    for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
      const a = pos[ks[i]], b = pos[ks[j]];
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) >= 44, ks[i] + ' y ' + ks[j]);
    }
  });

  test(T + 'insignia «L#»: si la línea trae ' + BG + ', es [x, y] y queda pegada a su primera estación (a 20 o menos de su marcador)', () => {
    // 20 = lo que mide un renglón de etiqueta con su margen: la insignia puede quedar detrás de la etiqueta, no más lejos.
    const L = lay();
    for (const l of LINEAS) {
      if (v === 'h') assert.ok(l[BG] !== undefined, l.id + ': falta ' + BG);
      if (l[BG] === undefined) continue;
      assert.ok(Array.isArray(l[BG]) && l[BG].length === 2 && l[BG].every((n) => typeof n === 'number' && Number.isFinite(n)), l.id + '.' + BG);
      const b = L.badges.find((x) => x.line === l.id).box, s = L.byId[l.stations[0]];
      const dx = Math.max(0, b.x0 - (s.x + s.w / 2), (s.x - s.w / 2) - b.x1);
      const dy = Math.max(0, b.y0 - (s.y + s.h / 2), (s.y - s.h / 2) - b.y1);
      assert.ok(Math.hypot(dx, dy) <= 20, l.id + ': la insignia queda a ' + Math.hypot(dx, dy).toFixed(1) + ' de ' + s.id);
    }
  });

  test(T + 'mapa de metro: todos los tramos van en horizontal, vertical o a 45°', () => {
    const L = lay();
    for (const id in L.paths) for (const sg of L.paths[id]) {
      const dx = Math.abs(sg[2] - sg[0]), dy = Math.abs(sg[3] - sg[1]);
      assert.ok(dx < 0.01 || dy < 0.01 || Math.abs(dx - dy) < 0.01, id + ': ' + sg.map((n) => n.toFixed(1)).join(','));
    }
  });

  test(T + B + ': cada clave es un tramo de su línea, vale «d» o «s» y un tramo compartido tiene el mismo quiebre en todas', () => {
    const seen = {};
    for (const l of LINEAS) {
      const keys = new Set(l.stations.slice(1).map((s, i) => [l.stations[i], s].sort().join('|')));
      for (const [k, val] of Object.entries(l[B] || {})) {
        assert.ok(keys.has(k), l.id + ': ' + k + ' no es un tramo de la línea');
        assert.ok(val === 'd' || val === 's', l.id + '.' + k);
      }
      for (const k of keys) {
        const val = (l[B] || {})[k] || 'd';
        if (k in seen) assert.equal(val, seen[k], k + ' en ' + l.id); else seen[k] = val;
      }
    }
  });

  test(T + 'mapa sin vías encimadas: dos tramos distintos no corren sobre la misma recta (salvo al salir juntos de una estación, 30 o menos)', () => {
    assert.deepEqual(mapOverlaps(lay(), LINEAS, 30), []);
  });

  test(T + 'mapa poco enredado: a lo más 3 cruces entre tramos', () => {
    const c = mapCrossings(lay(), LINEAS);
    assert.ok(c.length <= 3, c.join('; '));
  });

  test(T + 'mapa legible: ninguna etiqueta se encima con otra, con una estación o con una línea', () => {
    assert.deepEqual(mapIssues(lay(), 44), []);
  });
}

test('cada estación aparece en alguna línea', () => {
  const usadas = new Set(LINEAS.flatMap(l => l.stations));
  for (const id of ids) assert.ok(usadas.has(id), id);
});

test('el trazo horizontal es más ancho que alto', () => {
  const h = mapLayout(LINEAS, ESTACIONES, 'h');
  assert.ok(h.height <= 440, 'alto ' + h.height);
});

test('centro con aire: en el trazo vertical, git, sql, datos y pruebas-auto quedan a 56 o más entre sí', () => {
  const pos = {};
  for (const l of LINEAS) for (const s of l.stations) pos[s] = l.map[s];
  const c = ['git', 'sql', 'datos', 'pruebas-auto'];
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
    const a = pos[c[i]], b = pos[c[j]], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    assert.ok(d >= 56, c[i] + ' y ' + c[j] + ' a ' + d.toFixed(1));
  }
});

test('términos técnicos en el glosario', () => {
  ['sql', 'api', 'git', 'linux', 'terminal', 'log', 'json'].forEach(k => assert.ok(GLOSS.some(g => g[1] === k), k));
});

test('el glosario no repite claves', () => {
  const keys = GLOSS.map(g => g[1]);
  assert.equal(new Set(keys).size, keys.length);
  GLOSS.forEach(g => assert.equal(g[1], g[1].toLowerCase(), g[0]));
});

test('glossHits: la clave cuenta solo como palabra completa', () => {
  const hit = (t, k) => glossHits([t], GLOSS).some(g => g[1] === k);
  assert.ok(!hit('un candado digital', 'git'));
  assert.ok(hit('git push', 'git'));
  assert.ok(!hit('el catálogo de comercios', 'log'));
  assert.ok(!hit('logran entrar al sistema', 'log'));
  assert.ok(hit('revisa los logs del servidor', 'log'));
  assert.ok(hit('las APIs del banco', 'api'));
  assert.ok(!hit('una hoja excelente', 'excel'));
  assert.ok(hit('COUNT(*) cuenta filas', 'count('));
  assert.ok(hit('BUSCARX devuelve #N/D', '#n/d'));
  assert.ok(hit('WHERE area = 1', 'where') && !hit('somewhere else', 'where') && !hit('nowhere', 'where'));
  assert.ok(hit('la precisión de 90%', 'precisión') && hit('permisos mínimos', 'permisos mínimos') && hit('con el mínimo permiso', 'mínimo permiso'));
  assert.ok(hit('usa CONTAR.SI.CONJUNTO', 'contar.si'));
  const g = [['Uno', 'a.b', 'x'], ['Dos', 'c+d', 'y']];
  assert.deepEqual(glossHits(['axb y c+d'], g).map(x => x[0]), ['Dos']);
});

test('cada estación tiene en el glosario sus términos', () => {
  const need = {
    git: ['git', 'commit', 'branch', 'pull request'], datos: ['llave primaria', 'llave foránea', 'null'],
    sql: ['select', 'where', 'join', 'group by', 'having', 'distinct'], apis: ['endpoint', 'métodos http', 'código de estado', 'json'],
    'pruebas-auto': ['prueba unitaria', 'pytest', 'mock', 'regresión'], hojas: ['buscarx', 'contar.si', 'sumar.si', 'tabla dinámica', 'función espacios'],
    tableros: ['power query', 'segmentación', 'visual de tarjeta'], indicadores: ['rotación', 'ausentismo', 'plantilla'],
    'casos-prueba': ['partición de equivalencia', 'valores límite'], defectos: ['severidad', 'log'],
    linux: ['linux', 'terminal', 'grep', 'systemctl', 'df -h', 'free -h', 'comando top'], nube: ['mínimo permiso', 'ec2', 'de iam', 'rds', 'aws cli', 'región de aws'],
    monitoreo: ['cloudwatch', 'métrica', 'saturación', 'sre'],
    redes: ['dirección ip', 'puerto', 'dns', 'firewall', 'tcp', 'dominio'], amenazas: ['vulnerabilidad', 'cve', 'phishing', 'parche', 'nvd', 'dominio'],
    incidentes: ['incidente', 'contención', 'falso positivo', 'siem'], python: ['python', 'pandas', 'dataframe'],
    estadistica: ['mediana', 'desviación estándar', 'correlación', 'valor p'],
    ml: ['aprendizaje supervisado', 'precisión', 'recall', 'sobreajuste', 'conjunto de prueba', 'feature engineering', 'shap', 'interpretabilidad'],
    llm: ['llm', 'token', 'embedding', 'prompt', 'ia generativa', 'agéntica'], rag: ['chunk', 'bm25', 'embedding'],
    evaluacion: ['conjunto de evaluación', 'regresión', 'rúbrica'], agentes: ['agente', 'flujo fijo'],
    multiagente: ['orquestador'], guardrails: ['inyección de instrucciones', 'pydantic'], mcp: ['permisos mínimos', 'mcp', 'servidor mcp'],
    observabilidad: ['traza', 'opentelemetry', 'latencia'],
    requerimientos: ['requerimiento', 'no funcional', 'historia de usuario', 'criterios de aceptación', 'análisis de impacto', 'usuarios funcionales', 'sistemas legados'],
    diagramas: ['diagrama de flujo', 'bpmn', 'carril', 'uml', 'caso de uso', 'actor', 'diagrama de secuencia', 'draw.io'],
    agil: ['ágil', 'incremento', 'scrum', 'sprint', 'backlog', 'product owner', 'scrum master', 'daily scrum', 'retrospectiva', 'kanban', 'trabajo en curso'],
    seguros: ['póliza', 'prima', 'suma asegurada', 'deducible', 'coaseguro', 'siniestro', 'exclusiones', 'endoso', 'reaseguro', 'ramo de daños', 'suscripción'],
    riesgo: ['frecuencia y severidad', 'severidad', 'pérdida esperada', 'prima de riesgo', 'exposición', 'cúmulo', 'modelo catastrófico', 'zona de lago', 'monte carlo'],
    experimentos: ['prueba a/b', 'grupo de control', 'tamaño de muestra', 'métrica de protección'],
    embudo: ['embudo', 'lead', 'conversión', 'orgánico', 'ingreso por visita'],
    'seo-geo': ['seo', 'geo', 'rastrear', 'indexar', 'robots.txt', 'search console', 'palabras clave'],
    frontend: ['frontend', 'html', 'css', 'javascript', 'componente', 'vue', 'props', 'reactiva', 'typescript'],
    'sistemas-diseno': ['sistema de diseño', 'token', 'componente', 'accesibilidad', 'storybook'],
    'costo-latencia': ['token', 'latencia', 'límites de tasa', 'espera exponencial', 'retry-after', 'streaming', 'caché']
  };
  for (const id of Object.keys(need)) {
    assert.ok(ESTACIONES[id], 'la estación «' + id + '» de la lista no existe');
    const keys = glossHits([JSON.stringify(ESTACIONES[id])], GLOSS).map(g => g[1]);
    need[id].forEach(k => assert.ok(keys.includes(k), id + ': ' + k));
  }
});

test('«where», «precisión», «permisos mínimos» y «mínimo permiso» solo aparecen donde se usan', () => {
  const esperado = { where: ['sql'], 'precisión': ['ml'], 'mínimo permiso': ['nube'], 'permisos mínimos': ['mcp'] };
  for (const k of Object.keys(esperado)) {
    const donde = ids.filter(id => glossHits([JSON.stringify(ESTACIONES[id])], GLOSS).some(g => g[1] === k));
    assert.deepEqual(donde, esperado[k], k);
  }
});

// Vistas previas por enlace (tools/generar-compartir.mjs): r/, s/, l/ y og/ se generan y se commitean.
const fs = require('node:fs');
const path = require('node:path');
const { SITE_URL, shareUrl, lineForArea } = require('../js/core.js');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const unesc = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const metaOf = (html, prop) => {
  const m = new RegExp('<meta (?:property|name)="' + prop + '" content="([^"]*)">').exec(html);
  return m ? unesc(m[1]) : null;
};
const previews = [
  ...Object.keys(AREAS).filter(id => lineForArea(id, LINEAS) !== null).map(id => ({ kind: 'r', id, title: AREAS[id].name, desc: AREAS[id].short })),
  ...ids.map(id => ({ kind: 's', id, title: 'Sello: ' + ESTACIONES[id].name, desc: ESTACIONES[id].plain })),
  ...LINEAS.map(l => ({ kind: 'l', id: l.id, title: 'L' + l.n + ' · ' + l.title + ' · ' + l.company, desc: l.summary }))
];

test('vistas previas: una página y una imagen por área con línea, estación y línea', () => {
  assert.equal(previews.length, Object.keys(AREAS).filter(id => lineForArea(id, LINEAS) !== null).length + ids.length + LINEAS.length);
  for (const p of previews) {
    const ref = p.kind + '-' + p.id;
    const file = path.join(ROOT, p.kind, p.id + '.html');
    assert.ok(fs.existsSync(file), file);
    const html = fs.readFileSync(file, 'utf8');
    assert.match(html, /^<!doctype html>/i, ref);
    assert.ok(html.includes('<html lang="es-MX">'), ref);
    assert.ok(html.includes('<meta name="robots" content="noindex">'), ref);
    assert.equal(metaOf(html, 'og:title'), p.title, ref);
    assert.equal(metaOf(html, 'og:description'), p.desc, ref);
    assert.ok(metaOf(html, 'og:title').length > 0, ref);
    assert.equal(metaOf(html, 'og:image'), SITE_URL + '/og/' + ref + '.png', ref);
    assert.equal(metaOf(html, 'og:image:width'), '1200', ref);
    assert.equal(metaOf(html, 'og:image:height'), '630', ref);
    assert.equal(metaOf(html, 'og:image:alt'), p.title, ref);
    assert.equal(metaOf(html, 'twitter:image'), SITE_URL + '/og/' + ref + '.png', ref);
    assert.equal(metaOf(html, 'og:url'), shareUrl({ kind: p.kind, id: p.id }), ref);
    assert.equal(metaOf(html, 'og:type'), 'website', ref);
    assert.equal(metaOf(html, 'og:locale'), 'es_MX', ref);
    assert.equal(metaOf(html, 'twitter:card'), 'summary_large_image', ref);
    assert.ok(html.includes('<meta http-equiv="refresh" content="0; url=/?ref=' + ref + '">'), ref);
    assert.ok(html.includes('<a href="/?ref=' + ref + '">'), ref);
    assert.ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(html), 'sin correos: ' + ref);
    const png = fs.readFileSync(path.join(ROOT, 'og', ref + '.png'));
    assert.equal(png.slice(1, 4).toString(), 'PNG', ref);
    assert.equal(png.readUInt32BE(16), 1200, ref);
    assert.equal(png.readUInt32BE(20), 630, ref);
  }
});

test('vistas previas: no sobra ningún archivo en r/, s/, l/ ni og/', () => {
  for (const kind of ['r', 's', 'l']) {
    const want = previews.filter(p => p.kind === kind).map(p => p.id + '.html').sort();
    assert.deepEqual(fs.readdirSync(path.join(ROOT, kind)).sort(), want, kind);
  }
  const want = previews.map(p => p.kind + '-' + p.id + '.png').sort();
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'og')).sort(), want);
});

test('vercel.json es JSON con cleanUrls', () => {
  assert.equal(JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')).cleanUrls, true);
});

test('cada opción v3 tiene una lectura c', () => {
  const vistas = new Set();
  let total = 0;
  SETS[3].qs.forEach((q, i) => q.opts.forEach((o, j) => {
    const donde = 'v3 pregunta ' + (i + 1) + ' opción ' + (j + 1);
    assert.equal(typeof o.c, 'string', donde + ': falta c');
    assert.ok(o.c.length >= 80 && o.c.length <= 180, donde + ': c mide ' + o.c.length);
    assert.ok(!/\b(eres|no sirves|deberías|mal)\b/i.test(o.c), donde + ': c suena a veredicto');
    assert.ok(!vistas.has(o.c), donde + ': c repetida');
    vistas.add(o.c);
    total++;
  }));
  assert.ok(total > 0);
});

// Perfiles por área (js/data-perfiles.js). Las referencias están pendientes de verificar:
// con REFS_PENDIENTES en true se aceptan 0 refs; en false cada área necesita de 1 a 3.
const cargaPerfiles = () => require('../js/data-perfiles.js');
const sinAcentos = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const hoyISO = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};

test('data-perfiles.js exporta PERFILES, REFS, REFS_GENERALES y REFS_PENDIENTES', () => {
  const m = cargaPerfiles();
  assert.equal(typeof m.PERFILES, 'object');
  assert.equal(typeof m.REFS, 'object');
  assert.ok(Array.isArray(m.REFS_GENERALES));
  assert.ok('REFS_PENDIENTES' in m);
});

test('REFS_PENDIENTES es booleano', () => {
  assert.equal(typeof cargaPerfiles().REFS_PENDIENTES, 'boolean');
});

test('PERFILES tiene las 9 áreas con todos los campos', () => {
  const { PERFILES, REFS_PENDIENTES } = cargaPerfiles();
  assert.deepEqual(Object.keys(PERFILES).sort(), Object.keys(AREAS).sort());
  for (const k of Object.keys(AREAS)) {
    const p = PERFILES[k];
    for (const campo of ['dia', 'equipo', 'exito', 'cansa', 'ia']) {
      assert.equal(typeof p[campo], 'string', k + '.' + campo);
      assert.ok(p[campo].trim().length > 0, k + '.' + campo + ' vacío');
    }
    for (const lista of ['blandas', 'tecnicas']) {
      assert.ok(Array.isArray(p[lista]), k + '.' + lista);
      assert.ok(p[lista].length >= 4 && p[lista].length <= 5, k + '.' + lista + ' tiene ' + p[lista].length);
      for (const h of p[lista]) {
        assert.ok(typeof h.n === 'string' && h.n.trim().length > 0, k + '.' + lista + ': n vacío');
        assert.ok(typeof h.d === 'string' && h.d.trim().length > 0, k + '.' + lista + ': d vacío en ' + h.n);
      }
    }
    assert.ok(Array.isArray(p.refs), k + '.refs');
    assert.ok(p.refs.length <= 3, k + '.refs tiene ' + p.refs.length);
    if (REFS_PENDIENTES === false) assert.ok(p.refs.length >= 1, k + '.refs vacío sin referencias pendientes');
  }
});

test('cada ref de PERFILES y REFS_GENERALES existe en REFS', () => {
  const { PERFILES, REFS, REFS_GENERALES, REFS_PENDIENTES } = cargaPerfiles();
  if (REFS_PENDIENTES === false) assert.ok(REFS_GENERALES.length >= 1, 'REFS_GENERALES vacío');
  const claves = [...REFS_GENERALES, ...Object.values(PERFILES).flatMap(p => p.refs)];
  for (const c of claves) assert.ok(Object.prototype.hasOwnProperty.call(REFS, c), 'falta REFS.' + c);
});

test('REFS: url https, anio numérico o "s. f.", consultado con formato AAAA-MM-DD y no futuro', () => {
  const { REFS } = cargaPerfiles();
  const hoy = hoyISO();
  for (const [k, r] of Object.entries(REFS)) {
    assert.ok(typeof r.autor === 'string' && r.autor.length > 0, k + ': autor');
    assert.ok(typeof r.titulo === 'string' && r.titulo.length > 0, k + ': titulo');
    assert.ok(/^https:\/\//.test(r.url), k + ': url');
    assert.ok(typeof r.anio === 'number' || r.anio === 's. f.', k + ': anio');
    assert.match(r.consultado, /^\d{4}-\d{2}-\d{2}$/, k + ': consultado');
    assert.ok(r.consultado <= hoy, k + ': consultado en el futuro');
  }
});

test('las técnicas de cada área con línea comparten al menos una palabra clave con los asks de sus líneas', () => {
  const { PERFILES } = cargaPerfiles();
  for (const k of Object.keys(AREAS)) {
    const lineas = LINEAS.filter(l => l.areas.includes(k));
    if (lineas.length === 0) continue;
    const asks = sinAcentos(lineas.flatMap(l => l.asks).join(' '));
    const coincide = PERFILES[k].tecnicas.some(t =>
      sinAcentos(t.n).split(/[^a-z0-9]+/).filter(w => w.length >= 5).some(w => asks.includes(w)));
    assert.ok(coincide, k + ': ninguna técnica coincide con los asks de sus líneas');
  }
});
