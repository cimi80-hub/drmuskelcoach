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
  const w = { Date: D, localStorage: { getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = String(v); } }, setTimeout: f => { z.timer.push(f); return z.timer.length; }, clearTimeout() {}, numDE: v => parseFloat(String(v || '').replace(',', '.')), WB: () => w.Capacitor.Plugins.WatchBridge, document: { activeElement: null, hidden: false }, IS_IOS_APP: true, IS_ANDROID: false, navigator: {}, Uint8Array,
    Capacitor: { Plugins: { Health: H, WatchBridge: { addListener: (n, f) => { z.waage = f; }, scaleStart: async o => { z.ble.push(o); }, scaleStop: async () => { z.ble.push('stop'); }, scaleConnect: async o => { z.ble.push(o); return { ok: true }; }, scaleWrite: async o => { z.ble.push(o); } } }, PluginHeaders: [{ name: 'WatchBridge', methods: [{ name: alt ? 'scaleStart' : 'scaleConnect' }] }, { name: 'Health', methods: alt ? [{ name: 'saveWorkout' }] : [{ name: 'bodySamples' }] }] },
    prof: { sex: 'm', age: '35', h: '180', w: '95', goal: 'def', tempo: '0.5', steps: '5000', job: 'sitz', ...prof }, BODY: body, SCHED: { wd: [1, 3, 5] }, plan: { days: [] }, kcalDay: () => 0, view: '', MC: { pro: true },
    ymd: d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, fd1: v => String(Math.round(v * 10) / 10).replace('.', ','), LX: d => d, esc: x => x, fmtD: String,
    $: () => null, saveProf() { o.mc_prof = JSON.stringify(w.prof); }, saveBody() {}, mcSaveBedarf(r) { z.bedarf = r; }, calcToday: p => w.calc(p), toast2: t => z.toast.push(t), renderProg() {}, renderWaage() {}, renderSummary() {} };
  w.window = w; vm.createContext(w); vm.runInContext(code, w); return Object.assign(z, { w, o, S: () => JSON.parse(o.mc_waage || '{}') });
}
/* Waage der Marke finden und verbinden */
const an = (a, app, ad, ch = []) => { a.w.wgPick(app); a.w.wgBtStart(true); a.waage({ ad: { id: 'x', ...ad } }); a.waage({ state: 'found' }); a.waage({ state: 'ready', ch }); return a; };
const RP = { n: 'RENPHO', m: '101a00040003aabbccddeeff' };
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
  const a = app(); a.w.wgBtStart(); assert.equal(a.ble.length, 0); an(a, 'renpho', RP); assert.equal(JSON.stringify(a.ble[1]), '{"id":"x","notify":["2A10"]}'); assert.equal(a.ble.length, 2); a.waage({ hex: 'ff55' + mess(40, 0) }); assert.match(a.w.wgBtHTML(), /40 kg/); assert.equal(a.w.BODY.length, 0);
  const x = mess(93.45, 1); a.waage({ hex: '55aa14ff' }); a.waage({ hex: x.slice(0, 10) }); a.waage({ hex: x.slice(10) });
  assert.equal(a.w.BODY.length, 1); assert.equal(a.w.prof.w, '93.5'); assert.equal(a.w.calc(a.w.prof).adj, -400); assert.ok(a.w.wgOn()); assert.match(a.w.wgCard(), /93,5 kg.*RENPHO · Bluetooth/s);
  a.waage({ hex: mess(80, 1).replace(/..$/, '00') }); assert.equal(a.w.prof.w, '93.5');
});
test('Bluetooth: andere Person wird erst gefragt', () => {
  const a = an(app(), 'renpho', RP); a.waage({ hex: mess(62.3, 1) }); assert.equal(a.w.prof.w, '95'); assert.equal(a.w.BODY.length, 0); assert.match(a.w.wgCard(), /62,3 kg.*Warst du das/s);
  a.w.wgBtPend(false); assert.doesNotMatch(a.w.wgCard(), /Warst du das/); a.waage({ hex: alt(62.3, 5) }); assert.equal(a.S().pend, undefined);
  a.jetzt += 6e5; an(a, 'renpho', RP); a.waage({ hex: mess(62.3, 1) }); a.w.wgBtPend(true); assert.equal(a.w.prof.w, '62.3');
});
test('Bluetooth: kurz vorher gespeicherte Messung zählt einmal, ältere nicht; Health vom Morgen überschreibt nichts', async () => {
  const a = app({}, { weight: [m(0, 96)] }); an(a, 'renpho', RP); a.waage({ hex: alt(94, 7200) }); assert.equal(a.w.BODY.length, 0);
  a.waage({ hex: alt(94.2, 60) + alt(94.2, 61) }); assert.equal(a.w.prof.w, '94.2'); assert.equal(a.toast.length, 1);
  await a.w.wgSync(true); assert.equal(a.w.BODY[0].w, 94.2); assert.equal(a.S().lw.v, 94.2);
});
test('Bluetooth: ohne passende App-Version kein Knopf; Trennen beendet die Suche', () => {
  assert.equal(app({}, {}, { alt: true }).w.wgBt(), null);
  const a = app(); a.w.wgPick('renpho'); assert.match(a.w.wgCard(), /Direkt per Bluetooth verbinden/); a.w.wgPick('withings'); assert.doesNotMatch(a.w.wgCard(), /Bluetooth verbinden/);
  a.w.wgBtStart(true); a.w.wgOff(); assert.equal(a.ble.at(-1), 'stop'); assert.equal(a.w.wgOn(), false); a.ble.length = 0; a.w.wgBtStart(); assert.equal(a.ble.length, 0);
});

