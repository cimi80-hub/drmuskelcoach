# Umzug auf drmuskelcoach.com – Ablauf

Ziel: Die App läuft unter **https://drmuskelcoach.com**, die alte Adresse
`https://cimi80-hub.github.io/Muskel-coach/` bleibt bestehen und nimmt die Daten jedes Nutzers mit.

## Warum zwei Repositories?
Sobald ein Repository eine eigene Domain bekommt, leitet GitHub dessen alte `github.io`-Adresse **sofort** weiter.
Die Daten der Nutzer liegen aber im Browser unter der alten Adresse (localStorage/IndexedDB) und wären dann
unerreichbar. Deshalb:

- Haupt-Repository wird umbenannt: `Muskel-coach` → `drmuskelcoach` (bekommt die Domain).
- Ein kleines neues Repository übernimmt den Namen `Muskel-coach` und liefert unter der alten Adresse
  nur die Umzugsseite aus (`deployment/alt-adresse/`).

## Bereits erledigt (Teil 1, live)
- Server: `/move/put|meta|part|done|handoff|claim` (worker/umove.js), Herkunft drmuskelcoach.com erlaubt,
  Paket wird nach 60 Tagen und bei Kontolöschung gelöscht.
- `umzug.js` (Einpacken/Auspacken), `umzug.html` (Empfangsseite), App bietet nach dem Anmelden auf leerem Gerät
  die Wiederherstellung an. Datenschutzerklärung ergänzt.
- DNS bei netcup (13.12.2026): 4 × A `@` → 185.199.108–111.153, CNAME `www` → cimi80-hub.github.io.

## Umschalten (Teil 2)
1. Nutzer legt leeres, öffentliches Repository `muskel-umzug` an (mit README).
2. Inhalt von `deployment/alt-adresse/` hineinkopieren, GitHub Pages (Branch main, /) einschalten.
3. Alle Verweise auf den alten Namen umstellen:
   - `worker/accounts.js` APP_URL-Standard, `.github/workflows/server-deploy.yml` APP_URL → `https://drmuskelcoach.com/`
   - `worker/muskel-worker.js` FOOD_UA, `tools/off_import.py` UA, `index.html` APP_LINK_FALLBACK und Hilfetexte
   - `.github/workflows/live-mail-check.yml`, `live-rollback.yml`, `foodscan-beta.yml` (raw.githubusercontent-Pfad)
   - Food-Scan-KI-Worker (`aiworker/foodscan-ai-worker.js`, Branch `foodscan`): drmuskelcoach.com in ORIGINS
4. Haupt-Repository umbenennen `Muskel-coach` → `drmuskelcoach`, Pages-Domain `drmuskelcoach.com` setzen, HTTPS erzwingen.
5. `muskel-umzug` umbenennen → `Muskel-coach`.
6. Prüfen: alte Adresse zeigt Umzugsseite, neue Adresse zeigt die App, Umzug mit Testkonto Ende-zu-Ende.

## Ablauf für Nutzer
Alte Adresse/altes Home-Symbol öffnen → Daten werden ins eigene Konto gepackt (ggf. einmal anmelden oder
Konto erstellen) → automatische Weiterleitung auf `drmuskelcoach.com/umzug.html` → Daten werden ausgepackt →
App öffnen. Wer später an anderer Stelle (z. B. neues Home-Symbol) mit leerer App startet, bekommt nach dem
Anmelden die Wiederherstellung angeboten (Paket bleibt bis zu 60 Tage im Konto).
