# Configuration — Model profiles & tier tokens (Phase 1)

This page documents how the kit selects which provider/model to use for each
agent, and how to edit, validate, and migrate model profiles without touching
agent definitions.

> **Audience:** developers using `install.sh` to install the kit, and anyone
> editing `.opencode/models.config.json` or `templates/models.config.json` to
> point the kit at their own provider accounts. This file is the canonical home
> for tier and comprehension configuration; documentation ownership and the
> prompt-length budget live in
> [`CONTRIBUTING.md`](../CONTRIBUTING.md#documentation-ownership-and-cross-links).

## Why model tiers?

Agent definitions in `agents/*.md` and `extras/*.md` reference **logical
tiers** (e.g. `model: {{TIER_REASONING}}`) rather than concrete provider
strings like `opencode-go/gpt-5.6-luna`. The mapping from tier to concrete
model ID lives in a single user-local JSON file, so the same agent roster
can be re-pointed at different providers (cloud, local, hybrid, etc.)
without editing any agent file.

## Model tiers for the V2 plugin

The V2 plugin resolves tiers at runtime from bundled presets or an explicit
`options.models` map. The installer's editable `.opencode/models.config.json`
is not a plugin option. Supply all five tiers directly in `opencode.json` or
`opencode.jsonc`:

```jsonc
{
  "plugins": [
    {
      "package": "opencode-orchestrator-kit",
      "options": {
        "models": {
          "TIER_ROUTER": "provider/router-model",
          "TIER_REASONING": "provider/reasoning-model",
          "TIER_CODE": "provider/code-model",
          "TIER_FAST": "provider/fast-model",
          "TIER_REVIEW": "provider/review-model"
        }
      }
    }
  ]
}
```

The example IDs are illustrative: replace each with an available
`<provider>/<model>` ID from your own configuration. The map requires all five
keys and has no fallback for omitted tiers. When both `models` and `preset` are
provided, `models` takes precedence. A `models` key that is present but
`undefined` is treated as absent, so the preset fallback applies. Invalid
mappings prevent the plugin from registering its agents, commands, skills, or
tools. The preset fallback rules below apply only when `models` is absent.

### Value format

Every value in the `options.models` map is a model reference:

- Format: `provider/model[#variant]`.
- The first `/` splits the provider ID from the model ID. The remainder — which
  may itself contain nested `/` — is the model ID, so `provider/model/sub` is
  accepted (consistent with the runtime parser).
- An optional `#variant` suffix selects a variant (`provider/model#thinking`).
- Empty segments are rejected: `provider//model`, `provider/model/`,
  `provider/#variant`, and a trailing empty `#variant` all fail validation.
- Unknown keys in the map are silently ignored: only the five canonical tier
  keys are read, and all five must be present with a valid value.
- `{{TIER_*}}` tokens and the reserved `placeholder/` prefix are rejected — a
  tier value must be a concrete provider/model reference.
- This shape rule applies only to the `options.models` map. Literal model
  values in agent frontmatter bypass it and go straight to the runtime parser.
- `models: undefined` is treated as absent and falls back to the bundled preset,
  while `null`, non-objects, arrays, and partial maps are hard errors that stop
  registration.
- When both `preset` and `models` are set, `models` wins, the preset name is
  not validated, and the plugin warns that the preset is being ignored.

## Tier roles

The canonical five-tier list, in canonical order, is:

| Tier token        | Role                                                                                     | Default agent                              | Required? |
| ----------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------ | --------- |
| `TIER_ROUTER`     | Routing agent — coordinates subagents and reads session memory.                          | `orchestrator`                             | Optional¹ |
| `TIER_REASONING`  | Deep reasoning, architecture advice, security review, plan synthesis.                    | `oracle`, `security`, `planner`            | Required  |
| `TIER_CODE`       | Implementation, test writing, code authoring.                                            | `developer-fixer`, `test-engineer`         | Required  |
| `TIER_FAST`       | Lightweight utility / high-throughput work.                                              | `profiler`, `explorer`, `librarian`, `build-helper`, `npm-helper`, `deploy-helper`, `pc-doctor`, `writer` | Required  |
| `TIER_REVIEW`     | General correctness / quality review.                                                     | `code-reviewer`                            | Optional¹ |

¹ Optional in presets: these tiers fall back to a required tier through a fixed
one-hop chain when omitted. See [Fallback behavior](#fallback-behavior). The
direct plugin `options.models` map requires all five tiers.

The original three required tiers (`TIER_REASONING`, `TIER_CODE`,
`TIER_FAST`) remain required for backward compatibility. Anything that
resolved before Phase 1 keeps resolving; the two new tokens add
fine-grained routing without breaking legacy presets.

## Fallback behavior

When a preset omits `TIER_ROUTER` or `TIER_REVIEW`, the resolver substitutes
exactly once:

```
TIER_ROUTER  ->  TIER_REASONING
TIER_REVIEW  ->  TIER_CODE
```

The chain is one hop only — there are no chained fallbacks. If the
corresponding required tier is also missing, the preset is invalid and
the validator fails.

**Backward compatibility:** a legacy three-key preset that declares only
`TIER_REASONING`, `TIER_CODE`, and `TIER_FAST` keeps working unchanged —
`orchestrator` resolves to the reasoning model and `code-reviewer` to the code
model. Declaring all five tiers explicitly takes precedence over fallback, which
is how you give `code-reviewer` a stronger or cheaper model than
`developer-fixer`.

## Profile selection

Three profiles ship with the kit in `templates/models.config.json`:

| Profile     | Status at install | Use when                                                  |
| ----------- | ---------------- | --------------------------------------------------------- |
| `default`   | Ready to use     | You want the kit's known-good OpenCode Go + Ollama Cloud mix out of the box. |
| freellmapi | Ready to use (local app) | You want the kit on the FreeLLMAPI app installed on your PC |
| `generic`   | Editable         | You want to point the kit at your own providers; the values are `placeholder/*` sentinels and the validator rejects them until you edit them. |

The profile name is the value of `default_preset` in
`models.config.json`. To switch profiles, edit the file or pass
`--preset <name>` to `scripts/apply-model-preset.py`.

`install.sh` seeds the user-local `.opencode/models.config.json` from
`templates/models.config.json` on a clean install. Subsequent installs
leave the existing file alone.

## Editing `.opencode/models.config.json`

The file format is JSON. Each preset declares a `models` object whose keys
are tier tokens and whose values are concrete provider/model IDs
(`<provider>/<model>` — same shape OpenCode consumes natively).

```json
{
  "default_preset": "default",
  "presets": {
    "default": {
      "label": "OpenCode Go + Ollama Cloud (known-good)",
      "models": {
        "TIER_ROUTER": "opencode-go/gpt-5.6-luna",
        "TIER_REASONING": "opencode-go/kimi-k3",
        "TIER_CODE": "opencode-go/minimax-m3",
        "TIER_REVIEW": "opencode-go/minimax-m3",
        "TIER_FAST": "ollama/deepseek-v4-flash:cloud"
      }
    }
  }
}
```

To start from the editable generic profile:

```bash
cp templates/models.config.json .opencode/models.config.json
# then edit .opencode/models.config.json to replace every "placeholder/*" value
# with your real provider/model IDs.
```

## Placeholder policy

`placeholder/*` is a reserved sentinel. Any tier whose resolved value
starts with `placeholder/` is treated as not-yet-edited:

- `scripts/validate-models.sh` exits non-zero while a placeholder is
  present and prints the offending tier names.
- `scripts/apply-model-preset.py` refuses to apply a preset with
  unresolved placeholders (the install would otherwise write `model:
  placeholder/...` into every agent frontmatter, which OpenCode would
  reject at runtime).
- The committed `templates/models.config.json` ships one fully-resolved
  profile (`default`) and one intentionally-unresolved profile
  (`generic`) so the user always has both a working starting point and a
  clean editing template.

To resolve a placeholder, replace `placeholder/<sentinel>` with your
real `<provider>/<model>` string, save, and re-run the validator.

## Validating a profile

`scripts/validate-models.sh` is the single source of truth for "is this
profile safe to install?". It catches three classes of failure:

1. **Missing required tiers** — exits non-zero and lists the missing
   tier names (`TIER_REASONING`, `TIER_CODE`, `TIER_FAST`).
2. **Unresolved placeholders** — exits non-zero and lists the offending
   `tier=placeholder/...` pairs.
3. **Unresolved `{{TIER_*}}` literals in agent frontmatter** — scans
   `agents/*.md` and `extras/*.md` for tokens the active preset cannot
   resolve (e.g. a stale `{{TIER_FALLBACK}}` left behind by an old
   migration).

Usage:

```bash
# Default preset from the default config:
bash scripts/validate-models.sh

# Specific preset:
bash scripts/validate-models.sh --preset default

# Specific config file (e.g. templates/ before copying):
bash scripts/validate-models.sh --config templates/models.config.json --preset generic

# Skip the agent-file scan (useful when validating the template before
# any agent file references it):
bash scripts/validate-models.sh --config templates/models.config.json --preset generic --skip-agents
```

Exit codes:

| Code | Meaning                                                           |
| ---- | ----------------------------------------------------------------- |
| `0`  | All checks passed.                                                |
| `1`  | One or more checks failed; diagnostic lines printed above.        |

## Installer integration

`install.sh` calls `scripts/validate-models.sh` automatically:

- If `.opencode/models.config.json` does not exist at the target, it is
  seeded from `templates/models.config.json`.
- The validator runs against the seeded file. On failure, the install
  aborts before any other file is written to the target directory.
- Pass `--skip-validation` to bypass the check (not recommended).

After copying, `install.sh` runs `scripts/apply-model-preset.py` against the
target's `models.config.json` and `agents/` to rewrite every `{{TIER_*}}` model
line to the active preset's concrete ID. `--with-extras` copies `pc-doctor.md`
and `writer.md` into `agents/` first (OpenCode does not load an `extras/`
directory), so those files are resolved with the rest of the roster. A leftover
`extras/` directory from an older install is not loaded; when `--with-extras`
is set, the installer still resolves tokens there and says so. This step is
required: OpenCode rejects literal tier tokens at startup
(`Configuration is invalid ... Expected string | undefined, got {...} model`).

This closes the installation-time leakage gap: a profile with unresolved
placeholders or unknown preset names is no longer silently installed.

## Applying a profile to agent files

`scripts/apply-model-preset.py` rewrites the `model:` line in every
agent frontmatter, replacing each `{{TIER_*}}` token with its concrete
model ID from the active preset.

```bash
# Dry-run:
python3 scripts/apply-model-preset.py --preset default --dry-run

# Apply for real:
python3 scripts/apply-model-preset.py --preset default

# Restore tokens (reverse map, deterministic canonical-order tie-break):
python3 scripts/apply-model-preset.py --restore
```

`--restore` is deterministic: when the same concrete model ID maps to
multiple tiers across presets (rare, but possible if you added a
shortcut), the first tier encountered in canonical TOKENS order wins,
and a stderr warning lists every ambiguous mapping. This avoids silent
non-determinism when round-tripping.

## Migration from hardcoded models

If your agent files still have hardcoded `model: opencode-go/...` or
`model: ollama/...:cloud` values from before Phase 1, run the
one-shot migration script:

```bash
bash scripts/migrate-agents-to-tokens.sh
```

It is idempotent and rewrites each agent's `model:` line to the
canonical tier token. The mapping table mirrors the [Tier roles](#tier-roles)
table above. After migration, validate and apply:

```bash
bash scripts/validate-models.sh
python3 scripts/apply-model-preset.py --preset default
```

## Where the file lives

| Path                              | Tracked? | Purpose                                            |
| --------------------------------- | -------- | -------------------------------------------------- |
| `templates/models.config.json`    | Yes      | Committed template with `default` + `generic` profiles. Source of truth for shipped profiles. |
| `.opencode/models.config.json`    | No (gitignored) | Per-machine user copy edited by the user. `install.sh` seeds it on first install and leaves it alone afterwards. |
| `scripts/validate-models.sh`      | Yes      | Validator; refuses to install profiles with missing required tiers, unresolved placeholders, or unresolvable agent tokens. |

This split — committed template, gitignored user copy — is the same
pattern the kit uses for `.opencode/context/` and `.opencode/PROJECT-PROFILE.md`.

## Comprehension configuration

Comprehension gate limits are read from a user-local config file,
`.opencode/comprehension.config.json`. `install.sh` seeds it on first install from
`templates/comprehension.config.json` (leave-if-exists) and leaves it alone afterwards;
without the installer, copy it manually (see below).

### Schema

```json
{
  "comprehension": {
    "enabled": true,
    "mode": "adaptive",
    "light": { "questions": 2, "modelTier": "TIER_FAST" },
    "deep": { "questions": 4, "modelTier": "TIER_FAST", "escalationTier": "TIER_REVIEW" },
    "context": { "maxDiffLines": 300, "unifiedContextLines": 3, "maxRelatedSymbols": 3 },
    "evaluation": { "maxRetries": 1, "escalateOnAmbiguity": true }
  }
}
```

`mode` is `"adaptive"` — the only supported value. The gate derives its limits from the announced classification: the `light.*` bucket governs a LIGHT gate and the `deep.*` bucket governs a DEEP gate (a NONE classification runs no gate), so question counts and model tiers scale with the classification bucket.

### Default limits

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

### Precedence

File value > built-in defaults. An absent file is the documented default: silent, zero warnings. A present-but-empty or invalid file falls back to the built-in defaults above with exactly one warning (never a hard failure). Invalid individual values (e.g. negative `questions`, unknown keys) are treated as invalid → that entry falls back to its default with a one-line warning.

> **Warning**: malformed config never causes a hard failure — the orchestrator always falls back to safe defaults and logs a warning.

### Manual copy (without the installer)

`install.sh` seeds `.opencode/comprehension.config.json` automatically. When you are
running the kit without the installer, create the config yourself:

```bash
cp templates/comprehension.config.json .opencode/comprehension.config.json
# then edit .opencode/comprehension.config.json to taste
```

### Slicing and escalation

Both slicing behaviour and escalation routing are configured through the same config limits:

- `context.maxDiffLines` (default 300) — triggers context slicing when the estimated change exceeds this threshold.
- `context.unifiedContextLines` (default 3) — lines of context around each changed symbol.
- `context.maxRelatedSymbols` (default 3) — maximum related symbols included in the slice.
- `deep.escalationTier` (default `TIER_REVIEW`) — tier used for the escalation agent, resolved through the tier→roster mapping.
- `recall.enabled` (default `true`) — enables the manual `/recall` command (per-evaluation comprehension records + delayed DCI₁ evaluation).
- `recall.automatic` (default `false`, hard limit) — automatic recall is a non-goal: no scheduler, no trigger; `/recall` runs only on explicit user invocation.
- `research.enabled` (default `false`) — enables the opt-in research mode (behavioral A/B crossover slots: slot A runs without the comprehension gate, slot B with it; Cognitive Overhead Ratio metrics) for a session. Explicit activation only: `/research-mode on` (with confirmation) or this flag. When off, the research dataset (`.context/research-dataset.jsonl`) is never read and never written — zero overhead. Full tuple contract: `command/research-mode.md`.

### Lesson recall

The `recall.enabled` and `recall.automatic` keys above describe the manual `/recall` command only; the lesson-recall step below is a distinct, prompt-level mechanism that adds no configuration key — there is nothing to enable, tune or disable in this file.

At scoping time, before any plan card exists and before `planner` is dispatched, the orchestrator consults past lessons with no manual command. The read is grep only, and only the first frontmatter block of a plan is ever parsed, over five approved sources: the legacy `.context/decisions.md`, `.context/issues.md`, the session shards' `decisions.md`/`issues.md` under `.context/sessions/*/`, `.context/DESIGN-RULES.md` and the frontmatter of the plans under `plan/complete/`; shards are read newest `started` first and grep stops at the caps. Caps: at most 3 completed plans, the whole slice at 2k tokens, and ~30 lines per plan — frontmatter, Goal, Scope and the lesson outcome; the caps are global across legacy and shard sources. A no-match read costs the grep alone: no extra read, no fallback source, no retry.

The orchestrator then writes a pointer line to the session shard's `progress.md` naming the sources and their dates — the latest dated decision supersedes older ones, and the latest dated entry wins across legacy and shard sources, so the slice never concatenates contradictory lessons — and hands the slice to `planner` under Inputs Available, which never re-runs the recall.

Isolation: the step never reads `.context/comprehension-log.md`, `.context/research-dataset.jsonl`, `.context/triage-dataset.jsonl` or `.context/comprehension/**`; it never triggers `/recall`; and it never runs inside a task lifecycle — scoping and pre-planning only.

### Session memory isolation

Each session owns a shard directory, `.context/sessions/<session-id>/`, holding its own `progress.md`, `decisions.md` and `issues.md`. The session id is `OPENCODE_SESSION_ID`, or else the `execute` sandbox's `sessionID`, taken verbatim; an empty value, or one containing `/`, `\`, `..`, whitespace, `#`, `:` or `.`, means no id.

All three files carry frontmatter `plan: <card id|none>` and `started: YYYY-MM-DD` (extra keys are tolerated; `plan` is refreshed in `progress.md` when the session switches plan). The shard is created at first write with the body of the Memory Templates in [`agents/profiler.md`](../agents/profiler.md) under that frontmatter.

A session writes only its own shard; the legacy `.context/progress.md`, `.context/decisions.md` and `.context/issues.md` are read-only history, read alongside the shard. Without a usable session id the session falls back to writing the legacy path, exactly as before. Telemetry sinks are per-session too (see the telemetry sections).

A plan is also claimed across sessions on its card: the optional `memory` key carries the session id holding the plan while it is `in-progress`. The orchestrator acquires it through `plan-writer` (`claim --memory <session-id>`) at plan start, in the same turn as the plan-approval dispatch, and releases it on the `in-progress` → `qa` dispatch and at session close (`claim --memory <holder> --release`); each `claim` needs its own approved Mutation Summary. Acquiring when `memory` is absent or already equals the id is idempotent; a card held by another session refuses the acquire with `memory-claimed` (exit 1, file untouched) and denies the plan-scoped dispatch cross-session — report the holder, never dispatch. The claim is advisory: the acquire re-reads the card right after its write, so a lost race surfaces as `memory-claimed` with the on-disk holder, but a residual race window remains — no lock primitive is used and strict exclusivity is not guaranteed. A card outside `in-progress` never holds `memory`. Without a usable session id the session never claims. A stale claim (its holder session is gone) is released only by a user-approved dispatch that passes the holder id read from the card.

Closed shards are rotated by the `profiler`: a shard is closed when its `plan` names a card under `plan/complete/` carrying `outcome` and its `started` date is more than 30 days old. The orchestrator's bootstrap check delegates to `profiler` when a shard is due. Rotation moves the shard directory verbatim to `.context/archive/sessions/<session-id>/` (a move, never a delete or rewrite); an open shard, the dispatching session's shard, or a shard whose archive target already exists is skipped and reported. The rotation check scans only shards whose `started` is older than 30 days (name/date pre-filter) before reading the linked card.

### Telemetry log

Every gated evaluation appends exactly one line to `.context/comprehension-log.md` (append-only; created on first write with a single header comment). The log is telemetry, not session memory: `/start-session` never loads it, and the write happens only after the verdict is final. Per-session: with a session id the sink is the shard file `.context/sessions/<session-id>/comprehension-log.md`, each row carries the trailing `session=<session-id>` field (`session=none` without an id), and the legacy `.context/comprehension-log.md` is written only in the no-id fallback.

The file is untracked by design: `.gitignore` excludes the three telemetry sinks (`.context/comprehension-log.md`, `.context/research-dataset.jsonl` and `.context/triage-dataset.jsonl`), while the three memory files and the plan board are versioned — a fresh clone carries them; never add an exception for the comprehension log. Lines carry metrics only (timestamp, mode, DCI, distinct `user_confidence` and `evaluator_confidence` since v0.6.1 — the old overloaded single `conf` field is retired — the calibration `user_conf` on the immediate DCI₀ reading since v0.6.2, and outcome `PASS|FAIL|NEEDS_REVIEW|RETRY|SKIPPED`, where legacy `FAIL` remains a valid deprecated value — append-only history is never rewritten); user answers, questions, diffs, and paths are never logged. Since v0.6.2 both metric sinks (this log and `.context/research-dataset.jsonl`) sit behind a hard boundary: append-only rows, reads lifecycle-scoped (log: `/recall` only; dataset: active research only), never at bootstrap. Each research tuple carries the trailing `"session_id":"<session-id>"` field (`"none"` in the no-id fallback), matching the per-session sink; the reader accepts a v1 row without that field (legacy rows), while the writer always emits it. Since v0.6.1 the full operational protocol (configuration precedence, Slicer pipeline, row formats, retention records, /recall flow) lives in the `comprehension-workflow` skill, loaded on demand.

Since v0.5.0, `/recall` appends delayed-evaluation rows of type `dci1` to the same per-session log, using the same append-only and metrics-only rules: each session shard's log holds its own rows, and the record's `session:` field names the originating shard where the dci1 row (and the recall event) is written, so the per-file correlation invariant is evaluated on the origin file; without a session id the legacy log is used. The asked knowledge questions live in the per-evaluation records at `.context/comprehension/<evaluation-id>.md` (the record name carries the evaluation's `evaluation_id`, format `ev-YYYYMMDD-HHMMSS-<32hex>`; each record archives the task's `research_id`, format `res-YYYYMMDD-HHMMSS-<32hex>`, as the correlation id and the writing session's `session:` id; append-safe per evaluation since v0.6.6 — re-evaluations never overwrite earlier records), never in the log itself.

### `enabled: false` re-enables v0.2.2 behaviour

Setting `enabled: false` short-circuits the entire comprehension gate. The orchestrator proceeds straight to close and records `comprehension=DISABLED` in the progress notes — effectively restoring the v0.2.2 behaviour without downgrading.

## Workflow intake configuration

The intake gate is configured in a user-local file, `.opencode/workflow.config.json`,
copied from `templates/workflow.config.json` (see _Manual copy_ below). Unlike
`.opencode/comprehension.config.json` there is no installer seeding step, but this
file has a runtime loader: `plugin/src/workflow-config.ts` reads it once at plugin
setup from the project root (`process.cwd()`), validates every key, and surfaces
the resolved values on the `orchestrator` agent's system prompt as the
deterministic `## Runtime workflow config` block
(`workflow.mode=auto; triageTelemetry.enabled=false; grilling.enabled=true;
grilling.lightRounds=1; grilling.deepMaxRounds=4.`). The first existing candidate
wins even when invalid; an absent file is silent; a present but empty or invalid
file yields the defaults and prints exactly ONE warning line with the
`[opencode-orchestrator-kit]` prefix, and the loader never throws. The loader
validates and surfaces only — it enforces nothing — so the orchestrator still
reads this file at prompt level while applying the intake protocol, and the
fallback lives in the prompt and the `workflow-intake` skill.
The skill is loaded only for an
ambiguous request (goal, scope, affected files, or constraints neither stated nor
inferable from the request, session memory, project profile, or repository) or a
`workflow.mode` decision; a clear request under `auto` routes exactly as today,
with no skill load and no announce line. Both `workflow.mode` and the
NONE/LIGHT/DEEP triage are a prompt-level protocol, not runtime enforcement: no
code path rejects an off-protocol route, so conformance is carried by the
prompts, the test suite, and review.

### Schema

```json
{
  "workflow": {
    "mode": "auto"
  },
  "triageTelemetry": {
    "enabled": false
  },
  "grilling": {
    "enabled": true,
    "lightRounds": 1,
    "deepMaxRounds": 4
  }
}
```

### Mode

`workflow.mode` selects how binding the triage is:

| Value | Behavior |
| --- | --- |
| `auto` (default) | The categorical triage decides the path, and for a clear request it resolves to today's routing — the same small-task shortcut and standard flow, with zero added round-trips and no skill load. |
| `full` | Always the standard flow — plan board, review, comprehension gate. Triage is still computed and announced, but never lowers the path. |
| `lite` | The slim single-delegation path is permitted by an explicit, announced decision — never silently. Security-sensitive or plan-requiring work still escalates to the full flow. |

### Categorical triage

Triage uses four categorical signals — at most one file (`≤1 file`), no plan needed, no security sensitivity, no cross-module impact — and maps them onto the existing NONE/LIGHT/DEEP vocabulary, with the DEEP band additionally reading the multi-phase/multi-session form of the plan signal. `NONE` is anchored to the small-task shortcut the routers already applied, so a clear request keeps today's path:

| Class | Condition | Path |
| --- | --- | --- |
| **NONE** | the request touches at most one file **or** needs no plan | quick path (`orchestrator-quick`, whose own hand-back rules return security or plan work to `orchestrator`; under `lite` the slim cycle instead) |
| **DEEP** | not NONE, and any of: security sensitivity, cross-module impact, multi-phase/multi-session scope (a plan card is warranted) | standard flow WITH a plan card: `planner` authors the body, `plan-writer` owns the board, then review and comprehension gate |
| **LIGHT** | not NONE and not DEEP — bounded multi-file, single-concern, single-module work beyond the shortcut, with no security sensitivity and no cross-module impact | standard flow with direct delegation(s) under a 9-section spec, WITHOUT a plan card |

The NONE test runs first: it is today's shortcut, preserved verbatim, so a one-file security request still lands on `orchestrator-quick` and comes back to `orchestrator`. After NONE, DEEP takes precedence over LIGHT, and every request lands in exactly one class: NONE is the shortcut, DEEP is the plan-card band, LIGHT is the bounded band between them. There is **no numeric complexity score** anywhere in the gate — signals and output are categorical only. At close, the comprehension classification still governs the gate: triage selects the path and never replaces it.

### Grilling

For an ambiguous request, the skill runs adaptive grilling rounds BEFORE the restatement and its explicit confirmation: the request is mapped as a design tree worked in rounds, and each round asks the current frontier — every decision whose prerequisites are already settled — through exactly ONE `question` call carrying all frontier questions in `questions[]`. Each entry has a short numbered `header` (≤ 30 chars), `options` with 2–4 concrete choices, and the recommended answer first with its label suffixed `(Recommended)`; `multiple: true` only when several answers can validly combine; when the `question` tool is unavailable the same numbered questions and options fall back to plain text.

A provisional categorical triage selects the depth before the restatement: `NONE` runs no grilling, `LIGHT` runs one round (`grilling.lightRounds`, default `1`), and `DEEP` runs rounds until the frontier is empty, capped at `grilling.deepMaxRounds` (default `4`) — at the cap the spec is restated with the remaining assumptions stated. Grilling never introduces a numeric score. Settled answers are appended append-only to the session shard's `.context/sessions/<session-id>/decisions.md` (legacy fallback only without a session id); the restated spec is still not persisted. `grilling.enabled` (default `true`) — `false` skips grilling; the key lives in `.opencode/workflow.config.json` beside `workflow.mode`, under the same precedence rule as `### Precedence`.

### Triage telemetry

Triage telemetry is opt-in and off by default (`triageTelemetry.enabled` is `false` in the template). When enabled, each completed triage appends exactly one JSON object as one line to `.context/triage-dataset.jsonl`: append-only (no edits, deletes, backfills or reordering) and write-only (never read at bootstrap or session start). Rows carry the categorical class, mode and signals — no request text, no user answers, no source code. The file is untracked by design, like the other telemetry sinks. Per-session: with a session id the sink is the shard file `.context/sessions/<session-id>/triage-dataset.jsonl` and each row carries `"session_id":"<session-id>"` (`"none"` without an id); the legacy `.context/triage-dataset.jsonl` is written only in the no-id fallback. The `TriageEventV1` field contract is canonical in [`skills/workflow-intake/SKILL.md`](../skills/workflow-intake/SKILL.md).

### Precedence

File value > built-in default. The runtime loader (`plugin/src/workflow-config.ts`) reads the first existing `.opencode/workflow.config.json` candidate and validates every key before the orchestrator sees it. An **absent** file is not an error: it means the documented default (`mode: auto`, telemetry off), applied silently with no warning. A **present but empty or invalid** file falls back to `auto` with telemetry off and exactly ONE warning line (printed at setup with the `[opencode-orchestrator-kit]` prefix), never a hard failure; an invalid individual value falls back to its default the same way. On success the resolved values are surfaced to `orchestrator` as the deterministic `## Runtime workflow config` block appended to its system prompt; the loader never throws, and it validates and surfaces only — routing stays a prompt-level protocol. The comprehension config splits the same way — absent → zero warnings, present-invalid → one warning — and has its own runtime loader.

### Manual copy (without the installer)

There is no installer seeding step for this file; copy the template yourself. Plugin users create `.opencode/workflow.config.json` from the schema block above, because `templates/` is not packaged with the plugin:

```bash
cp templates/workflow.config.json .opencode/workflow.config.json
# then edit .opencode/workflow.config.json to taste
```

## Toon encoding (opt-in)

The native `plan_board` tool emits a pretty-printed JSON payload. An optional,
user-local flag switches that single output surface to TOON encoding; JSON stays
the default, and neither `runPlanBoard` nor the V1 `scripts/plan-board.py` CLI
changes. The flag is read per call by `plugin/src/toon-config.ts`.

### Schema

```json
{
  "toon": {
    "enabled": false,
    "surfaces": ["plan_board"]
  }
}
```

`toon.enabled` turns the encoder on. `toon.surfaces` lists the payload surfaces
the flag covers; `plan_board` is the only value the kit implements today, so a
list without it keeps the output in JSON even when `enabled` is `true`.

### Defaults

| Key | Default |
| --- | --- |
| `toon.enabled` | `false` |
| `toon.surfaces` | `["plan_board"]` |

An absent file, or a file with no `toon` section, is the documented default
`{"toon":{"enabled":false,"surfaces":["plan_board"]}}`: the tool emits JSON
byte-for-byte identical to its pre-flag output.

### Precedence

File value > built-in default, the same split as the comprehension config
([above](#comprehension-configuration)): an absent `.opencode/toon.config.json`
applies the default silently with zero warnings, and a present-but-invalid file
— malformed JSON, a non-object document, a non-boolean `enabled`, or a
`surfaces` entry that is not a string — falls back to the defaults above with
exactly ONE warning and never a hard failure. The invalid case is surfaced in
the tool payload as `configWarning`, carrying the loader's descriptive message
(it names the file, never an absolute path); that key is absent for every valid
or absent config, so the default payload shape is unchanged. If the encoder
itself is unavailable at runtime, the tool falls back to JSON and signals it
with `configWarning: "encoder-unavailable"` instead of failing.

### Root anchoring

The tool reads the first **existing** file among two candidates, in this order:
`<root>/.opencode/toon.config.json` when a non-empty `root` argument was given,
then `./.opencode/toon.config.json` (the project root). This keeps the canonical
call — `root: "plan"`, whose board never contains a project config — working,
while an optional board-anchored file still overrides the project one. The first
existing file wins even when invalid; when no candidate exists the defaults
apply silently. The file is read on every call, so an edit applies to the next
invocation without a restart.

There is no template and no installer seeding step for this file: create
`.opencode/toon.config.json` by hand, unlike the comprehension and workflow
configs.

## Deterministic gates (context-budget, evidence-check)

Two deterministic, offline gates ship with the kit. Both are report-only: they read files, classify what they find and print one JSON object — they never modify a repository file, never call an LLM and never touch the network. Run them from the repository root, or point them at another tree with `--root`.

### When each gate runs

- `scripts/context-budget.ts` audits the context a delegation would carry: run it before handing a spec or a file list to `explorer`, `planner`, `developer-fixer`, `code-reviewer`, or any other role.
- `scripts/evidence-check.ts` audits claims: claims mode runs on `planner` output before the `developer-fixer` handoff, and on any security-sensitive claim before `security` review; doc mode scans a markdown document's `path:line` citations.

### Invocation

```bash
# Context budget: a manifest file, or - for stdin
bun scripts/context-budget.ts --manifest budget.json [--root <dir>] [--config <file>]
bun run context-budget --manifest -

# Claim evidence: exactly one of --claims / --doc
bun scripts/evidence-check.ts --claims claims.json [--root <dir>]
bun scripts/evidence-check.ts --doc plan.md [--root <dir>]
bun run evidence-check --claims claims.json
```

Both commands print one JSON object (indent 2) and exit `0` on `verdict: "pass"`, `1` on `verdict: "fail"` and on any usage or IO error. Every CLI path argument is rejected before any filesystem access when it contains a `..` segment. An `evidence` path inside a claims manifest must be repository-relative: a `..` segment or an absolute path (POSIX `/...`, Windows `C:\...`, a drive-relative `C:...`, or a UNC `\\server\share`) is classified `unverified` / `absolute-path` without any read, so no claim can reach a file outside `--root`.

### Context budget

```json
{
  "role": "explorer",
  "mode": "input",
  "spec": "### Phase 1 — ...",
  "files": [{ "path": "src/service.ts", "lines": 820, "extractedLines": 60 }],
  "scope": "diff",
  "output": "optional, read when mode is output"
}
```

`mode` is `"input"` or `"output"`. `lines`, `chars` and `extractedLines` are declared by the manifest author — the gate audits the assembled context, not the disk — and a missing `chars` is approximated as `lines × 40`. The report carries `role`, `verdict`, `input_tokens_estimate`, `output_tokens_estimate`, `file_count`, `oversized_files[{path, lines, reason}]` and `blocking_issues`.

| Blocking issue | Raised when |
| --- | --- |
| `too_many_files` | `files` exceeds the role's `maxFiles`. |
| `exceeds_max_lines` (in `oversized_files`) | One file declares more than `maxFileLines` lines. |
| `extracted_lines_exceeded` | Summed `extractedLines` exceeds `maxExtractedLines`. |
| `phase_count_exceeded` | The spec carries more `### Phase` headings than `maxPhases`. |
| `not_diff_scoped` | A `diffOnly` role receives a manifest whose `scope` is not `"diff"`. |
| `input_tokens_exceeded` / `output_tokens_exceeded` | The estimate exceeds a configured token cap; no cap is set by default. |

Token counts are the documented `ceil(chars / 4)` heuristic and are informational unless a config sets `maxInputTokens` or `maxOutputTokens`.

### Evidence semantics

Every claim is classified by mechanical rules; markers are matched literally, never semantically.

| Status | Note | Meaning | Blocking |
| --- | --- | --- | --- |
| `unverified` | `missing-evidence` | The claim carries no `file:line` evidence. | yes |
| `unverified` | `path-traversal` | The evidence path contains a `..` segment. | yes |
| `unverified` | `absolute-path` | The evidence path is absolute rather than repository-relative, so it would escape `--root`. | yes |
| `unverified` | `file-not-found` | The cited file does not exist. | yes |
| `unverified` | `line-out-of-range` | The cited line is beyond the end of the file. | yes |
| `unverified` | `marker-not-found` | The marker does not appear anywhere in the cited file. | yes |
| `unverified` | `strict-evidence-required` | A `securitySensitive` claim is not verified at the exact cited line. | yes |
| `verified` | `location-only` | No marker was declared and the citation resolves. | no |
| `verified` | `citation-imprecise` | The marker is elsewhere in the cited file; `resolved_evidence` names the first match. | no |
| `contradicted` | `counter-marker-present` | The declared `counterMarker` appears in the cited file. | yes |

Doc mode scans only `path:line` citations outside fenced code blocks and checks that each location resolves (location-only), because prose carries no markers. A `counterMarker` found anywhere in the cited file takes precedence over the marker: the claim is `contradicted` even when the marker is also present on the cited line. The verdict is `fail` when at least one claim blocks, and `blocking_issues` names the follow-up question.

### Config schema and precedence

```json
{
  "gates": {
    "roles": {
      "explorer": { "maxFiles": 8, "maxExtractedLines": 300, "maxFileLines": 400 }
    }
  }
}
```

Precedence is two-tier: `.opencode/gates.config.json` — or the budget gate's explicit `--config <file>` — is merged per role entry over the built-in defaults in `scripts/lib/check-common.ts`. `templates/gates.config.json` is the committed source of those built-ins, not a runtime layer: nothing reads it while a gate runs, and a test pins the built-ins equal to it. A missing user config is the expected default state; a malformed one falls back to the built-ins and adds `config_warning` to the report rather than failing. A role without pinned limits uses the `default` entry, so an unknown role is never a blocking error.

### Role defaults

| Role | Limits |
| --- | --- |
| `explorer` | `maxFiles: 8`, `maxExtractedLines: 300`, `maxFileLines: 400` |
| `planner` | `maxFiles: 2`, `maxPhases: 1` |
| `developer-fixer` | `maxFiles: 5`, `maxPhases: 1` |
| `code-reviewer` | `diffOnly: true` |
| `default` (fallback) | `maxFiles: 12`, `maxExtractedLines: 500`, `maxFileLines: 400` |

### Handling a fail verdict

On a `verdict: "fail"` the orchestrator narrows the phase scope or dispatches ONE targeted explorer question instead of proceeding to the next delegation — the same rule the orchestrator prompt carries. The gates only advise: correcting the manifest or the claim is the caller's decision, and neither gate ever edits a file.

## Code Review Graph (CRG) under V2 Code Mode

CRG is mandatory when configured. The six CRG-enabled agent prompts (`explorer`,
`planner`, `developer-fixer`, `test-engineer`, `code-reviewer`, `security`) must use
it whenever a detection signal is present and their own trigger applies — a plain
`rg`/`read` sweep in that case is a gap the report must disclose — and they fall
back silently, without blocking the task, when CRG is absent, errors, times out,
returns nothing, or reports `not_ready` / `stale_graph`. `code-reviewer` remains the
sole refresh owner. Under OpenCode V2 Code Mode a connected server is absent from
the native tool catalog; the mechanism is owned by
[`docs/CODE-MODE.md`](CODE-MODE.md), so this section records only how the kit
declares, detects and sets policy for its graph server. The `## Code Graph`
section of each prompt owns the exact per-agent rule.

### Declaring the server

The consuming project declares the MCP server in its own
`.opencode/opencode.jsonc` under `mcp.servers`, with the key `code-review-graph`.
The entry's transport and command fields follow OpenCode's own MCP documentation;
this kit pins no particular shape for them.

The tools it exposes are named `code-review-graph_<tool>` — for example
`code-review-graph_get_impact_radius_tool`, which is how the detection below
recognises them — and how an agent `permission` rule matches such a name is in
[`docs/PLUGIN-V2-PERMISSIONS.md`](PLUGIN-V2-PERMISSIONS.md#action-mapping).

### How the kit detects CRG

The `## Code Graph` sections of the six CRG-enabled agent prompts treat CRG as
configured when either signal is present:

1. the delegation's "Inputs Available" carries the `Code Graph: present` note, or
2. the runtime exposes `code-review-graph_*` tools — in the native tool list, or in
   the Code Mode catalog inside `execute`.

When a signal is present and the agent's own trigger applies, CRG is a MUST rather
than an optional accelerator: those tools are reached only inside `execute`, as
`tools["code-review-graph"].<tool>({ ... })`, and an agent that skipped them for a
plain `rg`/`read` sweep must say so in its report. The mandate is trigger-scoped — a
single-file, self-contained task stays CRG-free — and the fallback stays narrow:
with neither signal CRG is absent, so the call is skipped silently, and errors,
timeouts, empty results, or a `not_ready` / `stale_graph` status fall back the same
way, without concluding that CRG is not configured. No agent blocks a task on it.
`code-reviewer` remains the sole refresh owner and no other agent refreshes the
graph. The prompt text owns the exact rule; this section only explains it.

### MCP via Code Mode

[`docs/CODE-MODE.md`](CODE-MODE.md) is the canonical home for declaring and calling
MCP servers under Code Mode; this subsection records only the kit's policy on top
of it.

- **Keep servers under Code Mode (the default).** The Code Review Graph and every
  other MCP server a project declares stay at `codemode: true` under `mcp.servers`
  in V2, so `execute` composes the calls and the tool definitions stay out of the
  provider's native catalog.
- **Per-server opt-out only for a specific need.** Set `codemode: false` on the one
  `mcp.servers` entry whose tools must stay on the native list, or whose client has
  no `execute`; it is not a kit-wide switch and the kit does not set it for the
  graph server.
- **Native fallback unchanged.** The two-signal detection above (#167) works the
  same under either setting: Code Mode changes where a tool is callable, not
  whether the kit looks for CRG.
- **Permissions.** The `execute` deny, the direct-tool fallback it triggers and the
  MCP action names are Code Mode mechanism, owned by
  [`docs/CODE-MODE.md`](CODE-MODE.md#permissions) and
  [`docs/PLUGIN-V2-PERMISSIONS.md`](PLUGIN-V2-PERMISSIONS.md#action-mapping).

`workflow.mode` has **no interaction** with any of the above: it governs intake and
triage (#198), CRG stays task-driven by its own trigger, and `workflow.mode: lite`
does **not** skip CRG.

### The `codemode` option

Upstream, `codemode` is a boolean that defaults to `true` on two independent
surfaces:

- **Per MCP server** — `mcp.servers.<name>.codemode` is a field of the config
  schema (<https://opencode.ai/config.json>: a boolean on both
  `Mcp.LocalConfigEncoded` and `Mcp.RemoteConfigEncoded`, the shapes `mcp.servers`
  accepts; the un-suffixed `Mcp.LocalConfig` and `Mcp.RemoteConfig` carry neither
  `codemode` nor `disabled`), so one server can keep its tools on the provider's
  native list while the rest stay in Code Mode. The opt-out shape is owned by
  [`docs/CODE-MODE.md`](CODE-MODE.md#declaring-a-server).
- **Plugin tool registration** — a tool registered through `ctx.tool.transform`
  is exposed only inside Code Mode unless its registration passes
  `options: { codemode: false }`, which makes it a first-class tool in the agent
  catalog. The kit's `plan_board` tool registers exactly that way
  (`plugin/src/plan-board-tool.ts:157-170`, including the 2026-11-02 session note
  that recorded the failure without the option).

The two settings share a name but have different scopes: the config field covers
one declared `mcp.servers` entry, and the registration option covers one
plugin-registered tool. Neither implies the other.

Sources, read 2026-11-23 (issue #200 gap 3): [MCP
servers](https://opencode.ai/docs/mcp-servers/), [Tools](https://opencode.ai/docs/tools/),
and the config schema <https://opencode.ai/config.json>.

### `Code Graph: present` and `Code Graph: absent`

The profiler detects CRG with `ls .code-review-graph` and records
`Code Graph: present` or `Code Graph: absent` in `.opencode/PROJECT-PROFILE.md`
(`agents/profiler.md:141-143`); it never installs or configures CRG, and absence is
not an error. The orchestrator then forwards the note as
`Code Graph: present — CRG MCP tools are available and MUST be used when a trigger applies`
in the "Inputs Available" section of every delegation (`agents/orchestrator.md:64`,
task-spec section `:253`) — that note is signal (i) above.

## FreeLLMAPI profile (local app)

The `freellmapi` preset routes every tier to the FreeLLMAPI app installed on the PC
(`http://127.0.0.1:31415/v1`), with preset routing aliases that stay valid when the concrete
catalog changes. Install it into a project with:

```bash
# profile inside a project (opencode2 command - see the limit below)
bash scripts/install-freellmapi.sh --with-extras D:/Work/MyProject
```

**Measured limit (OpenCode V2 2.0.28, 2026-10-14)** - in project mode the
`freellmapi` provider is merged into the config and **resolves the agents**
(`debug agents`), but **does not enter the runtime catalog**: from `<project>`,
`opencode2 models` stays without `freellmapi/` rows, the TUI does not offer the
provider, and a run answers `Model unavailable`. The project file is read (proof:
`opencode2 debug config` lists `<project>/.opencode/opencode.jsonc`) - it is the
`opencode2` profile that does not have freellmapi in its own catalog. Do not
touch the global config to work around this:

| Where you work | Command | freellmapi in `models` / in the TUI |
| --- | --- | --- |
| this project | `opencode2` | no (0 rows, `Model unavailable`) |

## Prompt caching and session reuse

Providers cache a repeated prompt prefix, and OpenCode lets you configure how that cache is used. Cache tuning changes the cost and latency of a repeated prefix; it does not change what a session knows.

### Cache configuration

Cache settings live at the provider level (`providers.<id>.settings.cache`) or per model (`providers.<id>.models.<model>.settings.cache`), and a model entry overrides its provider. OpenCode sends no TTL by default, so the provider's own default applies; the TTL is set with `settings.cache.ttl` and takes the units `ms`, `s`, `m`, `h`, `d` ([cache lifetime](https://opencode.ai/docs/models/#cache-lifetime)).

#### Anthropic

Anthropic's default prompt-cache lifetime is 5 minutes, and its 1-hour option costs twice as much to write. Raise the TTL here, and enable [warming](https://opencode.ai/docs/warming/) so a paused session keeps its prompt cache alive:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "warming": true,
  "providers": { "anthropic": { "settings": { "cache": { "ttl": "1h" } } } }
}
```

Warming is a periodic transient keep-alive request and is off by default. The top-level `warming` key accepts `true` or `{ prompt, interval, duration }`; a provider or model overrides it through `settings.cache.warming` (the same fields except `prompt`). `interval: "auto"` is 90% of `cache.ttl` (4 minutes without a TTL) and `duration` defaults to `"30 minutes"`. Subagent sessions are not warmed, and warming requests do not mutate durable session state.

#### OpenAI-compatible providers

Whether the endpoint accepts the `prompt_cache_key` body field is declared with `compatibility.supportsPromptCacheKey`, at the provider or the model level ([prompt caching](https://opencode.ai/docs/models/#prompt-caching)). Per the OpenCode docs: "Whether the endpoint accepts the `prompt_cache_key` body field. Read by: OpenAI Chat, OpenAI Responses, Mistral. OpenAI Chat only sends the key when true, which some provider packages set by default. Other APIs send it unless false."

```json
{
  "$schema": "https://opencode.ai/config.json",
  "providers": {
    "myproxy": {
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": { "baseURL": "https://proxy.example.com/v1" },
      "compatibility": { "supportsPromptCacheKey": true },
      "models": { "gpt-5.5": {} }
    }
  }
}
```

#### Claude behind an OpenAI-compatible proxy

A proxy such as LiteLLM cannot be detected as serving Claude models, so OpenCode does not know those models need Anthropic-style `cache_control` breakpoints. Set `compatibility.cacheFormat` to `"anthropic"` on them ([custom providers](https://opencode.ai/docs/providers/#custom)); OpenCode then marks the last tool definition, the system prompt and the latest message with `cache_control: {"type": "ephemeral"}`, and the endpoint's default 5-minute lifetime applies.

```json
{
  "$schema": "https://opencode.ai/config.json",
  "providers": {
    "litellm": {
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": { "baseURL": "https://litellm.example.com/v1" },
      "models": {
        "claude-sonnet-5-5": { "compatibility": { "cacheFormat": "anthropic" } }
      }
    }
  }
}
```

Set `cacheFormat` at the provider level instead when every model that provider serves uses the same format.

### Session reuse

Cache entries are provider-side and prefix-scoped: context lives in the session, so a new child session starts empty even when the provider serves the identical prefix from cache, and a hit affects only the cost and latency of that prefix. Respawn the same child session (the previous child's `sessionID`) while its context-window occupancy is at or below 40% and the delegation continues the same bounded task, preserving the provider prompt-cache hit; occupancy is child token usage (`input + cache.read`) against the model context window when the runtime or provider exposes that signal. Above 40%, do not reuse the session: open a NEW child session for the continuation and pass a one-shot handoff state summary in the prompt (shipped commits, touched files, remaining steps — already in the child's final report or background result), sacrificing the cache hit. In-place compaction of the same session is sanctioned only where the runtime genuinely exposes it for sub-sessions; never assume it exists. When no signal is exposed, occupancy is unknown — the kit does not measure it — so prefer a new child session with a handoff summary over guessing. A new feature, security-sensitive, context-heavy, or isolation-sensitive task always starts a new child session; never across unrelated tasks or after a possibly-stale failed verification.

**Limitation (OpenCode 2):** the `PluginContext` (`plugin/src/runtime/opencode-plugin.ts:110-138`, `plugin/types/opencode-plugin-shim.d.ts:102-130`) exposes no session read, usage or child-result surface — `ctx.session` has only `prompt` and the optional `switchAgent` — so the plugin cannot observe child occupancy. The policy stays prompt-level and the kit adds no API or measurement for it. The canonical rules are in the orchestrator's `## Cache And Session Reuse` policy (`agents/orchestrator.md`).

## Cache-aware prompt design

An agent prompt has two halves, and only the second one changes per task. The **stable** half is the system prompt shipped with the agent: identity, operating contract, output format, safety rules. The **variable** half is the delegation prompt the orchestrator writes for one task: the goal, the files in play, the relevant file paths and symbols, the verification commands, the edge cases. Keep the stable half byte-identical from session to session and let the variable half change freely, appended after it.

The stable prefix is exactly `AGENTS.md`, `agents/*.md` and `extras/*.md`, in that enumeration order; [`CONTRIBUTING.md`](../CONTRIBUTING.md) (`## Prompt-Assembly Stable-Prefix Contract`) fixes the order, the frontmatter key order and the committed boundary, so a change to the stable prefix is a contract change, not an edit.

### Stable versus variable

Stable — excerpts from `agents/developer-fixer.md`, identical bytes in every session:

```text
# Developer-Fixer

Unified implementation agent. Pick the mode from the incoming spec’s completeness; never ask which mode to use.

- State the selected mode in one clause.
- List touched files as flat bullets: path + one-line change.
- Report verification as pass/fail counts; include an exact error line only when needed.
```

Variable — one orchestrator dispatch, rewritten for every task:

```text
Goal: make the parser reject trailing commas with a typed error.
Scope: src/parser.ts and tests/parser.test.ts; nothing under src/cli/.
Inputs Available: src/parser.ts:88 (parseObject), src/errors.ts:12 (TrailingCommaError).
Verification: bun test tests/parser.test.ts
Notes/Edge Cases: keep the existing message for every other parse failure.
```

The first block is the same text on every dispatch; the second block is new each time. The rules for the variable half are in `## Delegation Rules` of [`agents/orchestrator.md`](../agents/orchestrator.md).

### Why the split pays off

A prompt cache is prefix-scoped: the provider stores a tokenized prefix and reuses it when the next request starts with the same bytes, so a cache hit changes the cost and the latency of that span without changing what the session knows. A stable agent prompt makes the cacheable span as long as possible and hits it from the first token; rewriting any contract line invalidates everything after the point of divergence. Read this together with [Prompt caching and session reuse](#prompt-caching-and-session-reuse) above for the provider-side settings. It only pays off where the provider supports prompt caching — elsewhere the split is still readable, just not cheaper.
