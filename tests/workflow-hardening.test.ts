/**
 * tests/workflow-hardening.test.ts — v0.6.1 Cognitive Workflow Hardening
 *
 * Contract/behavioral guards for the hardening release:
 *   W1  prompt budget: one character cap per agent prompt, PROMPT_BUDGETS
 *       below (the W1 pin is the agents/orchestrator.md row)
 *   W2  on-demand loading: skill/command pointers + orchestrator skill permission
 *   W3  coach contract: 4 outcomes, DCI separated, max 1 retry, structured output
 *   W4  DCI contract: 0-2 per dimension, even denominators 2-8, no bad examples
 *   W5  recall budget: caps + retrieval-before-explanation
 *   W6  token efficiency: NONE=0, LIGHT<=2, DEEP<=4, TIER_FAST default,
 *       escalation only for ambiguity/security/architecture, max one
 *   W7  telemetry privacy: no user answers / source code, research isolation
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { parseFrontmatterMap } from "../plugin/src/frontmatter-map.ts";
import type { FrontmatterMap } from "../plugin/src/frontmatter-map.ts";
import {
  TASK_EXAMPLES,
  RECALL_EXAMPLES,
  RECALL_FIELDS,
  TASK_FIELDS,
  validateTaskEvent,
  validateRecallEvent,
} from "./contract-fields.ts";

const REPO_ROOT = join(import.meta.dir, "..");
/** Prompt budgets are character counts of the shipped text: normalise the
 * Windows checkout's CRLF so the guard measures content, not line endings
 * (CI checks out LF and would otherwise disagree with a local run). */
const readPrompt = (relPath: string): string =>
  readFileSync(join(REPO_ROOT, relPath), "utf-8")
    .split(String.fromCharCode(13))
    .join("");
const ORCH = readPrompt("agents/orchestrator.md");
const QUICK = readPrompt("agents/orchestrator-quick.md");
const COACH = readFileSync(
  join(REPO_ROOT, "agents/comprehension-coach.md"),
  "utf-8",
);
const SKILL = readFileSync(
  join(REPO_ROOT, "skills/comprehension-workflow/SKILL.md"),
  "utf-8",
);
const RECALL = readFileSync(join(REPO_ROOT, "command/recall.md"), "utf-8");
const RESEARCH = readFileSync(
  join(REPO_ROOT, "command/research-mode.md"),
  "utf-8",
);
const START = readFileSync(
  join(REPO_ROOT, "command/start-session.md"),
  "utf-8",
);

/** v0.7.0 — one budget per agent prompt: the current size plus 5%, rounded up
 *  to 100 characters. A prompt may only shrink; growing it means editing this
 *  table on purpose, in the same commit that adds the content. */
