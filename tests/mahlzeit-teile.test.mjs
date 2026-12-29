/* Gramm je Gericht einer Mahlzeit: node --test tests/mahlzeit-teile.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const window = {}, localStorage = { getItem: () => null, setItem() {} };
vm.runInNewContext(fs.readFileSync(new URL('../food-engine.js', import.meta.url), 'utf8'), { window, localStorage, navigator: {}, console, setTimeout, clearTimeout });
const F = window.DMCFood, plain = (x) => JSON.parse(JSON.stringify(x));
const parts = () => F.toParts([
  { name: 'Hähnchen', food: { n: 'Hähnchenbrust', kcal: 110, p: 23, c: 0, f: 1.2 }, grams: 150 },
  { name: 'Reis', food: { n: 'Reis gekocht', kcal: 130, p: 2.7, c: 28, f: 0.3 }, grams: 200 },
  { name: 'Salat', food: { n: 'Salat', kcal: 20, p: 1, c: 3, f: 0.2 }, grams: 50 },
]);

test('Eine Grammzahl ändern rechnet Gewicht und Kalorien der Mahlzeit neu', () => {
  const p = parts(); p[1].g = 100;
  const e = F.setParts({ name: 'Teller' }, p);
  assert.equal(e.grams, 300);
  assert.ok(Math.abs(F.entryNutr(e).kcal - (165 + 130 + 10)) < 0.5);
  assert.equal(e.n100.sat, null); // unbekannt bleibt unbekannt
});
test('Gesamtgewicht ändern behält das Verhältnis', () => {
  assert.deepEqual(plain(F.scaleParts(parts(), 800).map((x) => x.g)), [300, 400, 100]);
  assert.equal(F.scaleParts(undefined, 100), undefined);
});
