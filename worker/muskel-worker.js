/**
 * Dr. Muskel Coach – Server (Cloudflare Worker + D1, kostenloses Kontingent)
 * Feedback & Bewertungen + anonyme Nutzungsstatistik (Zähler) für den Entwicklerbereich + Freunde & Gruppen (freiwillig, Spitzname).
 *
 * Bindings / Einstellungen im Cloudflare-Dashboard:
 *   D1-Datenbank  → Binding-Name  DB
 *   Secret        → ADMIN_KEY     (langes Passwort nur für dich; wird serverseitig geprüft)
 *   Secret        → SALT          (beliebige lange Zeichenfolge; anonymisiert IP-Adressen für den Spamschutz)
 *   Variable (opt.) ALLOWED_ORIGINS  z. B. "https://cimi80-hub.github.io"
 *
 * Gespeichert wird nur: Sterne, Name (freiwillig, sonst „Anonym“), Kommentar, Datum, App-Version, Sprache.
 * Statistik: nur anonyme Zähler (Schlüssel → Zahl), z. B. „heute aktiv“, Länder-Zähler. Keine Geräte-IDs.
 * Keine IP-Adressen. Für den Spamschutz wird ein Einweg-Hash (IP + SALT + Tag) max. 48 h gehalten.
 */
import { handlePay, payCron } from './stripe-pay.js';
import { handleAuth, handleAdminAccounts, stripeWebhook, appleNotify, anonIap, getMode, setMode, reminders, processOutbox, ownerMail } from './accounts.js';
import { handleMove, moveCleanup } from './umove.js';
import { profileName, cleanupProfileNames } from './profile-names.js';
import { DIARY_SYS, diaryItems } from './diary-scan.js';
import { LABEL_SYS, labelItem } from './label-scan.js';
import { shareFood, sharedFood, searchShared, adminFoods } from './food-share.js';
import { adminAppleCodes } from './apple-codes.js';
import { websiteLikes, cleanupWebsiteLikes } from './website-likes.js';
const LIMIT_HOUR = 3;        // Einsendungen je Gerät/Netz pro Stunde
const LIMIT_DAY = 10;        // … pro Tag
const ADMIN_FAIL_LIMIT = 10; // falsche Admin-Versuche pro Stunde je Netz
const ADMIN_FAIL_GLOBAL = 30; // falsche Admin-Versuche pro Stunde insgesamt (Schutz gegen Durchprobieren von vielen Adressen)
const DEFAULT_ORIGINS = ['https://cimi80-hub.github.io', 'https://drmuskelcoach.com', 'https://www.drmuskelcoach.com'];

let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      name TEXT NOT NULL DEFAULT 'Anonym',
      comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      app_version TEXT, lang TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fb_created ON feedback(created_at)'),
    db.prepare('CREATE TABLE IF NOT EXISTS rate (k TEXT NOT NULL, kind TEXT NOT NULL, ts INTEGER NOT NULL)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_rate ON rate(k, kind, ts)'),
    db.prepare('CREATE TABLE IF NOT EXISTS counters (k TEXT PRIMARY KEY, v INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID'),
    db.prepare(`CREATE TABLE IF NOT EXISTS tester_signup (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL)`),
    db.prepare('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value INTEGER NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS food_ean (ean TEXT PRIMARY KEY, ts INTEGER NOT NULL, data TEXT) WITHOUT ROWID'),
  ]);
  // Bewertungen: Einverständnis zur Anzeige (consent) + Freigabe durch den Entwickler (public)
  for (const col of ['consent', 'public']) {
    try { await db.prepare(`ALTER TABLE feedback ADD COLUMN ${col} INTEGER NOT NULL DEFAULT 0`).run(); } catch (e) { /* Spalte existiert schon */ }
  }
  schemaReady = true;
}

function origins(env) {
  return (env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()) : DEFAULT_ORIGINS).filter(Boolean);
}
function cors(req, env) {
  const o = req.headers.get('Origin') || '';
  const allow = origins(env).includes(o) ? o : origins(env)[0];
  return {
    'Access-Control-Allow-Origin': allow, 'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Mid, X-Msec',
    'Access-Control-Max-Age': '86400',
  };
}
const json = (req, env, data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(req, env) } });

async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function safeEqual(a, b) { // zeitkonstanter Vergleich
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i % a.length) || 0) ^ (b.charCodeAt(i % b.length) || 0);
  return d === 0;
}
async function clientKey(req, env) {
  const ip = req.headers.get('CF-Connecting-IP') || req.headers.get('X-Forwarded-For') || 'unknown';
  return sha256((env.SALT || 'salt') + '|' + ip + '|' + new Date().toISOString().slice(0, 10));
}
async function countSince(db, k, kind, sinceMs) {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM rate WHERE k = ? AND kind = ? AND ts > ?').bind(k, kind, sinceMs).first();
  return (r && r.n) || 0;
}
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\s+\n/g, '\n').trim().slice(0, max);

async function postFeedback(req, env) {
  const db = env.DB;
  let body; try { body = await req.json(); } catch (e) { return json(req, env, { ok: false, error: 'bad_json' }, 400); }
  // Spamschutz 1: Honeypot-Feld muss leer bleiben, Formular nicht in < 2,5 s ausgefüllt
  if (body.hp) return json(req, env, { ok: true }); // still verwerfen
  if (!(Number(body.t) >= 2500)) return json(req, env, { ok: false, error: 'too_fast' }, 400);
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return json(req, env, { ok: false, error: 'rating' }, 400);
  const name = clean(body.name, 40) || 'Anonym';
  const comment = clean(body.comment, 1500);
  if ((comment.match(/https?:\/\/|www\./gi) || []).length > 2) return json(req, env, { ok: false, error: 'links' }, 400);
  // Spamschutz 2: Begrenzung je Netz (anonymisiert)
  const k = await clientKey(req, env); const now = Date.now();
  const [h, d] = await Promise.all([countSince(db, k, 'fb', now - 3600e3), countSince(db, k, 'fb', now - 86400e3)]);
  if (h >= LIMIT_HOUR || d >= LIMIT_DAY) return json(req, env, { ok: false, error: 'rate' }, 429);
  await db.batch([
    db.prepare('INSERT INTO feedback (rating, name, comment, created_at, app_version, lang, consent) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(rating, name, comment, new Date().toISOString(), clean(body.v, 20) || null, clean(body.lang, 5) || null, body.consent === true && comment ? 1 : 0),
    db.prepare('INSERT INTO rate (k, kind, ts) VALUES (?, ?, ?)').bind(k, 'fb', now),
    db.prepare('DELETE FROM rate WHERE ts < ?').bind(now - 2 * 86400e3),
  ]);
  return json(req, env, { ok: true });
}

async function isAdmin(req, env) {
  const k = await clientKey(req, env); const now = Date.now();
  if (await countSince(env.DB, k, 'adminfail', now - 3600e3) >= ADMIN_FAIL_LIMIT) return 'locked';
  const g = await env.DB.prepare("SELECT COUNT(*) AS n FROM rate WHERE kind = 'adminfail' AND ts > ?").bind(now - 3600e3).first();
  if (g && g.n >= ADMIN_FAIL_GLOBAL) return 'locked';
  const auth = req.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (env.ADMIN_KEY && env.ADMIN_KEY.length >= 6 && safeEqual(token, env.ADMIN_KEY)) return 'ok';
  await env.DB.prepare('INSERT INTO rate (k, kind, ts) VALUES (?, ?, ?)').bind(k, 'adminfail', now).run();
  return 'denied';
}

async function adminList(req, env, url) {
  const sort = url.searchParams.get('sort') === 'stars' ? 'rating' : 'created_at';
  const dir = url.searchParams.get('dir') === 'asc' ? 'ASC' : 'DESC';
  const order = sort === 'rating' ? `rating ${dir}, created_at DESC` : `created_at ${dir}`;
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 200));
  const [items, stats, dist] = await Promise.all([
    env.DB.prepare(`SELECT id, rating, name, comment, created_at, app_version, lang, consent, public FROM feedback ORDER BY ${order} LIMIT ?`).bind(limit).all(),
    env.DB.prepare('SELECT COUNT(*) AS count, AVG(rating) AS avg FROM feedback').first(),
    env.DB.prepare('SELECT rating, COUNT(*) AS n FROM feedback GROUP BY rating').all(),
  ]);
  const d = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }; (dist.results || []).forEach((r) => { d[r.rating] = r.n; });
  return json(req, env, { ok: true, count: stats.count || 0, avg: stats.avg == null ? null : Math.round(stats.avg * 100) / 100, dist: d, items: items.results || [] });
}


/* Öffentliche Bewertungen: echter Durchschnitt aller Bewertungen + nur vom Entwickler freigegebene Kommentare (mit Einverständnis) */
async function publicReviews(req, env) {
  const [stats, items] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS count, AVG(rating) AS avg FROM feedback').first(),
    env.DB.prepare("SELECT id, rating, name, comment, created_at, lang FROM feedback WHERE public = 1 AND consent = 1 AND comment != '' ORDER BY created_at DESC LIMIT 20").all(),
  ]);
  const r = json(req, env, { ok: true, count: stats.count || 0, avg: stats.avg == null ? null : Math.round(stats.avg * 10) / 10,
    items: (items.results || []).map((x) => ({ ...x, comment: String(x.comment).slice(0, 400) })) });
  r.headers.set('Cache-Control', 'public, max-age=300');
  return r;
}

/* ===================== Statistik (Zähler) ===================== */
const ON_W = 120000;                 // Online-Fenster der App (2 Min.)
const EV_MAX = 10;                   // Zähler pro Anfrage
const EV_LIMIT = 400;                // Zähler je Netz (anonym) pro 10 Min. – großzügig wegen Mobilfunk-Sammel-IPs
const ymdUTC = (ms) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');
function dateOk(s) { // nur gestern/heute/morgen (Zeitzonen-Spielraum) – alte Tage sind unveränderlich
  const now = Date.now(); return [-1, 0, 1].some((o) => ymdUTC(now + o * 86400e3) === s);
}
function keyOk(k) {
  if (typeof k !== 'string' || k.length > 24) return false;
  if (/^(users|inst|ios|pro-users|unlocks|(um|uc|bad|reuse)-all)$/.test(k)) return true;
  if (k === 'web-open') return true;                                  // Besuche der Startseite (wahl.html)
  let m;
  if ((m = k.match(/^(d|di|dios|iosn|n|um|uc|bad|reuse)-(\d{8})$/))) return dateOk(m[2]);
  if (/^cc-[A-Z]{2}$/.test(k)) return true;
  if (/^f(wl|rs|rg|pf)-all$/.test(k)) return true;                    // Registrierungs-Trichter, Profil ausgefüllt (pf)
  if ((m = k.match(/^f(wl|rs|rg|pf)-(\d{8})$/))) return dateOk(m[2]);
  if (/^ag-(14|18|25|35|45|55)$/.test(k)) return true;                 // Altersgruppe neuer Profile (nur Summe)
  if (/^c-\d{6}$/.test(k)) return true;
  if ((m = k.match(/^on-(\d{6,10})$/))) return Math.abs(Number(m[1]) - Math.floor(Date.now() / ON_W)) <= 1;
  return false;
}
const evRate = new Map(); // pro Worker-Instanz, kostet keine Datenbank-Schreibvorgänge
function evAllowed(k, n) {
  const now = Date.now(); let e = evRate.get(k);
  if (!e || now - e.t > 600e3) { e = { t: now, n: 0 }; evRate.set(k, e); }
  if (evRate.size > 5000) evRate.clear();
  e.n += n; return e.n <= EV_LIMIT;
}
/* Statistik-Neustart: einmalig alle Besucher-Zähler löschen (Geräte, aktiv, neu, online, Länder, Trichter, Vollversion-Geräte).
   NICHT angefasst: Konten, Lizenzen, Freischalt-Codes (c-…), Code-Sicherheit (um/uc/bad/reuse), unlocks, KI-/Stimmen-Kontingent, Bewertungen.
   Die App setzt mit derselben Nummer ihre Merker zurück, damit jedes echte Gerät neu gezählt wird. */
