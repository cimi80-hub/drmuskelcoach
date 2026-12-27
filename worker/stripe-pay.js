/* Verkauf auf der Webseite (Android) über Stripe, ohne Konto:
   POST /pay/start  {plan,lang}        → öffnet die Stripe-Kasse (Managed Payments: Stripe ist Verkäufer, kümmert sich um Steuer und Rechnung)
   POST /pay/check  {session|key,dev}  → fragt Stripe nach dem Stand des Abos und liefert Schlüssel + Ablaufdatum
   POST /pay/cancel {key}              → kündigt zum Ende des bezahlten Zeitraums
   Freigeschaltet wird nur, was Stripe selbst bestätigt. Die Adresse nach dem Bezahlen allein schaltet nichts frei.
   Secrets: STRIPE_KEY_LIVE, STRIPE_KEY_TEST (beide optional). Test-Käufe gelten nur eine Stunde, damit die Testkarte nichts verschenkt.
   payCron() läuft alle 5 Minuten: findet Käufe, bei denen der Käufer nach dem Bezahlen nicht zurückgekommen ist, und prüft laufende Abos.
   Der Betreiber bekommt eine Mail bei echten Käufen, Verlängerungen, Kündigungen und Erstattungen, nie bei Testkäufen.
   Gespeichert werden Schlüssel, Abo-Nummer, Ablaufdatum und Geräte-Hashes, keine Namen, E-Mails oder Kartendaten. */
const H1 = 3600e3, DAY = 86400e3;
const GRACE = 2 * DAY; // Puffer, falls Stripe die Verlängerung etwas später abbucht
const MAX_DEV = 5;     // Geräte je Kauf
const APP = 'drmuskelcoach-web';
export const PLANS = { month: { cents: 1299, de: 'Vollversion – 1 Monat', en: 'Full version – 1 month' }, year: { cents: 2999, de: 'Vollversion – 1 Jahr', en: 'Full version – 1 year' } };
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 Zeichen, ohne 0/O und 1/I
const KEY = /^DMC(-[A-HJ-NP-Z2-9]{4}){4}$/;
const SESSION = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;

