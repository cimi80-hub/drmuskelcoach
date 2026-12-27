/* Spanisch, Türkisch, Französisch, Italienisch, Polnisch, Russisch: Wörterbücher vollständig und sprache.js übersetzt richtig. Aufruf: node --test tests/sprachen.test.mjs */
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
const es = lade('sprache-es.js'), tr = lade('sprache-tr.js'), fr = lade('sprache-fr.js'), it = lade('sprache-it.js'), pl = lade('sprache-pl.js'), ru = lade('sprache-ru.js'), en = lade('ernaehrung-en.js');

test('Alle Sprachen haben dieselben Texte', () => {
  for (const x of [tr, fr, it, pl, ru]) {
    assert.deepEqual(Object.keys(es.d).filter(k => !(k in x.d)), []);
    assert.deepEqual(Object.keys(x.d).filter(k => !(k in es.d)), []);
  }
});
test('Platzhalter passen zum Original, nichts ist leer', () => {
  for (const d of [es.d, tr.d, fr.d, it.d, pl.d, ru.d, en.d]) for (const k in d) {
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
  assert.equal(fr.w.MC_X('Version 1.4 is here!', true), 'La version 1.4 est là\u00a0!');
  assert.equal(fr.w.MC_X('1,234.5 kcal', true), '1\u202f234,5 kcal');
  assert.equal(it.w.MC_X(it.w.MC_X('Water', true), true), 'Acqua');
  assert.equal(X(en.w.MC_DEEN('1 Stück (150 g) ≈')), '1 ud. (150 g) ≈');
});
test('Mehrzahl in Polnisch und Russisch', () => {
  const X = w => n => w.w.MC_X(n + ' exercises', true).replace(/\u00a0/g, ' '), P = X(pl), R = X(ru);
  assert.deepEqual([1, 2, 5, 12, 22, 112].map(P), ['1 ćwiczenie', '2 ćwiczenia', '5 ćwiczeń', '12 ćwiczeń', '22 ćwiczenia', '112 ćwiczeń']);
  assert.deepEqual([1, 2, 5, 11, 21, 112].map(R), ['1 упражнение', '2 упражнения', '5 упражнений', '11 упражнений', '21 упражнение', '112 упражнений']);
  assert.equal(pl.w.MC_X('1.5 weeks', true), '1,5 tygodnia');
  /* keine Klammer bleibt stehen, auch nicht ohne Zahl; Übersetztes bleibt, wie es ist */
  for (const x of [pl, ru]) for (const k in x.d) for (const z of ['7', '½', 'x']) {
    const t = x.w.MC_X(k.replace(/\{\d*\}/g, z), true);
    assert.doesNotMatch(t, /\[[^\]]+\/[^\]]+\/[^\]]+\]/, k); assert.equal(x.w.MC_X(t, true), t);
  }
});
test('Datum bleibt, russische Einheiten', () => {
  assert.equal(it.w.MC_X('Mon, 28.12.: Test', true), 'Lun, 28.12.: Test');
  assert.equal(ru.w.MC_X('1,234.5 kcal', true), '1\u00a0234,5 ккал');
  assert.equal(pl.w.MC_X('1,234.5 kcal', true), '1\u00a0234,5 kcal');
});
test('Fragen an den Coach und die Lebensmittelsuche', () => {
  assert.match(es.w.MC_QEN('¿Cuánta proteína necesito?'), /how much protein/);
  assert.equal(es.w.MC_QEN.food('¿Cuántas calorías me quedan hoy?'), 'wie viele kalorien habe ich heute noch uebrig');
  assert.equal(tr.w.MC_QEN.food('2 bardak su içtim'), '2 glas wasser getrunken');
  assert.equal(fr.w.MC_QEN.food("Combien de calories me reste-t-il aujourd'hui ?"), 'wie viele kalorien habe ich heute noch uebrig');
  assert.equal(fr.w.MC_QEN('Annuler'), 'undo');
  assert.equal(it.w.MC_QEN('Annulla'), 'undo');
  assert.equal(fr.w.MC_QEN("Que manger avant l'entraînement ?"), 'eat before training');
  assert.equal(it.w.MC_QEN("Cosa mangiare prima dell'allenamento?"), 'eat before training');
  assert.equal(pl.w.MC_QEN('Cofnij'), 'undo');
  assert.equal(ru.w.MC_QEN('Отмени'), 'undo');
  assert.equal(pl.w.MC_QEN('siedemdziesiąt dwa i pół kilo, dziesięć powtórzeń'), '72.5 kilos 10 reps');
  assert.equal(ru.w.MC_QEN('семьдесят два с половиной кило, десять повторений'), '72.5 kilos 10 reps');
  assert.equal(pl.w.MC_QEN('Co zjeść przed treningiem?'), 'eat before training');
  assert.equal(ru.w.MC_QEN('Что съесть перед тренировкой?'), 'eat before training');
  assert.equal(ru.w.MC_QEN('Как делать жим лёжа?', ['Bench press (barbell)', 'Abs']), 'how to do bench press (barbell)');
  assert.equal(pl.w.MC_QEN.food('Ile kalorii zostało mi na dziś?'), 'wie viele kalorien habe ich heute noch uebrig');
  assert.equal(ru.w.MC_QEN.food('Сколько калорий осталось на сегодня?'), 'wie viele kalorien habe ich heute noch uebrig');
  assert.equal(pl.w.MC_QEN.food('Wypiłam 2 szklanki wody'), 'getrunken 2 glas wasser');
  assert.match(ru.w.MC_QEN.food('я съел 200 г курицы и 150 г варёного риса'), /200 g haehnchen fleisch und 150 g gekocht reis poliert/);
  /* nicht Hähnchenherz oder brauner Reis */
  assert.match(it.w.MC_QEN.food('ho mangiato 200 g di pollo e 150 g di riso cotto'), /200 g haehnchen fleisch und 150 g gekocht reis poliert/);
});
