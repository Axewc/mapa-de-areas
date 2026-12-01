// Pruebas del módulo de gestos del mapa (js/mapa-gestos.js) con un host y eventos falsos.
// Correr con: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MapGestures } = require('../js/mapa-gestos.js');

function fakeHost() {
  var h = new EventTarget();
  var attrs = {};
  h.style = {};
  h.getBoundingClientRect = function () { return { left: 0, top: 0, width: 400, height: 300 }; };
  h.setAttribute = function (k, v) { attrs[k] = v; };
  h.getAttribute = function (k) { return attrs[k]; };
  h.setPointerCapture = function () {};
  h.releasePointerCapture = function () {};
  return h;
}
function fire(host, type, props) {
  var e = new Event(type, { cancelable: true });
  var rest = Object.assign({}, props || {});
  var target = 'target' in rest ? rest.target : host;
  delete rest.target;
  Object.assign(e, rest);
  Object.defineProperty(e, 'target', { value: target });
  host.dispatchEvent(e);
  return e;
}
function recorder() {
  var calls = [];
  var h = {};
  ['pan', 'zoom', 'rotate', 'tilt', 'tap', 'reset'].forEach(function (n) {
    h[n] = function () { calls.push({ n: n, a: Array.prototype.slice.call(arguments) }); };
  });
  h.calls = calls;
  h.sum = function (n, i) { return calls.filter(function (c) { return c.n === n; }).reduce(function (s, c) { return s + c.a[i]; }, 0); };
  h.prod = function (n) { return calls.filter(function (c) { return c.n === n; }).reduce(function (s, c) { return s * c.a[0]; }, 1); };
  return h;
}
function ptr(id, x, y, extra) { return Object.assign({ pointerId: id, clientX: x, clientY: y, pointerType: 'mouse', button: 0 }, extra); }

test('bind pone atributos de accesibilidad y touch-action', () => {
  var host = fakeHost();
  MapGestures.bind(host, recorder());
  assert.equal(host.style.touchAction, 'none');
  assert.equal(host.getAttribute('tabindex'), '0');
  assert.match(host.getAttribute('aria-label'), /^Mapa: arrastra/);
});

test('rueda deltaY 100 -> zoom con f<1 y preventDefault', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  var e = fire(host, 'wheel', { deltaY: 100, deltaMode: 0, clientX: 50, clientY: 40 });
  assert.equal(e.defaultPrevented, true);
  assert.equal(r.calls.length, 1);
  assert.equal(r.calls[0].n, 'zoom');
  assert.ok(Math.abs(r.calls[0].a[0] - Math.exp(-0.15)) < 1e-9);
  assert.deepEqual(r.calls[0].a.slice(1), [50, 40]);
});

test('rueda en líneas (deltaMode 1) multiplica por 16', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  fire(host, 'wheel', { deltaY: 2, deltaMode: 1, clientX: 0, clientY: 0 });
  assert.ok(Math.abs(r.calls[0].a[0] - Math.exp(-32 * 0.0015)) < 1e-9);
});

test('arrastre de 20 px -> pan acumulado y el click siguiente se cancela', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  fire(host, 'pointerdown', ptr(1, 100, 100));
  fire(host, 'pointermove', ptr(1, 110, 100));
  fire(host, 'pointermove', ptr(1, 120, 100));
  fire(host, 'pointerup', ptr(1, 120, 100));
  assert.equal(r.sum('pan', 0), 20);
  assert.equal(r.sum('pan', 1), 0);
  var click = fire(host, 'click');
  assert.equal(click.defaultPrevented, true);
  var click2 = fire(host, 'click');
  assert.equal(click2.defaultPrevented, false);
});

test('tras un arrastre, un click de teclado (detail 0) no se cancela', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  fire(host, 'pointerdown', ptr(1, 100, 100, { pointerType: 'touch' }));
  fire(host, 'pointermove', ptr(1, 120, 100, { pointerType: 'touch' }));
  fire(host, 'pointerup', ptr(1, 120, 100, { pointerType: 'touch' }));
  // Un arrastre táctil no deja clic; Enter sobre una estación sí lo da, con detail 0.
  assert.equal(fire(host, 'click', { detail: 0 }).defaultPrevented, false);
});

test('tras un arrastre táctil sin clic, la marca se limpia en el tick siguiente', async () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  fire(host, 'pointerdown', ptr(1, 100, 100, { pointerType: 'touch' }));
  fire(host, 'pointermove', ptr(1, 120, 100, { pointerType: 'touch' }));
  fire(host, 'pointerup', ptr(1, 120, 100, { pointerType: 'touch' }));
  await new Promise(function (res) { setTimeout(res, 0); });
  assert.equal(fire(host, 'click', { detail: 1 }).defaultPrevented, false);
});

test('movimiento de 3 px -> sin pan y el click pasa', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  fire(host, 'pointerdown', ptr(1, 100, 100));
  fire(host, 'pointermove', ptr(1, 103, 100));
  fire(host, 'pointerup', ptr(1, 103, 100));
  assert.equal(r.calls.filter(function (c) { return c.n === 'pan'; }).length, 0);
  assert.equal(fire(host, 'click').defaultPrevented, false);
});

test('Mayús o botón derecho -> rotate y tilt', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  fire(host, 'pointerdown', ptr(1, 100, 100, { shiftKey: true }));
  fire(host, 'pointermove', ptr(1, 150, 120, { shiftKey: true }));
  fire(host, 'pointerup', ptr(1, 150, 120));
  assert.ok(Math.abs(r.sum('rotate', 0) - (-50 * 0.006)) < 1e-9);
  assert.ok(Math.abs(r.sum('tilt', 0) - (20 * 0.004)) < 1e-9);
  assert.equal(r.calls.filter(function (c) { return c.n === 'pan'; }).length, 0);
});

