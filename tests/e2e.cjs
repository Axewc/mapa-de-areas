// Prueba de flujo del hub con Playwright y un Supabase falso (primera visita, sesión, mapa, cuenta, cuestionario, vista docente y revisión visual).
// Correr con: node tests/e2e.cjs   (capturas: SHOTS_DIR=/ruta node tests/e2e.cjs)
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { ESTACIONES } = require('../js/data-estaciones.js');
const { todayYmd, addDays, weekKey, suggestLine, whyAnswers, lineForArea, informeReading } = require('../js/core.js');
const { scoreAnswers, SETS, AREAS, RASGOS, traitScores, areaTraitProfile } = require('../js/data-areas.js');
const { LINEAS } = require('../js/data-lineas.js');

const INDEX_URL = 'file://' + path.resolve(__dirname, '../index.html');
const FAKE = fs.readFileSync(path.join(__dirname, 'fake-supabase.js'), 'utf8');
const SB_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';
const KEY = 'mapa.v2';
const SYNC_FAIL = 'No se pudo sincronizar. Tu progreso sigue en este dispositivo.';

// Three.js para el mapa 3D: se sirve desde una copia local (no desde jsdelivr). Se busca en THREE_JS, en la caché de
// la carpeta temporal o se baja una vez del registro de npm. Sin copia, el CDN se bloquea y el mapa se queda en 2D.
const THREE_URL = /cdn\.jsdelivr\.net\/npm\/three@0\.159\.0\/build\/three\.min\.js/;
let THREE_SRC;
function threeSource() {
  if (THREE_SRC !== undefined) return THREE_SRC;
  const os = require('node:os');
  const cache = path.join(os.tmpdir(), 'three-0.159.0.min.js');
  const tries = [process.env.THREE_JS, cache].filter(Boolean);
  for (const f of tries) if (fs.existsSync(f)) return (THREE_SRC = fs.readFileSync(f, 'utf8'));
  try {
    const { execSync } = require('node:child_process');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'three-'));
    execSync('npm pack three@0.159.0 --silent', { cwd: dir, stdio: 'pipe' });
    execSync('tar xzf three-0.159.0.tgz package/build/three.min.js', { cwd: dir, stdio: 'pipe' });
    fs.copyFileSync(path.join(dir, 'package/build/three.min.js'), cache);
    return (THREE_SRC = fs.readFileSync(cache, 'utf8'));
  } catch (e) {
    return (THREE_SRC = null);
  }
}

async function setupRoutes(page) {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.route(SB_URL, (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: FAKE }));
  const three = threeSource();
  await page.route(THREE_URL, (r) => (three ? r.fulfill({ status: 200, contentType: 'application/javascript', body: three }) : r.abort()));
}

const noHScroll = () => document.documentElement.scrollWidth <= window.innerWidth;

// Abre el sitio. Por defecto sin sesión (la primera visita normal).
// opts: { seed, seedJson (texto JSON del seed, para llaves como «__proto__»), session, admin, failSync, failQuiz, slowSync (ms), failDelete, noStorage, local, quiz, clock (fecha fija), motion, query (texto que se añade a la URL, p. ej. '?ref=r-dat'), url }.
// `url`: otra dirección para index.html (el informe se prueba por http, porque pdfmake baja las fuentes con XHR).
// `local` es el texto que se guarda en localStorage antes de cargar (null: no se toca); `quiz`, lo mismo para «mapa.quiz».
// Sin `motion`, la página prefiere movimiento reducido: las transiciones entre pantallas terminan en uno o dos cuadros.
async function openHome(context, opts) {
  const o = opts || {};
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setupRoutes(page);
  await page.addInitScript((a) => {
    window.__seed = Object.assign({}, a.seedJson ? JSON.parse(a.seedJson) : (a.seed || {}), a.session ? { session: true } : {});
    if (a.admin) window.__fakeAdmin = true;
    if (a.failSync) window.__failSync = true;
    if (a.failQuiz) window.__failQuiz = true;
    if (a.local !== null && a.local !== undefined && !sessionStorage.getItem('e2e.seeded')) {
      localStorage.setItem(a.key, a.local);
      sessionStorage.setItem('e2e.seeded', '1');
    }
    if (a.quiz !== null && !sessionStorage.getItem('e2e.quiz')) {
      localStorage.setItem('mapa.quiz', a.quiz);
      sessionStorage.setItem('e2e.quiz', '1');
    }
    if (a.slowSync) window.__slowSync = a.slowSync;
    if (a.failDelete) window.__failDelete = true;
    if (a.noStorage) Storage.prototype.setItem = function () { throw new Error('cuota'); }; // localStorage no disponible
  }, { seed: o.seed, seedJson: o.seedJson || null, session: !!o.session, admin: !!o.admin, failSync: !!o.failSync, failQuiz: !!o.failQuiz, slowSync: o.slowSync || 0, failDelete: !!o.failDelete, noStorage: !!o.noStorage,
    local: o.local === undefined ? null : o.local, quiz: o.quiz === undefined ? null : o.quiz, key: KEY });
  if (!o.motion) await page.emulateMedia({ reducedMotion: 'reduce' });
  if (o.clock) await page.clock.setFixedTime(new Date(o.clock));
  await page.goto((o.url || INDEX_URL) + (o.query || ''));
  await page.waitForSelector('#s-entrada:not([hidden]), #s-hoy:not([hidden]), #s-descubre:not([hidden]), #s-result:not([hidden])');
  return { page, errors };
}

const localState = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);

// Estado con todos los ítems de todas las estaciones en caja 5 y repaso futuro: no queda nada nuevo ni pendiente.
function allDoneState() {
  const due = addDays(todayYmd(), 20);
  const items = {};
  Object.keys(ESTACIONES).forEach((id) => { for (let n = 0; n < 6; n++) items[id + '.' + n] = { b: 5, due, t: 1 }; });
  return { v: 2, goal: 'edar-dev-jr', goalT: 1, items, days: {} };
}

// Estado con algo de avance para la revisión visual: Git visitada, Datos empezada, días cumplidos en la semana.
function progressState(goal) {
  const today = todayYmd();
  const items = {};
  for (let n = 0; n < 6; n++) items['git.' + n] = { b: 2, due: addDays(today, 2), t: 1 };
  for (let n = 0; n < 2; n++) items['datos.' + n] = { b: 1, due: today, t: 1 };
  items['sql.0'] = { b: 1, due: addDays(today, 1), t: 1 };
  const days = {};
  const mon = weekKey(today);
  for (let d = mon; d < today; d = addDays(d, 1)) days[d] = { xp: 64, done: true };
  return { v: 2, goal: goal || 'edar-dev-jr', goalT: 1, items, days };
}

const SHOTS = process.env.SHOTS_DIR || null;

// Sesión: pasa la idea (si la hay) con Enter y responde la pregunta con la tecla de la correcta o de otra.
// Devuelve el ítem, el texto de la retroalimentación y la etiqueta. No avanza: eso lo hace nextCard.
async function answerCard(page, right) {
  await page.waitForSelector('#s-sesion .ses-card');
  if (await page.locator('#s-sesion .ses-card.idea').count()) {
    await page.keyboard.press('Enter');
    await page.waitForSelector('#s-sesion .ses-card.question');
  }
  const item = await page.getAttribute('#s-sesion .ses-card', 'data-item');
  const ok = await page.evaluate((id) => getQuestion(ESTACIONES, id).ok, item);
  await page.keyboard.press(String(right ? ok + 1 : ((ok + 1) % 4) + 1));
  await page.waitForSelector('#s-sesion .fb:not(:empty)');
  return { item, ok, fb: await page.textContent('#s-sesion .fb'), tag: await page.textContent('#s-sesion .ses-tag') };
}
async function nextCard(page) {
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('#s-sesion .fb:not(:empty)'));
}
// Termina la sesión respondiendo todo bien.
async function finishAllRight(page) {
  const seen = [];
  while (!(await page.locator('#s-sesion .session-end').count())) {
    seen.push(await answerCard(page, true));
    await nextCard(page);
  }
  return seen;
}

// Revisión visual de todas las pantallas a un tamaño y un tema: entrada, Elegir meta (primera visita), Hoy (con avance y la
// tarjeta del cuestionario), Yo (sin cuenta y con cuenta), Elegir meta (cambiar de meta), Mapa, Línea, Estación (con el atajo y
// después de él), Sesión (idea, pregunta, acierto, error), Cierre, Descubre vacío, pregunta 1, resultado (cerrado, abierto, con
// cuenta, con Investigación primero y con una línea «Meta a …»), Mis respuestas y Vista docente. En cada una verifica que no
// haya scroll horizontal y, con SHOTS_DIR, guarda {ancho}-{tema}-{pantalla}.png. Los errores de JS de cada página fallan la prueba.
async function visualPass(browser, viewport, colorScheme) {
  const tag = viewport.width + '-' + colorScheme;
  const BOARD_SCREENS = ['entrada', 'hoy', 'hoy-l6']; // pantallas con tablero: la revisión de ≥ 44 px no pasa con cero renglones
  const shoot = async (page, name) => {
    await page.waitForFunction(() => !document.documentElement.matches(':active-view-transition'));
    assert.ok(await page.evaluate(noHScroll), 'scroll horizontal en ' + name + ' (' + tag + ')');
    const rows = await page.evaluate(() => Array.from(document.querySelectorAll('.board-row')).filter((r) => r.offsetParent !== null).map((r) => r.getBoundingClientRect().height));
    if (BOARD_SCREENS.indexOf(name) !== -1) assert.ok(rows.length >= 1, 'sin renglones del tablero en ' + name + ' (' + tag + ')');
    rows.forEach((h) => assert.ok(h >= 44, 'renglón del tablero de ' + Math.round(h) + ' px en ' + name + ' (' + tag + ')'));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, tag + '-' + name + '.png'), fullPage: true, animations: 'disabled' });
  };
  // Primera visita: la entrada y Elegir meta sin meta, sin barra inferior.
  const ctx0 = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1 });
  const first = await openHome(ctx0, { clock: '2026-11-10T10:00:00' });
  await first.page.waitForSelector('#s-entrada #door-goal');
  await shoot(first.page, 'entrada');
  await first.page.click('#door-goal');
  await first.page.waitForSelector('#s-pick .line-card');
  await shoot(first.page, 'elegir-primera-visita');
  assert.deepEqual(first.errors, [], 'errores de JS en la primera visita (' + tag + ')');
  await ctx0.close();

  const ctx = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1 });
  const { page, errors } = await openHome(ctx, { local: JSON.stringify(progressState()) });
  const check = (name) => shoot(page, name);
  await page.waitForSelector('#s-hoy:not([hidden])');
  await check('hoy');
  await page.click('#tabbar [data-tab=yo]');
  await page.waitForSelector('#s-yo:not([hidden])');
  await check('yo');
  await page.click('#s-yo #to-pasaporte');
  await page.waitForSelector('#s-pasaporte:not([hidden]) svg[role=img]');
  await check('pasaporte');
  await page.click('#s-pasaporte .topnav button');
  await page.waitForSelector('#s-yo:not([hidden])');
  await page.click('#s-yo button:has-text("Cambiar de meta")');
  await page.waitForSelector('#s-pick:not([hidden])');
  await check('elegir');
  await page.locator('#s-pick .line-card', { hasText: 'Científico de Datos Jr.' }).click();
  await page.waitForSelector('#s-hoy:not([hidden])');
  await check('hoy-l6');
  await page.click('#tabbar [data-tab=mapa]');
  await page.waitForSelector('#s-mapa:not([hidden]) svg');
  await check('mapa');
  assert.deepEqual(await mapLabelProblems(page), [], 'etiquetas del mapa (' + tag + ')');
  // Foco con teclado en una estación compartida (Datos → Tab → SQL): el aro de dos tonos se dibuja.
  await page.focus('#s-mapa [data-station=git]');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-station')), 'sql');
  const ring = await page.evaluate(() => {
    const g = document.activeElement;
    return ['ring-gap', 'ring', 'ring-dash'].map((k) => getComputedStyle(g.querySelector('.' + k)).stroke);
  });
  assert.ok(ring.every((c) => c !== 'none'), 'aro de foco visible: ' + ring.join(' / '));
  if (SHOTS) {
    const r = await page.locator('#s-mapa [data-station=sql]').boundingBox();
    await page.screenshot({ path: path.join(SHOTS, tag + '-mapa-foco.png'), clip: { x: Math.max(0, r.x - 120), y: Math.max(0, r.y - 120), width: 300, height: 260 }, animations: 'disabled' });
  }
  await openSheet(page);
  await page.click('#s-mapa .line-list [data-line=edar-dev-jr]');
  await page.waitForSelector('#s-linea:not([hidden])');
  await check('linea');
  await page.click('#s-linea .st-rows [data-station=apis]');
  await page.waitForSelector('#s-estacion .shortcut');
  await check('estacion-atajo');
  await shortcutAnswer(page, 'apis', [true, false]);
  await check('estacion-atajo-respondido');
  await page.click('#s-estacion .shortcut button.check');
  await page.waitForSelector('#s-estacion .shortcut-result');
  await check('estacion-resultado');
  await page.click('#s-estacion .topnav button');
  await page.waitForSelector('#s-linea:not([hidden])');
  await page.click('#s-linea .st-rows [data-station=git]');
  await page.waitForSelector('#s-estacion:not([hidden])');
  await check('estacion-vista');
  // Sesión: repaso sin responder, bien, mal, idea de un paso nuevo y cierre.
  await page.click('#tabbar [data-tab=hoy]');
  await page.click('#s-hoy .session-cta');
  await page.waitForSelector('#s-sesion .ses-card.question');
  await check('sesion-pregunta');
  await answerCard(page, true);
  await check('sesion-bien');
  await nextCard(page);
  await answerCard(page, false);
  await check('sesion-mal');
  await nextCard(page);
  await page.waitForSelector('#s-sesion .ses-card.idea');
  await check('sesion-idea');
  await finishAllRight(page);
  await check('sesion-cierre');
  // Cuestionario: Descubre vacío, una pregunta y el resultado sin cuenta (detalle cerrado y abierto).
  await page.click('.session-end button:has-text("Listo")');
  await page.waitForSelector('#s-hoy:not([hidden])');
  await page.click('#tabbar [data-tab=descubre]');
  await page.waitForSelector('#s-descubre:not([hidden])');
  await check('descubre');
  await page.click('#s-descubre #descubre-start');
  await page.waitForSelector('#s-quiz:not([hidden]) .opt');
  await check('cuestionario-pregunta');
  await answerQuiz(page, '11111111');
  await check('cuestionario-resultado');
  if (SHOTS) await page.locator('#s-result #informe').screenshot({ path: path.join(SHOTS, tag + '-informe-bloque.png'), animations: 'disabled' });
  await page.click('#s-result details.result-more > summary');
  await check('cuestionario-resultado-detalle');
  // Yo con cuenta: el correo, «Cerrar sesión» y Mis respuestas.
  await page.click('#s-result #device-note button');
  await page.waitForSelector('#s-yo:not([hidden])');
  await page.evaluate(() => window.__fakeLogin());
  await page.waitForSelector('#s-yo #logout');
  await page.waitForSelector('#s-yo #account #to-history');
  await check('yo-con-cuenta');
  // El resultado con sesión (aviso del guardado y «Mis respuestas» en el mismo renglón) y Mis respuestas.
  await page.click('#tabbar [data-tab=descubre]');
  await page.waitForFunction(() => /Guardado en tu cuenta/.test((document.getElementById('save-note') || {}).textContent || ''));
  await check('cuestionario-resultado-cuenta');
  await page.click('#s-result #result-history');
  await page.waitForSelector('#s-history:not([hidden]) details.attempt');
  await check('mis-respuestas');
  assert.deepEqual(errors, [], 'errores de JS (' + tag + ')');
  await ctx.close();

  // Resultados con Investigación primero (sin vacante propia) y con Ciencia de datos primero (línea «Meta a …»).
  const ctxQ = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1 });
  const q = await openHome(ctxQ);
  await q.page.click('#door-quiz');
  await answerQuiz(q.page, keysFor('inv'));
  await q.page.waitForSelector('#s-result #no-vacancy');
  await shoot(q.page, 'cuestionario-resultado-inv');
  await q.page.click('#s-result #quiz-again');
  await answerQuiz(q.page, keysFor('ml'));
  await q.page.waitForSelector('#s-result #sugg-level');
  await shoot(q.page, 'cuestionario-resultado-ml');
  assert.deepEqual(q.errors, [], 'errores de JS en los resultados (' + tag + ')');
  await ctxQ.close();

  // Cierre de sesión con un sello nuevo («Llegaste a…»): una estación a una respuesta de quedar visitada.
  const ctxS = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1 });
  const near = progressState();
  ['git', 'datos', 'sql', 'apis', 'pruebas-auto'].forEach((id) => {
    for (let n = 0; n < 6; n++) if (id + '.' + n !== 'sql.5') near.items[id + '.' + n] = { b: 1, due: addDays(todayYmd(), 3), t: 1 };
  });
  near.items['git.0'].due = todayYmd();
  near.items['datos.0'].due = todayYmd();
  const S = await openHome(ctxS, { motion: false, local: JSON.stringify(near) });
  await S.page.waitForSelector('#s-hoy:not([hidden])');
  await S.page.click('#hoy-abordar');
  await finishAllRight(S.page);
  await S.page.waitForSelector('#s-sesion .session-end svg[role=img]');
  assert.equal((await S.page.textContent('#s-sesion h2')).trim(), 'Llegaste a ' + await S.page.evaluate(() => ESTACIONES.sql.name), 'encabezado del cierre con sello (' + tag + ')');
  await shoot(S.page, 'sesion-cierre-sello');
  assert.deepEqual(S.errors, [], 'errores de JS en el cierre con sello (' + tag + ')');
  await ctxS.close();

  // Vista docente con filas sembradas (incluida una con correo largo y otra de otra versión).
  const ctxT = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1 });
  const t = await openHome(ctxT, { session: true, admin: true, seedJson: teacherSeedJson(), clock: TEACHER_DAY + 'T12:00:00', local: JSON.stringify(goalOnly()) });
  await t.page.click('#tabbar [data-tab=yo]');
  await t.page.click('#s-yo button:has-text("Vista docente")');
  await t.page.waitForSelector('#s-admin table.prog tbody tr');
  await t.page.waitForSelector('#s-admin .attempts details.attempt');
  assert.equal(await t.page.locator('#s-admin .scrollhint').isVisible(), viewport.width < 720, 'aviso de deslizar según el desborde real (' + tag + ')');
  await shoot(t.page, 'docente');
  assert.deepEqual(t.errors, [], 'errores de JS en la vista docente (' + tag + ')');
  await ctxT.close();
}

// Mapa a pantalla completa en teléfono a lo alto y a lo ancho y en escritorio: encuadre de la meta, todo el trazo y el
// panel abierto. Sin scroll en ningún sentido, etiquetas sin encimarse y el trazo que toca según el escenario.
const MAPA_VIEWPORTS = [{ width: 360, height: 780 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 900 }];
async function mapaVisual(browser, viewport, colorScheme) {
  const tag = viewport.width + 'x' + viewport.height + '-' + colorScheme;
  const ctx = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 1 });
  const { page, errors } = await openHome(ctx, { local: JSON.stringify(progressState()) });
  await page.click('#tabbar [data-tab=mapa]');
  await page.waitForFunction(() => window.MapStage && MapStage.ready && !document.getElementById('s-mapa').hidden);
  const shoot = async (name) => {
    const m = await page.evaluate(() => ({ h: document.documentElement.scrollWidth <= window.innerWidth, v: document.scrollingElement.scrollHeight <= window.innerHeight + 1 }));
    assert.ok(m.h, 'scroll horizontal en ' + name + ' (' + tag + ')');
    assert.ok(m.v, 'scroll vertical en ' + name + ' (' + tag + ')');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mapa-' + tag + '-' + name + '.png'), animations: 'disabled' });
  };
  const want = viewport.width > viewport.height ? 'h' : 'v';
  assert.equal(await page.evaluate(() => MapStage.variant), want, 'trazo ' + want + ' (' + tag + ')');
  await shoot('meta');
  assert.deepEqual(await mapLabelProblems(page), [], 'etiquetas del mapa (' + tag + ')');
  await page.evaluate(() => MapStage.fitAll());
  await shoot('todo');
  await page.evaluate(() => MapStage.fitGoal());
  await openSheet(page);
  await page.waitForTimeout(300);
  await shoot('panel');
  assert.deepEqual(errors, [], 'errores de JS en el Mapa (' + tag + ')');
  await ctx.close();
}

// Línea en miniatura de Hoy: con cada una de las líneas como meta, a 320, 360 y 390 px, ninguna etiqueta se corta
// (ni en ancho ni con «…» por exceso de renglones), ninguna palabra se parte a media palabra, ninguna se encima con otra
// y la página no se desborda.
async function miniLineScenarios(browser, setStep) {
  const { LINEAS } = require('../js/data-lineas.js');
  for (const width of [320, 360, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, colorScheme: 'light', deviceScaleFactor: 1 });
    // Las líneas de más de 5 estaciones se prueban con cada estación como actual; las anteriores quedan visitadas.
    for (const [line, c] of LINEAS.flatMap((l) => (l.stations.length > 5 ? l.stations.map((_, i) => [l, i]) : [[l, 0]]))) {
      setStep('miniatura de Hoy: ' + line.id + ' a ' + width + ' px, actual ' + (c + 1));
      const items = {};
      for (const id of line.stations.slice(0, c)) for (let n = 0; n < 6; n++) items[id + '.' + n] = { b: 5, due: '2099-01-01', t: 1 };
      const goal = { v: 2, goal: line.id, goalT: 1, items, days: {} };
      const { page, errors } = await openHome(ctx, { local: JSON.stringify(goal) });
      await page.waitForSelector('#s-hoy .mini-labels .lab');
      const problems = await page.evaluate(() => {
        const out = [];
        const labs = Array.from(document.querySelectorAll('#s-hoy .mini-labels .lab'));
        const probe = document.createElement('span');
        document.body.append(probe);
        labs.forEach((l) => {
          const t = l.textContent;
          if (l.scrollWidth > l.clientWidth + 1 || l.scrollHeight > l.clientHeight + 1) out.push('cortada: ' + t);
          const cs = getComputedStyle(l);
          probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:' + cs.font + ';letter-spacing:' + cs.letterSpacing;
          t.split(/\s+/).forEach((w) => {
            probe.textContent = w;
            if (probe.getBoundingClientRect().width > l.clientWidth + 0.5) out.push('palabra partida «' + w + '» (' + probe.getBoundingClientRect().width.toFixed(1) + '/' + l.clientWidth.toFixed(1) + ')');
          });
        });
        probe.remove();
        const r = labs.map((l) => l.getBoundingClientRect());
        for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
          if (r[i].left < r[j].right - 0.5 && r[j].left < r[i].right - 0.5 && r[i].top < r[j].bottom - 0.5 && r[j].top < r[i].bottom - 0.5) out.push('encimadas: ' + labs[i].textContent + ' y ' + labs[j].textContent);
        }
        if (!(document.documentElement.scrollWidth <= window.innerWidth)) out.push('scroll horizontal');
        return out;
      });
      assert.deepEqual(problems, [], 'miniatura de ' + line.id + ' a ' + width + ' px, actual ' + (c + 1));
      assert.deepEqual(errors, []);
      if (SHOTS) {
        const box = await page.locator('#s-hoy .goal').boundingBox();
        await page.screenshot({ path: path.join(SHOTS, 'mini-' + width + '-' + line.id + '-' + (c + 1) + '.png'), clip: { x: 0, y: box.y, width, height: box.height }, animations: 'disabled' });
      }
      await page.close();
    }
    await ctx.close();
  }
}

// Revisa con las cajas reales (getBBox) que ninguna etiqueta ni insignia «L#» del mapa se encime con otra, con una
// estación ni con un tramo, y que la estimación de core.js (mapLayout) sea holgada respecto a lo dibujado.
async function mapLabelProblems(page) {
  return page.evaluate(() => {
    // Mide el dibujo completo en unidades del mapa (getBBox no depende del encuadre), a escala natural: la medida del texto
    // varía alrededor de 1 unidad con la escala de pantalla (redondeo de la letra) y la estimación de core.js es para 12 px.
    const svg = document.querySelector('#s-mapa svg.metro');
    const lay = mapLayout(LINEAS, ESTACIONES, MapStage.variant);
    const vb0 = svg.getAttribute('viewBox');
    svg.setAttribute('viewBox', '0 0 ' + svg.clientWidth + ' ' + svg.clientHeight);
    const out = [];
    const boxes = [];
    svg.querySelectorAll('[data-station]').forEach((g) => {
      const id = g.getAttribute('data-station');
      const t = g.querySelector('text').getBBox();
      const b = { x0: t.x, x1: t.x + t.width, y0: t.y, y1: t.y + t.height, id };
      const est = lay.byId[id].label.box;
      if (b.x0 < est.x0 - 1 || b.x1 > est.x1 + 1) out.push('estimación corta: ' + id + ' ' + JSON.stringify([b.x0, b.x1, est.x0, est.x1]));
      if (b.x0 < 0 || b.x1 > lay.width) out.push('etiqueta fuera del lienzo: ' + id);
      boxes.push(b);
    });
    svg.querySelectorAll('[data-badge]').forEach((g) => {
      const lid = g.getAttribute('data-badge');
      const r = g.querySelector('rect').getBBox(), t = g.querySelector('text').getBBox();
      // El texto de la insignia cabe en su rectángulo, con 2 de aire a los lados.
      if (t.x < r.x + 2 || t.x + t.width > r.x + r.width - 2 || t.y < r.y - 1 || t.y + t.height > r.y + r.height + 1) out.push('texto fuera de la insignia: ' + lid);
      if (r.x < 0 || r.x + r.width > lay.width) out.push('insignia fuera del lienzo: ' + lid);
      boxes.push({ x0: r.x, x1: r.x + r.width, y0: r.y, y1: r.y + r.height, id: 'insignia ' + lid });
    });
    const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) if (hit(boxes[i], boxes[j])) out.push('etiquetas encimadas: ' + boxes[i].id + ' y ' + boxes[j].id);
      lay.nodes.forEach((n) => {
        if (n.id !== boxes[i].id && hit(boxes[i], { x0: n.x - n.w / 2, x1: n.x + n.w / 2, y0: n.y - n.h / 2, y1: n.y + n.h / 2 })) out.push('etiqueta sobre estación: ' + boxes[i].id + ' / ' + n.id);
      });
      Object.keys(lay.paths).forEach((lid) => {
        if (lay.paths[lid].some((sg) => coreSegHitsBox(sg, boxes[i], 3.5))) out.push('etiqueta sobre línea: ' + boxes[i].id + ' / ' + lid);
      });
    }
    svg.setAttribute('viewBox', vb0);
    return out;
  });
}

// Respuestas del atajo: índice correcto u otro, por pregunta extra.
async function shortcutAnswer(page, id, rights) {
  const oks = await page.evaluate((s) => ESTACIONES[s].extra.map((q) => q.ok), id);
  for (let i = 0; i < 2; i++) {
    const pick = rights[i] ? oks[i] : (oks[i] + 1) % 4;
    await page.click('#s-estacion .shortcut [data-q="' + i + '"] .opt >> nth=' + pick);
  }
}

// Abre el panel «Líneas y leyenda» del Mapa (la lista de líneas vive ahí).
async function openSheet(page) {
  await page.waitForSelector('#s-mapa .sheet-toggle');
  if (await page.getAttribute('#s-mapa .sheet-toggle', 'aria-expanded') !== 'true') await page.click('#s-mapa .sheet-toggle');
  await page.waitForSelector('#s-mapa .sheet-body:not([hidden])');
}

const mapViewBox = (page) => page.evaluate(() => document.querySelector('#s-mapa svg.metro').getAttribute('viewBox').split(/[ ,]+/).map(Number));

