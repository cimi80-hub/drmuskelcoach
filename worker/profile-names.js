/* Kundennummern: mit Namen aus neu ausgefüllten Profilen (Hinweis am Namensfeld, nur ab 18)
   oder ohne Namen, wenn jemand im Profil selbst eine Nummer anfordert (action „number“).
   Gespeichert werden nur Name, Datum, fortlaufende Kundennummer ab FIRST (App zeigt „MC 5000“) und ein Zufallsschlüssel.
   Nur der Schlüssel erlaubt Ändern und Löschen, die erratbare Nummer allein nichts. */
const KEY = /^[0-9a-f]{32}$/;
const DAY = 86400e3, KEEP = 365 * DAY, LIMIT = 40, FIRST = 5000; // LIMIT: Einträge je Netz pro Tag
const clean = (v) => String(v || '').replace(/[\u0000-\u001f<>"]/g, '').trim().slice(0, 40);
let ready = false;
async function setup(db) {
  if (ready) return;
  await db.prepare('CREATE TABLE IF NOT EXISTS profile_names (nr INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created INTEGER NOT NULL)').run();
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
  const name = b.action === 'number' ? '' : clean(b.name);
  if (!name && b.action !== 'number') return J({ ok: false, error: 'invalid' }, 400);
  const k = await H.clientKey(req, env), now = Date.now();
  if (await H.countSince(db, k, 'pname', now - DAY) >= LIMIT) return J({ ok: false, error: 'rate' }, 429);
  await db.prepare('INSERT INTO rate (k, kind, ts) VALUES (?, ?, ?)').bind(k, 'pname', now).run();
  // Erst ändern, dann anlegen: ein Upsert würde bei jeder Änderung eine Nummer überspringen
  const r = await db.prepare('UPDATE profile_names SET name = ? WHERE id = ? RETURNING nr').bind(name, b.id).first()
    || await db.prepare('INSERT INTO profile_names (id, name, created) VALUES (?, ?, ?) RETURNING nr').bind(b.id, name, now).first();
  return J({ ok: true, nr: r.nr + FIRST - 1 });
}
export async function adminProfileNames(req, env, J) {
  const db = env.DB; await setup(db);
  if (req.method === 'POST') {
    const b = await req.json().catch(() => null);
    if (!b || b.action !== 'delete' || !KEY.test(String(b.id))) return J({ ok: false, error: 'invalid' }, 400);
    await db.prepare('DELETE FROM profile_names WHERE id = ?').bind(b.id).run(); return J({ ok: true });
  }
  const n = await db.prepare('SELECT COUNT(*) AS n FROM profile_names').first();
  const items = (await db.prepare(`SELECT nr + ${FIRST - 1} AS nr, id, name, created FROM profile_names ORDER BY nr DESC LIMIT 500`).all()).results || [];
  return J({ ok: true, count: n.n, items });
}
