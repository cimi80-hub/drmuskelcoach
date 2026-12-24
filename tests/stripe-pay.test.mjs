import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handlePay, paidUntil } from '../worker/stripe-pay.js';

const DAY = 86400e3, sek = (ms) => Math.floor(ms / 1000);
test('Webverkauf: Kasse, Prüfung, Gerätegrenze, Kündigung, Test-Käufe', async (t) => {
  const sql = new DatabaseSync(':memory:'); sql.exec('CREATE TABLE rate (k TEXT, kind TEXT, ts INTEGER)');
  const DB = { prepare(q) { let a = []; const s = { bind(...x) { a = x; return s; }, async run() { return sql.prepare(q).run(...a); }, async first() { return sql.prepare(q).get(...a) ?? null; } }; return s; } };
  const env = { DB, STRIPE_KEY_LIVE: 'sk_live_x', STRIPE_KEY_TEST: 'sk_test_x', APP_URL: 'https://drmuskelcoach.com/' };
  let netz = 0; // jede Anfrage aus einem anderen Netz, sonst greift die Begrenzung
  const H = { json: (r, e, d, s = 200) => ({ ...d, status: s }), clientKey: async () => 'n' + (netz++),
    countSince: async (d, k, kind, ts) => (await d.prepare('SELECT COUNT(*) AS n FROM rate WHERE k = ? AND kind = ? AND ts > ?').bind(k, kind, ts).first()).n };
  const call = (p, b, e = env) => { const url = new URL('https://x.test/pay/' + p); return handlePay(new Request(url, { method: 'POST', body: JSON.stringify(b) }), e, url, H); };
  const dev = (n) => n.toString(16).padStart(32, '0');
  // nachgebautes Stripe
  const sub = { id: 'sub_1', status: 'active', items: { data: [{ current_period_start: sek(Date.now()), current_period_end: sek(Date.now() + 365 * DAY) }] } };
  const ses = { status: 'complete', payment_status: 'paid', created: sek(Date.now()), metadata: { app: 'drmuskelcoach-web', plan: 'year' }, subscription: sub };
  const calls = []; const echt = globalThis.fetch; t.after(() => { globalThis.fetch = echt; });
  globalThis.fetch = async (u, o) => { calls.push({ u: String(u), auth: o.headers.Authorization, form: o.body && new URLSearchParams(o.body) });
    if (String(u).includes('fehler')) return Response.json({ error: { code: 'resource_missing' } }, { status: 404 });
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

  sub.status = 'active'; sub.id = 'sub_t';
  const p = await call('check', { session: T, dev: dev(1) });
  assert.equal(p.test, true); assert.ok(p.until <= Date.now() + 3600e3 + 1000); // Test-Kauf nur eine Stunde
  sql.exec('UPDATE web_subs SET checked = 0'); assert.ok((await call('check', { key: p.key, dev: dev(1) })).until <= p.until); // und nicht verlängerbar

  H.clientKey = async () => 'fest';
  for (let i = 0; i < 20; i++) await call('start', { plan: 'year' });
  assert.equal((await call('start', { plan: 'year' })).status, 429);
});
test('Zahlung offen: kurzer Puffer statt voller Laufzeit', () => {
  const now = Date.now(), s = sek(now);
  assert.equal(paidUntil({ status: 'past_due', items: { data: [{ current_period_start: s, current_period_end: s + 30 * 86400 }] } }), (s + 2 * 86400) * 1000);
  assert.equal(paidUntil({ status: 'incomplete', current_period_end: s + 9e6 }), 0);
});
