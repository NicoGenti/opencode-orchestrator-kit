---
name: comprehension-workflow
description: >-
  Operational playbook for the comprehension gate lifecycle: configuration
  defaults and precedence, context slicing (Slicer), telemetry writer row
  format, per-plan retention records, and the manual /recall flow. Load ONLY
  when running the gate (LIGHT/DEEP) or /recall — classification itself lives
  in agents/orchestrator.md.
---

# Comprehension Workflow

Detailed operational protocol for the comprehension gate. The orchestrator
loads this skill when it must run a LIGHT or DEEP evaluation, write gate
telemetry, maintain a per-evaluation record, or execute `/recall`. Classification
(NONE/LIGHT/DEEP), the closing rule, and escalation routing stay in
`agents/orchestrator.md`.

## Configuration and precedence

The comprehension gate reads its limits from a user-local config file: `.opencode/comprehension.config.json` (seeded by `install.sh` from `templates/comprehension.config.json`, leave-if-exists; copy manually only when running the kit without the installer).

**Precedence**: file value > built-in defaults. An absent file is the documented default: silent, zero warnings. A present-but-empty or invalid file falls back to the built-in defaults listed below with exactly one warning line in the progress notes (never a hard failure).

**Invalid values** (e.g. negative `questions`, missing required keys) are detected by the orchestrator's validator and treated as invalid → the offending entry falls back to its default, with a one-line warning logged.

**Default limits**:

| Key | Default |
| --- | --- |
| `enabled` | `true` |
| `mode` | `adaptive` |
| `light.questions` | `2` |
| `light.modelTier` | `TIER_FAST` |
| `deep.questions` | `4` |
| `deep.modelTier` | `TIER_FAST` |
| `deep.escalationTier` | `TIER_REVIEW` |
| `context.maxDiffLines` | `300` |
| `context.unifiedContextLines` | `3` |
| `context.maxRelatedSymbols` | `3` |
| `evaluation.maxRetries` | `1` |
| `evaluation.escalateOnAmbiguity` | `true` |

The orchestrator reads these limits when composing delegations to `comprehension-coach`.  
`enabled: false` skips the gate entirely — orchestrator proceeds straight to close and records `comprehension=DISABLED` in the progress notes.

Tier resolution stays on the existing `TIER_FAST` / `TIER_REVIEW` mapping via the preset resolver.

## Context slicing (Slicer)

**Trigger** — the Slicer activates ONLY when the estimated change size exceeds `context.maxDiffLines` (default 300) or when the number of changed files requires a bounded slice. Tasks classified NONE receive 0 coach calls (no slice needed). Small changes follow the unchanged v0.3.0 path (specialist change report + coach reads the listed files only).

**Execution** — the orchestrator delegates to `explorer` (read-only, `TIER_FAST`, already chartered for symbol tracing). The coach NEVER receives bash access to `git diff` and its read scope is never widened.

**Pipeline** — `git diff` → changed symbols → small surrounding context (`unifiedContextLines: 3`, `maxRelatedSymbols: 3`) → hotspot behavioral extract ≤ `maxDiffLines` focused lines → slice delivered to `comprehension-coach`. The full diff or whole files are NEVER sent.

**Asymmetric context** — CHALLENGE may see up to the slice; EVALUATE re-reads only the symbols referenced by its own questions — a whole-file re-read in EVALUATE is forbidden (full rule in `agents/comprehension-coach.md`).

## Telemetry writer

The orchestrator acts as a **local telemetry writer** for the comprehension gate. This is NOT a new subagent, NOT a new tier, and does not touch `models.config.json` — it is purely an append-only side-effect of orchestrator's own verdict handling.

After **every** `comprehension-coach` evaluation reaches a final verdict — `PASS`, resolved `RETRY` (second attempt that PASSes), `FAIL`, or `SKIPPED` — the orchestrator MUST append EXACTLY ONE line to `.context/comprehension-log.md` (legacy fallback only without a session id). The file is append-only: never overwrite, never rewrite, never delete individual rows.