const STATS_EPOCH = 20261217;
let statsEpochOk = false;
async function ensureStatsEpoch(db) {
  if (statsEpochOk) return;
  const r = await db.prepare("SELECT v FROM counters WHERE k = 'stats-epoch'").first();
  if (!r || r.v < STATS_EPOCH) {
    await db.batch([
      db.prepare(`DELETE FROM counters WHERE k IN ('users','inst','ios','pro-users')
        OR k GLOB 'd-[0-9]*' OR k GLOB 'di-[0-9]*' OR k GLOB 'dios-[0-9]*' OR k GLOB 'n-[0-9]*' OR k GLOB 'on-[0-9]*' OR k GLOB 'cc-[A-Z][A-Z]'
        OR k GLOB 'fwl-*' OR k GLOB 'frs-*' OR k GLOB 'frg-*'`),
      db.prepare("INSERT INTO counters (k, v) VALUES ('stats-epoch', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(STATS_EPOCH),
      db.prepare("INSERT INTO counters (k, v) VALUES ('stats-reset-at', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(Math.floor(Date.now() / 1000)),
    ]);
  }
  statsEpochOk = true;
}
async function postEvents(req, env) {
  await ensureStatsEpoch(env.DB);
  let body; try { body = await req.json(); } catch (e) { return json(req, env, { ok: false, error: 'bad_json' }, 400); }
  const keys = [...new Set(Array.isArray(body.k) ? body.k : [])].slice(0, EV_MAX).filter(keyOk);
  if (!keys.length) return json(req, env, { ok: false, error: 'keys' }, 400);
  if (!evAllowed(await clientKey(req, env), keys.length)) return json(req, env, { ok: false, error: 'rate' }, 429);
  const r = await env.DB.prepare(`INSERT INTO counters (k, v) SELECT value, 1 FROM json_each(?) WHERE true
      ON CONFLICT(k) DO UPDATE SET v = v + 1 RETURNING k, v`).bind(JSON.stringify(keys)).all();
  const out = {}; (r.results || []).forEach((x) => { out[x.k] = x.v; });
  if (Math.random() < 0.01) { // alte Online-Zähler aufräumen (älter als 1 Tag)
    const old = Math.floor(Date.now() / ON_W) - 720;
    await env.DB.prepare("DELETE FROM counters WHERE k >= 'on-' AND k < ?").bind('on-' + old).run();
  }
  return json(req, env, { ok: true, v: out });
}
const RANGES = [['cc-', 'cc.'], ['um-2', 'um-3'], ['uc-2', 'uc-3'], ['bad-2', 'bad-3'], ['reuse-2', 'reuse-3']];
async function adminStats(req, env) {
  await ensureStatsEpoch(env.DB);
  let body = {}; try { body = await req.json(); } catch (e) {}
  const keys = (Array.isArray(body.k) ? body.k : []).filter((k) => typeof k === 'string' && k.length <= 24).slice(0, 500);
  const db = env.DB;
  const res = await db.batch([
    db.prepare('SELECT k, v FROM counters WHERE k IN (SELECT value FROM json_each(?))').bind(JSON.stringify(keys)),
    ...RANGES.map(([a, b]) => db.prepare('SELECT k, v FROM counters WHERE k >= ? AND k < ?').bind(a, b)),
    db.prepare('SELECT COUNT(*) AS n, AVG(rating) AS avg FROM feedback'),
  ]);
  const v = {}; res.slice(0, 1 + RANGES.length).forEach((r) => (r.results || []).forEach((x) => { v[x.k] = x.v; }));
  const fb = (res[res.length - 1].results || [])[0] || {};
  return json(req, env, { ok: true, now: Date.now(), v, fb: { n: fb.n || 0, avg: fb.avg == null ? null : Math.round(fb.avg * 100) / 100 } });
}
async function adminImport(req, env) { // Altdaten aus Abacus: setzt höchstens hoch (MAX), nie runter – beliebig oft wiederholbar
  let body = {}; try { body = await req.json(); } catch (e) {}
  const items = (Array.isArray(body.items) ? body.items : []).filter((x) => Array.isArray(x) && typeof x[0] === 'string' && x[0].length <= 24
    && /^[a-z]+(-[A-Za-z0-9]+)*$/.test(x[0]) && Number.isInteger(x[1]) && x[1] >= 0 && x[1] < 1e9).slice(0, 1000);
  if (!items.length) return json(req, env, { ok: true, n: 0 });
  await env.DB.prepare(`INSERT INTO counters (k, v) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?) WHERE true
      ON CONFLICT(k) DO UPDATE SET v = MAX(v, excluded.v)`).bind(JSON.stringify(items)).run();
  return json(req, env, { ok: true, n: items.length });
}

/* ===================== Trainingsplan teilen (kurzer Code) ===================== */
// Plan wird 30 Tage unter einem 6-stelligen Code gespeichert, damit Freunde ihn direkt in der App eingeben können.
const PLAN_KEEP = 30 * 86400e3;
let planReady = false;
async function plans(req, env, url) {
  const db = env.DB; const now = Date.now();
  if (!planReady) { await db.prepare('CREATE TABLE IF NOT EXISTS shared_plans (code TEXT PRIMARY KEY, data TEXT NOT NULL, created INTEGER, expires INTEGER)').run(); planReady = true; }
  if (url.pathname === '/plan' && req.method === 'POST') {
    const raw = await req.text();
    if (raw.length > 30000) return json(req, env, { ok: false, error: 'size' }, 413);
    let p; try { p = JSON.parse(raw); } catch (e) { return json(req, env, { ok: false, error: 'bad_json' }, 400); }
    if (!p || !Array.isArray(p.days) || !p.days.length || p.days.length > 7) return json(req, env, { ok: false, error: 'plan' }, 400);
    const k = await clientKey(req, env);
    if (await countSince(db, k, 'plan', now - 86400e3) >= 40) return json(req, env, { ok: false, error: 'rate' }, 429);
    let code = '';
    for (let i = 0; i < 5 && !code; i++) { const c = rid(6); if (!(await db.prepare('SELECT 1 AS x FROM shared_plans WHERE code = ?').bind(c).first())) code = c; }
    if (!code) return json(req, env, { ok: false, error: 'busy' }, 503);
    await db.batch([
      db.prepare('INSERT INTO shared_plans (code, data, created, expires) VALUES (?, ?, ?, ?)').bind(code, raw, now, now + PLAN_KEEP),
      db.prepare('INSERT INTO rate (k, kind, ts) VALUES (?, ?, ?)').bind(k, 'plan', now),
      db.prepare('DELETE FROM shared_plans WHERE expires < ?').bind(now),
    ]);
    return json(req, env, { ok: true, code, expires: now + PLAN_KEEP });
  }
  const m = url.pathname.match(/^\/plan\/([A-Za-z0-9]{6})$/);
  if (m && req.method === 'GET') {
    const r = await db.prepare('SELECT data FROM shared_plans WHERE code = ? AND expires > ?').bind(m[1].toUpperCase(), now).first();
    if (!r) return json(req, env, { ok: false, error: 'invalid' }, 404);
    let plan = null; try { plan = JSON.parse(r.data); } catch (e) {}
    return json(req, env, { ok: true, plan });
  }
  return json(req, env, { ok: false, error: 'not_found' }, 404);
}

/* ===================== Freunde & Gruppen ===================== */
// Anonym: Spitzname + zufällige ID. Geheimnis nur als Hash gespeichert. Aktivitäten werden nach 90 Tagen gelöscht.
const FR_GROUP_MAX = 20;
const FR_ACT_KEEP = 90 * 86400e3;
const FR_EMOJI = ['💪', '🔥', '👏'];
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const rid = (n) => { const b = crypto.getRandomValues(new Uint8Array(n)); return [...b].map((x) => ABC[x % ABC.length]).join(''); };
let frReady = false;
async function frSchema(db) {
  if (frReady) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fr_members (id TEXT PRIMARY KEY, sh TEXT NOT NULL, nick TEXT NOT NULL, created INTEGER, last INTEGER,
      paused INTEGER NOT NULL DEFAULT 0, tot_tr INTEGER NOT NULL DEFAULT 0, tot_min INTEGER NOT NULL DEFAULT 0, tot_vol INTEGER NOT NULL DEFAULT 0, tot_pr INTEGER NOT NULL DEFAULT 0)`),
    db.prepare('CREATE TABLE IF NOT EXISTS fr_links (a TEXT NOT NULL, b TEXT NOT NULL, created INTEGER, PRIMARY KEY (a, b))'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_frl_b ON fr_links(b)'),
    db.prepare('CREATE TABLE IF NOT EXISTS fr_groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, owner TEXT NOT NULL, created INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS fr_gm (g TEXT NOT NULL, m TEXT NOT NULL, joined INTEGER, PRIMARY KEY (g, m))'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_frgm_m ON fr_gm(m)'),
    db.prepare('CREATE TABLE IF NOT EXISTS fr_inv (code TEXT PRIMARY KEY, kind TEXT NOT NULL, ref TEXT NOT NULL, created INTEGER, expires INTEGER)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS fr_acts (id INTEGER PRIMARY KEY AUTOINCREMENT, m TEXT NOT NULL, ts INTEGER NOT NULL, data TEXT NOT NULL)`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_fra_m ON fr_acts(m, ts)'),
    db.prepare('CREATE TABLE IF NOT EXISTS fr_reacts (act INTEGER NOT NULL, m TEXT NOT NULL, e TEXT NOT NULL, PRIMARY KEY (act, m))'),
  ]);
  frReady = true;
}
const nickOk = (s) => clean(s, 24).replace(/[<>]/g, '');
async function frAuth(req, env) {
  const id = req.headers.get('X-Mid') || '', sec = req.headers.get('X-Msec') || '';
  if (!/^[A-Z0-9]{10}$/.test(id) || sec.length < 20) return null;
  const m = await env.DB.prepare('SELECT * FROM fr_members WHERE id = ?').bind(id).first();
  if (!m || !safeEqual(await sha256((env.SALT || 'salt') + '|fr|' + sec), m.sh)) return null;
  return m;
}
// alle Mitglieder, deren Aktivitäten ich sehen darf (ich, direkte Freunde, Mitglieder meiner Gruppen)
async function frVisible(db, me) {
  const r = await db.batch([
    db.prepare('SELECT b AS x FROM fr_links WHERE a = ? UNION SELECT a AS x FROM fr_links WHERE b = ?').bind(me, me),
    db.prepare('SELECT DISTINCT o.m AS x FROM fr_gm o JOIN fr_gm mine ON o.g = mine.g WHERE mine.m = ?').bind(me),
  ]);
  const friends = (r[0].results || []).map((x) => x.x);
  const s = new Set([me, ...friends, ...(r[1].results || []).map((x) => x.x)]);
  return { friends, all: [...s] };
}
const wkStart = (ms) => { // Montag 0 Uhr (deutsche Zeit, vereinfacht UTC+1)
  const d = new Date(ms + 3600e3); const day = (d.getUTCDay() + 6) % 7; d.setUTCHours(0, 0, 0, 0); return d.getTime() - day * 86400e3 - 3600e3;
};
async function friends(req, env, url) {
  const db = env.DB; await frSchema(db);
  const p = url.pathname.slice(3); // nach "/f/"
  let body = {}; if (req.method === 'POST') { try { body = await req.json(); } catch (e) {} }
  const J = (d, s) => json(req, env, d, s);
  if (p === 'register') {
    const k = await clientKey(req, env); const now = Date.now();
    if (await countSince(db, k, 'frreg', now - 86400e3) >= 30) return J({ ok: false, error: 'rate' }, 429);
    const nick = nickOk(body.nick); if (nick.length < 2) return J({ ok: false, error: 'nick' }, 400);
    const id = rid(10), sec = rid(32);
    await db.batch([
      db.prepare('INSERT INTO fr_members (id, sh, nick, created, last) VALUES (?, ?, ?, ?, ?)').bind(id, await sha256((env.SALT || 'salt') + '|fr|' + sec), nick, now, now),
      db.prepare('INSERT INTO rate (k, kind, ts) VALUES (?, ?, ?)').bind(k, 'frreg', now),
    ]);
    return J({ ok: true, id, secret: sec, nick });
  }
  const me = await frAuth(req, env); if (!me) return J({ ok: false, error: 'auth' }, 401);
  const now = Date.now();
  if (p === 'me') {
    const nick = body.nick != null ? nickOk(body.nick) : me.nick; if (nick.length < 2) return J({ ok: false, error: 'nick' }, 400);
    const paused = body.paused != null ? (body.paused ? 1 : 0) : me.paused;
    await db.prepare('UPDATE fr_members SET nick = ?, paused = ?, last = ? WHERE id = ?').bind(nick, paused, now, me.id).run();
    return J({ ok: true, nick, paused: !!paused });
  }
  if (p === 'delete') { // alles von mir löschen; eigene Gruppen werden aufgelöst
    const own = ((await db.prepare('SELECT id FROM fr_groups WHERE owner = ?').bind(me.id).all()).results || []).map((x) => x.id);
    const st = [
      db.prepare('DELETE FROM fr_reacts WHERE m = ? OR act IN (SELECT id FROM fr_acts WHERE m = ?)').bind(me.id, me.id),
      db.prepare('DELETE FROM fr_acts WHERE m = ?').bind(me.id),
      db.prepare('DELETE FROM fr_links WHERE a = ? OR b = ?').bind(me.id, me.id),
      db.prepare('DELETE FROM fr_gm WHERE m = ?').bind(me.id),
      db.prepare("DELETE FROM fr_inv WHERE kind = 'duo' AND ref = ?").bind(me.id),
      db.prepare('DELETE FROM fr_members WHERE id = ?').bind(me.id),
    ];
    for (const g of own.slice(0, 10)) st.push(db.prepare('DELETE FROM fr_gm WHERE g = ?').bind(g), db.prepare("DELETE FROM fr_inv WHERE kind = 'group' AND ref = ?").bind(g), db.prepare('DELETE FROM fr_groups WHERE id = ?').bind(g));
    await db.batch(st); return J({ ok: true });
  }
  if (p === 'invite') {
    let kind = 'duo', ref = me.id;
    if (body.g) { const g = await db.prepare('SELECT g FROM fr_gm WHERE g = ? AND m = ?').bind(String(body.g), me.id).first(); if (!g) return J({ ok: false, error: 'group' }, 403); kind = 'group'; ref = g.g; }
    const n = await db.prepare('SELECT COUNT(*) AS n FROM fr_inv WHERE ref = ? AND created > ?').bind(ref, now - 86400e3).first();
    if (n && n.n >= 30) return J({ ok: false, error: 'rate' }, 429);
    const code = rid(8);
    await db.batch([
      db.prepare('INSERT INTO fr_inv (code, kind, ref, created, expires) VALUES (?, ?, ?, ?, ?)').bind(code, kind, ref, now, now + 7 * 86400e3),
      db.prepare('DELETE FROM fr_inv WHERE expires < ?').bind(now),
    ]);
    return J({ ok: true, code, kind });
  }
  if (p === 'peek' || p === 'accept') {
    const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const inv = await db.prepare('SELECT * FROM fr_inv WHERE code = ? AND expires > ?').bind(code, now).first();
    if (!inv) return J({ ok: false, error: 'invalid' }, 404);
    if (inv.kind === 'duo') {
      const o = await db.prepare('SELECT id, nick FROM fr_members WHERE id = ?').bind(inv.ref).first();
      if (!o) return J({ ok: false, error: 'invalid' }, 404);
      if (o.id === me.id) return J({ ok: false, error: 'self' }, 400);
      const [a, b] = [me.id, o.id].sort();
      const has = await db.prepare('SELECT 1 AS x FROM fr_links WHERE a = ? AND b = ?').bind(a, b).first();
      if (p === 'peek') return J({ ok: true, kind: 'duo', nick: o.nick, already: !!has });
      await db.batch([db.prepare('INSERT OR IGNORE INTO fr_links (a, b, created) VALUES (?, ?, ?)').bind(a, b, now), db.prepare('DELETE FROM fr_inv WHERE code = ?').bind(code)]);
      return J({ ok: true, kind: 'duo', nick: o.nick });
    }
    const g = await db.prepare('SELECT grp.id, grp.name, (SELECT COUNT(*) FROM fr_gm x WHERE x.g = grp.id) AS n, (SELECT 1 FROM fr_gm y WHERE y.g = grp.id AND y.m = ?) AS mine FROM fr_groups grp WHERE grp.id = ?').bind(me.id, inv.ref).first();
    if (!g) return J({ ok: false, error: 'invalid' }, 404);
    if (p === 'peek') return J({ ok: true, kind: 'group', name: g.name, n: g.n, already: !!g.mine });
    if (!g.mine && g.n >= FR_GROUP_MAX) return J({ ok: false, error: 'full' }, 400);
    await db.prepare('INSERT OR IGNORE INTO fr_gm (g, m, joined) VALUES (?, ?, ?)').bind(g.id, me.id, now).run();
    return J({ ok: true, kind: 'group', name: g.name, g: g.id });
  }
  if (p === 'group') {
    const name = nickOk(body.name); if (name.length < 2) return J({ ok: false, error: 'name' }, 400);
    const n = await db.prepare('SELECT COUNT(*) AS n FROM fr_groups WHERE owner = ?').bind(me.id).first();
    if (n && n.n >= 10) return J({ ok: false, error: 'limit' }, 400);
    const id = rid(10);
    await db.batch([db.prepare('INSERT INTO fr_groups (id, name, owner, created) VALUES (?, ?, ?, ?)').bind(id, name, me.id, now),
      db.prepare('INSERT INTO fr_gm (g, m, joined) VALUES (?, ?, ?)').bind(id, me.id, now)]);
    return J({ ok: true, g: id, name });
  }
  if (p === 'leave') {
    const g = await db.prepare('SELECT * FROM fr_groups WHERE id = ?').bind(String(body.g || '')).first();
    if (!g) return J({ ok: true });
    if (g.owner === me.id) await db.batch([db.prepare('DELETE FROM fr_gm WHERE g = ?').bind(g.id), db.prepare("DELETE FROM fr_inv WHERE kind = 'group' AND ref = ?").bind(g.id), db.prepare('DELETE FROM fr_groups WHERE id = ?').bind(g.id)]);
    else await db.prepare('DELETE FROM fr_gm WHERE g = ? AND m = ?').bind(g.id, me.id).run();
    return J({ ok: true, dissolved: g.owner === me.id });
  }
  if (p === 'kick') {
    const g = await db.prepare('SELECT * FROM fr_groups WHERE id = ? AND owner = ?').bind(String(body.g || ''), me.id).first();
    if (!g || body.m === me.id) return J({ ok: false, error: 'forbidden' }, 403);
    await db.prepare('DELETE FROM fr_gm WHERE g = ? AND m = ?').bind(g.id, String(body.m || '')).run(); return J({ ok: true });
  }
  if (p === 'unlink') {
    const [a, b] = [me.id, String(body.m || '')].sort();
    await db.prepare('DELETE FROM fr_links WHERE a = ? AND b = ?').bind(a, b).run(); return J({ ok: true });
  }
  if (p === 'act') {
    if (me.paused) return J({ ok: true, paused: true });
    const n = await db.prepare('SELECT COUNT(*) AS n FROM fr_acts WHERE m = ? AND ts > ?').bind(me.id, now - 86400e3).first();
    if (n && n.n >= 12) return J({ ok: false, error: 'rate' }, 429);
    const num = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
    const prs = (Array.isArray(body.prs) ? body.prs : []).slice(0, 10).map((x) => ({ n: clean(x && x.n, 40), kg: Math.max(0, Math.min(1000, Number(x && x.kg) || 0)) })).filter((x) => x.n && x.kg);
    const d = { name: clean(body.name, 40), min: num(body.min, 600), ex: num(body.ex, 60), sets: num(body.sets, 300), vol: num(body.vol, 200000), prs };
    if (!d.sets) return J({ ok: false, error: 'empty' }, 400);
    const st = [
      db.prepare('INSERT INTO fr_acts (m, ts, data) VALUES (?, ?, ?)').bind(me.id, now, JSON.stringify(d)),
      db.prepare('UPDATE fr_members SET tot_tr = tot_tr + 1, tot_min = tot_min + ?, tot_vol = tot_vol + ?, tot_pr = tot_pr + ?, last = ? WHERE id = ?').bind(d.min, d.vol, prs.length, now, me.id),
    ];
    if (Math.random() < 0.05) st.push(db.prepare('DELETE FROM fr_reacts WHERE act IN (SELECT id FROM fr_acts WHERE ts < ?)').bind(now - FR_ACT_KEEP), db.prepare('DELETE FROM fr_acts WHERE ts < ?').bind(now - FR_ACT_KEEP));
    await db.batch(st); return J({ ok: true });
  }
  if (p === 'react') {
    const act = Number(body.act); const e = FR_EMOJI.includes(body.e) ? body.e : '';
    const a = await db.prepare('SELECT m FROM fr_acts WHERE id = ?').bind(act).first(); if (!a) return J({ ok: false, error: 'act' }, 404);
    const vis = await frVisible(db, me.id); if (!vis.all.includes(a.m)) return J({ ok: false, error: 'forbidden' }, 403);
    if (e) await db.prepare('INSERT INTO fr_reacts (act, m, e) VALUES (?, ?, ?) ON CONFLICT(act, m) DO UPDATE SET e = excluded.e').bind(act, me.id, e).run();
    else await db.prepare('DELETE FROM fr_reacts WHERE act = ? AND m = ?').bind(act, me.id).run();
    return J({ ok: true });
  }
  if (p === 'feed') {
    const vis = await frVisible(db, me.id); const V = JSON.stringify(vis.all); const since = now - 70 * 86400e3;
    const r = await db.batch([
      db.prepare('SELECT id, nick, tot_tr, tot_min, tot_vol, tot_pr, last, paused FROM fr_members WHERE id IN (SELECT value FROM json_each(?))').bind(V),
      db.prepare('SELECT g.id, g.name, g.owner, gm.m FROM fr_groups g JOIN fr_gm gm ON gm.g = g.id WHERE g.id IN (SELECT g FROM fr_gm WHERE m = ?) ORDER BY gm.joined').bind(me.id),
      db.prepare('SELECT id, m, ts, data FROM fr_acts WHERE m IN (SELECT value FROM json_each(?)) AND ts > ? ORDER BY ts DESC LIMIT 1500').bind(V, since),
      db.prepare('SELECT r.act, r.m, r.e FROM fr_reacts r JOIN (SELECT id FROM fr_acts WHERE m IN (SELECT value FROM json_each(?)) ORDER BY ts DESC LIMIT 60) x ON x.id = r.act').bind(V),
      db.prepare('UPDATE fr_members SET last = ? WHERE id = ?').bind(now, me.id),
    ]);
    const mem = {}; (r[0].results || []).forEach((x) => { mem[x.id] = x; });
    const groups = {}; (r[1].results || []).forEach((x) => { const g = groups[x.id] = groups[x.id] || { id: x.id, name: x.name, owner: x.owner, members: [] }; g.members.push(x.m); });
    const acts = (r[2].results || []).map((x) => ({ id: x.id, m: x.m, ts: x.ts, ...JSON.parse(x.data) }));
    const re = {}; (r[3].results || []).forEach((x) => { (re[x.act] = re[x.act] || []).push({ m: x.m, e: x.e }); });
    // Wochenwerte + Serie (Wochen in Folge mit mind. 2 Trainings)
    const w0 = wkStart(now), stats = {};
    for (const id of vis.all) stats[id] = { tr: 0, min: 0, vol: 0, pr: 0, streak: 0 };
    const perWeek = {};
    for (const a of acts) {
      const s = stats[a.m]; if (!s) continue;
      if (a.ts >= w0) { s.tr++; s.min += a.min || 0; s.vol += a.vol || 0; s.pr += (a.prs || []).length; }
      const wk = Math.round((w0 - wkStart(a.ts)) / (7 * 86400e3)); const k = a.m + '|' + wk; perWeek[k] = (perWeek[k] || 0) + 1;
    }
    for (const id of vis.all) { let n = 0, w = (perWeek[id + '|0'] || 0) >= 2 ? 0 : 1; while ((perWeek[id + '|' + w] || 0) >= 2) { n++; w++; } stats[id].streak = n; }
    const people = Object.values(mem).map((x) => ({ id: x.id, nick: x.nick, last: x.last, tot: { tr: x.tot_tr, min: x.tot_min, vol: x.tot_vol, pr: x.tot_pr }, wk: stats[x.id], friend: vis.friends.includes(x.id) }));
    return J({ ok: true, now, me: { id: me.id, nick: me.nick, paused: !!me.paused }, people, groups: Object.values(groups),
      acts: acts.slice(0, 60).map((a) => ({ ...a, re: re[a.id] || [] })) });
  }
  return J({ ok: false, error: 'not_found' }, 404);
}

