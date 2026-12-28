/**
 * tests/workflow-config.test.ts — release 1.7.0 F3 runtime workflow-config
 * loader.
 *
 * Pins the loader contract modelled on `plugin/src/toon-config.ts`:
 *   - `loadWorkflowConfig(root)` reads `.opencode/workflow.config.json` from
 *     the first existing candidate (which wins even when invalid), returns
 *     the built-in defaults silently when absent and never throws;
 *   - malformed JSON, a non-object document, a non-object section, an unknown
 *     `workflow.mode`, a non-boolean flag or a non-positive/non-integer round
 *     cap returns a clone of the defaults plus exactly ONE warning naming
 *     `workflow.config.json` and never the absolute root;
 *   - valid partial keys override defaults, missing keys keep theirs;
 *   - `formatRuntimeWorkflowConfig` renders the deterministic
 *     `## Runtime workflow config` block.
 *
 * Plus the plugin-level seam: `setup` loads the config once from
 * `process.cwd()`, prints each warning with the `[opencode-orchestrator-kit]`
 * prefix, appends the block to the registered `orchestrator` system prompt
 * only, and still lets a user-preconfigured orchestrator win.
 */
import { afterAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import plugin from "../plugin/src/index.ts";
import { collectPackagedAgents } from "../plugin/src/agents.ts";
import {
  DEFAULT_WORKFLOW_CONFIG,
  formatRuntimeWorkflowConfig,
  loadWorkflowConfig,
} from "../plugin/src/workflow-config.ts";
import type { WorkflowConfig } from "../plugin/src/workflow-config.ts";

const REPO_ROOT = join(import.meta.dir, "..");
const CONFIG_FILE = "workflow.config.json";
const KIT_PREFIX = "[opencode-orchestrator-kit]";

/** Independent literal of the documented defaults (templates/workflow.config.json). */
const DEFAULTS: WorkflowConfig = {
  workflow: { mode: "auto" },
  triageTelemetry: { enabled: false },
  grilling: { enabled: true, lightRounds: 1, deepMaxRounds: 4 },
};

/** Pinned deterministic block for the defaults. */
const BLOCK_DEFAULTS =
  "## Runtime workflow config\n" +
  "workflow.mode=auto; triageTelemetry.enabled=false; grilling.enabled=true; " +
  "grilling.lightRounds=1; grilling.deepMaxRounds=4.";

const tempDirs: string[] = [];

function makeRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), "kit-workflow-config-"));
  tempDirs.push(dir);
  return dir;
}

function writeConfig(root: string, content: string): void {
  const dir = join(root, ".opencode");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, CONFIG_FILE), content, "utf-8");
}

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("workflow-config — built-in defaults", () => {
  test("DEFAULT_WORKFLOW_CONFIG matches the documented template", () => {
    expect(DEFAULT_WORKFLOW_CONFIG).toEqual(DEFAULTS);
  });

  test("DEFAULT_WORKFLOW_CONFIG equals templates/workflow.config.json", () => {
    const template: unknown = JSON.parse(
      readFileSync(join(REPO_ROOT, "templates/workflow.config.json"), "utf-8"),
    );
    expect(template).toEqual(DEFAULT_WORKFLOW_CONFIG);
  });
});

