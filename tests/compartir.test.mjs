// Pruebas de las partes puras de js/compartir.js (nombre del archivo de la tarjeta).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { cardName } = require('../js/compartir.js');

test('cardName: un pasaporte sin enlace se llama mapa-pasaporte.png', () => {
  assert.equal(cardName({ type: 'passport', count: 0, total: 10, lines: [] }), 'mapa-pasaporte.png');
});

test('cardName: con ref lleva el tipo y el id', () => {
  assert.equal(cardName({ type: 'stamp', station: 'sql', level: 'ink' }), 'mapa-stamp-sql.png');
  assert.equal(cardName({ type: 'line', line: 'edar-dev-jr' }), 'mapa-line-edar-dev-jr.png');
  assert.equal(cardName({ type: 'passport', count: 3, total: 10, lines: ['edar-dev-jr'] }), 'mapa-passport-edar-dev-jr.png');
});