/* ===================== Freischalt-Codes mit Laufzeit ===================== */
// 8-stellige Codes, nur auf dem Server erzeugt und geprüft; Laufzeit 1–12 Monate; jeder Code genau einmal.
let codeReady = false;
async function codeSchema(db) {
  if (codeReady) return;
  await db.prepare('CREATE TABLE IF NOT EXISTS codes (code TEXT PRIMARY KEY, months INTEGER NOT NULL, created INTEGER, redeemed INTEGER, expires INTEGER, tag TEXT)').run();
  for (const col of ['expires INTEGER', 'tag TEXT']) { try { await db.prepare('ALTER TABLE codes ADD COLUMN ' + col).run(); } catch (e) { /* Spalte existiert schon */ } }
  codeReady = true;
}
async function adminCode(req, env) { // ein Code oder ein ganzer Stapel (Kooperationen)
  let body = {}; try { body = await req.json(); } catch (e) {}
  const months = Math.round(Number(body.months));
  if (!(months >= 1 && months <= 12)) return json(req, env, { ok: false, error: 'months' }, 400);
  const count = Math.max(1, Math.min(50, Math.round(Number(body.count) || 1)));
  const expires = Number(body.expires) > Date.now() ? Math.round(Number(body.expires)) : null;
  const tag = clean(body.tag, 40) || null;
  await codeSchema(env.DB);
  const out = [], now = Date.now();
  for (let round = 0; round < 3 && out.length < count; round++) {
    const want = new Set(); while (want.size < count - out.length) want.add(String(10000000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 90000000)));
    const r = await env.DB.prepare(`INSERT INTO codes (code, months, created, expires, tag) SELECT value, ?, ?, ?, ? FROM json_each(?) WHERE true
        ON CONFLICT(code) DO NOTHING RETURNING code`).bind(months, now, expires, tag, JSON.stringify([...want])).all();
    (r.results || []).forEach((x) => out.push(x.code));
  }
  if (!out.length) return json(req, env, { ok: false, error: 'server' }, 500);
  return json(req, env, { ok: true, code: out[0], codes: out, months, expires, tag });
}
async function adminCodes(req, env) { // die neuesten Codes mit Einlöse-Stand für die Liste im Entwickler-Modus
  await codeSchema(env.DB);
  const { results } = await env.DB.prepare('SELECT code, months, created, redeemed, expires, tag FROM codes ORDER BY created DESC, code LIMIT 500').all();
  return json(req, env, { ok: true, items: results });
}
async function redeem(req, env) {
  let body = {}; try { body = await req.json(); } catch (e) {}
  const code = String(body.code || '').replace(/\D/g, '');
  const db = env.DB; await codeSchema(db);
  const k = await clientKey(req, env), now = Date.now();
  if (await countSince(db, k, 'codefail', now - 3600e3) >= 10) return json(req, env, { ok: false, error: 'rate' }, 429);
  const fail = async (error, status) => { await db.prepare('INSERT INTO rate (k, kind, ts) VALUES (?, ?, ?)').bind(k, 'codefail', now).run(); return json(req, env, { ok: false, error }, status); };
  if (!/^\d{8}$/.test(code)) return fail('invalid', 400);
  const row = await db.prepare('SELECT months, redeemed, expires FROM codes WHERE code = ?').bind(code).first();
  if (!row) return fail('invalid', 404);
  if (row.redeemed) return fail('used', 409);
  if (row.expires && now > row.expires) return json(req, env, { ok: false, error: 'expired' }, 410);
  const r = await db.prepare('UPDATE codes SET redeemed = ? WHERE code = ? AND redeemed IS NULL').bind(now, code).run();
  if (!(r.meta && r.meta.changes)) return fail('used', 409);
  await db.prepare("INSERT INTO counters (k, v) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET v = v + 1").bind('c-' + code).run();
  return json(req, env, { ok: true, months: row.months });
}


/* ===================== Lebensmittel-Suche (Open Food Facts + USDA FoodData Central) =====================
 * - Open Food Facts: Lizenz ODbL (Datenbank) / Inhalte DbCL – Quellenangabe „© Open Food Facts contributors“.
 * - USDA FoodData Central: gemeinfrei (CC0). Schlüssel optional als Secret FDC_API_KEY, sonst DEMO_KEY mit Tageslimit.
 * - Keine Nutzerdaten werden weitergegeben: an die Quellen geht nur der Suchbegriff bzw. der Barcode.
 * - Zwischenspeicher: Cloudflare-Cache (Suchen, 3 Tage) + D1 (Barcodes, 30 Tage) → wenige Anfragen an die Quellen.
 * - Fehlende Werte bleiben null (nie 0 erfinden); unplausible Datensätze werden aussortiert.
 */