test('sin rotate/tilt (2D) con Mayús no falla', () => {
  var host = fakeHost(), r = recorder();
  delete r.rotate; delete r.tilt;
  MapGestures.bind(host, r);
  fire(host, 'pointerdown', ptr(1, 100, 100, { shiftKey: true }));
  fire(host, 'pointermove', ptr(1, 150, 120, { shiftKey: true }));
  fire(host, 'pointerup', ptr(1, 150, 120));
});

test('dos punteros que se separan al doble -> zoom(2) alrededor del punto medio', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  fire(host, 'pointerdown', ptr(1, 150, 150, { pointerType: 'touch' }));
  fire(host, 'pointerdown', ptr(2, 250, 150, { pointerType: 'touch' }));
  fire(host, 'pointermove', ptr(2, 350, 150, { pointerType: 'touch' }));
  var z = r.calls.filter(function (c) { return c.n === 'zoom'; });
  assert.equal(z.length, 1);
  assert.ok(Math.abs(z[0].a[0] - 2) < 1e-9);
  assert.equal(z[0].a[1], 250);
  assert.equal(z[0].a[2], 150);
});

test('tras el pellizco, el dedo que queda sigue haciendo pan sin saltos', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  fire(host, 'pointerdown', ptr(1, 150, 150, { pointerType: 'touch' }));
  fire(host, 'pointerdown', ptr(2, 250, 150, { pointerType: 'touch' }));
  fire(host, 'pointermove', ptr(2, 350, 150, { pointerType: 'touch' }));
  fire(host, 'pointerup', ptr(2, 350, 150, { pointerType: 'touch' }));
  var n = r.calls.length;
  fire(host, 'pointermove', ptr(1, 160, 150, { pointerType: 'touch' }));
  var pans = r.calls.slice(n).filter(function (c) { return c.n === 'pan'; });
  assert.equal(pans.length, 1);
  assert.deepEqual(pans[0].a, [10, 0]);
});

test('doble clic -> zoom(1.6)', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  fire(host, 'dblclick', { clientX: 30, clientY: 20 });
  assert.deepEqual(r.calls[0], { n: 'zoom', a: [1.6, 30, 20] });
});

test('teclado: flechas, + - 0', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  var e = fire(host, 'keydown', { key: 'ArrowLeft' });
  assert.deepEqual(r.calls[0], { n: 'pan', a: [60, 0] });
  assert.equal(e.defaultPrevented, true);
  fire(host, 'keydown', { key: 'ArrowRight' });
  assert.deepEqual(r.calls[1], { n: 'pan', a: [-60, 0] });
  fire(host, 'keydown', { key: 'ArrowUp' });
  assert.deepEqual(r.calls[2], { n: 'pan', a: [0, 60] });
  fire(host, 'keydown', { key: 'ArrowDown' });
  assert.deepEqual(r.calls[3], { n: 'pan', a: [0, -60] });
  fire(host, 'keydown', { key: '+' });
  assert.deepEqual(r.calls[4], { n: 'zoom', a: [1.35, 200, 150] });
  fire(host, 'keydown', { key: '=' });
  assert.equal(r.calls[5].a[0], 1.35);
  fire(host, 'keydown', { key: '-' });
  assert.ok(Math.abs(r.calls[6].a[0] - 1 / 1.35) < 1e-12);
  fire(host, 'keydown', { key: '0' });
  assert.equal(r.calls[7].n, 'reset');
});

test('teclado ignorado si el objetivo no es el host', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  var e = fire(host, 'keydown', { key: 'ArrowLeft', target: {} });
  assert.equal(r.calls.length, 0);
  assert.equal(e.defaultPrevented, false);
});

test('unbind quita todos los listeners', () => {
  var host = fakeHost(), r = recorder();
  var unbind = MapGestures.bind(host, r);
  unbind();
  fire(host, 'wheel', { deltaY: 100, deltaMode: 0, clientX: 0, clientY: 0 });
  fire(host, 'keydown', { key: '0' });
  fire(host, 'dblclick', { clientX: 0, clientY: 0 });
  fire(host, 'pointerdown', ptr(1, 0, 0));
  fire(host, 'pointermove', ptr(1, 50, 0));
  assert.equal(r.calls.length, 0);
});

test('Ctrl/Cmd/Alt + tecla: no se maneja ni se previene', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  ['ctrlKey', 'metaKey', 'altKey'].forEach(function (mod) {
    var props = { key: '+' }; props[mod] = true;
    var e = fire(host, 'keydown', props);
    assert.equal(e.defaultPrevented, false);
  });
  assert.equal(r.calls.length, 0);
});

test('puntero de ratón viejo (buttons 0) se descarta sin pan', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  fire(host, 'pointerdown', ptr(1, 100, 100));
  fire(host, 'pointermove', ptr(1, 150, 100, { buttons: 0 }));
  fire(host, 'pointermove', ptr(1, 200, 100, { buttons: 0 }));
  assert.equal(r.calls.length, 0);
});

test('dos dedos que giran -> rotate con el delta del ángulo', () => {
  var host = fakeHost(), r = recorder();
  MapGestures.bind(host, r);
  fire(host, 'pointerdown', ptr(1, 100, 150, { pointerType: 'touch' }));
  fire(host, 'pointerdown', ptr(2, 300, 150, { pointerType: 'touch' }));
  fire(host, 'pointermove', ptr(2, 300, 250, { pointerType: 'touch' }));
  var rot = r.calls.filter(function (c) { return c.n === 'rotate'; });
  assert.equal(rot.length, 1);
  assert.ok(Math.abs(rot[0].a[0] - Math.atan2(100, 200)) < 1e-9);
});
