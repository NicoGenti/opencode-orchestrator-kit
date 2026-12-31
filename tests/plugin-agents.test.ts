import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { collectPackagedAgents } from "../plugin/src/agents.ts";
import { parseFrontmatterScalar } from "../plugin/src/frontmatter-map.ts";
import { resolveEffect } from "../plugin/src/permissions.ts";
import type { PermissionRule } from "../plugin/src/permissions.ts";
import { TierConfigError, resolveTierMap } from "../plugin/src/tiers.ts";
import {
  DEFAULT_WORKFLOW_CONFIG,
  formatRuntimeWorkflowConfig,
} from "../plugin/src/workflow-config.ts";
import plugin from "../plugin/src/index.ts";

const ROOT = join(import.meta.dir, "..");

const AGENT_IDS = [
  "build-helper",
  "code-reviewer",
  "comprehension-coach",
  "deploy-helper",
  "developer-fixer",
  "explorer",
  "librarian",
  "npm-helper",
  "oracle",
  "orchestrator",
  "orchestrator-quick",
  "plan-writer",
  "planner",
  "profiler",
  "security",
  "test-engineer",
];

const EXTRA_IDS = ["pc-doctor", "writer"];

const resolvedDefault = resolveTierMap();

/** Repo source body for an agent (frontmatter stripped, trimmed). */
function sourceBody(sourceRel: string): string {
  return readFileSync(join(ROOT, sourceRel), "utf-8")
    .replace(/^---\r?\n[\s\S]*?\r?\n---/, "")
    .trim();
}

/** Top-level scalar (inline or `>-` folded block) from a repo agent file. */
function sourceScalar(sourceRel: string, key: string): string {
  const raw = readFileSync(join(ROOT, sourceRel), "utf-8");
  const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) {
    throw new Error(`${sourceRel} has no frontmatter block`);
  }
  const value = parseFrontmatterScalar(fm[1], key);
  if (value === undefined) {
    throw new Error(`${sourceRel} frontmatter has no "${key}"`);
  }
  return value;
}
interface FakeAgentEditor {
  updates: Map<string, Record<string, unknown>>;
  updateIds: string[];
  registered: () => string[];
  defaultCount: () => number;
  list(): string[];
  get(id: string): Record<string, unknown> | undefined;
  default(id: string): void;
  update(id: string, fn: (agent: Record<string, unknown>) => void): void;
  remove(id: string): void;
}

function makeFakeEditor(seed: string[] = []): FakeAgentEditor {
  const registry = new Map<string, Record<string, unknown>>(
    seed.map((id) => [id, { id, name: id, mode: "primary" }]),
  );
  const updates = new Map<string, Record<string, unknown>>();
  const updateIds: string[] = [];
  let defaults = 0;
  return {
    updates,
    updateIds,
    registered: () => [...registry.keys()],
    defaultCount: () => defaults,
    list: () => [...registry.keys()],
    get: (id) => registry.get(id),
    default: () => {
      defaults++;
    },
    update(id, fn) {
      let agent = registry.get(id);
      const fresh = agent === undefined;
      if (!agent) {
        agent = { id, name: id, mode: "primary" };
      }
      fn(agent);
      registry.set(id, agent);
      if (fresh) {
        updates.set(id, agent);
        updateIds.push(id);
      } else {
        updateIds.push(id);
      }
    },
    remove: () => {},
  };
}

interface CtxHarnessOptions {
  options?: Record<string, unknown>;
  models: Array<{ providerID: string; id: string }>;
  seededAgents?: string[];
}

function makeHarness({
  options = {},
  models,
  seededAgents = [],
}: CtxHarnessOptions) {
  const editor = makeFakeEditor(seededAgents);
  const ctx = {
    options,
    model: {
      list: async () => models,
    },
    agent: {
      transform: async (
        callback: (editor: FakeAgentEditor) => Promise<void>,
      ) => {
        await callback(editor);
      },
    },
    command: {
      transform: (callback: (editor: { add(): void }) => void) => {
        void callback({ add: () => {} });
      },
    },
    skill: {
      transform: (callback: (editor: { add(): void }) => void) => {
        void callback({ add: () => {} });
      },
    },
  };
  return { ctx, editor };
}