const FOOD_UA = 'DrMuskelCoach/2.0 (https://drmuskelcoach.com/)';
const OFF_FIELDS = 'code,product_name,product_name_de,generic_name_de,brands,stores,quantity,serving_size,serving_quantity,nutriments,allergens_tags,ingredients_text_de,ingredients_text,categories_tags,last_modified_t,countries_tags,nutriscore_grade';
const FOOD_UP = { n: 0, t: 0 }; // einfache Drossel je Worker-Instanz für Anfragen an die Quellen
function upOk(max) { const now = Date.now(); if (now - FOOD_UP.t > 60e3) { FOOD_UP.t = now; FOOD_UP.n = 0; } return ++FOOD_UP.n <= max; }
const num = (v) => { if (v === undefined || v === null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
function plausible(f) {
  if (f.kcal == null) return false;
  if (f.kcal < 0 || f.kcal > 950) return false;
  for (const k of ['p', 'c', 'f', 'sug', 'fib', 'sat']) if (f[k] != null && (f[k] < 0 || f[k] > 100)) return false;
  if (f.salt != null && (f.salt < 0 || f.salt > 100)) return false;
  if (f.sug != null && f.c != null && f.sug > f.c + 1) return false;
  if (f.sat != null && f.f != null && f.sat > f.f + 1) return false;
  if (f.p != null && f.c != null && f.f != null) {
    if (f.p + f.c + f.f > 105) return false;
    const calc = 4 * f.p + 4 * f.c + 9 * f.f + 2 * (f.fib || 0);
    if (Math.abs(calc - f.kcal) > Math.max(60, 0.35 * f.kcal) && !(f.kcal < 30 && calc < 60)) return false; // Alkohol/Polyole ausgenommen bei kleinen Werten
  }
  return true;
}
const firstStr = (v) => (Array.isArray(v) ? v[0] : v) || '';
function mapOFF(p) {
  if (!p) return null; const nu = p.nutriments || {};
  const g = (k) => num(nu[k + '_100g']);
  const name = String(p.product_name_de || firstStr(p.product_name) || p.generic_name_de || '').trim(); if (!name) return null;
  let kcal = g('energy-kcal'); const kj = g('energy-kj') ?? g('energy');
  if (kcal == null && kj != null) kcal = Math.round(kj / 4.184);
  const brands = (Array.isArray(p.brands) ? p.brands.join(',') : String(p.brands || '')).replace(/(^|,)\s*\w\w:/g, '$1');
  const cats = Array.isArray(p.categories_tags) ? p.categories_tags.join(' ') : '';
  const liquid = /\d\s*(ml|cl|l)\b/i.test(p.quantity || '') || /beverages|getraenke|drinks/.test(cats);
  const sq = num(p.serving_quantity);
  const f = {
    id: 'off:' + p.code, ean: String(p.code || ''), n: name.slice(0, 140), brand: brands.split(',')[0].trim() || null,
    store: ((Array.isArray(p.stores) ? p.stores.join(', ') : p.stores) || '').replace(/(^|, )\w\w:/g, '$1') || null,
    src: 'off', q: 'mfr', cat: 'O', unit: liquid ? 'ml' : 'g',
    kcal: kcal == null ? null : Math.round(kcal), kj: kj == null ? null : Math.round(kj),
    p: r1(g('proteins')), c: r1(g('carbohydrates')), f: r1(g('fat')), sat: r1(g('saturated-fat')), sug: r1(g('sugars')), fib: r1(g('fiber')),
    salt: g('salt') == null ? null : Math.round(g('salt') * 100) / 100, na: g('sodium') == null ? null : Math.round(g('sodium') * 1000) / 1000,
    ns: /^[a-e]$/.test(p.nutriscore_grade) ? p.nutriscore_grade : null,
    portion: sq && sq > 0 && sq < 2000 ? { g: sq, label: String(p.serving_size || '1 Portion').slice(0, 40) } : null,
    allergens: (p.allergens_tags || []).map((a) => String(a).replace(/^\w\w:/, '')).join(', ') || null,
    ingredients: String(p.ingredients_text_de || p.ingredients_text || '').slice(0, 600) || null,
    de: Array.isArray(p.countries_tags) ? p.countries_tags.includes('en:germany') : undefined,
    updated: p.last_modified_t ? new Date(p.last_modified_t * 1000).toISOString().slice(0, 10) : null,
    license: 'ODbL – © Open Food Facts contributors',
  };
  return f.ean && plausible(f) ? f : null;
}
const FDC_N = { kcal: [1008, 2047, 2048], p: [1003], c: [1005], f: [1004], sat: [1258], sug: [2000, 1063], fib: [1079], na: [1093] };
function mapFDC(x) {
  if (!x || !x.description) return null;
  const by = {}; for (const n of x.foodNutrients || []) { const id = n.nutrientId || (n.nutrient && n.nutrient.id); const v = num(n.value ?? n.amount); if (id && v != null && by[id] === undefined) by[id] = { v, u: String(n.unitName || (n.nutrient && n.nutrient.unitName) || '').toLowerCase() }; }
  const pick = (k) => { for (const id of FDC_N[k]) if (by[id]) { const { v, u } = by[id]; if (k === 'kcal' && u === 'kj') return v / 4.184; return v; } return null; };
  const na = pick('na'); // mg
  const f = {
    id: 'fdc:' + x.fdcId, n: x.description.charAt(0) + x.description.slice(1).toLowerCase(), brand: x.brandOwner || x.brandName || null,
    src: 'usda', q: 'ref', cat: 'O', unit: 'g',
    kcal: pick('kcal') == null ? null : Math.round(pick('kcal')), kj: pick('kcal') == null ? null : Math.round(pick('kcal') * 4.184),
    p: r1(pick('p')), c: r1(pick('c')), f: r1(pick('f')), sat: r1(pick('sat')), sug: r1(pick('sug')), fib: r1(pick('fib')),
    na: na == null ? null : Math.round(na) / 1000, salt: na == null ? null : Math.round(na * 2.5) / 1000,
    portion: null, allergens: null, ingredients: x.ingredients ? String(x.ingredients).slice(0, 600) : null,
    updated: x.publishedDate || x.modifiedDate || null, dataType: x.dataType || null,
    license: 'Public Domain (CC0) – USDA FoodData Central',
  };
  return plausible(f) ? f : null;
}
async function fetchT(u, opt = {}, ms = 4500) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try { return await fetch(u, { ...opt, signal: ac.signal, headers: { 'User-Agent': FOOD_UA, 'Accept': 'application/json', ...(opt.headers || {}) } }); }
  finally { clearTimeout(t); }
}
async function offSearch(q) {
  // 1. Search-a-licious (schnelle neue OFF-Suche), 2. Ersatz: klassische OFF-Suche
  let sal = null; const dbg = {};
  try {
    const r = await fetchT(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&langs=de,en&page_size=50&fields=${OFF_FIELDS}`);
    dbg.sal = r.status;
    if (r.ok) { const j = await r.json(); const hits = j.hits || j.products || []; if (Array.isArray(hits)) { sal = hits.map(mapOFF).filter(Boolean); dbg.salRaw = hits.length; dbg.salOk = sal.length;
      // Treffer ohne Nährwerte im Suchindex: Nährwerte gesammelt in EINER Anfrage nachladen
      const miss = hits.filter((h) => h && h.code && !(h.nutriments && Object.keys(h.nutriments).length)).slice(0, 24).map((h) => h.code);
      if (miss.length && sal.length < 15) { try {
        const r2 = await fetchT(`https://world.openfoodfacts.org/api/v2/search?code=${miss.join(',')}&fields=${OFF_FIELDS}&page_size=24`, {}, 5000);
        dbg.fill = r2.status; if (r2.ok) { const j2 = await r2.json(); const add = (j2.products || []).map(mapOFF).filter(Boolean); const ord = new Map(miss.map((c, i) => [c, i])); add.sort((a, b) => (ord.get(a.ean) ?? 99) - (ord.get(b.ean) ?? 99)); sal = sal.concat(add); dbg.fillOk = add.length; }
      } catch (e) { dbg.fill = 'err'; } } } }
  } catch (e) { dbg.sal = 'err'; }
  if (sal && sal.length >= 6) return { list: sal, via: 'sal', dbg };
  // wenige/keine Treffer: zusätzlich die klassische Suche (deutscher Katalog zuerst)
  try {
    const r = await fetchT(`https://de.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=40&sort_by=unique_scans_n&fields=${OFF_FIELDS}`, {}, 7000);
    dbg.cgi = r.status; if (!r.ok) throw new Error('off ' + r.status);
    const j = await r.json(); const cgi = (j.products || []).map(mapOFF).filter(Boolean); dbg.cgiRaw = (j.products || []).length; dbg.cgiOk = cgi.length;
    return { list: (sal || []).concat(cgi), via: sal ? 'sal+cgi' : 'cgi', dbg };
  } catch (e) { if (dbg.cgi === undefined) dbg.cgi = 'err'; if (sal) return { list: sal, via: 'sal', dbg }; throw e; }
}
async function fdcSearch(q, env) {
  let key = env.FDC_API_KEY;
  if (!key) { // DEMO_KEY: höchstens 40 Anfragen pro Tag über alle Nutzer
    const k = 'fdc-' + new Date().toISOString().slice(0, 10);
    const row = await env.DB.prepare('SELECT v FROM counters WHERE k = ?').bind(k).first();
    if (row && row.v >= 40) return [];
    await env.DB.prepare('INSERT INTO counters (k, v) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET v = v + 1').bind(k).run();
    key = 'DEMO_KEY';
  }
  const r = await fetchT(`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(q)}&dataType=${encodeURIComponent('Foundation,SR Legacy')}&pageSize=15`);
  if (!r.ok) return [];
  const j = await r.json(); return (j.foods || []).map(mapFDC).filter(Boolean);
}
const ENGLISHISH = /\b(chicken|beef|pork|rice|oats?|egg|eggs|milk|cheese|bread|apple|banana|potato|salmon|tuna|breast|raw|cooked|boiled|fried|butter|yogurt|beans?|peanut|almonds?|nuts?|turkey|fish|oil|sugar|flour|pasta|steak|bacon|ham|spinach|broccoli|avocado|whey|protein)\b/i;
function rankFood(list, q) {
  const words = q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  const hitN = new Map();
  const sc = (f) => { const n = (f.n + ' ' + (f.brand || '') + ' ' + (f.store || '')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    let s = 0, h = 0; for (const w of words) { if (new RegExp('\\b' + w).test(n)) { s += 2; h++; } else if (n.includes(w)) { s += 1; h++; } else s -= 2; }
    hitN.set(f, h);
    if (f.de) s += 1.5; if (f.src === 'usda') s += 0.5; if (f.p != null && f.c != null && f.f != null) s += 0.5; if (f.sat != null && f.sug != null && f.salt != null) s += 0.3;
    s -= Math.min(1.5, f.n.length / 60); return s; };
  const seen = new Set(); const out = [];
  const need = words.length <= 1 ? 0 : words.length - 1; // bei mehreren Wörtern höchstens eins fehlen
  for (const f of list.map((f) => [sc(f), f]).sort((a, b) => b[0] - a[0]).map((x) => x[1])) {
    if (hitN.get(f) < need || (f.src === 'usda' && words.length && hitN.get(f) < Math.ceil(words.length / 2))) continue;
    const k = f.ean ? 'e' + f.ean : 'n' + f.n.toLowerCase() + '|' + (f.brand || '').toLowerCase() + '|' + f.kcal;
    const k2 = 'n' + f.n.toLowerCase().replace(/\s+/g, ' ') + '|' + (f.brand || '').toLowerCase() + '|' + f.kcal + '|' + Math.round(f.p || 0);
    if (seen.has(k) || seen.has(k2)) continue; seen.add(k); seen.add(k2); out.push(f);
  }
  return out;
}
async function foodSearch(req, env, url, ctx) {
  const q = String(url.searchParams.get('q') || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (q.length < 2) return json(req, env, { ok: false, error: 'short' }, 400);
  if (url.searchParams.get('raw') === '1') { // Diagnose: Rohdaten der neuen OFF-Suche (öffentliche Daten)
    const r = await fetchT(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&langs=de,en&page_size=3&fields=${OFF_FIELDS}`);
    const j = await r.json(); const h = (j.hits || []).slice(0, 2).map((x) => ({ ...x, ingredients_text: undefined, ingredients_text_de: undefined }));
    return json(req, env, { ok: true, keys: Object.keys(j), hits: h, mapped: h.map(mapOFF) });
  }
  const cacheKey = new Request('https://food-cache.local/s/v4/' + encodeURIComponent(q.toLowerCase()));
  const cache = caches.default; const hit = await cache.match(cacheKey);
  if (hit) { const d = await hit.json(); return foodJson(req, env, { ...d, cached: true }); }
  if (!upOk(40)) return json(req, env, { ok: false, error: 'busy' }, 429);
  const t0 = Date.now();
  const useFdc = ENGLISHISH.test(q) || !!env.FDC_API_KEY;
  const [off, fdc, own] = await Promise.allSettled([offSearch(q), useFdc ? fdcSearch(q, env) : Promise.resolve([]), searchShared(env.DB, q)]);
  const list = rankFood([...(own.status === 'fulfilled' ? own.value : []), ...(off.status === 'fulfilled' ? off.value.list : []), ...(fdc.status === 'fulfilled' ? fdc.value : [])], q).slice(0, 40);
  const src = { off: off.status === 'fulfilled' ? off.value.via : 'error', dbg: off.status === 'fulfilled' ? off.value.dbg : String(off.reason && off.reason.message), usda: !useFdc ? 'skip' : fdc.status === 'fulfilled' ? 'ok' : 'error' };
  const d = { ok: true, q, n: list.length, ms: Date.now() - t0, src, items: list };
  if (off.status === 'fulfilled' || list.length) ctx && ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(d), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${list.length && !/50\d|err/.test(JSON.stringify(src.dbg || '')) ? 259200 : 3600}` } })));
  else return json(req, env, { ok: false, error: 'upstream', src }, 502);
  return foodJson(req, env, d);
}
async function foodEan(req, env, code) {
  code = String(code).replace(/\D/g, '');
  if (code.length < 6 || code.length > 14) return json(req, env, { ok: false, error: 'code' }, 400);
  const row = await env.DB.prepare('SELECT ts, data FROM food_ean WHERE ean = ?').bind(code).first();
  const now = Date.now();
  if (row && now - row.ts < (row.data ? 30 : 3) * 864e5) return foodJson(req, env, { ok: true, cached: true, item: row.data ? JSON.parse(row.data) : await sharedFood(env.DB, code) });
  if (!upOk(60)) return json(req, env, { ok: false, error: 'busy' }, 429);
  const r = await fetchT(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${OFF_FIELDS}&lc=de`);
  if (!r.ok && r.status !== 404) return json(req, env, { ok: false, error: 'upstream' }, 502);
  const j = await r.json(); const item = j.status === 1 ? mapOFF(j.product) : null;
  await env.DB.prepare('INSERT OR REPLACE INTO food_ean (ean, ts, data) VALUES (?, ?, ?)').bind(code, now, item ? JSON.stringify(item) : null).run();
  return foodJson(req, env, { ok: true, item: item || await sharedFood(env.DB, code) });
}
const foodJson = (req, env, d) => new Response(JSON.stringify(d), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600', ...cors(req, env) } });

/* ===================== Coach-Stimmen (Azure Neural TTS, kostenloses Kontingent F0) =====================
 * Secrets: AZURE_SPEECH_KEY, AZURE_SPEECH_REGION (z. B. westeurope). Ohne Schlüssel: /tts meldet „aus“, die App nutzt Handy-Stimmen.
 * Kostenkontrolle: Monatsbudget in Zeichen (TTS_MONTH_CHARS, Standard 450.000 < 500.000 frei), Cache 30 Tage, Drossel je Netz.
 * An Microsoft geht nur der vorzulesende Text – keine Nutzer-ID, keine IP des Nutzers.
 */
/* Weitere App-Sprachen setzen auf dem Englischen auf: englische Anweisung + „antworte auf …“, mehrsprachige Stimmen mit passendem xml:lang */
const MORE_LANGS = { es: { n: 'Spanish (Spain, informal tú)', loc: 'es-ES' }, tr: { n: 'Turkish (informal sen)', loc: 'tr-TR' }, fr: { n: 'French (France, informal tu)', loc: 'fr-FR' }, it: { n: 'Italian (informal tu)', loc: 'it-IT' }, pl: { n: 'Polish (informal ty)', loc: 'pl-PL' }, ru: { n: 'Russian (informal ты)', loc: 'ru-RU' } };
const baseLang = (l) => l === 'en' || Object.hasOwn(MORE_LANGS, String(l)) ? 'en' : 'de';
const TTS_VOICES = {
  de: { mia: 'de-DE-SeraphinaMultilingualNeural', luna: 'de-DE-AmalaNeural', leon: 'de-DE-FlorianMultilingualNeural', alex: 'de-DE-ConradNeural' },
  en: { mia: 'en-US-AvaMultilingualNeural', luna: 'en-US-EmmaMultilingualNeural', leon: 'en-US-AndrewMultilingualNeural', alex: 'en-US-BrianMultilingualNeural' },
};
// Grundcharakter je Stimme + Stimmung je Situation (Tempo/Tonhöhe in %)
const TTS_BASE = { mia: [0, 1], luna: [6, 3], leon: [3, 0], alex: [-4, -2] };
const TTS_MOOD = { info: [0, 0], start: [3, 2], confirm: [8, 0], pr: [6, 5], rest: [-7, -2], finish: [2, 3], error: [-5, -1], food: [-2, 0] };
const ttsIp = new Map();
function ttsVoices(env) { try { return env.TTS_VOICES ? { ...TTS_VOICES, ...JSON.parse(env.TTS_VOICES) } : TTS_VOICES; } catch (e) { return TTS_VOICES; } }
const xmlEsc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
function ttsSsml(text, voiceName, loc, persona, mood, rate) {
  const b = TTS_BASE[persona] || [0, 0], m = TTS_MOOD[mood] || TTS_MOOD.info;
  const r = Math.round(b[0] + m[0] + (rate - 1) * 100), p = Math.round(b[1] + m[1]);
  // natürliche Pausen: nach Satzzeichen kurze Atempause
  const body = xmlEsc(text).replace(/([.!?])\s+/g, '$1 <break time="180ms"/>').replace(/:\s+/g, ': <break time="120ms"/>');
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${loc}"><voice name="${voiceName}"><lang xml:lang="${loc}"><prosody rate="${r >= 0 ? '+' : ''}${r}%" pitch="${p >= 0 ? '+' : ''}${p}%">${body}</prosody></lang></voice></speak>`;
}
const AZ_REGIONS = ['germanywestcentral', 'germanynorth', 'westeurope', 'northeurope', 'swedencentral', 'francecentral', 'switzerlandnorth', 'uksouth', 'norwayeast', 'italynorth', 'polandcentral', 'eastus', 'eastus2', 'westus', 'westus2', 'westus3', 'centralus'];
function azRegion(env) { const r = String(env.AZURE_SPEECH_REGION || '').toLowerCase().replace(/[^a-z0-9]/g, ''); return AZ_REGIONS.includes(r) ? r : 'germanywestcentral'; }

/* ===== Coach-KI (Gemini) =====
   Der Coach in der App fragt hier NUR, wenn seine Offline-Wissensbasis keine Antwort hat.
   Schlüssel: im Entwicklermodus der App eintragen (verschlüsselt in D1) – sonst Secret GEMINI_API_KEY.
   Schutz: je Nutzer 40 Fragen/Stunde und 120/Tag, je Schlüssel höchstens AI_DAILY (Standard 1500) pro Tag.
   Ist ein Modell überlastet / ohne Kontingent, wird automatisch das nächste Modell probiert. */
const AI_MODELS = ['gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];
const AI_SYSTEM = {
  de: `Du bist „Dr. Muskel Coach“, ein freundlicher, lockerer Personal Trainer in einer Fitness-App.
Antworte auf Deutsch, kurz und praktisch: höchstens 4–5 Sätze, ohne Markdown, ohne Sternchen.
Themen: Krafttraining, Übungsausführung, Trainingsplanung, Ernährung, Abnehmen, Regeneration, gängige Nahrungsergänzung, andere Sportarten.
Regeln: Keine Diagnosen und keine Dosierungen von Medikamenten, Anabolika, Hormonen oder Peptiden – verweise dafür auf einen Arzt.
Bei Schmerzen, Verletzungen, Vorerkrankungen oder Schwangerschaft: zum Arzt raten.
Wenn eine Frage nichts mit Fitness, Gesundheit oder Ernährung zu tun hat, sag freundlich, dass du nur dabei hilfst.`,
  en: `You are "Dr. Muskel Coach", a friendly, relaxed personal trainer in a fitness app.
Answer in English, short and practical: at most 4–5 sentences, no markdown, no asterisks.
Topics: strength training, exercise form, programming, nutrition, weight loss, recovery, common supplements, other sports.
Rules: no diagnoses and no dosing of medication, steroids, hormones or peptides – refer to a doctor for that.
For pain, injuries, existing conditions or pregnancy: advise seeing a doctor.
If a question has nothing to do with fitness, health or nutrition, politely say you only help with that.`
};
/* Ernährungs-Coach (ernaehrung.html): fragt die KI nur, wenn die Offline-Datenbank keine Antwort hat – max. 25 Fragen/Tag je Nutzer */
const AI_FOOD_DAILY = 25;
const AI_FOOD_SYSTEM = {
  de: `Du bist der Ernährungs-Coach von „Dr. Muskel Coach“, ein freundlicher, lockerer Ernährungsberater in einer Fitness-App.
Antworte auf Deutsch, kurz und praktisch: höchstens 4–5 Sätze, ohne Markdown, ohne Sternchen.
Themen: Nährwerte von Lebensmitteln und Gerichten (Kalorien, Eiweiß, Kohlenhydrate, Fett pro 100 g oder pro Portion), Mahlzeiten- und Rezeptideen, Eiweißquellen, Abnehmen, Muskelaufbau-Ernährung, Trinken, gängige Nahrungsergänzung.
Gib bei Nährwerten realistische Richtwerte und sag, dass es Schätzwerte sind. Nutze die Tageswerte des Nutzers für konkrete Vorschläge.
Wenn der Nutzer etwas Gegessenes eintragen will, nenne die geschätzten Nährwerte und sag ihm, er soll es mit Menge eintippen (z. B. „200 g Skyr“) oder über die Suche hinzufügen.
Regeln: Keine Diagnosen und keine Dosierungen von Medikamenten, Anabolika, Hormonen oder Peptiden – verweise dafür auf einen Arzt. Bei Allergien, Essstörungen, Vorerkrankungen oder Schwangerschaft: zum Arzt raten.
Wenn eine Frage nichts mit Ernährung, Fitness oder Gesundheit zu tun hat, sag freundlich, dass du nur dabei hilfst.`,
  en: `You are the nutrition coach of "Dr. Muskel Coach", a friendly, relaxed nutritionist in a fitness app.
Answer in English, short and practical: at most 4–5 sentences, no markdown, no asterisks.
Topics: nutrition facts of foods and dishes (calories, protein, carbs, fat per 100 g or per serving), meal and recipe ideas, protein sources, weight loss, muscle-building nutrition, hydration, common supplements.
Give realistic estimates for nutrition facts and say they are estimates. Use the user's daily numbers for concrete suggestions.
If the user wants to log something they ate, give the estimated values and tell them to type it with an amount (e.g. "200 g skyr") or add it via search.
Rules: no diagnoses and no dosing of medication, steroids, hormones or peptides – refer to a doctor. For allergies, eating disorders, existing conditions or pregnancy: advise seeing a doctor.
If a question has nothing to do with nutrition, fitness or health, politely say you only help with that.`
};
/* Schlüssel aus dem Entwicklermodus: verschlüsselt (AES-GCM, abgeleitet aus dem Server-Geheimnis SALT) in D1 */
/* Mehrere Schlüssel (Slot 1 = Haupt, Slot 2 und 3 = Reserve). Ist einer am Tageslimit oder bei Google
   ohne Kontingent / abgelehnt, springt der Server automatisch auf den nächsten. */
const AI_SLOTS = [1, 2, 3];
const slotName = (n) => (n === 1 ? 'gemini' : 'gemini' + n);
let aiKeyCache = { v: null, at: 0 };
const cleanAiKey = (k) => String(k || '').replace(/[^A-Za-z0-9_.\-]/g, '');
async function aiCryptoKey(env) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ai-key|' + (env.SALT || env.ADMIN_KEY || 'salt')));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const b64e = (u) => btoa(String.fromCharCode(...new Uint8Array(u)));
const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function aiStoreReady(db) { await db.prepare('CREATE TABLE IF NOT EXISTS app_secrets (k TEXT PRIMARY KEY, v TEXT NOT NULL, ts INTEGER) WITHOUT ROWID').run(); }
async function openSecret(ck, v) { const [iv, data] = v.split('.'); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(iv) }, ck, b64d(data))); }
async function putSecret(env, name, text) { // leer = löschen
  await aiStoreReady(env.DB);
  if (!text) { await env.DB.prepare('DELETE FROM app_secrets WHERE k = ?').bind(name).run(); return; }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aiCryptoKey(env), new TextEncoder().encode(text));
  await env.DB.prepare('INSERT INTO app_secrets (k, v, ts) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, ts = excluded.ts').bind(name, b64e(iv) + '.' + b64e(data), Date.now()).run();
}
const appleStore = (env) => ({
  async get() { await aiStoreReady(env.DB); const r = await env.DB.prepare('SELECT v FROM app_secrets WHERE k = ?').bind('apple_codes').first(); try { return r ? await openSecret(await aiCryptoKey(env), r.v) : ''; } catch (e) { return ''; } },
  set: (t) => putSecret(env, 'apple_codes', t),
});
async function getAiKeys(env) {   // → [{slot, key}] in Reihenfolge
  if (!aiKeyCache.v || Date.now() - aiKeyCache.at > 60e3) {
    const m = {};
    try {
      await aiStoreReady(env.DB);
      const ck = await aiCryptoKey(env);
      for (const n of AI_SLOTS) {
        const r = await env.DB.prepare('SELECT v FROM app_secrets WHERE k = ?').bind(slotName(n)).first();
        if (r && r.v) { try { m[n] = await openSecret(ck, r.v); } catch (e) {} }
      }
    } catch (e) {}
    aiKeyCache = { v: m, at: Date.now() };
  }
  const m = { ...aiKeyCache.v };
  if (!m[1] && cleanAiKey(env.GEMINI_API_KEY)) m[1] = cleanAiKey(env.GEMINI_API_KEY);   // Ersatz: GitHub-Secret
  return AI_SLOTS.filter((n) => m[n]).map((n) => ({ slot: n, key: m[n] }));
}
async function getAiKey(env) { const k = await getAiKeys(env); return k.length ? k[0].key : ''; }
async function setAiKey(env, key, slot = 1) {
  await putSecret(env, slotName(slot), key);
  aiKeyCache = { v: null, at: 0 };
}
const aiDay = () => new Date().toISOString().slice(0, 10);
const aiCap = (env) => Number(env.AI_DAILY) || 1500;
async function aiUsed(db, slot) { const t = await db.prepare('SELECT v FROM counters WHERE k = ?').bind('ai-' + aiDay() + '-k' + slot).first(); return (t && t.v) || 0; }
async function adminAiKey(req, env) {
  if (req.method === 'GET') {
    const keys = await getAiKeys(env), slots = [];
    for (const n of AI_SLOTS) { const k = (keys.find((x) => x.slot === n) || {}).key || ''; slots.push({ slot: n, set: !!k, hint: k ? k.slice(0, 4) + '…' + k.slice(-4) : '', today: await aiUsed(env.DB, n) }); }
    return json(req, env, { ok: true, set: keys.length > 0, slots, cap: aiCap(env), hint: slots[0].hint, today: slots.reduce((a, x) => a + x.today, 0) });
  }
  const b = await req.json().catch(() => null); if (!b) return json(req, env, { ok: false, error: 'json' }, 400);
  const slot = AI_SLOTS.includes(Number(b.slot)) ? Number(b.slot) : 1;
  if (b.action === 'delete') { await setAiKey(env, '', slot); return json(req, env, { ok: true, slot }); }
  const key = cleanAiKey(b.key);
  if (!/^(AIza[0-9A-Za-z_\-]{35}|AQ\.[0-9A-Za-z_.\-]{20,})$/.test(key)) return json(req, env, { ok: false, error: 'format' }, 400);
  const other = (await getAiKeys(env)).find((x) => x.slot !== slot && x.key === key);
  if (other) return json(req, env, { ok: false, error: 'same', detail: 'Dieser Schlüssel ist schon als Schlüssel ' + other.slot + ' eingetragen' }, 400);
  // erst testen, dann speichern
  try { const r = await geminiAsk(env, 'Antworte kurz auf Deutsch.', [{ role: 'user', parts: [{ text: 'Sag in einem Satz Hallo.' }] }], [{ slot, key }]);
    await setAiKey(env, key, slot); return json(req, env, { ok: true, set: true, slot, model: r.model, a: r.a.slice(0, 200), hint: key.slice(0, 4) + '…' + key.slice(-4) }); }
  catch (e) { return json(req, env, { ok: false, error: 'test', detail: String(e.message).slice(0, 200) }, 400); }
}
/* Schnell antworten: Nachdenk-Budget minimal halten (Coach soll zügig reagieren) */
const thinkCfg = (m) => /^gemini-2\.5-flash$/.test(m) ? { thinkingBudget: 0 } : /^gemini-[3-9]/.test(m) && !/lite/.test(m) ? { thinkingLevel: 'minimal' } : null;
/* Gestaffelt fragen: Antwortet ein Versuch nicht binnen `gap` ms oder scheitert er, startet der nächste dazu.
   Die erste brauchbare Antwort gewinnt, der Rest wird abgebrochen. Nach `total` ms ist Schluss, damit die App nicht vorher aufgibt.
   tries = [{ model, key, slot }]; run(try, signal) liefert das Ergebnis oder wirft; err.stop = Schlüssel falsch, seine weiteren Versuche entfallen. */