describe("workflow-config — loader matrix", () => {
  test("absent file: defaults and zero warnings", () => {
    const result = loadWorkflowConfig(makeRoot());
    expect(result.config).toEqual(DEFAULTS);
    expect(result.warnings).toEqual([]);
  });

  test("absent in every candidate: defaults and zero warnings", () => {
    const result = loadWorkflowConfig([makeRoot(), makeRoot()]);
    expect(result.config).toEqual(DEFAULTS);
    expect(result.warnings).toEqual([]);
  });

  test("returned defaults are a fresh clone, never the shared constant", () => {
    const root = makeRoot();
    const first = loadWorkflowConfig(root);
    first.config.grilling.lightRounds = 9;
    first.config.workflow.mode = "full";
    const second = loadWorkflowConfig(root);
    expect(second.config).toEqual(DEFAULTS);
    expect(DEFAULT_WORKFLOW_CONFIG).toEqual(DEFAULTS);
  });

  test("valid full config overrides every default", () => {
    const root = makeRoot();
    writeConfig(
      root,
      JSON.stringify({
        workflow: { mode: "full" },
        triageTelemetry: { enabled: true },
        grilling: { enabled: false, lightRounds: 2, deepMaxRounds: 6 },
      }),
    );
    const result = loadWorkflowConfig(root);
    expect(result.warnings).toEqual([]);
    expect(result.config).toEqual({
      workflow: { mode: "full" },
      triageTelemetry: { enabled: true },
      grilling: { enabled: false, lightRounds: 2, deepMaxRounds: 6 },
    });
  });

  test("valid partial config keeps missing sections and keys at defaults", () => {
    const root = makeRoot();
    writeConfig(root, JSON.stringify({ grilling: { deepMaxRounds: 3 } }));
    const result = loadWorkflowConfig(root);
    expect(result.warnings).toEqual([]);
    expect(result.config).toEqual({
      workflow: { mode: "auto" },
      triageTelemetry: { enabled: false },
      grilling: { enabled: true, lightRounds: 1, deepMaxRounds: 3 },
    });
  });

  test("an empty object document is valid and silently keeps the defaults", () => {
    const root = makeRoot();
    writeConfig(root, "{}");
    const result = loadWorkflowConfig(root);
    expect(result.config).toEqual(DEFAULTS);
    expect(result.warnings).toEqual([]);
  });

  for (const mode of ["auto", "full", "lite"] as const) {
    test(`workflow.mode '${mode}' is accepted`, () => {
      const root = makeRoot();
      writeConfig(root, JSON.stringify({ workflow: { mode } }));
      const result = loadWorkflowConfig(root);
      expect(result.warnings).toEqual([]);
      expect(result.config.workflow.mode).toBe(mode);
    });
  }

  test("first-existing-wins: an invalid first candidate never falls through to a valid second", () => {
    const first = makeRoot();
    const second = makeRoot();
    writeConfig(first, "{ not json");
    writeConfig(second, JSON.stringify({ workflow: { mode: "lite" } }));
    const result = loadWorkflowConfig([first, second]);
    expect(result.config).toEqual(DEFAULTS);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain(CONFIG_FILE);
  });

  test("first-existing-wins: a valid first candidate beats a valid second", () => {
    const first = makeRoot();
    const second = makeRoot();
    writeConfig(first, JSON.stringify({ workflow: { mode: "full" } }));
    writeConfig(second, JSON.stringify({ workflow: { mode: "lite" } }));
    const result = loadWorkflowConfig([first, second]);
    expect(result.warnings).toEqual([]);
    expect(result.config.workflow.mode).toBe("full");
  });

  test("the second candidate is used when the first one is absent", () => {
    const first = makeRoot();
    const second = makeRoot();
    writeConfig(second, JSON.stringify({ workflow: { mode: "lite" } }));
    const result = loadWorkflowConfig([first, second]);
    expect(result.warnings).toEqual([]);
    expect(result.config).toEqual({
      workflow: { mode: "lite" },
      triageTelemetry: { enabled: false },
      grilling: { enabled: true, lightRounds: 1, deepMaxRounds: 4 },
    });
  });

  const INVALID: Array<[string, string]> = [
    ["malformed JSON", "{ not json"],
    ["a present but empty file", ""],
    ["a JSON array document", "[]"],
    ["a JSON string document", '"auto"'],
    ["a JSON null document", "null"],
    ["a JSON number document", "42"],
    ["a non-object workflow section", JSON.stringify({ workflow: "auto" })],
    [
      "a non-object triageTelemetry section",
      JSON.stringify({ triageTelemetry: true }),
    ],
    ["a non-object grilling section", JSON.stringify({ grilling: [] })],
    [
      "an unknown workflow.mode",
      JSON.stringify({ workflow: { mode: "turbo" } }),
    ],
    ["a non-string workflow.mode", JSON.stringify({ workflow: { mode: 1 } })],
    ["a null workflow.mode", JSON.stringify({ workflow: { mode: null } })],
    [
      "a string triageTelemetry.enabled",
      JSON.stringify({ triageTelemetry: { enabled: "true" } }),
    ],
    [
      "a numeric triageTelemetry.enabled",
      JSON.stringify({ triageTelemetry: { enabled: 1 } }),
    ],
    [
      "a string grilling.enabled",
      JSON.stringify({ grilling: { enabled: "false" } }),
    ],
    [
      "a numeric grilling.enabled",
      JSON.stringify({ grilling: { enabled: 0 } }),
    ],
    [
      "grilling.lightRounds = 0",
      JSON.stringify({ grilling: { lightRounds: 0 } }),
    ],
    [
      "a negative grilling.lightRounds",
      JSON.stringify({ grilling: { lightRounds: -1 } }),
    ],
    [
      "a float grilling.lightRounds",
      JSON.stringify({ grilling: { lightRounds: 1.5 } }),
    ],
    [
      "a string grilling.lightRounds",
      JSON.stringify({ grilling: { lightRounds: "1" } }),
    ],
    [
      "grilling.deepMaxRounds = 0",
      JSON.stringify({ grilling: { deepMaxRounds: 0 } }),
    ],
    [
      "a negative grilling.deepMaxRounds",
      JSON.stringify({ grilling: { deepMaxRounds: -4 } }),
    ],
    [
      "a float grilling.deepMaxRounds",
      JSON.stringify({ grilling: { deepMaxRounds: 2.5 } }),
    ],
    [
      "a string grilling.deepMaxRounds",
      JSON.stringify({ grilling: { deepMaxRounds: "4" } }),
    ],
  ];

  for (const [name, content] of INVALID) {
    test(`invalid: ${name}`, () => {
      const root = makeRoot();
      writeConfig(root, content);
      const result = loadWorkflowConfig(root);
      expect(result.config).toEqual(DEFAULTS);
      expect(result.config).not.toBe(DEFAULT_WORKFLOW_CONFIG);
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings[0]).toContain(CONFIG_FILE);
      // The warning names the file, never the absolute project root.
      expect(result.warnings[0]).not.toContain(root);
      expect(result.warnings[0]).not.toContain(root.replaceAll("\\", "/"));
    });
  }

  test("never throws: missing root directory", () => {
    const missing = join(makeRoot(), "does", "not", "exist");
    expect(() => loadWorkflowConfig(missing)).not.toThrow();
    expect(loadWorkflowConfig(missing).config).toEqual(DEFAULTS);
  });

  test("never throws: odd file content", () => {
    const root = makeRoot();
    writeConfig(root, "\u0000\u0001 not json");
    expect(() => loadWorkflowConfig(root)).not.toThrow();
    expect(loadWorkflowConfig(root).warnings).toHaveLength(1);
  });
});