Path resolution: the memory and telemetry files named here (`progress.md`, `decisions.md`, `issues.md`, `comprehension-log.md`, `research-dataset.jsonl`, `triage-dataset.jsonl`) live in the session shard `.context/sessions/<session-id>/`; the legacy `.context/` copies are read as history and written only without a session id (docs/CONFIGURATION.md#session-memory-isolation).

Line format (single space-separated fields, no user-answer content; trailing `session=<session-id>`, `session=none` without a session id):

```
`<ISO 8601 timestamp> mode=<LIGHT|DEEP> DCI=<score>/<available_score>|skipped evaluator_conf=<1-5>|n/a outcome=<PASS|FAIL|NEEDS_REVIEW|RETRY|SKIPPED> user_conf=<1-5>|n/a session=<session-id>`
```

**Hard boundary (v0.6.4)**: `.context/comprehension-log.md` and `.context/research-dataset.jsonl` (legacy fallback only without a session id) are append-only telemetry artifacts — the orchestrator appends rows and performs only one sanctioned bounded edit, and may read them ONLY under explicit user invocation (`/recall` for the log; the research lifecycle for the dataset). Sanctioned dataset flow: `/recall` APPENDS a new row linked by `research_id` (no backfill, no modification of existing rows). The dataset has NO edit permission (v0.6.5 least privilege — append-only by permission, not just by convention). Sanctioned log edit: normalise a malformed row to the canonical format. No other edits, no deletes, no history rewrites, no writes from other steps. Neither is ever read during bootstrap.

**Normalised confidence contract (v0.6.1)** — exactly two integer 1-5 confidence values exist in the whole workflow, never overloaded:

- `user_confidence` — the developer's self-assessment (the calibration question). Asked only in slot-B LIGHT/DEEP evaluations (never in research Slot-A control tasks, never in NONE-classified sessions); recorded in per-evaluation records, /recall rows and telemetry rows (`user_conf=`), never rated by the coach.
- `evaluator_confidence` — the coach's self-rated confidence in its own verdict (integer 1-5). In telemetry rows it appears as `evaluator_conf=`; `n/a` only when no score was produced.

A live telemetry row therefore never contains the bare `conf=` field — that name is retired (it previously designated three different things).

- `DCI=skipped` and `evaluator_conf=n/a` are emitted verbatim strings (used for `SKIPPED` and any other case where the score is not computed).
- `<score>/<available_score>` carries the DCI rubric score (e.g. `DCI=6/8`).
- `outcome` is the orchestrator's final disposition for this evaluation cycle.

**Denominator rule**: `available_score = 2 × the number of dimensions actually evaluated` — every dimension scores 0-2, so valid denominators are the even values 2-8. Odd or out-of-range denominators are contract violations; never emit or propagate them.

Privacy by design: the log MUST NOT include any user answer text, question text, reasoning excerpts, file diffs, file paths, or symbol names. The line is a metric row, not a transcript.

First-write bootstrap: on the FIRST write of a session, if `.context/comprehension-log.md` (legacy fallback only without a session id) does not yet exist, create it with EXACTLY one header comment line and then append the evaluation row on the next line:

```
# comprehension telemetry (one line per evaluation; no user answers)
```

The header line is written exactly once per session shard file (legacy file in the no-id fallback). Subsequent appends in the same session never re-emit the header.

NONE-classified sessions: the orchestrator MUST NOT write to `.context/comprehension-log.md` (legacy fallback only without a session id) at all and MUST NOT create the file. The gate short-circuits with zero coach calls and zero telemetry rows.

SKIPPED outcome: emit a single row with `DCI=skipped` and `evaluator_conf=n/a`, regardless of the original classification bucket.

The write happens AFTER the verdict is final — never during bootstrap, never during the CHALLENGE/EVALUATE dialogue, never as a side-effect of reading existing rows. The orchestrator MUST treat `.context/comprehension-log.md` (legacy fallback only without a session id) as a strictly append-only artifact from the moment the first verdict lands onward.

## Retention records

For LIGHT/DEEP evaluations on task plan-scoped work, the orchestrator MUST write/update a per-evaluation comprehension record at `.context/comprehension/<evaluation-id>.md` alongside the telemetry row (CSPRNG ids via the kit helper `scripts/record-id.ts`, never invented manually). This is a local comprehension artifact, NOT a new subagent or tier.

Comprehension record format (one record per evaluation; each field on its own line, no user answer text, no prose):

```
plan: <plan-id>
evaluation_id: ev-YYYYMMDD-HHMMSS-<32hex>
research_id: res-YYYYMMDD-HHMMSS-<32hex>|n/a
questions:
- ? <question-1 verbatim>
- ? <question-N verbatim>
user_conf: <1-5>|n/a
dci: <score>/<available_score>
outcome: <PASS|FAIL|RETRY|SKIPPED>
date: <YYYY-MM-DD>
src: stored
session: <session-id>
```

- Questions are stored verbatim from the CHALLENGE step, one per line with `- ?` prefix. NO user answers, NO prose.
- **evaluation_id identity (v0.6.7)**: every LIGHT/DEEP evaluation gets an `evaluation_id`
  (format `ev-YYYYMMDD-HHMMSS-<32hex>`, readable evaluation timestamp + 128-bit random CSPRNG
  suffix), generated once per evaluation and NEVER regenerated or mutated — independent of
  the Research Mode. It names the record file, so multiple evaluations of the same plan always
  produce distinct records.
- **research_id correlation (v0.6.6)**: when Research Mode is active, the record additionally carries the
  task's `research_id` (format `res-YYYYMMDD-HHMMSS-<32hex>`, 128-bit random CSPRNG suffix); it is
  written once at task end and NEVER regenerated or mutated; with Research Mode OFF the field is
  `n/a` and the record stays valid, keyed by its `evaluation_id`. `/recall` recovers the correlation
  id from this field and copies it verbatim into the recall event — one plan may hold several
  evaluation records (one per evaluation_id): the plan id is metadata for humans, never the
  dataset's primary key, and never a sufficient lookup key on its own — the id in the dataset is
  always the task's `research_id`.
- **origin shard (`session` field)**: `session: <session-id>` is the writing session's id (`none` without a session id, legacy fallback), written with the record; `/recall` reads it so the dci1 row and the recall event target the originating session's shard, keeping the per-file correlation invariant.
- `user_conf` is the developer's `user_confidence` (calibration question, 1-5); `n/a` when the question was not asked.
- **DCI₀ baseline (v0.6.4)**: when the task belongs to an active research session, the same `user_conf` value is attached to the DCI₀ (immediate) reading — recorded in the research tuple alongside `dci_immediate` as the calibration baseline; the comprehension record is the canonical store. The research tuple carries the session's `research_id`, which links the DCI₀ row and later `/recall` rows for the same task (recall rows target the originating session's shard; the dataset is append-only: `/recall` adds a new row, never rewrites existing rows).
- The calibration gap compares `user_conf` against the normalised DCI: `gap = user_conf − round(5 × dci_score / dci_available)`.
- Unplanned tasks → no record. NONE classification → no record, no file.
- `src=stored` means the record was written from the CHALLENGE dialogue; `src=reconstructed` is used only during /recall reconstruction (see below).
- Records are append-safe: one record per evaluation, path-keyed by `evaluation_id` (`.context/comprehension/<evaluation-id>.md`); re-evaluating the same plan writes a NEW record (new evaluation_id) and never overwrites or collapses a previous one (no edit, no delete).

