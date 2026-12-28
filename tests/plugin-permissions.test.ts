import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { parseFrontmatterMap } from "../plugin/src/frontmatter-map.ts";
import {
  assertKitPermissionInvariants,
  kitInvariantRules,
  mapAction,
  mcpDefaultDenies,
  matchesPattern,
  normalizeResource,
  resolveEffect,
  toV2Permissions,
} from "../plugin/src/permissions.ts";
import type { PermissionRule } from "../plugin/src/permissions.ts";
import { collectPackagedAgents } from "../plugin/src/agents.ts";

const ROOT = join(import.meta.dir, "..");

/** Frontmatter block (text between the --- markers) of a repo file. */
function frontmatterOf(relPath: string): string {
  const raw = readFileSync(join(ROOT, relPath), "utf-8");
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) throw new Error(`${relPath} has no frontmatter`);
  return match[1];
}

function rulesOf(relPath: string): PermissionRule[] {
  const fm = frontmatterOf(relPath);
  return toV2Permissions(
    parseFrontmatterMap(fm, "permission"),
    parseFrontmatterMap(fm, "tools"),
  );
}

const FM_INLINE = [
  "description: x",
  "mode: primary",
  'permission: {"subagent":"allow","read":"allow","patch":"deny","bash":{"*":"deny","ls *":"allow"},"write":{".context/progress.md":"allow","*":"deny"}}',
].join("\n");

describe("frontmatter map reader (YAML subset + inline JSON)", () => {
  test("reads an inline JSON map", () => {
    expect(parseFrontmatterMap(FM_INLINE, "permission")).toEqual({
      subagent: "allow",
      read: "allow",
      patch: "deny",
      bash: { "*": "deny", "ls *": "allow" },
      write: { ".context/progress.md": "allow", "*": "deny" },
    });
  });

  test("reads a nested block map and coerces booleans", () => {
    const fm = [
      "tools:",
      "  read: true",
      "  write: false",
      "permission:",
      "  bash:",
      '    "*": deny',
      "    ls *: allow",
    ].join("\n");
    expect(parseFrontmatterMap(fm, "tools")).toEqual({
      read: true,
      write: false,
    });
    expect(parseFrontmatterMap(fm, "permission")).toEqual({
      bash: { "*": "deny", "ls *": "allow" },
    });
  });

  test("keeps a colon inside a shell pattern key", () => {
    const fm = [
      "permission:",
      "  bash:",
      '    "*": deny',
      "    pnpm test:*: allow",
    ].join("\n");
    expect(parseFrontmatterMap(fm, "permission")).toEqual({
      bash: { "*": "deny", "pnpm test:*": "allow" },
    });
  });

  test("rejects an unparsable block line", () => {
    const fm = ["permission:", "  this is not yaml"].join("\n");
    expect(() => parseFrontmatterMap(fm, "permission")).toThrow(/cannot parse/);
  });

  test("returns undefined when the key is absent", () => {
    expect(parseFrontmatterMap("mode: primary", "permission")).toBeUndefined();
  });
});

