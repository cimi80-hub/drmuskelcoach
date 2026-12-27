// Prüft die Bilddatenbank der Gerichte: Datei vorhanden, 16:10 in HD, Fotograf und Lizenz genannt, Namen eindeutig.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const { rows } = JSON.parse(readFileSync(new URL('gerichte-bilder.json', root)));
const CLOUD = 'https://gerichte-fotos.cimi80.workers.dev/';
/** Neuere Fotos liegen in gerichte-cloud/ und kommen in der App von Cloudflare. */
const file = (img) => img.replace(CLOUD, 'gerichte-cloud/');
const key = (s) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Breite und Höhe aus dem VP8-Kopf einer WebP-Datei. */
function size(buf) {
  const at = buf.indexOf('VP8 ') + 14;
  return [buf.readUInt16LE(at) & 0x3fff, buf.readUInt16LE(at + 2) & 0x3fff];
}

test('jedes Gericht hat Foto, Fotograf, Lizenz und Quelle', () => {
  for (const r of rows) {
    assert.ok(r.n.de && r.n.en, r.id);
    assert.ok(r.by, `${r.id}: Fotograf fehlt`);
    assert.match(r.lic, /^(CC0|Public domain|CC BY(-SA)? \d)/, r.id);
    if (r.lic.startsWith('CC BY')) assert.match(r.licUrl, /^https:\/\/creativecommons\.org\//, r.id);
    assert.match(r.src, /^https:\/\/commons\.wikimedia\.org\//, r.id);
    assert.ok(existsSync(new URL(file(r.img), root)), `${r.img} fehlt`);
    const [w, h] = size(readFileSync(new URL(file(r.img), root)));
    assert.ok(w >= 1200 && Math.abs(w / h - 1.6) < 0.01, `${r.id}: ${w}x${h}`);
  }
});

test('kein Name führt zu zwei Gerichten, keine verwaisten Fotos', () => {
  const seen = new Map();
  for (const r of rows) for (const name of new Set([...Object.values(r.n), ...r.alias].map(key))) {
    assert.ok(!seen.has(name), `„${name}“ bei ${seen.get(name)} und ${r.id}`);
    seen.set(name, r.id);
  }
  const photos = ['gerichte/', 'gerichte-cloud/'].flatMap((d) => readdirSync(new URL(d, root)).filter((f) => f.endsWith('.webp')).map((f) => d + f));
  assert.deepEqual(photos.sort(), rows.map((r) => file(r.img)).sort());
});
