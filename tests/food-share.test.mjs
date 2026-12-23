import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { shareFood, sharedFood, searchShared, adminFoods, eanKey } from '../worker/food-share.js';

test('Produkte teilen: erst nach Freigabe sichtbar, Unsinn wird abgelehnt', async () => {
  const sql = new DatabaseSync(':memory:');
  sql.exec('CREATE TABLE rate (k TEXT, kind TEXT, ts INTEGER)');
  const db = { prepare(q) { let a = []; const s = {
    bind(...x) { a = x; return s; }, async run() { return sql.prepare(q).run(...a); },
    async first() { return sql.prepare(q).get(...a) ?? null; }, async all() { return { results: sql.prepare(q).all(...a) }; } }; return s; } };
  const env = { DB: db }, J = (d, s = 200) => ({ ...d, status: s });
  const H = { json: (r, e, d, s) => J(d, s), clientKey: async () => 'netz', plausible: (f) => f.kcal >= 0 && f.kcal <= 950,
    countSince: async (d, k, kind, ts) => (await d.prepare('SELECT COUNT(*) AS n FROM rate WHERE k = ? AND kind = ? AND ts > ?').bind(k, kind, ts).first()).n };
  const post = (b) => new Request('https://example.test/x', { method: 'POST', body: JSON.stringify(b) });
  const send = (b) => shareFood(post({ ean: '8690000123452', n: 'Sucuk', brand: 'Test', kcal: 358, p: 18, c: 1.5, f: 31, ...b }), env, H);
  const admin = (b) => adminFoods(b ? post(b) : new Request('https://example.test/x'), env, J);

  for (const bad of [{ ean: '8690000123453' }, { n: '' }, { kcal: 2000 }, { p: null }, { n: 'www.werbung.de' }]) assert.equal((await send(bad)).status, 400);
  assert.equal((await send({ n: '<b>Sucuk' })).ok, true);
  assert.equal((await send({ n: 'Anders' })).ok, true); // zweiter Vorschlag überschreibt nichts
  assert.equal(await sharedFood(db, '8690000123452'), null);
  assert.deepEqual(await searchShared(db, 'sucuk'), []);
  const l = await admin(); assert.equal(l.open, 1); assert.equal(l.items[0].food.n, 'bSucuk');
  await admin({ action: 'ok', ean: '8690000123452' });
  assert.equal((await sharedFood(db, '8690000123452')).kcal, 358);
  assert.equal((await searchShared(db, 'test sucuk')).length, 1);
  assert.deepEqual([(await admin()).open, (await admin()).live], [0, 1]);
  await admin({ action: 'delete', ean: '8690000123452' });
  assert.equal(await sharedFood(db, '8690000123452'), null);
  for (let i = 0; i < 60; i++) await send({});
  assert.equal((await send({})).status, 429);
  assert.equal(eanKey('012345678905'), '0012345678905');
});