describe("V1 -> V2 translation", () => {
  test("orchestrator (YAML, V1 task name) translates to exactly the expected rule list", () => {
    expect(rulesOf("agents/orchestrator.md")).toEqual([
      { action: "code-review-graph_*", resource: "*", effect: "deny" },
      { action: "subagent", resource: "*", effect: "allow" },
      { action: "question", resource: "*", effect: "allow" },
      { action: "todowrite", resource: "*", effect: "allow" },
      { action: "read", resource: "*", effect: "allow" },
      { action: "glob", resource: "*", effect: "allow" },
      { action: "grep", resource: "*", effect: "allow" },
      {
        action: "code-review-graph_get_minimal_context_tool",
        resource: "*",
        effect: "allow",
      },
      { action: "webfetch", resource: "*", effect: "deny" },
      { action: "edit", resource: "*", effect: "deny" },
      { action: "edit", resource: ".context/progress.md", effect: "allow" },
      {
        action: "edit",
        resource: ".context/sessions/*/progress.md",
        effect: "allow",
      },
      {
        action: "edit",
        resource: ".context/comprehension/*.md",
        effect: "allow",
      },
      {
        action: "edit",
        resource: ".context/comprehension-log.md",
        effect: "allow",
      },
      {
        action: "edit",
        resource: ".context/sessions/*/comprehension-log.md",
        effect: "allow",
      },
      {
        action: "edit",
        resource: ".context/research-dataset.jsonl",
        effect: "allow",
      },
      {
        action: "edit",
        resource: ".context/sessions/*/research-dataset.jsonl",
        effect: "allow",
      },
      {
        action: "edit",
        resource: ".context/triage-dataset.jsonl",
        effect: "allow",
      },
      {
        action: "edit",
        resource: ".context/sessions/*/triage-dataset.jsonl",
        effect: "allow",
      },
      { action: "edit", resource: "plan/*.md", effect: "deny" },
      { action: "edit", resource: ".context/decisions.md", effect: "allow" },
      {
        action: "edit",
        resource: ".context/sessions/*/decisions.md",
        effect: "allow",
      },
      { action: "edit", resource: ".context/issues.md", effect: "allow" },
      {
        action: "edit",
        resource: ".context/sessions/*/issues.md",
        effect: "allow",
      },
      { action: "shell", resource: "*", effect: "deny" },
      { action: "shell", resource: "git status *", effect: "allow" },
      { action: "shell", resource: "git diff *", effect: "allow" },
      { action: "shell", resource: "git log *", effect: "allow" },
      { action: "shell", resource: "git show *", effect: "allow" },
      { action: "shell", resource: "ls *", effect: "allow" },
      { action: "shell", resource: "cat *", effect: "allow" },
      { action: "skill", resource: "*", effect: "deny" },
      { action: "skill", resource: "comprehension-workflow", effect: "allow" },
      { action: "skill", resource: "workflow-intake", effect: "allow" },
      { action: "skill", resource: "web-*", effect: "allow" },
      { action: "skill", resource: "project-*", effect: "allow" },
    ]);
  });

  test("plan-writer (block YAML) folds write+edit into one edit bucket", () => {
    expect(rulesOf("agents/plan-writer.md")).toEqual([
      { action: "code-review-graph_*", resource: "*", effect: "deny" },
      { action: "edit", resource: "*", effect: "deny" },
      { action: "edit", resource: "plan/*.md", effect: "allow" },
      { action: "webfetch", resource: "*", effect: "deny" },
      { action: "shell", resource: "*", effect: "deny" },
      {
        action: "shell",
        resource: "python *plan-board.py *",
        effect: "allow",
      },
      {
        action: "shell",
        resource: "python3 *plan-board.py *",
        effect: "allow",
      },
      {
        action: "shell",
        resource: "py -3 *plan-board.py *",
        effect: "allow",
      },
      { action: "shell", resource: "ls *", effect: "allow" },
      { action: "shell", resource: "cat *", effect: "allow" },
      {
        action: "shell",
        resource: "rm .context/plan-body-*.md",
        effect: "allow",
      },
      { action: "subagent", resource: "*", effect: "deny" },
      { action: "skill", resource: "*", effect: "deny" },
    ]);
  });

  test("a top-level `*` key becomes the global fallback emitted first", () => {
    const rules = rulesOf("agents/security.md");
    expect(rules[0]).toEqual({
      action: "code-review-graph_*",
      resource: "*",
      effect: "deny",
    });
    expect(rules[1]).toEqual({ action: "*", resource: "*", effect: "deny" });
    expect(rules[2]).toEqual({
      action: "read",
      resource: "*",
      effect: "allow",
    });
  });

  test("`tools: {x: false}` becomes a blanket deny emitted before permission rules", () => {
    const rules = toV2Permissions(
      { read: "allow", bash: { "*": "deny", "ls *": "allow" } },
      { write: false, read: true },
    );
    expect(rules[0]).toEqual({
      action: "code-review-graph_*",
      resource: "*",
      effect: "deny",
    });
    expect(rules[1]).toEqual({
      action: "edit",
      resource: "*",
      effect: "deny",
    });
    expect(rules[2]).toEqual({
      action: "read",
      resource: "*",
      effect: "allow",
    });
    expect(rules).toHaveLength(5);
  });

  test("collapses V1 globstar segments (V2 `*` already crosses `/`)", () => {
    expect(normalizeResource("plan/**/*.md")).toBe("plan/*.md");
    expect(normalizeResource(".context/comprehension/**/*.md")).toBe(
      ".context/comprehension/*.md",
    );
    expect(normalizeResource("**/*.env")).toBe("*.env");
    expect(normalizeResource("pnpm test:*")).toBe("pnpm test:*");
  });

  test("rejects a non-effect permission value", () => {
    expect(() => toV2Permissions({ read: "yes" }, undefined)).toThrow(
      /allow\|ask\|deny/,
    );
  });
});