test('Markenliste: jede Marke einzeln, Hume mit Hinweis, ohne Bluetooth keine Gruppen', () => {
  const a = app(); a.w.wgPick('hume'); const h = a.w.wgCard(); assert.match(h, /<optgroup label="Direkt per Bluetooth"><option value="renpho" >RENPHO<\/option>.*<option value="hume" selected>Hume Body Pod<\/option>.*<\/optgroup><optgroup label="Über Apple Health"><option value="garmin"/); assert.match(h, /Hume Health<\/b>/); assert.match(h, /Connected Apps/);
  const v = [...h.matchAll(/<option value="([^"]*)"/g)].map(m => m[1]); assert.equal(new Set(v).size, v.length); assert.equal(v.length, 28);
  const b = app({}, {}, { alt: true }); b.w.wgPick('beurer'); assert.doesNotMatch(b.w.wgCard(), /optgroup|Connected Apps/);
});

/* Marken ohne echte Waage hier: Pakete nach den öffentlichen Beschreibungen der Formate */
const hx = b => b.map(x => (x & 255).toString(16).padStart(2, '0')).join(''), sum = (b, i = 0) => b.slice(i).reduce((x, y) => x + y, 0) & 255, xor = (b, i = 0) => b.slice(i).reduce((x, y) => x ^ y, 0);
test('Hume: startet mit Profil, wartet auf das fertige Gewicht und fragt bei fremdem Gewicht', () => {
  const a = an(app({ w: '64' }), 'hume', { n: '', s: ['FFF0'], m: 'aabbccddeeff' }, ['FFF1', 'FFF2', 'FFF4']);
  assert.equal(JSON.stringify(a.ble[1]), '{"id":"x","notify":["FFF4","FFF2"]}'); assert.equal(JSON.stringify(a.ble[2]), JSON.stringify({ to: 'FFF1', hex: hx([0xFE, 1, 1, 1, 180, 35, 1, 1 ^ 1 ^ 1 ^ 180 ^ 35 ^ 1]) }));
  a.waage({ hex: 'cf0000ce18000000010119', ch: 'FFF4' }); assert.match(a.w.wgBtHTML(), /63,5 kg/); assert.equal(a.w.BODY.length, 0);
  a.waage({ hex: 'cf0000ce18000000010019', ch: 'FFF4' }); assert.equal(a.w.BODY.length, 0);
  a.waage({ hex: 'cf0000ce18000000010018', ch: 'FFF4' }); assert.equal(a.w.prof.w, '63.5'); assert.match(a.w.wgCard(), /Hume Body Pod · Bluetooth/);
  a.waage({ hex: 'cf0000ce18000000010018', ch: 'FFF4' }); assert.equal(a.toast.length, 1);
});
test('CF ohne Fertig-Zeichen: erst nach drei Sekunden Ruhe', () => {
  const a = an(app(), 'eufy', { n: 'eufy T9146' }, ['FFF1', 'FFF4']); assert.match(a.ble[2].hex, /^fd37/); assert.match(a.ble[3].hex, /^f1/);
  const p = kg => { const b = [0xCF, 0, 0, kg * 100 & 255, kg * 100 >> 8, 0, 0, 0, 1, 1]; b.push(xor(b)); return { hex: hx(b), ch: 'FFF4' }; };
  a.waage(p(94)); a.jetzt += 2000; a.waage(p(94)); assert.equal(a.w.BODY.length, 0); a.waage(p(94.5)); a.jetzt += 2000; a.waage(p(94.5)); assert.equal(a.w.BODY.length, 0); a.jetzt += 1100; a.waage(p(94.5)); assert.equal(a.w.prof.w, '94.5');
});
test('QN: beantwortet die Fragen der Waage, löscht nie Nutzer, liest das feste Gewicht', () => {
  const a = an(app(), 'arboleaf', { n: 'QN-Scale', s: ['FFE0'] }, ['FFE1', 'FFE3']), q = (...b) => a.waage({ hex: hx([...b, sum(b)]), ch: 'FFE1' });
  q(0x12, 15, 0x21, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0); q(0x14, 5, 0x21, 0); q(0x21, 5, 0x21, 0);
  assert.deepEqual(a.ble.slice(2).map(x => x.to + x.hex.slice(0, 6)), ['FFE3130921', 'FFE3200821', 'FFE3220621']); assert.ok(a.ble.slice(2).every(x => sum(x.hex.match(/../g).map(y => parseInt(y, 16)).slice(0, -1)) === parseInt(x.hex.slice(-2), 16)));
  q(0x10, 11, 0x21, 9430 >> 8, 9430 & 255, 0, 0, 0, 0, 0); assert.equal(a.w.BODY.length, 0); q(0x10, 11, 0x21, 9430 >> 8, 9430 & 255, 1, 1, 0xF4, 1, 0xF4); assert.equal(a.w.prof.w, '94.3');
  assert.ok(!a.ble.some(x => /^a0/.test(x?.hex || '')));
});
test('Weitere Marken lesen ihr Gewicht', () => {
  const g = a => a.w.prof.w, w = (app0, ad) => { const a = app(); a.w.wgPick(app0); a.w.wgBtStart(true); a.waage({ ad: { id: 'x', ...ad } }); return a; };
  let a = an(app(), 'fitdays', { n: 'icomon' }, ['FFB1', 'FFB2']); const c = b => a.waage({ hex: hx([...b, sum(b, 2)]), ch: 'FFB2' }); assert.equal(a.ble.length, 8);
  c([0xAC, 2, 941 >> 8, 941 & 255, 0, 0, 0xCE]); assert.equal(a.w.BODY.length, 0); c([0xAC, 2, 941 >> 8, 941 & 255, 0, 0, 0xCA]); assert.equal(g(a), '94.1');
  a = an(app(), 'etekcity', { n: 'Etekcity Smart Fitness Scale' }); const e = [0xA5, 2, 1, 16, 0, 0, 1, 0x61, 0xA1, 0, 94200 & 255, 94200 >> 8 & 255, 94200 >> 16, 0, 0, 0, 0, 0, 0, 1, 0, 0]; e[5] = 255 - sum(e) & 255; a.waage({ hex: hx(e), ch: 'FFF1' }); assert.equal(g(a), '94.2');
  a = an(app(), 'sanitas', { n: 'SANITAS SBF70' }); assert.equal(a.ble[2].hex, 'e701'); a.waage({ hex: hx([0xE7, 0x58, 1, 1880 >> 8, 1880 & 255]) }); a.waage({ hex: hx([0xE7, 0x58, 0, 1880 >> 8, 1880 & 255]) }); assert.equal(g(a), '94');
  a = an(app(), 'yunmai', { n: 'YUNMAI-ISM' }); const y = [0x0D, 0x1E, 18, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 9410 >> 8, 9410 & 255, 1, 0xF4]; a.waage({ hex: hx([...y, xor(y, 1)]) }); assert.equal(g(a), '94.1');
  a = an(app(), 'medisana', { n: '0203B1' }); const md = (kg, t) => ({ hex: hx([0x1D, kg * 100 & 255, kg * 100 >> 8, 0xFE, 0, t & 255, t >> 8 & 255, t >> 16 & 255, t >>> 24]), ch: '8A21' }), s = Math.floor(HEUTE / 1000); a.waage(md(99, s - 9000)); assert.equal(a.w.BODY.length, 0); a.waage(md(94, s - 8)); assert.equal(g(a), '94');
  const r = 94.2 * 200; for (const [f, soll] of [[0x20, '94.2'], [0xA0, '95'], [0, '95']]) assert.equal(g(w('xiaomi', { n: 'MIBFS', d: { '181B': hx([2, f, 0, 0, 0, 0, 0, 0, 0, 0, 0, r & 255, r >> 8]) } })), soll);
  assert.equal(g(w('xiaomi', { n: 'MI SCALE2', d: { '181D': hx([0x22, r & 255, r >> 8, 0, 0, 0, 0, 0, 0, 0]) } })), '94.2');
  assert.equal(g(w('eufy', { n: 'eufy T9148', m: '48ff' + hx([1, 2, 3, 4, 5, 6, 0xCF, 0, 0, 9410 & 255, 9410 >> 8, 0, 0, 0, 0, 0, 0, 0, 0]) })), '94.1');
  assert.equal(g(w('eufy', { n: 'eufy T9130', m: '64aa' + hx([1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 5, 0, 9410 & 255, 9410 >> 8, 0, 0, 0, 0]) })), '94.1');
  assert.equal(g(w('etekcity', { n: '', m: 'd006' + hx([1, 1, 2, 3, 4, 5, 6, 0, 0, 0, 94200 & 255, 94200 >> 8 & 255, 1, 0, 0, 1, 0, 2, 3, 0]) })), '94.2');
  const ok = f => w('okok', { n: '', m: 'c011' + hx([9410 >> 8, 9410 & 255, 0x17, 0x70, 0x0A, 1, f, 1, 2, 3, 4, 5, 6]) }); assert.equal(g(ok(0x25)), '94.1'); assert.equal(g(ok(0x24)), '95');
  a = w('xiaomi', { n: 'Kopfhörer', m: '4c001005' }); assert.equal(a.ble.length, 1); assert.equal(a.w.BODY.length, 0);
});
test('Kommt nichts an, zeigt die Karte nach 30 Sekunden die empfangenen Daten', () => {
  const a = app(); a.w.wgPick('hume'); a.w.wgBtStart(true); a.waage({ ad: { id: 'y', n: 'Smart Scale', s: ['FFB0'], m: '0102' } }); assert.doesNotMatch(a.w.wgBtHTML(), /Foto/); a.jetzt += 31e3; assert.match(a.w.wgBtHTML(), /Foto von diesen Daten.*Smart Scale FFB0 0102/s); assert.equal(a.ble.length, 1);
});
test('Eigene Kachel: Zu- und Abnahme je Zeitraum', () => {
  const b = (t, w) => ({ date: t, w }), body = [b('2026-10-20', 95), b('2026-12-30', 93.5), b('2027-01-20', 92), b('2027-01-31', 91.4)];
  const a = app({ goal: 'ab' }, {}, { body }); vm.runInContext(teil('let WG_R=90', 'function renderWaage()') + ';this.wgDiff=wgDiff', a.w);
  const d = n => a.w.wgDiff(body, n, new Date(HEUTE)); assert.deepEqual([7, 30, 90, 0].map(d), [-0.6, -2.1, -3.6, -3.6]);
  /* ohne ältere oder ohne neue Messung keine Zahl */
  assert.equal(a.w.wgDiff(body.slice(3), 0, new Date(HEUTE)), null); assert.equal(a.w.wgDiff(body.slice(0, 3), 7, new Date(HEUTE)), null);
  const h = a.w.wgStat(); assert.match(h, /3,6 kg abgenommen/); assert.match(h, /<svg/); a.w.BODY = []; assert.equal(a.w.wgStat(), '');
  assert.match(html, /data-go="waage"/); assert.doesNotMatch(teil('function renderProg(){', "\n}\n"), /wgCard|bSave|photoBox/);
});
test('Nach einem Abbruch wird dieselbe Waage neu gesucht, Hume auch mit anderem Namen, alte App-Version bekommt einen Hinweis', () => {
  const a = an(app(), 'hume', { n: 'BP2', s: ['FFF0'] }), con = () => a.ble.filter(x => x && x.id).length; assert.equal(con(), 1);
  let n = 0; a.w.Capacitor.Plugins.WatchBridge.scaleStart = async () => { n++; }; a.timer.length = 0; a.waage({ state: 'gone' }); a.timer.forEach(f => f()); assert.equal(n, 1);
  a.waage({ state: 'scan' }); a.waage({ ad: { id: 'x', n: 'BP2', s: ['FFF0'] } }); assert.equal(con(), 2);
  assert.match(app({}, {}, {}).w.wgCard(), /Marke/);
  const b = app(); b.w.Capacitor.PluginHeaders.find(h => h.name === 'WatchBridge').methods = [{ name: 'scaleStart' }]; assert.match(b.w.wgCard(), /neueste App-Version/); assert.doesNotMatch(a.w.wgCard(), /neueste App-Version/);
});
/* Android: nachgestelltes Browser-Bluetooth mit den Kennungen {Dienst: [Kennungen]} */
function android(sv, { app: marke = 'hume', name = 'Body Pod', wahl } = {}) {
  const a = app(), w = a.w, lang = x => `0000${x.toLowerCase()}-0000-1000-8000-00805f9b34fb`, ch = {}, h = [], raus = []; let zu = 0, offen = 0;
  for (const s in sv) for (const c of sv[s]) ch[c] = { uuid: lang(c), properties: { notify: true, write: true }, startNotifications: async () => {}, writeValueWithResponse: async b => { assert.equal(offen, 0); offen++; await null; offen--; raus.push([c, [...b]]); } };
  const gatt = { connect: async () => ({ getPrimaryServices: async () => Object.keys(sv).map(s => ({ uuid: lang(s), getCharacteristics: async () => sv[s].map(c => ch[c]) })) }), disconnect() { zu++; } };
  const dev = { id: 'd', name, gatt, addEventListener: (n, f) => h.push(f) }, frage = [];
  Object.assign(w, { IS_IOS_APP: false, IS_ANDROID: true, renderWaage() {} }); delete w.Capacitor;
  w.navigator = { bluetooth: { requestDevice: async o => { frage.push(o); if (wahl) throw wahl; return dev; } } }; w.wgPick(marke);
  return Object.assign(a, { ch, raus, frage, weg: () => h.at(-1)(), zu: () => zu, sende: (c, ...b) => ch[c].oncharacteristicvaluechanged({ target: { value: new DataView(new Uint8Array(b).buffer) } }) });
}
const ruhig = () => new Promise(r => setImmediate(() => setImmediate(r)));
test('Android: Hume über den Browser verbinden, Gewicht kommt ins Profil, danach nur auf Fingertipp', async () => {
  const a = android({ FFF0: ['FFF1', 'FFF2', 'FFF4'] }), w = a.w; w.prof.w = '63'; w.wgBtStart(); assert.equal(a.frage.length, 0);
  assert.match(w.wgCard(), /Waage verbinden/); assert.doesNotMatch(w.wgCard(), /Apple Health|iPhone|Xiaomi/);
  w.wgBtStart(true); await ruhig(); assert.equal(a.frage.length, 1); assert.ok(a.frage[0].filters.some(f => f.services && f.services[0] === 0xFFF0)); assert.equal(a.S().bt, true);
  assert.equal(a.raus[0][0], 'FFF1'); assert.equal(a.raus[0][1][0], 0xFE);
  a.sende('FFF4', 0xcf, 0, 0, 0xce, 0x18, 0, 0, 0, 0, 1, 0x18); a.sende('FFF4', 0xcf, 0, 0, 0xce, 0x18, 0, 0, 0, 0, 1, 0x18); a.jetzt += 4e3; a.sende('FFF4', 0xcf, 0, 0, 0xce, 0x18, 0, 0, 0, 0, 1, 0x18);
  assert.equal(w.prof.w, '63.5'); assert.match(w.wgCard(), /63,5 kg/); a.timer.splice(0).forEach(f => f()); assert.ok(a.zu() > 0); assert.equal(a.frage.length, 1);
});
test('Android: Renpho am Dienst erkannt, Abbruch wird dreimal versucht, falsche oder keine Auswahl gemeldet', async () => {
  const a = android({ '1A10': ['2A10', '2A11'] }, { app: 'renpho', name: 'RENPHO' }); a.w.wgBtStart(true); await ruhig(); assert.equal(typeof a.ch['2A10'].oncharacteristicvaluechanged, 'function');
  for (let i = 0; i < 3; i++) { a.timer.length = 0; a.weg(); a.timer.splice(0).forEach(f => f()); await ruhig(); } assert.match(a.w.wgCard(), /abgebrochen/); assert.equal(a.frage.length, 1);
  const b = android({ '180A': ['2A29'] }, { app: 'hume' }); b.w.wgBtStart(true); await ruhig(); assert.match(b.w.wgCard(), /passt nicht zur gewählten Marke/); assert.ok(!b.S().bt);
  const c = android({}, { wahl: Object.assign(new Error(), { name: 'NotFoundError' }) }); c.w.wgBtStart(true); await ruhig(); assert.match(c.w.wgCard(), /Keine Waage ausgewählt/);
  assert.match(c.w.wgCard(), /Alle Bluetooth-Geräte zeigen/); vm.runInContext('WG_WEB.alle=true;wgBtStart(true)', c.w); await ruhig(); assert.equal(c.frage[1].acceptAllDevices, true); assert.equal(c.frage[1].filters, undefined);
  c.w.navigator = {}; assert.match(c.w.wgCard(), /In Google Chrome öffnen/);
  const e = android({}, { wahl: Object.assign(new Error('Web Bluetooth is not supported on this platform.'), { name: 'NotFoundError' }) }); assert.doesNotMatch(e.w.wgCard(), /In Google Chrome/); e.w.wgBtStart(true); await ruhig(); assert.match(e.w.wgCard(), /In Google Chrome öffnen/);
});
test('iPhone nutzt nie den Weg über den Browser', () => {
  const a = app(); a.w.navigator = { bluetooth: { requestDevice() { throw new Error('nie'); } } }; a.w.IS_ANDROID = true;
  assert.equal(a.w.wgWebOK(), false); an(a, 'renpho', RP); assert.ok(a.ble.some(x => x && x.notify)); assert.match(a.w.wgCard(), /Bitte stehen bleiben/); a.w.wgOff(); assert.match(a.w.wgCard(), /Über Apple Health/);
});