function captureWarn(): { warnings: string[]; restore: () => void } {
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };
  return {
    warnings,
    restore: () => {
      console.warn = original;
    },
  };
}

function setup(harness: ReturnType<typeof makeHarness>): Promise<unknown> {
  return plugin.setup(harness.ctx as never) as Promise<unknown>;
}

const REGISTRY_FULL = [
  { providerID: "opencode-go", id: "gpt-5.6-luna" },
  { providerID: "opencode-go", id: "kimi-k3" },
  { providerID: "opencode-go", id: "minimax-m3" },
  { providerID: "ollama", id: "deepseek-v4.1-flash:cloud" },
];

describe("explicit model configuration", () => {
  const models = {
    TIER_ROUTER: "custom/router",
    TIER_REASONING: "custom/reasoning",
    TIER_CODE: "custom/code#fast",
    TIER_FAST: "custom/fast",
    TIER_REVIEW: "custom/review",
  };

  const REGISTRY_CUSTOM = [
    { providerID: "custom", id: "router" },
    { providerID: "custom", id: "reasoning" },
    { providerID: "custom", id: "code" },
    { providerID: "custom", id: "fast" },
    { providerID: "custom", id: "review" },
  ];

  test("registers all agents and preserves permissions and user overrides", async () => {
    const defaults = makeHarness({
      options: { withExtras: true },
      models: REGISTRY_FULL,
      seededAgents: ["oracle"],
    });
    const custom = makeHarness({
      options: { withExtras: true, preset: "generic", models },
      models: REGISTRY_FULL,
      seededAgents: ["oracle"],
    });
    await setup(defaults);
    await setup(custom);
    expect(custom.editor.updateIds).toEqual(defaults.editor.updateIds);
    expect(custom.editor.get("oracle")).toEqual(defaults.editor.get("oracle"));
    for (const agent of collectPackagedAgents(true).filter(
      (agent) => agent.id !== "oracle",
    )) {
      const tier = agent.model.slice(2, -2) as keyof typeof models;
      const [providerID, remainder] = models[tier].split("/");
      const [id, variant] = remainder.split("#");
      expect(custom.editor.get(agent.id)?.model).toEqual(
        variant ? { providerID, id, variant } : { providerID, id },
      );
      expect(custom.editor.get(agent.id)?.permissions).toEqual(
        defaults.editor.get(agent.id)?.permissions,
      );
      expect(custom.editor.get(agent.id)?.system).toEqual(
        defaults.editor.get(agent.id)?.system,
      );
      expect(custom.editor.get(agent.id)?.mode).toEqual(
        defaults.editor.get(agent.id)?.mode,
      );
    }
  });

  test("explicit models take precedence over valid and unknown presets", async () => {
    for (const preset of ["ollama", "not-a-preset"]) {
      const harness = makeHarness({
        options: { preset, models },
        models: Object.values(models).map((model) => {
          const [providerID, rest] = model.split("/");
          return { providerID, id: rest.split("#")[0] };
        }),
      });
      await setup(harness);
      expect(harness.editor.get("orchestrator")?.model).toEqual({
        providerID: "custom",
        id: "router",
      });
    }
  });

  test("treats an explicit undefined models key as absent (preset fallback)", async () => {
    const ollamaRegistry = [
      { providerID: "ollama", id: "glm-5.3-flash:cloud" },
      { providerID: "ollama", id: "beam:cloud" },
      { providerID: "ollama", id: "deepseek-v4.1-flash:cloud" },
      { providerID: "ollama", id: "glm-5.3:cloud" },
      { providerID: "ollama", id: "mimo-v2.6-flash:cloud" },
    ];
    const baseline = makeHarness({
      options: { preset: "ollama" },
      models: ollamaRegistry,
    });
    const harness = makeHarness({
      options: { preset: "ollama", models: undefined },
      models: ollamaRegistry,
    });
    await setup(baseline);
    await setup(harness);
    expect(harness.editor.updateIds).toHaveLength(16);
    expect(harness.editor.updateIds).toEqual(baseline.editor.updateIds);
    expect(harness.editor.get("orchestrator")?.model).toEqual({
      providerID: "ollama",
      id: "glm-5.3-flash:cloud",
    });
    for (const agent of collectPackagedAgents(false)) {
      expect(harness.editor.get(agent.id)?.model).toEqual(
        baseline.editor.get(agent.id)?.model,
      );
      expect(harness.editor.get(agent.id)?.model).toMatchObject({
        providerID: "ollama",
      });
    }
  });

  test("accepts nested slashes in the model id (provider/model/sub)", async () => {
    const harness = makeHarness({
      options: { models: { ...models, TIER_CODE: "provider/model/sub" } },
      models: [...REGISTRY_CUSTOM, { providerID: "provider", id: "model/sub" }],
    });
    await setup(harness);
    expect(harness.editor.get("developer-fixer")?.model).toEqual({
      providerID: "provider",
      id: "model/sub",
    });
  });

  test("ignores unknown keys in the models map", async () => {
    const plain = makeHarness({ options: { models }, models: REGISTRY_CUSTOM });
    const withUnknownKey = makeHarness({
      options: { models: { ...models, TIER_BOGUS: "custom/bogus" } },
      models: REGISTRY_CUSTOM,
    });
    await setup(plain);
    await setup(withUnknownKey);
    expect(withUnknownKey.editor.updateIds).toEqual(plain.editor.updateIds);
    for (const agent of collectPackagedAgents(false)) {
      expect(withUnknownKey.editor.get(agent.id)?.model).toEqual(
        plain.editor.get(agent.id)?.model,
      );
    }
  });

  test("warns when both preset and models are set, silently ignores preset alone", async () => {
    const both = makeHarness({
      options: { preset: "not-a-preset", models },
      models: REGISTRY_CUSTOM,
    });
    let captured = captureWarn();
    try {
      await setup(both);
    } finally {
      captured.restore();
    }
    expect(captured.warnings).toHaveLength(1);
    expect(captured.warnings[0]).toContain(
      "both 'preset' and 'models' are set",
    );
    expect(captured.warnings[0]).toContain("ignoring preset 'not-a-preset'");

    const modelsOnly = makeHarness({
      options: { models },
      models: REGISTRY_CUSTOM,
    });
    captured = captureWarn();
    try {
      await setup(modelsOnly);
    } finally {
      captured.restore();
    }
    expect(captured.warnings).toEqual([]);
  });

  test("rejects invalid maps before any registry access or registration", async () => {
    const perTier = /Invalid or missing model for tier/;
    const shape = /complete map/;
    const invalid: Array<{ value: unknown; cause: RegExp }> = [
      { value: null, cause: shape },
      { value: true, cause: shape },
      { value: [], cause: shape },
      { value: "bad", cause: shape },
      { value: {}, cause: perTier },
      { value: { ...models, TIER_ROUTER: undefined }, cause: perTier },
      { value: { ...models, TIER_REVIEW: "" }, cause: perTier },
      { value: { ...models, TIER_FAST: 42 }, cause: perTier },
      { value: { ...models, TIER_CODE: "provider/" }, cause: perTier },
      { value: { ...models, TIER_CODE: "/model" }, cause: perTier },
      { value: { ...models, TIER_CODE: "provider/#variant" }, cause: perTier },
      { value: { ...models, TIER_CODE: "provider/model#" }, cause: perTier },
      { value: { ...models, TIER_CODE: "provider//model" }, cause: perTier },
      { value: { ...models, TIER_CODE: "provider/model/" }, cause: perTier },
      { value: { ...models, TIER_CODE: "provider/model//" }, cause: perTier },
      {
        value: { ...models, TIER_CODE: "provider/model name" },
        cause: perTier,
      },
      {
        value: { ...models, TIER_CODE: "placeholder/model" },
        cause: /placeholder/,
      },
      { value: { ...models, TIER_CODE: "{{TIER_FAST}}" }, cause: perTier },
      {
        value: { ...models, TIER_CODE: "{{TIER_FAST}}/model" },
        cause: perTier,
      },
      {
        value: { ...models, TIER_CODE: "provider/{{TIER_FAST}}" },
        cause: perTier,
      },
      {
        value: { ...models, TIER_CODE: "provider/model#{{TIER_FAST}}" },
        cause: perTier,
      },
      { value: { ...models, TIER_CODE: "provider/\u001b" }, cause: perTier },
      { value: { ...models, TIER_CODE: "a/\u007f" }, cause: perTier },
      { value: { ...models, TIER_CODE: "a/b\u200b" }, cause: perTier },
      { value: { ...models, TIER_CODE: "a/b\u202e" }, cause: perTier },
    ];
    for (const tier of Object.keys(models)) {
      const incomplete: Record<string, string> = { ...models };
      delete incomplete[tier];
      invalid.push({ value: incomplete, cause: perTier });
    }
    for (const { value, cause } of invalid) {
      const calls: string[] = [];
      const ctx = {
        options: { models: value },
        model: {
          list: async () => {
            calls.push("model");
            return [];
          },
        },
        command: { transform: () => calls.push("command") },
        skill: { transform: () => calls.push("skill") },
        agent: { transform: () => calls.push("agent") },
        tool: { transform: () => calls.push("tool") },
      };
      let error: unknown;
      try {
        await plugin.setup(ctx as never);
      } catch (thrown) {
        error = thrown;
      }
      expect(error).toBeInstanceOf(TierConfigError);
      expect((error as TierConfigError).message).toMatch(cause);
      expect(calls).toEqual([]);
    }
  });

  test("an unavailable custom model is signaled once and never fatal", async () => {
    const harness = makeHarness({
      options: { models },
      models: REGISTRY_CUSTOM.filter((entry) => entry.id !== "code"),
    });
    const captured = captureWarn();
    try {
      await setup(harness);
    } finally {
      captured.restore();
    }
    expect(harness.editor.updateIds).toHaveLength(16);
    expect(captured.warnings).toHaveLength(1);
    expect(captured.warnings[0]).toContain("TIER_CODE");
    expect(captured.warnings[0]).toContain("custom models");
  });

  test("strips the variant suffix when checking availability", async () => {
    const harness = makeHarness({
      options: { models },
      models: REGISTRY_CUSTOM,
    });
    const captured = captureWarn();
    try {
      await setup(harness);
    } finally {
      captured.restore();
    }
    expect(captured.warnings).toEqual([]);
  });
});