describe("V2 wildcard matcher", () => {
  test("`*` matches across slashes and `?` matches one character", () => {
    expect(matchesPattern("plan/*.md", "plan/x.md")).toBe(true);
    expect(matchesPattern("plan/*.md", "plan/qa/deep/x.md")).toBe(true);
    expect(matchesPattern("plan/*.md", "plans/x.md")).toBe(false);
    expect(matchesPattern("g?t status *", "git status --short")).toBe(true);
  });

  test("matching is case-insensitive", () => {
    expect(matchesPattern("plan/*.md", "Plan/Draft/X.MD")).toBe(true);
  });

  test("resolveEffect is last-match-wins with an `allow` default", () => {
    const rules: PermissionRule[] = [
      { action: "edit", resource: "*", effect: "deny" },
      { action: "edit", resource: ".context/*.md", effect: "allow" },
    ];
    expect(resolveEffect(rules, "edit", "src/app.ts")).toBe("deny");
    expect(resolveEffect(rules, "edit", ".context/progress.md")).toBe("allow");
    expect(resolveEffect(rules, "read", "src/app.ts")).toBe("allow");
  });
});

describe("kit permission invariants", () => {
  test("kitInvariantRules denies the board root to every agent but plan-writer", () => {
    expect(kitInvariantRules("plan-writer")).toEqual([]);
    expect(kitInvariantRules("developer-fixer")).toEqual([
      { action: "edit", resource: "plan/*.md", effect: "deny" },
    ]);
  });

  test("the composed orchestrator rules deny application code", () => {
    const rules = [
      ...rulesOf("agents/orchestrator.md"),
      ...kitInvariantRules("orchestrator"),
    ];
    expect(() =>
      assertKitPermissionInvariants("orchestrator", rules),
    ).not.toThrow();
    expect(resolveEffect(rules, "edit", "src/app.ts")).toBe("deny");
    expect(resolveEffect(rules, "edit", "plan/qa/13-example.md")).toBe("deny");
    expect(resolveEffect(rules, "edit", ".context/progress.md")).toBe("allow");
  });

  test("assertKitPermissionInvariants throws when the board deny is missing", () => {
    const rules = [
      ...rulesOf("agents/developer-fixer.md"),
      ...kitInvariantRules("developer-fixer"),
    ];
    expect(() =>
      assertKitPermissionInvariants("developer-fixer", rules),
    ).not.toThrow();
    expect(() =>
      assertKitPermissionInvariants(
        "developer-fixer",
        rules.filter((r) => r.resource !== "plan/*.md"),
      ),
    ).toThrow(/permission invariant violated/);
  });

  test("plan-writer keeps the board root and denies application code", () => {
    const rules = [
      ...rulesOf("agents/plan-writer.md"),
      ...kitInvariantRules("plan-writer"),
    ];
    expect(() =>
      assertKitPermissionInvariants("plan-writer", rules),
    ).not.toThrow();
    expect(resolveEffect(rules, "edit", "plan/qa/13-example.md")).toBe("allow");
    expect(resolveEffect(rules, "edit", "src/app.ts")).toBe("deny");
  });

  test("a missing shell, skill, or subagent catch-all is rejected", () => {
    const base: PermissionRule[] = [
      ...mcpDefaultDenies(),
      { action: "edit", resource: "plan/*.md", effect: "deny" },
      { action: "shell", resource: "*", effect: "deny" },
      { action: "skill", resource: "*", effect: "deny" },
      { action: "subagent", resource: "*", effect: "deny" },
    ];
    expect(() =>
      assertKitPermissionInvariants("developer-fixer", base),
    ).not.toThrow();
    for (const action of ["shell", "skill", "subagent"] as const) {
      const stripped = base.filter((rule) => rule.action !== action);
      expect(() =>
        assertKitPermissionInvariants("developer-fixer", stripped),
      ).toThrow(new RegExp(`no catch-all rule for '${action}'`));
    }
  });

  test("a global deny counts as the catch-all for shell, skill, and subagent", () => {
    const rules: PermissionRule[] = [
      { action: "*", resource: "*", effect: "deny" },
      { action: "edit", resource: "plan/*.md", effect: "deny" },
    ];
    expect(() =>
      assertKitPermissionInvariants("security", rules),
    ).not.toThrow();
  });

  test("an allow catch-all for shell is rejected", () => {
    const rules: PermissionRule[] = [
      { action: "edit", resource: "plan/*.md", effect: "deny" },
      { action: "shell", resource: "*", effect: "allow" },
      { action: "skill", resource: "*", effect: "deny" },
      { action: "subagent", resource: "*", effect: "deny" },
    ];
    expect(() => assertKitPermissionInvariants("explorer", rules)).toThrow(
      /catch-all is 'allow'/,
    );
  });

  test("only the orchestrator may spawn developer-fixer", () => {
    const denied: PermissionRule[] = [
      ...mcpDefaultDenies(),
      { action: "edit", resource: "*", effect: "deny" },
      { action: "shell", resource: "*", effect: "deny" },
      { action: "skill", resource: "*", effect: "deny" },
      { action: "subagent", resource: "*", effect: "deny" },
      { action: "subagent", resource: "developer-fixer", effect: "allow" },
    ];
    expect(() => assertKitPermissionInvariants("oracle", denied)).toThrow(
      /developer-fixer/,
    );
    const router: PermissionRule[] = [
      ...mcpDefaultDenies(),
      { action: "edit", resource: "*", effect: "deny" },
      { action: "shell", resource: "*", effect: "deny" },
      { action: "skill", resource: "*", effect: "deny" },
      { action: "subagent", resource: "*", effect: "allow" },
    ];
    expect(() =>
      assertKitPermissionInvariants("orchestrator", router),
    ).not.toThrow();
    expect(resolveEffect(router, "subagent", "developer-fixer")).toBe("allow");
  });
});

