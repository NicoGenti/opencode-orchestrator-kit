---
name: workflow-intake
description: >-
  Intake playbook for ambiguous requests and workflow.mode decisions:
  adaptive grilling rounds for ambiguous requests (design tree, one question
  round at a time, NONE/LIGHT/DEEP depth), restatement and explicit
  confirmation, the categorical NONE/LIGHT/DEEP triage (NONE = the existing
  small-task condition), workflow.mode (auto|full|lite) behavior, and the
  opt-in append-only TriageEventV1 sink.
  Load only when a request is ambiguous or a routing-mode decision is needed —
  a clear request under auto routes exactly as today, with no skill load.
---

# Workflow Intake

The orchestrator loads this skill ONLY when a request is ambiguous or a `workflow.mode` decision is needed — never for a clear request under `auto`, which routes exactly as today with no skill load and no announce line. `agents/orchestrator.md` keeps a one-line pointer; this skill owns the restatement protocol, the triage criteria, the mode config and the telemetry tuple. `orchestrator-quick` never loads it: an ambiguous request is handed back to `orchestrator`.

## Restatement trigger

Restate the request as an explicit spec ONLY when at least one of these is missing:

- **goal** — the outcome the user wants;
- **scope** — what is in and out of bounds;
- **affected files** — the paths or modules the change touches;
- **constraints** — safety, compatibility, or acceptance conditions.

**"Missing" means not stated AND not inferable** from the request, `.context/` session memory, `.opencode/PROJECT-PROFILE.md`, or the repository — an inferred value counts as supplied. Restate only for a material ambiguity that would change routing; anything else routes unchanged.

## Restatement protocol

1. Restate the request in ONE short paragraph as an explicit spec — goal, scope, affected files, constraints, and acceptance criteria when known. Never add requirements the user did not state.
2. Show the restatement to the user and wait for explicit confirmation BEFORE any `subagent` call.
3. Never rewrite silently: no confirmation, no delegation. A correction is restated once and re-confirmed before routing.
4. The restated spec itself is not persisted; the session shard's `progress.md` keeps task state only.

## Grilling protocol

When the ambiguous-request trigger fires, interview the user in adaptive grilling rounds BEFORE the restatement below — only for an ambiguous request, never for a clear request under `auto`. Grilling maps the request as a **design tree**: every decision branches into the decisions that hang off it, and the tree is worked in rounds.

**Frontier.** The **frontier** is every decision whose prerequisites are already settled: the questions you can ask now without guessing at answers you have not heard yet. The whole frontier is asked in one round; wait for the user's answers, then recompute the frontier — settled answers push it outward and unblock questions that depended on them. A question whose answer depends on another question still open in this round belongs to a later round. Finding facts is your job (dispatch a `subagent` to look them up); the decisions are the user's — put each to them and wait.

**One question call per round.** When the `question` tool is available, ask the round through it: make **exactly ONE `question` call per round**, with every frontier question as a separate entry in `questions[]`, in order. Wait for all answers to come back before recomputing the frontier and asking the next round, and do not act in between; never print the same questions as a text list — that duplicates the round. Each entry carries:

- `header` — a short numbered title (e.g. `Q1 · Scope`, max 30 chars);
- `question` — the full question text in the user's language, including the context and the trade-offs of the choices;
- `options` — 2–4 concrete choices drawn from the request, `label` concise (1–5 words), explanation and trade-offs in `description`;
- the recommended answer FIRST, its label suffixed `(Recommended)`, rationale in that option's `description` (a yes/no decision offers `Yes (Recommended)` / `No` unless the recommendation is No);
- `multiple: true` ONLY when several answers can validly combine; otherwise leave it single-choice.

Do not add your own free-form/other option — the tool always offers "Type your own answer". **Fallback:** if the `question` tool is unavailable, errors, or the client has no interactive form, fall back to plain text for that round — the same numbered questions with their options and the recommended answer marked — instead of stalling.

**Adaptive depth.** A provisional categorical triage of the request — the same categorical signals as below, never a numeric score — selects the depth before the restatement:

| Depth | Grilling |
| --- | --- |
| `NONE` | no grilling — go straight to the restatement. |
| `LIGHT` | one round (`grilling.lightRounds`, default `1`). |
| `DEEP` | rounds until the frontier is empty, capped at `grilling.deepMaxRounds` (default `4`); at the cap, stop and restate with the remaining assumptions stated. |

**After grilling.** When the frontier is empty or the cap is reached, run the `## Restatement protocol`: restate the spec (stating any remaining assumptions) and wait for explicit confirmation BEFORE any `subagent` call. Settled answers are appended append-only to the session shard's `decisions.md` (`.context/sessions/<session-id>/decisions.md`, whose frontmatter already exists from `agents/profiler.md` Memory Templates); the legacy `.context/decisions.md` is written only without a session id, never with one. The restated spec itself is still not persisted; the `TriageEventV1` row stays unchanged and is written only after the confirmed restatement (`restated-confirmed`).

**Config.** `grilling.enabled` (default `true`) — `false` skips grilling entirely. The keys live in `.opencode/workflow.config.json` beside `workflow.mode` (template `templates/workflow.config.json`) under the same precedence rule as `## workflow.mode`: file value > built-in default, an absent file is the silent default, and an invalid file falls back to its default with the same single warning.

## Categorical complexity triage

