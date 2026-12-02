# Decisions

Archivio delle decisioni fino al 2026-11-26: `.context/archive/decisions-2026-11-26.md` (prosegue `.context/archive/decisions-2026-11-23.md`).

Contenuto archiviato in close-out 2026-11-26 su esplicita autorizzazione utente della scrittura in `.context/archive/`. Il prossimo ciclo di sessione ripopola questo file.

## 2026-12-01 — Port locale PR #219 su nuovo ramo (decisioni utente)
- Scope confermato "Completo": port diff PR #219 (7 file) + R1 (docs/MIGRATION-V1-V2.md: tabella :53-58 + bullet :66) + gate-on-value ({ models: undefined } trattato come assente → fallback preset; { models: null } → TierConfigError; rimossa sentinella arguments.length) + sanificazione log-sink (rifiuto C0/C1/DEL/bidi/zero-width nelle 3 classi della regex) + README:110 enumerazione + link relativo README:112 + CHANGELOG (#219) + test gap chiave (fallback undefined, null errore, assert messaggio con tier, warning-availability con custom map, char di controllo nella lista invalid) + header tiers.ts qualificato ("bundled-preset path mirrors scripts/resolve-model-preset.ts; options.models path è plugin-only").
- Autorizzazione git esplicita (per azione): developer-fixer MAY eseguire SOLO `git switch -c feat/custom-model-tiers` partendo da origin main (fallback: main locale c5e068c se fetch negato). NESSUN commit/push: restano all'utente. Modifiche .context/ sporche viaggiano sul nuovo ramo (conoscenza, nessun conflitto con i file del port).
- Flusso: LIGHT diretto (scelta utente) — developer-fixer unico + code-reviewer finale; nessun plan card. Classificazione comprensione prevista: LIGHT.

## 2026-12-01 — Comunicazione a korefs (PR #219)
- Decisione utente: il messaggio di ringraziamento/chiusura viene inviato dall'UTENTE via copy-paste come commento su PR #219 (NESSUN'autorizzazione all'orchestrator per postare via browser). La PR #219 resta APERTA: sarà korefs a chiuderla a piacere (no chiusura maintainer).
- Contenuto comunicato: ringraziamento per PR disciplinata; feature atterrata via PR #220 (port corretto, crediti all'autore); elenco correzioni (gate-on-value, regex hardening, R1 docs, README/CHANGELOG, test); CI verde sul merged branch; invito ad aprire issue/PR direttamente; domanda: altri suggerimenti di miglioramento prima del prossimo rilascio (npm latest 1.3.0), accennando ai follow-up tracciati (multi-slash grammar, label 'custom', back-port regex script).

## 2026-12-01 — Piano rilascio (contesto korefs)
- korefs attende il prossimo rilascio per integrare il kit in Axurion CLI e testarlo col gateway: il rilascio successivo a 1.3.0 include options.models (già su main via PR #220) — utile ricordarlo nelle release notes (caso d'uso reale: custom providers + model routing). La grammatica multi-slash resta un follow-up aperto, proposto per essere indagato da korefs: coordinare prima di un'eventuale nostra implementazione.

## 2026-12-01 — Rilascio 1.4.0 (autorizzazioni git per azione)
- Decisione utente: rilascio 1.4.0. Autorizzazioni esplicite ai worker (per azione): FASE 1 → developer-fixer MAY (1) git fetch origin, (2) git switch -c release/v1.4.0 da origin/main, (3) UN SOLO commit 'chore(release): bump version to 1.4.0' (bump-version + README pin + mirror sync-assets + QUICKSTART version mention), (4) git push origin release/v1.4.0. NESSUN tag, NESSUN push tag in fase 1. FASE 2 (dopo revisione utente) → developer-fixer MAY tag v1.4.0 sul branch head + git push origin v1.4.0 (lancia release.yml: gates + OIDC publish + GitHub Release).
- Ordine obbligatorio: origin/release/v1.4.0 esiste PRIMA del push tag; tag = head del branch; versione tag (senza v) = plugin/package.json.
- Precondizioni umane (utente): Trusted Publisher npm config valida/attiva per 'npm publish' (se scaduta → OIDC error: correggere e SOLO Re-run failed jobs, mai re-tag/force-push); approvare environment 'npm' quando il publish job pausa.
- Commit message conferito: 'chore(release): bump version to 1.4.0' body ASCII-only.

## 2026-12-01 — Release 1.4.0 redo (inclusione 173735b, autorizzazioni git aggiuntive)
- Decisione utente: 173735b (fix(plugin): address review findings — parseModelRef validation + sourceLabel + coexist warning + docs/tests) ENTRA nel 1.4.0; CONTRIBUTING.md:123 aggiornato a 1.4.0 nel cut.
- Autorizzazioni git per azione (fase redo): (1) git push origin custom-model-tiers-review-fixes:main (SOLO fast-forward: se FF check fallisce, STOP e report); (2) git rebase origin/main sul release branch con eventuale risoluzione conflitto CHANGELOG ([1.4.0] deve contenere TUTTI i bullet incl. review-fixes di 173735b + [Unreleased] svuotato, LF); (3) amend del bump commit per includere l'edit CONTRIBUTING.md:123 ('published on npm (1.4.0)'); (4) git push --force-with-lease origin release/v1.4.0 (lease vs d966732). NESSUN altro git: niente tag finché l'utente non revisiona il redo.
- Meccanica scelta: rebase+amend+force-with-lease (no branch delete); l'alternativa delete+fresh re-cut scartata dall'utente.

## 2026-12-01 — Release 1.4.0 fix format + spostamento tag (autorizzazioni)
- Decisione utente: fix su main via PUSH DIRETTO (bypass regola PR, coerente col FF push già autorizzato); spostamento del tag v1.4.0 AUTORIZZATO esplicitamente (delete tag remoto + locale, re-tag annotato al nuovo head, push) — giustificato: il publish non è ancora partito e la versione 1.4.0 NON è consumata su npm (nessun E403).
- Autorizzazioni git per azione (bundle fix): (1) UN commit di stile su main ('style: format tier-mapping files from review fixes') + push FF origin main; (2) rebase del bump commit sul nuovo main (nessun conflitto atteso: style commit non tocca CHANGELOG); (3) git push --force-with-lease origin release/v1.4.0; (4) git tag -d v1.4.0 locale + git push origin :refs/tags/v1.4.0 + re-tag annotato + push. NESSUN re-run della run #12 fallita (rifarebbe lo stesso gate), nessun altro ref.
- Gap di processo registrato: format:check era escluso dai gate del recut (classificato ambient-error); i file arrivati via main hanno stile reale da verificare — d'ora in poi format:check sui file NUOVI è incluso nei gate.