describe("packaged agent manifest permissions", () => {
  test("every packaged agent carries composed V2 rules and passes the invariants", () => {
    const agents = collectPackagedAgents(true);
    expect(agents).toHaveLength(18);
    for (const agent of agents) {
      expect(agent.permissions.length).toBeGreaterThan(0);
      expect(() =>
        assertKitPermissionInvariants(agent.id, agent.permissions),
      ).not.toThrow();
    }
  });

  test("orchestrator ends with the board-root deny and cannot edit application code", () => {
    const orchestrator = collectPackagedAgents(false).find(
      (a) => a.id === "orchestrator",
    );
    expect(orchestrator).toBeDefined();
    const rules = orchestrator!.permissions;
    expect(rules).toHaveLength(37);
    expect(rules[rules.length - 1]).toEqual({
      action: "edit",
      resource: "plan/*.md",
      effect: "deny",
    });
    expect(resolveEffect(rules, "edit", "src/app.ts")).toBe("deny");
    expect(resolveEffect(rules, "edit", ".context/progress.md")).toBe("allow");
  });

  test("orchestrator-quick is a router: subagent allow, application edit deny, plan board deny", () => {
    const rules = [
      ...rulesOf("agents/orchestrator-quick.md"),
      ...kitInvariantRules("orchestrator-quick"),
    ];
    expect(() =>
      assertKitPermissionInvariants("orchestrator-quick", rules),
    ).not.toThrow();
    expect(resolveEffect(rules, "subagent", "developer-fixer")).toBe("allow");
    expect(resolveEffect(rules, "edit", "src/app.ts")).toBe("deny");
    expect(resolveEffect(rules, "edit", "plan/qa/13-example.md")).toBe("deny");
    // V1 `write` is translated to the V2 `edit` action by the translator.
    expect(resolveEffect(rules, mapAction("write"), "anything.ts")).toBe(
      "deny",
    );
  });

  test("source frontmatter alone denies the plan board except for plan-writer", () => {
    const dirs = ["agents", "extras"] as const;
    const files = dirs.flatMap((dir) =>
      readdirSync(join(ROOT, dir))
        .filter((name) => name.endsWith(".md"))
        .map((name) => `${dir}/${name}`),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const rel of files) {
      const id = rel.slice(rel.lastIndexOf("/") + 1, -3);
      const effect = resolveEffect(
        rulesOf(rel),
        "edit",
        "plan/qa/13-example.md",
      );
      expect(`${id}=${effect}`).toBe(
        id === "plan-writer" ? "plan-writer=allow" : `${id}=deny`,
      );
    }
  });

  test("plan-writer is the only agent allowed to edit plan files", () => {
    for (const agent of collectPackagedAgents(true)) {
      const effect = resolveEffect(
        agent.permissions,
        "edit",
        "plan/qa/13-example.md",
      );
      expect(`${agent.id}=${effect}`).toBe(
        agent.id === "plan-writer" ? "plan-writer=allow" : `${agent.id}=deny`,
      );
    }
  });

  test("profiler writes only its own shard and has no legacy .context allow (34 rules)", () => {
    const profiler = collectPackagedAgents(true).find(
      (a) => a.id === "profiler",
    );
    expect(profiler).toBeDefined();
    const rules = profiler!.permissions;
    expect(rules).toHaveLength(34);
    expect(
      resolveEffect(
        rules,
        "edit",
        ".context/sessions/ses_fixture_alpha/progress.md",
      ),
    ).toBe("allow");
    expect(resolveEffect(rules, "edit", ".context/progress.md")).toBe("deny");
  });
});

