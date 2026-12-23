/* Profilnamen neu ausgefüllter Profile (ohne Kauf). Die App weist am Namensfeld darauf hin und sendet nur ab 18.
   Gespeichert werden nur Name, Datum und ein Zufallsschlüssel, mit dem das Gerät den Namen wieder löschen kann. */
const KEY = /^[0-9a-f]{32}$/;
const DAY = 86400e3, KEEP = 365 * DAY, LIMIT = 40; // LIMIT: Einträge je Netz pro Tag
const clean = (v) => String(v || '').replace(/[\u0000-\u001f<>"]/g, '').trim().slice(0, 40);
let ready = false;
async function setup(db) {
  if (ready) return;
  await db.prepare('CREATE TABLE IF NOT EXISTS profile_names (id TEXT PRIMARY KEY, name TEXT NOT NULL, created INTEGER NOT NULL) WITHOUT ROWID').run();
  ready = true;
}
export async function cleanupProfileNames(db) {
  await setup(db);
  await db.prepare('DELETE FROM profile_names WHERE created < ?').bind(Date.now() - KEEP).run();
}
export async function profileName(req, env, H) {
  const J = (d, s) => H.json(req, env, d, s), db = env.DB;
  const b = await req.json().catch(() => null);
  if (!b || typeof b.id !== 'string' || !KEY.test(b.id)) return J({ ok: false, error: 'invalid' }, 400);
  await setup(db);
  if (b.action === 'delete') { await db.prepare('DELETE FROM profile_names WHERE id = ?').bind(b.id).run(); return J({ ok: true }); }
  const name = clean(b.name);
  if (!name) return J({ ok: false, error: 'invalid' }, 400);
  const k = await H.clientKey(req, env), now = Date.now();
  if (await H.countSince(db, k, 'pname', now - DAY) >= LIMIT) return J({ ok: false, error: 'rate' }, 429);
  await db.prepare('INSERT INTO rate (k, kind, ts) VALUES (?, ?, ?)').bind(k, 'pname', now).run();
  await db.prepare('INSERT INTO profile_names (id, name, created) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name').bind(b.id, name, now).run();
  return J({ ok: true });
}
export async function adminProfileNames(req, env, J) {
  const db = env.DB; await setup(db);
  if (req.method === 'POST') {
    const b = await req.json().catch(() => null);
    if (!b || b.action !== 'delete' || !KEY.test(String(b.id))) return J({ ok: false, error: 'invalid' }, 400);
    await db.prepare('DELETE FROM profile_names WHERE id = ?').bind(b.id).run(); return J({ ok: true });
  }
  const n = await db.prepare('SELECT COUNT(*) AS n FROM profile_names').first();
  const items = (await db.prepare('SELECT id, name, created FROM profile_names ORDER BY created DESC LIMIT 500').all()).results || [];
  return J({ ok: true, count: n.n, items });
}
