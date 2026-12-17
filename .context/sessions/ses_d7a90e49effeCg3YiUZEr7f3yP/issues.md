---
plan: 0222
started: 2026-12-17
session: ses_d7a90e49effeCg3YiUZEr7f3yP
---

# Issues

## 2026-12-17 — follow-up dalla review 0222 (non-blocking, ship-ready)
- (S6) Il profiler semina i template sullo shard PROPRI (session id del subagent) → shard orfani mai ruotati (`plan: none`): alternativa (a) rimuovere il seeding e lasciare creare lo shard all'orchestrator (bodies già referenziati), o (b) far passare il session id della sessione di dispatch in Inputs Available. Candidate issue GitHub.
- (S7) L'allow `mv .context/sessions/* .context/archive/sessions/*: allow` è prefix-only: `matchesPattern` (`*` = `.*`) attraversa `/` → una destinazione con `..` passa il permesso (il contratto prose lo contiene, il permesso no). Fix: deny esplicita per tracciato traversal o matcher segment-aware; test rinominato per ciò che dimostra davvero. Candidate issue GitHub.
- (N-B) `AGENTS.md` 11.991/12.000 (headroom 9!) e `agents/profiler.md` 8.088/8.100 (headroom 12): nessuna traccia di commento misura/formula — il prossimo edit di quei file forza l'alzata senza precedenti documentati. Candidate issue GitHub (o aggiungere la formula per AGENTS nella suite budget in un touch futuro).
- (N-C) lint condiviso su 10 contratti documenti; otros agenti/extras non scansionati (nessuno scrive .context/ oggi).
- (N-D) `update_memory` rirenderizza il frontmatter (normalizza commenti su card mano-scritti): pattern preesistente di `move`, nessuna regressione.
- (N-E) `command/recall.md:26` dci1 row su origin shard vs full-overwrite progress.md su shard corrente: coerente, ma la frase non lo esplicita.
- (N1) .tmp-* dirs + memo .context legacy dirty: pulizia utente a close-out (già in progress.md).

## 2026-12-17 — Ambiente Windows (nota, preesistente)
- bun test full: ~18 fail ambientali POSIX/symlink/CRLF; format:check rosso a HEAD per endOfLine. Gate local = targeted + typecheck + sync-assets --check + format sui soli file toccati (endOfLine preservato); full suite + lint su CI Linux.
