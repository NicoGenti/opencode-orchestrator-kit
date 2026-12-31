/**
 * tests/grilling-intake.test.ts — release 1.7.0 F1a grilling protocol.
 *
 * Pins the Phase 1 (F1a) slice of the grilling intake:
 *   - the `## Grilling protocol` section added to skills/workflow-intake/SKILL.md
 *     (design tree, frontier, one `question` call per round carrying
 *     `questions[]`, numbered header ≤ 30 chars, 2–4 options, `(Recommended)`
 *     first, `multiple: true` only for combinable answers, plain-text
 *     fallback);
 *   - the adaptive NONE/LIGHT/DEEP depth rule with grilling.lightRounds /
 *     grilling.deepMaxRounds and the cap-then-restate fallback;
 *   - the wiring order: grilling rounds, then restatement + explicit
 *     confirmation before any `subagent` call, with settled answers appended
 *     append-only to the session shard's decisions.md and the restated spec
 *     not persisted;
 *   - the template defaults in templates/workflow.config.json;
 *   - the docs/CONFIGURATION.md Grilling subsection and the docs/ARCHITECTURE.md
 *     intake box;
 *   - a negative pin that grilling introduces no numeric score.
 *
 * Pins the F1b orchestrator slice too (release 1.7.0): the `question: allow`
 * permission and both grilling pointers (intake section and restatement line),
 * plus the 29,200-char orchestrator prompt cap.
 *
 * Static prompt/doc pins only: no runtime code exists for grilling in this
 * phase (the runtime workflow-config loader is Phase 4).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { parseFrontmatterMap } from "../plugin/src/frontmatter-map.ts";

const REPO_ROOT = join(import.meta.dir, "..");

/** Same normalization as intake-triage: compare content, not the CRLF host. */
const readNormalized = (relPath: string): string =>
  readFileSync(join(REPO_ROOT, relPath), "utf-8")
    .split(String.fromCharCode(13))
    .join("");

