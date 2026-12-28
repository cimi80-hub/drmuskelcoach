/* Bewertungsfenster in der iPhone-App (index.html, rvUse/rvAsk). Aufruf: node --test tests/bewertung.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const teil = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i > 0 && j > i, a); return html.slice(i, j); };
const start = teil('const IS_IOS_APP=', '/* Android: Die Vollversion');
const code = teil('const RV_FROM=', '/* Einmalige Bewertungsanfrage');
const store = (o = {}) => ({ o, getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = String(v); }, removeItem: k => { delete o[k]; } });

/* Ein App-Start. Speicher und sessionStorage kommen von außen, die Uhr läuft von Hand. */
function app(local, { session = store(), nativ = true, live = null, offen = false } = {}) {
  let zeit = 1e12, timer = null, sicht; const z = { fragen: 0, session };
  const P = nativ ? { requestReview: async () => { z.fragen++; } } : {};
  const doc = { hidden: false, documentElement: { classList: { add() {} } }, activeElement: null, querySelector: () => null, elementFromPoint: () => ({ position: z.offen ? 'fixed' : 'static' }), addEventListener: (n, f) => { sicht = f; } };
  z.offen = offen;
  const w = { localStorage: local, sessionStorage: session, document: doc, location: { search: '?app=ios' }, URLSearchParams, LIVE: live, innerWidth: 390, innerHeight: 844, getComputedStyle: e => e, WB: () => P,
    Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' }, Date: { now: () => zeit }, setTimeout: f => { timer = f; return 1; }, clearTimeout: () => { timer = null; } };
  w.window = w; vm.createContext(w); vm.runInContext(start + code, w);
  z.warten = () => { const f = timer; timer = null; if (f) f(); };
  z.weg = min => { doc.hidden = true; sicht(); zeit += min * 60000; doc.hidden = false; sicht(); z.warten(); };
  z.warten(); return z;
}
test('Neue App: ab der 4. Nutzung, danach bei jeder', () => {
  const l = store(); assert.deepEqual([1, 2, 3, 4, 5, 6].map(() => app(l).fragen), [0, 0, 0, 1, 1, 1]);
});
test('Bisherige Nutzer werden nicht gefragt', () => {
  for (const alt of [{ mc_ios_app: '1' }, { mc_log: '{}' }]) { const l = store(alt); for (let i = 0; i < 6; i++) assert.equal(app(l).fragen, 0); }
});
test('Neu laden zählt nicht, Rückkehr erst nach 30 Minuten', () => {
  const l = store(), a = app(l); app(l, { session: a.session }); a.weg(5); assert.equal(l.o.mc_rv_n, '1');
  a.weg(31); a.weg(40); assert.equal(a.fragen, 0); a.weg(31); assert.equal(a.fragen, 1); a.weg(2); assert.equal(a.fragen, 1);
});
test('Wartet, solange ein Fenster offen ist oder ein Training läuft', () => {
  const a = app(store({ mc_ios_app: '1', mc_rv_n: '3' }), { offen: true }); a.warten(); assert.equal(a.fragen, 0); a.offen = false; a.warten(); assert.equal(a.fragen, 1);
  assert.equal(app(store({ mc_ios_app: '1', mc_rv_n: '3' }), { live: {} }).fragen, 0);
});
test('Ältere App-Version ohne Bewertungsfenster zählt nur', () => {
  const l = store(); for (let i = 0; i < 4; i++) assert.equal(app(l, { nativ: false }).fragen, 0); assert.equal(app(l).fragen, 1);
});