async function mapaScenarios(browser, setStep) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const { page, errors } = await openHome(ctx, { clock: '2026-11-11T12:00:00', local: JSON.stringify({ v: 2, goal: 'edar-dev-jr', goalT: 1, items: {}, days: {} }) });
  await page.waitForSelector('#s-hoy:not([hidden])');
  await page.click('#tabbar [data-tab=mapa]');
  await page.waitForSelector('#s-mapa:not([hidden]) svg');
  assert.equal(await page.locator('#s-mapa svg [data-station]').count(), 38);
  assert.equal(await page.locator('#s-mapa .line-list [data-line]').count(), 12);
  await page.waitForFunction(() => window.MapStage && MapStage.ready, null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => MapStage.variant), 'v', 'trazo vertical en un teléfono a lo alto');
  assert.equal(await page.getAttribute('#s-mapa svg', 'role'), 'group');
  assert.equal(await page.locator('#s-mapa svg polyline.trk').count(), 12);
  assert.equal(await page.getAttribute('#s-mapa [data-station=sql]', 'role'), 'link');
  assert.equal(await page.getAttribute('#s-mapa [data-station=sql]', 'aria-label'), 'SQL, líneas L1, L2, L4, L6, L8 y L11, 0% de avance');
  assert.equal(await page.getAttribute('#s-mapa [data-station=apis]', 'aria-label'), 'APIs, líneas L1 y L11, 0% de avance');
  // Insignias «L#» al inicio de cada línea, ocultas para lectores de pantalla.
  assert.deepEqual(await page.locator('#s-mapa svg [data-badge] text').allTextContents(), ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9', 'L10', 'L11', 'L12']);
  assert.equal(await page.getAttribute('#s-mapa svg g.badges', 'aria-hidden'), 'true');
  // Tamaño real de la letra (insignias y etiquetas) en el encuadre de inicio, con la escala del viewBox.
  const fonts = await page.evaluate(() => {
    const svg = document.querySelector('#s-mapa svg.metro');
    const k = svg.getScreenCTM().a;
    return { badge: k * parseFloat(getComputedStyle(svg.querySelector('[data-badge] text')).fontSize),
      label: k * parseFloat(getComputedStyle(svg.querySelector('[data-station] text')).fontSize) };
  });
  assert.ok(fonts.badge >= 10, 'letra de insignia de ' + fonts.badge + ' px');
  // Tamaño real de la letra de las etiquetas a 390 px: al menos 11 px.
  assert.ok(fonts.label >= 11, 'letra de etiqueta de ' + fonts.label + ' px');

  setStep('mapa a pantalla completa: escenario, encuadre y gestos');
  const fill = await page.evaluate(() => {
    const s = document.querySelector('#s-mapa .map-stage').getBoundingClientRect();
    return { bottom: s.bottom, bar: document.getElementById('tabbar').getBoundingClientRect().top,
      sh: document.scrollingElement.scrollHeight, ih: window.innerHeight };
  });
  assert.ok(fill.bottom <= fill.bar + 1 && fill.bottom >= fill.bar - 1, 'el escenario llega a la barra: ' + JSON.stringify(fill));
  assert.ok(fill.sh <= fill.ih + 1, 'sin scroll vertical en el Mapa: ' + JSON.stringify(fill));
  // Encuadre de inicio: la caja de la línea meta (más margen) cabe y el mapa está acercado.
  const home = await mapViewBox(page);
  const goalBox = await page.evaluate(() => lineBox(mapLayout(LINEAS, ESTACIONES, 'v'), 'edar-dev-jr', 40));
  assert.ok(home[0] <= goalBox.x0 + 0.5 && home[1] <= goalBox.y0 + 0.5 && home[0] + home[2] >= goalBox.x1 - 0.5 && home[1] + home[3] >= goalBox.y1 - 0.5, 'la meta cabe: ' + home + ' / ' + JSON.stringify(goalBox));
  assert.ok(home[2] < 360, 'encuadre de la meta, no todo el trazo: ' + home);
  const stageBox = await page.locator('#s-mapa .map-stage').boundingBox();
  const mid = { x: stageBox.x + stageBox.width / 2, y: stageBox.y + stageBox.height / 2 };
  // El arrastre empieza sobre una estación (SQL, a la vista en el encuadre de la meta): mueve el mapa y no la abre.
  const sqlBox = await page.locator('#s-mapa [data-station=sql] circle.hit').boundingBox();
  const sq = { x: sqlBox.x + sqlBox.width / 2, y: sqlBox.y + sqlBox.height / 2 };
  assert.ok(sq.x > stageBox.x && sq.x < stageBox.x + stageBox.width && sq.y > stageBox.y && sq.y < stageBox.y + stageBox.height - 56, 'SQL a la vista: ' + JSON.stringify(sq));
  assert.equal(await page.evaluate((p) => !!document.elementFromPoint(p.x, p.y).closest('[data-station=sql]'), sq), true, 'el arrastre empieza sobre SQL');
  await page.mouse.move(sq.x, sq.y);
  await page.mouse.down();
  await page.mouse.move(sq.x + 80, sq.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const dragged = await mapViewBox(page);
  assert.ok(dragged[0] < home[0] - 1, 'arrastrar a la derecha mueve el mapa: ' + home + ' → ' + dragged);
  assert.equal(await page.evaluate(() => window.scrollY), 0, 'la página no se desplaza');
  assert.equal(await page.isVisible('#s-mapa'), true, 'el arrastre desde SQL no abre la estación');
  assert.equal(await page.isVisible('#s-estacion'), false, 'el arrastre desde SQL no abre la estación');
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, -300);
  await page.waitForFunction((w) => +document.querySelector('#s-mapa svg.metro').getAttribute('viewBox').split(' ')[2] < w, dragged[2], { timeout: 3000 });
  await page.focus('#s-mapa .map-stage');
  const beforeKey = await mapViewBox(page);
  await page.keyboard.press('ArrowRight');
  assert.notEqual((await mapViewBox(page))[0], beforeKey[0], 'la flecha mueve el mapa');
  await page.keyboard.press('0');
  const back = await mapViewBox(page);
  assert.ok(back.every((v, i) => Math.abs(v - home[i]) < 0.5), '0 vuelve al encuadre de la meta: ' + back + ' / ' + home);

  setStep('mapa: panel «Líneas y leyenda»');
  assert.equal(await page.textContent('#s-mapa .sheet-toggle'), 'Líneas y leyenda');
  assert.equal(await page.getAttribute('#s-mapa .sheet-toggle', 'aria-expanded'), 'false');
  const ctl = await page.getAttribute('#s-mapa .sheet-toggle', 'aria-controls');
  assert.equal(await page.evaluate((id) => document.getElementById(id).classList.contains('sheet-body'), ctl), true, 'aria-controls apunta al contenido');
  assert.equal(await page.isVisible('#s-mapa .sheet-body'), false);
  const shut = await page.locator('#s-mapa .map-sheet').boundingBox();
  assert.ok(Math.abs(shut.height - 56) <= 1, 'panel recogido de 56 px: ' + shut.height);
  await page.click('#s-mapa .sheet-toggle');
  assert.equal(await page.getAttribute('#s-mapa .sheet-toggle', 'aria-expanded'), 'true');
  assert.equal(await page.isVisible('#s-mapa .sheet-body'), true);
  assert.equal(await page.locator('#s-mapa .sheet-body .line-list [data-line]').count(), 12);
  assert.equal(await page.locator('#s-mapa .sheet-body .map-key').count(), 1);
  await page.waitForFunction(() => {
    const p = document.querySelector('#s-mapa .map-sheet').getBoundingClientRect().height;
    const s = document.querySelector('#s-mapa .map-stage').getBoundingClientRect().height;
    return Math.abs(p - s / 2) <= 2;
  }, null, { timeout: 3000 });
  // La rueda sobre el panel desplaza la lista y no llega al mapa.
  const vbSheet = await mapViewBox(page);
  const body = await page.locator('#s-mapa .sheet-body').boundingBox();
  await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2);
  await page.mouse.wheel(0, 200);
  await page.waitForFunction(() => document.querySelector('#s-mapa .sheet-body').scrollTop > 0, null, { timeout: 3000 });
  assert.deepEqual(await mapViewBox(page), vbSheet, 'la rueda sobre el panel no mueve el mapa');
  await page.click('#s-mapa .sheet-toggle');
  assert.equal(await page.getAttribute('#s-mapa .sheet-toggle', 'aria-expanded'), 'false');
  assert.equal(await page.isVisible('#s-mapa .sheet-body'), false);

  setStep('mapa: al girar el teléfono cambia al trazo horizontal y conserva el foco');
  await page.focus('#s-mapa [data-station=sql]');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(() => MapStage.variant === 'h' && MapStage.ready, null, { timeout: 5000 });
  const turned = await page.evaluate(() => {
    const a = document.activeElement, s = document.querySelector('#s-mapa .map-stage').getBoundingClientRect();
    const r = a.getBoundingClientRect();
    return { id: a.getAttribute('data-station'), inside: r.left >= s.left && r.right <= s.right && r.top >= s.top && r.bottom <= s.bottom,
      cx: +a.querySelector('circle.hit').getAttribute('cx'), want: mapLayout(LINEAS, ESTACIONES, 'h').byId.sql.x,
      sh: document.scrollingElement.scrollHeight, ih: window.innerHeight };
  });
  assert.equal(turned.id, 'sql', 'la estación enfocada conserva el foco');
  assert.ok(turned.inside, 'y queda dentro del escenario');
  assert.equal(turned.cx, turned.want, 'el SVG dibuja el trazo horizontal (760 de ancho)');
  assert.ok(turned.sh <= turned.ih + 1, 'sin scroll vertical a 844×390');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => MapStage.variant === 'v' && MapStage.ready, null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-station')), 'sql', 'el foco vuelve con el giro');

  // Las insignias no roban toques: en cada punto del área táctil (radio 22) de una estación que cae dentro
  // de una insignia, el elemento que recibe el toque es esa estación. Se mide con todo el trazo a la vista.
  const stolen = await page.evaluate(() => {
    MapStage.fitAll();
    const svg = document.querySelector('#s-mapa svg.metro');
    const lay = mapLayout(LINEAS, ESTACIONES, MapStage.variant);
    const out = [];
    let checked = 0;
    lay.nodes.forEach((n) => {
      const g = svg.querySelector('[data-station="' + n.id + '"]');
      g.scrollIntoView({ block: 'center' });
      const ctm = svg.getScreenCTM();
      lay.badges.forEach((b) => {
        for (let x = b.box.x0; x <= b.box.x1; x += 2) for (let y = b.box.y0; y <= b.box.y1; y += 2) {
          if (Math.hypot(x - n.x, y - n.y) > 21) continue;
          const p = new DOMPoint(x, y).matrixTransform(ctm);
          const hit = document.elementFromPoint(p.x, p.y);
          checked++;
          if (!hit || hit.closest('[data-badge]') || !g.contains(hit)) out.push(n.id + ' en ' + x + ',' + y + ' → ' + (hit ? hit.getAttribute('class') : 'nada'));
        }
      });
    });
    window.scrollTo(0, 0);
    return { checked, out };
  });
  assert.ok(stolen.checked > 50, 'se revisaron ' + stolen.checked + ' puntos');
  assert.deepEqual(stolen.out, [], 'toques que caen en una insignia');
  assert.match(await page.getAttribute('#s-mapa [data-station=git]', 'aria-label'), /vas aquí/);
  assert.equal(await page.locator('#s-mapa [data-station].cur').count(), 1, 'una sola estación actual');
  assert.match(await page.textContent('#s-mapa .line-list [data-line=safe-soc]'), /L5[^]*Analista SOC[^]*SAFE[^]*0% listo/);
  assert.ok(await page.evaluate(noHScroll), 'sin scroll horizontal en el mapa');
  assert.deepEqual(await mapLabelProblems(page), [], 'etiquetas del mapa');
  await page.evaluate(() => MapStage.fitGoal());

  setStep('mapa: encuadre de inicio con áreas táctiles de 44 px y letra de 12 px (360×780, con y sin meta)');
  for (const goal of [null, 'edar-dev-jr']) {
    const c2 = await browser.newContext({ viewport: { width: 360, height: 780 } });
    const g = await openHome(c2, { clock: '2026-11-11T12:00:00', local: JSON.stringify({ v: 2, goal, goalT: 1, items: {}, days: {} }) });
    await g.page.evaluate(() => renderMapa());
    await g.page.waitForFunction(() => window.MapStage && MapStage.ready && !document.getElementById('s-mapa').hidden);
    const m = await g.page.evaluate(() => {
      const svg = document.querySelector('#s-mapa svg.metro');
      const st = document.querySelector('#s-mapa .map-stage').getBoundingClientRect();
      const small = [];
      let seen = 0;
      svg.querySelectorAll('[data-station] circle.hit').forEach((c) => {
        const r = c.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        if (x < st.left || x > st.right || y < st.top || y > st.bottom - 56) return;
        seen++;
        if (r.width < 43.5 || r.height < 43.5) small.push(c.parentNode.getAttribute('data-station') + ' ' + r.width.toFixed(1));
      });
      const font = svg.getScreenCTM().a * parseFloat(getComputedStyle(svg.querySelector('[data-station] text')).fontSize);
      return { seen, small, font };
    });
    const tag = goal ? 'con meta ' + goal : 'sin meta';
    assert.ok(m.seen > 0, 'estaciones a la vista (' + tag + ')');
    assert.deepEqual(m.small, [], 'áreas táctiles menores de 44 px (' + tag + ')');
    assert.ok(m.font >= 12, 'letra de etiqueta de ' + m.font + ' px (' + tag + ')');
    assert.deepEqual(g.errors, []);
    await c2.close();
  }

  setStep('estaciones con teclado');
  // Teclado: las estaciones se alcanzan con Tab y se abren con Enter o Espacio.
  await page.focus('#s-mapa [data-station=sql]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#s-estacion:not([hidden])');
  assert.equal(await page.textContent('#s-estacion h1'), 'SQL');
  assert.equal(await page.getAttribute('#tabbar [data-tab=mapa]', 'aria-current'), 'page');
  await page.click('#s-estacion .topnav button');
  await page.waitForSelector('#s-mapa:not([hidden])');
  await page.focus('#s-mapa [data-station=git]');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-station')), 'datos', 'Tab sigue el orden de la línea');
  await page.keyboard.press(' ');
  await page.waitForSelector('#s-estacion:not([hidden])');
  assert.equal(await page.textContent('#s-estacion h1'), 'Datos');
  await page.click('#s-estacion .topnav button');
  await page.waitForSelector('#s-mapa:not([hidden])');

  setStep('estación compartida cuenta en todas sus líneas');
  await page.click('#s-mapa [data-station=sql]');
  await page.waitForSelector('#s-estacion:not([hidden])');
  assert.match(await page.textContent('#s-estacion .st-lines'), /L1.*L2.*L4.*L6.*L8/s);
  assert.equal(await page.locator('#s-estacion .shortcut').count(), 1, 'tarjeta «¿Ya sabes esto?»');
  assert.match(await page.textContent('#s-estacion'), /Por descubrir en tu próxima sesión/);
  assert.equal(await page.isDisabled('#s-estacion .shortcut button.check'), true, 'Comprobar espera las dos respuestas');
  const whys = await page.evaluate(() => ESTACIONES.sql.extra.map((q) => q.why));
  assert.ok(!(await page.textContent('#s-estacion')).includes(whys[0]), 'sin explicación antes de comprobar');
  // La región viva del atajo existe vacía desde antes y es la misma después de comprobar.
  assert.equal(await page.getAttribute('#s-estacion [data-live=atajo]', 'role'), 'status');
  assert.equal(await page.textContent('#s-estacion [data-live=atajo]'), '');
  await page.evaluate(() => { window.__live = document.querySelector('#s-estacion [data-live=atajo]'); });
  await shortcutAnswer(page, 'sql', [true, true]);
  assert.equal(await page.isDisabled('#s-estacion .shortcut button.check'), false);
  await page.click('#s-estacion .shortcut button.check');
  await page.waitForSelector('#s-estacion .shortcut-result');
  assert.match(await page.textContent('#s-estacion .shortcut-result'), /Listo: la estación queda vista y la repasas en 7 días/);
  assert.equal(await page.evaluate(() => document.querySelector('#s-estacion [data-live=atajo]') === window.__live && window.__live.isConnected), true, 'misma región viva');
  assert.match(await page.textContent('#s-estacion [data-live=atajo]'), /^Listo: la estación queda vista y la repasas en 7 días\. Pregunta 1: correcto\. Pregunta 2: correcto\.$/);
  assert.ok((await page.textContent('#s-estacion')).includes(whys[0]), 'explicación después de comprobar');
  const afterSql = await localState(page);
  for (let n = 0; n < 6; n++) assert.equal(afterSql.items['sql.' + n].b, 3, 'sql.' + n + ' en caja 3');
  assert.equal(afterSql.items['sql.0'].due, '2026-11-18');
  assert.doesNotMatch(await page.textContent('#s-estacion'), /Por descubrir/, 'los pasos ya se ven');
  await page.click('#tabbar [data-tab=mapa]');
  await page.waitForSelector('#s-mapa:not([hidden])');
  for (const lid of ['sears-datos-jr', 'satori-cloud-jr']) {
    const pct = +(await page.textContent('#s-mapa .line-list [data-line=' + lid + '] .pct')).match(/(\d+)%/)[1];
    assert.ok(pct > 0, lid + ' sube con SQL');
  }
  assert.match(await page.getAttribute('#s-mapa [data-station=sql]', 'aria-label'), /SQL, líneas L1, L2, L4, L6, L8 y L11, 80% de avance/);
  await page.click('#s-mapa [data-station=sql]');
  await page.waitForSelector('#s-estacion:not([hidden])');
  assert.equal(await page.locator('#s-estacion .shortcut').count(), 0, 'el atajo no se repite');

  setStep('atajo con un error');
  await page.click('#s-estacion .topnav button');
  await page.waitForSelector('#s-mapa:not([hidden])');
  await page.focus('#s-mapa [data-station=redes]'); // fuera del encuadre de la meta: el foco lo trae a la vista
  await page.click('#s-mapa [data-station=redes]');
  await page.waitForSelector('#s-estacion .shortcut');
  await shortcutAnswer(page, 'redes', [true, false]);
  await page.click('#s-estacion .shortcut button.check');
  await page.waitForSelector('#s-estacion .shortcut-result');
  assert.match(await page.textContent('#s-estacion .shortcut-result'), /Vamos paso a paso: esta estación entra en tus sesiones/);
  assert.match(await page.textContent('#s-estacion [data-live=atajo]'), /Vamos paso a paso[^]*Pregunta 2: casi; la correcta es/);
  const afterRedes = await localState(page);
  assert.equal(afterRedes.items['redes.4'].b, 1);
  assert.equal(afterRedes.items['redes.5'].b, 1);
  assert.equal(afterRedes.items['redes.0'], undefined);

  setStep('Hoy: otras líneas abren su ficha');
  await page.click('#tabbar [data-tab=hoy]');
  await page.waitForSelector('#s-hoy:not([hidden])');
  await page.click('#s-hoy .lrow[data-line=sears-datos-jr]');
  await page.waitForSelector('#s-linea:not([hidden])');
  assert.match(await page.textContent('#s-linea h1'), /Analista de Datos Jr\./);
  assert.equal(await page.textContent('#s-linea .topnav button'), '← Hoy');
  await page.click('#s-linea .topnav button');
  await page.waitForSelector('#s-hoy:not([hidden])');
  // Desde el mapa, «Volver» regresa al mapa.
  await page.click('#tabbar [data-tab=mapa]');
  await openSheet(page);
  await page.click('#s-mapa .line-list [data-line=sears-datos-jr]');
  await page.waitForSelector('#s-linea:not([hidden])');
  assert.equal(await page.textContent('#s-linea .topnav button'), '← Mapa');
  await page.click('#s-linea .topnav button');
  await page.waitForSelector('#s-mapa:not([hidden])');

  setStep('línea: elegir como meta');
  await page.click('#tabbar [data-tab=mapa]');
  await openSheet(page);
  await page.click('#s-mapa .line-list [data-line=safe-soc]');
  await page.waitForSelector('#s-linea:not([hidden])');
  const ficha = await page.textContent('#s-linea');
  assert.match(ficha, /Analista SOC/);
  assert.match(ficha, /Lo que pide la vacante/);
  assert.match(ficha, /leída el/);
  assert.equal(await page.getAttribute('#s-linea a.vacante', 'target'), '_blank');
  assert.equal(await page.getAttribute('#s-linea a.vacante', 'rel'), 'noopener');
  assert.equal(await page.locator('#s-linea .st-rows [data-station]').count(), 5);
  await page.click('#s-linea .st-rows [data-station=redes]');
  await page.waitForSelector('#s-estacion:not([hidden])');
  assert.equal(await page.textContent('#s-estacion h1'), 'Redes');
  await page.click('#s-estacion .topnav button');
  await page.waitForSelector('#s-linea:not([hidden])');
  await page.click('#s-linea button:has-text("Elegir como meta")');
  await page.waitForSelector('#s-hoy:not([hidden])');
  assert.match(await page.textContent('#s-hoy'), /Analista SOC/);
  await page.waitForFunction(() => /Meta cambiada a Analista SOC/.test(document.getElementById('notices').textContent));
  assert.equal((await localState(page)).goal, 'safe-soc');
  await page.click('#tabbar [data-tab=mapa]');
  await openSheet(page);
  await page.click('#s-mapa .line-list [data-line=safe-soc]');
  await page.waitForSelector('#s-linea:not([hidden])');
  assert.equal(await page.isDisabled('#s-linea button:has-text("Es tu meta")'), true);
  assert.deepEqual(errors, [], 'errores de JS en mapa, línea y estación');
  await ctx.close();
}

// Cuestionario v3 (8 preguntas). Lo esperado se calcula aquí con las mismas funciones del sitio: ninguna prueba fija puntajes de SETS[3].
const keyAnswers = (keys) => keys.split('').map((k) => Number(k) - 1);
// Lo que debe mostrar el resultado para unas teclas: área #1, las respuestas de «Por qué te salió» y la línea sugerida.
function expectedResult(keys) {
  const ans = keyAnswers(keys);
  const ranked = scoreAnswers(ans, 3);
  const sugg = suggestLine(ranked, LINEAS);
  return {
    ans, ranked, top: ranked[0].key, name: AREAS[ranked[0].key].name,
    why: whyAnswers(SETS[3], ans, ranked[0].key).map((i) => SETS[3].qs[i].opts[ans[i]].t),
    line: LINEAS.find((l) => l.id === sugg.line), exact: sugg.exact, area: sugg.area,
    others: ranked.slice(1, 3).map((r) => lineForArea(r.key, LINEAS))
  };
}
// Teclas que llevan a un área primero: en cada pregunta, la opción con más puntos de esa área (a igualdad, la que da menos a las demás).
// Primeras teclas (en orden) con las que «Por qué te salió» tiene una sola respuesta; null si no hay ninguna.
function oneWhyKeys() {
  const qs = SETS[3].qs, a = [];
  const rec = (i) => {
    if (i === qs.length) {
      const r = scoreAnswers(a, 3);
      return whyAnswers(SETS[3], a, r[0].key).length === 1 ? a.map((x) => x + 1).join('') : null;
    }
    for (let o = 0; o < qs[i].opts.length; o++) { a.push(o); const k = rec(i + 1); a.pop(); if (k) return k; }
    return null;
  };
  return rec(0);
}
function keysFor(area) {
  return SETS[3].qs.map((q) => {
    let best = 0, bestKey = null;
    q.opts.forEach((o, i) => {
      const own = o.p[area] || 0;
      const rest = Object.keys(o.p).reduce((s, k) => s + (k === area ? 0 : o.p[k]), 0);
      const key = [own, -rest];
      if (bestKey === null || key[0] > bestKey[0] || (key[0] === bestKey[0] && key[1] > bestKey[1])) { best = i; bestKey = key; }
    });
    return String(best + 1);
  }).join('');
}

// Contesta con el teclado las preguntas from…keys.length-1 (una tecla por pregunta). Antes de cada tecla espera a que la
// pregunta esté a la vista: con View Transitions, la pantalla aparece un cuadro después de show().
async function pressAnswers(page, keys, from) {
  for (let i = from || 0; i < keys.length; i++) {
    await page.waitForFunction((n) => !document.getElementById('s-quiz').hidden && document.getElementById('counter').textContent === 'Pregunta ' + n + ' de 8', i + 1);
    await page.keyboard.press(keys[i]);
  }
}
// Igual, hasta la última pregunta, y espera el resultado.
async function answerQuiz(page, keys, from) {
  await pressAnswers(page, keys, from);
  await page.waitForSelector('#s-result:not([hidden])');
}

// Cuestionario desde la pestaña Descubre: «Empezar» si no hay resultado, «Volver a hacerlo» si lo hay. keys: 8 teclas.
async function takeQuiz(page, keys) {
  await page.click('#tabbar [data-tab=descubre]');
  await page.waitForSelector('#s-descubre:not([hidden]) #descubre-start, #s-result:not([hidden]) #quiz-again');
  if (await page.isVisible('#s-descubre #descubre-start')) await page.click('#s-descubre #descubre-start');
  else await page.click('#s-result #quiz-again');
  await answerQuiz(page, keys || '11111111');
}

// Problemas de forma del resultado: encabezados con saltos, controles visibles de menos de 44 px.
const resultShape = () => {
  const levels = Array.from(document.querySelectorAll('#s-result h1, #s-result h2, #s-result h3, #s-result h4, #s-result h5, #s-result h6'), (h) => Number(h.tagName[1]));
  const jumps = levels.filter((l, i) => (i === 0 ? l !== 1 : l > levels[i - 1] + 1));
  const small = Array.from(document.querySelectorAll('#s-result button, #s-result a, #s-result summary')).filter((n) => n.getClientRects().length)
    .map((n) => { const r = n.getBoundingClientRect(); return { t: n.textContent.trim(), w: r.width, h: r.height }; })
    .filter((r) => r.w < 44 || r.h < 44);
  return { levels, jumps, h1: levels.filter((l) => l === 1).length, small, height: document.documentElement.scrollHeight };
};
const quizKey = (page) => page.evaluate(() => localStorage.getItem('mapa.quiz'));
const quizRec = async (page) => JSON.parse(await quizKey(page));
const answerRows = (page) => page.evaluate(() => window.__db.mapa_respuestas);
// Comprueba la línea sugerida y las otras dos áreas de un resultado esperado: nivel, sin línea repetida.
async function checkLines(page, e) {
  assert.equal(await page.getAttribute('#s-result .line-card.sugg', 'data-line'), e.line.id, 'la línea es la de suggestLine');
  assert.equal(await page.textContent('#s-result .line-card.sugg .lvl'), e.line.level, 'la tarjeta muestra el nivel');
  if (e.line.level === 'Para empezar') assert.equal(await page.locator('#s-result #sugg-level').count(), 0);
  else assert.equal(await page.textContent('#s-result #sugg-level'), 'Es una meta a mediano plazo: empiezas por lo básico y llegas en ' + e.line.level.replace(/^Meta a /, '') + '.');
  assert.equal(await page.locator('#s-result .res-others [data-line="' + e.line.id + '"]').count(), 0, 'la línea sugerida no se repite en las otras dos áreas');
  assert.equal(await page.locator('#s-result .res-others p:text-is("Es la línea sugerida arriba.")').count(), e.others.filter((id) => id === e.line.id).length);
}
const tipKey = (page) => page.evaluate(() => localStorage.getItem('mapa.quizTip'));
const textsOf = (page, sel) => page.locator(sel).allTextContents();

// Dos pestañas abren a la vez, con sesión, el mismo «mapa.quiz» sin marca. Cada página tiene su Supabase falso:
// se suman las filas de las dos. noLocks: sin Web Locks (camino del reclamo con ficha). -> filas insertadas.
// «mapa.quiz» se siembra antes, desde una página aparte: si las dos pestañas lo escribieran a la vez al cargar, Chromium
// puede dejar a una con su copia vieja durante segundos (comprobado), y eso ya no prueba la app sino la siembra.
const TWO_TABS_RUNS = 10; // con el fallo de antes (2 de cada 5 corridas), no verlo en 10 seguidas: 0.6^10 ≈ 0.6 %
async function twoTabsOnce(browser, quiz, noLocks) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const seed = await ctx.newPage();
  await seed.goto(INDEX_URL.replace(/index\.html$/, 'README.md')); // mismo origen file://, sin correr la app
  await seed.evaluate((q) => localStorage.setItem('mapa.quiz', q), quiz);
  await seed.close();
  if (noLocks) await ctx.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'locks', { configurable: true, get: () => undefined }); });
  const tabs = await Promise.all([openHome(ctx, { session: true }), openHome(ctx, { session: true })]);
  for (const t of tabs) {
    assert.equal(await t.page.evaluate(() => !!navigator.locks), !noLocks, 'camino ' + (noLocks ? 'sin' : 'con') + ' Web Locks');
    await t.page.waitForFunction(() => !!session && uploadingT === null && JSON.parse(localStorage.getItem('mapa.quiz')).up === 1);
  }
  await tabs[0].page.waitForTimeout(200);
  let rows = 0;
  for (const t of tabs) {
    rows += (await answerRows(t.page)).length;
    assert.deepEqual(t.errors, []);
  }
  await ctx.close();
  return rows;
}