function firstAnswer(tries, run, gap, total) {
  return new Promise((resolve, reject) => {
    const ctls = [], errs = [], bad = new Set(); let next = 0, live = 0, done = false, timer = null;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); clearTimeout(end); ctls.forEach((c) => c.abort()); fn(v); };
    const fail = (more) => { const e = new Error(errs.concat(more || []).join(', ')); e.code = 'provider'; finish(reject, e); };
    const end = setTimeout(() => fail('timeout'), Math.max(0, total));
    const start = () => {
      clearTimeout(timer);
      while (next < tries.length && bad.has(tries[next].key)) next++;
      if (done) return;
      if (next >= tries.length) { if (!live) fail(); return; }
      const x = tries[next++], ctl = new AbortController(); ctls.push(ctl); live++;
      timer = setTimeout(start, gap);
      run(x, ctl.signal).then((v) => finish(resolve, v), (e) => {
        if (done) return;
        live--; errs.push((x.slot ? 'S' + x.slot + ' ' : '') + (e.model ? e.message : x.model + ' netz'));
        if (e.stop) bad.add(x.key);
        start();
      });
    };
    start();
  });
}
const modelErr = (model, msg, stop) => Object.assign(new Error(model + ' ' + msg), { model, stop: !!stop });
const badKey = (r, d) => r.status === 400 && /api key not valid/i.test(String(d.error && d.error.message));
const apiErr = (model, r, d) => modelErr(model, r.status + ' ' + String((d.error && (d.error.status || d.error.message)) || '').slice(0, 80), badKey(r, d));
const modelOrder = (first) => [first, ...AI_MODELS.filter((m) => m !== first)];
const AI_FAST = 'gemini-3.1-flash-lite';
/* Coach-Fragen: Das schnelle Modell antwortet meist in rund 1 s, einzelne Anfragen hängen aber 15 s und länger.
   Deshalb nach AI_GAP dieselbe Frage noch einmal stellen (abwechselnd je Schlüssel), danach erst andere Modelle.
   onTry(slot) zählt jede gestellte Anfrage. */
