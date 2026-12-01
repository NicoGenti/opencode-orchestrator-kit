# Progress

Sessione 2026-12-01 CHIUSA: PR #220 (port correttivo di PR #219) MERGIATA su main con CI verde. Nessun task residuo.

## Stack / ambient (standing)
- Kit Markdown multi-agent per OpenCode 2 (plugin); Bun + TS; CI GitHub Actions. Windows noise CRLF/prettier(endOfLine lf) noto; commit body SOLO ASCII; webfetch/shell-orchestrator/temp-write NEGATI all'orchestrator (URL → librarian). CRG: stato main.
- Bootstrap OK. Archivi .context/archive/: decisions/issues 2026-11-26 (+ storico 11-23 / 11-19).

## Stato
- PR #220 "Feat/custom model tiers" (port di PR #219 di korefs, con correzioni C1–C9): MERGIATA su main @ 2026-12-01T11:27:44Z, merge commit 9d04734, head 4f3c82f, +344/−28 su 11 file (8 port + 3 .context). CI GREEN su head (bun test + skillspector success, Socket/Snyk success, update-lockfile skipped) → R2 dell'evidenza chiuso. Branch origin feat/custom-model-tiers eliminato dall'utente (azione utente autorizzata).
- Comprehension thread #219: LIGHT annunciato → SKIPPED su richiesta; telemetry 1 riga in .context/comprehension-log.md. Nessun record (non plan-scoped). Ricerca: OFF.
- Git locale (utente): allineare main (git switch main && git pull → atteso >= 9d04734); eventuale cancellazione del branch LOCALE feat/custom-model-tiers = decisione utente (distruttivo, non delegare ai worker).

## Next steps (UTENTE)
- Follow-up candidati issue GitHub (validi sul main): .context/issues.md 2026-11-26 (storici) + 2026-12-01 ×3 — 8 nits dal port (QUICKSTART:89, src/site/install.ts:58, multi-slash grammar, label 'custom', extra-key, back-port regex a scripts/resolve-model-preset.ts, unit test 2-arg resolveTierMap, assertion oracle).