async function descubreScenarios(browser, setStep) {
  const exp = expectedResult('11111111');
  assert.equal(exp.why.length, 2, 'la trayectoria de prueba tiene dos respuestas en «Por qué te salió»');

  setStep('Descubre: la puerta 1 abre la pregunta 1; teclas y «← Atrás»');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const { page, errors } = await openHome(ctx);
  assert.deepEqual(await page.evaluate(() => Array.from(document.querySelectorAll('main > section'), (x) => x.id)),
    ['s-entrada', 's-pick', 's-hoy', 's-mapa', 's-linea', 's-estacion', 's-sesion', 's-yo', 's-pasaporte', 's-descubre', 's-quiz', 's-result', 's-history', 's-admin'], 'pantallas de main');
  await page.click('#door-quiz');
  await page.waitForSelector('#s-quiz:not([hidden]) .opt');
  assert.equal(await page.textContent('#counter'), 'Pregunta 1 de 8');
  assert.equal(await page.getAttribute('#ticks', 'aria-valuemax'), '8');
  assert.equal(await page.locator('main h1:visible').count(), 1, 'un solo h1 visible');
  assert.equal(await page.textContent('#s-quiz h1'), SETS[3].qs[0].q, 'la pregunta es el h1');
  assert.equal(await page.locator('#s-quiz .gloss').count(), 0, 'sin glosario');
  await page.click('#back');
  await page.waitForSelector('#s-entrada:not([hidden])');
  await page.click('#door-quiz');
  await page.waitForSelector('#s-quiz:not([hidden]) .opt');
  await page.keyboard.press(String(SETS[3].qs[0].opts.length)); // la última opción (la 5) también responde
  await page.waitForFunction(() => document.getElementById('counter').textContent === 'Pregunta 2 de 8');
  await page.waitForFunction(() => document.activeElement === document.querySelector('#s-quiz h1'));
  await page.click('#back');
  await page.waitForFunction(() => document.getElementById('counter').textContent === 'Pregunta 1 de 8');
  assert.equal(await page.getAttribute('#s-quiz .opt >> nth=' + (SETS[3].qs[0].opts.length - 1), 'aria-pressed'), 'true', 'recuerda lo que contestaste');

  setStep('Descubre: el resultado corto');
  await answerQuiz(page, '11111111');
  await page.waitForFunction(() => document.activeElement === document.querySelector('#s-result h1'));
  assert.equal(await page.textContent('#s-result h1'), exp.name);
  assert.equal(await page.title(), 'Tu resultado · Mapa de áreas');
  assert.equal(await page.getAttribute('#tabbar [data-tab=descubre]', 'aria-current'), 'page');
  const shape = await page.evaluate(resultShape);
  assert.deepEqual(shape.jumps, [], 'encabezados sin saltos: ' + shape.levels.join(','));
  assert.equal(shape.h1, 1);
  assert.ok(shape.levels.includes(3), 'llega a h3');
  assert.deepEqual(shape.small, [], 'controles de menos de 44 px');
  assert.ok(shape.height <= 1750, 'el resultado mide ' + shape.height + ' px a 390');
  assert.deepEqual(await textsOf(page, '#s-result .why-list .why-a'), exp.why, '«Por qué te salió» coincide con whyAnswers');
  assert.deepEqual(await textsOf(page, '#s-result .why-list .sr-only'), whyAnswers(SETS[3], exp.ans, exp.top).map((i) => SETS[3].qs[i].q + ': '), 'la pregunta, para lectores de pantalla');
  await checkLines(page, exp);
  assert.match(await page.textContent('#s-result .line-card.sugg'), new RegExp(exp.line.company));
  assert.equal(await page.locator('#s-result .res-other').count(), 2);
  assert.match(await page.textContent('#s-result'), /Es una afinidad para empezar a explorar, no un veredicto\./);
  assert.match(await page.textContent('#s-result #device-note'), /Tu resultado queda en este dispositivo\. Con cuenta lo conservas en todos\./);
  assert.equal(await page.locator('#s-result button:has-text("Mis respuestas")').count(), 0, 'Mis respuestas solo con sesión');
  assert.equal(await page.evaluate(() => window.__db.mapa_respuestas.length), 0, 'sin cuenta no se inserta nada');
  assert.deepEqual(JSON.parse(await quizKey(page)).answers, exp.ans, 'mapa.quiz guardado');
  assert.equal(JSON.parse(await quizKey(page)).v, 3);
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await page.evaluate(noHScroll), true, 'sin scroll horizontal a 320 px');
  await page.setViewportSize({ width: 390, height: 844 });

  setStep('Descubre: con Tab, el foco no queda tapado por la barra inferior');
  await page.focus('#s-result #result-goal');
  const focused = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const f = await page.evaluate(() => {
      const e = document.activeElement;
      if (!e || !e.closest('#s-result')) return null;
      return { bottom: e.getBoundingClientRect().bottom, bar: document.getElementById('tabbar').getBoundingClientRect().top, t: e.textContent.trim() };
    });
    if (!f) break;
    focused.push(f.t);
    assert.ok(f.bottom <= f.bar, '«' + f.t + '» queda bajo la barra inferior (' + f.bottom + ' > ' + f.bar + ')');
  }
  // Que no pase sin medir: recorre al menos 5 controles (también el nombre y «Descargar PDF») y llega hasta el último del resultado.
  assert.ok(focused.length >= 5, 'controles revisados: ' + focused.join(' | '));
  assert.ok(focused.includes('Descargar PDF'), 'pasa por «Descargar PDF»: ' + focused.join(' | '));
  assert.equal(focused[focused.length - 1], 'Crear una cuenta en Yo', 'el último es el botón de #device-note');

  setStep('Descubre: «Ver detalle» plegado');
  assert.equal(await page.evaluate(() => document.querySelector('#s-result details.result-more').open), false, 'cerrado al llegar');
  assert.equal(await page.isVisible('#s-result .bars'), false);
  await page.click('#s-result details.result-more > summary');
  assert.equal(await page.locator('#s-result .bar-row:visible').count(), 9, 'barras de las 9 áreas');
  assert.ok(await page.locator('#s-result .projects li:visible').count() >= 3, 'proyectos');
  assert.equal(await page.locator('#s-result .result-more .other:visible').count(), 6, 'las otras seis áreas');
  assert.equal(await page.locator('#s-result .steps li:visible').count(), 3);
  assert.deepEqual((await page.evaluate(resultShape)).small, [], 'controles de menos de 44 px con el detalle abierto');

  setStep('Descubre: copiar mi resultado');
  assert.equal(await page.locator('#s-result [role=status]').count(), 1, 'un solo role=status');
  await page.click('#copy-result');
  await page.waitForFunction(() => document.getElementById('copy-status').textContent === 'Copiado');
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), new RegExp('^Mi mapa de áreas: 1\\) ' + exp.name));
  assert.equal(await page.isDisabled('#copy-result'), false, 'el botón no se deshabilita');
  await page.waitForFunction(() => document.getElementById('copy-status').textContent === '', null, { timeout: 4000 });
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('sin permiso')); });
  await page.click('#copy-result');
  await page.waitForFunction(() => /No se pudo copiar/.test(document.getElementById('copy-status').textContent));
  assert.equal(await page.isVisible('#share-text'), true, 'aparece el texto seleccionable');
  assert.match(await page.inputValue('#share-text'), /^Mi mapa de áreas: /);
  assert.equal(await page.isDisabled('#copy-result'), false);
  await page.waitForTimeout(1500);
  await page.click('#copy-result'); // otro clic reinicia los 2 s
  await page.waitForTimeout(1000);
  assert.match(await page.textContent('#copy-status'), /No se pudo copiar/, 'el temporizador se reinició');
  await page.waitForFunction(() => document.getElementById('copy-status').textContent === '', null, { timeout: 4000 });
  await page.click('#s-result #device-note button:has-text("Crear una cuenta en Yo")');
  await page.waitForSelector('#s-yo:not([hidden])');
  assert.equal(await page.isVisible('#s-yo button:has-text("Guarda tu progreso en la nube")'), true, '«Crear una cuenta en Yo» lleva al acceso');

  setStep('Descubre: al recargar sin meta se entra en el resultado; «Volver a hacerlo»');
  await page.reload();
  await page.waitForSelector('#s-result:not([hidden])');
  assert.equal(await page.textContent('#s-result h1'), exp.name);
  assert.equal(await page.getAttribute('#tabbar [data-tab=descubre]', 'aria-current'), 'page');
  assert.equal(await page.evaluate(() => document.querySelector('#s-result details.result-more').open), false);
  await page.click('#s-result #quiz-again');
  await page.waitForFunction(() => !document.getElementById('s-quiz').hidden && document.getElementById('counter').textContent === 'Pregunta 1 de 8');
  await page.click('#back');
  await page.waitForSelector('#s-result:not([hidden])');

  setStep('Descubre: «Elegir como meta» y «Ver en el mapa»');
  await page.click('#s-result #result-goal');
  await page.waitForSelector('#s-hoy:not([hidden])');
  await page.waitForFunction((t) => document.getElementById('notices').textContent.includes('Meta cambiada a ' + t + '.'), exp.line.title);
  // Con movimiento reducido el aviso no se anima y se ve entero desde el principio.
  assert.equal(await page.evaluate(() => { const cs = getComputedStyle(document.querySelector('#notices .notice')); return cs.animationName + ' ' + cs.opacity; }), 'none 1');
  assert.equal((await localState(page)).goal, exp.line.id);
  assert.equal(await page.locator('#s-hoy .quiz-tip').count(), 0, 'con resultado no hay tarjeta en Hoy');
  await page.click('#tabbar [data-tab=descubre]');
  await page.waitForSelector('#s-result:not([hidden])');
  assert.equal(await page.textContent('#s-result #result-goal'), 'Ir a Hoy', 'la línea ya es la meta');
  assert.match(await page.textContent('#s-result .line-card.sugg'), /Tu meta actual/);
  await page.click('#s-result #result-goal');
  await page.waitForSelector('#s-hoy:not([hidden])');
  await page.click('#tabbar [data-tab=descubre]');
  await page.click('#s-result .line-card.sugg .line-link');
  await page.waitForSelector('#s-linea:not([hidden])');
  assert.equal(await page.textContent('#s-linea h1'), exp.line.title);

  setStep('Descubre: sin ninguna línea para las áreas');
  await page.click('#tabbar [data-tab=descubre]');
  await page.waitForSelector('#s-result:not([hidden])');
  await page.evaluate(() => {
    const keep = [suggestLine, lineForArea];
    window.suggestLine = () => ({ line: null, area: null, exact: false });
    window.lineForArea = () => null;
    renderResult(savedQuiz(), { fresh: false });
    window.suggestLine = keep[0];
    window.lineForArea = keep[1];
  });
  assert.match(await page.textContent('#s-result'), /Tu línea sugerida[^]*Por ahora no hay vacantes para tus áreas\./);
  assert.equal(await page.locator('#s-result .line-card.sugg, #s-result #result-goal').count(), 0);
  assert.equal(await page.locator('#s-result .res-others p:text-is("Aún sin vacante en el mapa.")').count(), 2);

  setStep('Descubre: Yo sin el cuestionario; «Borrar mis datos» limpia el resultado');
  await page.click('#tabbar [data-tab=yo]');
  await page.waitForSelector('#s-yo:not([hidden])');
  assert.doesNotMatch(await page.textContent('#s-yo'), /¿Qué área va contigo\?/);
  assert.equal(await page.locator('#s-yo button:has-text("Mis respuestas")').count(), 0);
  await page.evaluate(() => localStorage.setItem('mapa.quizTip', '1'));
  const del = page.locator('#s-yo button.danger');
  await del.click();
  await del.click();
  await page.waitForSelector('#s-entrada:not([hidden])');
  assert.equal(await quizKey(page), null);
  assert.equal(await tipKey(page), null);
  assert.equal(await page.evaluate(() => savedQuiz()), null, 'ni en memoria');
  assert.deepEqual(errors, [], 'errores de JS en Descubre');
  await ctx.close();

  setStep('Descubre: «Investigación» primero no tiene vacante');
  const ik = keysFor('inv');
  const ie = expectedResult(ik);
  assert.equal(ie.top, 'inv', 'la trayectoria de prueba deja Investigación primero');
  const ctxI = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const I = await openHome(ctxI);
  await I.page.click('#door-quiz');
  await answerQuiz(I.page, ik);
  assert.equal(await I.page.textContent('#s-result h1'), AREAS.inv.name);
  assert.equal(await I.page.textContent('#s-result #no-vacancy'), 'Aún no tenemos una vacante de investigación; te sugerimos la de ' + AREAS[ie.area].name.toLowerCase() + ', tu siguiente área.');
  await checkLines(I.page, ie);
  assert.deepEqual(await textsOf(I.page, '#s-result .why-list .why-a'), ie.why);
  const ishape = await I.page.evaluate(resultShape);
  assert.deepEqual(ishape.jumps, []);
  assert.deepEqual(ishape.small, []);
  assert.ok(ishape.height <= 1750, 'el resultado de investigación mide ' + ishape.height + ' px a 390');
  assert.deepEqual(I.errors, []);
  await ctxI.close();

  setStep('Descubre: una línea «Meta a …» dice cuánto falta');
  const mk = keysFor('ml');
  const me = expectedResult(mk);
  assert.equal(me.top, 'ml', 'la trayectoria de prueba deja Ciencia de datos primero');
  assert.notEqual(me.line.level, 'Para empezar', 'y su línea es una meta a mediano plazo');
  const ctxML = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const ML = await openHome(ctxML);
  await ML.page.click('#door-quiz');
  await answerQuiz(ML.page, mk);
  await checkLines(ML.page, me);
  assert.ok((await ML.page.evaluate(resultShape)).height <= 1750);
  assert.deepEqual(ML.errors, []);
  await ctxML.close();

  setStep('Descubre: el peor caso de altura (Investigación primero, con sesión y aviso de fallo)');
  for (const keys of ['14441211', '11141151', ik]) { // 14441211: el máximo de la enumeración completa (respuestas 03330100)
    const ctxP = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctxP.addInitScript(() => { window.__failInsert = true; });
    const P = await openHome(ctxP, { session: true });
    await P.page.click('#door-quiz');
    await answerQuiz(P.page, keys);
    await P.page.waitForFunction(() => /No se pudo guardar en tu cuenta/.test(document.getElementById('save-note').textContent));
    const ph = (await P.page.evaluate(resultShape)).height;
    assert.ok(ph <= 1750, 'el resultado ' + keys + ' con sesión y aviso de fallo mide ' + ph + ' px a 390');
    console.log('  resultado ' + keys + ' con sesión y aviso de fallo: ' + ph + ' px a 390');
    assert.deepEqual(P.errors, []);
    await ctxP.close();
  }

  setStep('Descubre: tarjeta de Hoy');
  const ctxH = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const H = await openHome(ctxH, { local: JSON.stringify(progressState()) });
  const tipLast = () => H.page.evaluate(() => document.querySelector('#s-hoy').lastElementChild.classList.contains('quiz-tip'));
  await H.page.waitForSelector('#s-hoy .quiz-tip');
  assert.equal(await tipLast(), true, 'va debajo de la sesión y de las otras líneas');
  assert.match(await H.page.textContent('#s-hoy .quiz-tip'), /¿Dudas si esta es tu área\?[^]*5 minutos/);
  await H.page.click('#s-hoy .session-cta');
  await H.page.waitForSelector('#s-sesion .ses-card');
  assert.equal(await H.page.locator('#s-sesion .quiz-tip').count(), 0, 'no hay tarjeta dentro de la sesión');
  await H.page.click('#s-sesion button:has-text("Salir")');
  await H.page.waitForSelector('#s-hoy:not([hidden])');
  assert.equal(await tipLast(), true, 'al salir de la sesión sigue al final de Hoy');
  await H.page.click('#s-hoy #tip-go');
  await H.page.waitForFunction(() => !document.getElementById('s-quiz').hidden && document.getElementById('counter').textContent === 'Pregunta 1 de 8');
  await H.page.click('#back');
  await H.page.waitForSelector('#s-hoy:not([hidden]) .quiz-tip');
  await H.page.click('#s-hoy #tip-no');
  assert.equal(await H.page.locator('#s-hoy .quiz-tip').count(), 0);
  assert.equal(await tipKey(H.page), '1');
  await H.page.reload();
  await H.page.waitForSelector('#s-hoy:not([hidden])');
  assert.equal(await H.page.locator('#s-hoy .quiz-tip').count(), 0, 'no vuelve tras recargar');
  await H.page.click('#s-hoy .session-cta');
  await H.page.waitForSelector('#s-sesion .ses-card');
  assert.equal(await H.page.locator('#s-sesion .quiz-tip').count(), 0);
  await H.page.click('#s-sesion button:has-text("Salir")');
  await H.page.waitForSelector('#s-hoy:not([hidden])');
  assert.equal(await H.page.locator('#s-hoy .quiz-tip').count(), 0, 'descartada, no vuelve al salir de la sesión');
  assert.deepEqual(H.errors, []);
  await ctxH.close();

  setStep('Descubre: con cuenta se guarda un intento v3; un intento v1 sigue legible');
  const v1 = Array(SETS[1].qs.length).fill(0);
  const oldRow = { id: 'v1old', user_id: 'u1', email: 'alumno@test.mx', created_at: '2026-10-01T12:00:00Z', answers: v1,
    scores: Object.fromEntries(scoreAnswers(v1, 1).map((r) => [r.key, r.pct])), quiz_version: 1 };
  const ctxS = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const S = await openHome(ctxS, { session: true, seed: { mapa_respuestas: [oldRow] }, local: JSON.stringify(progressState()) });
  await S.page.waitForSelector('#s-hoy:not([hidden])');
  await takeQuiz(S.page);
  await S.page.waitForFunction(() => /Guardado en tu cuenta/.test(document.getElementById('save-note').textContent));
  const rows = await S.page.evaluate(() => window.__db.mapa_respuestas);
  assert.equal(rows.length, 2, 'un insert');
  assert.equal(rows[1].quiz_version, 3);
  assert.deepEqual(rows[1].answers, exp.ans);
  assert.equal(await S.page.locator('#s-result #device-note').count(), 0);
  await S.page.click('#tabbar [data-tab=hoy]');
  await S.page.click('#tabbar [data-tab=descubre]');
  await S.page.waitForSelector('#s-result:not([hidden])');
  await S.page.waitForTimeout(300);
  assert.equal(await S.page.evaluate(() => window.__db.mapa_respuestas.length), 2, 'reabrir Descubre no inserta otro');
  await S.page.click('#s-result button:has-text("Mis respuestas")');
  await S.page.waitForSelector('#s-history:not([hidden]) table');
  assert.equal(await S.page.locator('#s-history details.attempt').count(), 2);
  const oldAttempt = S.page.locator('#s-history details.attempt').nth(1);
  assert.match(await oldAttempt.locator('summary').textContent(), new RegExp(SETS[1].name));
  await oldAttempt.locator('summary').click();
  assert.equal(await oldAttempt.locator('.qa li').count(), SETS[1].qs.length, 'el intento v1 se lee con sus preguntas');
  assert.match(await oldAttempt.locator('.qa').textContent(), new RegExp(SETS[1].qs[0].q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await S.page.click('#s-history .topnav button');
  await S.page.waitForSelector('#s-yo:not([hidden])');
  assert.doesNotMatch(await S.page.textContent('#s-yo'), /¿Qué área va contigo\?/);
  assert.equal(await S.page.locator('#s-yo #account #to-history').count(), 1, 'Mis respuestas en la tarjeta de cuenta');
  await S.page.evaluate(() => { window.__failInsert = true; });
  await takeQuiz(S.page);
  await S.page.waitForFunction(() => /No se pudo guardar en tu cuenta/.test(document.getElementById('save-note').textContent));
  assert.equal(await S.page.isVisible('#s-result h1'), true, 'el resultado sigue visible');
  assert.equal(await S.page.evaluate(() => window.__db.mapa_respuestas.length), 2);
  await S.page.evaluate(() => { window.__failInsert = false; localStorage.setItem('mapa.quizTip', '1'); });
  await S.page.click('#tabbar [data-tab=yo]');
  await S.page.click('#s-yo #logout');
  await S.page.waitForSelector('#s-entrada:not([hidden])');
  assert.equal(await quizKey(S.page), null, 'cerrar sesión borra mapa.quiz');
  assert.equal(await tipKey(S.page), null, 'y mapa.quizTip');
  assert.equal(await S.page.evaluate(() => savedQuiz()), null);
  assert.deepEqual(S.errors, []);
  await ctxS.close();

  setStep('Descubre: un resultado hecho sin cuenta se sube una vez al iniciar sesión');
  const ctxU = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const U = await openHome(ctxU);
  await U.page.click('#door-quiz');
  await answerQuiz(U.page, '11111111');
  assert.equal((await answerRows(U.page)).length, 0);
  assert.equal((await quizRec(U.page)).up, undefined);
  await U.page.evaluate(() => window.__fakeLogin());
  await U.page.waitForFunction(() => /Guardado en tu cuenta/.test(document.getElementById('save-note').textContent));
  let urows = await answerRows(U.page);
  assert.equal(urows.length, 1, 'exactamente un insert');
  assert.equal(urows[0].quiz_version, 3);
  assert.deepEqual(urows[0].answers, exp.ans);
  assert.equal((await quizRec(U.page)).up, 1, 'mapa.quiz queda marcado');
  assert.equal((await quizRec(U.page)).c, undefined, 'sin reclamo pendiente');
  assert.equal(await U.page.locator('#s-result #device-note').count(), 0);
  await U.page.evaluate(() => window.__fakeLogin()); // otro SIGNED_IN: no lo vuelve a subir
  await U.page.click('#tabbar [data-tab=mapa]');
  await U.page.click('#tabbar [data-tab=descubre]');
  await U.page.waitForSelector('#s-result:not([hidden])');
  await U.page.waitForTimeout(300);
  assert.equal((await answerRows(U.page)).length, 1, 'reabrir no duplica');
  assert.match(await U.page.textContent('#save-note'), /Guardado en tu cuenta/);
  await U.page.click('#s-result #result-history');
  await U.page.waitForSelector('#s-history:not([hidden]) table');
  assert.equal(await U.page.locator('#s-history details.attempt').count(), 1, 'Mis respuestas lo lista');
  assert.deepEqual(U.errors, []);
  await ctxU.close();

  setStep('Descubre: un resultado guardado sin marca se sube al abrir con sesión, una sola vez');
  const unmarked = JSON.stringify({ v: 3, t: 1762905600000, answers: exp.ans });
  const ctxG = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const G = await openHome(ctxG, { session: true, quiz: unmarked });
  await G.page.waitForSelector('#s-result:not([hidden])');
  await G.page.waitForFunction(() => /Guardado en tu cuenta/.test((document.getElementById('save-note') || {}).textContent || ''));
  await G.page.waitForFunction(() => pendingSyncs.length === 0);
  assert.equal((await answerRows(G.page)).length, 1, 'getSession, SIGNED_IN y redibujos: un solo insert');
  assert.equal((await quizRec(G.page)).up, 1);
  // Otra carga con sesión (sin volver a sembrar mapa.quiz; el Supabase falso empieza vacío: lo que haya es nuevo).
  // No se usa reload(): la marca de siembra de openHome vive en sessionStorage, que a veces no sobrevive a una recarga de file://.
  const G2 = await openHome(ctxG, { session: true });
  await G2.page.waitForSelector('#s-result:not([hidden]) #save-note');
  await G2.page.waitForFunction(() => pendingSyncs.length === 0);
  await G2.page.waitForTimeout(300);
  assert.equal((await answerRows(G2.page)).length, 0, 'ya marcado: no se vuelve a subir');
  assert.match(await G2.page.textContent('#save-note'), /Guardado en tu cuenta/);
  assert.deepEqual(G.errors, []);
  assert.deepEqual(G2.errors, []);
  await ctxG.close();

  setStep('Descubre: cerrar sesión no borra un resultado que no se pudo subir');
  const ctxO = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const O = await openHome(ctxO, { session: true });
  await O.page.waitForFunction(() => !!session);
  // Solo falla el insert del cuestionario (__failInsert también haría fallar la sincronización del progreso).
  await O.page.evaluate(() => { window.__realSave = saveAttempt; window.saveAttempt = () => Promise.reject(new Error('sin red')); });
  await O.page.click('#door-quiz');
  await answerQuiz(O.page, '11111111');
  await O.page.waitForFunction(() => /No se pudo guardar en tu cuenta/.test(document.getElementById('save-note').textContent));
  await O.page.click('#tabbar [data-tab=yo]');
  await O.page.click('#s-yo #logout');
  await O.page.waitForFunction(() => /No se pudo guardar tu último resultado del cuestionario/.test(document.getElementById('logout-msg').textContent));
  assert.notEqual(await quizKey(O.page), null, 'no se borra mapa.quiz');
  assert.equal((await quizRec(O.page)).up, undefined);
  assert.equal(await O.page.evaluate(() => !!session), true, 'la sesión sigue abierta');
  assert.equal((await O.page.textContent('#s-yo #logout')).trim(), 'Reintentar');
  assert.equal(await O.page.isVisible('#s-yo #logout-keep'), true, 'ofrece cerrar sin borrar');
  assert.equal((await answerRows(O.page)).length, 0);
  await O.page.evaluate(() => { window.saveAttempt = window.__realSave; });
  await O.page.click('#s-yo #logout');
  await O.page.waitForSelector('#s-entrada:not([hidden])');
  assert.equal((await answerRows(O.page)).length, 1, 'al reintentar se sube una vez');
  assert.equal(await quizKey(O.page), null, 'y se borra lo local');
  assert.equal(await O.page.evaluate(() => !!session), false);
  assert.deepEqual(O.errors, []);
  await ctxO.close();

  // Web Locks que fallan (p. ej. SecurityError en un origen opaco): se sigue por el reclamo con ficha.
  for (const mode of ['lanza', 'rechaza']) {
    setStep('Descubre: si navigator.locks.request ' + mode + ', el resultado se dibuja y se sube una vez');
    const ctxK = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctxK.addInitScript((m) => {
      navigator.locks.request = m === 'lanza'
        ? function () { throw new DOMException('no se permite', 'SecurityError'); }
        : function () { return Promise.reject(new DOMException('no se permite', 'SecurityError')); };
    }, mode);
    const K = await openHome(ctxK, { session: true });
    await K.page.waitForFunction(() => !!session);
    await K.page.click('#door-quiz');
    await answerQuiz(K.page, '11111111');
    assert.equal(await K.page.textContent('#s-result h1'), exp.name);
    assert.equal(await K.page.locator('#s-result #result-goal').count(), 1, 'el resultado se dibujó completo');
    await K.page.waitForFunction(() => /Guardado en tu cuenta/.test(document.getElementById('save-note').textContent));
    await K.page.click('#tabbar [data-tab=mapa]');
    await K.page.click('#tabbar [data-tab=descubre]');
    await K.page.waitForSelector('#s-result:not([hidden])');
    await K.page.waitForTimeout(300);
    assert.equal((await answerRows(K.page)).length, 1, 'exactamente una fila');
    assert.equal((await quizRec(K.page)).up, 1);
    assert.deepEqual(K.errors, []);
    await ctxK.close();
  }

  setStep('Descubre: un insert colgado cuenta como fallo a tiempo y, si responde después, se marca sin repetir');
  const ctxL2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const L2 = await openHome(ctxL2, { session: true });
  await L2.page.waitForFunction(() => !!session);
  await L2.page.evaluate(() => {
    QUIZ_UPLOAD_TIMEOUT_MS = 400; // en vez de 20 s
    const orig = saveAttempt;
    window.__rel = [];
    window.saveAttempt = function () { const a = arguments; return new Promise((r) => { window.__rel.push(r); }).then(() => orig.apply(null, a)); };
  });
  await L2.page.click('#door-quiz');
  await answerQuiz(L2.page, '11111111');
  await L2.page.waitForFunction(() => /No se pudo guardar en tu cuenta \(no respondió a tiempo\)/.test(document.getElementById('save-note').textContent));
  const lrec = await quizRec(L2.page);
  assert.equal(lrec.up, undefined, 'sin marca');
  assert.deepEqual(await L2.page.evaluate(() => navigator.locks.query().then((q) => q.held.length)), 0, 'el lock quedó libre');
  assert.equal((await answerRows(L2.page)).length, 0);
  await L2.page.evaluate(() => window.__rel[0]()); // el insert colgado responde tarde, y bien
  await L2.page.waitForFunction(() => window.__db.mapa_respuestas.length === 1);
  await L2.page.waitForFunction(() => /Guardado en tu cuenta/.test(document.getElementById('save-note').textContent));
  assert.equal((await quizRec(L2.page)).up, 1, 'se marca al responder tarde');
  await L2.page.click('#tabbar [data-tab=mapa]');
  await L2.page.click('#tabbar [data-tab=descubre]');
  await L2.page.waitForSelector('#s-result:not([hidden])');
  await L2.page.waitForTimeout(300);
  assert.equal(await L2.page.evaluate(() => window.__rel.length), 1, 'reabrir no vuelve a subirlo');
  assert.equal((await answerRows(L2.page)).length, 1);
  assert.deepEqual(L2.errors, []);
  await ctxL2.close();

  setStep('Descubre: si la subida falla no se marca y se reintenta');
  const ctxF = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctxF.addInitScript(() => { window.__failInsert = true; });
  const F = await openHome(ctxF, { session: true, quiz: unmarked });
  await F.page.waitForSelector('#s-result:not([hidden])');
  await F.page.waitForFunction(() => /No se pudo guardar en tu cuenta/.test((document.getElementById('save-note') || {}).textContent || ''));
  assert.equal((await answerRows(F.page)).length, 0);
  const frec = await quizRec(F.page);
  assert.equal(frec.up, undefined, 'sin marca');
  assert.equal(frec.c, undefined, 'y sin reclamo');
  await F.page.evaluate(() => { window.__failInsert = false; });
  await F.page.click('#tabbar [data-tab=mapa]');
  await F.page.click('#tabbar [data-tab=descubre]');
  await F.page.waitForFunction(() => /Guardado en tu cuenta/.test(document.getElementById('save-note').textContent));
  assert.equal((await answerRows(F.page)).length, 1);
  assert.equal((await quizRec(F.page)).up, 1);
  assert.deepEqual(F.errors, []);
  await ctxF.close();

  for (const noLocks of [false, true]) {
    setStep('Descubre: dos pestañas que abren a la vez suben el resultado una sola vez (' + (noLocks ? 'sin' : 'con') + ' Web Locks)');
    for (let run = 0; run < TWO_TABS_RUNS; run++) {
      assert.equal(await twoTabsOnce(browser, unmarked, noLocks), 1, 'corrida ' + (run + 1) + ': exactamente una fila');
    }
  }

  setStep('Descubre: sin localStorage, rehacer con una subida en vuelo no duplica el segundo intento');
  const ctxD = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const Dp = await openHome(ctxD, { noStorage: true, session: true });
  await Dp.page.waitForFunction(() => !!session);
  // Cada insert espera a que la prueba lo suelte (__rel[k]()).
  await Dp.page.evaluate(() => {
    const orig = saveAttempt;
    window.__rel = [];
    window.saveAttempt = function () { const a = arguments; return new Promise((r) => { window.__rel.push(r); }).then(() => orig.apply(null, a)); };
  });
  await Dp.page.click('#door-quiz');
  await answerQuiz(Dp.page, '11111111');
  await Dp.page.click('#s-result #quiz-again');
  await answerQuiz(Dp.page, '11111111'); // mismas respuestas, otro intento
  await Dp.page.waitForFunction(() => window.__rel.length === 2);
  await Dp.page.evaluate(() => window.__rel[0]()); // termina el primero; el segundo sigue en vuelo
  await Dp.page.waitForFunction(() => window.__db.mapa_respuestas.length === 1);
  assert.equal(await Dp.page.textContent('#save-note'), 'Guardando tu resultado en tu cuenta…', 'el aviso es el del intento en pantalla');
  await Dp.page.evaluate(() => refreshScreen());
  await Dp.page.waitForTimeout(300);
  assert.equal(await Dp.page.evaluate(() => window.__rel.length), 2, 'redibujar no empieza otra subida del segundo intento');
  await Dp.page.evaluate(() => window.__rel[1]());
  await Dp.page.waitForFunction(() => /Guardado en tu cuenta/.test(document.getElementById('save-note').textContent));
  await Dp.page.evaluate(() => refreshScreen());
  await Dp.page.waitForTimeout(300);
  assert.equal(await Dp.page.evaluate(() => window.__rel.length), 2);
  assert.equal((await answerRows(Dp.page)).length, 2, 'dos intentos, dos filas');
  assert.deepEqual(Dp.errors, []);
  await ctxD.close();

  setStep('Descubre: «Por qué te salió» con una sola respuesta');
  const k1 = oneWhyKeys();
  assert.ok(k1, 'hay combinaciones con una sola respuesta');
  const e1 = expectedResult(k1);
  assert.equal(e1.why.length, 1);
  const ctxW1 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const W1 = await openHome(ctxW1);
  await W1.page.click('#door-quiz');
  await answerQuiz(W1.page, k1);
  assert.equal(await W1.page.textContent('#s-result #why-intro'), 'La respuesta que más te acercó a esta área:');
  assert.deepEqual(await textsOf(W1.page, '#s-result .why-list .why-a'), e1.why);
  // «Borrar mis datos» sin sesión: menciona el resultado y no la cuenta.
  await W1.page.click('#tabbar [data-tab=yo]');
  const hint0 = await W1.page.locator('#s-yo button.danger').locator('xpath=../preceding-sibling::p[1]').textContent();
  assert.equal(hint0, 'Borra de este dispositivo tu progreso de estudio y tu último resultado del cuestionario.');
  assert.deepEqual(W1.errors, []);
  await ctxW1.close();

  setStep('Descubre: al redibujar el resultado (inicio de sesión) el foco se queda en su botón');
  const ctxFo = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const Fo = await openHome(ctxFo);
  await Fo.page.click('#door-quiz');
  await answerQuiz(Fo.page, '11111111');
  await Fo.page.focus('#s-result #quiz-again');
  const y0 = await Fo.page.evaluate(() => window.scrollY);
  assert.ok(y0 > 0, 'el botón está más abajo del primer pantallazo');
  await Fo.page.evaluate(() => window.__fakeLogin());
  await Fo.page.waitForSelector('#s-result #save-note');
  assert.equal(await Fo.page.evaluate(() => document.activeElement.id), 'quiz-again', 'el foco sigue en «Volver a hacerlo»');
  // El pie con sesión es un poco más bajo, así que el navegador puede subir la página lo que se acortó; no salta arriba.
  const vis = await Fo.page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return { y: window.scrollY, top: r.top, bottom: r.bottom, bar: document.getElementById('tabbar').getBoundingClientRect().top }; });
  assert.ok(vis.y > 0 && vis.top >= 0 && vis.bottom <= vis.bar, 'el botón sigue a la vista: ' + JSON.stringify(vis));
  // Un redibujo que no cambia la altura no mueve la página.
  const y1 = await Fo.page.evaluate(() => window.scrollY);
  await Fo.page.evaluate(() => refreshScreen());
  assert.equal(await Fo.page.evaluate(() => document.activeElement.id), 'quiz-again');
  assert.equal(await Fo.page.evaluate(() => window.scrollY), y1, 'y la página no se movió');
  await Fo.page.focus('#s-result #result-more-sum');
  await Fo.page.evaluate(() => refreshScreen());
  assert.equal(await Fo.page.evaluate(() => document.activeElement.id), 'result-more-sum', 'también en «Ver detalle»');
  await Fo.page.focus('#s-result .res-others .line-link');
  const linkLine = await Fo.page.evaluate(() => document.activeElement.getAttribute('data-line'));
  await Fo.page.evaluate(() => refreshScreen());
  assert.equal(await Fo.page.evaluate(() => document.activeElement.getAttribute('data-line')), linkLine, 'y en un enlace de línea');
  assert.deepEqual(Fo.errors, []);
  await ctxFo.close();

  setStep('Descubre: un resultado ya subido no cruza a otra cuenta; «Guardado en tu cuenta.» solo para la suya');
  const ctxAB = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const AB = await openHome(ctxAB, { session: true });
  await AB.page.waitForFunction(() => !!session);
  await AB.page.click('#door-quiz');
  await answerQuiz(AB.page, '11111111');
  await AB.page.waitForFunction(() => /Guardado en tu cuenta/.test(document.getElementById('save-note').textContent));
  assert.equal((await quizRec(AB.page)).uid, 'u1', 'la marca dice de quién es');
  // «Borrar mis datos» con sesión: también dice dónde se borran los intentos de la cuenta.
  await AB.page.click('#tabbar [data-tab=yo]');
  assert.match(await AB.page.locator('#s-yo button.danger').locator('xpath=../preceding-sibling::p[1]').textContent(), /tu último resultado del cuestionario[^]*se borran desde Mis respuestas\.$/);
  await AB.page.evaluate(() => document.getElementById('logout-keep').click()); // «Cerrar sesión sin borrar» (oculto hasta que falla algo)
  await AB.page.waitForSelector('#s-yo button:has-text("Guarda tu progreso en la nube")');
  assert.equal((await quizRec(AB.page)).up, 1, 'sin borrar, la marca de Ana se queda');
  await AB.page.click('#tabbar [data-tab=descubre]');
  await AB.page.waitForSelector('#s-result:not([hidden]) #device-note');
  await AB.page.evaluate(() => {
    const orig = saveAttempt;
    window.__calls = 0;
    window.saveAttempt = function () { window.__calls++; return orig.apply(null, arguments); };
  });
  // Entra Beto en el mismo navegador: el resultado de Ana ya está subido y no cruza a su cuenta.
  await AB.page.evaluate(() => window.__fakeLogin({ id: 'u2', email: 'beto@test.mx' }));
  await AB.page.waitForSelector('#s-result #save-note');
  await AB.page.waitForFunction(() => pendingSyncs.length === 0);
  await AB.page.waitForTimeout(400);
  assert.equal(await AB.page.evaluate(() => window.__calls), 0, 'no se intenta subir');
  assert.equal((await answerRows(AB.page)).filter((r) => r.user_id === 'u2').length, 0, 'Beto no tiene filas');
  assert.equal(await AB.page.textContent('#save-note'), 'Este resultado se guardó en otra cuenta; no se sube a la tuya.', 'sin «Guardado en tu cuenta.»');
  assert.deepEqual(await quizRec(AB.page), { v: 3, t: (await quizRec(AB.page)).t, answers: exp.ans, up: 1, uid: 'u1' }, 'la marca sigue siendo de Ana');
  assert.equal(await AB.page.evaluate(() => pendingQuiz()), null, 'nada pendiente: «Cerrar sesión» no se bloquea');
  // Beto sale sin borrar y vuelve Ana: sigue con su única fila y recupera su aviso.
  await AB.page.click('#tabbar [data-tab=yo]');
  await AB.page.evaluate(() => document.getElementById('logout-keep').click());
  await AB.page.waitForSelector('#s-yo button:has-text("Guarda tu progreso en la nube")');
  await AB.page.click('#tabbar [data-tab=descubre]');
  await AB.page.waitForSelector('#s-result:not([hidden]) #device-note');
  await AB.page.evaluate(() => window.__fakeLogin({ id: 'u1', email: 'alumno@test.mx' }));
  await AB.page.waitForFunction(() => /^Guardado en tu cuenta\.$/.test((document.getElementById('save-note') || {}).textContent || ''));
  await AB.page.waitForTimeout(400);
  assert.equal(await AB.page.evaluate(() => window.__calls), 0);
  assert.equal((await answerRows(AB.page)).filter((r) => r.user_id === 'u1').length, 1, 'Ana sigue con una fila');
  assert.equal((await answerRows(AB.page)).length, 1);
  assert.deepEqual(AB.errors, []);
  await ctxAB.close();

  setStep('Descubre: si el almacenamiento no deja escribir la marca, la subida cuenta igual');
  const ctxQ6 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  // Después de sembrar «mapa.quiz», escribir esa llave lanza (cuota llena); lo demás sí se puede escribir.
  await ctxQ6.addInitScript(() => {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (this === window.localStorage && k === 'mapa.quiz' && window.sessionStorage.getItem('e2e.quiz')) throw new Error('cuota');
      return orig.call(this, k, v);
    };
  });
  const Q6 = await openHome(ctxQ6, { session: true, quiz: unmarked });
  await Q6.page.waitForSelector('#s-result:not([hidden])');
  await Q6.page.waitForFunction(() => /Guardado en tu cuenta/.test((document.getElementById('save-note') || {}).textContent || ''));
  assert.equal((await quizRec(Q6.page)).up, undefined, 'la marca no se pudo escribir');
  await Q6.page.click('#tabbar [data-tab=mapa]');
  await Q6.page.click('#tabbar [data-tab=descubre]');
  await Q6.page.waitForSelector('#s-result:not([hidden])');
  await Q6.page.waitForTimeout(300);
  assert.equal((await answerRows(Q6.page)).length, 1, 'reabrir no vuelve a subirlo');
  assert.match(await Q6.page.textContent('#save-note'), /Guardado en tu cuenta/);
  await Q6.page.click('#tabbar [data-tab=yo]');
  await Q6.page.click('#s-yo #logout');
  await Q6.page.waitForSelector('#s-entrada:not([hidden])', { timeout: 10000 });
  assert.equal((await answerRows(Q6.page)).length, 1, 'cerrar sesión no queda bloqueado ni inserta otra fila');
  assert.deepEqual(Q6.errors, []);
  await ctxQ6.close();

  for (const which of ['history', 'admin']) {
    setStep('Descubre: ' + which + ' se deja al cerrar sesión o borrar en otra pestaña');
    const ctxP2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const PA = await openHome(ctxP2, { session: true, admin: which === 'admin', local: JSON.stringify(progressState()) });
    const PB = await openHome(ctxP2, { session: true, admin: which === 'admin' });
    const openPrivate = async () => {
      await PB.page.evaluate((w) => { if (w === 'history') renderHistory(); else renderAdmin(); }, which);
      await PB.page.waitForSelector('#s-' + which + ':not([hidden])');
    };
    await openPrivate();
    // La otra pestaña cierra sesión (borra lo local): esta recibe el evento storage y deja la pantalla.
    await PA.page.click('#tabbar [data-tab=yo]');
    if (which === 'history') await PA.page.click('#s-yo #logout');
    else { const d = PA.page.locator('#s-yo button.danger'); await d.click(); await d.click(); }
    await PA.page.waitForSelector('#s-entrada:not([hidden])', { timeout: 10000 });
    await PB.page.waitForSelector('#s-' + which, { state: 'hidden' });
    assert.equal(await PB.page.evaluate(() => currentScreen === 'entrada' || currentScreen === 'hoy'), true);
    // Cierre de sesión sin borrado local: el falso de esta página no se entera de otra pestaña, así que se simula el
    // SIGNED_OUT que supabase-js emite en las demás pestañas (__fakeLogout).
    await openPrivate();
    await PB.page.evaluate(() => window.__fakeLogout());
    await PB.page.waitForSelector('#s-' + which, { state: 'hidden' });
    assert.deepEqual(PA.errors, []);
    assert.deepEqual(PB.errors, []);
    await ctxP2.close();
  }

  setStep('Descubre: sin localStorage el resultado y «Elegir como meta» funcionan');
  const ctxN = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const N = await openHome(ctxN, { noStorage: true });
  await N.page.click('#door-quiz');
  await answerQuiz(N.page, '11111111');
  assert.equal(await N.page.textContent('#s-result h1'), exp.name);
  assert.match(await N.page.textContent('#s-result #device-note'), /se pierde al cerrar/);
  await N.page.click('#s-result #result-goal');
  await N.page.waitForSelector('#s-hoy:not([hidden])');
  assert.equal(await N.page.evaluate(() => state.goal), exp.line.id);
  await N.page.click('#tabbar [data-tab=descubre]');
  await N.page.waitForSelector('#s-result:not([hidden])'); // el resultado sigue en memoria durante la visita
  await N.page.evaluate(() => window.__fakeLogin()); // y se sube una vez al iniciar sesión
  await N.page.waitForFunction(() => /Guardado en tu cuenta/.test(document.getElementById('save-note').textContent));
  await N.page.click('#tabbar [data-tab=mapa]');
  await N.page.click('#tabbar [data-tab=descubre]');
  await N.page.waitForSelector('#s-result:not([hidden])');
  await N.page.waitForTimeout(300);
  assert.equal((await answerRows(N.page)).length, 1, 'sin localStorage, la marca en memoria evita otro insert');
  assert.deepEqual(N.errors, []);
  await ctxN.close();

  setStep('Descubre: recargar a media pregunta no guarda un resultado parcial');
  const ctxR = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const Rl = await openHome(ctxR);
  await Rl.page.click('#door-quiz');
  await pressAnswers(Rl.page, '111');
  await Rl.page.waitForFunction(() => document.getElementById('counter').textContent === 'Pregunta 4 de 8');
  await Rl.page.reload();
  await Rl.page.waitForSelector('#s-entrada:not([hidden])');
  assert.equal(await quizKey(Rl.page), null);
  assert.deepEqual(Rl.errors, []);
  await ctxR.close();

  setStep('Descubre: iniciar sesión a media pregunta no saca del cuestionario y se inserta una vez');
  const ctxL = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const L = await openHome(ctxL);
  await L.page.click('#door-quiz');
  await pressAnswers(L.page, '11');
  await L.page.waitForFunction(() => document.getElementById('counter').textContent === 'Pregunta 3 de 8');
  await L.page.evaluate(() => window.__fakeLogin());
  await L.page.waitForFunction(() => window.__db.mapa_progreso.length === 1 && pendingSyncs.length === 0); // el SIGNED_IN ya sincronizó
  assert.equal(await L.page.isVisible('#s-quiz'), true, 'sigue en el cuestionario');
  assert.equal(await L.page.textContent('#counter'), 'Pregunta 3 de 8');
  await answerQuiz(L.page, '11111111', 2);
  await L.page.waitForFunction(() => /Guardado en tu cuenta/.test(document.getElementById('save-note').textContent));
  assert.equal(await L.page.evaluate(() => window.__db.mapa_respuestas.length), 1, 'exactamente un insert');
  // Otro SIGNED_IN con el resultado en pantalla: no cambia de pantalla ni inserta.
  await L.page.evaluate(() => window.__fakeLogin());
  await L.page.waitForTimeout(300);
  assert.equal(await L.page.isVisible('#s-result h1'), true);
  assert.equal(await L.page.evaluate(() => window.__db.mapa_respuestas.length), 1);
  // Doble toque en la última pregunta: un solo resultado y un solo insert.
  await L.page.click('#s-result #quiz-again');
  await pressAnswers(L.page, '1111111');
  await L.page.waitForFunction(() => document.getElementById('counter').textContent === 'Pregunta 8 de 8');
  await L.page.evaluate(() => { const b = document.querySelector('#s-quiz .opt'); b.click(); b.click(); });
  await L.page.keyboard.press('1');
  await L.page.waitForSelector('#s-result:not([hidden])');
  await L.page.keyboard.press('1');
  await L.page.waitForTimeout(500);
  assert.equal(await L.page.evaluate(() => window.__db.mapa_respuestas.length), 2, 'un insert por intento');
  assert.deepEqual(L.errors, []);
  await ctxL.close();

  setStep('Descubre: borrar el resultado en otra pestaña (sin progreso) vuelve a la invitación');
  const ctxW = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const A = await openHome(ctxW);
  await A.page.click('#door-quiz');
  await answerQuiz(A.page, '11111111');
  const B = await openHome(ctxW);
  await B.page.waitForSelector('#s-result:not([hidden])');
  await B.page.click('#tabbar [data-tab=yo]');
  const delB = B.page.locator('#s-yo button.danger');
  await delB.click();
  await delB.click();
  await B.page.waitForSelector('#s-entrada:not([hidden])');
  await A.page.waitForSelector('#s-descubre:not([hidden]) #descubre-start');
  assert.equal(await A.page.evaluate(() => savedQuiz()), null);
  assert.deepEqual(A.errors, []);
  assert.deepEqual(B.errors, []);
  await ctxW.close();
}