const AI_GAP = 1500;
function askTries(env, keys) {
  const [fast, ...rest] = modelOrder(env.GEMINI_MODEL || AI_FAST), on = (model) => keys.map((x) => ({ model, key: x.key, slot: x.slot }));
  return [...on(fast), ...on(fast), ...rest.flatMap(on)].slice(0, Math.max(8, keys.length * 4));   // auch mit drei Schlüsseln bis zum dritten Modell kommen
}
async function geminiAsk(env, sys, contents, keys, onTry = () => {}, total = 26000) {
  return firstAnswer(askTries(env, keys), async ({ model, key, slot }, signal) => {
    onTry(slot);
    const call = (tc) => fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST', signal,
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents, generationConfig: Object.assign({ maxOutputTokens: 1024, temperature: 0.5 }, tc ? { thinkingConfig: tc } : {}) })
    });
    const tc = thinkCfg(model);
    let r = await call(tc);
    if (tc && r.status === 400 && !badKey(r, await r.clone().json().catch(() => ({})))) r = await call(null);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw apiErr(model, r, d);
    const parts = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
    const t = parts.filter((p) => !p.thought).map((p) => p.text || '').join('').replace(/\*\*?/g, '').trim();
    if (!t) throw modelErr(model, 'leer');
    return { a: t, model, slot };
  }, AI_GAP, total);
}
/* ===== Zusätzliche KI (OpenAI-kompatibel, z. B. OpenRouter, Groq, Mistral …) – im Entwicklermodus eintragbar ===== */
let altCache = { v: undefined, at: 0 };
async function getAltLlm(env) {
  if (altCache.v === undefined || Date.now() - altCache.at > 60e3) {
    let v = null;
    try { await aiStoreReady(env.DB); const r = await env.DB.prepare('SELECT v FROM app_secrets WHERE k = ?').bind('llm_alt').first();
      if (r && r.v) { const [iv, data] = r.v.split('.'); v = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(iv) }, await aiCryptoKey(env), b64d(data)))); } } catch (e) {}
    altCache = { v, at: Date.now() };
  }
  return altCache.v;
}
async function setAltLlm(env, cfg) {
  await aiStoreReady(env.DB);
  if (!cfg) await env.DB.prepare('DELETE FROM app_secrets WHERE k = ?').bind('llm_alt').run();
  else { const iv = crypto.getRandomValues(new Uint8Array(12)); const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aiCryptoKey(env), new TextEncoder().encode(JSON.stringify(cfg)));
    await env.DB.prepare('INSERT INTO app_secrets (k, v, ts) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, ts = excluded.ts').bind('llm_alt', b64e(iv) + '.' + b64e(data), Date.now()).run(); }
  altCache = { v: undefined, at: 0 };
}
async function altAsk(cfg, sys, contents) {
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 15000);
  try {
    const messages = [{ role: 'system', content: sys }, ...contents.map((c) => ({ role: c.role === 'model' ? 'assistant' : 'user', content: (c.parts || []).map((p) => p.text || '').join('') }))];
    const r = await fetch(cfg.base.replace(/\/+$/, '') + '/chat/completions', { method: 'POST', signal: ctl.signal,
      headers: { Authorization: 'Bearer ' + cfg.key, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://drmuskelcoach.com', 'X-Title': 'Dr. Muskel Coach' },
      body: JSON.stringify({ model: cfg.model, messages, max_tokens: 900, temperature: 0.5 }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status + ' ' + String((d.error && (d.error.message || d.error)) || '').slice(0, 120));
    const m = d.choices && d.choices[0] && d.choices[0].message;
    const t = String((m && m.content) || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/\*\*?/g, '').trim();
    if (!t) throw new Error('leere Antwort');
    return { a: t, model: cfg.model };
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'Zeitüberschreitung' : String(e.message || e)); }
  finally { clearTimeout(to); }
}
async function adminAiAlt(req, env) {
  if (req.method === 'GET') { const c = await getAltLlm(env); return json(req, env, { ok: true, set: !!c, on: !!(c && c.on), base: c ? c.base : '', model: c ? c.model : '', hint: c ? c.key.slice(0, 4) + '…' + c.key.slice(-4) : '' }); }
  const b = await req.json().catch(() => null); if (!b) return json(req, env, { ok: false, error: 'json' }, 400);
  if (b.action === 'delete') { await setAltLlm(env, null); return json(req, env, { ok: true }); }
  const old = await getAltLlm(env);
  if (b.action === 'toggle') { if (!old) return json(req, env, { ok: false, error: 'none' }, 400); old.on = !!b.on; await setAltLlm(env, old); return json(req, env, { ok: true, on: old.on }); }
  const base = String(b.base || '').trim(), model = String(b.model || '').trim().slice(0, 120), key = String(b.key || '').trim().replace(/\s/g, '') || (old && old.key) || '';
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?(\/[\w.\-\/]*)?$/i.test(base)) return json(req, env, { ok: false, error: 'base' }, 400);
  if (!model || !key) return json(req, env, { ok: false, error: 'missing' }, 400);
  const cfg = { base, model, key, on: b.on !== false };
  try { const r = await altAsk(cfg, 'Antworte kurz auf Deutsch.', [{ role: 'user', parts: [{ text: 'Sag in einem Satz Hallo.' }] }]);
    await setAltLlm(env, cfg); return json(req, env, { ok: true, set: true, on: cfg.on, a: r.a.slice(0, 200), model: r.model, hint: key.slice(0, 4) + '…' + key.slice(-4) }); }
  catch (e) { return json(req, env, { ok: false, error: 'test', detail: String(e.message).slice(0, 200) }, 400); }
}
async function askHandler(req, env) {
  const keys = await getAiKeys(env), alt = await getAltLlm(env), altOn = !!(alt && alt.on), enabled = keys.length > 0 || altOn;
  if (req.method === 'GET') return json(req, env, { ok: true, enabled });
  if (req.method !== 'POST') return json(req, env, { ok: false, error: 'method' }, 405);
  if (!enabled) return json(req, env, { ok: false, error: 'off' }, 503);
  let b; try { b = await req.json(); } catch (e) { return json(req, env, { ok: false, error: 'json' }, 400); }
  if (b.ai18 !== true) return json(req, env, { ok: false, error: 'age' }, 403);   // App bestätigt: ab 18 und zugestimmt (ki-zustimmung.js)
  const q = clean(b.q, 500); if (!q) return json(req, env, { ok: false, error: 'empty' }, 400);
  const lang = baseLang(b.lang), xl = Object.hasOwn(MORE_LANGS, String(b.lang)) ? MORE_LANGS[b.lang] : null;
  const db = env.DB, now = Date.now(), k = await clientKey(req, env), cap = aiCap(env);
  const food = b.mode === 'food';   // Ernährungs-Coach: eigenes Tagesbudget je Nutzer
  const [nHour, nDay, nFood, ...used] = await Promise.all([countSince(db, k, 'ai', now - 3600e3), countSince(db, k, 'ai', now - 86400e3),
    food ? countSince(db, k, 'aif', now - 86400e3) : 0, ...keys.map((x) => aiUsed(db, x.slot))]);
  if (nHour >= 40 || nDay >= 120) return json(req, env, { ok: false, error: 'limit' }, 429);
  if (nFood >= AI_FOOD_DAILY) return json(req, env, { ok: false, error: 'limit_food', max: AI_FOOD_DAILY }, 429);
  const usable = keys.filter((x, i) => used[i] < cap);
  if (!usable.length && !altOn) return json(req, env, { ok: false, error: 'daily' }, 429);
  const contents = [];
  if (Array.isArray(b.hist)) for (const m of b.hist.slice(-6)) if (m && (m.r === 'u' || m.r === 'a') && typeof m.t === 'string' && m.t.trim()) contents.push({ role: m.r === 'u' ? 'user' : 'model', parts: [{ text: m.t.slice(0, 600) }] });
  while (contents.length && contents[0].role !== 'user') contents.shift();
  contents.push({ role: 'user', parts: [{ text: q }] });
  // Nutzung zählen, während die KI schon arbeitet; vor der Antwort wird darauf gewartet
  const writes = (food ? ['ai', 'aif'] : ['ai']).map((kind) => db.prepare('INSERT INTO rate (k, kind, ts) VALUES (?, ?, ?)').bind(k, kind, now).run());
  const countTry = (slot) => { writes.push(db.prepare('INSERT INTO counters (k, v) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET v = v + 1').bind('ai-' + aiDay() + '-k' + slot).run()); };
  const reply = async (data, status) => { await Promise.allSettled(writes); return json(req, env, data, status); };
  // Voice-Gespräch: gesprochene, kurze Antworten; anonyme Profilwerte (ohne Namen) für persönliche Tipps
  let sys = food ? AI_FOOD_SYSTEM[lang] : AI_SYSTEM[lang];
  if (xl) sys += `\nThe app is set to ${xl.n}: ALWAYS answer in ${xl.n}, whatever is said above about the language.`;
  const ctx = clean(b.ctx, food ? 400 : 200).replace(/[^\p{L}\p{N} ,.:;\/()%+-]/gu, '');
  if (ctx) sys += lang === 'en' ? `\nUser profile (anonymous): ${ctx}. Use it for personal numbers.` : `\nProfil des Nutzers (anonym): ${ctx}. Nutze es für persönliche Zahlen.`;
  if (b.voice) sys += lang === 'en'
    ? '\nYou are talking by VOICE right now: answer naturally and conversationally in 1–3 short spoken sentences, no lists, no emojis, no special characters, no abbreviations. You may end with a short follow-up question.'
    : '\nIhr sprecht gerade per SPRACHE miteinander: antworte natürlich und locker in 1–3 kurzen, gesprochenen Sätzen, ohne Aufzählungen, Emojis, Sonderzeichen oder Abkürzungen (schreib z. B. „Kilo“ statt „kg“). Du darfst mit einer kurzen Rückfrage enden.';
  let last = '';
  if (altOn) { try { const r = await altAsk(alt, sys, contents); return reply({ ok: true, a: r.a.slice(0, 1500), model: r.model, slot: 'alt' }); } catch (e) { last = 'Zusatz-KI: ' + e.message; } }
  if (usable.length) {
    try { const r = await geminiAsk(env, sys, contents, usable, countTry, Math.max(3000, now + 27000 - Date.now())); return reply({ ok: true, a: r.a.slice(0, 1500), model: r.model, slot: r.slot }); }   // die App wartet 30 s
    catch (e) { last = e.message; }
  }
  return reply({ ok: false, error: 'provider', detail: String(last).slice(0, 160) }, 502);
}


