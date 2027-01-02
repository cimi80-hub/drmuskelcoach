import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

registerHooks({ resolve: (s, c, next) => s.startsWith('cloudflare:') ? { url: 'data:text/javascript,export const connect = null', shortCircuit: true } : next(s, c) });
const { default: worker } = await import('../worker/muskel-worker.js');

test('Drei Gemini-Schlüssel: speichern, nacheinander einspringen, entfernen', async (t) => {
  const sql = new DatabaseSync(':memory:');
  const db = { prepare(q) { let a = []; const s = {
    bind(...x) { a = x; return s; }, async run() { return { meta: { changes: Number(sql.prepare(q).run(...a).changes) } }; },
    async first() { return sql.prepare(q).get(...a) ?? null; }, async all() { return { results: sql.prepare(q).all(...a) }; } }; return s; },
    async batch(l) { const r = []; for (const s of l) r.push(await s.all()); return r; } };
  const env = { DB: db, ADMIN_KEY: 'nur-ein-Testschluessel-123' };
  const call = async (path, body, key) => (await worker.fetch(new Request('https://example.test' + path, { method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) }, body: body && JSON.stringify(body) }), env, { waitUntil() {} })).json();
  const K = env.ADMIN_KEY, keys = [1, 2, 3].map((n) => 'AQ.Testschluessel_Nummer_000' + n), empty = new Set();
  let text = 'Hallo!';
  t.mock.method(globalThis, 'fetch', async (url, o) => empty.has(o.headers['x-goog-api-key'])
    ? Response.json({ error: { status: 'RESOURCE_EXHAUSTED' } }, { status: 429 })
    : Response.json({ candidates: [{ content: { parts: [{ text }] } }] }));

  for (const n of [1, 2, 3]) assert.equal((await call('/admin/ai-key', { key: keys[n - 1], slot: n }, K)).slot, n);
  const st = await call('/admin/ai-key', null, K);
  assert.deepEqual(st.slots.map((x) => [x.slot, x.set, x.hint]), [1, 2, 3].map((n) => [n, true, 'AQ.T…000' + n]));
  assert.equal((await call('/admin/ai-key', { key: keys[0], slot: 3 }, K)).error, 'same');

  const ask = () => call('/ask', { ai18: true, q: 'Wie viele Sätze?', lang: 'de' });
  assert.equal((await ask()).slot, 1);
  empty.add(keys[0]); assert.equal((await ask()).slot, 2);
  empty.add(keys[1]); assert.equal((await ask()).slot, 3);
  text = JSON.stringify({ dish: 'Reis', items: [{ name: 'Reis', grams: 100, kcal100: 130 }] });
  assert.equal((await call('/meal-photo', { ai18: true, text: '100 g Reis', lang: 'de' })).dish, 'Reis');

  await call('/admin/ai-key', { action: 'delete', slot: 3 }, K);
  assert.deepEqual((await call('/admin/ai-key', null, K)).slots.map((x) => x.set), [true, true, false]);
  assert.equal((await ask()).error, 'provider');
});
