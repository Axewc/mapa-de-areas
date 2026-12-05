// Pruebas de las partes puras de js/sellos.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { stampRotation, stampNameLines } = require('../js/sellos.js');
const { ESTACIONES } = require('../js/data-estaciones.js');

test('stampRotation queda entre -8 y 8, es estable y distingue ids', () => {
  const ids = Object.keys(ESTACIONES);
  const seen = new Set();
  for (const id of ids) {
    const r = stampRotation(id);
    assert.ok(r >= -8 && r <= 8 && Number.isInteger(r), id + ': ' + r);
    assert.equal(stampRotation(id), r);
    seen.add(r);
  }
  assert.ok(seen.size > 1, 'ids distintos pueden dar rotaciones distintas');
  assert.notEqual(stampRotation('git'), stampRotation('sql'));
});

test('stampNameLines: máximo dos líneas, sin perder palabras', () => {
  assert.deepEqual(stampNameLines('SQL'), ['SQL']);
  assert.deepEqual(stampNameLines('Linux y terminal'), ['LINUX Y', 'TERMINAL']);
  assert.deepEqual(stampNameLines('Pruebas automáticas'), ['PRUEBAS', 'AUTOMÁTICAS']);
  for (const id of Object.keys(ESTACIONES)) {
    const l = stampNameLines(ESTACIONES[id].name);
    assert.ok(l.length <= 2);
    assert.equal(l.join(' '), ESTACIONES[id].name.toUpperCase().replace(/\s+/g, ' '));
  }
});
