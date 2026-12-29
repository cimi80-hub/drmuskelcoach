/* Challenge (challenge.js): wann die Karte zu sehen ist und was zählt. Aufruf: node --test tests/challenge.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../challenge.js', import.meta.url), 'utf8');
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function karte(tag, tage = [], me) {
  const el = {}, Uhr = class extends Date { constructor(...a) { a.length ? super(...a) : super(tag + 'T18:00:00'); } };
  const w = { Date: Uhr, view: 'plan', LOC: 'de-DE', XL: 'de', LX: d => d, IS_IOS_APP: true, LOG: tage.map(date => ({ date })), ymd, addD: (d, n) => { const x = new Uhr(d); x.setDate(x.getDate() + n); return x; },
    localStorage: { getItem: () => me ? JSON.stringify({ id: '2027-02', ...me }) : null, setItem() {} }, $: id => id === 'chalCard' ? el : null, document: { createElement: () => ({}), head: { appendChild() {} } } };
  w.window = w; vm.createContext(w); vm.runInContext(code, w); return el.hidden ? null : el.innerHTML.replace(/<[^>]*>/g, ' ');
}
const feb = n => Array.from({ length: n }, (_, i) => `2027-02-${String(i + 1).padStart(2, '0')}`);

test('Zu sehen ab zwei Wochen vor dem Start, danach nur noch für Teilnehmer', () => {
  assert.equal(karte('2027-01-17'), null); assert.match(karte('2027-01-18'), /Start am 1\. Februar/);
  assert.match(karte('2027-02-28'), /Mitmachen/); assert.equal(karte('2027-03-01'), null);
  assert.match(karte('2027-03-07', [], { on: 1 }), /beendet/); assert.equal(karte('2027-03-08', [], { on: 1 }), null);
  assert.equal(karte('2027-02-10', [], { hide: 1 }), null);
});
test('Ein Training pro Tag zählt, nur im Zeitraum und nicht im Voraus', () => {
  assert.match(karte('2027-02-10', ['2027-01-31', '2027-02-01', '2027-02-01', '2027-02-10', '2027-02-11'], { on: 1 }), /2 von 12 Trainings · Noch 19 Tage/);
  assert.match(karte('2027-02-28', feb(11), { on: 1 }), /11 von 12 Trainings · Letzter Tag/);
  assert.match(karte('2027-02-28', feb(12), { on: 1 }), /geschafft/);
});
