# Napkin Runbook

## Curation Rules
- Re-prioritize on every read.
- Keep recurring, high-value notes only.
- Max 10 items per category.
- Each item includes date + "Do instead".

## Execution & Validation (Highest Priority)
1. **[2026-12-23] ernaehrung.html runs in one closure, nothing is global**
   Do instead: drive tests through clicks and inputs. Feed the scanner a y4m file via Chromium's `--use-file-for-fake-video-capture`; check Safari behaviour with `webkit2gtk-driver` + selenium.
2. **[2026-12-23] The worker can run in Node**
   Do instead: import worker/muskel-worker.js with a resolve hook for `cloudflare:` and a node:sqlite stand-in for D1.

3. **[2026-12-26] New app texts need Spanish, Turkish, French, Italian, Polish and Russian too**
   Do instead: write texts as German + English as before, then add the English text as one line to `sprache-es.js`, `sprache-tr.js`, `sprache-fr.js`, `sprache-it.js`, `sprache-pl.js` and `sprache-ru.js` (German-only texts in ernaehrung.html first to `ernaehrung-en.js`). `LANG` stays `'en'` for all of them, the screen language is `XL`. Polish and Russian plurals: `{} [krok/kroki/kroków]` picks the form by the number. Russian question patterns are written in Latin transliteration. Missing texts show English; `MC_X.miss` in the console lists them. Run `node --test tests/sprachen.test.mjs`.

4. **[2026-12-29] The pages under /trainingsplan/ are generated**
   Do instead: edit `tools/trainingsplan-seiten.cjs` and run it again; also run it after changing `PRESETS` or `EX` in index.html.

## Shell & Command Reliability

## Domain Behavior Guardrails
1. **[2026-12-23] This repo is public**
   Do instead: never write names, addresses, e-mails, keys or customer data into this file.

## User Directives