const PROMPT_BUDGETS: Record<string, number> = {
  "agents/build-helper.md": 2_800,
  // Raised from 3_600 in issue #153 P0 (sole refresh owner): 3_469 + 200
  // for the canonical refresh line - 15 trim = 3_654, and
  // ceil(3654 * 1.05 / 100) * 100 = 3_900.
  // Raised from 3_900 in issue #172 review (M2 report-disclosure clause plus
  // the M3 timeout clause in the CRG fallback): the file measured 3_943, and
  // ceil(3943 * 1.05 / 100) * 100 = 4_200.
  "agents/code-reviewer.md": 4_200,
  "agents/comprehension-coach.md": 7_500,
  "agents/deploy-helper.md": 3_300,
  // Raised from 4_300 in issue #153 phase 1 (read-only CRG allowlist and the
  // `## Optional Code Graph` section): 4_222 + 906 for the section = 5_128,
  // and ceil(5128 * 1.05 / 100) * 100 = 5_400. The short form (without the
  // review-context sentence and the call example) still measured 4_918, over
  // the old cap, so the canonical text needed the full section.
  // Raised from 5_400 in issue #172 phase 1 (MUST-when-available CRG rule in
  // the short form plus the `execute`-wrapped call example): the file measured
  // 5_440, and ceil(5440 * 1.05 / 100) * 100 = 5_800.
  "agents/developer-fixer.md": 5_800,
  "agents/explorer.md": 5_000,
  "agents/librarian.md": 2_500,
  "agents/npm-helper.md": 2_700,
  "agents/oracle.md": 3_500,
  "agents/orchestrator-quick.md": 4_200,
  // Raised from 24_000 in plan 0012 phase 1 (seams clause in the item 7 Test
  // Plan): the file measured 24_120, and
  // ceil(24120 * 1.05 / 100) * 100 = 25_400.
  // Plan 0012 phase 2 + review fixes: final measured 24_637, inside 25_400.
  // Raised from 25_400 in plan 0222 phase 2 (session-shard contract: step 0.5
  // shard load, Session Memory shard bullets, dispatch guard and lesson
  // pointer): the file measured 26_046, and
  // ceil(26046 * 1.05 / 100) * 100 = 27_400.
  // Raised from 27_400 in plan 0222 phase 6 (lesson-recall shard sources,
  // latest-dated precedence and the bootstrap rotation trigger): the file
  // measured 27_748, and ceil(27748 * 1.05 / 100) * 100 = 29_200.
  "agents/orchestrator.md": 29_200,
  "agents/plan-writer.md": 14_100,
  // Raised from 3_800 in issue #153 phase 3 (MAY-level CRG allowlist, the
  // `## Optional Code Graph` section and the `### Structural Impact` rule):
  // 3_274 + 321 for the frontmatter + 940 for the section + 288 for the
  // step-4 sentence = 4_823, and ceil(4823 * 1.05 / 100) * 100 = 5_100.
  // The minimal form (frontmatter plus the step-4 sentence, no section)
  // still measured 3_879, over the old cap.
  // Raised from 5_100 in issue #172 phase 1 (MUST-when-available CRG rule in
  // the short form plus the `execute`-wrapped call example): the file measured
  // 5_133, and ceil(5133 * 1.05 / 100) * 100 = 5_400.
  // Raised from 5_400 in plan 0012 phase 1 (seams clause in step 4): the file
  // measured 5_514, and ceil(5514 * 1.05 / 100) * 100 = 5_800.
  // Raised from 5_800 in plan 0012 phase 2 + review fixes (tracer clause and
  // conditional integrate-and-verify wording; 5_800 had only 24 headroom): the
  // file measured 5_809, and ceil(5809 * 1.05 / 100) * 100 = 6_100.
  "agents/planner.md": 6_100,
  "agents/profiler.md": 8_100,
  // Raised from 4_400 in issue #172 phase 1 (MUST-when-available CRG rule in
  // the short form): the file measured 4_426 after the reword, and
  // ceil(4426 * 1.05 / 100) * 100 = 4_700.
  "agents/security.md": 4_700,
  // Raised from 2_400 in issue #153 phase 2 (read-only CRG allowlist and the
  // `## Optional Code Graph` section): 2_199 + 1_085 for the section = 3_284,
  // and ceil(3284 * 1.05 / 100) * 100 = 3_500. The short form (without the
  // ambiguous-Scope clause and the call example) still measured 3_138, over
  // the old cap, so the canonical text needed the full section.
  // Raised from 3_500 in issue #172 phase 1 (MUST-when-available CRG rule in
  // the short form plus the `execute`-wrapped call example): the file measured
  // 3_596, and ceil(3596 * 1.05 / 100) * 100 = 3_800.
  // Rewound from 4_100 to 3_800 in the #203 review. The 4_100 raise was
  // justified with a 3_863 figure measured on a Windows CRLF checkout, but the
  // guarded measurement normalises line endings (readPrompt strips CR): the
  // prompt measured 3_791 before this change. The six git denies (`git *`, the
  // four read-only `--output*` denies, and the general `git *--output*` deny)
  // were paid for by trimming prose; the file measures 3_784, inside 3_800.
  // Raised from 3_800 in plan 0012 phase 1 (seams rule 5 of Test Rules): the
  // file measured 3_941, and ceil(3941 * 1.05 / 100) * 100 = 4_200.
  // Plan 0012 review fixes: final measured 4_140, inside 4_200.
  "agents/test-engineer.md": 4_200,
  "extras/pc-doctor.md": 2_900,
  "extras/writer.md": 5_000,
};

