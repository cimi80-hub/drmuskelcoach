/* Nährwert-Ampel: node --test tests/ampel.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const window = {}, localStorage = { getItem: () => null, setItem() {} };
vm.runInNewContext(fs.readFileSync(new URL('../food-engine.js', import.meta.url), 'utf8'), { window, localStorage, navigator: {}, console, setTimeout, clearTimeout });
const F = window.DMCFood;
const v = (n, unit, kcal, f, sat, c, sug, p, salt, fib = 0, more = {}) => ({ n, unit, kcal, f, sat, c, sug, p, salt, fib, ...more });
const farbe = (...foods) => F.ampel(foods.map((food) => ({ food, grams: 100 })))?.c;

test('Bekannte Produkte bekommen die erwartete Farbe', () => {
  for (const [soll, f] of [
    ['g', v('Magerquark', 'g', 67, 0.2, 0.1, 4, 4, 12, 0.1)],
    ['g', v('Haferflocken', 'g', 372, 7, 1.3, 58.7, 0.7, 13.5, 0.02, 10)],
    ['g', v('Mineralwasser', 'ml', 0, 0, 0, 0, 0, 0, 0)],
    ['g', v('Olivenöl', 'ml', 824, 91.6, 14, 0, 0, 0, 0)],
    ['y', v('Coca-Cola Zero', 'ml', 0.2, 0, 0, 0, 0, 0, 0.02)],
    ['y', v('Orangensaft', 'ml', 45, 0.2, 0, 10, 8.9, 0.7, 0)],
    ['y', v('Vollmilch 3,5 % Fett', 'ml', 65, 3.6, 2.4, 4.8, 4.8, 3.3, 0.13)],
    ['r', v('Coca-Cola', 'ml', 42, 0, 0, 10.6, 10.6, 0, 0)],
    ['r', v('Nuss-Nougat-Creme', 'g', 539, 30.9, 10.6, 57.5, 56.3, 6.3, 0.107)],
    ['r', v('Butter', 'g', 740, 82, 55, 0.6, 0.6, 0.7, 0.02)],
    ['r', v('Salami', 'g', 370, 31, 12, 1, 1, 22, 4)],
    ['r', v('Gouda', 'g', 356, 28, 18, 0, 0, 25, 2)],
  ]) assert.equal(farbe(f), soll, f.n);
});
test('Punktzahl stimmt mit der Handrechnung überein', () => {
  const s = (f) => F.ampel([{ food: f, grams: 50 }]).score;
  assert.equal(s(v('Coca-Cola', 'ml', 42, 0, 0, 10.6, 10.6, 0, 0)), 12);          // Energie 3, Zucker 9
  assert.equal(s(v('Nuss-Nougat-Creme', 'g', 539, 30.9, 10.6, 57.5, 56.3, 6.3, 0.107)), 31); // 6 + 15 + 10, Eiweiß zählt nicht
  assert.equal(s(v('Olivenöl', 'ml', 824, 91.6, 14, 0, 0, 0, 0)), -1);              // 4 + 1 − 6
});
test('Fehlende Werte: Ampel nur, wenn sie trotzdem eindeutig ist', () => {
  assert.equal(farbe({ n: 'Riegel', unit: 'g', kcal: 480, p: 6, c: 60, f: 22 }), null);
  assert.equal(farbe({ n: 'Hähnchen', unit: 'g', kcal: 110, p: 23, c: 0, f: 1.2, sat: 0.4, sug: 0, salt: 0.2 }), 'g');
  assert.equal(farbe({ n: 'Schokolade', unit: 'g', kcal: 530, p: 7, c: 57, f: 30, sat: 18, sug: 56 }), 'r');
  assert.equal(farbe({ n: 'Burger', unit: 'portion', kcal: 500, p: 25, c: 40, f: 25, sat: 9, sug: 9, salt: 2 }), null);
  assert.equal(farbe({ n: 'Leer', unit: 'g' }), null);
});
test('Alkohol und Babynahrung haben keine Ampel, die Stufe von Open Food Facts geht vor', () => {
  assert.equal(F.ampel([{ food: v('Pils Bier', 'ml', 42, 0, 0, 3, 0, 0.5, 0), grams: 500 }]), null);
  assert.equal(F.ampel([{ food: v('Folgemilch 2', 'ml', 68, 3, 1, 8, 8, 1.4, 0.1), grams: 100 }]), null);
  assert.equal(farbe(v('Fruchtriegel', 'g', 300, 2, 0.5, 65, 55, 3, 0.1, 6, { ns: 'c' })), 'y');
});
test('Teller: Getränke zählen nicht ins Essen, das Gericht wird als Ganzes bewertet', () => {
  const reis = v('Reis gekocht', 'g', 130, 0.3, 0.1, 28, 0.1, 2.7, 0.01, 0.4), cola = v('Cola', 'ml', 42, 0, 0, 10.6, 10.6, 0, 0);
  assert.equal(farbe(reis, cola), 'g');
  assert.equal(farbe(cola), 'r');
});
test('Menge: bis ein Drittel grün, bis zur Hälfte gelb, darüber rot', () => {
  assert.deepEqual([600, 900, 1002, 1200].map((k) => F.ampelAmount(k, 2000).c), ['g', 'y', 'y', 'r']);
  assert.equal(F.ampelAmount(500, 0), null);
});
