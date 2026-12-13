/**
 * Umzugspaket – Gerätedaten eines Kontos sicher zur neuen Adresse (drmuskelcoach.com) bzw. auf ein neues Gerät bringen.
 * - Nur mit gültiger Sitzung (Bearer-Token) und nur von erlaubten Herkünften.
 * - Paket = komprimierter Text in Teilen (≤ 1 MB je Teil, max. 40 Teile), genau ein Paket je Konto.
 * - Wird nach erfolgreicher Wiederherstellung (/move/done) oder spätestens nach 60 Tagen automatisch gelöscht.
 * - Übergabe-Code (/move/handoff → /move/claim): einmalig, 15 Minuten gültig, nur als Hash gespeichert.
 */
import { acctSchema, sessionAccount, newSession, randToken, sha } from './accounts.js';

const PART_MAX = 1000000, PARTS_MAX = 40, KEEP_MS = 60 * 864e5, HANDOFF_MS = 15 * 60e3;

export async function moveCleanup(db) {
  await acctSchema(db);
  const now = Date.now();
  const old = await db.prepare('SELECT account_id FROM umove WHERE created < ?').bind(now - KEEP_MS).all();
  for (const r of (old.results || [])) {
    await db.batch([db.prepare('DELETE FROM umove_part WHERE account_id = ?').bind(r.account_id), db.prepare('DELETE FROM umove WHERE account_id = ?').bind(r.account_id)]);
  }
  // halbfertige Uploads ohne Kopfzeile (älter als 1 Tag) und abgelaufene Übergabe-Codes
  await db.prepare('DELETE FROM umove_part WHERE account_id NOT IN (SELECT account_id FROM umove)').run();
  await db.prepare('DELETE FROM uhandoff WHERE exp < ?').bind(now - 864e5).run();
  return { removed: (old.results || []).length };
}

export async function handleMove(req, env, url, h) {
  const db = env.DB; await acctSchema(db);
  const J = (d, s) => h.json(req, env, d, s);
  const p = url.pathname, now = Date.now();

  // Übergabe-Code einlösen → neue Sitzung (kein Bearer nötig)
  if (p === '/move/claim' && req.method === 'POST') {
    let b = {}; try { b = await req.json(); } catch (e) {}
    const code = String(b.code || '');
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(code)) return J({ ok: false, error: 'invalid' }, 400);
    const th = await sha('h|' + code);
    const r = await db.prepare('SELECT account_id, exp, used FROM uhandoff WHERE th = ?').bind(th).first();
    if (!r) return J({ ok: false, error: 'invalid' }, 400);
    if (r.used) return J({ ok: false, error: 'used' }, 400);
    if (r.exp < now) return J({ ok: false, error: 'expired' }, 400);
    const upd = await db.prepare('UPDATE uhandoff SET used = ? WHERE th = ? AND used IS NULL').bind(now, th).run();
    if (!upd.meta || upd.meta.changes !== 1) return J({ ok: false, error: 'used' }, 400);
    const token = await newSession(db, r.account_id, req);
    return J({ ok: true, token });
  }

  const s = await sessionAccount(req, env);
  if (!s) return J({ ok: false, error: 'auth' }, 401);
  const id = s.acc.id;

  if (p === '/move/meta' && req.method === 'GET') {
    const m = await db.prepare('SELECT ts, size, parts, hash, created FROM umove WHERE account_id = ?').bind(id).first();
    return J(m ? { ok: true, has: true, ...m } : { ok: true, has: false });
  }
  if (p === '/move/put' && req.method === 'POST') {
    let b = {}; try { b = await req.json(); } catch (e) { return J({ ok: false, error: 'body' }, 400); }
    const i = b.i | 0, n = b.n | 0, data = typeof b.data === 'string' ? b.data : '';
    if (n < 1 || n > PARTS_MAX || i < 0 || i >= n) return J({ ok: false, error: 'parts' }, 400);
    if (!data || data.length > PART_MAX) return J({ ok: false, error: 'size' }, 413);
    if (i === 0) await db.batch([db.prepare('DELETE FROM umove_part WHERE account_id = ?').bind(id), db.prepare('DELETE FROM umove WHERE account_id = ?').bind(id)]);
    else {
      const have = await db.prepare('SELECT COUNT(*) AS c FROM umove_part WHERE account_id = ?').bind(id).first();
      if ((have && have.c) !== i) return J({ ok: false, error: 'order' }, 409);
    }
    await db.prepare('INSERT OR REPLACE INTO umove_part (account_id, i, data) VALUES (?, ?, ?)').bind(id, i, data).run();
    if (i === n - 1) {
      const tot = await db.prepare('SELECT COUNT(*) AS c, SUM(LENGTH(data)) AS z FROM umove_part WHERE account_id = ?').bind(id).first();
      if (!tot || tot.c !== n) return J({ ok: false, error: 'order' }, 409);
      await db.prepare('INSERT OR REPLACE INTO umove (account_id, ts, size, parts, hash, created) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, +b.ts || now, tot.z || 0, n, String(b.hash || '').slice(0, 80), now).run();
      return J({ ok: true, done: true, size: tot.z || 0 });
    }
    return J({ ok: true, done: false });
  }
  if (p === '/move/part' && req.method === 'GET') {
    const i = parseInt(url.searchParams.get('i') || '0', 10) || 0;
    const m = await db.prepare('SELECT parts FROM umove WHERE account_id = ?').bind(id).first();
    if (!m) return J({ ok: false, error: 'none' }, 404);
    const r = await db.prepare('SELECT data FROM umove_part WHERE account_id = ? AND i = ?').bind(id, i).first();
    if (!r) return J({ ok: false, error: 'none' }, 404);
    return J({ ok: true, i, n: m.parts, data: r.data });
  }
  if (p === '/move/done' && req.method === 'POST') {
    await db.batch([db.prepare('DELETE FROM umove_part WHERE account_id = ?').bind(id), db.prepare('DELETE FROM umove WHERE account_id = ?').bind(id)]);
    return J({ ok: true });
  }
  if (p === '/move/handoff' && req.method === 'POST') {
    const code = randToken(32);
    await db.prepare('INSERT INTO uhandoff (th, account_id, exp, used) VALUES (?, ?, ?, NULL)').bind(await sha('h|' + code), id, now + HANDOFF_MS).run();
    return J({ ok: true, code });
  }
  return J({ ok: false, error: 'not_found' }, 404);
}
