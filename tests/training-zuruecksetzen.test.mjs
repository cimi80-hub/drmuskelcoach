/* Uhr-Training aus „Live heute“ nehmen (index.html, hkSkips … hsRefresh). Aufruf: node --test tests/training-zuruecksetzen.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const i = html.indexOf('const HS={steps:null'), code = html.slice(i, html.indexOf('setTimeout(()=>hsRefresh(true),300)', i));
const T = (h, m = 0, tag = 28) => new Date(2026, 11, tag, h, m), KRAFT = { s: +T(10, 30), e: +T(11, 30) };

/* Health mit Kalorien-Messungen [Zeit, kcal]; rechnet wie das Plugin: Beginn im Zeitraum, Töpfe je Stunde oder Tag */
function app(kcal, { workouts = [], skip = [], log = [] } = {}) {
  const z = { kaputt: false, kcal }, o = { mc_hk_auth2: '1', mc_hk_skip: JSON.stringify(skip) };
  const H = {
    requestAuthorization: async () => {},
    queryAggregated: async q => { if (q.dataType !== 'calories') return { samples: [] }; if (z.kaputt && q.startDate === new Date(KRAFT.s).toISOString()) throw Error('Health');
      const b = {}; for (const [t, v] of z.kcal) if (t >= new Date(q.startDate) && t < new Date(q.endDate)) { const k = +new Date(t.getFullYear(), t.getMonth(), t.getDate(), q.bucket === 'hour' ? t.getHours() : 0); b[k] = (b[k] || 0) + v; }
      return { samples: Object.entries(b).map(([k, value]) => ({ startDate: new Date(+k).toISOString(), value })) }; },
    readSamples: async q => ({ samples: q.dataType === 'exerciseTime' ? [{ startDate: T(9).toISOString(), value: 5 }, { startDate: T(11).toISOString(), value: 30 }] : [] }),
    queryWorkouts: async () => ({ workouts }),
  };
  const Uhr = class extends Date { constructor(...a) { a.length ? super(...a) : super(+T(15)); } static now() { return +T(15); } };
  const w = { localStorage: { getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = String(v); } }, document: { addEventListener() {} }, Date: Uhr, IS_IOS_APP: true, prof: { stepsAuto: true }, view: '', LOC: 'de-DE',
    LOG: log, tr: x => x, saveLog() {}, renderSummary() { z.start = (z.start || 0) + 1; }, confirm: () => z.ja !== false, ymd: d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`, LX: d => d, esc: x => x, fmt: String, toast2() {}, renderLiveDay() {}, renderTodayFood() {}, mcSaveBedarf() {}, calc: () => ({ kcal: 2000, tdee: 2000, bmr: 1500, carbs: 200, parts: { waage: 0 } }), Capacitor: { Plugins: { Health: H } } };
  w.window = w; vm.createContext(w); vm.runInContext(code + ';window.HS=HS;window.HL=HL;window.HW=HW;', w); return Object.assign(z, { w, o });
}
const TAG = [[T(9), 50], [T(10, 10), 20], [T(10, 40), 200], [T(11, 15), 150], [T(12), 30]];

test('Zurücksetzen nimmt nur die Kalorien des Trainings heraus und lässt sich zurücknehmen', async () => {
  const { w, o } = app(TAG); await w.hsRefresh(true); assert.equal(w.HS.active, 450); assert.equal(w.HS.exMin, 35);
  await w.hkToggle(KRAFT.s, KRAFT.e);
  assert.equal(w.HS.active, 100); assert.equal(w.HL.aHours[10], 20); assert.equal(w.HL.aHours[11], 0); assert.equal(w.HL.aDays[6], 100); assert.equal(w.HS.exMin, 5);
  assert.equal(w.todayK().kcal, 1750); assert.equal(JSON.parse(o.mc_hk_cache).hs.active, 100);
  await w.hkToggle(KRAFT.s, KRAFT.e); assert.equal(w.HS.active, 450);
});
test('Überschneidungen und später in Health gelöschte Trainings werden nicht doppelt abgezogen', async () => {
  const a = app(TAG, { skip: [KRAFT, { s: +T(11), e: +T(11, 45) }] }); await a.w.hsRefresh(true); assert.equal(a.w.HS.active, 100);
  a.kcal = [[T(9), 50], [T(10, 10), 20], [T(12), 30]]; await a.w.hsRefresh(true); assert.equal(a.w.HS.active, 100);
});
test('Gestern zurückgesetzt: heute unverändert, Wochenansicht bereinigt, nach 7 Tagen vergessen', async () => {
  const a = app([...TAG, [T(18, 5, 27), 300], [T(20, 0, 27), 40]], { skip: [{ s: +T(18, 0, 27), e: +T(19, 0, 27) }, { s: +T(8, 0, 20), e: +T(9, 0, 20) }] });
  await a.w.hsRefresh(true); assert.equal(a.w.HS.active, 450); assert.equal(a.w.HL.aDays[5], 40); assert.equal(a.w.hkSkips().length, 1);
});
test('Antwortet Health nicht, bleibt der bereinigte Wert stehen', async () => {
  const a = app(TAG, { skip: [KRAFT] }); await a.w.hsRefresh(true); a.kaputt = true; await a.w.hsRefresh(true); assert.equal(a.w.HS.active, 100);
});
test('Liste: erst nach dem Antippen, auch für in der App gelöschte Trainings', async () => {
  const a = app(TAG, { workouts: [{ workoutType: 'strengthTraining', startDate: new Date(KRAFT.s).toISOString(), endDate: new Date(KRAFT.e).toISOString(), totalEnergyBurned: 350.4, sourceName: 'Watch' }] });
  await a.w.hsRefresh(true); assert.equal(a.w.HW.list, null); assert.match(a.w.hkResetHTML(), /data-hkshow/);
  await a.w.hkShow(); assert.match(a.w.hkResetHTML(), /Krafttraining<\/b><small>10:30–11:30 · 350 kcal · Watch.*>Zurücksetzen</);
  await a.w.hkToggle(KRAFT.s, KRAFT.e); assert.match(a.w.hkResetHTML(), /hkrow off.*Wieder mitzählen/);
});
const EINTRAG = () => ({ date: '2026-12-28', name: 'Test', ts: KRAFT.e, mins: 60, kcal: 1043, live: 7, sets: {} });
test('Gespeichertes Training löschen nimmt auch die Uhr-Kalorien heraus, ohne Erlaubnis für Trainings', async () => {
  const log = [EINTRAG()], a = app(TAG, { log }); assert.match(a.w.hkResetHTML(), /Test.*60 min · 1043 kcal.*Löschen/);
  a.ja = false; assert.equal(await a.w.hkDelLog(KRAFT.e), false); assert.equal(log.length, 1);
  a.ja = true; assert.equal(await a.w.hkDelLog(KRAFT.e), true); assert.equal(log.length, 0); assert.equal(a.w.HS.active, 100); assert.equal(a.start, 1); assert.ok(a.w.logIsGone(7));
  assert.match(a.w.hkResetHTML(), /Zurückgesetzt<\/b><small>10:30–11:30.*Wieder mitzählen/);
  await a.w.hkToggle(KRAFT.s, KRAFT.e); assert.equal(a.w.HS.active, 450);
});
test('Uhr misst etwas länger als der Eintrag: ganzes Health-Training wird zurückgesetzt', async () => {
  const lang = { s: +T(10), e: +T(11, 31) }, a = app(TAG, { log: [EINTRAG()], workouts: [{ workoutType: 'strengthTraining', startDate: new Date(lang.s).toISOString(), endDate: new Date(lang.e).toISOString() }] });
  await a.w.hkShow(); await a.w.hkDelLog(KRAFT.e); assert.equal(a.w.HS.active, 80); assert.match(a.w.hkResetHTML(), /hkrow off.*Wieder mitzählen/);
  await a.w.hkToggle(lang.s, lang.e); assert.equal(a.w.HS.active, 450);
});
test('Am iPhone verworfen: Kalorien der Uhr zählen nicht mehr, lässt sich zurücknehmen', async () => {
  const a = app(TAG); await a.w.hsRefresh(true); assert.equal(a.w.HS.active, 450);
  a.w.hkDrop(+T(10, 30)); await new Promise(r => setTimeout(r, 5)); assert.equal(a.w.HS.active, 70); // 10:30 bis jetzt (15 Uhr)
  assert.match(a.w.hkResetHTML(), /Zurückgesetzt<\/b><small>10:30–15:00.*Wieder mitzählen/);
  await a.w.hkToggle(+T(10, 30), +T(15)); assert.equal(a.w.HS.active, 450);
});