/** Body of one Markdown heading, up to the next heading of any level. */
const sectionOf = (source: string, heading: string): string => {
  const start = source.indexOf(heading);
  if (start === -1) return "";
  const body = source.slice(start + heading.length);
  const next = body.search(/^#{1,6} /m);
  return next === -1 ? body : body.slice(0, next);
};

/** Slice between two headings (the second heading excluded). */
const between = (source: string, from: string, to: string): string => {
  const start = source.indexOf(from);
  if (start === -1) return "";
  const end = source.indexOf(to, start + from.length);
  return end === -1 ? source.slice(start) : source.slice(start, end);
};

const SKILL = readNormalized("skills/workflow-intake/SKILL.md");
const DOCS = readNormalized("docs/CONFIGURATION.md");
const ARCH = readNormalized("docs/ARCHITECTURE.md");
const ORCH = readNormalized("agents/orchestrator.md");

const SKILL_DESCRIPTION = SKILL.slice(0, SKILL.indexOf("\n---", 4)).replace(
  /\s+/g,
  " ",
);
const RESTATEMENT = sectionOf(SKILL, "## Restatement protocol");
const GRILL = sectionOf(SKILL, "## Grilling protocol");
const DOCS_WORKFLOW = between(
  DOCS,
  "## Workflow intake configuration",
  "## Deterministic gates",
);
const DOCS_GRILL = sectionOf(DOCS, "### Grilling");
const ARCH_INTAKE = between(ARCH, "## Routing flow", "## Human-in-the-loop");
const SHARD = ".context/sessions/<session-id>/decisions.md";
const TEMPLATE = JSON.parse(
  readFileSync(join(REPO_ROOT, "templates/workflow.config.json"), "utf-8"),
) as Record<string, unknown>;

describe("grilling-intake — description and section placement", () => {
  test("the description names grilling rounds and keeps the pinned phrases", () => {
    expect(SKILL_DESCRIPTION).toMatch(/grilling rounds/);
    expect(SKILL_DESCRIPTION).toMatch(
      /Load only when a request is ambiguous or a routing-mode decision is needed/,
    );
    expect(SKILL_DESCRIPTION).toMatch(
      /a clear request under auto routes exactly as today, with no skill load/,
    );
  });

  test("## Grilling protocol sits after ## Restatement protocol", () => {
    const restatementAt = SKILL.indexOf("## Restatement protocol");
    const grillingAt = SKILL.indexOf("## Grilling protocol");
    expect(restatementAt).toBeGreaterThan(-1);
    expect(grillingAt).toBeGreaterThan(restatementAt);
  });

  test("the restatement section text stays intact", () => {
    expect(RESTATEMENT).toContain(
      "Restate the request in ONE short paragraph as an explicit spec",
    );
    expect(RESTATEMENT).toContain(
      "wait for explicit confirmation BEFORE any `subagent` call",
    );
    expect(RESTATEMENT).toContain(
      "The restated spec itself is not persisted; the session shard's `progress.md` keeps task state only.",
    );
  });
});

describe("grilling-intake — protocol terms", () => {
  test("the skill carries a ## Grilling protocol section", () => {
    expect(GRILL.length).toBeGreaterThan(0);
  });

  test("design tree worked in rounds; frontier = settled prerequisites", () => {
    expect(GRILL).toMatch(/\*\*design tree\*\*/);
    expect(GRILL).toMatch(/worked in rounds/);
    expect(GRILL).toMatch(
      /\*\*frontier\*\* is every decision whose prerequisites are already settled/,
    );
  });

  test("exactly ONE question call per round carries questions[]", () => {
    expect(GRILL).toMatch(/exactly ONE `question` call per round/);
    expect(GRILL).toContain("`questions[]`");
    expect(GRILL).toContain("do not act in between");
  });

  test("numbered header ≤ 30 chars and 2–4 concrete options", () => {
    expect(GRILL).toMatch(/`header` — a short numbered title/);
    expect(GRILL).toMatch(/max 30 chars/);
    expect(GRILL).toMatch(/`options` — 2–4 concrete choices/);
  });

  test("recommended answer first, label suffixed (Recommended)", () => {
    expect(GRILL).toMatch(
      /recommended answer FIRST, its label suffixed `\(Recommended\)`/,
    );
  });

  test("multiple: true only when several answers can validly combine", () => {
    expect(GRILL).toMatch(/`multiple: true` ONLY when several answers/);
    expect(GRILL).toMatch(/otherwise leave it single-choice/);
  });

  test("plain-text fallback when the question tool is unavailable", () => {
    expect(GRILL).toMatch(/\*\*Fallback:\*\* if the `question` tool/);
    expect(GRILL).toMatch(/fall back to plain text for that round/);
  });
});

describe("grilling-intake — adaptive depth and wiring", () => {
  test("the ambiguous-request trigger selects NONE/LIGHT/DEEP depth", () => {
    expect(GRILL).toMatch(/When the ambiguous-request trigger fires/);
    expect(GRILL).toMatch(/\| `NONE` \| no grilling/);
    expect(GRILL).toMatch(
      /\| `LIGHT` \| one round \(`grilling\.lightRounds`, default `1`\)/,
    );
    expect(GRILL).toMatch(
      /\| `DEEP` \| rounds until the frontier is empty, capped at `grilling\.deepMaxRounds` \(default `4`\)/,
    );
  });

  test("DEEP caps then restates with the remaining assumptions stated", () => {
    expect(GRILL).toMatch(
      /at the cap, stop and restate with the remaining assumptions stated/,
    );
  });

  test("grilling runs before restatement and explicit confirmation", () => {
    expect(GRILL).toMatch(/BEFORE the restatement below/);
    const restateAt = GRILL.indexOf("run the `## Restatement protocol`");
    const confirmAt = GRILL.indexOf(
      "explicit confirmation BEFORE any `subagent` call",
    );
    expect(restateAt).toBeGreaterThan(-1);
    expect(confirmAt).toBeGreaterThan(restateAt);
  });

  test("settled answers append append-only to the session shard decisions.md", () => {
    expect(GRILL).toMatch(
      /Settled answers are appended append-only to the session shard's `decisions\.md`/,
    );
    expect(GRILL).toContain(SHARD);
    expect(GRILL).toMatch(
      /the legacy `\.context\/decisions\.md` is written only without a session id, never with one/,
    );
  });

  test("the restated spec is still not persisted", () => {
    expect(GRILL).toMatch(/The restated spec itself is still not persisted/);
  });

  test("grilling.enabled defaults true; false skips; keys sit by workflow.mode", () => {
    expect(GRILL).toMatch(/`grilling\.enabled` \(default `true`\)/);
    expect(GRILL).toMatch(/`false` skips grilling entirely/);
    expect(GRILL).toMatch(
      /The keys live in `\.opencode\/workflow\.config\.json` beside `workflow\.mode`/,
    );
    expect(GRILL).toContain("templates/workflow.config.json");
    expect(GRILL).toMatch(/same precedence rule as `## workflow\.mode`/);
  });
});

describe("grilling-intake — template defaults", () => {
  test("the template carries the grilling defaults beside workflow and telemetry", () => {
    expect(Object.keys(TEMPLATE).sort()).toEqual([
      "grilling",
      "triageTelemetry",
      "workflow",
    ]);
    expect(TEMPLATE.workflow).toEqual({ mode: "auto" });
    expect(TEMPLATE.triageTelemetry).toEqual({ enabled: false });
    expect(TEMPLATE.grilling).toEqual({
      enabled: true,
      lightRounds: 1,
      deepMaxRounds: 4,
    });
  });

  test("the grilling object has exactly the three documented keys", () => {
    const grilling = TEMPLATE.grilling as Record<string, unknown>;
    expect(Object.keys(grilling).sort()).toEqual([
      "deepMaxRounds",
      "enabled",
      "lightRounds",
    ]);
  });
});

describe("grilling-intake — docs and architecture", () => {
  test("the docs workflow schema gains the grilling object", () => {
    expect(DOCS_WORKFLOW).toMatch(/"grilling": \{/);
    expect(DOCS_WORKFLOW).toMatch(/"enabled": true/);
    expect(DOCS_WORKFLOW).toMatch(/"lightRounds": 1/);
    expect(DOCS_WORKFLOW).toMatch(/"deepMaxRounds": 4/);
  });

  test("the ### Grilling subsection describes protocol, depth, shard and keys", () => {
    expect(DOCS_GRILL.length).toBeGreaterThan(0);
    expect(DOCS_GRILL).toMatch(/design tree worked in rounds/);
    expect(DOCS_GRILL).toMatch(/ONE `question` call/);
    expect(DOCS_GRILL).toContain("`questions[]`");
    expect(DOCS_GRILL).toContain("`(Recommended)`");
    expect(DOCS_GRILL).toContain("`multiple: true`");
    expect(DOCS_GRILL).toMatch(/fall back to plain text/);
    expect(DOCS_GRILL).toMatch(/grilling\.lightRounds`, default `1`/);
    expect(DOCS_GRILL).toMatch(/grilling\.deepMaxRounds` \(default `4`\)/);
    expect(DOCS_GRILL).toContain(SHARD);
    expect(DOCS_GRILL).toMatch(/append-only/);
    expect(DOCS_GRILL).toMatch(/restated spec is still not persisted/);
    expect(DOCS_GRILL).toMatch(/grilling\.enabled` \(default `true`\)/);
  });

  test("the docs keep the precedence text and carry the Phase 4 runtime loader", () => {
    expect(DOCS_WORKFLOW).toMatch(/File value > built-in default\./);
    expect(DOCS_WORKFLOW).not.toMatch(/no runtime loader/i);
    expect(DOCS_WORKFLOW).toContain("plugin/src/workflow-config.ts");
    expect(DOCS_WORKFLOW).toContain("## Runtime workflow config");
  });

  test("the ARCHITECTURE intake box shows grilling then restate + confirm", () => {
    expect(ARCH_INTAKE).toMatch(/grilling rounds via question/);
    expect(ARCH_INTAKE).toMatch(/NONE\/LIGHT\/DEEP depth/);
    expect(ARCH_INTAKE).toMatch(
      /restate \+ explicit confirmation before routing/,
    );
    expect(ARCH_INTAKE).toContain("clear → unchanged path, no skill load");
    expect(ARCH_INTAKE.indexOf("grilling rounds")).toBeLessThan(
      ARCH_INTAKE.indexOf("restate + explicit confirmation"),
    );
  });
});

describe("grilling-intake — no numeric score (negative pin)", () => {
  test("grilling text never introduces a numeric score", () => {
    const SCORE =
      /\b(?:complexity\s*(?:score|rating)|grilling\s*(?:score|rating)|score)\s*[:=]\s*\d/i;
    const SCALE = /\b(?:0\s*[-–]\s*100|out of 100|\d{1,3}\s*\/\s*100)\b/i;
    const SUM = /\bweighted\s+sum\s+of\s+\d/i;
    for (const text of [GRILL, DOCS_GRILL, ARCH_INTAKE]) {
      expect(text).not.toMatch(SCORE);
      expect(text).not.toMatch(SCALE);
      expect(text).not.toMatch(SUM);
    }
  });

  test("the skill and docs state that grilling stays categorical", () => {
    expect(GRILL).toMatch(/never a numeric score/);
    expect(DOCS_GRILL).toMatch(/never introduces a numeric score/);
  });
});

describe("grilling-intake — orchestrator permission and pointers (F1b)", () => {
  const ORCH_FRONTMATTER = ORCH.slice(0, ORCH.indexOf("\n---", 4));
  const ORCH_PERMISSION = parseFrontmatterMap(
    ORCH_FRONTMATTER,
    "permission",
  ) as Record<string, unknown>;
  const ORCH_TOOLS = parseFrontmatterMap(ORCH_FRONTMATTER, "tools") as Record<
    string,
    unknown
  >;
  const ORCH_INTAKE = sectionOf(
    ORCH,
    "## Workflow intake and adaptive complexity gate",
  );
  const RESTATEMENT_POINTER =
    ORCH.split("\n").find((line) =>
      line.includes("Higher-priority instructions MUST NOT be overridden"),
    ) ?? "";

  test("permission.question is allow right after task; tools and top level unchanged", () => {
    expect(ORCH_PERMISSION.question).toBe("allow");
    const keys = Object.keys(ORCH_PERMISSION);
    expect(keys.indexOf("question")).toBe(keys.indexOf("task") + 1);
    expect(ORCH_TOOLS.question).toBeUndefined();
    expect(ORCH_PERMISSION["*"]).toBeUndefined();
  });

  test("the intake pointer names grilling rounds through question", () => {
    expect(ORCH_INTAKE).toMatch(/grilling rounds through `question`/);
    expect(ORCH_INTAKE).toMatch(
      /none for NONE, one for LIGHT, up to `grilling\.deepMaxRounds` for DEEP/,
    );
    expect(ORCH_INTAKE).toMatch(/restated spec is confirmed before routing/);
  });

  test("the restatement pointer line names grilling through question", () => {
    expect(RESTATEMENT_POINTER).toMatch(/grilling rounds through `question`/);
  });

  test("the orchestrator prompt stays within the 29,200-char cap", () => {
    expect(ORCH.length).toBeLessThanOrEqual(29_200);
  });
});
