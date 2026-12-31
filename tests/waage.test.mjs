/* Körperwaage über Apple Health (index.html, WG_APPS … wgCard, dazu calc). Aufruf: node --test tests/waage.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const teil = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i > 0 && j > i, a); return html.slice(i, j); };
const code = teil('const kcalMin=', 'function readForm()') + teil('const WG_APPS=', 'setTimeout(()=>wgSync(),900)') + html.match(/^const (parseD|addD)=.*$/gm).join('\n');
const TAG = 864e5, HEUTE = +new Date(2027, 0, 31, 12);

function app(prof, werte = {}, { alt = false, body = [] } = {}) {
  const z = { jetzt: HEUTE, werte, anfragen: [], toast: [] }, o = {};
  class D extends Date { constructor(...a) { a.length ? super(...a) : super(z.jetzt); } static now() { return z.jetzt; } }
  const H = { bodySamples: async q => { z.anfragen.push(q); const f = l => (l || []).filter(x => x.t >= q.start); return { weight: f(z.werte.weight), fat: f(z.werte.fat), lean: f(z.werte.lean) }; } };
  const w = { Date: D, localStorage: { getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = String(v); } }, document: { activeElement: null }, IS_IOS_APP: true,
    Capacitor: { Plugins: { Health: H }, PluginHeaders: [{ name: 'Health', methods: alt ? [{ name: 'saveWorkout' }] : [{ name: 'bodySamples' }] }] },
    prof: { sex: 'm', age: '35', h: '180', w: '95', goal: 'def', tempo: '0.5', steps: '5000', job: 'sitz', ...prof }, BODY: body, SCHED: { wd: [1, 3, 5] }, plan: { days: [] }, kcalDay: () => 0, view: '', MC: { pro: true },
    ymd: d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, fd1: v => String(Math.round(v * 10) / 10).replace('.', ','), LX: d => d, esc: x => x, fmtD: String,
    $: () => null, saveProf() { o.mc_prof = JSON.stringify(w.prof); }, saveBody() {}, mcSaveBedarf(r) { z.bedarf = r; }, calcToday: p => w.calc(p), toast2: t => z.toast.push(t), renderProg() {}, renderSummary() {} };
  w.window = w; vm.createContext(w); vm.runInContext(code, w); return Object.assign(z, { w, o, S: () => JSON.parse(o.mc_waage || '{}') });
}
const m = (tage, v, std = 7) => ({ t: +new Date(2027, 0, 31 + tage, std), v, src: 'Waage' });

test('Verbinden übernimmt Werte in Verlauf und Profil, das Defizit von 400 kcal bleibt', async () => {
  const a = app({}, { weight: [m(-1, 91.04), m(0, 90.26)], fat: [m(0, 0.214)], lean: [m(0, 70.9)] }), vor = a.w.calc(a.w.prof);
  assert.equal(await a.w.wgSync(), false); assert.equal(a.anfragen.length, 0);
  await a.w.wgSync(true); const r = a.w.calc(a.w.prof);
  assert.equal(a.w.prof.w, '90.3'); assert.deepEqual([a.w.BODY[1].kf, a.w.BODY[1].mm, a.w.BODY.length], [21.4, 70.9, 2]);
  assert.equal(r.adj, -400); assert.ok(r.tdee < vor.tdee); assert.equal(a.bedarf.kcal, r.kcal); assert.match(a.toast[0], /90,3 kg/);
});
test('Alte App-Version: keine Anzeige, keine Abfrage', async () => {
  const a = app({}, { weight: [m(0, 90)] }, { alt: true }); assert.equal(a.w.wgCard(), ''); assert.equal(await a.w.wgSync(true), false); assert.equal(a.anfragen.length, 0);
});
test('Von Hand Eingetragenes bleibt, Gelöschtes kommt nicht zurück, neue Messung am selben Tag schon', async () => {
  const a = app({}, { weight: [m(-1, 90), m(0, 60)] }, { body: [{ date: '2027-01-30', w: 92 }] }); await a.w.wgSync(true);
  assert.equal(a.w.BODY[0].w, 92); a.w.wgDel('2027-01-31'); a.w.BODY = a.w.BODY.slice(0, 1);
  a.jetzt += 6e4; await a.w.wgSync(true); assert.equal(a.w.BODY.length, 1);
  a.werte.weight.push({ t: a.jetzt + 6e4, v: 89.5, src: 'Waage' }); a.jetzt += 12e4; await a.w.wgSync(true); assert.equal(a.w.BODY[1].w, 89.5); assert.equal(a.w.prof.w, '89.5');
});
test('Alte Messung überschreibt das Profil nicht', async () => {
  const a = app({}, { weight: [m(-60, 99)] }); await a.w.wgSync(true); assert.equal(a.w.prof.w, '95'); assert.equal(a.w.BODY.length, 1);
});
/* Körper, dessen wahrer Umsatz um „fehler“ kcal vom errechneten abweicht und der genau das Tagesziel isst; die Waage schwankt */
async function verlauf(prof, fehler, tage) {
  const a = app(prof, { weight: [] }); let kg = +a.w.prof.w; const ks = [];
  for (let i = 0; i < tage; i++) {
    a.werte.weight.push({ t: a.jetzt - 5 * 36e5, v: kg + Math.sin(i * 2.4) * 0.3, src: 'Waage' }); await a.w.wgSync(true);
    const r = a.w.calc(a.w.prof); kg -= (r.tdee - r.parts.waage + fehler - r.kcal) / 7700; ks.push(a.S().k || 0); a.jetzt += TAG;
  }
  return { a, ks, kg, r: a.w.calc(a.w.prof) };
}
test('Waage fällt zu langsam oder zu schnell: Umsatz wird wöchentlich in Schritten bis 100 kcal angepasst', async () => {
  const l = await verlauf({}, -200, 84); assert.ok(l.ks.slice(0, 13).every(k => k === 0)); assert.ok(l.ks.at(-1) <= -100 && l.ks.at(-1) >= -300, l.ks.at(-1)); assert.equal(l.r.adj, -400);
  for (let i = 1; i < l.ks.length; i++) { assert.ok(Math.abs(l.ks[i] - l.ks[i - 1]) <= 100); if (l.ks[i] !== l.ks[i - 1]) assert.ok(l.ks.slice(Math.max(0, i - 6), i).every(k => k === l.ks[i - 1])); }
  const s = await verlauf({ goal: 'ab' }, 200, 84); assert.ok(s.ks.at(-1) >= 100, s.ks.at(-1));
  const g = await verlauf({}, 0, 84); assert.ok(Math.abs(g.ks.at(-1)) <= 100, g.ks.at(-1));
});
test('Grenzen: nie unter die Mindestkalorien, nicht unter 18, nicht bei anderem Ziel', async () => {
  const f = { sex: 'w', w: '50', h: '155', age: '60', steps: '2000' };
  for (const goal of ['def', 'ab']) { const x = app({ ...f, goal }, {}); const vor = x.w.calc(x.w.prof).kcal; x.o.mc_waage = JSON.stringify({ on: true, k: -300, kk: goal === 'ab' ? 'ab0.5' : 'def' }); assert.ok(x.w.calc(x.w.prof).kcal >= Math.min(vor, 1200), goal); }
  const y = app({ age: '17' }); y.o.mc_waage = JSON.stringify({ on: true, k: -200, kk: 'def' }); assert.equal(y.w.calc(y.w.prof).parts.waage, 0);
  const z = app({ goal: 'aufbau' }); z.o.mc_waage = JSON.stringify({ on: true, k: -200, kk: 'def' }); assert.equal(z.w.calc(z.w.prof).parts.waage, 0);
});
test('Heute von Hand eingetragen, danach gewogen: die Waage zählt; später von Hand korrigiert: der Handwert bleibt', async () => {
  const a = app({}, { weight: [m(0, 90)] }, { body: [{ date: '2027-01-31', w: 95 }] }); await a.w.wgSync(true); assert.equal(a.w.BODY[0].w, 90); assert.equal(a.w.prof.w, '90');
  const b = app({}, { weight: [m(0, 90)] }, { body: [{ date: '2027-01-31', w: 95, m: HEUTE - 6e4 }] }); await b.w.wgSync(true); assert.equal(b.w.BODY[0].w, 95); assert.match(b.w.wgCard(), /90 kg/);
});
test('Verbunden ohne Werte: Karte und Hinweis sagen, was fehlt', async () => {
  const a = app({}, {}); await a.w.wgSync(true); assert.match(a.w.wgCard(), /liefert der App noch kein Gewicht/); assert.match(a.toast[0], /noch kein Gewicht/);
  a.werte.weight = [m(0, 90)]; await a.w.wgSync(true); assert.doesNotMatch(a.w.wgCard(), /noch kein Gewicht/); assert.equal(a.w.prof.w, '90');
});