// Filas de mapa_progreso para la vista docente. Se arman como texto JSON para que «__proto__» sea una llave propia,
// como llega de la base de datos.
const TEACHER_DAY = '2026-11-10';
const goalOnly = () => ({ v: 2, goal: 'edar-dev-jr', goalT: 1, items: {}, days: {} });
const LONG_EMAIL = 'estudiante.con.un.correo.muy.largo.de.prueba@universidad.ejemplo.edu.mx';
function teacherSeedJson() {
  const deep = '['.repeat(6000) + '1' + ']'.repeat(6000);
  const items = {};
  // Primera estación de safe-soc entera en caja 5 y la segunda empezada: el avance sale de estaciones de su meta.
  const soc = require('../js/data-lineas.js').LINEAS.find((l) => l.id === 'safe-soc').stations;
  for (let n = 0; n < 6; n++) items[soc[0] + '.' + n] = { b: 5, due: '2026-12-20', t: 1 };
  for (let n = 0; n < 2; n++) items[soc[1] + '.' + n] = { b: 2, due: '2026-12-20', t: 1 };
  const otra = { v: 2, goal: 'safe-soc', goalT: 1, items, days: {
    '2026-11-08': { xp: 50, done: true }, '2026-11-09': { xp: 60, done: true }, [TEACHER_DAY]: { xp: 70, done: true } } };
  const weird = '{"v":2,"goal":"constructor","goalT":1,"items":{"__proto__":{"b":5},"git.0":{"b":"mucho"}},"days":{"__proto__":{"xp":999,"done":true},"x":{"xp":50,"done":true},"2026-11-10":{"xp":1e12,"done":true}}}';
  const quiz = (email, n) => ({ id: 'q' + n, user_id: 'u' + n, email, created_at: '2026-11-0' + n + 'T12:00:00Z', answers: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    scores: Object.fromEntries(scoreAnswers([0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 2).map((r) => [r.key, r.pct])), quiz_version: 2 });
  return '{"mapa_progreso":[' + [
    JSON.stringify({ user_id: 'u5', email: 'otra@test.mx', state: otra, updated_at: '2026-11-10T10:00:00Z' }),
    JSON.stringify({ user_id: 'u2', email: 'rara@test.mx', state: { v: 9 }, updated_at: '2026-11-10T09:00:00Z' }),
    '{"user_id":"u3","email":"weird@test.mx","state":' + weird + ',"updated_at":"2026-11-10T08:00:00Z"}',
    // Valores anidados 6000 veces: Number() sobre ellos lanza RangeError; una fila así no debe tumbar la tabla.
    '{"user_id":"u6","email":"hostil@test.mx","state":{"v":2,"goal":"safe-soc","goalT":' + deep + ',"items":{"git.0":{"b":' + deep + '}},"days":{"2026-11-10":{"xp":' + deep + ',"done":false}}},"updated_at":"2026-11-10T06:00:00Z"}',
    JSON.stringify({ user_id: 'u7', email: LONG_EMAIL, state: { v: 2, goal: null, goalT: 0, items: {}, days: {} }, updated_at: '2026-11-10T05:00:00Z' }),
    JSON.stringify({ user_id: 'u4', email: 'nuevo@test.mx', state: { v: 2, goal: null, goalT: 0, items: {}, days: {} }, updated_at: '2026-11-10T07:00:00Z' })
  ].join(',') + '],"mapa_respuestas":' + JSON.stringify([quiz('otra@test.mx', 1), quiz('nuevo@test.mx', 2), quiz('rara@test.mx', 3)]) + '}';
}

async function teacherScenarios(browser, setStep) {
  setStep('vista docente');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const o = await openHome(ctx, { session: true, admin: true, seedJson: teacherSeedJson(), clock: TEACHER_DAY + 'T12:00:00',
    local: JSON.stringify(goalOnly()) });
  const { page } = o;
  await page.click('#tabbar [data-tab=yo]');
  await page.waitForSelector('#s-yo button:has-text("Vista docente")');
  await page.click('#s-yo button:has-text("Vista docente")');
  await page.waitForSelector('#s-admin:not([hidden]) h1');
  assert.equal(await page.textContent('#s-admin h1'), 'Vista docente');
  await page.waitForSelector('#s-admin table.prog tbody tr');
  const heads = await page.locator('#s-admin table.prog thead th').allTextContents();
  assert.deepEqual(heads, ['Correo', 'Meta', '% listo', 'Racha', 'XP', 'Último día']);
  assert.match(await page.textContent('#s-admin table.prog caption'), /progreso de estudio/i);
  assert.equal(await page.locator('#s-admin .tablewrap table.prog').count(), 1);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#s-admin .tablewrap')).overflowX), 'auto');
  const rowsOf = () => page.locator('#s-admin table.prog tbody tr').evaluateAll((trs) =>
    trs.map((tr) => Array.from(tr.children, (c) => c.tagName + ':' + c.textContent.trim())));
  const rows = await rowsOf();
  // Orden: último día desc, empate por correo, sin día al final.
  assert.deepEqual(rows.map((r) => r[0]), ['TH:otra@test.mx', 'TH:weird@test.mx', 'TH:alumno@test.mx', 'TH:' + LONG_EMAIL, 'TH:hostil@test.mx', 'TH:nuevo@test.mx', 'TH:rara@test.mx']);
  const fmt = await page.evaluate(() => fmtDay('2026-11-10'));
  assert.match(rows[0][1], /^TD:L5\s*Analista SOC Tier 2$/);
  assert.match(rows[0][2], /^TD:[1-9]\d?%$/, 'avance mayor a 0');
  assert.equal(rows[0][3], 'TD:3 días');
  assert.equal(rows[0][4], 'TD:180');
  assert.equal(rows[0][5], 'TD:' + fmt);
  // Goal 'constructor' y días con llaves peligrosas: Sin meta, XP topado (1000 + 50 del día «x» se ignora), sin romper nada.
  assert.deepEqual(rows[1].slice(1), ['TD:Sin meta', 'TD:–', 'TD:1 día', 'TD:1000', 'TD:' + fmt]);
  // alumno@test.mx es la cuenta docente: su propio progreso (sin estudio todavía) también se guardó al iniciar sesión.
  assert.deepEqual(rows[2].slice(1), ['TD:L1 Desarrollador de Software Jr.', 'TD:0%', 'TD:0 días', 'TD:0', 'TD:–']);
  assert.deepEqual(rows[3].slice(1), ['TD:Sin meta', 'TD:–', 'TD:0 días', 'TD:0', 'TD:–']);
  // Fila hostil (valores anidados): se ve con ceros, sin tumbar la sección.
  assert.match(rows[4][1], /^TD:L5\s*Analista SOC Tier 2$/);
  assert.deepEqual([rows[4][2], rows[4][3], rows[4][4], rows[4][5]], ['TD:0%', 'TD:0 días', 'TD:0', 'TD:–']);
  assert.deepEqual(rows[5].slice(1), ['TD:Sin meta', 'TD:–', 'TD:0 días', 'TD:0', 'TD:–']);
  assert.deepEqual(rows[6].slice(1), ['TD:estado no válido', 'TD:–', 'TD:–', 'TD:–', 'TD:–']);
  assert.match(await page.textContent('#s-admin'), /7 estudiantes con progreso/);
  assert.match(await page.textContent('#s-admin'), /6 con estado válido/);
  assert.equal(await page.locator('#s-admin table.prog tbody th[scope=row]').count(), 7);
  assert.equal(await page.locator('#s-admin thead th[scope=col]').count(), 6);
  // Accesibilidad de la tabla y aviso de deslizar (solo si de verdad se desborda).
  const wrapAttrs = await page.locator('#s-admin .tablewrap').evaluate((w) => [w.getAttribute('tabindex'), w.getAttribute('role'), w.getAttribute('aria-label')]);
  assert.deepEqual(wrapAttrs, ['0', 'region', 'Progreso de estudio']);
  assert.ok(await page.locator('#s-admin .scrollhint').isVisible(), 'a 390 px la tabla se desborda y el aviso se ve');
  // Correo largo: la columna fija se limita y envuelve, y al deslizar al final quedan al menos dos columnas de datos a la vista.
  const lay = await page.locator('#s-admin .tablewrap').evaluate((w) => {
    const th = Array.from(w.querySelectorAll('tbody th')).find((x) => x.title.length > 40);
    const thW = th.getBoundingClientRect().width;
    w.scrollLeft = w.scrollWidth;
    const wr = w.getBoundingClientRect(), thr = w.querySelector('tbody th').getBoundingClientRect();
    const visible = Array.from(w.querySelectorAll('thead th')).slice(1).filter((h) => {
      const r = h.getBoundingClientRect();
      return r.left >= thr.right - 1 && r.right <= wr.right + 1;
    }).map((h) => h.textContent);
    w.scrollLeft = 0;
    return { thW, visible, title: th.title, text: th.textContent };
  });
  assert.ok(lay.thW <= 150, 'columna del correo demasiado ancha: ' + lay.thW);
  assert.equal(lay.title, LONG_EMAIL);
  assert.equal(lay.text, LONG_EMAIL);
  assert.ok(lay.visible.length >= 2, 'columnas de datos visibles al final del deslizamiento: ' + lay.visible.join(','));
  // El quiz sigue: 3 intentos.
  assert.match(await page.textContent('#s-admin'), /Intentos del cuestionario/);
  assert.equal(await page.locator('#s-admin .attempts details.attempt').count(), 3);
  assert.equal(await page.locator('#s-admin h2').count(), 2);
  assert.ok(await page.evaluate(noHScroll), 'scroll horizontal de la página a 390 px');
  // El filtro actúa en las dos secciones y no vuelve a consultar.
  const selects = await page.evaluate(() => window.__selectCount);
  await page.fill('#admin-filter', 'OTRA');
  assert.equal((await rowsOf()).length, 1);
  assert.equal(await page.locator('#s-admin .attempts details.attempt').count(), 1);
  await page.fill('#admin-filter', 'zzz');
  assert.equal(await page.locator('#s-admin table.prog').count(), 0);
  assert.equal(await page.locator('#s-admin .admin-sec', { hasText: 'Sin resultados.' }).count(), 2);
  await page.fill('#admin-filter', '');
  assert.equal((await rowsOf()).length, 7);
  assert.deepEqual(o.errors, [], 'errores de JS en la vista docente');
  assert.equal(await page.evaluate(() => window.__selectCount), selects, 'el filtro no vuelve a consultar');
  // «← Volver» regresa a Yo.
  await page.click('#s-admin .topnav button');
  await page.waitForSelector('#s-yo:not([hidden])');
  await ctx.close();

  // Una consulta que falla no tumba la otra sección.
  setStep('vista docente: el progreso falla, el cuestionario sigue');
  const ctxF = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const f = await openHome(ctxF, { session: true, admin: true, failSync: true, seedJson: teacherSeedJson(), clock: TEACHER_DAY + 'T12:00:00', local: JSON.stringify(goalOnly()) });
  await f.page.click('#tabbar [data-tab=yo]');
  await f.page.click('#s-yo button:has-text("Vista docente")');
  await f.page.waitForSelector('#s-admin .attempts details.attempt');
  assert.match(await f.page.textContent('#s-admin'), /No se pudo cargar el progreso \(sin red\)/);
  assert.equal(await f.page.locator('#s-admin table.prog').count(), 0);
  assert.equal(await f.page.locator('#s-admin .attempts details.attempt').count(), 3);
  assert.deepEqual(f.errors, []);
  await ctxF.close();

  // La consulta del cuestionario falla: la tabla de progreso sigue.
  setStep('vista docente: el cuestionario falla, el progreso sigue');
  const ctxQ = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const q = await openHome(ctxQ, { session: true, admin: true, failQuiz: true, seedJson: teacherSeedJson(), clock: TEACHER_DAY + 'T12:00:00', local: JSON.stringify(goalOnly()) });
  await q.page.click('#tabbar [data-tab=yo]');
  await q.page.click('#s-yo button:has-text("Vista docente")');
  await q.page.waitForSelector('#s-admin table.prog tbody tr');
  assert.equal(await q.page.locator('#s-admin table.prog tbody tr').count(), 7);
  await q.page.waitForFunction(() => /No se pudo cargar las respuestas \(sin red\)/.test(document.getElementById('s-admin').textContent));
  assert.equal(await q.page.locator('#s-admin .attempts').count(), 0);
  assert.deepEqual(q.errors, []);
  await ctxQ.close();

  // Con exactamente 1000 filas el aviso dice que puede haber más y no afirma un total.
  setStep('vista docente: 1000 filas');
  const many = [], manyQuiz = [];
  const okState = { v: 2, goal: null, goalT: 0, items: {}, days: { '2026-11-10': { xp: 10, done: true } } };
  for (let i = 0; i < 1000; i++) {
    many.push({ user_id: 'm' + i, email: 'm' + String(i).padStart(4, '0') + '@test.mx', state: okState, updated_at: '2026-11-10T00:00:00Z' });
    manyQuiz.push({ id: 'z' + i, user_id: 'm' + i, email: 'm' + i + '@test.mx', created_at: '2026-11-01T12:00:00Z', answers: [0], scores: { ml: 10, bak: 5, dat: 3 }, quiz_version: 2 });
  }
  const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const m = await openHome(ctxM, { session: true, admin: true, seedJson: JSON.stringify({ mapa_progreso: many, mapa_respuestas: manyQuiz }), clock: TEACHER_DAY + 'T12:00:00', local: JSON.stringify(goalOnly()) });
  await m.page.click('#tabbar [data-tab=yo]');
  await m.page.click('#s-yo button:has-text("Vista docente")');
  await m.page.waitForSelector('#s-admin table.prog tbody tr');
  const txt = await m.page.textContent('#s-admin');
  assert.equal((txt.match(/Se muestran los primeros 1000; puede haber más\./g) || []).length, 2, 'aviso en las dos secciones');
  assert.match(txt, /1000 estudiantes cargados/);
  assert.match(txt, /1000 intentos cargados/);
  assert.doesNotMatch(txt, /estudiantes con progreso/);
  assert.deepEqual(m.errors, []);
  await ctxM.close();

  // Sin filas de progreso: estado vacío.
  setStep('vista docente: vacía');
  const ctxE = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const e = await openHome(ctxE, { session: true, admin: true, clock: TEACHER_DAY + 'T12:00:00', local: JSON.stringify(goalOnly()) });
  await e.page.evaluate(() => { window.__db.mapa_progreso = []; window.__db.mapa_respuestas = []; }); // el inicio de sesión guardó la fila de la cuenta docente
  await e.page.click('#tabbar [data-tab=yo]');
  await e.page.click('#s-yo button:has-text("Vista docente")');
  await e.page.waitForSelector('#s-admin:not([hidden]) h1');
  await e.page.waitForFunction(() => /Todavía nadie guarda progreso de estudio\./.test(document.getElementById('s-admin').textContent));
  assert.match(await e.page.textContent('#s-admin'), /Todavía no hay intentos del cuestionario\./);
  assert.deepEqual(e.errors, []);
  await ctxE.close();
}

// Revisión final: borrado desde otra pestaña, sincronización sin localStorage, espera acotada al borrar y correo en el upsert.
async function sharedStateScenarios(browser, setStep) {
  setStep('borrar mis datos en otra pestaña se refleja en esta');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const A = await openHome(ctx, { local: JSON.stringify(progressState()) });
  const B = await openHome(ctx, { local: JSON.stringify(progressState()) });
  await A.page.waitForSelector('#s-hoy:not([hidden])');
  await B.page.click('#tabbar [data-tab=yo]');
  const delB = B.page.locator('#s-yo button.danger');
  await delB.click();
  await delB.click();
  await B.page.waitForSelector('#s-entrada:not([hidden])');
  await A.page.waitForSelector('#s-entrada:not([hidden])');
  assert.equal(await localState(A.page), null, 'la pestaña vieja no reescribe lo borrado');
  assert.equal(await A.page.evaluate(() => Object.keys(state.items).length + (state.goal ? 1 : 0)), 0, 'y adopta el estado vacío');
  await A.page.waitForFunction(() => /desde otra pestaña/.test(document.getElementById('notices').textContent));
  assert.deepEqual(A.errors, []);
  assert.deepEqual(B.errors, []);
  await ctx.close();

  setStep('la semana y la racha coinciden con un día cuyo done no es true');
  const ctxW = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const oddDays = { v: 2, goal: 'edar-dev-jr', goalT: 1, items: {}, days: { '2026-11-09': { xp: 50, done: 1 }, '2026-11-10': { xp: 50, done: true } } };
  const W = await openHome(ctxW, { clock: '2026-11-11T12:00:00', local: JSON.stringify(oddDays) });
  await W.page.waitForSelector('#s-hoy:not([hidden])');
  const weekLabels = await W.page.locator('#s-hoy .week li .sr-only').allTextContents();
  assert.equal(weekLabels[0], 'lunes, sin sesión', 'done:1 no cuenta como día cumplido en la semana');
  assert.equal(weekLabels[1], 'martes, cumplido');
  assert.match(await W.page.textContent('#s-hoy .chip'), /Racha · 1 día/, 'y la racha lo ignora igual');
  assert.deepEqual(W.errors, []);
  await ctxW.close();

  setStep('cerrar sesión espera a una sincronización lenta antes de guardar y borrar');
  const ctxR = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const R = await openHome(ctxR, { session: true, slowSync: 1500, local: JSON.stringify(goalOnly()) }); // sin ítems: lo que responda es nuevo
  await R.page.waitForSelector('#s-hoy:not([hidden])');
  await R.page.evaluate(() => { window.__slowSync = 50; }); // la sincronización de arranque sigue lenta; las siguientes, rápidas
  await R.page.click('#s-hoy .session-cta');
  const slowAns = await answerCard(R.page, true);
  await R.page.click('#s-sesion button:has-text("Salir")');
  await R.page.click('#tabbar [data-tab=yo]');
  await R.page.click('#s-yo #logout');
  await R.page.waitForSelector('#s-entrada:not([hidden])', { timeout: 15000 });
  await R.page.waitForTimeout(2500); // más que lo que le falta a la sincronización lenta: no debe pisar la fila con su estado viejo
  assert.ok(await R.page.evaluate((id) => !!window.__db.mapa_progreso.find((r) => r.user_id === 'u1').state.items[id], slowAns.item), 'la fila remota conserva lo respondido');
  assert.equal(await localState(R.page), null);
  assert.deepEqual(R.errors, []);
  await ctxR.close();

  setStep('cerrar sesión con una sincronización colgada no borra y ofrece reintentar');
  const ctxT = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const T = await openHome(ctxT, { session: true, slowSync: 30000, local: JSON.stringify(progressState()) });
  await T.page.waitForSelector('#s-hoy:not([hidden])');
  await T.page.evaluate(() => { INVALIDATE_WAIT_MS = 300; });
  await T.page.click('#tabbar [data-tab=yo]');
  await T.page.click('#s-yo #logout');
  await T.page.waitForFunction(() => /No se pudo guardar tu avance en tu cuenta/.test(document.getElementById('logout-msg').textContent), null, { timeout: 5000 });
  assert.match(await T.page.textContent('#logout-msg'), /quien entre después en él lo combinará con su cuenta/);
  assert.equal((await localState(T.page)).goal, 'edar-dev-jr', 'no se borró nada');
  assert.equal(await T.page.evaluate(() => !!session), true);
  assert.equal(await T.page.isVisible('#s-yo #logout-keep'), true);
  await T.page.click('#s-yo #logout-keep');
  await T.page.waitForSelector('#s-yo button:has-text("Guarda tu progreso en la nube")');
  await T.page.waitForFunction(() => /quien entre después en él lo combinará con su cuenta/.test(document.getElementById('notices').textContent));
  assert.equal((await localState(T.page)).goal, 'edar-dev-jr', 'sin borrar: el avance sigue en el dispositivo');
  assert.deepEqual(T.errors, []);
  await ctxT.close();

  setStep('lo respondido durante una sincronización no se pierde sin localStorage');
  const ctxN = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const N = await openHome(ctxN, { session: true, slowSync: 600, noStorage: true });
  await N.page.waitForSelector('#s-entrada:not([hidden])');
  assert.equal(await N.page.evaluate(() => storage === null), true);
  await N.page.click('#door-goal');
  await N.page.locator('#s-pick .line-card', { hasText: 'Analista de Datos Jr.' }).click();
  await N.page.waitForFunction(() => window.__db.mapa_progreso.some((r) => r.state.goal === 'sears-datos-jr'), null, { timeout: 10000 });
  await N.page.waitForFunction(() => window.__db.mapa_progreso.length === 1 && pendingSyncs.length === 0);
  await N.page.click('#s-hoy .session-cta');
  await N.page.waitForSelector('#s-sesion .ses-card');
  await N.page.evaluate(() => { window.__p = syncNow(); }); // sincronización en vuelo...
  const during = await answerCard(N.page, true);          // ...y una respuesta mientras tanto (aún no hay otra sincronización)
  await N.page.evaluate(() => window.__p);
  assert.ok(await N.page.evaluate((id) => !!state.items[id], during.item), 'la respuesta dada durante la sincronización sigue en el estado');
  assert.deepEqual(N.errors, []);
  await ctxN.close();

  setStep('borrar con una red colgada no queda trabado');
  const ctxH = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const H = await openHome(ctxH, { session: true, slowSync: 30000, local: JSON.stringify(progressState()) });
  await H.page.waitForSelector('#s-hoy:not([hidden])');
  await H.page.evaluate(() => { INVALIDATE_WAIT_MS = 300; });
  await H.page.click('#tabbar [data-tab=yo]');
  const delH = H.page.locator('#s-yo button.danger');
  await delH.click();
  await delH.click();
  await H.page.waitForSelector('#s-entrada:not([hidden])', { timeout: 5000 });
  assert.equal(await localState(H.page), null);
  assert.equal(await H.page.evaluate(() => deleting), false, 'el borrado terminó y se pueden volver a sincronizar los datos');
  assert.deepEqual(H.errors, []);
  await ctxH.close();

  setStep('el correo viaja en el upsert: una fila con otro correo se sincroniza');
  const ctxE = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const old = { v: 2, goal: 'edar-dev-jr', goalT: 1, items: {}, days: {} };
  const E = await openHome(ctxE, { session: true, seed: { mapa_progreso: [{ user_id: 'u1', email: 'viejo@test.mx', state: old }] }, local: JSON.stringify(progressState()) });
  await E.page.waitForFunction(() => window.__db.mapa_progreso.length === 1 && window.__db.mapa_progreso[0].email === 'alumno@test.mx');
  assert.equal(await E.page.locator('#notices .notice').count(), 0, 'sin aviso de falla');
  assert.ok(Object.keys(await E.page.evaluate(() => window.__db.mapa_progreso[0].state.items)).length > 0);
  assert.deepEqual(E.errors, []);
  await ctxE.close();
}

// El servicio de cuentas (supabase-js, desde un CDN) no debe bloquear el estudio: si no carga o tarda, el sitio funciona sin cuenta.
async function cdnScenarios(browser, setStep) {
  const open = async (mode, local) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    let release = null;
    const held = new Promise((res) => { release = res; });
    await page.route(SB_URL, async (r) => {
      if (mode === 'blocked') return r.abort();
      await held;
      return r.fulfill({ status: 200, contentType: 'application/javascript', body: FAKE });
    });
    await page.addInitScript((a) => {
      window.__seed = a.seed;
      if (a.local && !sessionStorage.getItem('e2e.seeded')) { localStorage.setItem(a.key, a.local); sessionStorage.setItem('e2e.seeded', '1'); }
    }, { seed: mode === 'slow-session' ? { session: true, mapa_progreso: [{ user_id: 'u1', email: 'alumno@test.mx', state: { v: 2, goal: 'sears-datos-jr', goalT: 9, items: {}, days: {} } }] } : {}, local: local || null, key: KEY });
    await page.goto(INDEX_URL, { waitUntil: 'commit' });
    return { context, page, errors, release };
  };

  setStep('CDN de cuentas bloqueado: se puede elegir meta y estudiar');
  let t = await open('blocked');
  await t.page.waitForSelector('#s-entrada:not([hidden])', { timeout: 5000 });
  await t.page.click('#door-goal');
  await t.page.click('#s-pick .line-card >> nth=0');
  await t.page.waitForSelector('#s-hoy:not([hidden])');
  await t.page.click('#s-hoy .session-cta');
  await answerCard(t.page, true);
  assert.equal(Object.keys((await localState(t.page)).items).length, 1, 'la respuesta se guarda sin el servicio de cuentas');
  await t.page.evaluate(() => { sesExit(); renderYo(); });
  await t.page.click('#account button[aria-controls="login"]');
  await t.page.fill('#email', 'alumno@test.mx');
  await t.page.click('#send-link');
  await t.page.waitForFunction(() => /No se pudo enviar el enlace/.test(document.getElementById('auth-msg').textContent));
  assert.deepEqual(t.errors, [], 'sin errores de script con el CDN bloqueado');
  await t.context.close();

  setStep('CDN de cuentas lento: la pantalla aparece antes y la sesión llega después');
  t = await open('slow-session');
  await t.page.waitForSelector('#s-entrada:not([hidden])', { timeout: 5000 });
  t.release();
  await t.page.waitForSelector('#s-hoy:not([hidden])'); // la meta de la nube llega al cargar el servicio
  assert.equal((await localState(t.page)).goal, 'sears-datos-jr');
  assert.deepEqual(t.errors, []);
  await t.context.close();
}

// Centro en pantalla del botón de una estación del 3D.
async function stationAt(page, id) {
  const b = await page.locator('#s-mapa .m3-labels [data-station=' + id + ']').boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

// Distancia de un punto { x, y } al borde más cercano de un rectángulo { x, y, width, height } (0 si cae dentro), y si dos
// rectángulos se enciman.
function rectDist(r, p) {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.width)), dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.height));
  return Math.hypot(dx, dy);
}
function rectsHit(a, b) { return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height; }

// Estado del encuadre 3D (se corre en la página): estaciones dentro de la parte visible del lienzo (arriba de la franja
// del panel), las de la meta fuera, etiquetas visibles de menos de 12 px y botones de menos de 44 px.
function m3Frame() {
  const host = document.querySelector('#s-mapa .metro-3d').getBoundingClientRect();
  const sheet = document.querySelector('#s-mapa .map-sheet').getBoundingClientRect();
  const bottom = Math.min(host.bottom, sheet.top);
  const out = { goal: 0, goalOut: [], all: 0, allOut: [], smallFont: [], smallHit: [] };
  document.querySelectorAll('#s-mapa .m3-st').forEach((b) => {
    const id = b.getAttribute('data-station'), q = b.getBoundingClientRect();
    const x = q.left + q.width / 2, y = q.top + q.height / 2;
    const inside = !b.classList.contains('off') && x >= host.left && x <= host.right && y >= host.top && y <= bottom;
    if (inside) out.all++; else out.allOut.push(id);
    if (b.classList.contains('on-goal')) { if (inside) out.goal++; else out.goalOut.push(id); }
    if (q.width < 43.5 || q.height < 43.5) out.smallHit.push(id + ' ' + q.width.toFixed(1) + '×' + q.height.toFixed(1));
    if (inside && !b.classList.contains('tiny')) {
      const fs = parseFloat(getComputedStyle(b.querySelector('.m3-t')).fontSize);
      if (fs < 11.95) out.smallFont.push(id + ' ' + fs.toFixed(1));
    }
  });
  return out;
}

// Color de las 4 esquinas (a 4 px del borde) de la parte del escenario que no tapan la cabecera ni el panel, en una
// captura de la página, comparado con --paper (más de 6 en algún canal es otro color). Lo que se mide es el fondo del
// lienzo: los nombres (HTML) se ocultan para la captura, pero una vía o su sombra puede pasar justo por una esquina,
// mientras que un tablero de fondo la cubre toda. Por eso cada esquina se mira en una rejilla de 3 × 3 puntos (a 0, 20 y
// 40 px de la esquina, hacia dentro) y falla si menos de 3 son del color del papel. Devuelve las esquinas que fallan.
async function paperCorners(page) {
  const r = await page.evaluate(() => {
    const st = document.querySelector('#s-mapa .map-stage').getBoundingClientRect();
    const hd = document.querySelector('#s-mapa .map-head').getBoundingClientRect();
    const sh = document.querySelector('#s-mapa .map-sheet').getBoundingClientRect();
    return { l: st.left, r: st.right, t: Math.max(st.top, hd.bottom), b: Math.min(st.bottom, sh.top),
      paper: getComputedStyle(document.documentElement).getPropertyValue('--paper').trim() };
  });
  await page.addStyleTag({ content: '#s-mapa .m3-labels, #s-mapa .m3-badges { visibility: hidden !important; }' });
  const png = (await page.screenshot()).toString('base64');
  await page.evaluate(() => { const s = document.head.lastElementChild; if (s && s.tagName === 'STYLE') s.remove(); });
  const corners = [[r.l + 4, r.t + 4, 1, 1], [r.r - 5, r.t + 4, -1, 1], [r.l + 4, r.b - 5, 1, -1], [r.r - 5, r.b - 5, -1, -1]];
  const pts = corners.map((c) => [[0, 0], [20, 0], [40, 0], [0, 20], [20, 20], [40, 20], [0, 40], [20, 40], [40, 40]].map((o) => [Math.round(c[0] + o[0] * c[2]), Math.round(c[1] + o[1] * c[3])]));
  return page.evaluate(async (a) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + a.png;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const hex = a.paper.replace('#', '');
    const want = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const bad = [];
    a.pts.forEach((grid) => {
      const off = grid.map((p) => { const d = x.getImageData(p[0], p[1], 1, 1).data; return [p, d]; })
        .filter((q) => [0, 1, 2].some((i) => Math.abs(q[1][i] - want[i]) > 6));
      if (grid.length - off.length < 3) bad.push(off.map((q) => q[0].join(',') + ' rgb(' + q[1][0] + ',' + q[1][1] + ',' + q[1][2] + ')').join(' ') + ' ≠ ' + a.paper);
    });
    return bad;
  }, { png, pts, paper: r.paper });
}