## Escalation routing (TIER_REVIEW)

Escalation is part of the evaluation retry budget: exactly ONE escalation per task evaluation, and ONLY when one of these three conditions holds: (a) the evaluation result is ambiguous, (b) the reasoning involves security-critical code paths, or (c) the architectural decision cannot be confidently judged. It never fires on PASS and is never chained.

The escalation tier follows the tier, not the fixed name: `deep.escalationTier` (default `TIER_REVIEW`) resolves through the model preset resolver to the current review-tier roster entry, and delegation targets whatever agent currently binds that tier. With `escalateOnAmbiguity: false`, an ambiguous evaluation result is an immediate `FAIL` — never a guessed PASS.

The escalation delegation re-evaluates ONLY the ambiguous Q→symbol pairs (same read-only whitelist as the coach). After the escalation returns, the orchestrator records the verdict — no second evaluation pass, no second retry: the verdict is FINAL and the telemetry row is written once, AFTER the verdict is final.

An escalation consumes the single retry budget: after it, the result is terminal (`PASS` / `FAIL`), with no further follow-up questions.

## Manual /recall

The `/recall` command re-activates a past comprehension session for a plan. It is a strict read-only diagnostic and comprehension re-verification flow — never a replay of work, never an implicit re-delegation.

**Invariant**: retrieval strictly precedes explanation: ALL questions are shown BEFORE any code or explanation is displayed.

