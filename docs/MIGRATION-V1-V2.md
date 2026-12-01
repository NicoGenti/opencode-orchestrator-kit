# Migrating from the v1 installer to the OpenCode 2 plugin

The kit ships two install paths:

- **V2 (plugin)** — the `opencode-orchestrator-kit` package registered by OpenCode 2 at runtime. This is the recommended path on OpenCode 2 (requires `@opencode/plugin` `^2.1.0`).
- **V1 (installer)** — the `install.sh` copy-based installer that writes into `.opencode/` (or `~/.config/opencode/`). Deprecated but still functional on the v1 line.

## What changes

| | V1 (installer) | V2 (plugin) |
| --- | --- | --- |
| Asset registration | Files are copied into `.opencode/` (`agents/`, `skills/`, `command/`, plus `AGENTS.md`) | Agents, commands and skills are registered **at runtime** — nothing is written into your project |
| Model tiers | `{{TIER_*}}` tokens are substituted once at install time by `scripts/apply-model-preset.py` | Tier resolution happens **at runtime** from the bundled presets (same format as `templates/models.config.json`) |
| Previewing a preset | Edit `.opencode/models.config.json`, re-apply | Change the `preset` option |
| Plan board | `scripts/plan-board.py` invoked from bash | The same tool, ported to TypeScript and exposed as the native **`plan_board`** tool |
| Extras | `--with-extras` flag at install time | `"withExtras": true` option |

The plugin's **standing authorization** for `plan_board` covers `check` plus `move` of conforming plan files without a per-request approval; every other board operation (`new`, `adopt`, body edits, deletion, rename) still requires approval — identical to the v1 contract. User configuration always wins: an agent's `transform` is upserted only when the editor returns nothing for it, so your own config in `~/.config/opencode/` or the project config is never overwritten. A preset whose tier values are **all `placeholder/*`** fails fast with a `TierConfigError` before registration — the same fail-fast policy the v1 validator enforced pre-install. Five presets are bundled (`default`, `freellmapi`, `generic`, `opencode-go-free`, `ollama`); any other preset name fails fast with the same `TierConfigError`.

The plugin registers all five kit commands: `/start-session`, `/quick`, `/recall`, `/research-mode`, and `/close-session`.

## What does NOT change

- The **orchestration contract**: one `mode: primary` orchestrator that only routes, specialists per concern, 9-section task specs.
- **`AGENTS.md` and the base documents**: identical content in both paths.
- **Agent behavior**: the plugin registers the same `agents/*.md` / `extras/*.md` contracts; nothing behavioral moves.
- Plan board conventions (`plan/` four columns, frontmatter, id rules) and session memory (`.context/`).

## Step by step

1. Open the target project's `opencode.json` (or `opencode.jsonc`) and add the plugin. The OpenCode 2 key is `plugins`. Options use the object form `{ "package", "options" }` ([Plugins](https://opencode.ai/v2/docs/plugins)).

   Install the published npm package `opencode-orchestrator-kit`:

   ```jsonc
   {
     "$schema": "https://opencode.ai/config.json",
     "plugins": [
       {
         "package": "opencode-orchestrator-kit",
         "options": { "preset": "default", "withExtras": false }
       }
     ]
   }
   ```

   A local directory uses the same shape with `"package": "/absolute/path/to/opencode-orchestrator-kit/plugin"`. From git: `opencode plugin add 'github:NicoGenti/opencode-orchestrator-kit#main::path:plugin'`. The options stay the same.

2. If you previously ran `./install.sh project`, optionally delete the V1 copies that the plugin now supersedes: `.opencode/agents/`, `.opencode/skills/`, `.opencode/command/` (keep `.opencode/models.config.json` if you still use the v1 path elsewhere, and keep `.context/` and `plan/` — those are data, not assets). Remove `AGENTS.md` only if you moved the kit content global.

3. Start OpenCode 2 and run **`/start-session`**. The first run delegates to `profiler` if there is no `PROJECT-PROFILE.md` or `plan/` structure yet; existing `.context/` and `plan/` state is picked up as-is.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `preset` | — | Name of a bundled preset used to resolve the five logical tiers (`ROUTER`, `REASONING`, `CODE`, `FAST`, `REVIEW`, with fallbacks `ROUTER→REASONING` and `REVIEW→CODE`) at runtime. A preset whose tiers are all `placeholder/*` fails fast with a `TierConfigError`. |
| `models` | — | Complete map of the five tiers (`TIER_ROUTER`, `TIER_REASONING`, `TIER_CODE`, `TIER_FAST`, `TIER_REVIEW`) supplied directly in the plugin options. Takes precedence over `preset`, has no fallback for omitted tiers, and an invalid or incomplete map fails fast with a `TierConfigError`; a present-but-`undefined` key is treated as absent. |
| `withExtras` | `false` | Also register the opt-in extras `pc-doctor` and `writer` (equivalent of the v1 `--with-extras` flag). |

## Rollback

Remove the plugin entry from `opencode.json` and re-run the v1 installer (`./install.sh project` or `global`, also with `--with-extras` if desired). Nothing persistent is left behind by the plugin: no files were written outside `.context/` and `plan/`, which are shared data.

## Troubleshooting

- **`TierConfigError` at plugin load** — the configured `preset` has every tier set to a `placeholder/*` sentinel, or the preset name is not one of the five bundled ones. Pick the bundled preset that matches the providers you have (`default`, `freellmapi`, `opencode-go-free`, `ollama`), or define your own agents in user config: the plugin options are `preset`, `models`, and `withExtras` — `models` supplies a complete five-tier map, takes precedence over `preset`, and an invalid or incomplete map fails fast with a `TierConfigError`, while a `models` key that is `undefined` is treated as absent — and your own configuration always wins over the plugin registration.
- **An agent uses a different model than expected** — user configuration takes precedence over the plugin registration. Check `~/.config/opencode/` and the project's `opencode.json` for pins on that agent.
- **`@opencode/plugin` version conflict** — the plugin requires `^2.1.0` as a peer dependency. Older OpenCode 2 releases with a V1-only plugin API are not supported; either upgrade OpenCode 2 or stay on the v1 installer.
- **Board operations suddenly prompting for approval** — only `check` and `move` of conforming files are standing-approved; `new`, `adopt`, body edits, deletion and rename always need approval, on both paths. Verify the file conforms (`python scripts/plan-board.py check ...` or the `plan_board` tool).
