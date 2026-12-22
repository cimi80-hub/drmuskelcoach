// Separate, voluntary website feedback. No changes to app statistics or accounts.
const RATE_LIMIT = 20;
const DAY = 86400_000;
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let ready;
async function setup(db) {
  if (!ready) {
    ready = db.batch([
      db.prepare('CREATE TABLE IF NOT EXISTS website_likes (token_hash TEXT PRIMARY KEY) WITHOUT ROWID'),
      db.prepare('CREATE TABLE IF NOT EXISTS website_like_rate (k TEXT NOT NULL, ts INTEGER NOT NULL)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_website_like_rate ON website_like_rate(k, ts)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_website_like_rate_time ON website_like_rate(ts)')
    ]).catch((err) => { ready = undefined; throw err; });
  }
  await ready;
}
async function hash(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
}
const countSql = 'SELECT COUNT(*) AS count FROM website_likes';
const stateSql = 'SELECT (SELECT COUNT(*) FROM website_likes) AS count, EXISTS(SELECT 1 FROM website_likes WHERE token_hash = ?) AS liked';
function publicState(row) {
  return { ok: true, count: Number(row.count), liked: Boolean(row.liked) };
}
export async function cleanupWebsiteLikes(db) {
  await setup(db);
  await db.prepare('DELETE FROM website_like_rate WHERE ts < ?').bind(Date.now() - DAY).run();
}
export async function websiteLikes(req, env, respond, allowed) {
  if (req.method === 'GET') {
    await setup(env.DB);
    const row = await env.DB.prepare(countSql).first();
    return respond({ ok: true, count: Number(row.count) });
  }
  if (req.method !== 'POST') return respond({ ok: false, error: 'method' }, 405);
  if (!allowed.includes(req.headers.get('Origin'))) return respond({ ok: false, error: 'origin' }, 403);
  if (!req.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) return respond({ ok: false, error: 'type' }, 415);
  if (Number(req.headers.get('Content-Length') || 0) > 512) return respond({ ok: false, error: 'size' }, 413);
  const raw = await req.text();
  if (raw.length > 512) return respond({ ok: false, error: 'size' }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return respond({ ok: false, error: 'json' }, 400); }
  if (!body || typeof body.token !== 'string' || !TOKEN.test(body.token) || !['status','like','unlike'].includes(body.action))
    return respond({ ok: false, error: 'invalid' }, 400);
  const db = env.DB;
  await setup(db);
  // A random per-browser vote secret, not an account or app identifier.
  const key = await hash('website-like|' + body.token.toLowerCase());
  if (body.action === 'status') return respond(publicState(await db.prepare(stateSql).bind(key).first()));
  if (body.action === 'unlike') {
    const results = await db.batch([
      db.prepare('DELETE FROM website_likes WHERE token_hash = ?').bind(key),
      db.prepare(stateSql).bind(key)
    ]);
    return respond(publicState(results[1].results[0]));
  }
  // Existing secret + daily changing one-way network hash; no raw IP stored.
  if (!env.SALT) return respond({ ok: false, error: 'unavailable' }, 503);
  const now = Date.now();
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  const network = await hash(env.SALT + '|website-like|' + ip + '|' + new Date(now).toISOString().slice(0, 10));
  // D1 executes the batch in one transaction. Duplicate tokens are idempotent.
  // Limit new votes per network/day; likes can always be withdrawn.
  const result = await db.batch([
    db.prepare(`INSERT OR IGNORE INTO website_likes(token_hash)
      SELECT ? WHERE (SELECT COUNT(*) FROM website_like_rate WHERE k = ? AND ts >= ?) < ?`).bind(key, network, now - DAY, RATE_LIMIT),
    db.prepare('INSERT INTO website_like_rate(k, ts) SELECT ?, ? WHERE changes() = 1').bind(network, now),
    db.prepare(stateSql).bind(key),
    db.prepare('DELETE FROM website_like_rate WHERE ts < ?').bind(now - DAY)
  ]);
  const state = publicState(result[2].results[0]);
  return state.liked ? respond(state) : respond({ ...state, ok: false, error: 'rate' }, 429);
}
