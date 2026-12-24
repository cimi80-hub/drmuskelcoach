import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
const list = new Function(html.match(/const VC_OFF=\[[\s\S]*?\];/)[0] + 'return VC_OFF;')();

test('jede Offline-Ansage wird im Code wirklich gesprochen und hat ihre MP3', () => {
  list.forEach((t, i) => {
    assert.ok(html.split(`'${t}'`).length > 2, `Text nur noch in VC_OFF: ${t}`);
    assert.ok(existsSync(new URL(`ansagen/${i}.mp3`, root)), `ansagen/${i}.mp3 fehlt`);
  });
  assert.equal(readdirSync(new URL('ansagen/', root)).length, list.length);
});
