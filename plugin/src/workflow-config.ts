/**
 * workflow-config.ts — runtime loader for `.opencode/workflow.config.json`.
 *
 * Surface (release 1.7.0, F3): the plugin reads the user-local workflow
 * config once at setup from the project root (`process.cwd()`), validates it
 * and surfaces the resolved values on the `orchestrator` agent's system
 * prompt as the deterministic `## Runtime workflow config` block. The loader
 * validates and surfaces only: `workflow.mode`, the grilling keys and triage
 * telemetry stay a prompt-level protocol with no runtime enforcement.
 *
 * Precedence and failure behaviour mirror `loadToonConfig`
 * (plugin/src/toon-config.ts): a file value overrides the built-in defaults,
 * an absent file yields the defaults silently, and an invalid file (malformed
 * JSON, wrong shape, unknown mode, non-positive/non-integer round caps) yields
 * the defaults plus exactly one warning naming `workflow.config.json`. The
 * loader never throws for file content.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** `workflow.mode` vocabulary. */
export type WorkflowMode = "auto" | "full" | "lite";

/** Shape of `.opencode/workflow.config.json`. */
export interface WorkflowConfig {
  workflow: {
    mode: WorkflowMode;
  };
  triageTelemetry: {
    enabled: boolean;
  };
  grilling: {
    enabled: boolean;
    lightRounds: number;
    deepMaxRounds: number;
  };
}

/** Built-in defaults; identical to `templates/workflow.config.json`. */
export const DEFAULT_WORKFLOW_CONFIG: WorkflowConfig = {
  workflow: { mode: "auto" },
  triageTelemetry: { enabled: false },
  grilling: { enabled: true, lightRounds: 1, deepMaxRounds: 4 },
};

const CONFIG_DIR = ".opencode";
const CONFIG_FILE = "workflow.config.json";
const WORKFLOW_MODES: readonly string[] = ["auto", "full", "lite"];

export interface LoadWorkflowConfigResult {
  config: WorkflowConfig;
  /** Exactly one message for an invalid file; empty for absent/valid files. */
  warnings: string[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function invalidResult(message: string): LoadWorkflowConfigResult {
  return {
    config: structuredClone(DEFAULT_WORKFLOW_CONFIG),
    warnings: [message],
  };
}

/**
 * Load the workflow configuration from the first existing candidate.
 *
 * `root` is either a single directory (its `.opencode/workflow.config.json`
 * only) or an ordered candidate list. The first EXISTING file wins, even when
 * invalid: an invalid file never lets a later candidate override it.
 *
 * Absent file(s) → defaults with zero warnings. Malformed JSON, a non-object
 * document, a non-object section, an unknown `workflow.mode`, a non-boolean
 * `enabled` flag, or a non-positive/non-integer round cap → defaults with
 * exactly one warning naming `workflow.config.json`. Valid partial keys
 * override the defaults; missing sections or keys keep their defaults.
 * Never throws.
 */
export function loadWorkflowConfig(
  root: string | readonly string[],
): LoadWorkflowConfigResult {
  const config = structuredClone(DEFAULT_WORKFLOW_CONFIG);
  const roots = typeof root === "string" ? [root] : root;

  let raw: string | null = null;
  for (const candidate of roots) {
    try {
      raw = readFileSync(join(candidate, CONFIG_DIR, CONFIG_FILE), "utf-8");
      break; // first existing file wins
    } catch {
      // Unreadable/absent candidate: try the next one.
    }
  }
  if (raw === null) {
    return { config, warnings: [] }; // no candidate exists: pure defaults
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return invalidResult(`${CONFIG_FILE} is not valid JSON; using defaults`);
  }
  if (!isPlainObject(parsed)) {
    return invalidResult(`${CONFIG_FILE} is not a JSON object; using defaults`);
  }

  const workflow = parsed["workflow"];
  if (workflow !== undefined) {
    if (!isPlainObject(workflow)) {
      return invalidResult(
        `${CONFIG_FILE} workflow section is not a JSON object; using defaults`,
      );
    }
    const mode = workflow["mode"];
    if (mode !== undefined) {
      if (typeof mode !== "string" || !WORKFLOW_MODES.includes(mode)) {
        return invalidResult(
          `${CONFIG_FILE} workflow.mode is invalid; using defaults`,
        );
      }
      config.workflow.mode = mode as WorkflowMode;
    }
  }

  const triageTelemetry = parsed["triageTelemetry"];
  if (triageTelemetry !== undefined) {
    if (!isPlainObject(triageTelemetry)) {
      return invalidResult(
        `${CONFIG_FILE} triageTelemetry section is not a JSON object; using defaults`,
      );
    }
    const enabled = triageTelemetry["enabled"];
    if (enabled !== undefined) {
      if (typeof enabled !== "boolean") {
        return invalidResult(
          `${CONFIG_FILE} triageTelemetry.enabled is invalid; using defaults`,
        );
      }
      config.triageTelemetry.enabled = enabled;
    }
  }

  const grilling = parsed["grilling"];
  if (grilling !== undefined) {
    if (!isPlainObject(grilling)) {
      return invalidResult(
        `${CONFIG_FILE} grilling section is not a JSON object; using defaults`,
      );
    }
    const enabled = grilling["enabled"];
    if (enabled !== undefined) {
      if (typeof enabled !== "boolean") {
        return invalidResult(
          `${CONFIG_FILE} grilling.enabled is invalid; using defaults`,
        );
      }
      config.grilling.enabled = enabled;
    }
    const lightRounds = grilling["lightRounds"];
    if (lightRounds !== undefined) {
      if (!isPositiveInteger(lightRounds)) {
        return invalidResult(
          `${CONFIG_FILE} grilling.lightRounds is invalid; using defaults`,
        );
      }
      config.grilling.lightRounds = lightRounds;
    }
    const deepMaxRounds = grilling["deepMaxRounds"];
    if (deepMaxRounds !== undefined) {
      if (!isPositiveInteger(deepMaxRounds)) {
        return invalidResult(
          `${CONFIG_FILE} grilling.deepMaxRounds is invalid; using defaults`,
        );
      }
      config.grilling.deepMaxRounds = deepMaxRounds;
    }
  }

  return { config, warnings: [] };
}

/**
 * Render the deterministic `## Runtime workflow config` block appended to the
 * `orchestrator` agent's registered system prompt.
 */
export function formatRuntimeWorkflowConfig(config: WorkflowConfig): string {
  return [
    "## Runtime workflow config",
    `workflow.mode=${config.workflow.mode}; triageTelemetry.enabled=${config.triageTelemetry.enabled}; grilling.enabled=${config.grilling.enabled}; grilling.lightRounds=${config.grilling.lightRounds}; grilling.deepMaxRounds=${config.grilling.deepMaxRounds}.`,
  ].join("\n");
}
