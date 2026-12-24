import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

registerHooks({ resolve: (s, c, next) => s.startsWith('cloudflare:') ? { url: 'data:text/javascript,export const connect = null', shortCircuit: true } : next(s, c) });
const { default: worker } = await import('../worker/muskel-worker.js');

test('Freischalt-Codes: erstellen, auflisten, genau einmal einlösen', async () => {
  const sql = new DatabaseSync(':memory:');
  const db = { prepare(q) { let a = []; const s = {
    bind(...x) { a = x; return s; }, async run() { return { meta: { changes: Number(sql.prepare(q).run(...a).changes) } }; },
    async first() { return sql.prepare(q).get(...a) ?? null; }, async all() { return { results: sql.prepare(q).all(...a) }; } }; return s; },
    async batch(l) { const r = []; for (const s of l) r.push(await s.all()); return r; } };
  const env = { DB: db, ADMIN_KEY: 'nur-ein-Testschluessel-123' };
  const call = async (path, body, key) => (await worker.fetch(new Request('https://example.test' + path, { method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) }, body: body && JSON.stringify(body) }), env, { waitUntil() {} })).json();
  const K = env.ADMIN_KEY;

  assert.equal((await call('/admin/code')).error, 'unauthorized');
  assert.equal((await call('/admin/code', { months: 12 }, 'falsch')).error, 'unauthorized');
  assert.deepEqual((await call('/admin/code', null, K)).items, []);

  const one = await call('/admin/code', { months: 12, count: 1, tag: 'Freunde' }, K);
  assert.equal(one.codes.length, 1);
  const many = await call('/admin/code', { months: 3, count: 50, expires: Date.now() + 1000 }, K);
  assert.equal(new Set(many.codes).size, 50);

  assert.deepEqual(await call('/code', { code: one.code }), { ok: true, months: 12 });
  assert.equal((await call('/code', { code: one.code })).error, 'used');
  sql.prepare('UPDATE codes SET expires = 1 WHERE code = ?').run(many.code);
  assert.equal((await call('/code', { code: many.code })).error, 'expired');

  const { items } = await call('/admin/code', null, K);
  assert.equal(items.length, 51);
  assert.ok(items.find((c) => c.code === one.code && c.tag === 'Freunde' && c.redeemed));
  assert.equal(items.filter((c) => c.redeemed).length, 1);
});