// Mapa en 3D (js/mapa-3d.js): botones accesibles iguales al SVG, conmutador 2D/3D recordado, arrastre sin abrir
// estaciones, respaldo 2D con «reducir movimiento» o sin Three.js, y capturas con SHOTS_DIR.
async function mapa3dScenarios(browser, setStep) {
  if (!threeSource()) { console.log('e2e: sin copia de Three.js (THREE_JS o npm); se salta el mapa 3D'); return; }
  for (const [width, cs] of [[390, 'light'], [360, 'dark']]) {
    setStep('mapa 3D ' + width + ' px, tema ' + cs + ': aparece el lienzo y los botones');
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, colorScheme: cs, deviceScaleFactor: 1 });
    const { page, errors } = await openHome(ctx, { local: JSON.stringify(progressState()), motion: true });
    await page.click('#tabbar [data-tab=mapa]');
    await page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas', { timeout: 15000 });
    assert.equal(await page.getAttribute('#s-mapa svg.metro', 'hidden'), '', 'el SVG se oculta con el 3D');
    assert.equal(await page.getAttribute('#s-mapa .m3-canvas', 'aria-hidden'), 'true');
    assert.equal(await page.getAttribute('#s-mapa .m3-labels', 'role'), 'group');
    assert.equal(await page.locator('#s-mapa .m3-labels button[data-station]').count(), 38);
    assert.equal(await page.locator('#s-mapa .m3-badges .m3-badge').count(), 12);
    // Mismo orden (L1 a L12) y mismas etiquetas que el SVG.
    const pairs = (sel) => page.locator(sel).evaluateAll((ns) => ns.map((n) => n.getAttribute('data-station') + '|' + n.getAttribute('aria-label')));
    assert.deepEqual(await pairs('#s-mapa .m3-labels [data-station]'), await pairs('#s-mapa svg.metro [data-station]'));
    assert.match(await page.getAttribute('#s-mapa .m3-labels [data-station=git]', 'aria-label'), /^Git, líneas L1, [^]*vista/);
    assert.equal(await page.getAttribute('#s-mapa .view-switch .vs-b:first-child', 'aria-pressed'), 'true');
    assert.ok(await page.evaluate(noHScroll), 'sin scroll horizontal con el 3D');
    await page.waitForTimeout(1500); // termina la entrada (las vías se dibujan)
    // Encuadre de inicio: la meta. Sus estaciones caen dentro del lienzo, arriba de la franja del panel.
    const fr = await page.evaluate(m3Frame);
    assert.deepEqual(fr.goalOut, [], 'estaciones de la meta fuera del lienzo');
    assert.ok(fr.goal >= 5, 'estaciones de la meta a la vista: ' + fr.goal);
    assert.deepEqual(fr.smallFont, [], 'etiquetas de menos de 12 px (sin contar las ocultas con .tiny)');
    assert.deepEqual(fr.smallHit, [], 'botones de estación de menos de 44 px');
    // Sin cartulina: las esquinas de la parte visible del escenario son del color del papel.
    assert.deepEqual(await paperCorners(page), [], 'esquinas del escenario de otro color que --paper (' + cs + ')');
    if (SHOTS) await page.locator('#s-mapa .map-stage').screenshot({ path: path.join(SHOTS, width + '-' + cs + '-mapa-3d.png') });

    setStep('mapa 3D: teclado y clic abren estaciones');
    await page.focus('#s-mapa .m3-labels [data-station=git]');
    await page.keyboard.press('Tab');
    const next = await page.evaluate(() => document.activeElement.getAttribute('data-station'));
    const order = await page.locator('#s-mapa .m3-labels [data-station]').evaluateAll((ns) => ns.map((n) => n.getAttribute('data-station')));
    assert.equal(next, order[order.indexOf('git') + 1], 'Tab sigue el orden de las líneas');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#s-estacion:not([hidden])');
    assert.equal(await page.textContent('#s-estacion h1'), ESTACIONES[next].name);
    await page.click('#s-estacion .topnav button');
    await page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas');
    await page.click('#s-mapa .m3-labels [data-station=sql]');
    await page.waitForSelector('#s-estacion:not([hidden])');
    assert.equal(await page.textContent('#s-estacion h1'), 'SQL');
    await page.click('#s-estacion .topnav button');
    await page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas');

    setStep('mapa 3D: arrastrar mueve el mapa y no abre la estación');
    // Con movimiento, volver al mapa anima la transición entre pantallas; mientras dura, el puntero no llega a la página.
    await page.waitForFunction(() => !document.documentElement.matches(':active-view-transition'));
    await page.evaluate(() => MapStage.fitGoal());
    await page.waitForTimeout(900);
    const sq = await stationAt(page, 'sql');
    await page.mouse.move(sq.x, sq.y);
    await page.mouse.down();
    await page.mouse.move(sq.x + 80, sq.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    assert.equal(await page.isVisible('#s-mapa'), true, 'el arrastre no abre la estación');
    const sq2 = await stationAt(page, 'sql');
    assert.ok(Math.abs(sq2.x - sq.x - 80) <= 15 && Math.abs(sq2.y - sq.y) <= 15,
      'sql se corre unos 80 px con el arrastre: ' + (sq2.x - sq.x).toFixed(1) + ', ' + (sq2.y - sq.y).toFixed(1));

    setStep('mapa 3D: la rueda acerca hacia el cursor');
    const gap = async () => { const a = await stationAt(page, 'git'), b = await stationAt(page, 'sql'); return Math.hypot(a.x - b.x, a.y - b.y); };
    const g0 = await gap();
    await page.mouse.move(sq2.x, sq2.y);
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(400);
    assert.ok(await gap() > g0 + 5, 'la rueda acerca: git y sql se separan');
    const sq3 = await stationAt(page, 'sql');
    assert.ok(Math.hypot(sq3.x - sq2.x, sq3.y - sq2.y) <= 6, 'el punto bajo el cursor se queda quieto');

    setStep('mapa 3D: botón derecho y arrastre giran alrededor del centro');
    const c0 = await page.evaluate(() => Metro3D.center());
    const st0 = await page.evaluate(() => Metro3D.state());
    const box3 = await page.locator('#s-mapa .metro-3d').boundingBox();
    await page.mouse.move(box3.x + 30, box3.y + 30);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(box3.x + 110, box3.y + 30, { steps: 8 });
    await page.mouse.up({ button: 'right' });
    await page.waitForTimeout(400);
    const c1 = await page.evaluate(() => Metro3D.center());
    const st1 = await page.evaluate(() => Metro3D.state());
    assert.ok(Math.abs(st1.az - st0.az) > 0.2, 'el giro cambia: ' + st0.az + ' → ' + st1.az);
    assert.ok(Math.abs(c1.x - c0.x) < 0.5 && Math.abs(c1.y - c0.y) < 0.5, 'el centro se queda igual');
    const sq4 = await stationAt(page, 'sql');
    assert.ok(Math.hypot(sq4.x - sq3.x, sq4.y - sq3.y) > 10, 'sql cambia de lugar en pantalla con el giro');
    assert.equal(await page.isVisible('#s-mapa'), true, 'girar no abre nada');
    await page.waitForSelector('#s-mapa .m3-reset:not([hidden])');
    // «Reencuadrar» con el teclado: el botón se oculta y el foco pasa a «Acercar» (no a <body>).
    await page.focus('#s-mapa .m3-reset');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#s-mapa .m3-reset[hidden]', { state: 'attached' });
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Acercar', 'tras «Reencuadrar» en 3D el foco va a «Acercar»');
    await page.click('#s-mapa .m3-tool[aria-label=Acercar]');
    await page.waitForSelector('#s-mapa .m3-reset:not([hidden])');

    setStep('mapa 3D: el conmutador pasa a 2D y se recuerda');
    await page.click('#s-mapa .view-switch .vs-b[aria-label="Mapa plano"]');
    // El cambio se asienta: 2D encuadrado, sin 3D y sin transición entre pantallas a medias.
    await page.waitForFunction(() => MapStage.ready && !document.querySelector('#s-mapa .metro-3d') && !Metro3D.active()
      && !document.documentElement.matches(':active-view-transition'), null, { polling: 100 });
    await page.waitForSelector('#s-mapa svg.metro:not([hidden])');
    assert.equal(await page.locator('#s-mapa .metro-3d').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Mapa plano', 'el foco se queda en el conmutador');
    assert.equal(await page.evaluate(() => localStorage.getItem('mapa.vista')), '2d');
    // Se recuerda al volver a la pantalla (renderMapa desde cero lee la elección guardada). Sin recargar: con una recarga
    // a los pocos ms de escribir, Chromium a veces pierde la escritura reciente de localStorage (visto en la prueba: tras
    // la recarga solo quedaba mapa.v2), y la prueba fallaba al azar. Leer la elección guardada al arrancar ya lo prueban
    // el escenario «si Three.js no llega», que la siembra antes de cargar la página.
    await page.click('#tabbar [data-tab=hoy]');
    await page.waitForSelector('#s-hoy:not([hidden])');
    await page.click('#tabbar [data-tab=mapa]');
    await page.waitForFunction(() => MapStage.ready && !document.querySelector('#s-mapa').hidden, null, { polling: 100 });
    await page.waitForSelector('#s-mapa svg.metro:not([hidden])');
    assert.equal(await page.locator('#s-mapa .metro-3d').count(), 0, 'la vista 2D se recuerda');
    await page.click('#s-mapa .view-switch .vs-b[aria-label="Mapa en 3D"]');
    await page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas');
    await page.click('#tabbar [data-tab=hoy]');
    await page.waitForSelector('#s-hoy:not([hidden])');
    assert.equal(await page.locator('.m3-canvas').count(), 0, 'el lienzo se libera al salir del mapa');
    assert.deepEqual(errors, [], 'sin errores de script con el 3D');
    await ctx.close();
  }

  setStep('mapa 3D: sin meta, el encuadre es todo el trazo (Foco 3)');
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const c3 = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const g = await openHome(c3, { motion: true, local: JSON.stringify({ v: 2, goal: null, goalT: 0, items: {}, days: {} }) });
    await g.page.evaluate(() => renderMapa());
    await g.page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas', { timeout: 15000 });
    await g.page.waitForTimeout(1500);
    const tag = vp.width + '×' + vp.height;
    assert.equal(await g.page.locator('#s-mapa .m3-train-tag').count(), 0, 'sin meta no hay cartel del tren (' + tag + ')');
    assert.equal(await g.page.locator('#s-mapa .m3-follow').count(), 0, 'sin meta no hay «Seguir al tren» (' + tag + ')');
    assert.equal(await g.page.evaluate(() => Metro3D.trainState()), null, 'sin meta no hay tren (' + tag + ')');
    if (vp.width < 600) {
      // En el teléfono el trazo entero no cabe a escala natural (1 px por unidad): el inicio queda a esa escala,
      // con 44 px y 12 px, y «todo el trazo» (fitAll) lo muestra entero.
      const f0 = await g.page.evaluate(m3Frame);
      assert.deepEqual(f0.smallFont, [], 'etiquetas de menos de 12 px sin meta (' + tag + ')');
      assert.deepEqual(f0.smallHit, [], 'botones de menos de 44 px sin meta (' + tag + ')');
      await g.page.evaluate(() => MapStage.fitAll());
      await g.page.waitForTimeout(900);
    }
    const f = await g.page.evaluate(m3Frame);
    assert.equal(f.all, 38, 'las 38 estaciones dentro del lienzo sin meta (' + tag + '): fuera ' + f.allOut.join(', '));
    if (vp.width >= 600) {
      assert.deepEqual(f.smallFont, [], 'etiquetas de menos de 12 px sin meta (' + tag + ')');
      assert.deepEqual(f.smallHit, [], 'botones de menos de 44 px sin meta (' + tag + ')');
    }
    assert.deepEqual(g.errors, []);
    await c3.close();
  }

  setStep('mapa 3D: al girar la pantalla (otro trazo), la estación más cercana al centro queda en el centro');
  {
    const { mapLayout } = require('../js/core.js');
    const c4 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const g = await openHome(c4, { motion: true, local: JSON.stringify(progressState()) });
    await g.page.click('#tabbar [data-tab=mapa]');
    await g.page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas', { timeout: 15000 });
    const v = mapLayout(LINEAS, ESTACIONES, 'v').byId.sql, h = mapLayout(LINEAS, ESTACIONES, 'h').byId.sql;
    await g.page.evaluate((q) => Metro3D.centerOn(q.x + 6, q.y - 4, true), { x: v.x, y: v.y });
    const k0 = (await g.page.evaluate(() => Metro3D.state())).zoom;
    await g.page.setViewportSize({ width: 844, height: 390 });
    await g.page.waitForFunction(() => MapStage.variant === 'h' && document.querySelector('#s-mapa .metro-3d:not([hidden]) canvas'));
    await g.page.waitForTimeout(300);
    const c = await g.page.evaluate(() => Metro3D.state());
    assert.ok(Math.abs(c.x - h.x) < 0.5 && Math.abs(c.y - h.y) < 0.5, 'sql en el centro del trazo horizontal: ' + c.x + ',' + c.y + ' (sql ' + h.x + ',' + h.y + ')');
    assert.ok(Math.abs(c.zoom - k0) < 1e-6 && c.moved, 'mismo zoom relativo tras cambiar de trazo');
    assert.deepEqual(g.errors, []);
    await c4.close();
  }

  setStep('mapa 3D: del 2D al 3D tras cambiar de trazo en 2D, el 3D se centra donde estaba el 2D');
  {
    const { mapLayout } = require('../js/core.js');
    const cx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const g = await openHome(cx, { motion: true, local: JSON.stringify(progressState()) });
    await g.page.click('#tabbar [data-tab=mapa]');
    await g.page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas', { timeout: 15000 });
    // Se mueve el 3D (queda guardada su cámara, del trazo vertical) y se pasa a 2D.
    const v = mapLayout(LINEAS, ESTACIONES, 'v').byId.sql;
    await g.page.evaluate((q) => { Metro3D.centerOn(q.x, q.y, true); Metro3D.zoomBy(1.35); }, { x: v.x, y: v.y });
    await g.page.waitForTimeout(300);
    await g.page.click('#s-mapa .view-switch .vs-b[aria-label="Mapa plano"]');
    await g.page.waitForFunction(() => MapStage.ready && !Metro3D.active());
    // En 2D, el teléfono se acuesta: otro trazo (horizontal).
    await g.page.setViewportSize({ width: 844, height: 390 });
    await g.page.waitForFunction(() => MapStage.variant === 'h' && MapStage.ready);
    await g.page.evaluate(() => mapView2d.zoomBy(1.35)); // el 2D se mueve en el trazo nuevo
    const c2 = await g.page.evaluate(() => mapView2d.state());
    await g.page.click('#s-mapa .view-switch .vs-b[aria-label="Mapa en 3D"]');
    await g.page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas', { timeout: 15000 });
    await g.page.waitForTimeout(300);
    const c3 = await g.page.evaluate(() => Metro3D.state());
    assert.ok(Math.abs(c3.x - c2.x) < 1 && Math.abs(c3.y - c2.y) < 1,
      'el 3D mira al centro del 2D: ' + c3.x.toFixed(1) + ',' + c3.y.toFixed(1) + ' (2D ' + c2.x.toFixed(1) + ',' + c2.y.toFixed(1) + ')');
    assert.deepEqual(g.errors, []);
    await cx.close();
  }

  setStep('mapa 3D: a 320 px, con meta y el mapa movido, la cabecera cabe');
  {
    const cn = await browser.newContext({ viewport: { width: 320, height: 780 }, deviceScaleFactor: 1 });
    const g = await openHome(cn, { motion: true, local: JSON.stringify(progressState()) });
    await g.page.click('#tabbar [data-tab=mapa]');
    await g.page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas', { timeout: 15000 });
    await g.page.waitForSelector('#s-mapa .m3-follow:not([hidden])');
    await g.page.click('#s-mapa .m3-tool[aria-label=Acercar]');
    await g.page.waitForSelector('#s-mapa .m3-reset:not([hidden])');
    const out = await g.page.evaluate(() => {
      const els = [...document.querySelectorAll('#s-mapa .map-head .m3-tools > :not([hidden]), #s-mapa .map-head .view-switch')];
      return { n: els.length, bad: els.filter((e) => { const r = e.getBoundingClientRect(); return r.right > window.innerWidth || r.left < 0; })
        .map((e) => (e.getAttribute('aria-label') || e.className) + ' ' + e.getBoundingClientRect().left.toFixed(0) + '–' + e.getBoundingClientRect().right.toFixed(0)),
        small: els.filter((e) => e.matches('.m3-tool') && (e.getBoundingClientRect().width < 24 || e.getBoundingClientRect().height < 24)).length };
    });
    assert.equal(out.n, 5, 'conmutador y cuatro botones (Seguir al tren, Reencuadrar, +, −)');
    assert.deepEqual(out.bad, [], 'controles de la cabecera fuera de la pantalla a 320 px');
    assert.equal(out.small, 0, 'botones de menos de 24 px');
    assert.ok(await g.page.evaluate(noHScroll), 'sin scroll horizontal a 320 px');
    // El título sigue en la página (para los lectores de pantalla y el foco), aunque no se vea.
    assert.equal(await g.page.locator('#s-mapa .map-head h1').count(), 1);
    assert.equal(await g.page.textContent('#s-mapa .map-head h1'), 'Mapa');
    assert.deepEqual(g.errors, []);
    await cn.close();
  }

  setStep('mapa 3D: cada visita libera la sombra del sol (las texturas no crecen)');
  {
    const cm = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const g = await openHome(cm, { motion: true, local: JSON.stringify(progressState()) });
    const tex = [];
    for (let i = 0; i < 4; i++) {
      await g.page.click('#tabbar [data-tab=mapa]');
      await g.page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas', { timeout: 15000 });
      await g.page.waitForTimeout(300);
      tex.push(await g.page.evaluate(() => Metro3D.debugInfo().textures));
      await g.page.click('#tabbar [data-tab=hoy]');
      await g.page.waitForSelector('#s-hoy:not([hidden])');
    }
    assert.ok(tex[3] <= tex[1], 'texturas en la visita 2 y 4: ' + tex.join(', '));
    assert.deepEqual(g.errors, []);
    await cm.close();
  }

  setStep('mapa 3D: si Three.js llega cuando ya se salió del Mapa, no se monta en la pantalla oculta');
  {
    const cl = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const g = await openHome(cl, { motion: true, local: JSON.stringify(progressState()) });
    let release;
    const gate = new Promise((r) => { release = r; });
    await g.page.route(THREE_URL, async (r) => { await gate; r.fulfill({ status: 200, contentType: 'application/javascript', body: threeSource() }); });
    await g.page.click('#tabbar [data-tab=mapa]');
    await g.page.waitForSelector('#s-mapa .metro-3d', { state: 'attached' });
    await g.page.click('#tabbar [data-tab=hoy]');
    await g.page.waitForSelector('#s-hoy:not([hidden])');
    release();
    await g.page.waitForFunction(() => typeof THREE !== 'undefined');
    await g.page.waitForTimeout(200);
    assert.equal(await g.page.evaluate(() => Metro3D.active()), false, 'sin montaje 3D en la pantalla oculta');
    assert.equal(await g.page.locator('.m3-canvas').count(), 0, 'sin lienzo en la pantalla oculta');
    // Al volver, el 3D se monta como siempre.
    await g.page.click('#tabbar [data-tab=mapa]');
    await g.page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas', { timeout: 15000 });
    assert.deepEqual(g.errors, []);
    await cl.close();
  }

  setStep('mapa 3D: el tren de la meta lleva su cartel y «Seguir al tren» lo sigue hasta que el usuario mueve el mapa');
  {
    const c5 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const g = await openHome(c5, { motion: true, local: JSON.stringify(progressState()) });
    await g.page.click('#tabbar [data-tab=mapa]');
    await g.page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas', { timeout: 15000 });
    const tagEl = g.page.locator('#s-mapa .m3-train-tag');
    assert.equal(await tagEl.count(), 1, 'un cartel del tren');
    assert.equal(await tagEl.getAttribute('aria-hidden'), 'true');
    assert.equal(await tagEl.textContent(), 'L1 · próxima: ' + ESTACIONES.datos.name);
    assert.match(await tagEl.textContent(), /^L1 · próxima: /);
    // El tren sale, frena y se detiene en la estación actual (datos).
    await g.page.waitForFunction(() => { const t = Metro3D.trainState(); return t && t.stopped; }, null, { timeout: 8000 });
    const ts = await g.page.evaluate(() => Metro3D.trainState());
    assert.equal(ts.cars, 3, 'tres vagones');
    const fol = g.page.locator('#s-mapa .m3-follow');
    assert.equal(await fol.getAttribute('aria-pressed'), 'false');
    assert.equal(await fol.getAttribute('aria-label'), 'Seguir al tren');
    await fol.click();
    assert.equal(await fol.getAttribute('aria-pressed'), 'true');
    await g.page.waitForTimeout(1200);
    // Cámara y tren leídos en el mismo momento (entre dos cuadros), así no importa si el tren sigue andando.
    const { sf, lead } = await g.page.evaluate(() => ({ sf: Metro3D.state(), lead: Metro3D.trainState().lead }));
    assert.ok(sf.zoom >= 2.2 - 1e-6, 'al seguir, zoom de 2.2 o más: ' + sf.zoom);
    assert.ok(Math.hypot(sf.x - lead.x, sf.y - lead.y) < 1, 'la cámara mira al tren');
    const bx = await g.page.locator('#s-mapa .metro-3d').boundingBox();
    await g.page.mouse.move(bx.x + 30, bx.y + 60);
    await g.page.mouse.down();
    await g.page.mouse.move(bx.x + 90, bx.y + 90, { steps: 6 });
    await g.page.mouse.up();
    await g.page.waitForFunction(() => document.querySelector('#s-mapa .m3-follow').getAttribute('aria-pressed') === 'false');
    // Los botones de la cabecera también lo sueltan.
    await fol.click();
    assert.equal(await fol.getAttribute('aria-pressed'), 'true');
    await g.page.click('#s-mapa .m3-tool[aria-label=Alejar]');
    assert.equal(await fol.getAttribute('aria-pressed'), 'false', '«Alejar» suelta el tren');
    // Un toque en el mapa (sin arrastre, fuera de las estaciones) también lo suelta.
    await fol.click();
    assert.equal(await fol.getAttribute('aria-pressed'), 'true');
    await g.page.waitForTimeout(300);
    const free = await g.page.evaluate(() => {
      const r = document.querySelector('#s-mapa .metro-3d').getBoundingClientRect();
      for (let y = r.top + 20; y < r.bottom - 80; y += 17) {
        for (let x = r.left + 20; x < r.right - 20; x += 17) {
          const e = document.elementFromPoint(x, y);
          if (e && e.closest('.metro-3d') && !e.closest('[data-station]')) return { x, y };
        }
      }
      return null;
    });
    assert.ok(free, 'hay un punto del lienzo sin estación');
    await g.page.mouse.click(free.x, free.y);
    assert.equal(await fol.getAttribute('aria-pressed'), 'false', 'tocar el mapa suelta el tren');
    assert.equal(await g.page.isVisible('#s-mapa'), true, 'el toque no abre nada');
    assert.deepEqual(g.errors, []);
    await c5.close();
  }

  setStep('mapa 3D: con movimiento reducido y 3D elegido, el tren espera quieto en la estación actual con su cartel');
  for (const cs of ['light', 'dark']) {
    const c6 = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: cs, deviceScaleFactor: 2 });
    const g = await openHome(c6, { local: JSON.stringify(progressState()) });
    await g.page.evaluate(() => localStorage.setItem('mapa.vista', '3d'));
    await g.page.click('#tabbar [data-tab=mapa]');
    await g.page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas', { timeout: 15000 });
    await g.page.waitForTimeout(300);
    const tb = await g.page.locator('#s-mapa .m3-train-tag').boundingBox();
    assert.ok(tb && await g.page.isVisible('#s-mapa .m3-train-tag'), 'el cartel se ve con movimiento reducido');
    const at = await stationAt(g.page, 'datos');
    const d = rectDist(tb, at);
    assert.ok(d <= 40, 'el cartel queda a 40 px o menos de la estación actual (borde más cercano): ' + d.toFixed(1));
    const lab = await g.page.locator('#s-mapa .m3-st.cur .m3-t').boundingBox();
    assert.ok(!rectsHit(tb, lab), 'el cartel no tapa el nombre de la estación actual: ' + JSON.stringify(tb) + ' / ' + JSON.stringify(lab));
    const ts = await g.page.evaluate(() => Metro3D.trainState());
    assert.ok(ts.stopped, 'quieto en la parada');
    if (SHOTS) await g.page.locator('#s-mapa .map-stage').screenshot({ path: path.join(SHOTS, 'tren-390-' + cs + '-quieto.png') });
    assert.deepEqual(g.errors, []);
    await c6.close();
  }

  setStep('mapa 3D: con toda la meta vista, el cartel dice «línea completa» y el tren para en la última (Foco 4)');
  {
    const c7 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const g = await openHome(c7, { local: JSON.stringify(allDoneState()) });
    await g.page.evaluate(() => localStorage.setItem('mapa.vista', '3d'));
    await g.page.click('#tabbar [data-tab=mapa]');
    await g.page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas', { timeout: 15000 });
    await g.page.waitForTimeout(300);
    assert.equal(await g.page.textContent('#s-mapa .m3-train-tag'), 'L1 · línea completa');
    const last = LINEAS.find((l) => l.id === 'edar-dev-jr').stations.slice(-1)[0];
    const tb = await g.page.locator('#s-mapa .m3-train-tag').boundingBox();
    const at = await stationAt(g.page, last);
    assert.ok(rectDist(tb, at) <= 40, 'el tren para en la última estación: ' + rectDist(tb, at).toFixed(1));
    assert.deepEqual(g.errors, []);
    await c7.close();
  }

  setStep('mapa 3D: «todo el trazo» en el teléfono no oculta los nombres de la ruta meta');
  {
    const c8 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const g = await openHome(c8, { motion: true, local: JSON.stringify(progressState()) });
    await g.page.click('#tabbar [data-tab=mapa]');
    await g.page.waitForSelector('#s-mapa .metro-3d:not([hidden]) canvas', { timeout: 15000 });
    await g.page.waitForTimeout(1500);
    await g.page.evaluate(() => MapStage.fitAll());
    await g.page.waitForTimeout(1200);
    const r = await g.page.evaluate(() => ({
      tinyGoal: [...document.querySelectorAll('#s-mapa .m3-st.on-goal.tiny')].map((b) => b.getAttribute('data-station')),
      goal: document.querySelectorAll('#s-mapa .m3-st.on-goal').length,
      tiny: document.querySelectorAll('#s-mapa .m3-st.tiny').length }));
    assert.equal(r.goal, 5);
    assert.ok(r.tiny > 0, 'a esta escala sí se ocultan nombres de otras líneas (si no, la prueba no prueba nada)');
    assert.deepEqual(r.tinyGoal, [], 'nombres de la meta ocultos con .tiny');
    assert.deepEqual(g.errors, []);
    await c8.close();
  }

  setStep('mapa 3D: con «reducir movimiento» y sin preferencia, empieza en 2D');
  let ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  let t = await openHome(ctx, { local: JSON.stringify(progressState()) });
  await t.page.click('#tabbar [data-tab=mapa]');
  await t.page.waitForSelector('#s-mapa svg.metro:not([hidden])');
  assert.equal(await t.page.locator('#s-mapa .metro-3d').count(), 0);
  assert.equal(await t.page.getAttribute('#s-mapa .view-switch .vs-b[aria-label="Mapa plano"]', 'aria-pressed'), 'true');
  await ctx.close();

  setStep('mapa 3D: si Three.js no llega, se queda el SVG');
  ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.route(SB_URL, (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: FAKE }));
  await page.route(THREE_URL, (r) => r.abort());
  await page.addInitScript((a) => { window.__seed = {}; localStorage.setItem(a.key, a.local); localStorage.setItem('mapa.vista', '3d'); },
    { key: KEY, local: JSON.stringify(progressState()) });
  await page.goto(INDEX_URL);
  await page.waitForSelector('#tabbar:not([hidden])');
  await page.click('#tabbar [data-tab=mapa]');
  await page.waitForFunction(() => !document.querySelector('#s-mapa .metro-3d'));
  assert.equal(await page.isVisible('#s-mapa svg.metro'), true, 'el SVG sigue a la vista');
  assert.equal(await page.locator('#s-mapa svg [data-station]').count(), 38);
  assert.deepEqual(errors, []);
  await ctx.close();
}

