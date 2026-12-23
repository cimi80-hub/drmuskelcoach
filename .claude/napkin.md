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

## Shell & Command Reliability

## Domain Behavior Guardrails
1. **[2026-12-23] This repo is public**
   Do instead: never write names, addresses, e-mails, keys or customer data into this file.

## User Directives
