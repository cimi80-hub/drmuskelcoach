/* Echte Stripe-Testumgebung: Nimmt Stripe unsere Kasse an? Sind Managed Payments freigeschaltet?
   Und liest paidUntil() ein echtes Abo richtig? Räumt das Test-Abo wieder weg. Gibt nie den Schlüssel aus. */
import { handlePay, paidUntil, PLANS } from '../worker/stripe-pay.js';
const key = (process.env.STRIPE_KEY_TEST || '').replace(/\s/g, '');
if (!key) { console.log('⏸ STRIPE_SECRET_KEY_TEST ist noch nicht eingetragen'); process.exit(0); }
if (!/^[sr]k_test_/.test(key)) { const art = (key.match(/^(pk|sk|rk|mk|whsec)_(live|test)?/) || ['unbekannt'])[0]; console.log('❌ Das ist kein geheimer Testschlüssel (muss mit sk_test_ oder rk_test_ beginnen). Art: ' + art); process.exit(1); }
const env = { STRIPE_KEY_TEST: key, DB: { prepare: () => ({ bind: () => ({ run: async () => ({}), first: async () => null }) }) } };
const H = { json: (r, e, d, s = 200) => ({ ...d, status: s }), clientKey: async () => 'x', countSince: async () => 0 };
let bad = 0; const ok = (n, c, x = '') => { console.log(c ? '✅' : '❌', n, x); if (!c) bad++; };
const api = async (path, form, method = form ? 'POST' : 'GET') => { const r = await fetch('https://api.stripe.com/v1/' + path, { method, headers: { Authorization: 'Bearer ' + key }, body: form && new URLSearchParams(form) }); return r.json(); };
const echt = fetch; let last = null; // Fehlermeldung von Stripe mitlesen
globalThis.fetch = async (u, o) => { const r = await echt(u, o); last = await r.clone().json().catch(() => null); return r; };
for (const plan of Object.keys(PLANS)) {
  const url = new URL('https://x.test/pay/start');
  const r = await handlePay(new Request(url, { method: 'POST', body: JSON.stringify({ plan, lang: 'de', test: true }) }), env, url, H);
  ok('Kasse ' + plan, r.ok && r.url.startsWith('https://checkout.stripe.com/'), last && last.error ? last.error.message : '');
  if (r.ok) { ok('  Preis und Managed Payments', last.amount_total === PLANS[plan].cents && !!(last.managed_payments && last.managed_payments.enabled), last.amount_total + ' ' + last.currency); await api('checkout/sessions/' + last.id + '/expire', {}); }
}
const c = await api('customers', { payment_method: 'pm_card_visa', 'invoice_settings[default_payment_method]': 'pm_card_visa', description: 'Automatischer Test' });
const p = await api('products', { name: 'Automatischer Test' });
const s = await api('subscriptions', { customer: c.id, 'items[0][price_data][currency]': 'eur', 'items[0][price_data][unit_amount]': '1299', 'items[0][price_data][product]': p.id, 'items[0][price_data][recurring][interval]': 'month' });
const d = (paidUntil(s) - Date.now()) / 86400e3; ok('Abo-Laufzeit wird richtig gelesen', d > 29 && d < 34, d.toFixed(1) + ' Tage ' + (s.error ? s.error.message : s.status));
if (s.id) { const k = await api('subscriptions/' + s.id, { cancel_at_period_end: 'true' }); ok('Kündigung zum Laufzeitende', k.cancel_at_period_end === true || !!k.cancel_at); }
if (c.id) await api('customers/' + c.id, undefined, 'DELETE'); if (p.id) await api('products/' + p.id, { active: 'false' });
process.exit(bad ? 1 : 0);
