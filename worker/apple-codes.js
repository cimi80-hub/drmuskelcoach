/* Apple-Angebotscodes aus dem Entwickler-Modus: Einmal-Codes für eine Person und Codes mit Wunschnamen für viele.
 * Einmal-Codes gibt Apple nur im Paket ab 500 heraus. Der Server holt je Laufzeit ein Paket ab und gibt daraus einzeln aus (Tabelle apple_once).
 * Je Laufzeit gibt es bei Apple ein Gratis-Angebot zum Jahres-Abo, das danach NICHT weiterläuft; jeder Code hängt an einem davon.
 * Zugang: Team-Schlüssel von App Store Connect mit der Rolle „Marketing“, verschlüsselt in D1 (app_secrets).
 * Doku: https://developer.apple.com/help/app-store-connect/manage-subscriptions/set-up-subscription-offer-codes/ */
const API = 'https://api.appstoreconnect.apple.com';
const APP = '6848145267', PRODUCT = 'com.drmuskelcoach.app.sub.year';
const DUR = { 1: 'ONE_MONTH', 2: 'TWO_MONTHS', 3: 'THREE_MONTHS', 6: 'SIX_MONTHS', 12: 'ONE_YEAR' };
const COUNTS = [500, 1000, 2500, 5000, 10000, 25000]; // Apple nimmt nur feste Stufen ab 500 an
/* Apple lässt Codes am Ablauftag um 0 Uhr (Kalifornien) enden. „Einlösbar bis“ soll den ganzen Tag einschließen, deshalb ein Tag mehr. */
const shift = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
const b64u = (u) => btoa(String.fromCharCode(...new Uint8Array(u))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fail = (error, detail) => Object.assign(new Error(error), { code: error, detail });

async function token({ kid, iss, p8 }) {
  const enc = (o) => b64u(new TextEncoder().encode(JSON.stringify(o))), now = Math.floor(Date.now() / 1000);
  const body = enc({ alg: 'ES256', kid, typ: 'JWT' }) + '.' + enc({ iss, iat: now, exp: now + 600, aud: 'appstoreconnect-v1' });
  let key; try { key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(p8), (c) => c.charCodeAt(0)), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']); } catch (e) { throw fail('format'); }
  return body + '.' + b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(body)));
}
async function client(cred) {
  const t = await token(cred);
  return async (path, method = 'GET', data, csv) => {
    const r = await fetch(API + path, { method, headers: { Authorization: 'Bearer ' + t, ...(csv ? { Accept: 'text/csv' } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) }, body: data && JSON.stringify(data) });
    if (csv && r.ok) return r.text();
    if (csv && (r.status === 404 || r.status === 409)) return ''; // Paket noch nicht fertig
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) throw fail('apple_key');
    if (r.status === 403) throw fail('apple_role');
    if (!r.ok) { const e = (j.errors || [])[0] || {}; throw fail('apple', String(e.detail || e.title || r.status).slice(0, 300)); }
    return j;
  };
}
async function yearSub(call) {
  const groups = (await call(`/v1/apps/${APP}/subscriptionGroups?limit=50`)).data;
  for (const g of groups) { const s = (await call(`/v1/subscriptionGroups/${g.id}/subscriptions?limit=50`)).data.find((x) => x.attributes.productId === PRODUCT); if (s) return s.id; }
  throw fail('apple', 'Jahres-Abo nicht gefunden');
}
const offers = (call, sub) => call(`/v1/subscriptions/${sub}/offerCodes?include=customCodes&limit=200&limit[customCodes]=50`);
/* Nur Angebote, die gratis sind und sicher nicht automatisch weiterlaufen */
const isGift = (o) => o.attributes.offerMode === 'FREE_TRIAL' && o.attributes.autoRenewEnabled === false;

