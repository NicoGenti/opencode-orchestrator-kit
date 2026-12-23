---
plan: none
started: 2026-12-23
---

# Decisions

<!-- Laconic append, format: - YYYY-MM-DD: decision — why -->

- 2026-12-23: RELEASE 1.6.0 SHIPPED (close-out): cut 579c239 → release/v1.6.0 → tag v1.6.0 (branch-first, peel verification) → run 51357908830 3/3 success (unico run v1.6.0; environment npm approvato dall'utente) → npm latest 1.6.0 gitHead 579c239 OIDC + provenance → GH Release v1.6.0 (github-actions[bot], notes = [1.6.0] heading-stripped, no [Unreleased] leak). Utente ha riconfermato ordine branch-first vs istruzione "tag first" iniziale; docs/BENCHMARK-TOKEN-USAGE.md nuova pagina accettata nel GO Phase 3. Gate ambientali Windows confermati e migliorati (17 vs 18, version-sync CRLF risolto dal CHANGELOG LF).
- 2026-12-23: Phase 1 CUT COMPLETATO: 579c239 "chore(release): bump version to 1.6.0" su release/v1.6.0 (base fb381f8), 10 file +183/−450; README 368→160 righe (:67 marker npm, :89 counts 16 agents/5 commands/11 skills); promozione CHANGELOG [1.6.0] — 2026-12-23 con bullet #222 verbatim; pin aggiornati (QUICKSTART :22, CONTRIBUTING :123, site-landing.test.ts:191); mirrors 54 file parity. DEVIazione approvabile segnalata all'utente: token-benchmark detail → NUOVO docs/BENCHMARK-TOKEN-USAGE.md (nessuna pagina canonica esistente) + 2 sezioni aggiunte a docs/CONFIGURATION.md. Line successors: README :67/:89.
- 2026-12-23: Phase 0 APPROVED dall'utente + runbook source confermata = CONTRIBUTING.md § "Releasing this repository" + release-runbook skill 5-fasi dell'utente + session-memory checklist (il skill release-runbook NON esiste in ambiente; decisione utente). Phase 1 delegata a developer-fixer: branch release/v1.6.0 + bump 1.6.0 + README refresh (~150 righe, dettaglio spostato in docs/ con cross-link) + mirror sync-assets + UN SOLO cut commit, NO push/tag. Fix di issue #227 acceptance "tag su main" rifiutato: vale la regola runbook tag = release-branch head (release.yml branch gate).
- 2026-12-23: PHASE 0 pre-flight VERIFIED (issue #227 release 1.6.0): live origin/main = fb381f8 = local HEAD; tree clean except .context/; npm latest 1.5.0 (gitHead 32de318, OIDC trustedPublisher _npmUser, provenance attestation), 1.6.0 ABSENT; release.yml = OIDC path, environment `npm`, `id-token: write`; CHANGELOG [Unreleased] single bullet matches the two #222 feat commits 533695e+6219844. Phase 1 gated on user approval.
