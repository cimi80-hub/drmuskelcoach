/* Körperwaage über Apple Health (index.html, WG_APPS … wgCard, dazu calc). Aufruf: node --test tests/waage.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const teil = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i > 0 && j > i, a); return html.slice(i, j); };
const code = teil('const kcalMin=', 'function readForm()') + teil('const WG_APPS=', 'setTimeout(()=>{ wgSync(); wgBtStart(); },900)') + html.match(/^const (parseD|addD)=.*$/gm).join('\n');
const TAG = 864e5, HEUTE = +new Date(2027, 0, 31, 12);

function app(prof, werte = {}, { alt = false, body = [] } = {}) {
  const z = { jetzt: HEUTE, werte, anfragen: [], toast: [], timer: [], ble: [] }, o = {};
  class D extends Date { constructor(...a) { a.length ? super(...a) : super(z.jetzt); } static now() { return z.jetzt; } }
  const H = { bodySamples: async q => { z.anfragen.push(q); const f = l => (l || []).filter(x => x.t >= q.start); return { weight: f(z.werte.weight), fat: f(z.werte.fat), lean: f(z.werte.lean) }; } };
  const w = { Date: D, localStorage: { getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = String(v); } }, setTimeout: f => { z.timer.push(f); return z.timer.length; }, clearTimeout() {}, numDE: v => parseFloat(String(v || '').replace(',', '.')), WB: () => w.Capacitor.Plugins.WatchBridge, document: { activeElement: null, hidden: false }, IS_IOS_APP: true,
    Capacitor: { Plugins: { Health: H, WatchBridge: { addListener: (n, f) => { z.waage = f; }, scaleStart: async o => { z.ble.push(o); }, scaleStop: async () => { z.ble.push('stop'); } } }, PluginHeaders: [{ name: 'WatchBridge', methods: [{ name: alt ? 'start' : 'scaleStart' }] }, { name: 'Health', methods: alt ? [{ name: 'saveWorkout' }] : [{ name: 'bodySamples' }] }] },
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
/* Pakete einer Renpho-Waage nachbauen: 55 AA, Befehl, Länge, Inhalt, Prüfsumme */
const paket = (cmd, ...p) => { const b = [0x55, 0xAA, cmd, p.length >> 8, p.length & 255, ...p]; b.push(b.reduce((x, y) => x + y, 0) & 255); return b.map(x => x.toString(16).padStart(2, '0')).join(''); };
const u32 = n => [n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255];
const mess = (kg, st) => paket(0x14, st, ...u32(Math.round(kg * 100)), 1, 0xF4), alt = (kg, s) => paket(0x15, ...u32(Math.round(kg * 100)), 1, 0xF4, ...u32(s), 0, 0);

test('Bluetooth: fertiges Gewicht geht ohne Health ins Profil, auch zerstückelt und nach Datenmüll', () => {
  const a = app(); a.w.wgBtStart(); assert.equal(a.ble.length, 0); a.w.wgBtStart(true); assert.equal(JSON.stringify(a.ble[0]), '{"models":[3]}');
  a.waage({ state: 'ready' }); a.waage({ hex: 'ff55' + mess(40, 0) }); assert.match(a.w.wgBtHTML(), /40 kg/); assert.equal(a.w.BODY.length, 0);
  const x = mess(93.45, 1); a.waage({ hex: '55aa14ff' }); a.waage({ hex: x.slice(0, 10) }); a.waage({ hex: x.slice(10) });
  assert.equal(a.w.BODY.length, 1); assert.equal(a.w.prof.w, '93.5'); assert.equal(a.w.calc(a.w.prof).adj, -400); assert.ok(a.w.wgOn()); assert.match(a.w.wgCard(), /93,5 kg.*Renpho · Bluetooth/s);
  a.waage({ hex: mess(80, 1).replace(/..$/, '00') }); assert.equal(a.w.prof.w, '93.5');
});
test('Bluetooth: andere Person wird erst gefragt', () => {
  const a = app(); a.w.wgBtStart(true); a.waage({ hex: mess(62.3, 1) }); assert.equal(a.w.prof.w, '95'); assert.equal(a.w.BODY.length, 0); assert.match(a.w.wgCard(), /62,3 kg.*Warst du das/s);
  a.w.wgBtPend(false); assert.doesNotMatch(a.w.wgCard(), /Warst du das/); a.waage({ hex: alt(62.3, 5) }); assert.equal(a.S().pend, undefined);
  a.jetzt += 6e5; a.waage({ hex: mess(62.3, 1) }); a.w.wgBtPend(true); assert.equal(a.w.prof.w, '62.3');
});
test('Bluetooth: kurz vorher gespeicherte Messung zählt einmal, ältere nicht; Health vom Morgen überschreibt nichts', async () => {
  const a = app({}, { weight: [m(0, 96)] }); a.w.wgBtStart(true); a.waage({ hex: alt(94, 7200) }); assert.equal(a.w.BODY.length, 0);
  a.waage({ hex: alt(94.2, 60) + alt(94.2, 61) }); assert.equal(a.w.prof.w, '94.2'); assert.equal(a.toast.length, 1);
  await a.w.wgSync(true); assert.equal(a.w.BODY[0].w, 94.2); assert.equal(a.S().lw.v, 94.2);
});
test('Bluetooth: ohne passende App-Version kein Knopf; Trennen beendet die Suche', () => {
  assert.equal(app({}, {}, { alt: true }).w.wgBt(), null);
  const a = app(); a.w.wgPick('renpho'); assert.match(a.w.wgCard(), /Direkt per Bluetooth verbinden/); a.w.wgPick('withings'); assert.doesNotMatch(a.w.wgCard(), /Bluetooth verbinden/);
  a.w.wgBtStart(true); a.w.wgOff(); assert.equal(a.ble.at(-1), 'stop'); assert.equal(a.w.wgOn(), false); a.ble.length = 0; a.w.wgBtStart(); assert.equal(a.ble.length, 0);
});

test('Markenliste: jede Marke einzeln, Hume mit Hinweis, ohne Bluetooth keine Gruppen', () => {
  const a = app(); a.w.wgPick('hume'); const h = a.w.wgCard(); assert.match(h, /<optgroup label="Direkt per Bluetooth"><option value="renpho" >RENPHO<\/option><\/optgroup>/); assert.match(h, /Hume Health<\/b>/); assert.match(h, /Connected Apps/);
  const v = [...h.matchAll(/<option value="([^"]*)"/g)].map(m => m[1]); assert.equal(new Set(v).size, v.length); assert.equal(v.length, 25);
  const b = app({}, {}, { alt: true }); b.w.wgPick('beurer'); assert.doesNotMatch(b.w.wgCard(), /optgroup|Connected Apps/);
});