async function createOffer(call, sub, months) {
  const av = await call(`/v1/subscriptions/${sub}/subscriptionAvailability`);
  const lands = (await call(`/v1/subscriptionAvailabilities/${av.data.id}/availableTerritories?limit=200`)).data;
  const price = lands.map((l) => ({ type: 'subscriptionOfferCodePrices', id: '${' + l.id + '}', relationships: { territory: { data: { type: 'territories', id: l.id } } } }));
  const o = (await call('/v1/subscriptionOfferCodes', 'POST', { data: { type: 'subscriptionOfferCodes',
    attributes: { name: `Geschenk ${months} ${months === 1 ? 'Monat' : 'Monate'}`, customerEligibilities: ['NEW', 'EXISTING', 'EXPIRED'], offerEligibility: 'REPLACE_INTRO_OFFERS',
      duration: DUR[months], offerMode: 'FREE_TRIAL', numberOfPeriods: 1, autoRenewEnabled: false },
    relationships: { subscription: { data: { type: 'subscriptions', id: sub } }, prices: { data: price.map(({ type, id }) => ({ type, id })) } } }, included: price })).data;
  if (!isGift(o)) { // sonst würde Beschenkten nach Ablauf Geld abgebucht
    await call('/v1/subscriptionOfferCodes/' + o.id, 'PATCH', { data: { type: 'subscriptionOfferCodes', id: o.id, attributes: { active: false } } });
    throw fail('renews');
  }
  return o;
}

const giftOffer = async (call, sub, months) => (await offers(call, sub)).data.find((o) => isGift(o) && o.attributes.active && o.attributes.duration === DUR[months]) || createOffer(call, sub, months);

const today = (n = 0) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
/* CSV von Apple: je Zeile ein Code, teils mit Einlöse-Link. Kopfzeile und Links werden übersprungen. */
export const csvCodes = (t) => [...new Set(String(t).split(/\r?\n/).map((l) => (l.match(/(?:^|[,;"\s])([A-Z0-9]{12,40})(?=$|[,;"\s])/) || l.match(/[?&]code=([A-Za-z0-9]{12,40})/) || [])[1]).filter(Boolean))];
const onceSchema = (db) => db.prepare('CREATE TABLE IF NOT EXISTS apple_once (code TEXT PRIMARY KEY, batch TEXT NOT NULL, months INTEGER NOT NULL, expires TEXT NOT NULL, given INTEGER, tag TEXT)').run();
/* Den nächsten freien Einmal-Code ausgeben; ist keiner da, ein neues Paket bei Apple holen */
async function takeOnce(cred, db, months, tag, wait) {
  await onceSchema(db);
  const min = today(30); // nur Codes ausgeben, die noch mindestens einen Monat gelten
  const next = () => db.prepare('UPDATE apple_once SET given = ?, tag = ? WHERE code = (SELECT code FROM apple_once WHERE months = ? AND given IS NULL AND expires >= ? ORDER BY expires, code LIMIT 1) RETURNING code, expires').bind(Date.now(), tag, months, min).first();
  let c = await next(); if (c) return c;
  const call = await client(cred), offer = await giftOffer(call, await yearSub(call), months);
  const have = new Set((await db.prepare('SELECT DISTINCT batch FROM apple_once').all()).results.map((x) => x.batch));
  let batch = (await call(`/v1/subscriptionOfferCodes/${offer.id}/oneTimeUseCodes?limit=200`)).data.find(({ id, attributes: a }) => a.active && a.environment !== 'SANDBOX' && !have.has(id) && String(a.expirationDate).slice(0, 10) >= min);
  if (!batch) batch = (await call('/v1/subscriptionOfferCodeOneTimeUseCodes', 'POST', { data: { type: 'subscriptionOfferCodeOneTimeUseCodes', attributes: { numberOfCodes: 500, expirationDate: today(180) },
    relationships: { offerCode: { data: { type: 'subscriptionOfferCodes', id: offer.id } } } } })).data;
  let text = '';
  for (let i = 0; i < 4 && !text.trim(); i++) { if (i) await new Promise((r) => setTimeout(r, wait)); text = await call(`/v1/subscriptionOfferCodeOneTimeUseCodes/${batch.id}/values`, 'GET', null, true); }
  if (!text.trim()) throw fail('pending');
  const list = csvCodes(text); if (!list.length) throw fail('csv');
  await db.prepare('INSERT INTO apple_once (code, batch, months, expires) SELECT value, ?, ?, ? FROM json_each(?) WHERE true ON CONFLICT(code) DO NOTHING').bind(batch.id, months, String(batch.attributes.expirationDate).slice(0, 10), JSON.stringify(list)).run();
  c = await next(); if (!c) throw fail('csv');
  return c;
}