describe("workflow-hardening — W1 prompt budget (v0.6.1)", () => {
  for (const [relative, cap] of Object.entries(PROMPT_BUDGETS)) {
    test(`${relative} stays within its ${cap}-char prompt budget`, () => {
      expect(readPrompt(relative).length).toBeLessThanOrEqual(cap);
    });
  }

  test("orchestrator-quick keeps the kit's verification contract", () => {
    expect(QUICK).toContain("## Hand back instead of improvising");
    expect(QUICK).toContain(
      "## Delegation contract (5 fields, never free-form)",
    );
    expect(QUICK).toContain("never upgraded by inference");
  });

  test("orchestrator triages small tasks to orchestrator-quick before delegating", () => {
    expect(ORCH).toContain("### Small-task triage (before any delegation)");
    expect(ORCH).toContain("orchestrator-quick");
  });

  test("orchestrator keeps routing + classification, delegates operational details", () => {
    // Routing/classification core stays (philosophy unchanged)
    expect(ORCH).toContain(
      "### Classification (performed by the orchestrator — no coach call)",
    );
    expect(ORCH).toContain("### Delegation format (LIGHT / DEEP only)");
    expect(ORCH).toContain("### Escalation routing");
    // Operational details live in the on-demand skill
    expect(ORCH).toMatch(/comprehension-workflow/);
    expect(SKILL).toContain("## Configuration and precedence");
  });
});

describe("workflow-hardening — W2 on-demand loading", () => {
  test("orchestrator skill permission allows comprehension-workflow, web-*, and project-*", () => {
    const fm = ORCH.slice(0, ORCH.indexOf("\n---", 4));
    expect(fm).toContain('"*": deny');
    expect(fm).toContain("comprehension-workflow: allow");
    expect(fm).toContain("web-*: allow");
    expect(fm).toContain("project-*: allow");
    expect(fm).not.toContain('"skill":{');
    expect(fm).not.toContain("conductor");
  });

  test("orchestrator points LIGHT/DEEP + /recall to the skill, /recall details to the command file", () => {
    expect(ORCH).toMatch(
      /load it when running a LIGHT\/DEEP gate or `\/recall`/,
    );
    expect(ORCH).toMatch(/canonical in `command\/recall\.md`/);
    expect(SKILL).toContain("## Manual /recall");
  });
});

describe("workflow-hardening — W3 coach contract (v0.6.1)", () => {
  test("allowed outcomes are exactly PASS | RETRY | NEEDS_REVIEW | SKIPPED", () => {
    expect(COACH).toContain(
      "Comprehension: <PASS | RETRY | NEEDS_REVIEW | SKIPPED>",
    );
    // NEEDS_REVIEW is a documented terminal outcome, not an alias
    expect(COACH).toMatch(
      /\*\*NEEDS_REVIEW\*\*[^\n]*terminal negative outcome/,
    );
    // RETRY still carries the frozen hint invariant
    expect(COACH).toContain("exactly one focused hint");
  });

  test("retry budget: maximum 1, final verdict is FINAL (no second evaluation)", () => {
    expect(COACH).toContain("Maximum 1 retry");
    expect(COACH).toMatch(/never a second evaluation pass/);
  });

  test("DCI verdict separation: rubric states the verdict set without DCI influence", () => {
    const idxDci = COACH.indexOf("### DCI scoring");
    const idxRetry = COACH.indexOf("## Retry Protocol");
    const rubric = COACH.slice(idxDci, idxRetry);
    expect(rubric).toContain("does NOT influence the verdict");
    expect(rubric).toMatch(/PASS\/RETRY\/NEEDS_REVIEW\/SKIPPED/);
  });

  test("structured minimal output with normalised evaluator confidence", () => {
    expect(COACH).toContain("evaluator_confidence: <1-5>");
    expect(COACH).toMatch(/No additional commentary required/);
    // user_confidence never rated by the coach
    expect(COACH).toMatch(
      /Not the coach to rate|not the coach's to rate|is the orchestrator's to record/i,
    );
  });
});

describe("workflow-hardening — W4 DCI contract (v0.6.1)", () => {
  test("each dimension scores 0-2 and denominators derive from scored dimensions", () => {
    const idxDci = COACH.indexOf("### DCI scoring");
    const idxRetry = COACH.indexOf("## Retry Protocol");
    const rubric = COACH.slice(idxDci, idxRetry);
    expect(rubric).toContain("Score each dimension 0-2");
    expect(rubric).toMatch(/available_score/);
    expect(SKILL).toMatch(/valid denominators are the even values 2-8/);
  });

  test("no incoherent DCI examples remain in shipped files", () => {
    for (const [name, doc] of [
      ["orchestrator", ORCH],
      ["coach", COACH],
      ["skill", SKILL],
      ["recall", RECALL],
      ["research", RESEARCH],
    ] as const) {
      expect(
        doc,
        `${name} must not contain DCI=<x>/5-style examples`,
      ).not.toMatch(/DCI=\d\/5/);
    }
  });
});