// Tablero de andén: SALIDAS en la entrada y aviso de ?ref (Tarea 2 de «Andén y Pasaporte»).
async function andenScenarios(browser, setStep) {
  setStep('anden: SALIDAS en la entrada');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const { page, errors } = await openHome(ctx);
  assert.equal(await page.textContent('#s-entrada .board .board-title'), 'SALIDAS');
  assert.equal(await page.locator('#s-entrada .board button.board-row').count(), 2);
  assert.match(await page.textContent('#s-entrada button.board-row#door-quiz'), /No sé qué área me va/);
  assert.match(await page.textContent('#s-entrada button.board-row#door-goal'), /Ya sé qué quiero/);
  for (const id of ['#door-quiz', '#door-goal']) {
    const box = await page.locator(id).boundingBox();
    assert.ok(box.height >= 44, id + ' mide ' + box.height);
  }
  const chips = await page.evaluate(() => Array.from(document.querySelectorAll('#s-entrada .line-strip li')).map((li) => ({ c: li.className, a: li.getAttribute('aria-label'), t: li.textContent })));
  assert.equal(chips.length, 12);
  chips.forEach((c, i) => {
    assert.ok(c.c.split(' ').indexOf('l' + (i + 1)) !== -1, 'clase l' + (i + 1));
    assert.match(c.a, new RegExp('^L' + (i + 1) + ' · .+'));
    assert.equal(c.t, 'L' + (i + 1));
  });
  assert.equal(await page.locator('#ref-banner').count(), 0, 'sin ?ref no hay aviso');
  assert.equal(await page.evaluate(() => document.querySelectorAll('.board-row').length && Array.from(document.querySelectorAll('.board-row')).every((r) => r.getAnimations().length === 0)), true, 'movimiento reducido: sin animaciones en el tablero');
  await page.click('#door-goal');
  await page.waitForSelector('#s-pick:not([hidden])');
  await page.click('#s-pick .topnav button:has-text("← Volver")');
  await page.waitForSelector('#s-entrada:not([hidden])');
  await page.click('#door-quiz');
  await page.waitForSelector('#s-quiz:not([hidden]) .opt');
  assert.deepEqual(errors, []);
  await ctx.close();

  setStep('anden: ?ref=r-dat muestra el aviso, abre el cuestionario y no guarda nada');
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const r = await openHome(c2, { query: '?ref=r-dat' });
  assert.equal((await r.page.textContent('#ref-banner')).trim(), 'Alguien salió Analítica e ingeniería de datos. ¿Y tú?');
  assert.equal(await r.page.getAttribute('#ref-banner', 'role'), 'status');
  assert.equal(await r.page.locator('.board #ref-banner').count(), 1);
  const stored = await r.page.evaluate(() => JSON.stringify(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));
  assert.ok(!/ref/i.test(stored), 'nada de ref en localStorage: ' + stored);
  await r.page.click('#ref-quiz');
  await r.page.waitForSelector('#s-quiz:not([hidden]) .opt');
  assert.equal(await r.page.locator('#ref-banner').count(), 0, 'el aviso se quita al navegar');
  await r.page.click('#back');
  await r.page.waitForSelector('#s-entrada:not([hidden])');
  assert.equal(await r.page.locator('#ref-banner').count(), 0, 'no vuelve tras navegar');
  assert.deepEqual(r.errors, []);
  await c2.close();

  setStep('anden: ?ref inválido no muestra aviso ni lanza errores');
  for (const q of ['?ref=s-nada', '?ref=%3Cscript%3E']) {
    const c3 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const b = await openHome(c3, { query: q });
    assert.equal(await b.page.locator('#ref-banner').count(), 0, q);
    assert.deepEqual(b.errors, [], q);
    await c3.close();
  }

  setStep('anden: con meta, el aviso sale en Hoy');
  const c4 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const h = await openHome(c4, { local: JSON.stringify(goalOnly()), query: '?ref=s-sql' });
  await h.page.waitForSelector('#s-hoy:not([hidden])');
  assert.equal((await h.page.textContent('#s-hoy #ref-banner')).trim(), 'Alguien selló SQL. ¿Y tú?');
  assert.deepEqual(h.errors, []);
  await c4.close();

  setStep('anden: la página de vista previa s/sql redirige a /?ref=s-sql y muestra el aviso');
  const cPv = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const ROOT = path.resolve(__dirname, '..');
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
  // Un origen http falso que sirve el repositorio como Vercel con cleanUrls: /s/sql -> s/sql.html y / -> index.html.
  await cPv.route('http://local.test/**', (route) => {
    let p = decodeURIComponent(new URL(route.request().url()).pathname);
    if (p === '/') p = '/index.html';
    let f = path.join(ROOT, p);
    if (!path.extname(f) && fs.existsSync(f + '.html')) f += '.html';
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.fulfill({ status: 404, body: 'no' });
    return route.fulfill({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  });
  const pv = await cPv.newPage();
  const pvErrors = [];
  pv.on('pageerror', (e) => pvErrors.push(e.message));
  await setupRoutes(pv);
  await pv.emulateMedia({ reducedMotion: 'reduce' });
  await pv.goto('http://local.test/s/sql.html');
  await pv.waitForURL('http://local.test/?ref=s-sql');
  await pv.waitForSelector('#ref-banner');
  assert.equal((await pv.textContent('#ref-banner')).trim(), 'Alguien selló SQL. ¿Y tú?');
  assert.deepEqual(pvErrors, []);
  const pv2 = await cPv.newPage();
  await setupRoutes(pv2);
  await pv2.goto('http://local.test/s/sql');
  await pv2.waitForURL('http://local.test/?ref=s-sql');
  await cPv.close();

  setStep('anden: Hoy con PRÓXIMA SALIDA, Abordar, tren y sellos de la meta');
  const c5 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const g = await openHome(c5, { local: JSON.stringify(progressState()) });
  await g.page.waitForSelector('#s-hoy:not([hidden])');
  assert.equal(await g.page.textContent('#s-hoy .board-title'), 'PRÓXIMA SALIDA');
  const desc = await g.page.evaluate(() => describeSession(buildSession(state, todayYmd(), LINEAS, ESTACIONES), ESTACIONES));
  assert.ok(desc.length > 0);
  assert.equal(await g.page.textContent('#s-hoy .board .board-text'), desc);
  assert.match(await g.page.textContent('#s-hoy .board .board-lead'), /^L\d+$/);
  assert.equal(await g.page.locator('#s-hoy .board .board-tail').count(), 0, 'sin cola: el "N min" ya va en el texto');
  assert.equal(await g.page.evaluate(() => getComputedStyle(document.querySelector('#s-hoy .mini-train')).animationName), 'none', 'movimiento reducido: el tren no se anima');
  assert.equal(await g.page.locator('#s-hoy article.goal ul.goal-stamps').count(), 1, 'los sellos van dentro de la tarjeta');
  assert.equal(await g.page.textContent('#goal-stamps-h'), 'Sellos de tu meta');
  assert.equal(await g.page.getAttribute('#s-hoy ul.goal-stamps', 'aria-labelledby'), 'goal-stamps-h');
  assert.equal((await g.page.textContent('#hoy-abordar')).trim(), 'Abordar');
  assert.ok((await g.page.getAttribute('#hoy-abordar', 'class')).split(' ').indexOf('session-cta') !== -1);
  assert.ok((await g.page.locator('#hoy-abordar').boundingBox()).height >= 44);
  assert.equal(await g.page.locator('#s-hoy .mini-nodes .mini-train').count(), 1);
  assert.equal(await g.page.getAttribute('#s-hoy .mini-train', 'aria-hidden'), 'true');
  assert.equal(await g.page.locator('#s-hoy .node.now .mini-train').count(), 1, 'el tren va en la estación actual');
  const st = await g.page.evaluate(() => {
    const ln = lineById(state.goal), sp = stampsOf(state, LINEAS, ESTACIONES);
    return ln.stations.filter((id) => ESTACIONES[id]).map((id) => (sp.stations[id] || 'none') + '|' + ESTACIONES[id].name);
  });
  const lis = await g.page.evaluate(() => Array.from(document.querySelectorAll('#s-hoy ul.goal-stamps li')).map((li) => li.className + '|' + (li.getAttribute('aria-label') || '') + li.querySelector('svg[role=img]').getAttribute('aria-label')));
  assert.equal(lis.length, st.length);
  st.forEach((x, i) => {
    const [k, name] = x.split('|');
    assert.equal(lis[i], k + '|' + name + ': ' + (k === 'ink' ? 'sello de tinta' : k === 'gold' ? 'sello dorado' : 'sin sello'));
  });
  assert.ok(lis.some((x) => x.indexOf('ink|') === 0), 'Git tiene sello de tinta');
  assert.equal(await g.page.evaluate(noHScroll), true);
  await g.page.click('#hoy-abordar');
  await g.page.waitForSelector('#s-sesion:not([hidden])');
  assert.deepEqual(g.errors, []);
  await c5.close();

  setStep('anden: Pasaporte desde Hoy y desde Yo');
  const cp = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pp = await openHome(cp, { local: JSON.stringify(progressState()) });
  await pp.page.waitForSelector('#s-hoy:not([hidden])');
  assert.ok((await pp.page.locator('#s-hoy #hoy-pasaporte').boundingBox()).height >= 44, 'Pasaporte en Hoy mide >= 44');
  assert.equal((await pp.page.textContent('#s-hoy #hoy-pasaporte')).trim(), 'Pasaporte');
  await pp.page.click('#tabbar [data-tab=yo]');
  await pp.page.waitForSelector('#s-yo:not([hidden])');
  assert.ok((await pp.page.locator('#s-yo #to-pasaporte').boundingBox()).height >= 44, 'Pasaporte en Yo mide >= 44');
  await pp.page.click('#s-yo #to-pasaporte');
  await pp.page.waitForSelector('#s-pasaporte:not([hidden])');
  assert.equal(await pp.page.getAttribute('#tabbar [data-tab=yo]', 'aria-current'), 'page');
  assert.equal(await pp.page.textContent('#s-pasaporte h1'), 'Pasaporte');
  assert.equal(await pp.page.locator('#s-pasaporte #pas-share').count(), 1);
  assert.equal((await pp.page.textContent('#s-pasaporte #pas-share button')).trim(), 'Compartir pasaporte');
  assert.ok((await pp.page.locator('#s-pasaporte #pas-share button').boundingBox()).height >= 44);
  assert.equal(await pp.page.locator('#s-pasaporte svg[role=img]').count(), 38);
  assert.equal(await pp.page.locator('#s-pasaporte .pas-lines li').count(), 12);
  const pas = await pp.page.evaluate(() => {
    const sp = stampsOf(state, LINEAS, ESTACIONES), ln = lineById(state.goal);
    const order = passportOrder(ln, ESTACIONES);
    const nGoal = ln.stations.filter((id) => ESTACIONES[id]).length;
    return {
      nGoal, expect: order.map((id) => ESTACIONES[id].name + ': ' + (sp.stations[id] === 'gold' ? 'sello dorado' : sp.stations[id] === 'ink' ? 'sello de tinta' : 'sin sello')),
      labels: Array.from(document.querySelectorAll('#s-pasaporte svg[role=img]')).map((v) => v.getAttribute('aria-label')),
      k: Object.keys(sp.stations).length, counter: document.querySelector('#s-pasaporte .pas-count').textContent,
      lineStamps: Object.keys(sp.lines).length, filled: document.querySelectorAll('#s-pasaporte .pas-lines li.stamped').length,
      goalNames: ln.stations.filter((id) => ESTACIONES[id]).map((id) => ESTACIONES[id].name),
    };
  });
  assert.deepEqual(pas.labels, pas.expect);
  assert.deepEqual(pas.labels.slice(0, pas.nGoal).map((x) => x.split(': ')[0]), pas.goalNames, 'primero las estaciones de la meta, en orden');
  assert.equal(pas.counter, pas.k + ' de 38 sellos');
  assert.ok(pas.k > 0);
  assert.equal(pas.filled, pas.lineStamps);
  assert.equal(await pp.page.evaluate(noHScroll), true);
  // Determinista: redibujar con el mismo estado da el mismo sello.
  const one = () => pp.page.evaluate(() => document.querySelector('#s-pasaporte svg[role=img]').outerHTML);
  const before = await one();
  await pp.page.evaluate(() => renderPasaporte(true));
  assert.equal(await one(), before);
  assert.equal(await pp.page.evaluate(() => stampSvg('git', 'gold').outerHTML === stampSvg('git', 'gold').outerHTML), true);
  // Una estación que ninguna línea cruza: un solo anillo neutro, sin anillos de color.
  const rc = await pp.page.evaluate(() => {
    const v = stampSvg('no-existe', 'ink');
    const rings = Array.from(v.querySelectorAll('circle.s-ring'));
    return { n: rings.length, colored: rings.filter((c) => /\bl\d+\b/.test(c.getAttribute('class'))).length, stroke: rings.length ? getComputedStyle(rings[0]).stroke : '', label: v.getAttribute('aria-label') };
  });
  assert.equal(rc.n, 1);
  assert.equal(rc.colored, 0);
  assert.equal(rc.label, 'no-existe: sello de tinta');
  const inkColor = await pp.page.evaluate(() => { const d = document.createElement('i'); d.style.color = 'var(--ink)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  const ringStroke = await pp.page.evaluate(() => { const h = document.createElement('div'); h.innerHTML = ''; const v = stampSvg('no-existe', 'ink'); document.body.append(v); const s = getComputedStyle(v.querySelector('.s-ring')).stroke; v.remove(); return s; });
  assert.equal(ringStroke, inkColor, 'el anillo neutro usa --ink');
  // Texto centrado dentro del sello: sin textPath, y a 40 px no hay texto.
  assert.equal(await pp.page.locator('#s-pasaporte textPath').count(), 0);
  assert.equal(await pp.page.evaluate(() => stampSvg('git', 'ink', { size: 40 }).querySelectorAll('text').length), 0);
  const fit = await pp.page.evaluate(() => Object.keys(ESTACIONES).filter((id) => stampRings(id, LINEAS).length).every((id) => {
    const v = stampSvg(id, 'gold'); document.body.append(v);
    const t = v.querySelector('text').getBBox(), r = Math.max.apply(null, Array.from(v.querySelectorAll('.s-gold')).map((c) => +c.getAttribute('r')));
    v.remove();
    const cx = t.x + t.width / 2 - 50, cy = t.y + t.height / 2 - 50;
    return Math.sqrt(Math.pow(Math.abs(cx) + t.width / 2, 2) + Math.pow(Math.abs(cy) + t.height / 2, 2)) <= r + 0.5;
  }));
  assert.equal(fit, true, 'el nombre cabe en el círculo interior de cada sello');
  for (const lv of ['ink', 'gold', 'none']) assert.equal(await pp.page.evaluate((l) => stampSvg('git', l).getAttribute('role'), lv), 'img');
  await pp.page.click('#s-pasaporte .topnav button');
  await pp.page.waitForSelector('#s-yo:not([hidden])');
  await pp.page.click('#tabbar [data-tab=hoy]');
  await pp.page.waitForSelector('#s-hoy:not([hidden])');
  await pp.page.click('#s-hoy #hoy-pasaporte');
  await pp.page.waitForSelector('#s-pasaporte:not([hidden])');
  assert.equal(await pp.page.getAttribute('#tabbar [data-tab=yo]', 'aria-current'), 'page', 'desde Hoy también marca la pestaña Yo');
  await pp.page.click('#s-pasaporte .topnav button');
  await pp.page.waitForSelector('#s-hoy:not([hidden])');
  assert.equal(await pp.page.locator('#s-pasaporte:not([hidden])').count(), 0);
  await pp.page.click('#tabbar [data-tab=yo]');
  await pp.page.click('#s-yo #to-pasaporte');
  await pp.page.waitForSelector('#s-pasaporte:not([hidden])');
  await pp.page.click('#s-pasaporte .topnav button');
  await pp.page.waitForSelector('#s-yo:not([hidden])');
  assert.deepEqual(pp.errors, []);
  await cp.close();

  setStep('anden: Hoy sin sesión no tiene tablero; con todo hecho el tren llegó');
  const c6 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const d = await openHome(c6, { local: JSON.stringify(allDoneState()) });
  await d.page.waitForSelector('#s-hoy:not([hidden])');
  assert.equal(await d.page.locator('#s-hoy .mini-train').count(), 0);
  assert.equal(await d.page.locator('#s-hoy .mini-nodes .node:last-child.arrived').count(), 1);
  assert.equal(await d.page.locator('#s-hoy .mini-nodes .node:last-child .mini-parked').count(), 1);
  assert.equal(await d.page.locator('#s-hoy .board').count(), 0);
  assert.equal(await d.page.locator('#hoy-abordar').count(), 0);
  assert.equal(await d.page.locator('#s-hoy .uptodate h2').textContent(), 'Estás al día');
  assert.equal(await d.page.locator('#s-hoy .goal-stamps li.gold').count() > 0, true);
  assert.deepEqual(d.errors, []);
  await c6.close();

  setStep('anden: Elegir meta como lista de salidas');
  const c7 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pk = await openHome(c7, { local: JSON.stringify(progressState()) });
  await pk.page.waitForSelector('#s-hoy:not([hidden])');
  await pk.page.evaluate(() => renderPick());
  await pk.page.waitForSelector('#s-pick .line-card');
  const cards = await pk.page.evaluate(() => {
    const sp = stampsOf(state, LINEAS, ESTACIONES);
    return Array.from(document.querySelectorAll('#s-pick button.line-card')).map((c) => {
      const dots = c.querySelector('.lc-dots');
      const line = LINEAS.filter((l) => c.querySelector('.lbadge').textContent === 'L' + l.n)[0];
      const ids = line.stations.filter((id) => ESTACIONES[id]);
      const k = ids.filter((id) => sp.stations[id]).length;
      return { dots: !!dots, n: dots ? dots.querySelectorAll('.dot').length : -1, want: ids.length,
        ink: dots ? dots.querySelectorAll('.dot.ink').length : -1, gold: dots ? dots.querySelectorAll('.dot.gold').length : -1,
        wantInk: ids.filter((id) => sp.stations[id] === 'ink').length, wantGold: ids.filter((id) => sp.stations[id] === 'gold').length,
        aria: dots && dots.getAttribute('aria-label'), label: k + ' de ' + ids.length + ' estaciones con sello',
        txt: c.textContent, title: line.title, company: line.company, level: line.level };
    });
  });
  assert.equal(cards.length, 12);
  cards.forEach((c) => {
    assert.ok(c.dots);
    assert.equal(c.n, c.want);
    assert.equal(c.ink, c.wantInk);
    assert.equal(c.gold, c.wantGold);
    assert.equal(c.aria, c.label);
    assert.ok(c.txt.indexOf(c.title) !== -1 && c.txt.indexOf(c.company) !== -1 && c.txt.indexOf(c.level) !== -1);
  });
  assert.ok(cards.some((c) => c.ink > 0), 'alguna línea con sello');
  assert.equal(await pk.page.evaluate(noHScroll), true);
  assert.deepEqual(pk.errors, []);
  await c7.close();

  // --- Tarea 5: «Llegaste a…» al cerrar la sesión y al pasar el atajo ---
  // Estado con Git visitada y una estación (la que elige el tablero) a una respuesta de quedar visitada.
  const stampNearState = () => {
    const st = progressState();
    // Toda la línea meta vista salvo SQL, que le falta el último ítem (sql.5). Dos repasos vencen hoy, así que
    // sql.5 (la respuesta que da el sello) llega después de ellos.
    ['git', 'datos', 'sql', 'apis', 'pruebas-auto'].forEach((id) => {
      for (let n = 0; n < 6; n++) if (id + '.' + n !== 'sql.5') st.items[id + '.' + n] = { b: 1, due: addDays(todayYmd(), 3), t: 1 };
    });
    st.items['git.0'].due = todayYmd();
    st.items['datos.0'].due = todayYmd();
    return st;
  };
  // beforeItem(item): se llama justo antes de responder la tarjeta de ese ítem.
  const runToEnd = async (page, beforeItem, atItem) => {
    while (!(await page.locator('#s-sesion .session-end').count())) {
      await page.waitForSelector('#s-sesion .ses-card');
      if (beforeItem && (await page.getAttribute('#s-sesion .ses-card', 'data-item')) === atItem) { await beforeItem(); beforeItem = null; }
      await answerCard(page, true);
      await nextCard(page);
    }
  };

  setStep('anden: sesión que visita una estación nueva dice «Llegaste a…» con sello de tinta');
  for (const motion of [false, true]) {
    const cs = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const S = await openHome(cs, { motion, local: JSON.stringify(stampNearState()) });
    await S.page.waitForSelector('#s-hoy:not([hidden])');
    await S.page.click('#hoy-abordar');
    await S.page.waitForSelector('#s-sesion .ses-card');
    // Sincronización a media sesión, justo antes de la respuesta que da el sello (sql.5): llega progreso de la nube que visita otra estación; no se cuenta aquí.
    await runToEnd(S.page, async () => {
      await S.page.evaluate(() => {
        const items = {};
        for (let n = 0; n < 6; n++) items['redes.' + n] = { b: 1, due: '2099-01-01', t: 1 };
        commit(mergeState(state, { v: 2, goal: null, goalT: 0, items, days: {} }));
      });
    }, 'sql.5');
    const names = await S.page.evaluate(() => ({ sql: ESTACIONES.sql.name, redes: ESTACIONES.redes.name }));
    assert.equal((await S.page.textContent('#s-sesion h2')).trim(), 'Llegaste a ' + names.sql);
    assert.equal(await S.page.locator('#s-sesion .stamp-new').count(), 1);
    assert.equal(await S.page.getAttribute('#s-sesion .stamp-new svg[role=img]', 'aria-label'), names.sql + ': sello de tinta');
    assert.ok(!(await S.page.textContent('#s-sesion')).includes(names.redes), 'la estación de la nube no aparece');
    assert.equal((await S.page.textContent('#s-sesion .chip.stamp-line.l1')).trim(), 'L1 completa', 'la línea meta quedó completa');
    assert.equal(await S.page.locator('#s-sesion #ses-stamp-share').count(), 1);
    assert.equal((await S.page.textContent('#s-sesion #ses-stamp-share button')).trim(), 'Compartir sello');
    const anims = await S.page.evaluate(async () => {
      const as = document.querySelector('#s-sesion .stamp-new svg').getAnimations().filter((a) => a.animationName === 'stamp-in');
      await Promise.all(as.map((a) => a.finished));
      return as.map((a) => a.playState);
    });
    if (motion) assert.deepEqual(anims, ['finished'], 'stamp-in terminó');
    else assert.deepEqual(anims, [], 'movimiento reducido: sin stamp-in');
    assert.equal(await S.page.evaluate(noHScroll), true);
    if (SHOTS && motion === false) await S.page.screenshot({ path: path.join(SHOTS, 'anden-cierre-sello.png'), fullPage: true, animations: 'disabled' });
    assert.deepEqual(S.errors, []);
    await cs.close();
  }

  setStep('anden: sesión sin estación nueva conserva «Sesión terminada»');
  const cn = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const N = await openHome(cn, { local: JSON.stringify(progressState()) });
  await N.page.waitForSelector('#s-hoy:not([hidden])');
  await N.page.evaluate(() => startSession({ ahead: true }));
  await N.page.waitForSelector('#s-sesion .ses-card');
  await N.page.evaluate(() => { sesRun.queue = sesRun.queue.slice(0, 1); });
  await finishAllRight(N.page);
  assert.equal((await N.page.textContent('#s-sesion h2')).trim(), 'Sesión terminada');
  assert.equal(await N.page.locator('#s-sesion .stamp-new').count(), 0);
  assert.equal(await N.page.locator('#s-sesion #ses-stamp-share').count(), 0);
  assert.deepEqual(N.errors, []);
  await cn.close();

  setStep('anden: solo mejora a oro de una estación ya vista dice «Sello dorado en…»');
  const cg = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const gs = progressState();
  for (let n = 0; n < 5; n++) gs.items['git.' + n] = { b: 4, due: addDays(todayYmd(), 9), t: 1 };
  gs.items['git.5'] = { b: 3, due: todayYmd(), t: 1 };
  const G = await openHome(cg, { local: JSON.stringify(gs) });
  await G.page.waitForSelector('#s-hoy:not([hidden])');
  await G.page.click('#hoy-abordar');
  await G.page.waitForSelector('#s-sesion .ses-card');
  await runToEnd(G.page);
  const gname = await G.page.evaluate(() => ESTACIONES.git.name);
  assert.equal((await G.page.textContent('#s-sesion h2')).trim(), 'Sello dorado en ' + gname);
  assert.equal(await G.page.getAttribute('#s-sesion .stamp-new svg[role=img]', 'aria-label'), gname + ': sello dorado');
  assert.ok(!(await G.page.textContent('#s-sesion h2')).includes('Llegaste'));
  assert.deepEqual(G.errors, []);
  await cg.close();

  setStep('anden: más de 3 sellos en una sesión muestran 3 y «y k más» (sesEnd con r.stamps sembrado)');
  const c4s = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const M = await openHome(c4s, { local: JSON.stringify(progressState()) });
  await M.page.waitForSelector('#s-hoy:not([hidden])');
  await M.page.click('#hoy-abordar');
  await M.page.waitForSelector('#s-sesion .ses-card');
  // Una sesión real no gana 4 estaciones con 5 tarjetas: se siembra r.stamps y se dibuja el cierre.
  await M.page.evaluate(() => {
    sesRun.stamps = ['git', 'datos', 'sql', 'apis', 'redes'].map((id) => ({ kind: 'station', id, level: 'ink', first: true }));
    sesEnd();
  });
  assert.equal(await M.page.locator('#s-sesion .stamp-new').count(), 3);
  assert.equal((await M.page.textContent('#s-sesion .stamps-more')).trim(), 'y 2 más');
  const redesName = await M.page.evaluate(() => ESTACIONES.redes.name);
  assert.equal((await M.page.textContent('#s-sesion h2')).trim(), 'Llegaste a ' + redesName);
  const drawnM = await M.page.$$eval('#s-sesion .stamp-new svg[role=img]', (ns) => ns.map((n) => n.getAttribute('aria-label')));
  assert.ok(drawnM[0].indexOf(redesName + ':') === 0, 'la estación del encabezado va primero entre los sellos dibujados: ' + drawnM.join(' | '));
  assert.deepEqual(M.errors, []);
  await c4s.close();

  setStep('anden: un cierre con solo un sello de línea no deja un espacio vacío para compartir');
  const c1l = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const L1 = await openHome(c1l, { local: JSON.stringify(progressState()) });
  await L1.page.waitForSelector('#s-hoy:not([hidden])');
  await L1.page.click('#hoy-abordar');
  await L1.page.waitForSelector('#s-sesion .ses-card');
  await L1.page.evaluate(() => { sesRun.stamps = [{ kind: 'line', id: state.goal, level: 'ink', first: true }]; sesEnd(); });
  assert.equal(await L1.page.locator('#s-sesion .stamp-line').count(), 1);
  assert.equal(await L1.page.locator('#s-sesion #ses-stamp-share').count(), 0, 'sin sello de estación no hay espacio para compartir');
  assert.equal((await L1.page.textContent('#s-sesion h2')).trim(), 'Sesión terminada');
  assert.deepEqual(L1.errors, []);
  await c1l.close();

  setStep('anden: el atajo aprobado en una estación sin ver da sello; fallado, no');
  for (const pass of [true, false]) {
    const ca = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const A = await openHome(ca, { local: JSON.stringify(progressState()) });
    await A.page.waitForSelector('#s-hoy:not([hidden])');
    await A.page.evaluate(() => openEstacion('redes', { screen: 'mapa' }));
    await A.page.waitForSelector('#s-estacion .shortcut');
    await shortcutAnswer(A.page, 'redes', pass ? [true, true] : [true, false]);
    await A.page.click('#s-estacion .shortcut button.check');
    await A.page.waitForSelector('#s-estacion .shortcut-result');
    if (pass) {
      const nm = await A.page.evaluate(() => ESTACIONES.redes.name);
      assert.equal(await A.page.getAttribute('#s-estacion .stamp-new svg[role=img]', 'aria-label'), nm + ': sello de tinta');
      assert.equal(await A.page.locator('#s-estacion #short-stamp-share').count(), 1);
      assert.equal((await A.page.textContent('#s-estacion #short-stamp-share button')).trim(), 'Compartir sello');
    } else {
      assert.equal(await A.page.locator('#s-estacion .stamp-new').count(), 0);
      assert.equal(await A.page.locator('#s-estacion #short-stamp-share').count(), 0);
    }
    assert.deepEqual(A.errors, []);
    await ca.close();
  }

  // --- Tarea 6: imágenes para compartir ---
  // Stubs de navigator.share antes de cargar: 'ok' (registra y resuelve), 'abort' (AbortError) o 'none' (sin share).
  const shareStub = (mode) => `(() => {
    window.__shares = [];
    window.__inTask = false;
    document.addEventListener('click', () => { window.__inTask = true; setTimeout(() => { window.__inTask = false; }, 0); }, true);
    if (${JSON.stringify(mode)} === 'none') {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
      Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
      return;
    }
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => {
      const f = d.files && d.files[0];
      const sync = window.__inTask, active = !!(navigator.userActivation && navigator.userActivation.isActive);
      const bmp = f ? await createImageBitmap(f) : null;
      window.__shares.push({ n: d.files ? d.files.length : 0, type: f && f.type, name: f && f.name, url: d.url, w: bmp && bmp.width, h: bmp && bmp.height, sync, active });
      if (${JSON.stringify(mode)} === 'abort') throw new DOMException('cancelado', 'AbortError');
    } });
  })();`;
  const resultArea = (page) => page.evaluate(() => scoreAnswers([0, 0, 0, 0, 0, 0, 0, 0], 3)[0].key);

  setStep('anden: Compartir resultado con navigator.share manda un PNG de 1080×1920 y el enlace r/<área>');
  const cx1 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await cx1.addInitScript(shareStub('ok'));
  const X1 = await openHome(cx1, { quiz: QUIZ_OK });
  await X1.page.waitForSelector('#s-result:not([hidden])');
  const area1 = await resultArea(X1.page);
  const shBtn = X1.page.locator('#s-result button:has-text("Compartir resultado")');
  assert.equal(await shBtn.count(), 1);
  assert.ok((await shBtn.boundingBox()).height >= 44);
  await X1.page.waitForSelector('#s-result .share-btn[data-ready]');
  await shBtn.click();
  await X1.page.waitForFunction(() => window.__shares.length > 0);
  const sh1 = await X1.page.evaluate(() => ({ shares: window.__shares, site: SITE_URL }));
  assert.equal(sh1.shares.length, 1);
  assert.deepEqual(sh1.shares[0], { n: 1, type: 'image/png', name: 'mapa-result-' + area1 + '.png', url: sh1.site + '/r/' + area1, w: 1080, h: 1920, sync: true, active: true }, 'con la imagen lista, share se llama en el mismo turno del clic y con activación');
  assert.equal(await X1.page.textContent('#s-result .share-status'), '', 'compartir con la hoja del sistema no escribe estado');
  assert.deepEqual(X1.errors, []);
  await cx1.close();

  setStep('anden: sin navigator.share se descarga el PNG y se avisa');
  const cx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await cx2.addInitScript(shareStub('none'));
  const X2 = await openHome(cx2, { quiz: QUIZ_OK });
  await X2.page.waitForSelector('#s-result:not([hidden])');
  const area2 = await resultArea(X2.page);
  const [dl] = await Promise.all([X2.page.waitForEvent('download'), X2.page.click('#s-result button:has-text("Compartir resultado")')]);
  assert.equal(dl.suggestedFilename(), 'mapa-result-' + area2 + '.png');
  await X2.page.waitForFunction(() => document.querySelector('#s-result .share-status').textContent !== '');
  assert.equal(await X2.page.textContent('#s-result .share-status'), 'Imagen descargada y enlace copiado.');
  assert.equal(await X2.page.evaluate(() => navigator.clipboard.readText()), (await X2.page.evaluate(() => SITE_URL)) + '/r/' + area2, 'el enlace sí quedó copiado');
  assert.equal(await X2.page.getAttribute('#s-result .share-status', 'aria-live'), 'polite');
  assert.deepEqual(X2.errors, []);
  await cx2.close();

  setStep('anden: si copiar el enlace falla, se avisa solo la descarga y se muestra el enlace para copiarlo a mano');
  for (const how of ['reject', 'none']) {
    const cx2b = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
    await cx2b.addInitScript(shareStub('none'));
    await cx2b.addInitScript((h) => {
      if (h === 'none') Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      else navigator.clipboard.writeText = () => Promise.reject(new DOMException('sin activación', 'NotAllowedError'));
    }, how);
    const X2b = await openHome(cx2b, { quiz: QUIZ_OK });
    await X2b.page.waitForSelector('#s-result:not([hidden])');
    const area2b = await resultArea(X2b.page);
    await Promise.all([X2b.page.waitForEvent('download'), X2b.page.click('#s-result button:has-text("Compartir resultado")')]);
    await X2b.page.waitForFunction(() => document.querySelector('#s-result .share-status').textContent !== '');
    const url2b = (await X2b.page.evaluate(() => SITE_URL)) + '/r/' + area2b;
    assert.equal(await X2b.page.textContent('#s-result .share-status'), 'Imagen descargada. Copia el enlace: ' + url2b, how);
    assert.equal(await X2b.page.textContent('#s-result .share-status .share-url'), url2b, how);
    assert.ok(!(await X2b.page.textContent('#s-result .share-status')).includes('copiado'), how);
    assert.equal(await X2b.page.evaluate(noHScroll), true, how);
    assert.deepEqual(X2b.errors, [], how);
    await cx2b.close();
  }

  setStep('anden: cancelar la hoja de compartir (AbortError) no descarga ni escribe estado');
  const cx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  await cx3.addInitScript(shareStub('abort'));
  const X3 = await openHome(cx3, { quiz: QUIZ_OK });
  await X3.page.waitForSelector('#s-result:not([hidden])');
  let downloads = 0;
  X3.page.on('download', () => { downloads++; });
  await X3.page.click('#s-result button:has-text("Compartir resultado")');
  await X3.page.waitForFunction(() => window.__shares.length === 1);
  await X3.page.waitForFunction(() => !document.querySelector('#s-result .share-btn').disabled);
  assert.equal(downloads, 0);
  assert.equal(await X3.page.textContent('#s-result .share-status'), '');
  assert.deepEqual(X3.errors, []);
  await cx3.close();

  setStep('anden: Compartir línea solo en la meta, y Compartir pasaporte comparte la tarjeta del pasaporte');
  const cx4 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await cx4.addInitScript(shareStub('ok'));
  const X4 = await openHome(cx4, { local: JSON.stringify(progressState()) });
  await X4.page.waitForSelector('#s-hoy:not([hidden])');
  await X4.page.evaluate(() => openLinea('edar-dev-jr', false, 'mapa'));
  await X4.page.waitForSelector('#s-linea:not([hidden])');
  assert.equal((await X4.page.textContent('#s-linea button:has-text("Compartir línea")')).trim(), 'Compartir línea');
  await X4.page.waitForSelector('#s-linea .share-btn[data-ready]');
  await X4.page.click('#s-linea button:has-text("Compartir línea")');
  await X4.page.waitForFunction(() => window.__shares.length === 1);
  const shl = await X4.page.evaluate(() => ({ s: window.__shares[0], site: SITE_URL }));
  assert.deepEqual(shl.s, { n: 1, type: 'image/png', name: 'mapa-line-edar-dev-jr.png', url: shl.site + '/l/edar-dev-jr', w: 1080, h: 1920, sync: true, active: true });
  await X4.page.evaluate(() => openLinea(LINEAS.filter((l) => l.id !== state.goal)[0].id, false, 'mapa'));
  assert.equal(await X4.page.locator('#s-linea button:has-text("Compartir línea")').count(), 0, 'una línea que no es la meta no se comparte');
  await X4.page.evaluate(() => renderPasaporte(false, 'yo'));
  await X4.page.waitForSelector('#s-pasaporte:not([hidden])');
  await X4.page.click('#pas-share button');
  await X4.page.waitForFunction(() => window.__shares.length === 2);
  const shp = await X4.page.evaluate(() => ({ s: window.__shares[1], site: SITE_URL, lines: LINEAS.map((l) => l.id), stamped: Object.keys(stampsOf(state, LINEAS, ESTACIONES).lines) }));
  assert.equal(shp.s.type, 'image/png');
  assert.equal(shp.s.w, 1080);
  assert.equal(shp.s.name, shp.stamped.length ? 'mapa-passport-' + shp.stamped[0] + '.png' : 'mapa-pasaporte.png', 'nombre del archivo del pasaporte');
  assert.ok(shp.s.url.indexOf(shp.site) === 0);
  assert.equal(shp.s.url, shp.stamped.length ? shp.site + '/l/' + shp.stamped[0] : shp.site, 'ref del pasaporte');
  assert.deepEqual(X4.errors, []);
  await cx4.close();

  setStep('anden: el sello compartido es el del encabezado «Llegaste a…»');
  const cx5 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await cx5.addInitScript(shareStub('ok'));
  const X5 = await openHome(cx5, { local: JSON.stringify(stampNearState()) });
  await X5.page.waitForSelector('#s-hoy:not([hidden])');
  await X5.page.click('#hoy-abordar');
  await X5.page.waitForSelector('#s-sesion .ses-card');
  await runToEnd(X5.page, null, null);
  await X5.page.waitForSelector('#ses-stamp-share .share-btn[data-ready]');
  await X5.page.click('#ses-stamp-share button');
  await X5.page.waitForFunction(() => window.__shares.length === 1);
  const sh5 = await X5.page.evaluate(() => ({ s: window.__shares[0], site: SITE_URL }));
  assert.deepEqual(sh5.s, { n: 1, type: 'image/png', name: 'mapa-stamp-sql.png', url: sh5.site + '/s/sql', w: 1080, h: 1920, sync: true, active: true });
  assert.deepEqual(X5.errors, []);
  await cx5.close();

  setStep('anden: las tarjetas no dibujan correo, nombre ni fecha (sesión iniciada)');
  const cx6 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await cx6.addInitScript(() => {
    window.__texts = [];
    const orig = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t) { window.__texts.push(String(t)); return orig.apply(this, arguments); };
  });
  const X6 = await openHome(cx6, { session: true, local: JSON.stringify(progressState()), quiz: QUIZ_OK });
  await X6.page.waitForFunction(() => typeof drawCard === 'function' && !!session);
  const drawn = await X6.page.evaluate(() => {
    const lines = LINEAS.slice(0, 3).map((l) => l.id);
    const cards = [{ type: 'passport', count: 3, total: 38, lines }, { type: 'result', area: 'dat', line: lines[0] },
      { type: 'stamp', station: 'git', level: 'gold' }, { type: 'line', line: lines[0], pct: 40 }];
    const out = [];
    cards.forEach((c) => [[1080, 1920], [1200, 630]].forEach((d) => { const cv = drawCard(c, d[0], d[1]); out.push(cv.width + 'x' + cv.height); }));
    return { sizes: out, email: session.user.email, texts: window.__texts.slice() };
  });
  assert.deepEqual(drawn.sizes, ['1080x1920', '1200x630', '1080x1920', '1200x630', '1080x1920', '1200x630', '1080x1920', '1200x630']);
  assert.ok(drawn.email.indexOf('@') > 0, 'hay una sesión con correo');
  assert.ok(drawn.texts.length > 40);
  drawn.texts.forEach((t) => {
    assert.ok(t.indexOf('@') === -1 && t.indexOf(drawn.email) === -1, 'sin correo en: ' + t);
    assert.ok(!/\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}/.test(t), 'sin fecha en: ' + t);
  });
  assert.ok(drawn.texts.indexOf('mapa-de-areas.vercel.app') !== -1, 'el pie lleva el sitio sin https://');
  const noPctTexts = await X6.page.evaluate(() => {
    window.__texts.length = 0;
    drawCard({ type: 'line', line: 'edar-dev-jr', pct: 57, noPct: true }, 1200, 630);
    return window.__texts.slice();
  });
  assert.ok(noPctTexts.length > 0, 'la tarjeta sin porcentaje dibuja texto');
  noPctTexts.forEach((t) => assert.ok(t.indexOf('%') === -1, 'sin % en la vista previa: ' + t));
  assert.deepEqual(X6.errors, []);
  await cx6.close();

  setStep('anden: ref del pasaporte (primera línea sellada, área del cuestionario o solo el sitio) y área sin línea');
  const passportUrl = (page) => page.evaluate(async () => {
    const sp = stampsOf(state, LINEAS, ESTACIONES);
    const lines = LINEAS.filter((l) => sp.lines[l.id]).map((l) => l.id);
    const prep = await prepareCard({ type: 'passport', count: Object.keys(sp.stations).length, total: 38, lines });
    return { url: prep.url, first: Object.keys(sp.lines)[0] || null, site: SITE_URL, n: lines.length };
  });
  const lineDone = progressState();
  ['git', 'datos', 'sql', 'apis', 'pruebas-auto'].forEach((id) => { for (let n = 0; n < 6; n++) lineDone.items[id + '.' + n] = { b: 1, due: addDays(todayYmd(), 3), t: 1 }; });
  const cp1 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const P1 = await openHome(cp1, { local: JSON.stringify(lineDone), quiz: QUIZ_OK });
  await P1.page.waitForSelector('#s-hoy:not([hidden])');
  const u1 = await passportUrl(P1.page);
  assert.ok(u1.n >= 1 && u1.first, 'la línea meta quedó sellada');
  assert.equal(u1.url, u1.site + '/l/' + u1.first);
  // Área sin línea: el enlace es el del sitio (no hay página r/inv).
  const inv = await P1.page.evaluate(async () => ({ ref: cardRef({ type: 'result', area: 'inv' }), prep: await prepareCard({ type: 'result', area: 'inv' }), site: SITE_URL, withLine: cardRef({ type: 'result', area: 'dat' }) }));
  assert.equal(inv.ref, null);
  assert.equal(inv.prep.url, inv.site);
  assert.equal(inv.prep.name, 'mapa-result-inv.png');
  assert.deepEqual(inv.withLine, { kind: 'r', id: 'dat' });
  assert.deepEqual(P1.errors, []);
  await cp1.close();
  const cp2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const P2 = await openHome(cp2, { local: JSON.stringify(progressState()), quiz: QUIZ_OK });
  await P2.page.waitForSelector('#s-hoy:not([hidden])');
  const u2 = await passportUrl(P2.page), a2 = await resultArea(P2.page);
  assert.equal(u2.n, 0, 'sin línea sellada');
  assert.equal(u2.url, u2.site + '/r/' + a2);
  await cp2.close();
  const cp3 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const P3 = await openHome(cp3);
  await P3.page.waitForSelector('#s-entrada:not([hidden])');
  const u3 = await passportUrl(P3.page);
  assert.equal(u3.url, u3.site, 'sin sellos ni cuestionario, solo el sitio');
  assert.deepEqual(P3.errors, []);
  await cp3.close();
}

// Entrada con dos puertas, pestaña Descubre, títulos de página y transiciones entre pantallas (Tarea 3).
const QUIZ_OK = JSON.stringify({ v: 3, t: 1762905600000, answers: [0, 0, 0, 0, 0, 0, 0, 0] });
async function entradaScenarios(browser, setStep) {
  setStep('entrada: primera visita con dos puertas');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const { page, errors } = await openHome(ctx);
  await page.waitForSelector('#s-entrada:not([hidden])');
  assert.equal(await page.isVisible('#tabbar'), false, 'sin barra inferior en la entrada');
  assert.equal(await page.textContent('#s-entrada h1'), '¿Por dónde empiezas?');
  assert.equal(await page.title(), 'Mapa de áreas');
  for (const id of ['#door-quiz', '#door-goal']) {
    const box = await page.locator(id).boundingBox();
    assert.ok(box.height >= 44 && box.width >= 44, id + ' mide ' + box.width + '×' + box.height);
    assert.equal(await page.getAttribute(id, 'type'), 'button');
  }
  assert.match(await page.textContent('#door-quiz'), /No sé qué área me va[^]*8 preguntas · 5 minutos · sin cuenta/);
  assert.match(await page.textContent('#door-goal'), /Ya sé qué quiero[^]*Elige una vacante real como meta/);
  assert.equal(await page.locator('#s-entrada button:has-text("¿Ya tienes cuenta? Entra")').count(), 1);
  assert.equal(await page.evaluate(noHScroll), true, 'sin scroll horizontal en la entrada');

  setStep('entrada: «Ya sé qué quiero» abre Elegir meta y «← Volver» regresa');
  await page.click('#door-goal');
  await page.waitForSelector('#s-pick:not([hidden])');
  await page.waitForFunction(() => document.activeElement === document.querySelector('#s-pick h1'));
  assert.equal(await page.title(), 'Elige tu meta · Mapa de áreas');
  assert.equal(await page.isVisible('#tabbar'), false, 'sin barra inferior al elegir meta');
  assert.equal(await page.locator('#s-pick button:has-text("¿Ya tienes cuenta? Entra")').count(), 0, 'el acceso vive solo en la entrada');
  assert.equal(await page.evaluate(() => document.querySelectorAll('#pick-email, #pick-login, #pick-send-link, #pick-auth-msg').length), 4, 'ids únicos');
  await page.click('#s-pick .topnav button:has-text("← Volver")');
  await page.waitForSelector('#s-entrada:not([hidden])');
  await page.waitForFunction(() => document.activeElement === document.querySelector('#s-entrada h1'));

  setStep('entrada: «No sé qué área me va» abre la primera pregunta');
  await page.click('#door-quiz');
  await page.waitForSelector('#s-quiz:not([hidden]) .opt');
  assert.match(await page.textContent('#counter'), /^Pregunta 1 de /);
  assert.equal(await page.isVisible('#tabbar'), false);
  assert.equal(await page.title(), 'Cuestionario · Mapa de áreas');
  await page.click('#back');
  await page.waitForSelector('#s-entrada:not([hidden])', { timeout: 3000 });
  assert.deepEqual(errors, [], 'errores de JS en la entrada');
  await ctx.close();

  setStep('barra de 4 pestañas a 320 px, títulos y aria-current');
  const ctx3 = await browser.newContext({ viewport: { width: 320, height: 640 } });
  const n = await openHome(ctx3, { local: JSON.stringify(goalOnly()) });
  await n.page.waitForSelector('#s-hoy:not([hidden])');
  const bar = await n.page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('#tabbar button[data-tab]'));
    return {
      tabs: btns.map((b) => b.getAttribute('data-tab')),
      sizes: btns.map((b) => { const r = b.getBoundingClientRect(); return { w: r.width, h: r.height, top: Math.round(r.top), fits: b.scrollWidth <= b.clientWidth }; }),
      barH: document.getElementById('tabbar').getBoundingClientRect().height,
      vh: window.innerHeight
    };
  });
  assert.deepEqual(bar.tabs, ['hoy', 'mapa', 'descubre', 'yo']);
  bar.sizes.forEach((s, i) => {
    assert.ok(s.w >= 44 && s.h >= 44, bar.tabs[i] + ' mide ' + s.w + '×' + s.h);
    assert.ok(s.fits, 'la etiqueta ' + bar.tabs[i] + ' cabe');
    assert.equal(s.top, bar.sizes[0].top, 'las 4 pestañas en una fila');
  });
  assert.ok(bar.barH < bar.vh * 0.12, 'la barra mide ' + bar.barH + ' px de ' + bar.vh);
  assert.equal(await n.page.evaluate(noHScroll), true, 'sin scroll horizontal a 320 px');
  assert.equal(await n.page.title(), 'Hoy · Mapa de áreas');
  const current = () => n.page.evaluate(() => Array.from(document.querySelectorAll('#tabbar [aria-current]'), (b) => b.getAttribute('data-tab') + '=' + b.getAttribute('aria-current')));
  assert.deepEqual(await current(), ['hoy=page']);
  for (const [tab, title, sel] of [['mapa', 'Mapa', '#s-mapa'], ['descubre', 'Descubre', '#s-descubre'], ['yo', 'Yo', '#s-yo']]) {
    await n.page.click('#tabbar [data-tab=' + tab + ']');
    await n.page.waitForSelector(sel + ':not([hidden])');
    assert.equal(await n.page.title(), title + ' · Mapa de áreas');
    assert.deepEqual(await current(), [tab + '=page']);
    assert.equal(await n.page.evaluate(noHScroll), true, 'sin scroll horizontal en ' + tab + ' a 320 px');
  }
  setStep('Descubre: invitación y «Empezar»');
  await n.page.click('#tabbar [data-tab=descubre]');
  await n.page.waitForSelector('#s-descubre:not([hidden])');
  assert.equal(await n.page.locator('#s-descubre h1').count(), 1);
  assert.match(await n.page.textContent('#s-descubre'), /8 preguntas · 5 minutos · sin cuenta/);
  await n.page.click('#s-descubre #descubre-start');
  await n.page.waitForSelector('#s-quiz:not([hidden]) .opt');
  assert.deepEqual(await current(), ['descubre=page'], 'el cuestionario queda bajo Descubre');
  await n.page.click('#back');
  await n.page.waitForSelector('#s-descubre:not([hidden])');
  assert.deepEqual(await current(), ['descubre=page']);
  assert.deepEqual(n.errors, []);
  await ctx3.close();

  setStep('arranque: con mapa.quiz válido y sin meta se entra en Descubre (el resultado)');
  const ctxQ = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const q = await openHome(ctxQ, { quiz: QUIZ_OK });
  await q.page.waitForSelector('#s-result:not([hidden])');
  assert.equal(await q.page.isVisible('#s-entrada'), false);
  assert.equal(await q.page.isVisible('#tabbar'), true);
  assert.equal(await q.page.getAttribute('#tabbar [data-tab=descubre]', 'aria-current'), 'page');
  assert.equal(await q.page.title(), 'Tu resultado · Mapa de áreas');
  assert.deepEqual(q.errors, []);
  await ctxQ.close();
  // Un intento de otra versión no cuenta: se entra por la entrada.
  const ctxV = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const v = await openHome(ctxV, { quiz: JSON.stringify({ v: 2, t: 1, answers: [0, 0, 0, 0, 0, 0, 0, 0] }) });
  await v.page.waitForSelector('#s-entrada:not([hidden])');
  assert.deepEqual(v.errors, []);
  await ctxV.close();

  setStep('Descubre: la pestaña Hoy sin meta enfoca Elegir meta; «← Volver» regresa a Descubre');
  const ctxH = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const h = await openHome(ctxH, { quiz: QUIZ_OK });
  await h.page.waitForSelector('#s-result:not([hidden])');
  await h.page.focus('#tabbar button[data-tab="hoy"]');
  await h.page.keyboard.press('Enter');
  await h.page.waitForSelector('#s-pick:not([hidden])');
  await h.page.waitForFunction(() => document.activeElement === document.querySelector('#s-pick h1'), null, { timeout: 5000 });
  assert.equal(await h.page.isVisible('#tabbar'), false, 'sin barra inferior al elegir meta');
  await h.page.click('#s-pick .topnav button:has-text("← Volver")');
  await h.page.waitForSelector('#s-result:not([hidden])');
  assert.equal(await h.page.isVisible('#s-entrada'), false, 'con resultado guardado, «← Volver» no lleva a la entrada');
  assert.deepEqual(h.errors, [], 'errores de JS en Descubre');
  await ctxH.close();

  setStep('transiciones: dirección, foco y sin fundido repetido');
  const ctxT = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctxT.addInitScript(() => {
    window.__vt = [];
    const orig = Document.prototype.startViewTransition;
    if (!orig) return;
    Document.prototype.startViewTransition = function (arg) {
      const t = orig.call(this, arg);
      window.__vt.push(arg && arg.types ? arg.types.join(',') : 'callback');
      window.__vtDone = t.finished;
      return t;
    };
  });
  const t = await openHome(ctxT, { motion: true });
  assert.equal(await t.page.evaluate(() => typeof document.startViewTransition), 'function', 'el Chromium de la prueba tiene View Transitions');
  await t.page.click('#door-goal');
  await t.page.waitForSelector('#s-pick:not([hidden])');
  assert.equal(await t.page.evaluate(() => document.activeElement === document.querySelector('#s-pick h1')), true, 'foco al título dentro de update');
  await t.page.evaluate(() => window.__vtDone);
  const op = await t.page.evaluate(() => new Promise((res) => requestAnimationFrame(() => res(getComputedStyle(document.getElementById('s-pick')).opacity))));
  assert.equal(op, '1', 'el fundido no vuelve a empezar al terminar la transición');
  await t.page.click('#s-pick .topnav button');
  await t.page.waitForSelector('#s-entrada:not([hidden])');
  await t.page.click('#door-goal');
  await t.page.locator('#s-pick .line-card', { hasText: 'Desarrollador de Software Jr.' }).click();
  await t.page.waitForSelector('#s-hoy:not([hidden])');
  await t.page.click('#tabbar [data-tab=mapa]');
  await t.page.waitForSelector('#s-mapa:not([hidden])');
  await openSheet(t.page);
  await t.page.click('#s-mapa .line-list [data-line=edar-dev-jr]');
  await t.page.waitForSelector('#s-linea:not([hidden])');
  await t.page.click('#s-linea .st-rows [data-station=git]');
  await t.page.waitForSelector('#s-estacion:not([hidden])');
  await t.page.click('#s-estacion .topnav button');
  await t.page.waitForSelector('#s-linea:not([hidden])');
  await t.page.click('#s-linea .topnav button');
  await t.page.waitForSelector('#s-mapa:not([hidden])');
  assert.deepEqual(await t.page.evaluate(() => window.__vt),
    ['forward', 'backward', 'forward', 'forward', 'forward', 'backward', 'backward'], 'puertas, «← Volver», Línea y Estación; las pestañas y elegir meta, sin transición');
  assert.deepEqual(t.errors, []);

  setStep('transiciones: una navegación pisada no deja otra pantalla visible');
  await t.page.evaluate(() => { openLinea('edar-dev-jr', false, 'mapa'); renderHoy(); });
  await t.page.waitForSelector('#s-hoy:not([hidden])');
  await t.page.waitForTimeout(600);
  assert.deepEqual(await t.page.evaluate(() => Array.from(document.querySelectorAll('.wrap > section')).filter((s) => !s.hidden).map((s) => s.id)), ['s-hoy'], 'solo Hoy visible');
  assert.equal(await t.page.getAttribute('#tabbar button[aria-current="page"]', 'data-tab'), 'hoy');
  assert.equal(await t.page.title(), 'Hoy · Mapa de áreas');
  assert.deepEqual(t.errors, []);
  await ctxT.close();

  setStep('movimiento reducido: la navegación con dirección no anima nada');
  const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const m = await openHome(ctxM);
  await m.page.click('#door-goal');
  await m.page.waitForSelector('#s-pick:not([hidden])');
  assert.equal(await m.page.evaluate(() => document.getAnimations().length), 0, 'sin animaciones al avanzar');
  await m.page.click('#s-pick .topnav button:has-text("← Volver")');
  await m.page.waitForSelector('#s-entrada:not([hidden])');
  assert.equal(await m.page.evaluate(() => document.getAnimations().length), 0, 'sin animaciones al volver');
  assert.deepEqual(m.errors, []);
  await ctxM.close();

  setStep('transiciones: sin la forma con objeto se cambia al instante');
  const ctxF = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctxF.addInitScript(() => {
    const orig = Document.prototype.startViewTransition;
    if (orig) Document.prototype.startViewTransition = function (arg) {
      if (typeof arg !== 'function') throw new TypeError('parameter 1 is not of type Function');
      return orig.call(this, arg);
    };
  });
  const f = await openHome(ctxF, { motion: true });
  await f.page.click('#door-goal');
  await f.page.waitForSelector('#s-pick:not([hidden])');
  assert.equal(await f.page.evaluate(() => document.activeElement === document.querySelector('#s-pick h1')), true);
  assert.deepEqual(f.errors, []);
  await ctxF.close();
}

