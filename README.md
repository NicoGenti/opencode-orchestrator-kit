# OpenCode Orchestrator Kit

**Resume multi-step coding work in OpenCode without reconstructing the plan from chat history.** The kit routes work to specialist agents and keeps plans and progress in your repository.

**A cost-aware, multi-agent workflow for [OpenCode](https://opencode.ai): one router agent that never writes code, and specialists that each run on the cheapest model able to do the job.**

[![npm](https://img.shields.io/npm/v/opencode-orchestrator-kit)](https://www.npmjs.com/package/opencode-orchestrator-kit) [![npm downloads](https://img.shields.io/npm/dm/opencode-orchestrator-kit)](https://www.npmjs.com/package/opencode-orchestrator-kit) [![Tests](https://github.com/NicoGenti/opencode-orchestrator-kit/actions/workflows/test.yml/badge.svg)](https://github.com/NicoGenti/opencode-orchestrator-kit/actions/workflows/test.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE.txt) [![OpenCode](https://img.shields.io/badge/works%20with-OpenCode%20CLI-blue)](https://opencode.ai) [![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md) [![Mistral port](https://img.shields.io/badge/Mistral-port-FF7000?logo=mistralai)](https://github.com/NicoGenti/mistral-orchestrator-kit) [![Selected for XERJ Corpus Hub](https://img.shields.io/badge/XERJ_Corpus_Hub-Selected-blue)](https://hub.xerj.org/)

<!-- Demo: /start-session resuming an existing plan -->

![OpenCode Orchestrator Kit demo](docs/assets/demo-start-session.gif)

## The problem

Most "AI does everything" setups burn tokens: one powerful model handles research, planning, coding and review inside a single long-lived context. Quality drifts as the context grows, and every step is billed at the most expensive rate.

## The approach

The kit splits the work into a routing layer and a roster of specialists:

- **The orchestrator only routes.** It classifies the request, delegates and checkpoints. It cannot edit application code or run tests. For small one-delegation tasks the opt-in `orchestrator-quick` (reach it with `/quick`) applies the same discipline without the plan board and the session memory.
- **Models are matched to tasks.** Cheap or local models explore and bootstrap; stronger models are reserved for design, implementation and review.
- **Context stays small.** Each session writes only its own shard `.context/sessions/<session-id>/` — bullet-only memory auto-archived past ~3k tokens, plus per-session telemetry sinks ([session memory isolation](docs/CONFIGURATION.md#session-memory-isolation)); an `in-progress` plan card carries the holding session's `memory` id, and a card claimed by another session denies the plan-scoped dispatch; multi-phase plans advance one phase at a time with fresh context.
- **Exploration starts from a repo map.** The `profiler` generates a compact `.context/repo-map.md` (hard 300-line budget) that the `explorer` reads before broad searches, reducing whole-file reads and token waste.
- **It adapts to any repository.** On first run the `profiler` agent detects the stack (or interviews you for an empty repo) and scaffolds `.context/` (memory) and `plan/` (kanban).

On **OpenCode 2** the kit is the `opencode-orchestrator-kit` plugin, published on npm: agents, commands and skills are registered at runtime — nothing is written into your project's `.opencode/` directory. Add `"package": "opencode-orchestrator-kit"` to the `plugins` array (below). A local `plugin/` directory and a git install remain available as alternatives. The native copy-based installer still works and remains supported, but it is **deprecated in favor of the plugin** on OpenCode 2 (the `default` profile it ships references provider IDs that are not yours — see the _Provider mapping_ bullet in the [Quickstart](#quickstart) section below). Optional notes for [OpenCode Studio](https://github.com/Microck/opencode-studio) users are in `docs/SETUP-OPENCODE-STUDIO.md`.

## How a request flows

> "Add refresh-token rotation to the auth service."

| Step | Agent                 | What happens                                                                                                                                                                                                     |
| ---- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | `orchestrator`        | Intake: an ambiguous request is restated for explicit confirmation before any delegation; a clear one proceeds as-is (see [workflow intake configuration](docs/CONFIGURATION.md#workflow-intake-configuration)). |
| 1    | `explorer`            | Reads the current auth flow (read-only).                                                                                                                                                                         |
| 2    | `planner`             | Turns findings into a phased plan in `plan/draft/`.                                                                                                                                                              |
| 3    | `plan-writer`         | Owns the plan board: `plan/draft/` -> `plan/in-progress/` -> `plan/qa/` -> `plan/complete/`.                                                                                                                     |
| 4    | `developer-fixer`     | Implements one phase at a time, with fresh context each time.                                                                                                                                                    |
| 5    | `test-engineer`       | Writes and runs tests for the new logic.                                                                                                                                                                         |
| 6    | `security`            | Reviews the auth-sensitive change before it reaches `plan/complete/`.                                                                                                                                            |
| 7    | `comprehension-coach` | Developer-support comprehension check, scaled to the change (NONE / LIGHT / DEEP).                                                                                                                               |

Every delegation uses a 9-section task spec (Goal, Success Criteria, Scope, Safety, Inputs, Outputs, Test Plan, Verification, Edge Cases), never a free-form prompt. The orchestrator itself never edits `auth.ts`.

Before routing, the orchestrator checks whether the request is ambiguous — goal, scope, affected files, or constraints neither stated nor inferable from the request, session memory, project profile, or repo. If it is, the request is restated as an explicit spec and confirmed with you before anything is dispatched; a clear request routes exactly as before, with no extra round-trip and no skill load: the `workflow-intake` skill is loaded only for an ambiguous request or a `workflow.mode` decision. The restated spec's complexity is triaged categorically onto NONE / LIGHT / DEEP — `NONE` is the existing small-task shortcut (at most one file or no plan needed), `LIGHT` the bounded band between NONE and DEEP (direct delegations, no plan card), `DEEP` security-sensitive, cross-module or multi-phase work (plan card) — never a numeric score, and `workflow.mode` in `.opencode/workflow.config.json` decides how binding that triage is: `auto` (default) keeps today's routing, `full` always runs the standard flow, `lite` permits the slim quick path by explicit decision. Configuration: [`docs/CONFIGURATION.md`](docs/CONFIGURATION.md#workflow-intake-configuration); protocol and criteria: [`skills/workflow-intake/SKILL.md`](skills/workflow-intake/SKILL.md). Before dispatching `planner`, the orchestrator also consults recorded lessons automatically before the plan card is created, so planning starts from what the repository has already learned; the caps and the isolation rules are canonical in [lesson recall](docs/CONFIGURATION.md#lesson-recall).

## Agent roster

| Concern                                                  | Primary agent         | Notes                                                        |
| -------------------------------------------------------- | --------------------- | ------------------------------------------------------------ |
| **Orchestration** (routing, checkpointing)               | `orchestrator`        | Default entry point. Never writes application code.          |
| **Orchestration, small tasks** (one delegation)          | `orchestrator-quick`  | Opt-in via `/quick`. Same write surface, no plan board.      |
| **Exploration** (codebase, file, symbol research)        | `explorer`            | Read-only.                                                   |
| **Planning** (turns exploration into phased plans)       | `planner`             | Writes to `plan/draft/` only.                                |
| **Plan board** (create, move, check, adopt plan files)   | `plan-writer`         | Sole owner of the board.                                     |
| **Implementation** (one phase at a time, TDD)            | `developer-fixer`     | Follows the 9-section task spec.                             |
| **Testing** (test authoring, coverage, reproduction)     | `test-engineer`       |                                                              |
| **Review** (general correctness and quality)             | `code-reviewer`       | Distinct from security review.                               |
| **Security** (vulnerabilities, threat model, hardening)  | `security`            | Routed for auth, crypto, input handling and secrets changes. |
| **Human comprehension** (developer support, post-review) | `comprehension-coach` | Read-only. Distinct from technical verification.             |

Full contracts, permissions and model fallbacks are in each `agents/*.md` file (the `pc-doctor` and `writer` specialists live in `extras/*.md`) and are summarized in `AGENTS.md`. Core routing, core delivery and the operations helpers (`build-helper`, `npm-helper`, `deploy-helper`) ship by default (the helpers only when routed on a matching failure); `librarian` ships by default and is routed only for remote documentation lookups; `pc-doctor` and `writer` are opt-in extras (`--with-extras` only).

## Install on OpenCode 2 (plugin — recommended)

With the plugin, tier resolution happens at runtime from `plugin/src/tiers.ts` presets — there is no `{{TIER_*}}` substitution at install time. `opencode-orchestrator-kit` is published on npm (`1.6.0`; later releases follow the steps in [`CONTRIBUTING.md`](CONTRIBUTING.md)). OpenCode 2 loads plugins from the `plugins` array in `opencode.json` or `opencode.jsonc` as a package name, a local directory, or the object form `{ "package", "options" }` ([Plugins](https://opencode.ai/v2/docs/plugins)).

Primary install, the npm package:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "opencode-orchestrator-kit",
      "options": { "preset": "generic", "withExtras": false },
    },
  ],
}
```

A local checkout of this repository uses the same object form with an absolute directory (`"package": "/absolute/path/to/opencode-orchestrator-kit/plugin"`). The OpenCode 2 docs also accept a git package spec on `opencode plugin add`, including a subdirectory selector, because this plugin lives in `plugin/` and not at the repository root:

```sh
opencode plugin add 'github:NicoGenti/opencode-orchestrator-kit#main::path:plugin'
```

What the plugin registers at runtime (nothing is copied into `.opencode/`): 16 agents (+ `pc-doctor` and `writer` with `"withExtras": true`), 5 commands (`/start-session`, `/quick`, `/recall`, `/research-mode`, `/close-session`), 11 skills (counted as `SKILL.md` files, including the 3 under `skills/examples/`), and the native `plan_board` tool — the TypeScript port of `scripts/plan-board.py`, where standing authorization covers `check` and `move` of conforming plan files and every other board operation needs per-request approval. Setup options are `preset` (one of the five bundled presets, in the same format as `templates/models.config.json`; all-`placeholder/*` presets fail fast with a `TierConfigError`), `models` (a complete five-tier map that takes precedence over `preset`; see [Model tiers for the V2 plugin](docs/CONFIGURATION.md#model-tiers-for-the-v2-plugin)), and `withExtras` (default `false`).

Your own configuration always wins: the plugin upserts an agent's `transform` only when the editor returns nothing for it, so user config in `~/.config/opencode/` or the project config is never overwritten. The plugin requires **`@opencode/plugin` `^2.1.0`** as a peer dependency (install it once alongside OpenCode 2). Coming from the copy-based installer, or mixing both paths? Follow [`docs/MIGRATION-V1-V2.md`](docs/MIGRATION-V1-V2.md).

## Quickstart

[`QUICKSTART.md`](QUICKSTART.md) is the canonical minimal walk-through: prerequisites, the plugin and legacy installer paths, the provider mapping, and the first `/start-session`. This section keeps only the choices needed before the first run.

> **Heads-up:** the `default` model profile references provider IDs that are not yours. The editable `generic` profile in `templates/models.config.json` is the starting point for your own providers; every tier under it is a `placeholder/*` sentinel until you replace it.

- **Provider mapping.** Edit `.opencode/models.config.json`, seeded from `templates/models.config.json`, and set `default_preset` to your profile. The five tiers are `TIER_ROUTER`, `TIER_REASONING`, `TIER_CODE`, `TIER_FAST`, `TIER_REVIEW`; agents reference them as `{{TIER_*}}` tokens instead of concrete IDs. You need at least one usable provider/model mapping of your own.
- **Respect the tier abstraction:** do **not** edit the `model:` field of any agent in `agents/*.md` or `extras/*.md` directly. See [`docs/CONFIGURATION.md`](docs/CONFIGURATION.md) for resolution rules and fallback chains.
- **Extras are off by default.** `--with-extras` (or `"withExtras": true`) adds `pc-doctor` and `writer`; the base install ships `AGENTS.md`, `agents/`, `skills/` and `command/`.
- **First run.** Select `@orchestrator` and run **`/start-session`**. It delegates to `profiler` when `PROJECT-PROFILE.md` or `plan/` is missing, loads the legacy `.context/progress.md`, `decisions.md` and `issues.md` plus this session's shard `.context/sessions/<session-id>/` ([session memory isolation](docs/CONFIGURATION.md#session-memory-isolation)), and replies with a 3-4 line status summary.

Manual install detail is in [`docs/SETUP-NATIVE.md`](docs/SETUP-NATIVE.md); the installer flags, validation and FreeLLMAPI preset are in [`QUICKSTART.md`](QUICKSTART.md#installation).

## When to use the kit (and when not to)

This kit is built for long development sessions: work that spans several phases, more than one agent, and often more than one day, where a plan board, per-session `.context` memory (see [session memory isolation](docs/CONFIGURATION.md#session-memory-isolation)) and review gates keep the work auditable and resumable. It is **not** a faster way to run a small task.

- **One question, one file, or anything that fits comfortably in a single context window → use OpenCode's built-in `Build` or `Plan` agent.** You get the answer without paying for orchestration.
- **Multi-phase work, work you will resume tomorrow, or work you want reviewed before it lands → use this kit.** The plan board, the session memory and the delegation boundaries are the deliverable; the agent answers are the by-product.

Both small-task runs (on purpose outside the kit's design envelope) and the reproduction script are in [the token benchmark page](docs/BENCHMARK-TOKEN-USAGE.md#small-task-boundary-measurements-2026-11-03).

## Mistral port

The kit has a sibling port for [Mistral](https://mistral.ai): [mistral-orchestrator-kit](https://github.com/NicoGenti/mistral-orchestrator-kit). It keeps this repository's contracts (the 16 specialist agents, the skills and the plan board) as a single source of truth and instantiates them for two Mistral runtimes — [Mistral Studio](https://mistral.ai/studio) (a declarative workflow spec with per-tier model binding) and interactive Mistral coding-agent sessions (the same operating protocol (its `port-vibe/PROTOCOL.md`)). Use the original kit on OpenCode, the port on Mistral; the contracts stay shared.

## Recognition

A contribution from this repository was selected for the [XERJ Corpus Hub](https://hub.xerj.org/), a public reference-memory index that helps AI coding agents find and build on real, working implementations: [`feat(issue-13): phase 5 V1->V2 permission translation wired into agent registration`](https://github.com/NicoGenti/opencode-orchestrator-kit/commit/1131841496d45e3d1207a1e65665a6b551a677e9), 7 files and 650 changed lines, included with attribution to [NicoGenti](https://github.com/NicoGenti) under the project’s MIT licence.

## Customizing

- **Swap providers per tier** by editing `.opencode/models.config.json` and setting `default_preset` to the profile you want.
- **Opt into extras** with `./install.sh --with-extras` to install `pc-doctor` and `writer` into `agents/`. Re-run with `--upgrade` (or `--force`) to refresh kit files that are already installed.
- **Add a skill** by following [Companion kits](#companion-kits) below. A file at `skills/<name>/SKILL.md` is not loaded while an agent's `permission.skill` map starts with `"*": deny`.
- **Optional structural search:** if `ast-grep` (`sg`) is installed, the `explorer` can use it for structural queries; see `skills/structural-search/SKILL.md`.
- **MCP servers and Code Mode:** OpenCode 2 reaches MCP tools inside `execute` (Code Mode) by default, so a tool missing from the native list is not a missing server. The per-server `codemode`/`disabled` options, the opt-out shape and the kit's CRG pointer are in [`docs/CODE-MODE.md`](docs/CODE-MODE.md).
- **Prompt caching and cache-aware prompts:** provider cache TTL, warming, `prompt_cache_key`, proxy `cacheFormat`, session reuse at 40% context occupancy and the stable-prefix prompt split are in [`docs/CONFIGURATION.md`](docs/CONFIGURATION.md#prompt-caching-and-session-reuse).
- **Measure token impact:** follow the A/B protocol in [`docs/BENCHMARK-TOKEN-USAGE.md`](docs/BENCHMARK-TOKEN-USAGE.md) to compare exploration with and without the repo map.
- **Opt into TOON for `plan_board` output:** set `toon.enabled` to `true` in `.opencode/toon.config.json`; JSON stays the default. Shape, precedence, surfaces and the invalid-config warning are in [`docs/CONFIGURATION.md`](docs/CONFIGURATION.md#toon-encoding-opt-in).
- **Design-first governance:** keep architecture decisions in `.context/DESIGN-RULES.md`; [`docs/DESIGN-RULES.md`](docs/DESIGN-RULES.md) describes the template, the lifecycle, and the checks run by `planner` and `code-reviewer`.
- **Engineering baseline** (secrets hygiene, git hygiene, definition of done) lives in `CONTRIBUTING.md`.
- **Run the deterministic gates:** validate delegation context and plan claims with `scripts/context-budget.ts` and `scripts/evidence-check.ts`. See [docs/CONFIGURATION.md](docs/CONFIGURATION.md#deterministic-gates-context-budget-evidence-check).

## Companion kits

Companion repositories are optional. This kit runs on its own. A third-party kit plugs in by installing skills and commands where OpenCode already looks; it does not need a change here unless it wants a new allowlist entry.

### Extension contract

- **Skills path.** Put each skill at `.opencode/skills/<name>/SKILL.md` with frontmatter `name` equal to `<name>` ([Skills](https://opencode.ai/v2/docs/skills)). This plugin does not register those skills. The `skill` tool loads whatever OpenCode discovers on that path. Vet a skill before enabling it — scanner, baseline and verdict bands are in [`docs/SKILL-VETTING.md`](docs/SKILL-VETTING.md).
- **`web-*` is reserved** for web-stack skill packs (theme, brand, scaffold, deploy, and similar). Agents that allow the glob: `orchestrator`, `oracle`, `developer-fixer`, `code-reviewer`, and `deploy-helper`. A skill named `web-…` is enabled for those agents, so project skills and unrelated packs use another prefix. One example of the shape is `web-theme` or `web-deploy`.
- **`project-*` is reserved** for the consuming project's own skills. `orchestrator`, `developer-fixer`, and `code-reviewer` already allow it. Other agents need an allowlist edit before they can load a `project-*` skill.
- **Shell asks.** `developer-fixer` asks before `npx`, `dotnet`, `ng`, `docker build`, and `bash` or `sh` scripts under a skill `scripts/` directory. A companion can ship those commands under that ask, with the shell catch-all still deny.
- **Commands.** A companion registers its own commands in OpenCode (a site scaffolder is one example). This plugin registers `/start-session`, `/quick`, `/recall`, `/research-mode`, and `/close-session`.
- **Design-rules template.** `templates/design-rules.md` is a starting point, including an optional UI section. Copy it and customize or delete sections. This repository does not fetch or pin an upstream copy.

### Adding a skill

Every shipped agent starts `permission.skill` with `"*": deny`, so a skill on disk is loaded only when a later rule allows its name. The repository procedure (allowlist edit, `bun run sync-assets`, `tests/skill-allowlist.test.ts`) and the consuming-project `project-*` path are in [`CONTRIBUTING.md`](CONTRIBUTING.md#adding-a-skill). Name a skill for a project `project-<something>`; leave `web-*` for a web-stack pack. The kit bundles `skills/security-audit/` (MIT, © 2025-2026 Cloudflare), vendored from github.com/cloudflare/security-audit-skill at commit c1c8a8c; see `skills/security-audit/LICENSE`. It runs in guidance mode under the read-only `security` agent.

## Development

Run `bun install`, `bun run typecheck`, `bun run lint`, `bun run format:check`, `bun test`, and `bun run sync-assets` (refresh `plugin/assets/` after editing `agents/`, `extras/`, `skills/`, or the packaged commands; `bun run sync-assets --check` fails when the mirror has drifted). `plugin/assets/` is generated — never edit the packaged copies by hand; the repository checks, mirror rule and release steps are owned by [`CONTRIBUTING.md`](CONTRIBUTING.md); changes are tracked in `CHANGELOG.md`.

## Experimental: comprehension metrics

The kit includes an opt-in measurement layer (DCI scores, the `/recall` command, and a research A/B mode with a Cognitive Overhead Ratio) — operational engineering metrics, not scientifically validated ones. Details: [`docs/MEASUREMENT-AND-RESEARCH.md`](docs/MEASUREMENT-AND-RESEARCH.md).

## License

MIT, see [`LICENSE.txt`](LICENSE.txt). Contributions welcome, see [`CONTRIBUTING.md`](CONTRIBUTING.md).