describe("workflow-hardening — W5 recall budget (v0.6.1)", () => {
  test("pre-answer: plan + saved questions only; post-answer: capped plan-scoped reads", () => {
    expect(ORCH).toMatch(
      /before the user answers, only the plan document \+ the selected record are consulted/i,
    );
    expect(ORCH).toContain("maxDiffLines=300");
    expect(ORCH).toContain("maxRelatedSymbols=3");
    expect(RECALL).toMatch(/maxDiffLines=300/);
    expect(RECALL).toContain("maxRelatedSymbols=3");
  });

  test("no whole-repo scans, no unnecessary whole-file reads", () => {
    expect(ORCH).toContain("never whole-repo scans");
    expect(RECALL).toContain("NEVER repo-wide scans");
    expect(RECALL).toMatch(
      /never a whole-file read when a bounded slice suffices/,
    );
  });

  test("retrieval-before-explanation invariant intact", () => {
    expect(RECALL).toContain(
      "ALL questions are shown BEFORE any code or explanation",
    );
  });
});

describe("workflow-hardening — W6 token efficiency (v0.6.1)", () => {
  test("NONE = 0 coach calls (orchestrator classification table)", () => {
    expect(ORCH).toMatch(
      /\|\s*\*\*NONE\*\*\s*\|[^\n]*\|\s*0 — skip coach entirely\s*\|/,
    );
  });

  test("LIGHT <= 2 questions, DEEP <= 4 questions", () => {
    expect(ORCH).toMatch(
      /\|\s*\*\*LIGHT\*\*\s*\|[^\n]*\|\s*max 2 questions\s*\|/,
    );
    expect(ORCH).toMatch(
      /\|\s*\*\*DEEP\*\*\s*\|[^\n]*\|\s*max 4 questions\s*\|/,
    );
  });

  test("default tier TIER_FAST for gate work; TIER_REVIEW only for escalation", () => {
    expect(ORCH).toContain("TIER_FAST");
    expect(SKILL).toMatch(/deep\.escalationTier.*TIER_REVIEW/);
    expect(ORCH).toMatch(
      /only when the evaluation result is ambiguous|ONLY when one of these three conditions holds/,
    );
    expect(ORCH).toMatch(/the reasoning involves security-critical/);
    expect(ORCH).toMatch(/architectural decision cannot be confidently judged/);
  });

  test("max one escalation/retry: never chained, never on PASS, FINAL verdict", () => {
    expect(ORCH).toContain("exactly ONE escalation per task evaluation");
    expect(ORCH).toMatch(/never \w+ on a verdict of PASS/);
    expect(ORCH).toMatch(/is never chained/);
    expect(ORCH).toMatch(/verdict is FINAL/);
  });

  test("research slot A costs zero comprehension overhead (0 coach calls)", () => {
    expect(RESEARCH).toMatch(/Slot A \(control\)[\s\S]{0,400}0 coach calls/);
    expect(TASK_EXAMPLES[0].gate_type).toBe("n/a");
  });
});

describe("workflow-hardening — W7 privacy & isolation (regression)", () => {
  test("telemetry rows carry no user answers and no source-code content", () => {
    expect(SKILL).toMatch(
      /MUST NOT include any user answer text|no user answers|privacy/i,
    );
    expect(ORCH).toMatch(/No user answers, no source code/);
  });

  test("start-session stays isolated from telemetry, recall and research dataset", () => {
    expect(START).toContain("research-dataset.jsonl");
    expect(START).toContain("NOT part of bootstrap");
    expect(START).toMatch(/may read the log/);
    expect(START).toMatch(/only under explicit user invocation/);
    // Phase B added the third sink to the same isolation paragraph (issue #198).
    expect(START).toContain("triage-dataset.jsonl");
    expect(START).toMatch(/triage dataset[^\n]*NOT part of bootstrap/);
    expect(START).toMatch(/never read during session start or bootstrap/);
  });

  test("research dataset privacy invariant verbatim", () => {
    const INVARIANT =
      "No source code and no personal answers are ever written to the dataset.";
    expect(RESEARCH).toContain(INVARIANT);
    expect(ORCH).toContain(INVARIANT);
  });
});
/**
 * v0.6.2 — Safety & Measurement Corrections:
 *   W8  P0: frontend permissions cover every metric sink
 *   W9  hard boundary: append-only sinks, single tuple, research-scoped reads
 *   W10 coach atomic block carries DCI (SKIPPED stays numeric-free)
 *   W11 /recall whitelist: plan + record + bounded inspection only
 *   W12 DCI0 telemetry row carries user_conf (parity with DCI1)
 *   W13 research tuple stores user_conf on dci_immediate (DCI0 baseline)
 *   W14 behavioral A/B: research command drives a TDD gate flow, not prose
 *
 * v0.6.3 — Research Schema Fixes (rewrite):
 *   W8b edit-map pin: edit permission covers BOTH metric sinks (not just write)
 *   W14 rewritten deterministic: parsed example tuples + typed contract
 *      (contract-fields.ts); prose-token pins (gate_type=light,
 *      alternation=abab, user_conf=N) retired with the v0.6.0 flow fields.
 */
