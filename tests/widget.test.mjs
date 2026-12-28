/* Widget auf dem Homescreen (widget.js): Weiterleiten und Daten. Aufruf: node --test tests/widget.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../widget.js', import.meta.url), 'utf8');
const store = (o = {}) => ({ o, getItem: k => o[k] ?? null, setItem: (k, v) => { o[k] = String(v); }, removeItem: k => { delete o[k]; } });
async function seite({ pfad = '/', tier = 'full', ziel = null, app = true, suche = '', onLink } = {}) {
  const sent = [], ev = {}, w = { localStorage: store({ mc_tier: tier }), sessionStorage: store(), location: { pathname: pfad, search: suche, href: '' }, history: { replaceState: (a, b, u) => { w.adresse = u; } }, document: { readyState: 'complete' }, addEventListener() {}, console };
  const P = { addListener: (n, f) => { ev[n] = f; }, widget: async o => { sent.push(JSON.parse(o.json)); }, widgetLink: async () => { const target = ziel; ziel = null; return target ? { target } : {}; } };
  if (app) w.Capacitor = { Plugins: { WatchBridge: P } };
  w.window = w; vm.createContext(w); vm.runInContext(src, w); if (onLink) w.MC_WIDGET.onLink = onLink;
  await new Promise(r => setTimeout(r, 5)); return { w, sent, ev };
}
test('Sprache führt von der Startseite sofort in die Ernährung', async () => {
  const { w } = await seite({ ziel: 'voice' });
  assert.equal(w.location.href, 'ernaehrung.html'); assert.equal(w.MC_WIDGET.taken(), 'voice'); assert.equal(w.MC_WIDGET.taken(), null);
});
test('Ohne Vollversion entscheidet die Startseite', async () => {
  let t = null; const { w } = await seite({ ziel: 'voice', tier: 'lite', onLink: x => { t = x; } });
  assert.equal(t, 'voice'); assert.equal(w.location.href, '');
});
test('Andere Seiten geben Training an die Startseite weiter', async () => {
  const { w } = await seite({ pfad: '/supplements.html', ziel: 'training' });
  assert.equal(w.location.href, 'index.html?app=ios'); assert.equal(w.MC_WIDGET.taken(), 'training');
});
test('Teile werden zusammengeführt und erst mit Texten verschickt', async () => {
  const { w, sent } = await seite();
  w.MC_WIDGET.put({ food: { kcal: 1 } }); assert.equal(sent.length, 0);
  w.MC_WIDGET.put({ t: { day: 'Dein Tag' } }); w.MC_WIDGET.put({ food: { kcal: 2 } });
  assert.deepEqual(sent.at(-1), { food: { kcal: 2 }, t: { day: 'Dein Tag' } });
});
test('Ohne passende App passiert nichts', async () => {
  const { w } = await seite({ app: false }); assert.equal(w.MC_WIDGET.on, false); w.MC_WIDGET.put({ t: {} }); assert.deepEqual(Object.keys(w.localStorage.o), ['mc_tier']);
});
test('Direktknopf auf Android führt ohne App in die Ernährung und startet nur einmal', async () => {
  const { w } = await seite({ app: false, pfad: '/index.html', suche: '?go=scan' });
  assert.equal(w.adresse, 'index.html'); assert.equal(w.location.href, 'ernaehrung.html'); assert.equal(w.MC_WIDGET.taken(), 'scan');
});
test('Unbekannte Direktknöpfe tun nichts', async () => {
  const { w } = await seite({ app: false, suche: '?go=andere' }); assert.equal(w.location.href, ''); assert.equal(w.adresse, undefined);
});
test('Jeder Direktknopf im Manifest hat ein Ziel, ein Symbol und alle Sprachen', () => {
  const root = new URL('../', import.meta.url), list = JSON.parse(fs.readFileSync(new URL('manifest.webmanifest', root))).shortcuts;
  assert.equal(list.length, 3); /* Chrome auf Android zeigt höchstens drei */
  for (const s of list) { assert.match(s.url, /^index\.html\?go=(voice|scan|training)$/); assert.ok(fs.existsSync(new URL(s.icons[0].src, root))); assert.deepEqual(Object.keys(s.name_localized), ['de', 'en', 'es', 'tr', 'fr', 'it', 'pl', 'ru']); }
});
