/**
 * Dr. Muskel Coach – Apple In-App-Käufe (StoreKit 2) prüfen, ohne fremde Bibliotheken.
 *
 * Jede Apple-Transaktion kommt als JWS (signiertes JSON). Geprüft wird wie in Apples eigener Bibliothek:
 *   1. Zertifikatskette im Kopf (x5c): Blatt → Apple-Zwischenzertifikat → Apple Root CA – G3
 *   2. jedes Zertifikat ist vom nächsten unterschrieben und war zum Signaturzeitpunkt gültig
 *   3. das Wurzelzertifikat ist genau Apples „Apple Root CA – G3“ (SHA-256-Fingerabdruck)
 *   4. Apple-Kennungen (OIDs) im Blatt- und Zwischenzertifikat vorhanden
 *   5. die JWS-Signatur (ES256) passt zum Blattzertifikat
 * Erst dann wird der Inhalt (Bundle-ID, Produkt, Transaktions-ID …) verwendet.
 */

export const APPLE_ROOT_G3_SHA256 = '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179';
const OID_LEAF = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x63, 0x64, 0x06, 0x0b, 0x01];   // 1.2.840.113635.100.6.11.1
const OID_INTER = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x63, 0x64, 0x06, 0x02, 0x01];  // 1.2.840.113635.100.6.2.1

const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
function b64ToBytes(s) { const t = atob(s.replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '') + '==='.slice((s.length + 3) % 4)); const u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; }

/* ---------- minimaler DER-Leser ---------- */
function tlv(buf, pos) {
  const tag = buf[pos]; let len = buf[pos + 1], off = pos + 2;
  if (len & 0x80) { const n = len & 0x7f; if (n < 1 || n > 4) throw new Error('der_len'); len = 0; for (let i = 0; i < n; i++) len = len * 256 + buf[off + i]; off += n; }
  if (off + len > buf.length) throw new Error('der_trunc');
  return { tag, start: pos, hdr: off - pos, off, len, end: off + len };
}
function children(buf, t) { const out = []; let p = t.off; while (p < t.end) { const c = tlv(buf, p); out.push(c); p = c.end; } return out; }
const raw = (buf, t) => buf.subarray(t.start, t.end);
const body = (buf, t) => buf.subarray(t.off, t.end);
function oidStr(b) { const out = [Math.floor(b[0] / 40), b[0] % 40]; let v = 0; for (let i = 1; i < b.length; i++) { v = v * 128 + (b[i] & 0x7f); if (!(b[i] & 0x80)) { out.push(v); v = 0; } } return out.join('.'); }
function has(buf, pat) { outer: for (let i = 0; i + pat.length <= buf.length; i++) { for (let j = 0; j < pat.length; j++) if (buf[i + j] !== pat[j]) continue outer; return true; } return false; }
function derTime(buf, t) {
  const s = new TextDecoder().decode(body(buf, t));
  const m = t.tag === 0x17 ? s.match(/^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/) : s.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/);
  if (!m) throw new Error('der_time');
  let y = +m[1]; if (t.tag === 0x17) y += y < 50 ? 2000 : 1900;
  return Date.UTC(y, +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}