describe("MCP default deny — le allowlist dichiarate sono reali", () => {
  const CRG = "code-review-graph";
  const declared = (rel: string, tool: string, expected: "allow" | "deny") => {
    expect(resolveEffect(rulesOf(rel), `${CRG}_${tool}`, "*")).toBe(expected);
  };
  test("ogni agente nega apply_refactor_tool", () => {
    for (const rel of [
      "agents/orchestrator.md",
      "agents/planner.md",
      "agents/developer-fixer.md",
      "agents/test-engineer.md",
      "agents/profiler.md",
    ]) {
      declared(rel, "apply_refactor_tool", "deny");
    }
  });
  test("ogni agente nega get_review_context_tool se non dichiarato", () => {
    for (const rel of [
      "agents/orchestrator.md",
      "agents/planner.md",
      "agents/profiler.md",
    ]) {
      declared(rel, "get_review_context_tool", "deny");
    }
  });
  test("developer-fixer: allow solo i due dichiarati, deny il resto", () => {
    for (const t of ["get_impact_radius_tool", "get_review_context_tool"])
      declared("agents/developer-fixer.md", t, "allow");
    for (const t of [
      "apply_refactor_tool",
      "build_or_update_graph_tool",
      "semantic_search_nodes_tool",
      "get_architecture_overview_tool",
      "get_minimal_context_tool",
      "query_graph_tool",
    ])
      declared("agents/developer-fixer.md", t, "deny");
  });
  test("test-engineer: allow solo i due dichiarati, deny il resto", () => {
    for (const t of ["get_impact_radius_tool", "get_review_context_tool"])
      declared("agents/test-engineer.md", t, "allow");
    for (const t of [
      "apply_refactor_tool",
      "build_or_update_graph_tool",
      "semantic_search_nodes_tool",
      "get_architecture_overview_tool",
      "get_minimal_context_tool",
      "query_graph_tool",
    ])
      declared("agents/test-engineer.md", t, "deny");
  });
  test("planner: allow solo i tre dichiarati, deny il resto", () => {
    for (const t of [
      "get_architecture_overview_tool",
      "get_impact_radius_tool",
      "semantic_search_nodes_tool",
    ])
      declared("agents/planner.md", t, "allow");
    for (const t of [
      "get_review_context_tool",
      "get_minimal_context_tool",
      "query_graph_tool",
      "apply_refactor_tool",
      "build_or_update_graph_tool",
    ])
      declared("agents/planner.md", t, "deny");
  });
  test("explorer: allow solo i quattro dichiarati, deny il resto", () => {
    for (const t of [
      "get_minimal_context_tool",
      "query_graph_tool",
      "semantic_search_nodes_tool",
      "get_architecture_overview_tool",
    ])
      declared("agents/explorer.md", t, "allow");
    declared("agents/explorer.md", "build_or_update_graph_tool", "deny");
    declared("agents/explorer.md", "apply_refactor_tool", "deny");
  });
  test("code-reviewer: allow i tre dichiarati, deny il resto", () => {
    for (const t of [
      "detect_changes_tool",
      "get_review_context_tool",
      "get_impact_radius_tool",
    ])
      declared("agents/code-reviewer.md", t, "allow");
    declared("agents/code-reviewer.md", "build_or_update_graph_tool", "allow");
    declared("agents/code-reviewer.md", "apply_refactor_tool", "deny");
  });
  test("security: allow i tre dichiarati, deny apply_refactor, execute raggiungibile", () => {
    for (const t of [
      "get_impact_radius_tool",
      "get_hub_nodes_tool",
      "get_bridge_nodes_tool",
    ])
      declared("agents/security.md", t, "allow");
    declared("agents/security.md", "apply_refactor_tool", "deny");
    // Issue #172 phase 2 — the declared CRG tools are reached only inside
    // `execute` (Code Mode); without this allow the global `"*": deny`
    // fallback made them unreachable.
    expect(resolveEffect(rulesOf("agents/security.md"), "execute", "*")).toBe(
      "allow",
    );
  });
  test("orchestrator: solo get_minimal_context_tool, nessun tool che scrive", () => {
    declared("agents/orchestrator.md", "get_minimal_context_tool", "allow");
    declared("agents/orchestrator.md", "build_or_update_graph_tool", "deny");
    declared("agents/orchestrator.md", "apply_refactor_tool", "deny");
  });
  test("gli agenti CRG dichiarano la regola MUST-when-available", () => {
    for (const rel of [
      "agents/explorer.md",
      "agents/code-reviewer.md",
      "agents/security.md",
      "agents/developer-fixer.md",
      "agents/test-engineer.md",
      "agents/planner.md",
    ]) {
      const body = readFileSync(join(ROOT, rel), "utf-8");
      expect(body).toContain("Treat CRG as configured when either");
      expect(body).toContain("CRG is a MUST for the trigger below");
      expect(body).toContain("without concluding CRG is not configured");
      expect(body).toContain('tools["code-review-graph"].');
    }
  });
  test("nessun agente CRG conserva la formulazione facoltativa", () => {
    for (const rel of [
      "agents/explorer.md",
      "agents/code-reviewer.md",
      "agents/security.md",
      "agents/developer-fixer.md",
      "agents/test-engineer.md",
      "agents/planner.md",
    ]) {
      const body = readFileSync(join(ROOT, rel), "utf-8");
      expect(body).not.toContain("CRG is optional infrastructure");
      expect(body).not.toContain("on doubt, skip");
      expect(body).not.toContain("MAY-level accelerators");
      expect(body).not.toContain("accelerator, never a requirement");
    }
  });
  test("gli agenti CRG in forma breve dichiarano l'onere di segnalazione", () => {
    // The canonical form phrases the disclosure duty differently ("the report
    // must say so when a trigger applied but CRG was not used"), so the
    // standalone sentence below cannot match explorer.md: the negative
    // assertion pins that, and the loop keeps the clause uniform across the
    // five short-form files.
    const clause =
      "If a trigger applied and CRG was not used, say so in the report.";
    for (const rel of [
      "agents/code-reviewer.md",
      "agents/security.md",
      "agents/developer-fixer.md",
      "agents/test-engineer.md",
      "agents/planner.md",
    ]) {
      expect(readFileSync(join(ROOT, rel), "utf-8")).toContain(clause);
    }
    expect(
      readFileSync(join(ROOT, "agents/explorer.md"), "utf-8"),
    ).not.toContain(clause);
  });
  test("developer-fixer: regole d'uso del grafo dichiarate nel prompt", () => {
    const body = readFileSync(join(ROOT, "agents/developer-fixer.md"), "utf-8");
    expect(body).toContain("Treat CRG as configured when either");
    expect(body).toContain("CRG is a MUST for the trigger below");
    expect(body).toContain("without concluding CRG is not configured");
    expect(body).toContain(
      "Do not use the graph for a single-file, self-contained change.",
    );
    expect(body).toContain("Never call graph mutation tools.");
    expect(body).toContain("this agent never refreshes the graph");
  });
  test("test-engineer: regole d'uso del grafo dichiarate nel prompt", () => {
    const body = readFileSync(join(ROOT, "agents/test-engineer.md"), "utf-8");
    expect(body).toContain("Treat CRG as configured when either");
    expect(body).toContain("CRG is a MUST for the trigger below");
    expect(body).toContain("without concluding CRG is not configured");
    expect(body).toContain(
      "for a single-file, self-contained change do not use the graph",
    );
    expect(body).toContain("Never call graph mutation tools.");
    expect(body).toContain("this agent never refreshes the graph");
    expect(body).toContain("Prioritize direct tests");
    expect(body).toContain("candidate list, never as proof of coverage");
  });
  test("solo code-reviewer istruisce un refresh del grafo", () => {
    const canonical =
      "On status: not_ready / reason: stale_graph, call build_or_update_graph_tool once, retry the same entry call, then fall back silently if it is still not ready.";
    const duty =
      "You are the sole refresh owner: after your review is accepted, call `build_or_update_graph_tool` once to bring the graph to HEAD before the phase is marked complete.";
    for (const file of readdirSync(join(ROOT, "agents"))
      .filter((name) => name.endsWith(".md"))
      .sort()) {
      const body = readFileSync(join(ROOT, "agents", file), "utf-8");
      if (file === "code-reviewer.md") {
        expect(body).toContain(canonical);
        expect(body).toContain(duty);
        continue;
      }
      // The bare name subsumes the backticked form; both are pinned so a
      // future rewrite cannot reintroduce the instruction in either style.
      expect(body).not.toContain("build_or_update_graph_tool");
      expect(body).not.toContain("`build_or_update_graph_tool`");
    }
  });
});

