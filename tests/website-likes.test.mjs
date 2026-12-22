import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { websiteLikes, cleanupWebsiteLikes } from '../worker/website-likes.js';

test('website likes: actual SQLite, idempotency, privacy, rate limit and removal', async () => {
  const sql = new DatabaseSync(':memory:');
  const db = {
    prepare(q) {
      let args = [];
      const prepare = {
        bind(...a) { args = a; return prepare; },
        run() { return Promise.resolve(sql.prepare(q).run(...args)); },
        first() { return Promise.resolve(sql.prepare(q).get(...args)); },
        statement() { return { q, args }; }
      };
      return prepare;
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = statements.map(s => {
          const {q,args}=s.statement();
          const stmt=sql.prepare(q);
          return {results: /^SELECT/i.test(q.trim()) ? stmt.all(...args) : (stmt.run(...args), [])};
        });
        sql.exec('COMMIT');
        return results;
      } catch(e) { sql.exec('ROLLBACK'); throw e; }
    }
  };
  const env = { DB: db, SALT: 'unit-test-only' };
  const origin = 'https://drmuskelcoach.com';
  const respond = (data,status=200) => ({data,status});
  const get = () => websiteLikes(new Request('https://example.test/website-likes'),env,respond,[origin]);
  const post = (action,token,from=origin,ip='192.0.2.1') => websiteLikes(new Request('https://example.test/website-likes',{
    method:'POST', headers:{Origin:from,'Content-Type':'application/json','CF-Connecting-IP':ip},
    body:JSON.stringify({action,token})
  }),env,respond,[origin]);
  const a=crypto.randomUUID(), b=crypto.randomUUID();
  assert.deepEqual((await get()).data,{ok:true,count:0});
  assert.equal((await post('like',a,'https://unrelated.test')).status,403);
  assert.equal((await post('like','bad')).status,400);
  assert.deepEqual((await post('like',a)).data,{ok:true,count:1,liked:true});
  assert.deepEqual((await post('like',a)).data,{ok:true,count:1,liked:true});
  assert.deepEqual((await post('status',a)).data,{ok:true,count:1,liked:true});
  assert.deepEqual((await post('status',b)).data,{ok:true,count:1,liked:false});
  assert.deepEqual((await post('like',b)).data,{ok:true,count:2,liked:true});
  const rows=sql.prepare('SELECT * FROM website_likes').all();
  assert.equal(rows.length,2);
  assert.ok(rows.every(r=>/^[a-f0-9]{64}$/.test(r.token_hash) && r.token_hash!==a && r.token_hash!==b));
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM website_like_rate').get().n,2);
  assert.ok(sql.prepare('SELECT k FROM website_like_rate').all().every(r=>/^[a-f0-9]{64}$/.test(r.k)));
  assert.deepEqual((await post('unlike',b)).data,{ok:true,count:1,liked:false});
  assert.deepEqual((await post('unlike',b)).data,{ok:true,count:1,liked:false});
  const tokens=Array.from({length:18},()=>crypto.randomUUID());
  for(const t of tokens) assert.equal((await post('like',t)).status,200);
  assert.equal((await post('like',crypto.randomUUID())).status,429);
  assert.equal((await post('like',a)).status,200);
  assert.equal((await post('unlike',a)).status,200);
  assert.equal((await get()).data.count,18);
  const c=crypto.randomUUID();
  assert.equal((await post('like',c,origin,'192.0.2.2')).status,200);
  assert.equal((await get()).data.count,19);
  sql.exec('UPDATE website_like_rate SET ts=1');
  await cleanupWebsiteLikes(db);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM website_like_rate').get().n,0);
  assert.equal((await get()).data.count,19);
});
