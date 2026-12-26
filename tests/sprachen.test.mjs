/* Spanisch/Türkisch: Wörterbücher vollständig und sprache.js übersetzt richtig. Aufruf: node --test tests/sprachen.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const lade = (...dateien) => {
  const w = {}; w.window = w; vm.createContext(w); let d = null;
  for (const f of ['sprache.js', ...dateien]) {
    vm.runInContext(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), w);
    if (f === 'sprache.js') { const o = w.MC_SPRACHE; w.MC_SPRACHE = P => { d = P.d; return o(P); }; }
  }
  return { w, d };
};
const es = lade('sprache-es.js'), tr = lade('sprache-tr.js'), en = lade('ernaehrung-en.js');

test('Spanisch und Türkisch haben dieselben Texte', () => {
  assert.deepEqual(Object.keys(es.d).filter(k => !(k in tr.d)), []);
  assert.deepEqual(Object.keys(tr.d).filter(k => !(k in es.d)), []);
});
test('Platzhalter passen zum Original, nichts ist leer', () => {
  for (const d of [es.d, tr.d, en.d]) for (const k in d) {
    assert.ok(d[k].trim(), k);
const n = (k.match(/\{\d*\}/g) || []).length, z = d[k].match(/\{\d*\}/g) || [];
    /* Mehrzahl-Endungen dürfen wegfallen, mehr oder höhere Platzhalter als im Original nicht */
    assert.ok(z.filter(x => x === '{}').length <= n && z.every(x => x === '{}' || +x.slice(1, -1) <= n), k + ' → ' + d[k]);
  }
});
test('Texte mit Zahlen, Zusätzen und schon Übersetztes', () => {
  const X = es.w.MC_X, Y = tr.w.MC_X;
  assert.equal(X('Version 1.4 is here!', true), '¡La versión 1.4 ya está aquí!');
  assert.equal(X(X('Water', true), true), 'Agua');
  assert.equal(Y('💧 ' + Y('Water', true), true), '💧 Su');
  assert.equal(X(en.w.MC_DEEN('1 Stück (150 g) ≈')), '1 ud. (150 g) ≈');
});
test('Fragen an den Coach und die Lebensmittelsuche', () => {
  assert.match(es.w.MC_QEN('¿Cuánta proteína necesito?'), /how much protein/);
  assert.equal(es.w.MC_QEN.food('¿Cuántas calorías me quedan hoy?'), 'wie viele kalorien habe ich heute noch uebrig');
  assert.equal(tr.w.MC_QEN.food('2 bardak su içtim'), '2 glas wasser getrunken');
});