/* store = { get(), set(text|'') } – verschlüsselte Ablage im Haupt-Worker */
export async function adminAppleCodes(req, store, J, db, wait = 2500) {
  try {
    const saved = await store.get(), cred = saved ? JSON.parse(saved) : null;
    if (req.method === 'GET') {
      if (!cred) return J({ ok: true, set: false });
      const call = await client(cred), r = await offers(call, await yearSub(call));
      const codes = Object.fromEntries((r.included || []).map((c) => [c.id, c.attributes])), months = Object.fromEntries(Object.entries(DUR).map(([m, d]) => [d, Number(m)]));
      const items = r.data.filter(isGift).flatMap((o) => (((o.relationships || {}).customCodes || {}).data || []).filter(({ id }) => codes[id])
        .map(({ id }) => ({ id, ...codes[id] })).map((c) => ({ id: c.id, code: c.customCode, months: months[o.attributes.duration], count: c.numberOfCodes, created: c.createdDate, expires: c.expirationDate ? shift(c.expirationDate.slice(0, 10), -1) : null, active: !!(c.active && o.attributes.active) })));
      await onceSchema(db);
      const once = (await db.prepare('SELECT code, months, expires, given, tag FROM apple_once WHERE given IS NOT NULL ORDER BY given DESC LIMIT 100').all()).results.map((c) => ({ ...c, expires: shift(c.expires, -1) }));
      return J({ ok: true, set: true, kid: cred.kid, app: APP, once, items: items.sort((a, b) => String(b.created).localeCompare(String(a.created))) });
    }
    if (req.method !== 'POST') return J({ ok: false, error: 'method' }, 405);
    const b = await req.json().catch(() => ({}));
    if (b.action === 'delete') { await store.set(''); return J({ ok: true }); }
    if (b.action === 'key') {
      const c = { kid: String(b.kid || '').trim(), iss: String(b.iss || '').trim().toLowerCase(), p8: String(b.p8 || '').replace(/-----[^-]+-----/g, '').replace(/\s/g, '') };
      if (!/^[A-Z0-9]{8,12}$/.test(c.kid) || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(c.iss) || !/^[A-Za-z0-9+/=]{100,400}$/.test(c.p8)) return J({ ok: false, error: 'format' }, 400);
      const call = await client(c); await offers(call, await yearSub(call)); // erst prüfen, dann speichern
      await store.set(JSON.stringify(c)); return J({ ok: true });
    }
    if (!cred) return J({ ok: false, error: 'no_key' }, 400);
    if (b.action === 'stop') {
      if (!/^[\w-]{1,80}$/.test(String(b.id))) return J({ ok: false, error: 'invalid' }, 400);
      await (await client(cred))('/v1/subscriptionOfferCodeCustomCodes/' + b.id, 'PATCH', { data: { type: 'subscriptionOfferCodeCustomCodes', id: b.id, attributes: { active: false } } });
      return J({ ok: true });
    }
    if (b.action === 'once') {
      const months = Number(b.months), tag = String(b.tag || '').replace(/[<>]/g, '').trim().slice(0, 40) || null; if (!DUR[months]) return J({ ok: false, error: 'invalid' }, 400);
      const c = await takeOnce(cred, db, months, tag, wait);
      return J({ ok: true, app: APP, code: c.code, months, tag, expires: shift(c.expires, -1), once: true });
    }
    const code = String(b.code || '').trim().toUpperCase(), count = Number(b.count), months = Number(b.months), expires = b.expires || null;
    if (!/^[A-Z0-9]{6,64}$/.test(code)) return J({ ok: false, error: 'code' }, 400);
    if (!COUNTS.includes(count) || !DUR[months] || (expires && !(/^\d{4}-\d\d-\d\d$/.test(expires) && Date.parse(expires) > Date.now() - 864e5))) return J({ ok: false, error: 'invalid' }, 400);
    const call = await client(cred), sub = await yearSub(call);
    const offer = await giftOffer(call, sub, months);
    await call('/v1/subscriptionOfferCodeCustomCodes', 'POST', { data: { type: 'subscriptionOfferCodeCustomCodes', attributes: { customCode: code, numberOfCodes: count, ...(expires ? { expirationDate: shift(expires, 1) } : {}) },
      relationships: { offerCode: { data: { type: 'subscriptionOfferCodes', id: offer.id } } } } });
    return J({ ok: true, app: APP, code, count, months, expires });
  } catch (e) { return J({ ok: false, error: e.code || 'server', ...(e.detail ? { detail: e.detail } : {}) }, e.code ? 400 : 500); }
}