describe("agent registration (defaults)", () => {
  test("(a) default options register exactly the 16 agents by id", async () => {
    const harness = makeHarness({ models: REGISTRY_FULL });
    const result = await setup(harness);
    await Promise.resolve(result);
    expect(harness.editor.updateIds).toHaveLength(16);
    expect([...harness.editor.updateIds].sort()).toEqual(AGENT_IDS);
  });

  test("(b) withExtras: true additionally registers the 2 extras", async () => {
    const harness = makeHarness({
      options: { withExtras: true },
      models: REGISTRY_FULL,
    });
    await setup(harness);
    expect(harness.editor.updateIds).toHaveLength(18);
    expect([...harness.editor.updateIds].sort()).toEqual(
      [...AGENT_IDS, ...EXTRA_IDS].sort(),
    );
  });

  test("(c) each agent gets model/system/description/mode from sources", async () => {
    const harness = makeHarness({
      options: { withExtras: true },
      models: REGISTRY_FULL,
    });
    await setup(harness);

    for (const packaged of collectPackagedAgents(true)) {
      const agent = harness.editor.updates.get(packaged.id);
      expect(agent).toBeDefined();

      // model: the resolved Model.Ref for the frontmatter tier token.
      const match = /^\{\{(TIER_[A-Z]+)\}\}$/.exec(packaged.model);
      if (!match) {
        throw new Error(`${packaged.source} model is not a tier token`);
      }
      const resolvedValue = resolvedDefault.models[match[1]];
      const [providerID, ...rest] = resolvedValue.split("/");
      expect(agent!.model).toEqual({ providerID, id: rest.join("/") });

      // system: the mirrored repo body, frontmatter-free and token-free; the
      // orchestrator additionally carries the runtime workflow-config block.
      const runtimeBlock = formatRuntimeWorkflowConfig(DEFAULT_WORKFLOW_CONFIG);
      const expectedSystem =
        packaged.id === "orchestrator"
          ? `${sourceBody(packaged.source)}\n\n${runtimeBlock}`
          : sourceBody(packaged.source);
      expect(agent!.system).toBe(expectedSystem);
      expect(agent!.system).toBe(
        packaged.id === "orchestrator"
          ? `${packaged.system}\n\n${runtimeBlock}`
          : packaged.system,
      );
      expect(String(agent!.system)).not.toContain("{{");

      // description and mode straight from frontmatter (parity with repo).
      expect(agent!.description).toBe(
        sourceScalar(packaged.source, "description"),
      );
      expect(agent!.mode).toBe(sourceScalar(packaged.source, "mode"));
    }
  });

  test("(c3) nessuna description registrata e' il marcatore YAML folded", async () => {
    const harness = makeHarness({
      options: { withExtras: true },
      models: REGISTRY_FULL,
    });
    await setup(harness);

    const broken = [...harness.editor.updates.entries()]
      .filter(([, agent]) => {
        const desc = String(agent.description ?? "").trim();
        return (
          desc.startsWith(">-") || desc.startsWith("|") || desc.length < 20
        );
      })
      .map(([id]) => id);

    expect(broken).toEqual([]);
  });

  test("(c2) spot-check known tier mappings", async () => {
    const harness = makeHarness({ models: REGISTRY_FULL });
    await setup(harness);
    expect(harness.editor.updates.get("orchestrator")!.model).toEqual({
      providerID: "opencode-go",
      id: "gpt-5.6-luna",
    });
    expect(harness.editor.updates.get("developer-fixer")!.model).toEqual({
      providerID: "opencode-go",
      id: "minimax-m3",
    });
    expect(harness.editor.updates.get("code-reviewer")!.model).toEqual({
      providerID: "opencode-go",
      id: "minimax-m3",
    });
    expect(harness.editor.updates.get("explorer")!.model).toEqual({
      providerID: "ollama",
      id: "deepseek-v4.1-flash:cloud",
    });
  });

  test("(d) the primary agents are orchestrator and orchestrator-quick", async () => {
    const harness = makeHarness({
      options: { withExtras: true },
      models: REGISTRY_FULL,
    });
    await setup(harness);
    const primaries = [...harness.editor.updates.entries()].filter(
      ([, agent]) => agent.mode === "primary",
    );
    expect(primaries.map(([id]) => id).sort()).toEqual([
      "orchestrator",
      "orchestrator-quick",
    ]);
    for (const [id, agent] of harness.editor.updates) {
      if (id !== "orchestrator" && id !== "orchestrator-quick") {
        expect(agent.mode).toBe("subagent");
      }
    }
  });

  test("(e) a pre-existing same-id agent is skipped (user config wins)", async () => {
    const harness = makeHarness({
      models: REGISTRY_FULL,
      seededAgents: ["oracle"],
    });
    await setup(harness);
    expect(harness.editor.updateIds).toHaveLength(15);
    expect(harness.editor.updateIds).not.toContain("oracle");
    expect(harness.editor.updates.has("oracle")).toBe(false);
  });
});