Triage maps four categorical signals — at most one file (`≤1 file`), no plan needed, no security sensitivity, no cross-module impact — onto the existing NONE/LIGHT/DEEP vocabulary, with the DEEP band additionally reading the multi-phase/multi-session form of the plan signal. It is categorical — never a numeric score, never a weighted sum. `NONE` is exactly the small-task condition the routers already applied (`≤1 file` **or** `no plan needed`), stated verbatim in `agents/orchestrator.md` so the two homes cannot drift:

| Class | Condition (categorical) | Path |
| --- | --- | --- |
| **NONE** | the request touches at most one file **or** needs no plan | Quick path: tell the user to switch to `orchestrator-quick` (`/quick`) — its own hand-back rules return security or plan work to `orchestrator`; under `workflow.mode: lite` the orchestrator MAY run the slim single-delegation cycle instead, announced. |
| **DEEP** | not NONE, and any of `security sensitivity`, `cross-module impact`, `multi-phase/multi-session scope` (a plan card is warranted) | Standard flow WITH a plan card: `planner` authors the body, `plan-writer` owns the board, then review and comprehension gate. |
| **LIGHT** | not NONE and not DEEP — bounded multi-file, single-concern, single-module work beyond the shortcut, with no security sensitivity and no cross-module impact | Standard flow with direct delegation(s) under a 9-section spec, WITHOUT a plan card. |

The NONE test runs first: it is today's shortcut, preserved verbatim, so a one-file security request still goes to `orchestrator-quick` and comes back to `orchestrator` — no special case. After NONE, DEEP takes precedence over LIGHT, and every request lands in exactly one class: NONE is the shortcut, DEEP is the plan-card band, LIGHT is the bounded band between them. At close, the existing comprehension classification still decides the gate — this triage selects the path and never replaces that classification.

## workflow.mode

Config: `.opencode/workflow.config.json`, copied from `templates/workflow.config.json` (no installer seeding step), key `workflow.mode`. Precedence: file value > built-in default. An absent file means the documented default (`auto`, telemetry off) and NO warning; a present-but-empty or invalid file falls back to that same default with exactly ONE warning line and never a hard failure.

| Mode | Behavior |
| --- | --- |
| `auto` (default) | The triage above decides for ambiguous requests and mode decisions. For a clear request under `auto` this table is never consulted: routing is exactly today's, with no skill load (see header). |
| `full` | Always the standard flow (plan board, review, comprehension gate); triage is still computed and announced but never lowers the path. |
| `lite` | The slim path is permitted by an explicit decision, announced in one line — never silently. Security-sensitive or plan-requiring work still escalates to the full flow. |

## Triage telemetry — TriageEventV1 (opt-in, append-only)

Telemetry is OFF by default: `triageTelemetry.enabled` must be `true` in the same config file. While it is `false` the gate behaves identically and nothing is written — zero overhead.

When enabled, every completed triage appends EXACTLY ONE JSON object as one line to `.context/triage-dataset.jsonl` (legacy fallback only without a session id; otherwise the session shard):

```
{"event":"triage","schema_version":1,"date":"YYYY-MM-DD","class":"NONE|LIGHT|DEEP","mode":"auto|full|lite","restatement":"none|restated-confirmed","signals":{"files":"one|many","plan":"no|yes","security":"no|yes","cross_module":"no|yes"},"session_id":"<session-id>"}
```

Field contract:

- `event` — fixed `"triage"`; `schema_version` — integer `1`, the TriageEventV1 contract version.
- `date` — ISO 8601 date of the triage.
- `class` — the triage class actually used; `mode` — the `workflow.mode` in force.
- `restatement` — `none` when the request was clear, `restated-confirmed` when it was restated and the user confirmed before routing. An unconfirmed request is never triaged, so no such row exists.
- `signals` — the four categorical inputs that produced the class.
- `session_id` — the triage session's id (`"none"` without a session id, which also writes the legacy path). `schema_version` stays `1`: the field is retro-compatible, and older rows without it remain valid history.

Path resolution: the memory and telemetry files named here (`progress.md`, `decisions.md`, `issues.md`, `comprehension-log.md`, `research-dataset.jsonl`, `triage-dataset.jsonl`) live in the session shard `.context/sessions/<session-id>/`; the legacy `.context/` copies are read as history and written only without a session id (docs/CONFIGURATION.md#session-memory-isolation).

**Privacy invariant** (verbatim):

> No source code and no personal answers are ever written to the dataset.

**What never enters the dataset**: restatement text, user answers, source excerpts, file diffs, file paths or symbol names. Only the categorical fields above are written; one row is a routing metric, not a transcript.

**Sink rules** — append-only and write-only:

- Append only: never overwrite, edit, delete, backfill or reorder rows; the first write creates the file.
- Never read at bootstrap: not by `/start-session`, not by any session-memory load, not by the orchestrator while triaging.
- The write surface allow-lists the sink and defines no edit rule for it. In the V1 frontmatter that is one `permission.write` entry, mirroring `.context/research-dataset.jsonl` (legacy fallback only without a session id) exactly; under the V2 plugin `write` folds into the `edit` action (`plugin/src/permissions.ts`), so append-only is enforced by the hard-boundary rule above, not by the permission layer.
- Opt-in and reversible: setting `triageTelemetry.enabled` to `false` stops the writes immediately and changes nothing else about the gate.