describe("workflow-hardening — W8 P0 frontend permissions (v0.6.2)", () => {
  function orchestratorPermission(): FrontmatterMap {
    const fm = ORCH.slice(ORCH.indexOf("---\n") + 4, ORCH.indexOf("\n---", 4));
    const permission = parseFrontmatterMap(fm, "permission");
    if (!permission) throw new Error("orchestrator permission block missing");
    return permission;
  }

  test("orchestrator write permission includes every metric sink", () => {
    const write = orchestratorPermission().write;
    expect(write).toMatchObject({
      ".context/comprehension-log.md": "allow",
      ".context/research-dataset.jsonl": "allow",
      ".context/triage-dataset.jsonl": "allow",
    });
  });

  test("W8b v0.6.5 least privilege: dataset has NO edit permission (append-only by permission)", () => {
    const edit = orchestratorPermission().edit;
    expect(edit).toMatchObject({
      ".context/comprehension-log.md": "allow",
    });
    expect(edit).not.toHaveProperty(".context/research-dataset.jsonl");
    expect(edit).not.toHaveProperty(".context/triage-dataset.jsonl");
  });
});

describe("workflow-hardening — W9 hard boundary (v0.6.2)", () => {
  test("every sink is append-only; reads are lifecycle-scoped", () => {
    expect(ORCH).toMatch(
      /\*\*Hard boundary\*\*: all sinks \(this log, `\.context\/research-dataset\.jsonl`, `\.context\/triage-dataset\.jsonl`\) are append-only/,
    );
    expect(ORCH).toMatch(
      /Sanctioned writes: session memory; comprehension records; comprehension telemetry; research and triage telemetry/,
    );
    expect(ORCH).toMatch(
      /Direct writes are limited to sanctioned categories only/,
    );
    expect(RESEARCH).toMatch(/no intermediate or diagnostic rows/);
    expect(RESEARCH).toMatch(/exactly one JSON object as one line/);
  });

  test("research command keeps the zero-overhead inactive rule", () => {
    expect(RESEARCH).toMatch(/zero overhead/);
    expect(RESEARCH).toMatch(/never read, never written/);
  });
});

describe("workflow-hardening — W10 coach atomic output includes DCI (v0.6.2)", () => {
  test("Output Format block contains all four lines including DCI", () => {
    const out = COACH.slice(
      COACH.indexOf("After EVALUATE, emit exactly this block"),
    );
    const closing = out.indexOf("```", out.indexOf("```") + 3);
    const block = out.slice(0, closing);
    expect(block).toContain(
      "Comprehension: <PASS | RETRY | NEEDS_REVIEW | SKIPPED>",
    );
    expect(block).toContain("evaluator_confidence: <1-5>");
    expect(block).toContain("DCI: <score>/<available_score>");
    expect(block).toContain("### Feedback (human-readable)");
    expect(block).toContain(
      "### Recovery plan (emitted only when verdict is NEEDS_REVIEW)",
    );
  });

  test("SKIPPED still carries no numeric DCI (n/a placeholder)", () => {
    expect(COACH).toMatch(/On SKIPPED the block carries `DCI: n\/a`/);
  });

  test("coach file keeps a single Output block (no second DCI-bearing block elsewhere)", () => {
    const fenceCount = COACH.split("```").filter((b) =>
      b.includes("Comprehension: <PASS | RETRY | NEEDS_REVIEW | SKIPPED>"),
    ).length;
    expect(fenceCount).toBe(1);
  });
});