describe("workflow-config — formatRuntimeWorkflowConfig", () => {
  test("renders the pinned deterministic block for the defaults", () => {
    expect(formatRuntimeWorkflowConfig(DEFAULT_WORKFLOW_CONFIG)).toBe(
      BLOCK_DEFAULTS,
    );
  });

  test("renders the resolved values in field order", () => {
    expect(
      formatRuntimeWorkflowConfig({
        workflow: { mode: "lite" },
        triageTelemetry: { enabled: true },
        grilling: { enabled: false, lightRounds: 2, deepMaxRounds: 6 },
      }),
    ).toBe(
      "## Runtime workflow config\n" +
        "workflow.mode=lite; triageTelemetry.enabled=true; grilling.enabled=false; " +
        "grilling.lightRounds=2; grilling.deepMaxRounds=6.",
    );
  });

  test("is deterministic across repeated calls", () => {
    const first = formatRuntimeWorkflowConfig(DEFAULT_WORKFLOW_CONFIG);
    const second = formatRuntimeWorkflowConfig(
      structuredClone(DEFAULT_WORKFLOW_CONFIG),
    );
    expect(first).toBe(second);
  });
});

/* -------------------------------------------------------------------------- */
/* Plugin-level: setup surfaces the block on orchestrator only                 */
/* -------------------------------------------------------------------------- */

const REGISTRY_FULL = [
  { providerID: "opencode-go", id: "gpt-5.6-luna" },
  { providerID: "opencode-go", id: "kimi-k3" },
  { providerID: "opencode-go", id: "minimax-m3" },
  { providerID: "ollama", id: "deepseek-v4.1-flash:cloud" },
];

const AGENT_IDS = collectPackagedAgents(false).map((agent) => agent.id);

interface SetupResult {
  agents: Map<string, Record<string, unknown>>;
  updated: string[];
  warned: string[];
}

/** Run the plugin setup against a recording mock context. */
async function runSetup(
  seed: Record<string, Record<string, unknown>> = {},
): Promise<SetupResult> {
  const agents = new Map<string, Record<string, unknown>>(
    Object.entries(seed).map(([id, agent]) => [id, { ...agent }]),
  );
  const updated: string[] = [];
  const warned: string[] = [];

  const editor = {
    list: () => [...agents.keys()],
    get: (id: string) => agents.get(id),
    default: () => {},
    update: (id: string, fn: (agent: Record<string, unknown>) => void) => {
      let agent = agents.get(id);
      if (agent === undefined) {
        agent = { id, name: id, mode: "primary" };
      }
      fn(agent);
      agents.set(id, agent);
      updated.push(id);
    },
    remove: (id: string) => void agents.delete(id),
  };

  const ctx = {
    options: {},
    model: { list: async () => REGISTRY_FULL },
    agent: {
      transform: async (
        callback: (e: typeof editor) => void | Promise<void>,
      ) => {
        await callback(editor);
      },
    },
    command: {
      transform: (callback: (e: { add: (entry: unknown) => void }) => void) => {
        void callback({ add: () => {} });
      },
    },
    skill: {
      transform: (callback: (e: { add: (entry: unknown) => void }) => void) => {
        void callback({ add: () => {} });
      },
    },
  };

  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warned.push(args.map(String).join(" "));
  };
  try {
    await plugin.setup(ctx as never);
  } finally {
    console.warn = originalWarn;
  }
  return { agents, updated, warned };
}