// ---------- Informe PDF ----------
// pdfmake baja las fuentes por URL (XHR), que no funciona con file:// y page.route no intercepta file://. Por eso estos
// escenarios sirven el repositorio con un servidor http estático en 127.0.0.1 (puerto al azar).
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8' };
function staticServer(root) {
  const http = require('node:http');
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(root, rel);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, base: 'http://127.0.0.1:' + server.address().port })));
}

// Trayectoria de máximo texto: en cada pregunta, la opción con la lectura `c` más larga.
function keysLongestC() {
  return SETS[3].qs.map((q) => {
    let b = 0;
    q.opts.forEach((o, i) => { if ((o.c || '').length > (q.opts[b].c || '').length) b = i; });
    return String(b + 1);
  }).join('');
}
const quizFor = (keys) => JSON.stringify({ v: 3, t: 1762905600000, answers: keys.split('').map((k) => Number(k) - 1) });

// Llama a descargarInforme en la página con el resultado guardado y las fuentes globales; espera la descarga.
// -> { name, file, pages, text }
async function downloadInforme(page, dir, tag, nombre) {
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.evaluate((n) => descargarInforme({
      answers: JSON.parse(localStorage.getItem('mapa.quiz')).answers, state: JSON.parse(localStorage.getItem('mapa.v2')),
      nombre: n, hoy: '2026-12-05',
      fuentes: { AREAS, SETS, RASGOS, LINEAS, ESTACIONES, PERFILES, REFS, REFS_GENERALES }
    }), nombre)
  ]);
  const file = path.join(dir, 'informe-' + tag + '.pdf');
  await dl.saveAs(file);
  const { execFileSync } = require('node:child_process');
  const info = execFileSync('pdfinfo', [file], { encoding: 'utf8' });
  const pages = Number(/^Pages:\s+(\d+)/m.exec(info)[1]);
  // Parte usada de la última página: el renglón más bajo (sin el pie) sobre la altura útil (carta, márgenes de 71 pt).
  const bbox = execFileSync('pdftotext', ['-bbox', '-f', String(pages), '-l', String(pages), file, '-'], { encoding: 'utf8' });
  const bajos = Array.from(bbox.matchAll(/<word xMin="[\d.]+" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)"/g))
    .filter((m) => Number(m[1]) < 792 - 71).map((m) => Number(m[2]));
  return { name: dl.suggestedFilename(), file, bytes: fs.readFileSync(file), pages, usedLast: (Math.max(...bajos) - 71) / 650,
    text: execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' }) };
}
// descargarInforme con el resultado guardado, sin esperar la descarga. -> 'resuelta' | 'rechazada'
const intentoInforme = (page) => page.evaluate(() => descargarInforme({
  answers: JSON.parse(localStorage.getItem('mapa.quiz')).answers, state: null, nombre: '', hoy: '2026-12-05',
  fuentes: { AREAS, SETS, RASGOS, LINEAS, ESTACIONES, PERFILES, REFS, REFS_GENERALES }
}).then(() => 'resuelta', () => 'rechazada'));

// Lo que el bloque «Tu informe» debe decir para unas respuestas (calculado en Node).
function informeEsperado(keys) {
  const ans = keys.split('').map((k) => Number(k) - 1);
  const ranked = scoreAnswers(ans, 3), mine = traitScores(ans, 3), prof = areaTraitProfile(ranked[0].key, 3);
  return { lectura: informeReading(ranked, mine, prof, AREAS, RASGOS).join(' '), rasgos: mine.map((m) => RASGOS.find((r) => r.key === m.key).name + ': ' + m.pct + '%') };
}
// Contraste WCAG entre dos colores 'rgb(r, g, b)'.
function contraste(a, b) {
  const lum = (c) => {
    const v = c.match(/\d+(\.\d+)?/g).slice(0, 3).map((x) => { const n = Number(x) / 255; return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4); });
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const ESTADOS_INFORME = { prep: 'Preparando tu informe…', listo: 'Listo: revisa tus descargas', error: 'No se pudo preparar el informe. Revisa tu conexión e inténtalo otra vez' };
// Anota cada texto de #informe-estado y si el botón estaba desactivado en ese momento.
const vigilarEstado = (page) => page.evaluate(() => {
  window.__estados = [];
  const est = document.getElementById('informe-estado'), btn = document.getElementById('informe-descargar');
  new MutationObserver(() => window.__estados.push({ t: est.textContent, dis: btn.getAttribute('aria-disabled') === 'true' })).observe(est, { childList: true, characterData: true, subtree: true });
});

// El bloque «Tu informe» en la pantalla de resultado: forma, accesibilidad, temas, descarga desde el botón y errores.
async function informeBloque(browser, url, setStep) {
  setStep('informe: el bloque aparece al terminar el cuestionario');
  const keys = keysFor('bak');
  const exp = informeEsperado(keys);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const { page, errors } = await openHome(ctx, { url });
  await page.click('#door-quiz');
  await answerQuiz(page, keys);
  await page.waitForSelector('#s-result #informe');
  assert.equal(await page.textContent('#informe #informe-h'), 'Tu informe');
  assert.equal(await page.locator('#informe svg').count(), 0, 'las telarañas no van en el bloque');
  const figs = await page.evaluate(() => Array.from(document.querySelectorAll('#s-result details.result-more #informe-telas svg'), (s) => {
    const doc = new DOMParser().parseFromString(s.outerHTML, 'image/svg+xml');
    return { ok: doc.documentElement.nodeName === 'svg' && !doc.querySelector('parsererror'), role: s.getAttribute('role'), label: s.getAttribute('aria-label') || '',
      ejes: Array.from(s.querySelectorAll('text'), (t) => t.textContent) };
  }));
  assert.equal(figs.length, 2, 'dos telarañas en «Ver detalle»');
  figs.forEach((f) => { assert.ok(f.ok, 'SVG bien formado'); assert.equal(f.role, 'img'); assert.match(f.label, /%/, 'aria-label con cifras: ' + f.label); });
  assert.deepEqual(figs[0].ejes.map((t) => t.replace(/\s+/g, '')), Object.keys(AREAS).map((k) => AREAS[k].corto.replace(/\s+/g, '')), 'ejes con los nombres cortos de las áreas');
  assert.ok(Object.keys(AREAS).every((k) => figs[0].label.includes(AREAS[k].name)), 'el aria-label lleva los nombres completos');
  assert.deepEqual(figs[1].ejes.map((t) => t.replace(/\s+/g, '')), RASGOS.map((r) => r.name.replace(/\s+/g, '')), 'ejes con los nombres de los rasgos');
  assert.equal(await page.textContent('#more-figs-h'), 'Tus telarañas');
  assert.ok(await page.evaluate(() => { const t = document.getElementById('informe-telas'); return !!(t.compareDocumentPosition(document.getElementById('more-bars-h')) & Node.DOCUMENT_POSITION_FOLLOWING); }), 'las telarañas van antes de las barras');
  assert.equal(await page.textContent('#informe-lectura'), exp.lectura, 'la lectura es informeReading');
  assert.deepEqual(await textsOf(page, '#informe ul.sr-only#informe-rasgos li'), exp.rasgos, 'los seis rasgos con su porcentaje');
  const forma = await page.evaluate(() => {
    const inp = document.getElementById('informe-nombre'), lab = document.querySelector('label[for=informe-nombre]');
    const btn = document.getElementById('informe-descargar'), est = document.getElementById('informe-estado');
    return { lab: lab && lab.textContent, max: inp.getAttribute('maxlength'), ac: inp.getAttribute('autocomplete'), labels: inp.labels.length,
      btn: btn.textContent, btnH: btn.getBoundingClientRect().height, live: est.getAttribute('aria-live'),
      fine: Array.from(document.querySelectorAll('#informe p.fine'), (p) => p.textContent) };
  });
  assert.deepEqual({ lab: forma.lab, max: forma.max, ac: forma.ac, labels: forma.labels, btn: forma.btn, live: forma.live },
    { lab: 'Tu nombre (opcional)', max: '60', ac: 'name', labels: 1, btn: 'Descargar PDF', live: 'polite' });
  assert.ok(forma.btnH >= 44, 'el botón mide ' + forma.btnH + ' px');
  assert.ok(forma.fine.includes('4 a 6 páginas · para guardarlo o llevarlo a tu tutor'));
  const shape = await page.evaluate(resultShape);
  assert.ok(shape.height <= 1750, 'el resultado con el informe mide ' + shape.height + ' px a 390');
  assert.deepEqual(shape.small, []);
  assert.deepEqual(shape.jumps, []);
  console.log('  informe: resultado a 390 px = ' + shape.height + ' px');

  setStep('informe: descargar desde el botón con nombre');
  await page.fill('#informe-nombre', '  Ana  ');
  await vigilarEstado(page);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#informe-descargar')]);
  assert.match(dl.suggestedFilename(), /^informe-mapa-de-areas-\d{4}-\d{2}-\d{2}\.pdf$/);
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'informe-ui-'));
  const file = path.join(dir, 'ui.pdf');
  await dl.saveAs(file);
  const texto = require('node:child_process').execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
  assert.match(texto, /Preparado para Ana\s*\n/, 'el nombre recortado va en la portada');
  await page.waitForFunction((t) => document.getElementById('informe-estado').textContent === t, ESTADOS_INFORME.listo);
  const estados = await page.evaluate(() => window.__estados);
  assert.ok(estados.some((e) => e.t === ESTADOS_INFORME.prep && e.dis), 'pasa por «Preparando…» con el botón desactivado: ' + JSON.stringify(estados));
  assert.equal(await page.getAttribute('#informe-descargar', 'aria-disabled'), null, 'al terminar, el botón vuelve a funcionar');
  const guardado = await page.evaluate(() => Object.keys(localStorage).filter((k) => /Ana/.test(localStorage.getItem(k)) || /Ana/.test(k)));
  assert.deepEqual(guardado, [], 'el nombre no se guarda en localStorage');

  setStep('informe: con el teclado, el foco se queda en el botón');
  await vigilarEstado(page);
  await page.focus('#informe-descargar');
  await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.keyboard.press('Enter')]);
  await page.waitForFunction((t) => window.__estados.some((e) => e.t === t), ESTADOS_INFORME.listo, { timeout: 30000 });
  assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'informe-descargar', 'el foco no se pierde');

  setStep('informe: doble clic rápido da una sola descarga');
  let bajadas = 0;
  page.on('download', () => { bajadas++; });
  await vigilarEstado(page);
  await page.dblclick('#informe-descargar');
  await page.waitForFunction((t) => window.__estados.some((e) => e.t === t), ESTADOS_INFORME.listo, { timeout: 30000 });
  await page.waitForTimeout(300); // por si un segundo clic hubiera pedido otra descarga
  assert.equal(bajadas, 1, 'un doble clic descarga una vez');
  assert.deepEqual(errors, []);
  await ctx.close();

  setStep('informe: con pdfmake bloqueado, el botón avisa y se puede reintentar');
  const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const b = await openHome(ctxB, { url, quiz: quizFor(keys) });
  await b.page.waitForSelector('#s-result #informe');
  await b.page.route(/vendor\/pdfmake/, (r) => r.abort());
  await b.page.click('#informe-descargar');
  await b.page.waitForFunction((t) => document.getElementById('informe-estado').textContent === t, ESTADOS_INFORME.error);
  assert.equal(await b.page.getAttribute('#informe-descargar', 'aria-disabled'), null, 'el botón se puede reintentar');
  assert.equal(await b.page.textContent('#s-result h1'), AREAS.bak.name, 'el resultado sigue ahí');
  assert.equal(await b.page.locator('#s-result details.result-more').count(), 1);
  assert.deepEqual(b.errors, []);
  await ctxB.close();

  setStep('informe: Descubre con un resultado guardado muestra el bloque');
  const ctxD = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const d = await openHome(ctxD, { url, quiz: quizFor(keys), local: JSON.stringify(progressState()) });
  await d.page.waitForSelector('#s-hoy:not([hidden])');
  await d.page.click('#tabbar [data-tab=descubre]');
  await d.page.waitForSelector('#s-result:not([hidden]) #informe');
  assert.equal(await d.page.textContent('#informe-lectura'), exp.lectura);
  assert.deepEqual(d.errors, []);
  await ctxD.close();

  for (const width of [320, 360, 390]) for (const cs of ['light', 'dark']) {
    setStep('informe: el bloque a ' + width + ' px, tema ' + cs);
    const c = await browser.newContext({ viewport: { width, height: 800 }, colorScheme: cs, deviceScaleFactor: 1 });
    const v = await openHome(c, { url, quiz: quizFor(keys) });
    await v.page.waitForSelector('#s-result #informe');
    assert.ok(await v.page.evaluate(noHScroll), 'sin scroll horizontal a ' + width);
    if (SHOTS) await v.page.locator('#s-result #informe').screenshot({ path: path.join(SHOTS, 'informe-' + width + '-' + cs + '.png'), animations: 'disabled' });
    const borde = await v.page.evaluate(() => [getComputedStyle(document.getElementById('informe-nombre')).borderTopColor, getComputedStyle(document.body).backgroundColor]);
    assert.ok(contraste(borde[0], borde[1]) >= 3, 'el borde del nombre contrasta ' + contraste(borde[0], borde[1]).toFixed(2) + ':1 (' + cs + ')');
    await v.page.click('#s-result details.result-more > summary');
    await v.page.waitForFunction(() => document.getElementById('informe-telas').getBoundingClientRect().height > 100);
    assert.ok(await v.page.evaluate(noHScroll), 'sin scroll horizontal con el detalle abierto a ' + width);
    const m = await v.page.evaluate(() => {
      const svgs = Array.from(document.querySelectorAll('#informe-telas svg'));
      const r = svgs.map((x) => x.getBoundingClientRect());
      const textos = svgs.map((x, i) => {
        const esc = r[i].width / x.viewBox.baseVal.width;
        return Array.from(x.querySelectorAll('text'), (t) => {
          const b = t.getBoundingClientRect();
          return { t: t.textContent, px: Number(t.getAttribute('font-size')) * esc, dentro: b.left >= r[i].left - 0.5 && b.right <= r[i].right + 0.5 && b.top >= r[i].top - 0.5 && b.bottom <= r[i].bottom + 0.5 };
        });
      });
      const tu = svgs[1].querySelector('polygon');
      const diam = svgs.map((x, i) => 2 * x.querySelector('circle:last-of-type').r.baseVal.value * r[i].width / x.viewBox.baseVal.width);
      const solapes = [];
      svgs.forEach((x) => {
        const bs = Array.from(x.querySelectorAll('text'), (t) => ({ t: t.textContent, b: t.getBoundingClientRect() }));
        for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
          const a = bs[i].b, c = bs[j].b;
          if (a.left < c.right && c.left < a.right && a.top < c.bottom && c.top < a.bottom) solapes.push(bs[i].t + ' / ' + bs[j].t);
        }
      });
      return { top2: r[1].top, bottom1: r[0].bottom, textos, solapes, diam, stroke: getComputedStyle(tu).stroke, bg: getComputedStyle(document.body).backgroundColor };
    });
    assert.ok(m.top2 > m.bottom1, 'a ' + width + ' px las telarañas se apilan');
    assert.deepEqual(m.solapes, [], 'etiquetas encimadas a ' + width);
    m.textos.flat().forEach((t) => {
      assert.ok(t.px >= 11.95, '«' + t.t + '» mide ' + t.px.toFixed(1) + ' px a ' + width);
      assert.ok(t.dentro, '«' + t.t + '» se sale del lienzo a ' + width);
    });
    assert.notEqual(m.stroke, m.bg, 'el trazo de «tú» se distingue del fondo (' + cs + ')');
    assert.notEqual(m.stroke, 'none');
    if (SHOTS) { // el lienzo sale un poco del relleno de .more-body: se captura todo el ancho, sin la barra inferior
      await v.page.addStyleTag({ content: '#tabbar { visibility: hidden; }' });
      const bb = await v.page.evaluate(() => { const r = document.getElementById('informe-telas').getBoundingClientRect(); return { y: r.top + scrollY, h: r.height }; });
      await v.page.screenshot({ path: path.join(SHOTS, 'telas-' + width + '-' + cs + '.png'), fullPage: true, clip: { x: 0, y: bb.y - 8, width, height: bb.h + 16 }, animations: 'disabled' });
    }
    if (cs === 'light') console.log('  telarañas a ' + width + ' px: etiquetas de ' + Math.min(...m.textos.flat().map((t) => t.px)).toFixed(1) + ' px o más; diámetros ' + m.diam.map((d) => Math.round(d)).join(' y ') + ' px');
    assert.deepEqual(v.errors, []);
    await c.close();
  }
}