export function parseCert(der) {
  const c = tlv(der, 0); const [tbsT, algT, sigT] = children(der, c);
  const tbs = children(der, tbsT); let i = 0; if (tbs[0].tag === 0xa0) i = 1; // Version [0]
  const issuer = raw(der, tbs[i + 2]), validity = children(der, tbs[i + 3]), subject = raw(der, tbs[i + 4]), spkiT = tbs[i + 5];
  const spkiAlg = children(der, children(der, spkiT)[0]);
  const curveOid = spkiAlg[1] ? oidStr(body(der, spkiAlg[1])) : '';
  const sigAlg = oidStr(body(der, children(der, algT)[0]));
  const sigBits = body(der, sigT).subarray(1); // erstes Byte = ungenutzte Bits
  return { der, tbs: raw(der, tbsT), issuer, subject, spki: raw(der, spkiT), curve: curveOid === '1.2.840.10045.3.1.7' ? 'P-256' : curveOid === '1.3.132.0.34' ? 'P-384' : '',
    sigHash: sigAlg === '1.2.840.10045.4.3.2' ? 'SHA-256' : sigAlg === '1.2.840.10045.4.3.3' ? 'SHA-384' : '', sig: sigBits,
    notBefore: derTime(der, validity[0]), notAfter: derTime(der, validity[1]) };
}
/* ECDSA-Signatur DER (SEQUENCE{r,s}) → r||s fester Länge, wie WebCrypto sie erwartet */
function derSigToRaw(sig, size) {
  const t = tlv(sig, 0); const [r, s] = children(sig, t);
  const fix = (b) => { let x = body(sig, b); while (x.length > size && x[0] === 0) x = x.subarray(1); if (x.length > size) throw new Error('sig_len'); const o = new Uint8Array(size); o.set(x, size - x.length); return o; };
  const out = new Uint8Array(size * 2); out.set(fix(r), 0); out.set(fix(s), size); return out;
}
const eqBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
async function keyOf(cert) { if (!cert.curve) throw new Error('curve'); return crypto.subtle.importKey('spki', cert.spki, { name: 'ECDSA', namedCurve: cert.curve }, false, ['verify']); }
async function issuedBy(child, parent) {
  if (!eqBytes(child.issuer, parent.subject) || !child.sigHash) return false;
  const size = parent.curve === 'P-384' ? 48 : 32;
  return crypto.subtle.verify({ name: 'ECDSA', hash: child.sigHash }, await keyOf(parent), derSigToRaw(child.sig, size), child.tbs);
}

/**
 * Prüft ein Apple-JWS und gibt den Inhalt zurück. Wirft einen Fehler, wenn irgendetwas nicht stimmt.
 * rootSha256 nur für Tests überschreibbar.
 */
export async function verifyAppleJWS(jws, rootSha256 = APPLE_ROOT_G3_SHA256) {
  if (typeof jws !== 'string' || jws.length > 20000) throw new Error('jws_format');
  const parts = jws.split('.'); if (parts.length !== 3) throw new Error('jws_format');
  const head = JSON.parse(new TextDecoder().decode(b64ToBytes(parts[0])));
  if (head.alg !== 'ES256' || !Array.isArray(head.x5c) || head.x5c.length !== 3) throw new Error('jws_header');
  const payload = JSON.parse(new TextDecoder().decode(b64ToBytes(parts[1])));
  const certs = head.x5c.map((c) => parseCert(b64ToBytes(c)));
  const [leaf, inter, root] = certs;
  if (hex(await crypto.subtle.digest('SHA-256', root.der)) !== rootSha256) throw new Error('root');
  if (!has(leaf.der, OID_LEAF) || !has(inter.der, OID_INTER)) throw new Error('apple_oid');
  // Gültigkeit zum Signaturzeitpunkt (so macht es Apples Bibliothek ohne Online-Prüfung; alte Käufe bleiben wiederherstellbar)
  const at = Number(payload.signedDate) || Date.now();
  if (at > Date.now() + 10 * 60e3) throw new Error('future');
  for (const c of certs) if (at < c.notBefore || at > c.notAfter) throw new Error('cert_date');
  if (!(await issuedBy(leaf, inter)) || !(await issuedBy(inter, root)) || !(await issuedBy(root, root))) throw new Error('chain');
  if (leaf.curve !== 'P-256') throw new Error('leaf_curve');
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await keyOf(leaf), b64ToBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) throw new Error('signature');
  return payload;
}

/* App-Konto ↔ Apple: feste UUID je Konto (StoreKit appAccountToken), damit ein Kauf eindeutig einem Konto gehört */
export async function accountToken(accId) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('mc-apple|' + accId))).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80; // UUID-Form (Version 5, RFC-4122-Variante)
  const x = hex(h); return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
