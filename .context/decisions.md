# Decisions

Archivio delle decisioni fino al 2026-11-26: `.context/archive/decisions-2026-11-26.md` (prosegue `.context/archive/decisions-2026-11-23.md`).

Contenuto archiviato in close-out 2026-11-26 su esplicita autorizzazione utente della scrittura in `.context/archive/`. Il prossimo ciclo di sessione ripopola questo file.

## 2026-12-01 — Port locale PR #219 su nuovo ramo (decisioni utente)
- Scope confermato "Completo": port diff PR #219 (7 file) + R1 (docs/MIGRATION-V1-V2.md: tabella :53-58 + bullet :66) + gate-on-value ({ models: undefined } trattato come assente → fallback preset; { models: null } → TierConfigError; rimossa sentinella arguments.length) + sanificazione log-sink (rifiuto C0/C1/DEL/bidi/zero-width nelle 3 classi della regex) + README:110 enumerazione + link relativo README:112 + CHANGELOG (#219) + test gap chiave (fallback undefined, null errore, assert messaggio con tier, warning-availability con custom map, char di controllo nella lista invalid) + header tiers.ts qualificato ("bundled-preset path mirrors scripts/resolve-model-preset.ts; options.models path è plugin-only").
- Autorizzazione git esplicita (per azione): developer-fixer MAY eseguire SOLO `git switch -c feat/custom-model-tiers` partendo da origin main (fallback: main locale c5e068c se fetch negato). NESSUN commit/push: restano all'utente. Modifiche .context/ sporche viaggiano sul nuovo ramo (conoscenza, nessun conflitto con i file del port).
- Flusso: LIGHT diretto (scelta utente) — developer-fixer unico + code-reviewer finale; nessun plan card. Classificazione comprensione prevista: LIGHT.
