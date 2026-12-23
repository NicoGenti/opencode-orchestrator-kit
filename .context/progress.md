# Progress

Sessione 2026-12-17→23 CHIUSA. Release 1.5.0 spedito, gate skillspector normalizzato, PR #222 mergeata, workflow pulito. Nessun task attivo, nessun pointer. Nessun piano attivo in plan/ (0012 e 0222 in plan/complete). Working tree PULITO su main.

## Stack / ambient (standing)
- `opencode-orchestrator-kit`: npm latest **1.5.0** (publish OIDC trusted publishing, zero token). Bun + TS, Windows dev.
- Shell orchestrator: solo git (read + add/commit/push/revert/tag/switch/stash/fetch); **gh, bun, uv, python, skillspector, webfetch, wsl e l'edit diretto di .github/workflows/test.yml sono NEGATI** → workflow edits e bun-run = developer-fixer (bun run OK); scans = utente.
- **Skillspector baseline: firme contesto-legate** (DR-11, decisions.md). Le generazioni locali (CRLF, git-archive, in-place LF, docker-sim) NON riproducono CI (docker-sim INVERTIVA i). PROCEDURA per ogni PR che tocca agents/*.md o skills/**: (1) step temporaneo `DEBUG dump skillspector <dir> baseline-gen (if: always(), stdout)` in test.yml via fixer → push → (2) dump dal log della run → hash delta vs baseline impegnato → plant con reason esistenti se i testi matchati sono ancora nei file (verificare con grep) → push → (3) run PR verde → revert step e push. Due applicazioni riuscite: #221 (agents: pianificazione 0012, 2 EA2 nuovi + drop firmo) e #222 (skills workflow-intake ×2 + agents profiler ×2, plan-writer ×2). Canale artifact skillspector ROTTO (sandbox scanner, "No files were found") — follow-up aperto (issues.md).
- Release cut checklist (conseguenze del cut 1.5.0): bun run bump-version tocca SOLO manifest ×2 + CHANGELOG; aggiornare a mano QUICKSTART.md:22, CONTRIBUTING.md:123, pin `"X.Y.Z"` in tests/site-landing.test.ts, e `bun run sync-assets` per plugin/README.md + mirrors; poi commit, push branch, tag annotato = branch head. Tag-move pre-publish autorizzabile (precedenti 1.4.0 e 1.5.0: delete remoto+locale, re-tag, push; MAI post-consumo). Gates: release.yml li riesegue TUTTI prima del publish (niente publish su rosso).
- Gates locali Windows: ambientali (~18 fail + CRLF prettier) — i gate autorevoli sono CI (test.yml su main/PR; release.yml ai tag).
- Board: root SEMPRE assoluto. .context/legacy memos ora GIT-IGNORED dal merge #222 → niente chore(context) necessario per essi.
- Sessione parallela ses_d7a90e49 (piano 0222) mergeata; follow-up #223 (S6 orphan profiler shards) e #224 (S7 mv traversal) aperte; WIP skill-allowlist in stash@{0}.

## Current state
- main = **fb381f8** (chore(ci): rimozione step DEBUG) — run 6/6 checks VERDI su GitHub (bun test, skillspector baseline gate inclusi). origin/main in sync. Local main fb381f8; branch locali extra: feat/per-session-context-222, custom-model-tiers-review-fixes, release/v1.3.0, release/v1.4.0, release/v1.5.0, v1 (cancellazioni = decisioni utente).
- Release: v1.5.0 su npm + GitHub Release (tag v1.5.0 = release/v1.5.0@32de318). Issue #221: chiusura confermata dall'utente? da verificare; commento d'esito pronto nel transcript 12-17.
- Stash: `stash@{0}` = skill-allowlist WIP (plugin/src/skill-allowlist.ts, tests/plugin-skill-allowlist.test.ts, plugin/src/index.ts wiring, docs README/CONTRIBUTING/docs/CONFIGURATION, plugin/README mirror) — parcheggiata 2026-12-23, ripristino con `git stash pop`.
- baseline: 34 fingerprints, tutte CI-capturate (skills 19: workflow-intake 631af5a2…/646ee00d…; agents 15: profiler fc09fb7f…/5197e1d2…, plan-writer 32be275b…/16162a07…, resto comprovato).

## Done (2026-12-17→23)
1. Diagnosi+fix gate skillspector su main (#221): 8565ea0 aveva introdotto 2 EA2 agents; dump CI via step temporaneo (f22e72c) → firme impiantate (a5aceec) → verde → revert (3b8937f) → verde (run 50103525923, 6/6).
2. Rilascio 1.5.0: branch release (872182f bump) → prima release.yml ROSSA su 4 gate (cut incompleto) → completamento 32de318 (mirror, QUICKSTART/CONTRIBUTING mention, pin test) → tag move autorizzato → release.yml VERDE (publish OIDC + GitHub Release).
3. Gate PR #222: stesso schema per skills/ (2 hash) e agents/ (4 hash) sul branch feat/per-session-context-222 (5ea1d47, 1584fb2, f9d3c5f, cc1c64b) → PR verde → merge.
4. Pulizia post-merge su main: fetch/switch/pull (c325875), WIP in stash, DEBUG step rimosso (fb381f8) → 6/6 checks verdi.
5. Comprehension: task classificati NONE (annunciati). Decisioni DR-11 + release registrate in decisions.md/decisions-2026-12-23 (parziale, archiviazione negata dai permessi).

## Next steps (UTENTE)
1. WIP skill-allowlist: `git stash pop` e avviare il giro feature dedicato (verifica test/docs → branch feat → PR), con la stessa procedura gate skillspector se tocca skills/agents.
2. Follow-up backlog: fix canale artifact skillspector (issues.md 12-17), #223/#224, N1/N6/B1/B2, archiviare decisions.md (write in .context/archive/ negato da permission questa sessione — dettaglio in decisions.md), cancellare branch locali morti.
3. Conferme evidenza release se non già fatte: npm view dist-tags.latest; gh release view v1.5.0; issue #221 chiusa (comando pronto nel transcript).
