import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { adminAppleCodes } from '../worker/apple-codes.js';

/* Nachgestelltes App Store Connect: prüft die Unterschrift und merkt sich Angebote und Codes */
function fakeApple(publicKey, { renews = false } = {}) {
  const S = { offers: [], codes: [], posts: [] };
  S.fetch = async (url, o = {}) => {
    const R = (d, status = 200) => new Response(JSON.stringify(d), { status });
    const [h, p, s] = o.headers.Authorization.slice(7).split('.');
    if (!verify('sha256', Buffer.from(h + '.' + p), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))) return R({}, 401);
    const path = String(url).replace('https://api.appstoreconnect.apple.com', '').split('?')[0], b = o.body && JSON.parse(o.body);
    if (path.endsWith('/subscriptionGroups')) return R({ data: [{ id: 'g' }] });
    if (path === '/v1/subscriptionGroups/g/subscriptions') return R({ data: [{ id: 'm', attributes: { productId: 'com.drmuskelcoach.app.sub.month' } }, { id: 'y', attributes: { productId: 'com.drmuskelcoach.app.sub.year' } }] });
    if (path === '/v1/subscriptions/y/subscriptionAvailability') return R({ data: { id: 'a' } });
    if (path === '/v1/subscriptionAvailabilities/a/availableTerritories') return R({ data: [{ id: 'DEU' }, { id: 'AUT' }] });
    if (path === '/v1/subscriptions/y/offerCodes') return R({ data: S.offers.map((x) => ({ ...x, relationships: { customCodes: { data: S.codes.filter((c) => c.offer === x.id).map((c) => ({ id: c.id })) } } })), included: S.codes });
    if (o.method === 'POST') S.posts.push(b);
    if (path === '/v1/subscriptionOfferCodes') { const x = { id: 'o' + S.offers.length, attributes: { ...b.data.attributes, active: true, ...(renews ? { autoRenewEnabled: true } : {}) } }; S.offers.push(x); return R({ data: x }, 201); }
    if (path.startsWith('/v1/subscriptionOfferCodes/') && o.method === 'PATCH') { S.offers.find((x) => path.endsWith(x.id)).attributes.active = b.data.attributes.active; return R({ data: {} }); }
    if (path.startsWith('/v1/subscriptionOfferCodeCustomCodes/')) { S.codes.find((c) => path.endsWith(c.id)).attributes.active = b.data.attributes.active; return R({ data: {} }); }
    if (path === '/v1/subscriptionOfferCodeCustomCodes') {
      if (![500, 1000].includes(b.data.attributes.numberOfCodes)) return R({ errors: [{ detail: 'The given number of codes is invalid' }] }, 409);
      if (S.codes.some((c) => c.attributes.customCode === b.data.attributes.customCode)) return R({ errors: [{ detail: 'Code already in use' }] }, 409);
      S.codes.push({ id: 'c' + S.codes.length, offer: b.data.relationships.offerCode.data.id, attributes: { ...b.data.attributes, active: true, createdDate: new Date().toISOString() } }); return R({ data: {} }, 201); }
    return R({}, 404);
  };
  return S;
}

test('iPhone-Codes: Schlüssel prüfen, Angebot wiederverwenden, nie automatisch verlängern', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }), p8 = privateKey.export({ type: 'pkcs8', format: 'pem' });
  let text = ''; const store = { get: async () => text, set: async (t) => { text = t; } };
  const call = (b) => adminAppleCodes(new Request('https://x.test/', b ? { method: 'POST', body: JSON.stringify(b) } : {}), store, (d) => d);
  const key = { action: 'key', kid: 'ABCDE12345', iss: '01234567-89ab-cdef-0123-456789abcdef', p8 }, real = globalThis.fetch;
  try {
    let A = fakeApple(publicKey); globalThis.fetch = A.fetch;
    assert.deepEqual(await call(), { ok: true, set: false });
    assert.equal((await call({ code: 'MUSKEL2027', count: 500, months: 12 })).error, 'no_key');
    assert.equal((await call({ ...key, iss: 'x' })).error, 'format');
    const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
    assert.equal((await call({ ...key, p8: other })).error, 'apple_key');
    assert.equal(text, '');
    assert.equal((await call(key)).ok, true);

    assert.equal((await call({ code: 'muskel2027', count: 500, months: 12 })).code, 'MUSKEL2027');
    assert.equal((await call({ code: 'FREUNDE27', count: 1000, months: 12, expires: '2099-02-28' })).ok, true);
    assert.equal(A.offers.length, 1);
    const offer = A.posts[0];
    assert.equal(offer.data.attributes.autoRenewEnabled, false);
    assert.equal(offer.data.attributes.duration, 'ONE_YEAR');
    assert.deepEqual(offer.included.map((x) => Object.keys(x.relationships)), [['territory'], ['territory']]); // Gratis-Angebote dürfen keinen Preis nennen
    assert.match((await call({ code: 'MUSKEL2027', count: 500, months: 12 })).detail, /already in use/);
    assert.equal((await call({ code: 'MÜSLI 1', count: 500, months: 12 })).error, 'code');
    assert.equal((await call({ code: 'MUSKEL2028', count: 500, months: 5 })).error, 'invalid');
    assert.equal((await call({ code: 'MUSKEL2028', count: 1, months: 12 })).error, 'invalid');
    assert.equal((await call({ code: 'MUSKEL2028', count: 500, months: 12, expires: '2020-01-01' })).error, 'invalid');
    assert.equal(A.codes[1].attributes.expirationDate, '2099-03-01'); // Apple beendet Codes am Ablauftag um 0 Uhr
    const l = await call(); assert.deepEqual(l.items.map((c) => [c.code, c.count, c.months]).sort(), [['FREUNDE27', 1000, 12], ['MUSKEL2027', 500, 12]]);
    const f = l.items.find((c) => c.code === 'FREUNDE27'); assert.equal(f.expires, '2099-02-28');
    assert.equal((await call({ action: 'stop', id: f.id })).ok, true);
    assert.equal((await call()).items.find((c) => c.id === f.id).active, false);
    assert.ok(!JSON.stringify(l).includes('PRIVATE'));

    A = fakeApple(publicKey, { renews: true }); globalThis.fetch = A.fetch;
    assert.equal((await call({ code: 'MUSKEL2029', count: 500, months: 3 })).error, 'renews');
    assert.equal(A.offers[0].attributes.active, false); assert.equal(A.codes.length, 0);
  } finally { globalThis.fetch = real; }
});
