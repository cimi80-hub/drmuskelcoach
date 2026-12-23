/* Von Nutzern erfasste Produkte: Vorschlag → Freigabe durch den Entwickler → Barcode-Suche und Suche für alle.
   Gespeichert werden nur Produktwerte und Datum, keine Fotos und nichts über den Absender. Getrennt von den Open-Food-Facts-Daten. */
const LIMIT = 60, OPEN_MAX = 3000; // Vorschläge je Netz und Tag, offene Vorschläge insgesamt
let ready = false;
async function setup(db) {
  if (ready) return;
  await db.prepare('CREATE TABLE IF NOT EXISTS food_share (ean TEXT PRIMARY KEY, ok INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL) WITHOUT ROWID').run();
  ready = true;
}
export function eanKey(code) {   // UPC-A (12) und EAN-13 mit führender 0 sind derselbe Code
  const c = String(code || ''); if (!/^(\d{8}|\d{12,13})$/.test(c)) return '';
  const d = [...c].map(Number), last = d.pop();
  return (10 - d.reverse().reduce((s, x, i) => s + x * (i % 2 ? 1 : 3), 0) % 10) % 10 === last ? (c.length === 12 ? '0' + c : c) : '';
}
const text = (v, max) => String(v || '').replace(/[\u0000-\u001f<>"]/g, '').trim().slice(0, max);
function product(b, plausible) {
  const ean = eanKey(b.ean), n = text(b.n, 100); if (!ean || n.length < 2 || /https?:|www\./i.test(n + b.brand)) return null;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
  const f = { id: 'com:' + ean, ean, n, brand: text(b.brand, 60) || null, src: 'com', q: 'mfr', cat: 'O', unit: b.unit === 'ml' ? 'ml' : 'g' };
  for (const k of ['kcal', 'p', 'c', 'f', 'sat', 'sug', 'fib', 'salt']) f[k] = num(b[k]);
  f.kj = f.kcal == null ? null : Math.round(f.kcal * 4.184);
  const g = num(b.portion && b.portion.g); f.portion = g > 0 && g <= 2000 ? { g, label: text(b.portion.label, 40) || '1 Portion' } : null;
  return [f.p, f.c, f.f].every((v) => v != null) && plausible(f) ? f : null;
}
export async function shareFood(req, env, H) {
  const J = (d, s) => H.json(req, env, d, s), db = env.DB;
  const b = await req.json().catch(() => null), f = b && product(b, H.plausible);
  if (!f) return J({ ok: false, error: 'invalid' }, 400);
  await setup(db);
  const k = await H.clientKey(req, env), now = Date.now();
  if (await H.countSince(db, k, 'fshare', now - 86400e3) >= LIMIT) return J({ ok: false, error: 'rate' }, 429);
  if ((await db.prepare('SELECT COUNT(*) AS n FROM food_share WHERE ok = 0').first()).n >= OPEN_MAX) return J({ ok: false, error: 'full' }, 429);
  await db.prepare('INSERT INTO rate (k, kind, ts) VALUES (?, ?, ?)').bind(k, 'fshare', now).run();
  // Der erste Vorschlag bleibt stehen, damit sich zwischen Ansehen und Freigeben nichts ändert
  await db.prepare('INSERT OR IGNORE INTO food_share (ean, ts, name, data) VALUES (?, ?, ?, ?)').bind(f.ean, now, (f.n + ' ' + (f.brand || '')).toLowerCase(), JSON.stringify(f)).run();
  return J({ ok: true });
}
export async function sharedFood(db, code) {
  const ean = eanKey(code); if (!ean) return null;
  await setup(db);
  const r = await db.prepare('SELECT data FROM food_share WHERE ean = ? AND ok = 1').bind(ean).first();
  return r ? JSON.parse(r.data) : null;
}
export async function searchShared(db, q) {
  const w = q.toLowerCase().split(/\s+/).filter((x) => x.length > 1).slice(0, 5); if (!w.length) return [];
  await setup(db);
  const r = await db.prepare(`SELECT data FROM food_share WHERE ok = 1 AND ${w.map(() => 'instr(name, ?) > 0').join(' AND ')} LIMIT 20`).bind(...w).all();
  return (r.results || []).map((x) => JSON.parse(x.data));
}
export async function adminFoods(req, env, J) {
  const db = env.DB; await setup(db);
  if (req.method === 'POST') {
    const b = await req.json().catch(() => null), ean = eanKey(b && b.ean);
    if (!ean || !['ok', 'delete'].includes(b.action)) return J({ ok: false, error: 'invalid' }, 400);
    await db.prepare(b.action === 'ok' ? 'UPDATE food_share SET ok = 1 WHERE ean = ?' : 'DELETE FROM food_share WHERE ean = ?').bind(ean).run();
    return J({ ok: true });
  }
  const c = await db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(ok), 0) AS live FROM food_share').first();
  const r = (await db.prepare('SELECT ok, ts, data FROM food_share ORDER BY ok, ts DESC LIMIT 200').all()).results || [];
  return J({ ok: true, open: c.n - c.live, live: c.live, items: r.map((x) => ({ ok: x.ok, ts: x.ts, food: JSON.parse(x.data) })) });
}