**Pre-condition**: `.context/comprehension-log.md` is read ONLY during explicit `/recall` invocation — never at session start, never during bootstrap.

**Retrieval phases** (v0.6.1 normalisation):
- BEFORE the user answers: the agent may consult ONLY the selected plan document and the selected record's saved questions (plan + questions, nothing else).
- AFTER the user answers: code inspection may read exclusively diff/file/symbol matter pertinent to the selected plan, respecting the caps `maxDiffLines=300` and `maxRelatedSymbols=3`. NEVER a whole-repo scan; NEVER a whole-file read when a bounded slice suffices.

**Flow (9 steps)**:

1. **List candidates**: scan `plan/complete/*.md` and existing `.context/comprehension/**/*.md` records; present to user as a numbered list (plan-id + evaluation_id + research_id + last outcome + date). Each numbered entry is ONE evaluation — selecting it targets exactly one `evaluation_id` and its stored `research_id`; the completed recall appends a recall event, it never rewrites history.
2. **User selects** the evaluation to recall (number or evaluation_id); the plan-id is used only if that plan has exactly ONE evaluation.
3. **Load questions**: read the selected record at `.context/comprehension/<evaluation-id>.md` if it exists (`src=stored`; the selection pins one specific `research_id`); otherwise reconstruct from the plan's Goal/Scope section in `plan/complete/<plan-id>.md` (`src=reconstructed`), inferring questions that map to the plan's stated acceptance criteria.
4. **Show ALL questions** (with `- ?` prefix), one per line. No code, no diffs, no explanations yet.
5. **User answers from memory** (no tooling, no file access during this step).
6. **Code inspection** (v0.3.1 token-aware comprehension): if needed, show the relevant diff with `maxDiffLines=300` and correlated symbols capped at `maxRelatedSymbols=3` — diff lines ONLY, NEVER full files, NEVER repo-wide scans.
7. **Evaluation** delegated to `comprehension-coach` using the v0.4.0 DCI rubric with the identical whitelist input (goal, changed file list, focused diff, minimal surrounding symbols). The coach's rubric score is the DCI verdict.
8. **Retry/skip** (v0.3.0 verbatim): maximum 1 retry; `skip comprehension` is always available; no reveal of expected answers during retry.
9. **Outcome**: append dci1-format row to `.context/comprehension-log.md` (legacy fallback only without a session id; for a record whose `session:` names another session, to that originating session's shard) AND full-overwrite `.context/progress.md` (snapshot of the CURRENT state — pointer removal on completion, never a per-task history line); the immediate baseline (dci_immediate, user_confidence_immediate, outcome_immediate) is immutable — never rewritten; a new recall event is a NEW line — no in-place rewrite. Format:

```
<date> | plan=<NNNN> | type=dci1 | src=stored|reconstructed | retry=<0|1> | user_conf=<1-5> | evaluator_conf=<1-5> | DCI=<score>/<available_score> | outcome=PASS|FAIL|RETRY|SKIPPED | session=<session-id>
```

- `session=<session-id>` is the trailing field (`session=none` without a session id).
- `outcome=SKIPPED` row format: `user_conf=n/a | evaluator_conf=n/a | DCI=skipped | outcome=SKIPPED | session=<session-id>` (no numeric confidence fields).
- Same header-once rule as the telemetry writer; same append-only discipline.
- The log file `.context/comprehension-log.md` is the per-session sink for dci1 rows: each shard's own log holds its rows, and recall rows target the originating session's shard.

**Whitelist of sources**: ONLY the plan document in `plan/complete/` and the selected record in `.context/comprehension/<evaluation-id>.md` may be consulted during /recall. NO repo-wide scans, NO scanning of other plans, NO ad-hoc file reads beyond the selected plan's document.

**Isolation**: Manual invocation only. Nothing in this profile may trigger `/recall` automatically. `.context/comprehension-log.md` is read exclusively during `/recall` invocation, never at session start, never during bootstrap.