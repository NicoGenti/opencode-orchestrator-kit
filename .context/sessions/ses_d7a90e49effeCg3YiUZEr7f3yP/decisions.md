---
plan: 0222
started: 2026-12-17
session: ses_d7a90e49effeCg3YiUZEr7f3yP
---

# Decisions

## 2026-12-17 — Design issue #222 confermato dall'utente (pre-scoping)
- Per-sessione `.context/sessions/<session-id>/{progress,decisions,issues}.md` con frontmatter `plan: <id>` e `started`; sink telemetry per-sessione con session-id in ogni riga; zero file condivisi scrivibili; NESSUN lock primitive.
- Dedup via card della board con campo claim (scrittore unico plan-writer), non più `accepted=` su progress.md condiviso.
- Loader (start-session + lesson-grep) legge legacy .context/*.md + shard; cap slice invariati (≤2k token, ~30 righe/plan).
- Retroattività: nessun rewrite di .context/archive/ o storia; mono-sessione invariato.

## 2026-12-17 — 4 open questions chiuse (scoping, decisioni utente)
1. Lesson precedence tra shard: shard più recente (latest dated) vince.
2. Rotazione .context/sessions/: AUTOMATICA via profiler (meccanica da definire nel piano, conservativa).
3. Campo claim sulla card: `memory`.
4. PROJECT-PROFILE.md read-only a runtime (scrittura solo profiler, once-per-repo): confermato.

## 2026-12-17 — Eccezione autorizzata: edit plan/README.md applicato dall'orchestrator
- Approvazioni piano (utente): piano 0222 + Mutation Summary plan_board new; bundle claim set(memory=sid)/release con summary dedicata; DR-10 sync + profiler bash allowlist; claim set a fine P1.
- L'utente ha dichiarato di non poter applicare il diff manuale a plan/README.md ("Non posso applicarlo. Tu ci riusci?") e ha autorizzato l'orchestrator. I 4 punti (claim nel Tooling, `memory` nel Frontmatter + frase + template minimale, standing NOT-covered esteso a `claim`) applicati da me con edit diretto su ordine utente esplicito — deviazione dalla regola user-only per plan/README.md, limitata a questa card 0222 e registrata qui.