describe("workflow-hardening — W11 /recall whitelist (v0.6.2)", () => {
  test("whitelist covers plan + selected per-evaluation record + bounded inspection", () => {
    expect(RECALL).toMatch(
      /ONLY the plan document in `plan\/complete\/`, the per-evaluation record in `\.context\/comprehension\/<evaluation-id>\.md`, and the bounded post-answer inspection/,
    );
    expect(RECALL).toMatch(/maxDiffLines=300/);
    expect(RECALL).toContain("maxRelatedSymbols=3");
  });

  test("recall steps state the whitelist and the immutable-baseline record update (appends only)", () => {
    expect(RECALL).toMatch(/only through step 5's whitelist/);
    expect(RECALL).not.toMatch(
      /update the selected record's `outcome`, `dci` and `user_conf` fields/,
    );
    expect(RECALL).toMatch(
      /dci_immediate, user_confidence_immediate, outcome_immediate/,
    );
    expect(RECALL).toMatch(/every recall is a NEW line/);
  });
});

describe("workflow-hardening — W12 DCI0 telemetry user_conf (v0.6.2)", () => {
  test("telemetry template carries user_conf on the immediate row", () => {
    expect(ORCH).toMatch(/user_conf=<1-5>\|n\/a/);
    expect(SKILL).toMatch(/user_conf=<1-5>\|n\/a/);
  });

  test("user_conf semantics: calibration answer, n/a when not asked", () => {
    expect(ORCH).toMatch(/calibration answer accompanies/);
    expect(ORCH).toMatch(/On SKIPPED: `user_conf=n\/a`/);
  });
});

describe("workflow-hardening — W13 research tuple DCI0 baseline (v0.6.2)", () => {
  test("tuple contract anchors user_conf to the immediate (DCI0) reading", () => {
    expect(RESEARCH).toMatch(/dci_immediate[\s\S]{0,400}user_conf/);
    expect(RESEARCH).toMatch(/DCI0 baseline/);
  });

  test("comprehension record stores user_conf canonically (skill contract)", () => {
    expect(SKILL).toMatch(/the comprehension record is the canonical store/);
  });
});

describe("workflow-hardening — W14 behavioral A/B flow (v0.6.2)", () => {
  test("research command carries a TDD behavioral flow with a simulated turn transcript", () => {
    const flow = RESEARCH.slice(
      RESEARCH.indexOf("Behavioral A/B flow (normative example)"),
    );
    const simUser = (flow.match(/SIM-U:/g) || []).length;
    const simCoach = (flow.match(/SIM-C:/g) || []).length;
    expect(RESEARCH).toContain("Behavioral A/B flow (normative example)");
    expect(simUser).toBe(1); // the only calibration turn is slot B's — slot A (control) has no gate
    expect(simCoach).toBe(2); // coach verdict blocks for both slots
  });

  test("flow shows a real pass and a real needs-review of the comprehension gate", () => {
    // gate outcomes read from parsed example tuples and normalized coach verdicts
    expect(TASK_EXAMPLES[0].gate_type).toBe("n/a"); // slot A control: no gate
    expect(TASK_EXAMPLES[1].gate_type).toBe("LIGHT"); // slot B
    expect(TASK_EXAMPLES[1].retries).toBe(1);
    expect((RESEARCH.match(/Comprehension: PASS/g) || []).length).toBe(1);
    expect((RESEARCH.match(/Comprehension: RETRY/g) || []).length).toBe(1);
    expect((RESEARCH.match(/Comprehension: NEEDS_REVIEW/g) || []).length).toBe(
      1,
    );
  });

  test("the task/recall tuples emitted in the flow match the typed contracts exactly", () => {
    // parsed from the markdown flow, then validated against the typed contract
    for (const tuple of TASK_EXAMPLES) {
      expect(Object.keys(tuple).sort()).toEqual([...TASK_FIELDS].sort());
      expect(validateTaskEvent(tuple)).toEqual([]);
    }
    for (const tuple of RECALL_EXAMPLES) {
      expect(Object.keys(tuple).sort()).toEqual([...RECALL_FIELDS].sort());
      expect(validateRecallEvent(tuple)).toEqual([]);
    }
  });
});

describe("workflow-hardening — v0.6.7 flat record paths + helper declaration", () => {
  test("every live doc uses the flat <evaluation-id>.md record path (no plan-nested path remains)", () => {
    for (const doc of [ORCH, SKILL, RECALL, RESEARCH]) {
      expect(doc).not.toMatch(/<plan-id>\/<evaluation-id>\.md/);
      expect(doc).not.toMatch(/<plan-id>\/<research-id>\.md/);
    }
    expect(RECALL).toMatch(/\.context\/comprehension\/<evaluation-id>\.md/);
  });

  test("orchestrator + research-mode declare the kit helper scripts/record-id.ts", () => {
    expect(ORCH).toMatch(/record-id\.ts/);
    expect(RESEARCH).toMatch(/record-id\.ts/);
  });
});
