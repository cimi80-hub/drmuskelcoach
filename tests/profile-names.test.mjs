import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { profileName, adminProfileNames, cleanupProfileNames } from '../worker/profile-names.js';

test('Profilnamen: speichern, ändern, löschen, begrenzen, nach 12 Monaten entfernen', async () => {
  const sql = new DatabaseSync(':memory:');
  sql.exec('CREATE TABLE rate (k TEXT, kind TEXT, ts INTEGER)');
  const db = { prepare(q) { let a = []; const s = {
    bind(...x) { a = x; return s; }, async run() { return sql.prepare(q).run(...a); },
    async first() { return sql.prepare(q).get(...a) ?? null; }, async all() { return { results: sql.prepare(q).all(...a) }; } }; return s; } };
  const env = { DB: db };
  const H = { json: (r, e, d, s = 200) => ({ ...d, status: s }), clientKey: async () => 'netz',
    countSince: async (d, k, kind, ts) => (await d.prepare('SELECT COUNT(*) AS n FROM rate WHERE k = ? AND kind = ? AND ts > ?').bind(k, kind, ts).first()).n };
  const J = (d, s = 200) => ({ ...d, status: s });
  const post = (b) => new Request('https://example.test/x', { method: 'POST', body: JSON.stringify(b) });
  const send = (b) => profileName(post(b), env, H);
  const list = () => adminProfileNames(new Request('https://example.test/x'), env, J);
  const id = (n) => n.toString(16).padStart(32, '0');

  assert.equal((await send({ id: 'kurz', name: 'A' })).status, 400);
  assert.equal((await send({ id: id(1), name: '  ' })).status, 400);
  assert.equal((await send({ id: id(1), name: '<b>Test' })).ok, true);
  assert.equal((await list()).items[0].name, 'bTest');
  await send({ id: id(1), name: 'Neu' });
  assert.deepEqual((await list()).items.map((x) => x.name), ['Neu']);
  await send({ id: id(1), action: 'delete' });
  assert.equal((await list()).count, 0);

  await send({ id: id(2), name: 'Zwei' });
  await adminProfileNames(post({ action: 'delete', id: id(2) }), env, J);
  assert.equal((await list()).count, 0);

  await send({ id: id(3), name: 'Alt' });
  sql.exec('UPDATE profile_names SET created = 0');
  await cleanupProfileNames(db);
  assert.equal((await list()).count, 0);

  for (let i = 10; i < 60; i++) await send({ id: id(i), name: 'N' });
  assert.equal((await list()).count, 36); // 40 je Netz und Tag, 4 davon oben
  assert.equal((await send({ id: id(99), name: 'N' })).status, 429);
  assert.equal((await send({ id: id(10), action: 'delete' })).ok, true); // Löschen geht immer
});