/** Run `fn` with the cwd set to `dir`, always restoring the previous cwd. */
async function inProject<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const previous = process.cwd();
  process.chdir(dir);
  try {
    return await fn();
  } finally {
    process.chdir(previous);
  }
}

/** Packaged asset body for an agent (frontmatter stripped, trimmed). */
function assetBody(id: string): string {
  return readFileSync(
    join(REPO_ROOT, "plugin", "assets", "agents", `${id}.md`),
    "utf-8",
  )
    .replace(/^---\r?\n[\s\S]*?\r?\n---/, "")
    .trim();
}

describe("workflow-config — plugin setup surfaces the block", () => {
  test("valid config: orchestrator = asset body + exact resolved block; other agents exact body; zero warnings", async () => {
    const root = makeRoot();
    const valid: WorkflowConfig = {
      workflow: { mode: "full" },
      triageTelemetry: { enabled: true },
      grilling: { enabled: false, lightRounds: 2, deepMaxRounds: 6 },
    };
    writeConfig(root, JSON.stringify(valid));

    const { agents, warned } = await inProject(root, () => runSetup());

    expect(warned).toEqual([]);
    const orchestrator = agents.get("orchestrator");
    expect(orchestrator).toBeDefined();
    expect(orchestrator!.system).toBe(
      `${assetBody("orchestrator")}\n\n${formatRuntimeWorkflowConfig(valid)}`,
    );
    expect(String(orchestrator!.system)).toContain(
      "## Runtime workflow config\n" +
        "workflow.mode=full; triageTelemetry.enabled=true; grilling.enabled=false; " +
        "grilling.lightRounds=2; grilling.deepMaxRounds=6.",
    );
    for (const id of AGENT_IDS.filter((id) => id !== "orchestrator")) {
      expect(agents.get(id)!.system).toBe(assetBody(id));
    }
  });

  test("absent config: defaults block on orchestrator, other agents untouched, zero warnings", async () => {
    const root = makeRoot();
    const { agents, warned } = await inProject(root, () => runSetup());

    expect(warned).toEqual([]);
    expect(agents.get("orchestrator")!.system).toBe(
      `${assetBody("orchestrator")}\n\n${BLOCK_DEFAULTS}`,
    );
    for (const id of AGENT_IDS.filter((id) => id !== "orchestrator")) {
      expect(agents.get(id)!.system).toBe(assetBody(id));
    }
  });

  test("invalid config: defaults block + exactly ONE [opencode-orchestrator-kit]-prefixed warning", async () => {
    const root = makeRoot();
    writeConfig(root, "{ not json");

    const { agents, warned } = await inProject(root, () => runSetup());

    expect(warned).toHaveLength(1);
    expect(warned[0].startsWith(`${KIT_PREFIX} `)).toBe(true);
    expect(warned[0]).toContain(CONFIG_FILE);
    expect(warned[0]).not.toContain(root);
    expect(agents.get("orchestrator")!.system).toBe(
      `${assetBody("orchestrator")}\n\n${BLOCK_DEFAULTS}`,
    );
  });

  test("a user-preconfigured orchestrator is left untouched (user config wins)", async () => {
    const root = makeRoot();
    writeConfig(root, JSON.stringify({ workflow: { mode: "lite" } }));
    const seeded: Record<string, Record<string, unknown>> = {
      orchestrator: {
        id: "orchestrator",
        name: "orchestrator",
        mode: "primary",
        description: "user-defined orchestrator",
        system: "user orchestrator body",
      },
    };

    const { agents, updated } = await inProject(root, () => runSetup(seeded));

    expect(agents.get("orchestrator")!.system).toBe("user orchestrator body");
    expect(updated).not.toContain("orchestrator");
    expect(updated).toHaveLength(AGENT_IDS.length - 1);
    // The remaining kit agents still register with their exact bodies.
    expect(agents.get("planner")!.system).toBe(assetBody("planner"));
  });
});