let ready = false;
async function setup(db) {
  if (ready) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS web_subs (key TEXT PRIMARY KEY, session TEXT NOT NULL UNIQUE, sub TEXT NOT NULL, live INTEGER NOT NULL, plan TEXT,
    until INTEGER NOT NULL, cancel INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, checked INTEGER NOT NULL, devs TEXT NOT NULL DEFAULT '[]')`).run();
  ready = true;
}
const newKey = () => { const r = crypto.getRandomValues(new Uint8Array(16)); return 'DMC' + [0, 4, 8, 12].map((i) => '-' + [...r.slice(i, i + 4)].map((x) => ABC[x % 32]).join('')).join(''); };
const secret = (env, live) => (live ? env.STRIPE_KEY_LIVE : env.STRIPE_KEY_TEST) || '';

async function stripe(env, live, path, form) {
  const r = await fetch((env.STRIPE_API || 'https://api.stripe.com') + '/v1/' + path, {
    method: form ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + secret(env, live), 'Stripe-Version': '2026-04-22.dahlia', ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('stripe ' + r.status + ' ' + String((j.error && (j.error.code || j.error.type)) || '')), { status: r.status });
  return j;
}
/* Bis wann gilt das Abo? 0 = kein Anspruch */
export function paidUntil(sub, now = Date.now()) {
  const end = 1000 * Math.max(0, ...((sub.items && sub.items.data) || []).map((i) => Number(i.current_period_end) || 0), Number(sub.current_period_end) || 0);
  if (sub.status === 'active' || sub.status === 'trialing') return end + (sub.cancel_at_period_end || sub.cancel_at ? 0 : GRACE);
  if (sub.status === 'past_due') return Math.min(end, 1000 * (Number(sub.current_period_start) || Number(((sub.items && sub.items.data) || [{}])[0].current_period_start) || 0) + GRACE);
  return 0; // canceled, unpaid, incomplete, paused
}
const cap = (live, until) => (live ? until : Math.min(until, Date.now() + H1));
/* Mail an den Betreiber; notify kommt aus muskel-worker.js, gleiche Mail wie bei Apple-Käufen */
async function tell(notify, row, icon, what, extra) {
  if (!notify || !row.live) return;
  const p = PLANS[row.plan];
  await notify({ environment: 'Production', productId: 'web.' + row.plan, price: p && what !== CANCELED && what !== RESUMED && what !== ENDED ? p.cents * 10 : undefined, currency: 'EUR' }, icon, what,
    [...(extra || []), ['Kauf-Schlüssel', row.key], ['Bei Stripe', 'https://dashboard.stripe.com/subscriptions/' + row.sub]]);
}
const CANCELED = 'Abo gekündigt (läuft noch bis Ablauf)', RESUMED = 'Kündigung zurückgenommen', ENDED = 'Abo beendet (z. B. Erstattung)';
const day = (ms) => new Date(ms).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' });
const state = (sub, live) => ({ until: cap(live, paidUntil(sub)), cancel: sub.cancel_at_period_end || sub.cancel_at ? 1 : 0 });

export async function handlePay(req, env, url, H) {
  const J = (d, s) => H.json(req, env, d, s), db = env.DB;
  if (req.method !== 'POST') return J({ ok: false, error: 'method' }, 405);
  const b = (await req.json().catch(() => null)) || {};
  const k = await H.clientKey(req, env), now = Date.now(), what = url.pathname.slice(5);
  const limit = { start: 20, check: 60, cancel: 10 }[what];
  if (!limit) return J({ ok: false, error: 'not_found' }, 404);
  if (await H.countSince(db, k, 'pay_' + what, now - H1) >= limit) return J({ ok: false, error: 'rate' }, 429);
  await db.prepare('INSERT INTO rate (k, kind, ts) VALUES (?, ?, ?)').bind(k, 'pay_' + what, now).run();
  try {
    if (what === 'start') return await start(env, b, J);
    await setup(db);
    if (what === 'check') return await check(env, b, J, H.payMail);
    return await cancel(env, b, J, H.payMail);
  } catch (e) {
    console.log('pay', what, String(e && e.message).slice(0, 120));
    return J({ ok: false, error: 'stripe' }, 502);
  }
}

async function start(env, b, J) {
  const p = Object.hasOwn(PLANS, b.plan) ? PLANS[b.plan] : null, lang = b.lang === 'de' ? 'de' : 'en', live = b.test !== true;
  if (!p) return J({ ok: false, error: 'plan' }, 400);
  if (!secret(env, live)) return J({ ok: false, error: 'not_configured' }, 503);
  const back = (env.APP_URL || 'https://drmuskelcoach.com/') + '?start=' + lang + (live ? '' : '&paytest=1') + '&paid=';
  const L = 'line_items[0]', D = L + '[price_data]';
  const s = await stripe(env, live, 'checkout/sessions', {
    mode: 'subscription', locale: ['es', 'tr', 'fr', 'it', 'pl', 'ru'].includes(b.lang) ? b.lang : lang, [L + '[quantity]']: '1',
    [D + '[currency]']: 'eur', [D + '[unit_amount]']: String(p.cents), [D + '[tax_behavior]']: 'inclusive', [D + '[recurring][interval]']: b.plan,
    [D + '[product_data][name]']: 'Dr. Muskel Coach – ' + p[lang], [D + '[product_data][tax_code]']: 'txcd_10103000', // Software, private Nutzung
    'managed_payments[enabled]': 'true',
    'metadata[app]': APP, 'metadata[plan]': b.plan,
    success_url: back + '{CHECKOUT_SESSION_ID}', cancel_url: back + 'abbruch' });
  return J({ ok: true, url: s.url });
}

/* Bezahlten Kauf eintragen. Der erste Eintrag gewinnt, nur er löst die Mail aus. */
async function add(env, s, live, notify) {
  const db = env.DB, now = Date.now(), z = state(s.subscription, live);
  if (!(z.until > now)) return false;
  const row = { key: newKey(), sub: s.subscription.id, live: live ? 1 : 0, plan: String(s.metadata.plan || '') };
  const r = await db.prepare('INSERT OR IGNORE INTO web_subs (key, session, sub, live, plan, until, cancel, created, checked) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(row.key, s.id, row.sub, row.live, row.plan, z.until, z.cancel, now, now).run();
  if (r.meta && r.meta.changes) await tell(notify, row, '💰', 'Neues Abo', [['Läuft bis', day(paidUntil({ ...s.subscription, cancel_at_period_end: true }))]]);
  return true;
}
const paid = (s) => !!s.metadata && s.metadata.app === APP && s.status === 'complete' && s.payment_status === 'paid' && !!s.subscription;

export async function payCron(env, notify, live = true) {
  if (!env.DB || !secret(env, live)) return { added: 0, refreshed: 0 };
  const db = env.DB, now = Date.now(); await setup(db);
  const known = new Set(((await db.prepare('SELECT session FROM web_subs WHERE created > ?').bind(now - 5 * DAY).all()).results || []).map((x) => x.session));
  let added = 0, refreshed = 0, after = '';
  for (let i = 0; i < 5; i++) {
    const l = await stripe(env, live, 'checkout/sessions?status=complete&limit=100&expand[]=data.subscription&created[gte]=' + Math.floor((now - 2 * DAY) / 1000) + (after ? '&starting_after=' + after : ''));
    for (const s of l.data || []) if (paid(s) && !known.has(s.id) && await add(env, s, live, notify)) added++;
    if (!l.has_more || !l.data.length) break;
    after = l.data.at(-1).id;
  }
  const old = (await db.prepare('SELECT * FROM web_subs WHERE live = ? AND until > ? AND checked < ? ORDER BY checked LIMIT 5').bind(live ? 1 : 0, now - 3 * DAY, now - 20 * H1).all()).results || [];
  for (const row of old) { try { await refresh(env, row, null, notify); refreshed++; } catch (e) { console.log('pay cron', String(e && e.message).slice(0, 120)); } }
  return { added, refreshed };
}

async function check(env, b, J, notify) {
  const db = env.DB, now = Date.now(), dev = /^[0-9a-f]{32}$/.test(String(b.dev)) ? b.dev : null;
  if (!dev) return J({ ok: false, error: 'invalid' }, 400);
  let row = null;
  if (b.session !== undefined) {
    const m = SESSION.exec(String(b.session)); if (!m) return J({ ok: false, error: 'invalid' }, 400);
    const live = m[1] === 'live'; if (!secret(env, live)) return J({ ok: false, error: 'not_configured' }, 503);
    row = await db.prepare('SELECT * FROM web_subs WHERE session = ?').bind(m[0]).first();
    if (row && now - row.created > DAY) return J({ ok: false, error: 'expired' }, 410); // danach zählt nur noch der Schlüssel
    if (!row) {
      const s = await stripe(env, live, 'checkout/sessions/' + m[0] + '?expand[]=subscription');
      if (!s.metadata || s.metadata.app !== APP) return J({ ok: false, error: 'invalid' }, 400);
      if (s.status !== 'complete' || s.payment_status !== 'paid' || !s.subscription) return J({ ok: false, error: 'unpaid' }, 402);
      if (now - 1000 * s.created > 2 * DAY) return J({ ok: false, error: 'expired' }, 410);
      if (!await add(env, { ...s, id: m[0] }, live, notify)) return J({ ok: false, error: 'unpaid' }, 402);
      row = await db.prepare('SELECT * FROM web_subs WHERE session = ?').bind(m[0]).first();
    }
  } else {
    row = await byKey(db, b.key); if (!row) return J({ ok: false, error: 'unknown' }, 404);
    if (row.live && now - row.checked > 6 * H1) row = await refresh(env, row, null, notify);
  }
  const devs = JSON.parse(row.devs);
  if (!devs.includes(dev)) {
    if (devs.length >= MAX_DEV) return J({ ok: false, error: 'devices', max: MAX_DEV }, 409);
    devs.push(dev); await db.prepare('UPDATE web_subs SET devs = ? WHERE key = ?').bind(JSON.stringify(devs), row.key).run();
  }
  return J(out(row));
}
const out = (r) => ({ ok: true, key: r.key, until: r.until, cancel: r.cancel, plan: r.plan, test: r.live ? undefined : true });
const byKey = (db, key) => { const s = String(key || '').trim().toUpperCase(); return KEY.test(s) ? db.prepare('SELECT * FROM web_subs WHERE key = ?').bind(s).first() : null; };
async function refresh(env, row, sub, notify) {
  const z = state(sub || await stripe(env, !!row.live, 'subscriptions/' + row.sub), !!row.live), now = Date.now();
  // nur wer den alten Stand ablöst, meldet die Änderung (sonst käme die Mail bei gleichzeitigen Anfragen doppelt)
  const r = await env.DB.prepare('UPDATE web_subs SET until = ?, cancel = ?, checked = ? WHERE key = ? AND until = ? AND cancel = ?').bind(z.until, z.cancel, now, row.key, row.until, row.cancel).run();
  if (r.meta && r.meta.changes) {
    const bis = [['Läuft bis', day(z.until - (z.cancel ? 0 : GRACE))]];
    if (!z.until) { if (row.until > now) await tell(notify, row, '↩️', ENDED); }
    else if (z.until > row.until + 10 * DAY) await tell(notify, row, '🔁', 'Abo verlängert', bis);
    else if (z.cancel !== row.cancel) await tell(notify, row, z.cancel ? '⚠️' : '✅', z.cancel ? CANCELED : RESUMED, bis);
  }
  return { ...row, ...z, checked: now };
}
async function cancel(env, b, J, notify) {
  const row = await byKey(env.DB, b.key); if (!row) return J({ ok: false, error: 'unknown' }, 404);
  return J(out(await refresh(env, row, await stripe(env, !!row.live, 'subscriptions/' + row.sub, { cancel_at_period_end: 'true' }), notify)));
}