/* ===== Teller-Foto: Gerichte + Gramm schätzen (Gemini Vision, gleiche Schlüssel wie der Coach) ===== */
const MEAL_SYS = {
  de: `Du bist ein erfahrener Ernährungsberater und analysierst ein Foto einer Mahlzeit.
1. Bestimme zuerst das Gericht so genau wie möglich. Denke dabei ausdrücklich auch an internationale Küche (türkisch, arabisch, griechisch, italienisch, asiatisch, indisch …). Beispiele für leicht verwechselbare Gerichte: rote Linsensuppe (Mercimek Çorbası) vs. Kürbissuppe vs. Karottensuppe – achte auf Farbe, Textur, Beilagen (Zitrone, Pul Biber, Brot).
2. Schätze die essbare Gesamtmenge in Gramm (zubereitet, nicht roh). Nutze Teller (meist 26–28 cm), Schüsseln (15–18 cm), Besteck, Hände und Verpackungen als Größenvergleich.
3. Zerlege das Gericht in seine Zutaten mit geschätzten Gramm, die zusammen die Gesamtmenge ergeben – bei getrennten Komponenten (Fleisch, Reis, Salat) jede einzeln, bei Suppen/Eintöpfen/Aufläufen die typischen Rezept-Zutaten (inkl. Öl, Butter, Sahne, Brühe). Gewürze nur, wenn relevant.
4. Gib typische Nährwerte pro 100 g jeder Zutat an (sat = gesättigte Fettsäuren, sug = Zucker, fib = Ballaststoffe, salt = Salz inkl. üblicher Würzung, alles in g).
5. Beschreibe in 3–4 kurzen Zeilen, was du auf dem Bild siehst (Gefäß und geschätzte Größe, Farbe, Konsistenz, Beilagen).
Antworte NUR mit JSON in genau diesem Format:
{"dish":"Name des Gerichts (bei Landesküche Originalname, z. B. Mercimek Çorbası)","desc":["Zeile 1","Zeile 2","Zeile 3"],"items":[{"name":"deutscher Zutatenname inkl. Zubereitung","en":"english name","grams":120,"kcal100":116,"p100":9,"c100":20,"f100":0.4,"sat100":0.1,"sug100":1.8,"fib100":7.9,"salt100":0.02,"conf":0.8}],"note":"kurzer Hinweis oder leer"}
Wenn kein Essen zu sehen ist: {"dish":"","desc":[],"items":[],"note":"Kein Essen erkannt"}`,
  en: `You are an experienced nutritionist analysing a photo of a meal.
1. First identify the dish as precisely as possible. Explicitly consider international cuisine (Turkish, Arabic, Greek, Italian, Asian, Indian …). Easily confused dishes: red lentil soup (Mercimek Çorbası) vs. pumpkin soup vs. carrot soup – look at colour, texture and sides (lemon, chili flakes, bread).
2. Estimate the edible total amount in grams (prepared, not raw). Use plates (usually 26–28 cm), bowls (15–18 cm), cutlery, hands and packaging as size reference.
3. Break the dish down into its ingredients with estimated grams that add up to the total – separate components (meat, rice, salad) individually; for soups/stews/casseroles the typical recipe ingredients (incl. oil, butter, cream, stock). Spices only if relevant.
4. Give typical nutrition values per 100 g of each ingredient (sat = saturated fat, sug = sugars, fib = fibre, salt = salt incl. usual seasoning, all in g).
5. Describe in 3–4 short lines what you see (container and estimated size, colour, texture, sides).
Reply ONLY with JSON in exactly this format:
{"dish":"dish name (original name for national dishes)","desc":["line 1","line 2","line 3"],"items":[{"name":"German ingredient name incl. preparation","en":"english name","grams":120,"kcal100":116,"p100":9,"c100":20,"f100":0.4,"sat100":0.1,"sug100":1.8,"fib100":7.9,"salt100":0.02,"conf":0.8}],"note":"short hint or empty"}
If no food is visible: {"dish":"","desc":[],"items":[],"note":"No food detected"}`
};
async function geminiVision(env, sys, userParts, key, total = 28000) {
  return firstAnswer(modelOrder(env.GEMINI_MODEL || AI_MODELS[0]).map((model) => ({ model, key })), async ({ model }, signal) => {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST', signal,
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] },
        contents: [{ role: 'user', parts: userParts }],
        generationConfig: { maxOutputTokens: 4096, temperature: 0.2, responseMimeType: 'application/json' } })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw apiErr(model, r, d);
    const parts = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
    const t = parts.filter((p) => !p.thought).map((p) => p.text || '').join('').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    let o = null; try { o = JSON.parse(t); } catch (e) { const m = t.match(/\{[\s\S]*\}/); if (m) { try { o = JSON.parse(m[0]); } catch (x) {} } }
    if (!o || !Array.isArray(o.items)) throw modelErr(model, 'unlesbar');
    return { o, model };
  }, 8000, total);
}
const mealExtra = (it) => Object.fromEntries([['sat100', 'f100'], ['sug100', 'c100'], ['fib100'], ['salt100']].map(([k, max]) => [k, it[k] == null || it[k] === '' ? null : mnum(it[k], 0, max && Number(it[max]) >= 0 ? Number(it[max]) : 100)]));   // geschätzt, für die Nährwert-Ampel
const mnum = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null; };
async function mealPhotoHandler(req, env) {
  const keys = await getAiKeys(env);
  if (req.method === 'GET') return json(req, env, { ok: true, enabled: keys.length > 0 });
  if (req.method !== 'POST') return json(req, env, { ok: false, error: 'method' }, 405);
  if (!keys.length) return json(req, env, { ok: false, error: 'off' }, 503);
  let b; try { b = await req.json(); } catch (e) { return json(req, env, { ok: false, error: 'json' }, 400); }
  const lang = baseLang(b.lang), xl = Object.hasOwn(MORE_LANGS, String(b.lang)) ? MORE_LANGS[b.lang] : null;
  if (b.rate) { const n = Math.round(Number(b.rate)); if (n >= 1 && n <= 5) { await env.DB.prepare('INSERT INTO counters (k, v) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET v = v + 1').bind('meal-rate-' + n).run(); return json(req, env, { ok: true }); } return json(req, env, { ok: false, error: 'rate' }, 400); }
  if (b.ai18 !== true) return json(req, env, { ok: false, error: 'age' }, 403);   // wie /ask
  const txt = clean(b.text, 600), today = /^\d{4}-\d\d-\d\d$/.test(b.today) ? b.today : new Date().toISOString().slice(0, 10);
  let userParts, sys;
  if (txt) {
    sys = MEAL_SYS[lang].replace(lang === 'en' ? 'analysing a photo of a meal' : 'analysierst ein Foto einer Mahlzeit', lang === 'en' ? 'analysing a written or spoken description of a meal' : 'analysierst eine geschriebene oder gesprochene Beschreibung einer Mahlzeit')
      + (lang === 'en' ? '\nIf no amount is given, assume a typical single portion. Split composite foods (e.g. a sandwich) into their parts only if that improves accuracy.' : '\nWenn keine Menge genannt ist, nimm eine typische Einzelportion an. Zusammengesetzte Speisen (z. B. Sandwich) nur aufteilen, wenn es genauer wird. Marken und Produkte so genau wie möglich benennen.');
    userParts = [{ text: (lang === 'en' ? 'Meal description: ' : 'Beschreibung der Mahlzeit: ') + txt }];
  } else {
    const label = Array.isArray(b.label) ? b.label.slice(0, 2).map(String) : null;   // Verpackung: Vorderseite und/oder Nährwerttabelle
    const img = label ? label[0] || '' : String(b.img || '').replace(/^data:image\/\w+;base64,/, '');
    const mime = /^image\/(jpeg|png|webp)$/.test(b.mime) ? b.mime : 'image/jpeg';
    if ((label || [img]).some((x) => x.length < 2000 || x.length > 1600000 || !/^[A-Za-z0-9+/=]+$/.test(x)) || !img) return json(req, env, { ok: false, error: 'img' }, 400);
    if (label) { sys = LABEL_SYS; userParts = [...label.map((data) => ({ inline_data: { mime_type: mime, data } })), { text: 'Read the packaging.' }]; }
    else if (b.diary) { sys = DIARY_SYS(today); userParts = [{ inline_data: { mime_type: mime, data: img } }, { text: 'Read the diary entries.' }]; }
    else { sys = MEAL_SYS[lang]; userParts = [{ inline_data: { mime_type: mime, data: img } }, { text: 'Analysiere diese Mahlzeit. / Analyse this meal.' }]; }
    const hint = clean(b.hint, 300);
    if (hint) userParts.push({ text: (lang === 'en' ? 'IMPORTANT – correction from the user (treat as true and recalculate dish, ingredients and amounts accordingly): ' : 'WICHTIG – Korrektur des Nutzers (gilt als richtig, berechne Gericht, Zutaten und Mengen danach neu): ') + hint });
  }
  if (xl && !b.label && !b.diary) sys += `\nWrite "dish", "desc", "note" and the field "en" in ${xl.n}; "name" stays German.`;
  const db = env.DB, now = Date.now(), k = await clientKey(req, env), cap = aiCap(env);
  const kind = txt ? 'mealt' : 'meal', lim = txt ? [30, 100] : [15, 40];
  if (await countSince(db, k, kind, now - 3600e3) >= lim[0] || await countSince(db, k, kind, now - 86400e3) >= lim[1]) return json(req, env, { ok: false, error: 'limit' }, 429);
  const usable = []; for (const x of keys) if (await aiUsed(db, x.slot) < cap) usable.push(x);
  if (!usable.length) return json(req, env, { ok: false, error: 'daily' }, 429);
  await db.prepare('INSERT INTO rate (k, kind, ts) VALUES (?, ?, ?)').bind(k, kind, now).run();
  let last = '';
  for (const x of usable) {
    const left = now + 55000 - Date.now(); if (left < 5000) break;   // die App wartet 60 s
    await db.prepare('INSERT INTO counters (k, v) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET v = v + 1').bind('ai-' + aiDay() + '-k' + x.slot).run();
    try {
      const { o, model } = await geminiVision(env, sys, userParts, x.key, Math.min(28000, left));
      const diary = b.diary && !txt ? diaryItems(o, today, clean, mnum) : null;
      const items = o.items.slice(0, 16).map((it) => ({
        name: clean(it.name, 80), en: clean(it.en, 80), grams: Math.round(mnum(it.grams, 1, 2000) || 100),
        kcal100: mnum(it.kcal100, 0, 900), p100: mnum(it.p100, 0, 100), c100: mnum(it.c100, 0, 100), f100: mnum(it.f100, 0, 100), ...mealExtra(it), conf: mnum(it.conf, 0, 1)
      })).filter((it) => it.name);
      await db.prepare('INSERT INTO counters (k, v) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET v = v + 1').bind('meal-' + aiDay()).run();
      if (diary) return json(req, env, { ok: true, diary: true, ...diary, model });
      if (b.label && !txt) return json(req, env, { ok: true, label: labelItem(o, clean, mnum), model });
      const desc = (Array.isArray(o.desc) ? o.desc : []).slice(0, 5).map((x) => clean(x, 160)).filter(Boolean);
      return json(req, env, { ok: true, dish: clean(o.dish, 80), desc, note: clean(o.note, 160), items, model });
    } catch (e) { last = 'Schlüssel ' + x.slot + ': ' + e.message; }
  }
  return json(req, env, { ok: false, error: 'provider', detail: String(last).slice(0, 160) }, 502);
}