describe("agent registration (options)", () => {
  test("(g) placeholder preset rejects with TierConfigError and no updates", async () => {
    const harness = makeHarness({
      options: { preset: "generic" },
      models: REGISTRY_FULL,
    });
    let error: unknown;
    try {
      await setup(harness);
    } catch (thrown) {
      error = thrown;
    }
    await Promise.resolve();
    expect(error).toBeInstanceOf(TierConfigError);
    expect(harness.editor.updateIds).toHaveLength(0);
  });

  test("(h) editor.default is never called", async () => {
    const harness = makeHarness({ models: REGISTRY_FULL });
    await setup(harness);
    expect(harness.editor.defaultCount()).toBe(0);
  });
});

describe("model availability signaling", () => {
  test("(f) a missing tier model warns once with prefix, tier and model; setup resolves", async () => {
    const harness = makeHarness({
      models: [
        { providerID: "opencode-go", id: "gpt-5.6-luna" },
        { providerID: "opencode-go", id: "kimi-k3" },
        { providerID: "opencode-go", id: "minimax-m3" },
        // ollama provider absent → TIER_FAST unavailable
      ],
    });
    const captured = captureWarn();
    try {
      await setup(harness); // must NOT throw
    } finally {
      captured.restore();
    }
    expect(harness.editor.updateIds.sort()).toEqual(AGENT_IDS);
    const fastWarnings = captured.warnings.filter((message) =>
      message.includes("TIER_FAST"),
    );
    expect(fastWarnings).toHaveLength(1);
    expect(fastWarnings[0]).toContain("[opencode-orchestrator-kit]");
    expect(fastWarnings[0]).toContain("ollama/deepseek-v4.1-flash:cloud");
    expect(fastWarnings[0]).toContain("default");
  });

  test("(f2) empty registry emits exactly one warning, no per-tier spam", async () => {
    const harness = makeHarness({ models: [] });
    const captured = captureWarn();
    try {
      await setup(harness);
    } finally {
      captured.restore();
    }
    expect(harness.editor.updateIds).toHaveLength(16);
    expect(captured.warnings).toHaveLength(1);
    expect(captured.warnings[0]).toContain("[opencode-orchestrator-kit]");
    expect(captured.warnings[0]).toContain("empty");
  });
});

