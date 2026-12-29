/* Lebensmittel nach Stückzahl: node --test tests/stueckzahl.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const window = {}, localStorage = { getItem: () => null, setItem() {} };
vm.runInNewContext(fs.readFileSync(new URL('../food-engine.js', import.meta.url), 'utf8'), { window, localStorage, navigator: {}, console, setTimeout, clearTimeout });
const F = window.DMCFood;
const unit = (n, more) => { const u = F.countUnit({ n, cat: 'O', kcal: 60, src: 'bls', ...more }); return u && [u.key, u.g]; };

test('Stückgewicht für übliche Lebensmittel', () => {
  for (const [n, g] of [['Hühnerei roh', 55], ['Eier gekocht', 55], ['Banane roh', 120], ['Apfel geschält, roh', 150], ['Karotte/Möhre, gekocht', 70], ['Rote Rübe/Rote Bete, gekocht', 80], ['Gemüsepaprika rot, roh', 150], ['Pflaume getrocknet', 8], ['Mandel süß', 1.2]]) assert.deepEqual(unit(n), ['stk', g], n);
  assert.deepEqual(unit('10 frische Bio-Eier aus Bodenhaltung, Größe M', { src: 'off' }), ['stk', 55]);
  assert.deepEqual(unit('Feigen', { src: 'off', kcal: 250 }), ['stk', 20]);   // getrocknet
  assert.deepEqual(unit('Roggenvollkornknäckebrot', { cat: 'B' }), ['scheibe', 10]);
});
test('Kein Stück, wenn der Name nur so ähnlich ist', () => {
  for (const n of ['Orangensaft', 'Bananenmilch', 'Apfel-Zimt Knusper', 'Karottensaft', 'Eier-Salat', 'Kiwis getrocknet', 'Pizza-Teig', 'Hot Dog Sauce']) { const u = unit(n, { src: 'off' }); assert.ok(!u || u[0] !== 'stk', n); }
  assert.equal(unit('Irgendwas'), null);
  assert.equal(unit('Banane', { src: 'off', unit: 'ml' }), null);
});
test('Vorhandene Einheit aus den Daten ohne Doppelte; Restaurantprodukt zählt Portionen', () => {
  const ps = F.portionsFor({ n: 'Apfel roh', cat: 'F', kcal: 60, src: 'bls', units: { portion: [150, '1 Stück'], stk: [150, '1 Stück'], schuessel: [150, '1 Schüssel'] } });
  assert.deepEqual([...ps].map((p) => p.key), ['klein', 'stk', 'gross', 'schuessel']);
  assert.deepEqual(unit('Burger', { unit: 'portion' }), ['portion', 100]);
});