async function informeScenarios(browser, setStep) {
  const os = require('node:os');
  const dir = process.env.INFORME_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'informe-'));
  fs.mkdirSync(dir, { recursive: true });
  const { server, base } = await staticServer(path.resolve(__dirname, '..'));
  const url = base + '/index.html';
  try {
    setStep('informe: lo que se baja bajo demanda pesa 2 MB o menos');
    const vendor = path.resolve(__dirname, '../vendor');
    const pesos = ['pdfmake/pdfmake.min.js'].concat(fs.readdirSync(path.join(vendor, 'fonts')).filter((f) => f.endsWith('.ttf')).map((f) => 'fonts/' + f))
      .map((f) => fs.statSync(path.join(vendor, f)).size);
    assert.equal(pesos.length, 5, 'pdfmake y cuatro fuentes');
    const total = pesos.reduce((a, b) => a + b, 0);
    assert.ok(total <= 2097152, 'pdfmake + fuentes: ' + total + ' bytes');
    console.log('  informe: pdfmake + fuentes = ' + total + ' bytes');

    setStep('informe: la primera carga no pide vendor/');
    const ctx0 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pedidas = [];
    ctx0.on('request', (r) => pedidas.push(r.url())); // antes de abrir la página: cuenta también la carga inicial
    const first = await openHome(ctx0, { url });
    await first.page.click('#door-quiz');
    await answerQuiz(first.page, '11111111');
    assert.deepEqual(pedidas.filter((u) => u.includes('/vendor/')), [], 'nada de vendor/ antes de pedir el informe');
    assert.deepEqual(first.errors, []);
    await ctx0.close();

    const trayectorias = [['bak', keysFor('bak'), 'Ana Pérez'], ['inv', keysFor('inv'), 'Ana Pérez'], ['con', keysFor('con'), ''],
      ['max-c', keysLongestC(), 'María José Núñez de la Peña'], ['peor-hueco', '22423153', '']];
    for (const [tag, keys, nombre] of trayectorias) {
      setStep('informe: descargar el informe (' + tag + ', ' + keys + ')');
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
      const { page, errors } = await openHome(ctx, { url, quiz: quizFor(keys) });
      await page.waitForSelector('#s-result:not([hidden])');
      const r = await downloadInforme(page, dir, tag, nombre);
      assert.equal(r.bytes.subarray(0, 4).toString('latin1'), '%PDF', 'es un PDF');
      assert.equal(r.name, 'informe-mapa-de-areas-2026-12-05.pdf');
      assert.match(r.text, /Informe de orientación/);
      if (nombre) assert.match(r.text, new RegExp(nombre));
      console.log('  informe ' + tag + ': ' + r.pages + ' páginas, última usada al ' + Math.round(r.usedLast * 100) + '%, ' + r.bytes.length + ' bytes');
      assert.ok(r.pages >= 4 && r.pages <= 6, tag + ': ' + r.pages + ' páginas');
      // Holgura para las referencias (unos 8 a 15 renglones más): 5 páginas, o 6 con al menos un tercio libre en la última.
      assert.ok(r.pages <= 5 || r.usedLast <= 2 / 3, tag + ': la última página está usada al ' + Math.round(r.usedLast * 100) + '%');
      assert.equal(await page.locator('script[src*="vendor/pdfmake"]').count(), 1, 'un solo script de pdfmake');
      assert.deepEqual(errors, []);
      await ctx.close();
    }

    await informeBloque(browser, url, setStep);

    setStep('informe: pdfmake bloqueado y un segundo intento');
    const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
    const b = await openHome(ctxB, { url, quiz: quizFor(keysFor('bak')) });
    await b.page.waitForSelector('#s-result:not([hidden])');
    const bloqueo = (r) => r.abort();
    await b.page.route(/vendor\/pdfmake/, bloqueo);
    const fallo = await b.page.evaluate(() => descargarInforme({
      answers: JSON.parse(localStorage.getItem('mapa.quiz')).answers, state: null, nombre: '', hoy: '2026-12-05',
      fuentes: { AREAS, SETS, RASGOS, LINEAS, ESTACIONES, PERFILES, REFS, REFS_GENERALES }
    }).then(() => 'resuelta', () => 'rechazada'));
    assert.equal(fallo, 'rechazada', 'sin pdfmake, descargarInforme se rechaza');
    await b.page.unroute(/vendor\/pdfmake/, bloqueo);
    const otra = await downloadInforme(b.page, dir, 'reintento', '');
    assert.equal(otra.bytes.subarray(0, 4).toString('latin1'), '%PDF', 'el segundo intento descarga');
    assert.equal(await b.page.locator('script[src*="vendor/pdfmake"]').count(), 1, 'el script fallido no se queda en el DOM');
    assert.deepEqual(b.errors, []);
    await ctxB.close();

    setStep('informe: fuentes bloqueadas y un segundo intento');
    const ctxF = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
    const f = await openHome(ctxF, { url, quiz: quizFor(keysFor('bak')) });
    await f.page.waitForSelector('#s-result:not([hidden])');
    const sinFuentes = (r) => r.abort();
    await f.page.route(/vendor\/fonts/, sinFuentes);
    assert.equal(await intentoInforme(f.page), 'rechazada', 'sin fuentes, descargarInforme se rechaza');
    await f.page.unroute(/vendor\/fonts/, sinFuentes);
    const conFuentes = await downloadInforme(f.page, dir, 'reintento-fuentes', '');
    assert.equal(conFuentes.bytes.subarray(0, 4).toString('latin1'), '%PDF', 'el segundo intento descarga');
    assert.equal(await f.page.locator('script[src*="vendor/pdfmake"]').count(), 1, 'pdfmake no se vuelve a inyectar');
    assert.deepEqual(f.errors, []);
    await ctxF.close();

    setStep('informe: si pdfmake nunca termina, descargarInforme se rechaza al vencer la espera');
    const ctxT = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const t = await openHome(ctxT, { url, quiz: quizFor(keysFor('bak')) });
    await t.page.waitForSelector('#s-result:not([hidden])');
    await t.page.evaluate(() => cargarPdfmake().then((pm) => {
      descargarInforme.esperaMs = 300;
      pm.createPdf = () => ({ download() {} }); // nunca llama de vuelta
    }));
    assert.equal(await intentoInforme(t.page), 'rechazada', 'se rechaza por tiempo');

    setStep('informe: si el script de pdfmake se cuelga (sin load ni error), descargarInforme se rechaza y se puede reintentar');
    const ctxH = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
    const h = await openHome(ctxH, { url, quiz: quizFor(keysFor('bak')) });
    await h.page.waitForSelector('#s-result:not([hidden])');
    const colgado = () => {}; // nunca responde
    await h.page.route(/vendor\/pdfmake/, colgado);
    await h.page.evaluate(() => { cargarPdfmake.esperaMs = 500; });
    assert.equal(await intentoInforme(h.page), 'rechazada', 'la carga colgada termina en rechazo');
    assert.equal(await h.page.locator('script[src*="vendor/pdfmake"]').count(), 0, 'el script colgado se quita');
    await h.page.unroute(/vendor\/pdfmake/, colgado);
    await h.page.evaluate(() => { cargarPdfmake.esperaMs = 60000; });
    const tras = await downloadInforme(h.page, dir, 'tras-colgado', '');
    assert.equal(tras.bytes.subarray(0, 4).toString('latin1'), '%PDF', 'el reintento descarga');
    assert.deepEqual(h.errors, []);
    await ctxH.close();

    setStep('informe: un rechazo ajeno a pdfmake no hace fallar la descarga');
    await t.page.evaluate(() => {
      window.pdfMake.createPdf = () => ({ download(nombre, cb) { Promise.reject(new Error('otra cosa')); setTimeout(cb, 100); } });
    });
    assert.equal(await intentoInforme(t.page), 'resuelta', 'el rechazo de otra parte de la página no cuenta');
    await ctxT.close();

    setStep('informe: dos llamadas seguidas inyectan un solo script');
    const ctxD = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const d = await openHome(ctxD, { url });
    await d.page.route(/vendor\/pdfmake/, async (r) => { await new Promise((ok) => setTimeout(ok, 500)); await r.continue(); });
    const dos = await d.page.evaluate(() => {
      const a = cargarPdfmake(), c = cargarPdfmake();
      const n = document.querySelectorAll('script[src*="vendor/pdfmake"]').length;
      return Promise.all([a, c]).then((x) => ({ n, mismo: x[0] === x[1], fonts: Object.keys(x[0].fonts || {}),
        despues: document.querySelectorAll('script[src*="vendor/pdfmake"]').length }));
    });
    assert.deepEqual(dos, { n: 1, mismo: true, fonts: ['SourceSerif'], despues: 1 });
    assert.deepEqual(d.errors, []);
    await ctxD.close();
  } finally {
    server.close();
  }
}

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  let step = '';
  try {
    if (process.env.E2E_ONLY === 'cdn') { await cdnScenarios(browser, (t) => { step = t; }); console.log('e2e (solo cdn): OK'); return; }
    if (process.env.E2E_ONLY === 'shared') { await sharedStateScenarios(browser, (t) => { step = t; }); console.log('e2e (solo shared): OK'); return; }
    if (process.env.E2E_ONLY === 'entrada') { await entradaScenarios(browser, (t) => { step = t; }); console.log('e2e (solo entrada): OK'); return; }
    if (process.env.E2E_ONLY === 'anden') { await andenScenarios(browser, (t) => { step = t; }); console.log('e2e (solo anden): OK'); return; }
    if (process.env.E2E_ONLY === 'mapa') { await mapaScenarios(browser, (t) => { step = t; }); console.log('e2e (solo mapa): OK'); return; }
    if (process.env.E2E_ONLY === 'mapa3d') { await mapa3dScenarios(browser, (t) => { step = t; }); console.log('e2e (solo mapa 3D): OK'); return; }
    if (process.env.E2E_ONLY === 'informe') { await informeScenarios(browser, (t) => { step = t; }); console.log('e2e (solo informe): OK'); return; }
    if (process.env.E2E_ONLY === 'descubre') { await descubreScenarios(browser, (t) => { step = t; }); console.log('e2e (solo descubre): OK'); return; }
    if (process.env.E2E_ONLY === 'visual') {
      for (const vp of [{ width: 360, height: 780 }, { width: 390, height: 844 }, { width: 1280, height: 900 }]) for (const cs of ['light', 'dark']) { step = 'revisión visual ' + vp.width + ' px, tema ' + cs; await visualPass(browser, vp, cs); }
      for (const vp of MAPA_VIEWPORTS) for (const cs of ['light', 'dark']) { step = 'revisión visual del Mapa ' + vp.width + '×' + vp.height + ', tema ' + cs; await mapaVisual(browser, vp, cs); }
      console.log('e2e (solo visual): OK'); return;
    }
    step = 'primera visita sin cuenta: entrada y elegir meta';
    const { page, errors } = await openHome(context, { clock: '2026-11-10T10:00:00' });
    await page.waitForSelector('#s-entrada:not([hidden])');
    assert.equal(await page.isVisible('#tabbar'), false, 'sin barra inferior en la entrada');
    const firstFocus = await page.evaluate(() => {
      const h = document.querySelector('#s-entrada h1');
      const cs = getComputedStyle(h);
      return { onHeading: document.activeElement === h, style: cs.outlineStyle, width: cs.outlineWidth };
    });
    assert.equal(firstFocus.onHeading, false, 'al cargar no se toma el foco');
    // outline-width inicial es «medium» (3px) aunque no haya aro; lo que cuenta es que el estilo sea none.
    assert.ok(firstFocus.style === 'none' || firstFocus.width === '0px', 'sin aro de foco en el título al cargar');
    await page.click('#door-goal');
    await page.waitForSelector('#s-pick:not([hidden])');
    assert.equal(await page.locator('#s-pick .line-card').count(), 12);
    assert.match(await page.locator('#s-pick .line-card').first().textContent(), /Para empezar/);
    const levels = await page.locator('#s-pick .line-card').evaluateAll((cs) => cs.map((c) => /Para empezar/.test(c.textContent)));
    assert.deepEqual(levels, [true, true, true, true, true, true, true, true, false, false, false, false], 'primero las de «Para empezar»');
    // texto exacto: «L1» no debe contar también «L10», «L11» y «L12»
    for (let n = 1; n <= 12; n++) assert.equal(await page.locator('#s-pick .line-card .lbadge', { hasText: new RegExp('^L' + n + '$') }).count(), 1, 'insignia L' + n);
    // la meta a 4 o 5 años va en «Para más adelante»
    assert.match(await page.locator('#s-pick .pick-group').nth(1).textContent(), /Para más adelante[^]*L12[^]*Meta a 4 o 5 años/);
    assert.equal(await page.isVisible('#tabbar'), false, 'sin barra inferior al elegir meta');
    await page.locator('#s-pick .line-card', { hasText: 'Desarrollador de Software Jr.' }).click();
    await page.waitForSelector('#s-hoy:not([hidden])');
    await page.waitForFunction(() => document.activeElement === document.querySelector('#s-hoy h1'));
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#s-hoy h1')).outlineStyle), 'none', 'el título enfocado no dibuja aro');
    assert.match(await page.textContent('#s-hoy'), /0%/);
    assert.match(await page.textContent('#s-hoy'), /te faltan 5 estaciones/);
    assert.match(await page.textContent('#s-hoy .board-text'), /5 min · 5 pasos nuevos de Git y más/);
    assert.equal(await page.isVisible('#tabbar'), true);
    assert.equal(await page.getAttribute('#tabbar [data-tab=hoy]', 'aria-current'), 'page');
    assert.equal(await page.locator('#s-hoy .week li').count(), 7);
    assert.equal((await localState(page)).goal, 'edar-dev-jr');

    step = 'la meta sobrevive a la recarga';
    await page.reload();
    await page.waitForSelector('#s-hoy:not([hidden])');
    assert.match(await page.textContent('#s-hoy'), /Desarrollador de Software Jr\./);

    step = 'la sesión y el mapa se alcanzan';
    await page.click('#s-hoy .session-cta');
    await page.waitForSelector('#s-sesion:not([hidden])');
    assert.equal(await page.isVisible('#tabbar'), false, 'sin barra inferior en la sesión');
    await page.click('#s-sesion button:has-text("Salir")');
    await page.waitForSelector('#s-hoy:not([hidden])');
    assert.deepEqual((await localState(page)).items, {}, 'salir sin responder no guarda nada');
    await page.click('#tabbar [data-tab=mapa]');
    await page.waitForSelector('#s-mapa:not([hidden])');
    assert.equal(await page.getAttribute('#tabbar [data-tab=mapa]', 'aria-current'), 'page');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-tab')), 'mapa', 'el foco se queda en la pestaña');
    assert.equal(await page.getAttribute('#tabbar [data-tab=hoy]', 'aria-current'), null);

    step = 'mapa: 12 líneas, 38 estaciones';
    await mapaScenarios(browser, (t) => { step = t; });
    await mapa3dScenarios(browser, (t) => { step = t; });

    step = 'Yo: cuenta opcional, cambiar meta, cuestionario';
    await page.click('#tabbar [data-tab=yo]');
    await page.waitForSelector('#s-yo:not([hidden])');
    assert.match(await page.textContent('#s-yo'), /Nivel 1/);
    assert.match(await page.textContent('#s-yo'), /Guarda tu progreso en la nube/);
    assert.match(await page.textContent('#s-yo'), /Sin cuenta, nada sale de tu dispositivo/);
    assert.equal(await page.locator('#s-yo button:has-text("Mis respuestas")').count(), 0, 'Mis respuestas solo con sesión');
    assert.equal(await page.locator('#s-yo button:has-text("Vista docente")').count(), 0);
    await page.click('#s-yo button:has-text("Cambiar de meta")');
    await page.waitForSelector('#s-pick:not([hidden])');
    await page.click('#s-pick button:has-text("Volver")');
    await page.waitForSelector('#s-yo:not([hidden])');
    assert.doesNotMatch(await page.textContent('#s-yo'), /¿Qué área va contigo\?/);
    await page.click('#tabbar [data-tab=descubre]');
    await page.waitForSelector('#s-descubre:not([hidden])');
    assert.equal(await page.locator('#s-descubre #login, #s-descubre #home').count(), 0);
    assert.equal(await page.getAttribute('#tabbar [data-tab=descubre]', 'aria-current'), 'page');
    await page.click('#s-descubre #descubre-start');
    await page.waitForSelector('#s-quiz:not([hidden])');
    assert.equal(await page.isVisible('#tabbar'), false, 'sin barra inferior en el cuestionario');
    await page.click('#back');
    await page.waitForSelector('#s-descubre:not([hidden])');
    await page.click('#tabbar [data-tab=yo]');
    await page.waitForSelector('#s-yo:not([hidden])');
    assert.deepEqual(errors, [], 'errores de JS en la primera visita');

    step = 'sesión completa con teclado';
    await page.click('#tabbar [data-tab=hoy]');
    await page.waitForSelector('#s-hoy:not([hidden])');
    const oks = await page.evaluate(() => ['git.0', 'git.1', 'git.2', 'git.3'].map((id) => getQuestion(ESTACIONES, id).ok));
    await page.click('#s-hoy .session-cta');
    await page.waitForSelector('#s-sesion .ses-card.idea');
    assert.equal(await page.isVisible('#tabbar'), false);
    for (let i = 0; i < 4; i++) {
      await page.waitForSelector('#s-sesion .ses-card.idea');
      assert.match(await page.textContent('#s-sesion .ses-tag'), /Nuevo · Git/);
      assert.match(await page.textContent('#s-sesion .ses-count'), new RegExp((i + 1) + ' de 5'));
      assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('#s-sesion .ses-card h2')), true, 'foco en el título de la tarjeta');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#s-sesion .ses-card.question[data-item="git.' + i + '"]');
      assert.equal(await page.locator('#s-sesion button.opt').count(), 4);
      assert.equal(await page.getAttribute('#s-sesion .fb', 'aria-live'), 'polite');
      await page.keyboard.press(String(oks[i] + 1));
      await page.waitForSelector('#s-sesion .fb:not(:empty)');
      const fb = await page.textContent('#s-sesion .fb');
      assert.match(fb, /Correcto/);
      assert.match(fb, /\+10 XP/);
      assert.match(fb, /Vuelve a salir mañana/);
      assert.equal(await page.locator('#s-sesion .opt.right').count(), 1);
      assert.equal(await page.getAttribute('#s-sesion .opt.right', 'aria-pressed'), 'true');
      assert.equal((await localState(page)).items['git.' + i].b, 1, 'la respuesta se guarda al momento');
      if (i === 0) {
        step = 'las teclas no cambian una respuesta dada';
        await page.keyboard.press(String(((oks[0] + 1) % 4) + 1));
        await page.keyboard.press(String(oks[0] + 1));
        assert.equal(await page.locator('#s-sesion .opt.wrong').count(), 0);
        assert.equal(await page.locator('#s-sesion .opt[aria-pressed="true"]').count(), 1);
        assert.match(await page.textContent('#s-sesion .fb'), /Correcto/);
        assert.equal((await localState(page)).days['2026-11-10'].xp, 10, 'el XP del día no cambia');
        assert.equal(await page.getAttribute('#s-sesion .opt.right', 'aria-disabled'), 'true');
        step = 'sesión completa con teclado';
      }
      assert.match(await page.textContent('#s-sesion .ses-next'), /Siguiente/);
      if (i === 1) {
        step = 'un doble clic no se salta tarjetas';
        await page.dblclick('#s-sesion .ses-next');
        await page.waitForSelector('#s-sesion .ses-card.idea[data-item="git.2"]');
        const dbl = () => page.evaluate(() => document.querySelector('#s-sesion .ses-next').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })));
        await dbl(); // segundo clic de un doble clic sobre «Entendido»: no pasa a la pregunta
        assert.equal(await page.locator('#s-sesion .ses-card.idea[data-item="git.2"]').count(), 1);
        await page.keyboard.press('Enter');
        await page.waitForSelector('#s-sesion .ses-card.question[data-item="git.2"]');
        await page.keyboard.press(String(oks[2] + 1));
        await page.waitForSelector('#s-sesion .fb:not(:empty)');
        await dbl(); // ni sobre «Siguiente»
        assert.equal(await page.locator('#s-sesion .ses-card.question[data-item="git.2"]').count(), 1);
        await page.keyboard.press('Enter');
        i++;
        step = 'sesión completa con teclado';
        continue;
      }
      await page.keyboard.press('Enter');
    }
    // 5.ª tarjeta (datos.0): mal
    await page.waitForSelector('#s-sesion .ses-card.idea');
    assert.match(await page.textContent('#s-sesion .ses-tag'), /Nuevo · Datos/);
    const bad5 = await answerCard(page, false);
    assert.equal(bad5.item, 'datos.0');
    assert.match(bad5.fb, /Casi/);
    assert.doesNotMatch(bad5.fb, /Incorrecto/);
    assert.match(bad5.fb, /\+2 XP/);
    assert.match(bad5.fb, /Vuelve mañana y una vez más al final de esta sesión/);
    assert.equal(await page.locator('#s-sesion .opt.wrong').count(), 1);
    assert.equal(await page.locator('#s-sesion .opt.right').count(), 1);
    assert.match(await page.textContent('#s-sesion .ses-count'), /5 de 6/);
    await nextCard(page);
    // Tarjeta 6: la repetición de datos.0, sin idea
    await page.waitForSelector('#s-sesion .ses-card.question');
    assert.match(await page.textContent('#s-sesion .ses-count'), /6 de 6/);
    const rep = await answerCard(page, true);
    assert.equal(rep.item, 'datos.0');
    assert.match(rep.fb, /Correcto/);
    assert.match(rep.fb, /Vuelve mañana/);
    assert.doesNotMatch(rep.fb, /al final/);
    assert.equal((await localState(page)).items['datos.0'].b, 1, 'la repetición no mueve la caja');
    assert.match(await page.textContent('#s-sesion .ses-next'), /Terminar/);
    await nextCard(page);
    await page.waitForSelector('.session-end');
    const end1 = await page.textContent('.session-end');
    assert.match(end1, /\+72 XP/); // 4×10 + 2 + 10 + 20
    assert.match(end1, /Racha · 1 día/);
    assert.match(end1, /% listo \+5/); // el error de datos.0 no suma peso
    assert.match(end1, /Mañana tienes 5 repasos/);
    assert.doesNotMatch(end1, /Estación vista/);
    assert.equal(await page.locator('.session-end button:has-text("Listo")').count(), 1);
    const st1 = await localState(page);
    assert.deepEqual(st1.days['2026-11-10'], { xp: 72, done: true });

    step = 'salir a media sesión conserva lo respondido';
    await page.click('.session-end button:has-text("Otra sesión")');
    const one = await answerCard(page, true);
    assert.equal(one.item, 'datos.1');
    await page.click('#s-sesion button:has-text("Salir")');
    await page.waitForSelector('#s-hoy:not([hidden])');
    await page.reload();
    await page.waitForSelector('#s-hoy:not([hidden])');
    const st2 = await localState(page);
    assert.equal(st2.items['datos.1'].b, 1);
    assert.equal(st2.days['2026-11-10'].xp, 82);

    step = 'al día siguiente hay repasos y la racha sube';
    await page.clock.setFixedTime(new Date('2026-11-11T10:00:00'));
    await page.reload();
    await page.waitForSelector('#s-hoy:not([hidden])');
    assert.match(await page.textContent('#s-hoy .board-text'), /repaso/);
    await page.click('#s-hoy .session-cta');
    await page.waitForSelector('#s-sesion .ses-card.question');
    const day2 = await finishAllRight(page);
    assert.equal(day2[0].item, 'datos.0');
    assert.match(day2[0].tag, /Repaso · Datos/);
    assert.match(day2[0].fb, /Vuelve a salir en 3 días/);
    await page.waitForSelector('.session-end');
    assert.match(await page.textContent('.session-end'), /Racha · 2 días/);
    await page.click('.session-end button:has-text("Listo")');
    await page.waitForSelector('#s-hoy:not([hidden])');
    assert.match(await page.textContent('#s-hoy .chip'), /Racha · 2 días/);
    assert.deepEqual(errors, [], 'errores de JS en las sesiones');

    step = 'no se empieza una sesión durante el borrado';
    const blocked = await page.evaluate(() => { deleting = true; try { startSession(); return currentScreen; } finally { deleting = false; } });
    assert.equal(blocked, 'hoy');
    await page.waitForFunction(() => /Espera a que termine el borrado/.test(document.getElementById('notices').textContent));

    step = 'el cierre cuenta solo lo ganado en la sesión aunque llegue progreso de la nube';
    // La nube trae un día viejo con 500 XP y APIs ya estudiada; la sincronización lenta llega a media sesión.
    const cloud = { v: 2, goal: 'edar-dev-jr', goalT: 1, items: {}, days: { '2026-11-01': { xp: 500, done: true } } };
    for (let n = 0; n < 6; n++) cloud.items['apis.' + n] = { b: 5, due: '2026-12-30', t: 5 };
    const ctxK = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const kc = await openHome(ctxK, { clock: '2026-11-10T10:00:00', session: true, slowSync: 600,
      seed: { mapa_progreso: [{ user_id: 'u1', email: 'alumno@test.mx', state: cloud }] },
      local: JSON.stringify({ v: 2, goal: 'edar-dev-jr', goalT: 1, items: {}, days: {} }) });
    await kc.page.click('#s-hoy .session-cta');
    await answerCard(kc.page, true);
    await kc.page.waitForFunction((k) => /apis\.0/.test(localStorage.getItem(k) || ''), KEY, { timeout: 10000 });
    await nextCard(kc.page);
    await finishAllRight(kc.page);
    const endK = await kc.page.textContent('.session-end');
    assert.match(endK, /\+70 XP/); // 5 × 10 + 20
    assert.match(endK, /% listo \+7/);
    assert.doesNotMatch(endK, /Estación vista/);
    assert.deepEqual(kc.errors, []);
    await ctxK.close();

    step = 'medianoche a media sesión';
    // Todos los pasos de L1 ya vistos: la sesión trae las preguntas extra (Reto) de Git, Datos y SQL.
    const night = { v: 2, goal: 'edar-dev-jr', goalT: 1, items: {}, days: {} };
    ['git', 'datos', 'sql', 'apis', 'pruebas-auto'].forEach((s) => { for (let n = 0; n < 4; n++) night.items[s + '.' + n] = { b: 2, due: '2026-11-20', t: 1 }; });
    const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mn = await openHome(ctxM, { clock: '2026-11-12T23:58:00', local: JSON.stringify(night) });
    await mn.page.click('#s-hoy .session-cta');
    const r1 = await answerCard(mn.page, true);
    assert.equal(r1.item, 'git.4');
    assert.match(r1.tag, /Reto · Git/);
    await nextCard(mn.page);
    await answerCard(mn.page, true);
    await nextCard(mn.page);
    await mn.page.clock.setFixedTime(new Date('2026-11-13T00:01:00'));
    await finishAllRight(mn.page);
    const endM = await mn.page.textContent('.session-end');
    assert.match(endM, /Estación vista: Git/);
    assert.match(endM, /Estación vista: Datos/);
    assert.match(endM, /Racha · 1 día/);
    const stM = await localState(mn.page);
    assert.equal(stM.days['2026-11-12'].xp, 20);
    assert.equal(!!stM.days['2026-11-12'].done, false);
    assert.equal(stM.days['2026-11-13'].done, true);
    assert.equal(stM.days['2026-11-13'].xp, 50);
    assert.deepEqual(mn.errors, []);
    await ctxM.close();

    step = 'iniciar sesión sincroniza';
    const ctxL = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const lg = await openHome(ctxL, { local: JSON.stringify({ v: 2, goal: 'edar-dev-jr', goalT: 1, items: {}, days: {} }) });
    await lg.page.waitForSelector('#s-hoy:not([hidden])');
    await lg.page.click('#tabbar [data-tab=yo]');
    await lg.page.click('#s-yo button:has-text("Guarda tu progreso en la nube")');
    await lg.page.fill('#email', 'alumno@test.mx');
    await lg.page.click('#send-link');
    await lg.page.waitForFunction(() => /Revisa tu correo/.test(document.getElementById('auth-msg').textContent));
    await lg.page.evaluate(() => window.__fakeLogin());
    await lg.page.waitForFunction(() => window.__db.mapa_progreso.length === 1 && window.__db.mapa_progreso[0].state.goal === 'edar-dev-jr');
    await lg.page.waitForFunction(() => /alumno@test\.mx/.test(document.getElementById('s-yo').textContent));
    assert.equal(await lg.page.locator('#s-yo #logout').count(), 1);
    assert.equal(await lg.page.locator('#s-yo button:has-text("Mis respuestas")').count(), 1);

    step = 'borrar mis datos con sesión';
    const del = lg.page.locator('#s-yo button.danger');
    await del.click();
    assert.equal(await lg.page.isVisible('#s-yo'), true, 'el primer clic solo pide confirmar');
    assert.notEqual(await localState(lg.page), null);
    await del.click();
    await lg.page.waitForSelector('#s-entrada:not([hidden])');
    await lg.page.waitForFunction(() => window.__db.mapa_progreso.length === 0);
    await lg.page.waitForFunction(() => document.activeElement === document.querySelector('#s-entrada h1'));
    assert.equal(await localState(lg.page), null);
    assert.equal(await lg.page.locator('#s-entrada #door-goal').count(), 1, 'sin meta ni resultado se vuelve a la entrada');
    assert.deepEqual(lg.errors, [], 'errores de JS al iniciar sesión');
    await ctxL.close();

    step = 'cerrar sesión: guarda el avance, borra la copia local y el siguiente no lo ve';
    const ctxO = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const lo = await openHome(ctxO, { session: true, local: JSON.stringify(progressState()) });
    await lo.page.waitForSelector('#s-hoy:not([hidden])');
    await lo.page.click('#s-hoy .session-cta');
    const anaAns = await answerCard(lo.page, true);
    await lo.page.click('#s-sesion button:has-text("Salir")');
    await lo.page.waitForSelector('#s-hoy:not([hidden])');
    await lo.page.click('#tabbar [data-tab=yo]');
    await lo.page.click('#s-yo #logout');
    await lo.page.waitForSelector('#s-entrada:not([hidden])');
    await lo.page.waitForFunction(() => /Tu avance quedó en tu cuenta/.test(document.getElementById('notices').textContent));
    assert.equal(await localState(lo.page), null, 'la copia de este dispositivo se borró');
    assert.equal(await lo.page.evaluate(() => Object.keys(state.items).length + (state.goal ? 1 : 0)), 0, 'y el estado en memoria quedó vacío');
    const ana = await lo.page.evaluate(() => window.__db.mapa_progreso.find((r) => r.user_id === 'u1'));
    assert.equal(ana.state.goal, 'edar-dev-jr', 'el avance quedó en la cuenta');
    assert.ok(ana.state.items[anaAns.item], 'con lo que respondió Ana');
    assert.equal(ana.email, 'alumno@test.mx');
    const anaItems = Object.keys(ana.state.items).length;
    await lo.page.evaluate(() => window.__fakeLogin({ id: 'u2', email: 'Beto@Test.mx' }));
    await lo.page.waitForFunction(() => window.__db.mapa_progreso.some((r) => r.user_id === 'u2'));
    const beto = await lo.page.evaluate(() => window.__db.mapa_progreso.find((r) => r.user_id === 'u2'));
    assert.deepEqual(beto.state, { v: 2, goal: null, goalT: 0, items: {}, days: {} }, 'Beto no sube nada de Ana');
    assert.equal(beto.email, 'beto@test.mx', 'el correo viaja en minúsculas');
    assert.equal(await lo.page.isVisible('#s-entrada'), true, 'Beto empieza desde la entrada');
    assert.equal(Object.keys((await localState(lo.page) || { items: {} }).items).length, 0);
    assert.equal(Object.keys((await lo.page.evaluate(() => window.__db.mapa_progreso.find((r) => r.user_id === 'u1'))).state.items).length, anaItems, 'la fila de Ana no cambió');
    assert.deepEqual(lo.errors, [], 'errores de JS al cerrar sesión');
    await ctxO.close();

    step = 'cerrar sesión con la sincronización fallida: no borra y ofrece reintentar o cerrar sin borrar';
    const ctxU = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const fo = await openHome(ctxU, { session: true, failSync: true, local: JSON.stringify(progressState()) });
    await fo.page.waitForSelector('#s-hoy:not([hidden])');
    await fo.page.click('#tabbar [data-tab=yo]');
    await fo.page.click('#s-yo #logout');
    await fo.page.waitForFunction(() => /No se pudo guardar tu avance en tu cuenta/.test(document.getElementById('logout-msg').textContent));
    assert.equal((await localState(fo.page)).goal, 'edar-dev-jr', 'no se borró nada');
    assert.equal(await fo.page.isVisible('#s-yo #logout-keep'), true);
    assert.equal((await fo.page.textContent('#s-yo #logout')).trim(), 'Reintentar');
    assert.equal(await fo.page.evaluate(() => !!session), true, 'la sesión sigue abierta');
    // Reintentar con la red de vuelta: guarda, cierra y borra.
    await fo.page.evaluate(() => { window.__failSync = false; });
    await fo.page.click('#s-yo #logout');
    await fo.page.waitForSelector('#s-entrada:not([hidden])');
    assert.equal(await localState(fo.page), null);
    assert.equal(await fo.page.evaluate(() => window.__db.mapa_progreso.find((r) => r.user_id === 'u1').state.goal), 'edar-dev-jr');
    assert.deepEqual(fo.errors, []);
    await ctxU.close();
    // Cerrar sin borrar: el avance se queda en el dispositivo.
    const ctxK2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const ko = await openHome(ctxK2, { session: true, failSync: true, local: JSON.stringify(progressState()) });
    await ko.page.waitForSelector('#s-hoy:not([hidden])');
    await ko.page.click('#tabbar [data-tab=yo]');
    await ko.page.click('#s-yo #logout');
    await ko.page.waitForSelector('#s-yo #logout-keep:not([hidden])');
    await ko.page.click('#s-yo #logout-keep');
    await ko.page.waitForSelector('#s-yo button:has-text("Guarda tu progreso en la nube")');
    assert.equal(await ko.page.evaluate(() => !!session), false);
    assert.equal((await localState(ko.page)).goal, 'edar-dev-jr', 'sin borrar: el avance sigue en el dispositivo');
    assert.match(await ko.page.textContent('#s-yo'), /Desarrollador de Software Jr\./);
    assert.deepEqual(ko.errors, []);
    await ctxK2.close();

    step = 'borrar mis datos mientras una sincronización sigue en curso';
    const ctxS = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const sl = await openHome(ctxS, { session: true, slowSync: 800, local: JSON.stringify(progressState()) });
    await sl.page.waitForSelector('#s-hoy:not([hidden])');
    await sl.page.click('#tabbar [data-tab=yo]');
    const delS = sl.page.locator('#s-yo button.danger');
    await delS.click();
    await delS.click();
    await sl.page.waitForSelector('#s-entrada:not([hidden])', { timeout: 10000 });
    await sl.page.waitForTimeout(2000); // más que select + upsert lentos (2 × 800 ms)
    assert.equal(await localState(sl.page), null, 'la sincronización vieja no devuelve el progreso');
    assert.equal(await sl.page.isVisible('#s-entrada'), true);
    assert.equal(await sl.page.evaluate(() => window.__db.mapa_progreso.length), 0, 'el upsert viejo no recrea la fila');
    assert.deepEqual(sl.errors, []);
    await ctxS.close();

    step = 'borrar mis datos con SIGNED_IN durante el borrado';
    const ctxR = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const rs = await openHome(ctxR, { session: true, slowSync: 800, local: JSON.stringify(progressState()) });
    await rs.page.waitForSelector('#s-hoy:not([hidden])');
    await rs.page.click('#tabbar [data-tab=yo]');
    const delR = rs.page.locator('#s-yo button.danger');
    await delR.click();
    await delR.click();
    await rs.page.evaluate(() => { setTimeout(() => window.__fakeLogin(), 100); setTimeout(() => window.__fakeLogin(), 400); });
    await rs.page.waitForSelector('#s-entrada:not([hidden])', { timeout: 10000 });
    await rs.page.waitForTimeout(2500); // más que select + upsert lentos de las sincronizaciones tardías
    assert.equal(await localState(rs.page), null, 'un SIGNED_IN durante el borrado no devuelve el progreso');
    assert.equal(await rs.page.evaluate(() => window.__db.mapa_progreso.length), 0, 'ni recrea la fila remota');
    assert.equal(await rs.page.isVisible('#s-entrada'), true);
    assert.deepEqual(rs.errors, []);
    await ctxR.close();

    step = 'borrar mis datos con falla al borrar en la nube';
    const ctxX = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const fx = await openHome(ctxX, { session: true, failDelete: true, local: JSON.stringify(progressState()) });
    await fx.page.click('#tabbar [data-tab=yo]');
    const delX = fx.page.locator('#s-yo button.danger');
    await delX.click();
    await delX.click();
    await fx.page.waitForFunction(() => /No se pudo borrar tu progreso de la nube/.test(document.getElementById('notices').textContent));
    assert.equal(await fx.page.isVisible('#s-yo'), true);
    assert.equal((await localState(fx.page)).goal, 'edar-dev-jr', 'no se borró nada');
    assert.equal(await fx.page.evaluate(() => window.__db.mapa_progreso.length), 1);
    assert.equal((await delX.textContent()).trim(), 'Borrar mis datos');
    assert.equal(await delX.isDisabled(), false);
    assert.equal(await fx.page.evaluate(() => syncNow().then((r) => r !== null)), true, 'tras la falla se puede sincronizar otra vez');
    assert.deepEqual(fx.errors, []);
    await ctxX.close();

    step = 'dispositivo nuevo con cuenta: entrar desde la entrada';
    const ctxN = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const remote = { v: 2, goal: 'safe-soc', goalT: 5, items: { 'redes.0': { b: 1, due: addDays(todayYmd(), 1), t: 5 } }, days: {} };
    const nw = await openHome(ctxN, { seed: { mapa_progreso: [{ user_id: 'u1', email: 'alumno@test.mx', state: remote }] } });
    await nw.page.waitForSelector('#s-entrada:not([hidden])');
    await nw.page.click('#s-entrada button:has-text("¿Ya tienes cuenta? Entra")');
    await nw.page.waitForSelector('#pick-email');
    await nw.page.fill('#pick-email', 'alumno@test.mx');
    await nw.page.click('#pick-send-link');
    await nw.page.waitForFunction(() => /Revisa tu correo/.test(document.getElementById('pick-auth-msg').textContent));
    await nw.page.evaluate(() => window.__fakeLogin());
    await nw.page.waitForSelector('#s-hoy:not([hidden])');
    assert.match(await nw.page.textContent('#s-hoy'), /Analista SOC/);
    assert.equal((await localState(nw.page)).goal, 'safe-soc');
    const row = await nw.page.evaluate(() => window.__db.mapa_progreso[0].state);
    assert.equal(row.goal, 'safe-soc', 'la meta de la nube no se pisó');
    assert.equal(row.goalT, 5);
    assert.ok(row.items['redes.0']);
    assert.deepEqual(nw.errors, []);
    await ctxN.close();

    step = 'Hoy con avance y fecha fija';
    // Miércoles 11 de noviembre de 2026: lunes cumplido, martes de descanso, domingo anterior cumplido.
    const fixed = { v: 2, goal: 'edar-dev-jr', goalT: 1, items: {}, days: { '2026-11-09': { xp: 50, done: true }, '2026-11-08': { xp: 40, done: true } } };
    for (let n = 0; n < 6; n++) fixed.items['git.' + n] = { b: 2, due: '2026-11-13', t: 1 };
    const ctxC = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const ck = await openHome(ctxC, { clock: '2026-11-11T12:00:00', local: JSON.stringify(fixed) });
    await ck.page.waitForSelector('#s-hoy:not([hidden])');
    const labels = await ck.page.locator('#s-hoy .week li .sr-only').allTextContents();
    assert.deepEqual(labels, ['lunes, cumplido', 'martes, día de descanso', 'miércoles, hoy, pendiente', 'jueves, por venir',
      'viernes, por venir', 'sábado, por venir', 'domingo, por venir']);
    assert.equal(await ck.page.locator('#s-hoy .week li[aria-label]').count(), 0);
    assert.match(await ck.page.textContent('#s-hoy .chip'), /Racha · 2 días/);
    assert.match(await ck.page.textContent('#s-hoy'), /12%/);
    assert.match(await ck.page.textContent('#s-hoy'), /te faltan 4 estaciones/);
    const rows = await ck.page.locator('#s-hoy .lrow').allTextContents();
    assert.equal(rows.length, 2, 'L4 y L11 comparten Git');
    assert.match(rows[0], /L4[^]*Ingeniero de Operaciones Cloud Jr\.[^]*12%/);
    assert.match(rows[1], /L11[^]*Software Engineer MX[^]*10%/);
    assert.deepEqual(ck.errors, []);
    await ctxC.close();

    step = 'falla de sincronización';
    const ctxF = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const fl = await openHome(ctxF, { session: true, failSync: true });
    await fl.page.waitForSelector('#s-entrada:not([hidden])');
    await fl.page.waitForSelector('#notices .notice');
    await fl.page.click('#notices .notice button');
    await fl.page.waitForSelector('#notices .notice', { state: 'detached' });
    await fl.page.click('#door-goal');
    await fl.page.locator('#s-pick .line-card', { hasText: 'Analista de Datos Jr.' }).click();
    await fl.page.waitForSelector('#s-hoy:not([hidden])');
    await fl.page.waitForSelector('#notices .notice');
    assert.equal((await fl.page.textContent('#notices')).includes(SYNC_FAIL), true);
    assert.equal(await fl.page.getAttribute('#notices', 'role'), 'status');
    assert.equal((await localState(fl.page)).goal, 'sears-datos-jr');
    assert.equal(await fl.page.evaluate(() => window.__db.mapa_progreso.length), 0);
    assert.deepEqual(fl.errors, [], 'errores de JS con falla de sincronización');
    await ctxF.close();

    step = 'estás al día';
    const ctxD = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const ad = await openHome(ctxD, { local: JSON.stringify(allDoneState()) });
    await ad.page.waitForSelector('#s-hoy:not([hidden])');
    const hoy = await ad.page.textContent('#s-hoy');
    assert.match(hoy, /Estás al día/);
    assert.match(hoy, /Próximo repaso:/);
    assert.match(hoy, /100%/);
    assert.equal(await ad.page.locator('#s-hoy .session-cta').count(), 0);
    await ad.page.click('#s-hoy button:has-text("Otra sesión")');
    await ad.page.waitForSelector('#s-sesion:not([hidden])');
    assert.deepEqual(ad.errors, [], 'errores de JS en «estás al día»');
    await ctxD.close();

    step = 'estado guardado ilegible';
    const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const bad = await openHome(ctxB, { local: '{esto no es json' });
    await bad.page.waitForSelector('#s-entrada:not([hidden])');
    await bad.page.waitForFunction(() => /no se pudo leer/.test(document.getElementById('notices').textContent));
    assert.deepEqual(bad.errors, []);
    await ctxB.close();

    await entradaScenarios(browser, (t) => { step = t; });

    await andenScenarios(browser, (t) => { step = t; });

    await descubreScenarios(browser, (t) => { step = t; });

    await teacherScenarios(browser, (t) => { step = t; });

    await sharedStateScenarios(browser, (t) => { step = t; });

    await miniLineScenarios(browser, (t) => { step = t; });

    for (const vp of [{ width: 360, height: 780 }, { width: 390, height: 844 }, { width: 1280, height: 900 }]) {
      for (const cs of ['light', 'dark']) {
        step = 'revisión visual ' + vp.width + ' px, tema ' + cs;
        await visualPass(browser, vp, cs);
      }
    }
    for (const vp of MAPA_VIEWPORTS) {
      for (const cs of ['light', 'dark']) {
        step = 'revisión visual del Mapa ' + vp.width + '×' + vp.height + ', tema ' + cs;
        await mapaVisual(browser, vp, cs);
      }
    }
    await cdnScenarios(browser, (t) => { step = t; });

    await informeScenarios(browser, (t) => { step = t; });
    console.log('e2e: OK');
  } catch (e) {
    console.error('e2e: FALLÓ en «' + step + '»');
    console.error(e && e.message ? e.message : e);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main();
