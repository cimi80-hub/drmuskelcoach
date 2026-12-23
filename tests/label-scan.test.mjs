import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labelItem } from '../worker/label-scan.js';

const clean = (s, max) => String(s ?? '').trim().slice(0, max);
const mnum = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null; };
const read = (it) => labelItem({ items: it ? [it] : [] }, clean, mnum);

test('Verpackung: fehlende und unmögliche Werte bleiben leer', () => {
  assert.deepEqual(read({ name: 'Sucuk', brand: 'Testmarke', unit: 'g', kj: 1500, kcal: 359, p: 17, c: 1.234, f: 32, sat: null, sug: '', fib: 400, salt: 3.5, portion: null }),
    { name: 'Sucuk', brand: 'Testmarke', unit: 'g', kcal: 359, portion: null, p: 17, c: 1.23, f: 32, sat: null, sug: null, fib: null, salt: 3.5 });
  assert.equal(read(null), null);
  assert.equal(read({ name: '', kcal: null }), null);
});

test('Verpackung: kJ als kcal gelesen wird korrigiert, nur kJ reicht', () => {
  assert.equal(read({ name: 'Oliven', kj: 600, kcal: 600 }).kcal, 143);
  assert.equal(read({ name: 'Oliven', kj: 600 }).kcal, 143);
  assert.equal(read({ name: 'Wasser', kj: 0, kcal: 0 }).kcal, 0);
});
