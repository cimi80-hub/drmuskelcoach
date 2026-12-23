import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diaryItems } from '../worker/diary-scan.js';

const clean = (s, max) => String(s ?? '').trim().slice(0, max);
const mnum = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null; };

test('Screenshot-Einträge: fehlende Werte bleiben leer, Unsinn fliegt raus', () => {
  const r = diaryItems({ date: '2026-12-22', items: [
    { name: 'Skyr', meal: 'fruehstueck', grams: 250.4, unit: 'g', kcal: 158, p: 27.5, c: null, f: '' },
    { name: 'Döner', meal: 'x', grams: null, unit: 'Stück', kcal: 99999 }, { name: ' ' }, null] }, '2026-12-23', clean, mnum);
  assert.equal(r.date, '2026-12-22');
  assert.deepEqual(r.items, [
    { name: 'Skyr', meal: 'fruehstueck', grams: 250, unit: 'g', kcal: 158, p: 27.5, c: null, f: null, fib: null },
    { name: 'Döner', meal: '', grams: null, unit: 'g', kcal: 5000, p: null, c: null, f: null, fib: null }]);
  assert.equal(diaryItems({ day: 23, items: [] }, '2026-12-23', clean, mnum).date, '2026-12-23');
  assert.equal(diaryItems({ day: 31, items: [] }, '2026-12-23', clean, mnum).date, '2026-10-31');
  for (const date of ['2026-12-24', 'gestern', undefined]) assert.equal(diaryItems({ date, items: [] }, '2026-12-23', clean, mnum).date, '');
});