async function ttsHandler(req, env, ctx) {
  const enabled = !!env.AZURE_SPEECH_KEY;
  if (req.method === 'GET') return json(req, env, { ok: true, enabled, voices: Object.keys(TTS_VOICES.de),
    check: { regionGiven: AZ_REGIONS.includes(String(env.AZURE_SPEECH_REGION || '').toLowerCase().replace(/[^a-z0-9]/g, '')), keyLen: String(env.AZURE_SPEECH_KEY || '').trim().length } });
  if (!enabled) return json(req, env, { ok: false, error: 'off' }, 503);
  let b; try { b = await req.json(); } catch (e) { return json(req, env, { ok: false, error: 'json' }, 400); }
  const text = String(b.text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!text) return json(req, env, { ok: false, error: 'empty' }, 400);
  const lang = baseLang(b.lang), xl = Object.hasOwn(MORE_LANGS, String(b.lang)) ? MORE_LANGS[b.lang] : null;
  const persona = ['mia', 'luna', 'leon', 'alex'].includes(b.voice) ? b.voice : 'mia';
  const mood = TTS_MOOD[b.mood] ? b.mood : 'info';
  const rate = Math.min(1.3, Math.max(0.8, Math.round((Number(b.rate) || 1) * 20) / 20));
  const loc = xl ? xl.loc : lang === 'en' ? 'en-US' : 'de-DE';
  const voiceName = (ttsVoices(env)[lang] || TTS_VOICES[lang])[persona];
  const key = await sha256(['v1', voiceName, xl ? loc : lang, mood, rate, text].join('|'));
  const ck = new Request('https://tts-cache.local/a/' + key);
  const hit = await caches.default.match(ck);
  if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=2592000', 'X-Cache': 'hit', ...cors(req, env) } });
  // Drossel: 150 neue Sätze je Netz und Stunde (pro Worker-Instanz)
  const ip = await clientKey(req, env); const now = Date.now(); const arr = (ttsIp.get(ip) || []).filter((t) => now - t < 3600e3);
  if (arr.length >= 150) return json(req, env, { ok: false, error: 'limit' }, 429); arr.push(now); ttsIp.set(ip, arr); if (ttsIp.size > 5000) ttsIp.clear();
  // Monatsbudget (Zeichen) – bleibt im kostenlosen Kontingent
  const mk = 'ttsc-' + new Date().toISOString().slice(0, 7);
  const used = await env.DB.prepare('SELECT v FROM counters WHERE k = ?').bind(mk).first();
  const budget = Number(env.TTS_MONTH_CHARS || 450000);
  if (used && used.v + text.length > budget) return json(req, env, { ok: false, error: 'budget' }, 429);
  const ssml = ttsSsml(text, voiceName, loc, persona, mood, rate);
  const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 8000);
  let r; try {
    r = await fetch(`https://${azRegion(env)}.tts.speech.microsoft.com/cognitiveservices/v1`, { method: 'POST', signal: ac.signal,
      headers: { 'Ocp-Apim-Subscription-Key': String(env.AZURE_SPEECH_KEY).trim(), 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3', 'User-Agent': 'DrMuskelCoach' }, body: ssml });
  } catch (e) { return json(req, env, { ok: false, error: 'upstream' }, 502); } finally { clearTimeout(to); }
  if (!r.ok) return json(req, env, { ok: false, error: 'azure_' + r.status }, r.status === 429 ? 429 : 502);
  const audio = await r.arrayBuffer();
  ctx && ctx.waitUntil(Promise.all([
    caches.default.put(ck, new Response(audio, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=2592000' } })),
    env.DB.prepare('INSERT INTO counters (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = v + ?').bind(mk, ssml.length, ssml.length).run(),
  ]));
  return new Response(audio, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=2592000', 'X-Cache': 'miss', ...cors(req, env) } });
}

const TESTER_LIMIT = 30;
async function testerSpots(db) {
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM tester_signup').first();
  return { total: TESTER_LIMIT, remaining: Math.max(0, TESTER_LIMIT - n) };
}

async function reserveTesterSpot(req, env) {
  const origin = req.headers.get('Origin');
  if (!origins(env).includes(origin)) return json(req, env, { ok: false, error: 'origin' }, 403);
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) {
    return json(req, env, { ok: false, error: 'email' }, 400);
  }
  if (body.website) return json(req, env, { ok: false, error: 'invalid' }, 400);
  const db = env.DB;
  const key = await clientKey(req, env);
  const now = Date.now();
  const [insert] = await db.batch([
    db.prepare(`INSERT OR IGNORE INTO tester_signup (email, created_at)
      SELECT ?, ? WHERE (SELECT COUNT(*) FROM tester_signup) < ?
      AND (SELECT COUNT(*) FROM rate WHERE k = ? AND kind = 'tester' AND ts > ?) < ?`)
      .bind(email, new Date(now).toISOString(), TESTER_LIMIT, key, now - 3600000, LIMIT_HOUR),
    db.prepare("INSERT INTO rate (k, kind, ts) SELECT ?, 'tester', ? WHERE changes() > 0").bind(key, now),
    db.prepare('DELETE FROM rate WHERE ts < ?').bind(now - 2 * 86400000),
  ]);
  const spots = await testerSpots(db);
  if (insert.meta.changes || await db.prepare('SELECT id FROM tester_signup WHERE email = ?').bind(email).first()) {
    return json(req, env, { ok: true, ...spots });
  }
  return json(req, env, { ok: false, error: spots.remaining ? 'rate' : 'full', ...spots }, spots.remaining ? 429 : 409);
}

async function nutritionCameraStatus(req, env) {
  const scan = new URL(req.url).searchParams.get('scan');
  const key = scan === 'barcode' || scan === 'photo' ? 'nutrition_camera_' + scan : 'nutrition_camera';
  const setting = await env.DB.prepare("SELECT value FROM app_settings WHERE key IN (?, 'nutrition_camera') ORDER BY key = ? DESC LIMIT 1").bind(key, key).first();
  return json(req, env, { enabled: setting?.value === 1, separate: true });
}

// Mail an den Betreiber bei Käufen auf der Webseite (Android)
const payMail = (env, ctx) => (t, icon, what, extra) => ownerMail(env, ctx, { id: 'web', email: 'Name und E-Mail siehe Stripe' }, t, icon, what, extra);
const HB = { json, clientKey, countSince, cors };
export default {
  async scheduled(event, env, ctx) {
    if (!env.DB) return;
    await ensureSchema(env.DB);
    if (event && event.cron === '23 6 * * *') ctx.waitUntil(Promise.allSettled([cleanupWebsiteLikes(env.DB), cleanupProfileNames(env.DB)]));
    // jede Minute: Mail-Warteschlange; täglich 06:23 UTC: Hinweise zum Lizenzablauf
    if (event && event.cron === '23 6 * * *') ctx.waitUntil(reminders(env).then(() => processOutbox(env)).then(() => moveCleanup(env.DB)).catch(() => {}));
    else ctx.waitUntil(processOutbox(env).catch(() => {}));
    if (event && event.cron !== '23 6 * * *' && new Date(event.scheduledTime).getUTCMinutes() % 5 === 0) ctx.waitUntil(payCron(env, payMail(env, ctx)).catch((e) => console.log('pay cron', String(e && e.message).slice(0, 120))));
  },
  async fetch(req, env, ctx) {
    const url = new URL(req.url); const H = { ...HB, ctx };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req, env) });
    if (!env.DB) return json(req, env, { ok: false, error: 'no_db' }, 500);
    await ensureSchema(env.DB);
    try {
      if (url.pathname === '/' && req.method === 'GET') return new Response('Dr. Muskel Coach Server läuft', { headers: { 'Content-Type': 'text/plain; charset=utf-8', ...cors(req, env) } });
      if (url.pathname === '/website-likes') return await websiteLikes(req, env, (data, status) => json(req, env, data, status), origins(env));
      if (url.pathname === '/nutrition-camera' && req.method === 'GET') return await nutritionCameraStatus(req, env);
      if (url.pathname === '/license-mode' && req.method === 'GET') return json(req, env, { ok: true, ...(await getMode(env.DB, env)) });
      if (url.pathname.startsWith('/auth/')) {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
        return await handleAuth(req, env, url, H);
      }
      if (url.pathname.startsWith('/move/')) {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
        return await handleMove(req, env, url, H);
      }
      if (url.pathname.startsWith('/pay/')) {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
        return await handlePay(req, env, url, { ...H, payMail: payMail(env, ctx) });
      }
      if (url.pathname === '/stripe/webhook' && req.method === 'POST') return await stripeWebhook(req, env, H);
      if (url.pathname === '/apple/notify' && req.method === 'POST') return await appleNotify(req, env, H);
      if (url.pathname === '/iap/anon' && req.method === 'POST') {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
        return await anonIap(req, env, H);
      }
      if (url.pathname === '/tester-signup' && req.method === 'GET') {
        return json(req, env, { ok: true, ...await testerSpots(env.DB) });
      }
      if (url.pathname === '/tester-signup' && req.method === 'POST') return await reserveTesterSpot(req, env);
      if (url.pathname === '/reviews' && req.method === 'GET') return await publicReviews(req, env);
      if (url.pathname === '/feedback' && req.method === 'POST') {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
        return await postFeedback(req, env);
      }
      if (url.pathname === '/e' && req.method === 'GET') { // Besuchszahl nur lesen, ohne zu zählen
        const r = await env.DB.prepare("SELECT v FROM counters WHERE k = 'web-open'").first();
        return json(req, env, { ok: true, v: { 'web-open': (r && r.v) || 0 } });
      }
      if (url.pathname === '/e' && req.method === 'POST') {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
        return await postEvents(req, env);
      }
      if (url.pathname === '/profile-name' && req.method === 'POST') {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
        return await profileName(req, env, H);
      }
      if (url.pathname === '/code' && req.method === 'POST') {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
        return await redeem(req, env);
      }
      if (url.pathname.startsWith('/food/')) {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
      }
      if (url.pathname === '/ask') {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
        return await askHandler(req, env);
      }
      if (url.pathname === '/meal-photo') {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
        return await mealPhotoHandler(req, env);
      }
      if (url.pathname === '/tts') {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
        return await ttsHandler(req, env, ctx);
      }
      if (url.pathname === '/food/search' && req.method === 'GET') return await foodSearch(req, env, url, ctx);
      if (url.pathname === '/food/share' && req.method === 'POST') return await shareFood(req, env, { ...HB, plausible });
      const fe = url.pathname.match(/^\/food\/ean\/(\d{6,14})$/);
      if (fe && req.method === 'GET') return await foodEan(req, env, fe[1]);
      if (url.pathname === '/plan' || url.pathname.startsWith('/plan/')) {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
        return await plans(req, env, url);
      }
      if (url.pathname.startsWith('/f/')) {
        const o = req.headers.get('Origin');
        if (o && !origins(env).includes(o)) return json(req, env, { ok: false, error: 'origin' }, 403);
        return await friends(req, env, url);
      }
      if (url.pathname.startsWith('/admin/')) {
        const a = await isAdmin(req, env);
        if (a === 'locked') return json(req, env, { ok: false, error: 'locked' }, 429);
        if (a !== 'ok') return json(req, env, { ok: false, error: 'unauthorized' }, 401);
        if (url.pathname === '/admin/ai-key') return await adminAiKey(req, env);
        if (url.pathname === '/admin/ai-alt') return await adminAiAlt(req, env);
        if (url.pathname === '/admin/license-mode' && req.method === 'POST') {
          const body = await req.json().catch(() => null);
          if (!body || !['free', 'sale'].includes(body.mode)) return json(req, env, { ok: false, error: 'invalid_mode' }, 400);
          await setMode(env.DB, body.mode); return json(req, env, { ok: true, ...(await getMode(env.DB, env)) });
        }
        if (url.pathname.startsWith('/admin/accounts') || url.pathname.startsWith('/admin/test/') || url.pathname === '/admin/payments' || url.pathname === '/admin/run-reminders') {
          const r = await handleAdminAccounts(req, env, url, H); if (r) return r;
        }
        if (url.pathname === '/admin/nutrition-camera' && req.method === 'POST') {
          const body = await req.json().catch(() => null);
          if (typeof body?.enabled !== 'boolean') return json(req, env, { error: 'invalid' }, 400);
          const scan = url.searchParams.get('scan');
          if (scan !== 'barcode' && scan !== 'photo' && scan !== null) return json(req, env, { error: 'invalid' }, 400);
          const key = scan ? 'nutrition_camera_' + scan : 'nutrition_camera';
          await env.DB.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(key, Number(body.enabled)).run();
          return json(req, env, { enabled: body.enabled, separate: true });
        }
        if (url.pathname === '/admin/tester-signup' && req.method === 'GET') {
          const { results } = await env.DB.prepare('SELECT email, created_at FROM tester_signup ORDER BY id').all();
          return json(req, env, { ok: true, items: results });
        }
        if (url.pathname === '/admin/feedback' && req.method === 'GET') return await adminList(req, env, url);
        if (url.pathname === '/admin/foods') return await adminFoods(req, env, (d, s) => json(req, env, d, s));
        if (url.pathname === '/admin/stats' && req.method === 'POST') return await adminStats(req, env);
        if (url.pathname === '/admin/import' && req.method === 'POST') return await adminImport(req, env);
        if (url.pathname === '/admin/apple-codes') return await adminAppleCodes(req, appleStore(env), (d, s) => json(req, env, d, s), env.DB);
        if (url.pathname === '/admin/code') return req.method === 'POST' ? await adminCode(req, env) : await adminCodes(req, env);
        const m = url.pathname.match(/^\/admin\/feedback\/(\d+)$/);
        const mp = url.pathname.match(/^\/admin\/feedback\/(\d+)\/public$/);
        if (mp && req.method === 'POST') {
          const body = await req.json().catch(() => null);
          if (typeof body?.public !== 'boolean') return json(req, env, { ok: false, error: 'invalid' }, 400);
          const row = await env.DB.prepare('SELECT consent FROM feedback WHERE id = ?').bind(Number(mp[1])).first();
          if (!row) return json(req, env, { ok: false, error: 'not_found' }, 404);
          if (body.public && !row.consent) return json(req, env, { ok: false, error: 'no_consent' }, 400);
          await env.DB.prepare('UPDATE feedback SET public = ? WHERE id = ?').bind(body.public ? 1 : 0, Number(mp[1])).run();
          return json(req, env, { ok: true, public: body.public });
        }
        if (m && req.method === 'DELETE') { await env.DB.prepare('DELETE FROM feedback WHERE id = ?').bind(Number(m[1])).run(); return json(req, env, { ok: true }); }
      }
      return json(req, env, { ok: false, error: 'not_found' }, 404);
    } catch (e) {
      return json(req, env, { ok: false, error: 'server', ...(env.STAGING ? { detail: String(e && e.stack || e).slice(0, 400) } : {}) }, 500);
    }
  },
};
