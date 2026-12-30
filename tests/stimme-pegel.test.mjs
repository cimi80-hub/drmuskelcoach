/* Coach-Stimme gleichmäßig laut: node --test tests/stimme-pegel.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import '../stimme-pegel.js';
const { level } = globalThis.StimmePegel, R = 24000;
const db = (x, a, b) => { a = Math.round(a * R); b = Math.round(b * R); let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return 10 * Math.log10(s / (b - a)); };
const ton = (sek, amp) => Float32Array.from({ length: sek * R }, (_, i) => Math.sin(i / 8) * amp(i / R));

test('Leise Stelle mitten im Satz wird angeglichen', () => {
  const x = ton(6, (t) => (t > 2 && t < 4 ? 0.08 : 0.2)), y = level(x);
  assert.ok(db(x, 0, 1) - db(x, 2.5, 3.5) > 7);
  assert.ok(Math.abs(db(y, 0, 1) - db(y, 2.5, 3.5)) < 0.5);
});
test('Pausen bleiben still, nichts übersteuert', () => {
  const y = level(ton(5, (t) => (t > 2 && t < 3 ? 0.0002 : 0.9)));
  assert.ok(db(y, 2.2, 2.8) < -65);
  assert.ok(y.every((v) => Math.abs(v) <= 0.951));
  const still = new Float32Array(R); assert.equal(level(still), still);
});