describe("tool surface documentata per explorer e planner", () => {
  const body = (rel: string) => readFileSync(join(ROOT, rel), "utf-8");
  test("explorer: il grafo e' la PRIMA chiamata e la mappa tools e' documentata", () => {
    const t = body("agents/explorer.md");
    expect(t).toContain("When CRG is configured, it is the FIRST tool call");
    expect(t).toContain("it is the FIRST tool call of any exploration");
    expect(t).toContain('tools["code-review-graph"].get_minimal_context_tool');
    expect(t).toContain("\"Unknown tool 'shell'\"");
  });
  test("planner: dichiara l'assenza di ls/sed nativi e i limiti di shell", () => {
    const t = body("agents/planner.md");
    expect(t).toContain("You have no native `ls` and no `sed`");
    expect(t).toContain("restricted to `ls`, `cat` and read-only git commands");
  });
  test("planner: regole d'uso del grafo dichiarate nel prompt", () => {
    const t = body("agents/planner.md");
    expect(t).toContain("Treat CRG as configured when either");
    expect(t).toContain("CRG is a MUST for the trigger below");
    expect(t).toContain("without concluding CRG is not configured");
    expect(t).toContain(
      "CRG is mandatory when configured; every plan must still be completable without it.",
    );
    expect(t).toContain(
      "Never treat CRG output as ground truth: verify with `read` every file or symbol the plan will cite.",
    );
    expect(t).toContain(
      "use `semantic_search_nodes_tool` only when file names and known symbols are insufficient",
    );
    expect(t).toContain("Never call graph mutation tools.");
    expect(t).toContain("this agent never refreshes the graph");
    expect(t).toContain(
      'tools["code-review-graph"].get_architecture_overview_tool',
    );
  });
  test("planner: il workflow definisce la sotto-sezione Structural Impact", () => {
    const t = body("agents/planner.md");
    expect(t).toContain(
      "add a `### Structural Impact` sub-section under `## Scope`",
    );
    expect(t).toContain("never a tenth canonical heading");
    expect(t).toContain("primary modules and files");
    expect(t).toContain(
      "affected callers/dependents (graph-assisted, read-verified)",
    );
    expect(t).toContain("likely test surface");
    expect(t).toContain("phase order that minimizes cross-module churn");
  });
});