describe("agent registration (permissions, Phase 5)", () => {
  test("(i) every registered agent carries the packaged V2 rules", async () => {
    const harness = makeHarness({
      options: { withExtras: true },
      models: REGISTRY_FULL,
    });
    await setup(harness);
    for (const packaged of collectPackagedAgents(true)) {
      const registered = harness.editor.updates.get(packaged.id);
      expect(registered).toBeDefined();
      expect(registered!.permissions).toEqual(packaged.permissions);
    }
  });

  test("(j) orchestrator cannot edit application code but keeps session-memory writes", async () => {
    const harness = makeHarness({ models: REGISTRY_FULL });
    await setup(harness);
    const rules = harness.editor.updates.get("orchestrator")!
      .permissions as PermissionRule[];
    expect(resolveEffect(rules, "edit", "src/app.ts")).toBe("deny");
    expect(resolveEffect(rules, "edit", ".context/progress.md")).toBe("allow");
    expect(resolveEffect(rules, "edit", ".context/decisions.md")).toBe("allow");
    expect(resolveEffect(rules, "shell", "git status --short")).toBe("allow");
    expect(resolveEffect(rules, "shell", "rm -rf .")).toBe("deny");
    expect(resolveEffect(rules, "webfetch", "https://example.com")).toBe(
      "deny",
    );
  });

  test("(k) only plan-writer may edit under the board root", async () => {
    const harness = makeHarness({
      options: { withExtras: true },
      models: REGISTRY_FULL,
    });
    await setup(harness);
    for (const [id, agent] of harness.editor.updates) {
      const effect = resolveEffect(
        agent.permissions as PermissionRule[],
        "edit",
        "plan/qa/13-example.md",
      );
      expect(`${id}=${effect}`).toBe(
        id === "plan-writer" ? "plan-writer=allow" : `${id}=deny`,
      );
    }
  });
});
