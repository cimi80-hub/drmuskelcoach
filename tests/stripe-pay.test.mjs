import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handlePay, paidUntil, payCron } from '../worker/stripe-pay.js';

const DAY = 86400e3, sek = (ms) => Math.floor(ms / 1000);
test('Webverkauf: Kasse, Prüfung, Gerätegrenze, Kündigung, Test-Käufe', async (t) => {
  const sql = new DatabaseSync(':memory:'); sql.exec('CREATE TABLE rate (k TEXT, kind TEXT, ts INTEGER)');
  const DB = { prepare(q) { let a = []; const s = { bind(...x) { a = x; return s; }, async run() { return { meta: sql.prepare(q).run(...a) }; }, async all() { return { results: sql.prepare(q).all(...a) }; }, async first() { return sql.prepare(q).get(...a) ?? null; } }; return s; } };
  const env = { DB, STRIPE_KEY_LIVE: 'sk_live_x', STRIPE_KEY_TEST: 'sk_test_x', APP_URL: 'https://drmuskelcoach.com/' };
  const mails = [], payMail = async (t, icon, what, extra) => { mails.push([what, t.productId, t.price, Object.fromEntries(extra)]); };
  let netz = 0; // jede Anfrage aus einem anderen Netz, sonst greift die Begrenzung
  const H = { payMail, json: (r, e, d, s = 200) => ({ ...d, status: s }), clientKey: async () => 'n' + (netz++),
    countSince: async (d, k, kind, ts) => (await d.prepare('SELECT COUNT(*) AS n FROM rate WHERE k = ? AND kind = ? AND ts > ?').bind(k, kind, ts).first()).n };
  const call = (p, b, e = env) => { const url = new URL('https://x.test/pay/' + p); return handlePay(new Request(url, { method: 'POST', body: JSON.stringify(b) }), e, url, H); };
  const dev = (n) => n.toString(16).padStart(32, '0');
  // nachgebautes Stripe
  const sub = { id: 'sub_1', status: 'active', items: { data: [{ current_period_start: sek(Date.now()), current_period_end: sek(Date.now() + 365 * DAY) }] } };
  const ses = { status: 'complete', payment_status: 'paid', created: sek(Date.now()), metadata: { app: 'drmuskelcoach-web', plan: 'year' }, subscription: sub };
  let liste = []; const calls = []; const echt = globalThis.fetch; t.after(() => { globalThis.fetch = echt; });
  globalThis.fetch = async (u, o) => { calls.push({ u: String(u), auth: o.headers.Authorization, form: o.body && new URLSearchParams(o.body) });
    if (String(u).includes('fehler')) return Response.json({ error: { code: 'resource_missing' } }, { status: 404 });
    if (String(u).includes('sessions?')) return Response.json({ data: liste, has_more: false });
    if (String(u).includes('/subscriptions/')) { if (o.method === 'POST') sub.cancel_at_period_end = true; return Response.json(sub); }
    return Response.json(o.method === 'POST' ? { url: 'https://checkout.stripe.com/c/x' } : ses); };

  assert.equal((await call('start', { plan: 'constructor' })).status, 400);
  assert.equal((await call('start', { plan: 'year' }, { DB })).status, 503);
  assert.equal((await call('start', { plan: 'year', lang: 'de' })).url, 'https://checkout.stripe.com/c/x');
  let f = calls.at(-1);
  assert.equal(f.auth, 'Bearer sk_live_x');
  assert.equal(f.form.get('line_items[0][price_data][unit_amount]'), '2999');
  assert.equal(f.form.get('line_items[0][price_data][tax_behavior]'), 'inclusive'); // 29,99 € ist der Endpreis
  assert.equal(f.form.get('managed_payments[enabled]'), 'true');
  assert.equal(f.form.get('success_url'), 'https://drmuskelcoach.com/?start=de&paid={CHECKOUT_SESSION_ID}');
  await call('start', { plan: 'month', test: true });
  assert.equal(calls.at(-1).auth, 'Bearer sk_test_x');
  assert.equal(calls.at(-1).form.get('line_items[0][price_data][unit_amount]'), '1299');

  const L = 'cs_live_abcdefghijkl', T = 'cs_test_abcdefghijkl';
  assert.equal((await call('check', { session: '../subscriptions/sub_1', dev: dev(1) })).status, 400);
  assert.equal((await call('check', { session: L })).status, 400);
  assert.equal((await call('check', { session: 'cs_live_fehlerfehler', dev: dev(1) })).status, 502);
  ses.payment_status = 'unpaid'; assert.equal((await call('check', { session: L, dev: dev(1) })).status, 402);
  ses.payment_status = 'paid'; ses.metadata.app = 'fremd'; assert.equal((await call('check', { session: L, dev: dev(1) })).status, 400);
  ses.metadata.app = 'drmuskelcoach-web';
  const a = await call('check', { session: L, dev: dev(1) });
  assert.match(a.key, /^DMC(-[A-Z2-9]{4}){4}$/); assert.ok(a.until > Date.now() + 365 * DAY); assert.equal(a.test, undefined);
  assert.equal((await call('check', { session: L, dev: dev(1) })).key, a.key); // Seite neu geladen: gleicher Schlüssel
  sql.exec(`UPDATE web_subs SET created = created - ${2 * DAY}`);
  assert.equal((await call('check', { session: L, dev: dev(1) })).status, 410); // alter Link gibt nichts mehr her

  for (let i = 2; i <= 5; i++) assert.equal((await call('check', { key: a.key.toLowerCase(), dev: dev(i) })).ok, true);
  assert.equal((await call('check', { key: a.key, dev: dev(6) })).error, 'devices');
  assert.equal((await call('check', { key: a.key, dev: dev(1) })).ok, true);
  assert.equal((await call('check', { key: 'DMC-AAAA-AAAA-AAAA-AAAA', dev: dev(1) })).status, 404);

  assert.equal((await call('cancel', { key: a.key })).cancel, 1);
  assert.equal((await call('check', { key: a.key, dev: dev(1) })).until, 1000 * sub.items.data[0].current_period_end); // gekündigt: genau bis Laufzeitende
  sub.status = 'canceled'; sql.exec('UPDATE web_subs SET checked = 0');
  assert.equal((await call('check', { key: a.key, dev: dev(1) })).until, 0); // z. B. erstattet

  // Mail an den Betreiber: genau eine je Ereignis
  assert.deepEqual(mails.map((m) => m[0]), ['Neues Abo', 'Abo gekündigt (läuft noch bis Ablauf)', 'Abo beendet (z. B. Erstattung)']);
  assert.equal(mails[0][1], 'web.year'); assert.equal(mails[0][2], 29990); assert.equal(mails[0][3]['Kauf-Schlüssel'], a.key);

  // Käufer kommt nach dem Bezahlen nicht zurück: payCron findet den Kauf, danach funktioniert der Rückweg weiter
  mails.length = 0;
  const s2 = { id: 'sub_2', status: 'active', items: { data: [{ current_period_start: sek(Date.now()), current_period_end: sek(Date.now() + 30 * DAY) }] } };
  liste = [{ id: 'cs_live_zweiterkauf', status: 'complete', payment_status: 'paid', created: sek(Date.now()), metadata: { app: 'drmuskelcoach-web', plan: 'month' }, subscription: s2 },
    { id: 'cs_live_fremderkauf', status: 'complete', payment_status: 'paid', created: sek(Date.now()), metadata: {}, subscription: s2 }];
  assert.deepEqual(await payCron(env, payMail), { added: 1, refreshed: 0 });
  assert.deepEqual(await payCron(env, payMail), { added: 0, refreshed: 0 });
  assert.equal(mails.length, 1); assert.equal(mails[0][1], 'web.month');
  assert.equal((await call('check', { session: 'cs_live_zweiterkauf', dev: dev(1) })).key, mails[0][3]['Kauf-Schlüssel']); assert.equal(mails.length, 1);
  // Verlängerung wird beim täglichen Prüfen gemeldet
  sub.status = 'active'; sub.cancel_at_period_end = false; sub.items.data[0].current_period_end = sek(Date.now() + 61 * DAY);
  sql.exec("UPDATE web_subs SET checked = 0 WHERE plan = 'month'");
  assert.deepEqual(await payCron(env, payMail), { added: 0, refreshed: 1 }); assert.equal(mails.at(-1)[0], 'Abo verlängert'); assert.equal(mails.length, 2);
  assert.deepEqual(await payCron({ DB }, payMail), { added: 0, refreshed: 0 }); // ohne Schlüssel passiert nichts

  sub.status = 'active'; sub.id = 'sub_t';
  const p = await call('check', { session: T, dev: dev(1) });
  assert.equal(p.test, true); assert.ok(p.until <= Date.now() + 3600e3 + 1000); // Test-Kauf nur eine Stunde
  sql.exec('UPDATE web_subs SET checked = 0'); assert.ok((await call('check', { key: p.key, dev: dev(1) })).until <= p.until); // und nicht verlängerbar
  assert.equal(mails.length, 2); // Testkauf: keine Mail

  H.clientKey = async () => 'fest';
  for (let i = 0; i < 20; i++) await call('start', { plan: 'year' });
  assert.equal((await call('start', { plan: 'year' })).status, 429);
});
test('Zahlung offen: kurzer Puffer statt voller Laufzeit', () => {
  const now = Date.now(), s = sek(now);
  assert.equal(paidUntil({ status: 'past_due', items: { data: [{ current_period_start: s, current_period_end: s + 30 * 86400 }] } }), (s + 2 * 86400) * 1000);
  assert.equal(paidUntil({ status: 'incomplete', current_period_end: s + 9e6 }), 0);
});
