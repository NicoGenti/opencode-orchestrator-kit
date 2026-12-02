# Progress

Sessione 2026-12-01 CHIUSA (close-out finale). Release 1.4.0 completata e verificata. Nessun task attivo, nessun plan pointer (nessun plan card: plan/ intoccata).

## Stack / ambient (standing)
- `opencode-orchestrator-kit`: npm latest **1.4.0** (gitHead d70381a; publish OIDC Trusted Publisher). Kit Markdown multi-agent per OpenCode 2 (plugin); Bun + TS; CI GitHub Actions (Test/Pages/Release). Windows: noise CRLF/prettier(endOfLine lf) noto su checkout locale; commit body SOLO ASCII; webfetch/shell/temp-write NEGATI all'orchestrator — URL → librarian, shell-ops → fixer con autorizzazioni esplicite. CRG stale (rinfrescare prima di usi strutturali).
- Archivi .context/archive/: decisions/issues 2026-11-26 (+ 2026-12-01 se creati in questo close-out) e storico 11-23 / 11-19. comprehension-log.md: 1 riga (LIGHT→SKIPPED). Ricerca: OFF.

## Current state
- origin/main = d33f6e7 (173735b review fixes + style commit); origin/release/v1.4.0 = d70381a; tag v1.4.0 peel = d70381a (branch gate OK). npm 1.4.0 latest; GitHub Release v1.4.0 (4 bullet). Release #13 completed/success.
- main locale: da allineare con pull (utente); repo su release/v1.4.0; .context sporco (contabilità) in attesa del chore(context) utente.

## Done (sessione 2026-12-01)
1. Verifica PR #219 (korefs): code-reviewer (approvable-after-changes: R1 doc, CI evidence) + security (0 crit/high/med; log-sink LOW) — verdetto consegnato.
2. Port corretto su branch locale → PR #220 mergiata (opzioni.models gate-on-value, regex hardening, docs R1, test). CI verde.
3. Rilievi utente from sessione precedente registrati; review fixes dell'utente (173735b) inclusi nella release (parseModelRef validation, sourceLabel, coexist warning, docs+tests) dopo push FF su main (autorizzato).
4. Release 1.4.0: cut (bump-version, README:88/:110 pins, QUICKSTART, site-pin, CONTRIBUTING:123, mirror sync-assets), REDO con 173735b (rebase+amend+force-with-lease), incidente format gate (run #314) risolto (style commit d33f6e7 + TAG MOVE autorizzato: delete/remoto+locale, re-tag, push), run #13 verde, publish riuscito, GitHub Release creato. Gap processuale documentato: format:check nei gate per file nuovi (fixato nel redo).
5. korefs: commento di chiusura inviato (utente, copy-paste); risposta ricevuta (interessato a multi-slash; aspetta 1.4.0 per Axurion CLI); comprensione LIGHT→SKIPPED su richiesta (telemetry 1 riga); release verificata a fine: NONE (annunciata).

## Next steps (UTENTE) — no plan pointers (nessun plan card)
- Cancellare Release run #12 dalla UI (parcheggiata WAITING su environment, inutile).
- Commit/push .context/ (chore(context)): archivi + live di oggi.
- git pull per allineare main locale (d33f6e7); eventuale cancellazione locale di custom-model-tiers-review-fixes (decisione utente, distruttivo).
- Candidati issue GitHub (dettaglio + stato in .context/issues.md): verificare le voci (3) multi-slash e (4) label 'custom' — probabilmente RISOLTE da 173735b; restano: QUICKSTART:89, src/site/install.ts:58, extra-key handling, back-port regex a scripts/resolve-model-preset.ts, unit test 2-arg resolveTierMap, assertion oracle updateIds, Deploy Pages su branch event (run #172).
- Opzionale: comunicare a korefs che 1.4.0 è fuori (`npm i opencode-orchestrator-kit`).
