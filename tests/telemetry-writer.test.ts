import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO_ROOT = join(import.meta.dir, "..");
const ORCHESTRATOR_PATH = join(REPO_ROOT, "agents/orchestrator.md");
const START_SESSION_PATH = join(REPO_ROOT, "command/start-session.md");
const CONFIG_DOC_PATH = join(REPO_ROOT, "docs/CONFIGURATION.md");
const RESEARCH_DATASET_PATH = ".context/research-dataset.jsonl";
const RAW_ORCHESTRATOR = readFileSync(ORCHESTRATOR_PATH, "utf-8");

function sectionBetween(
  raw: string,
  startMarker: string,
  endMarker: string,
): string {
  const start = raw.indexOf(startMarker);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = raw.indexOf(endMarker, start + 1);
  return raw.slice(start, end === -1 ? raw.length : end);
}

// ── v0.4.0 Group G — telemetry writer contract ──────────────────────────────

describe("telemetry writer — orchestrator contract (v0.4.0)", () => {
  const raw = readFileSync(ORCHESTRATOR_PATH, "utf-8");

  test("### Telemetry writer section exists before ## Delegation Rules", () => {
    const idxT = raw.indexOf("### Telemetry writer");
    const idxD = raw.indexOf("## Delegation Rules");
    expect(idxT).toBeGreaterThanOrEqual(0);
    expect(idxD).toBeGreaterThan(idxT);
  });

  test("log path verbatim .context/comprehension-log.md (append-only wording)", () => {
    expect(raw).toMatch(/\.context\/comprehension-log\.md/);
    expect(raw).toMatch(/append-only/i);
  });

  test("exactly one line per evaluation; write happens AFTER the verdict is final", () => {
    const sec = sectionBetween(
      raw,
      "### Telemetry writer",
      "## Delegation Rules",
    );
    expect(sec).toMatch(/EXACTLY ONE line/i);
    expect(sec).toMatch(/AFTER the verdict is final/i);
    expect(sec).toMatch(/never during bootstrap/i);
  });

  test("creation header comment verbatim, emitted once per file", () => {
    const sec = sectionBetween(
      raw,
      "### Telemetry writer",
      "## Delegation Rules",
    );
    expect(sec).toContain(
      "# comprehension telemetry (one line per evaluation; no user answers)",
    );
    expect(sec).toMatch(/exactly once per session|once per file/i);
  });

  test("line format: mode + DCI score/skipped + confidence + outcome, no user-answer content", () => {
    const sec = sectionBetween(
      raw,
      "### Telemetry writer",
      "## Delegation Rules",
    );
    expect(sec).toMatch(/DCI=<score>\/<available_score>\|skipped/);
    expect(sec).toMatch(/conf=<1-5>\|n\/a/);
    expect(sec).toMatch(/outcome=<PASS\|FAIL\|NEEDS_REVIEW\|RETRY\|SKIPPED>/);
    expect(sec).toMatch(
      /MUST NOT include any user answer text|no user answers|privacy/i,
    );
  });

  test("line format carries the trailing session=<session-id> field (none without an id)", () => {
    const sec = sectionBetween(
      raw,
      "### Telemetry writer",
      "## Delegation Rules",
    );
    expect(sec).toContain("user_conf=<1-5>|n/a session=<session-id>");
    expect(sec).toContain("session=none");
  });

  test("NONE-classified sessions: no line, no file creation (zero cost)", () => {
    const sec = sectionBetween(
      raw,
      "### Telemetry writer",
      "## Delegation Rules",
    );
    expect(sec).toMatch(/NONE-classified sessions/i);
    expect(sec).toMatch(/MUST NOT create the file|MUST NOT write/i);
  });

  test("SKIPPED outcome: DCI=skipped + conf=n/a verbatim", () => {
    const sec = sectionBetween(
      raw,
      "### Telemetry writer",
      "## Delegation Rules",
    );
    expect(sec).toContain("DCI=skipped");
    expect(sec).toContain("conf=n/a");
  });
});

// ── v0.4.0 Group G2 — start-session isolation + docs policy ────────────────
//
// The comprehension log is telemetry, NOT session memory:
// - /start-session loads only progress.md, decisions.md, issues.md
// - the three memory files and the plan board are versioned; the telemetry sinks are not
// - docs/CONFIGURATION.md documents the telemetry policy

describe("telemetry isolation — start-session + docs policy (v0.4.0)", () => {
  const sess = readFileSync(START_SESSION_PATH, "utf-8");
  const docs = readFileSync(CONFIG_DOC_PATH, "utf-8");
  const gitignore = readFileSync(join(REPO_ROOT, ".gitignore"), "utf-8");

  test("loaded set unchanged: progress, decisions, issues — no comprehension log in the memory-load step", () => {
    const step2 = sess
      .split(/\r?\n/)
      .find((l) => /Session memory load/i.test(l));
    expect(step2).toBeDefined();
    expect(step2).toMatch(/\.context\/progress\.md/);
    expect(step2).toMatch(/\.context\/decisions\.md/);
    expect(step2).toMatch(/\.context\/issues\.md/);
    expect(step2).toMatch(/\.context\/sessions\/<session-id>\//);
    expect(step2).not.toMatch(/comprehension-log/);
  });

  test("bootstrap explicitly refuses telemetry writes (and loads)", () => {
    expect(sess).toMatch(/NOT part of bootstrap/);
    expect(sess).toMatch(/never loaded during bootstrap/);
  });

  test("docs CONFIGURATION.md: telemetry policy present (untracked by design)", () => {
    expect(docs).toMatch(/### Telemetry log/);
    expect(docs).toMatch(/untracked by design/);
    expect(docs).toMatch(/never add an exception for the comprehension log/i);
  });

  test("docs CONFIGURATION.md: per-session sink, session field and legacy fallback documented", () => {
    expect(docs).toContain(
      ".context/sessions/<session-id>/comprehension-log.md",
    );
    expect(docs).toContain("session=<session-id>");
    expect(docs).toContain("session=none");
    expect(docs).toContain(
      ".context/sessions/<session-id>/triage-dataset.jsonl",
    );
    expect(docs).toContain('"session_id":"<session-id>"');
    expect(docs).toMatch(/no-id fallback/);
  });

  test(".gitignore: session memory and board are versioned, only telemetry stays untracked", () => {
    // A fresh clone carries .context/ and plan/ (the board and the memory the agents read):
    // they must not be ignored as whole directories, or the board would be lost on checkout.
    expect(gitignore).not.toMatch(/^\.context\/$/m);
    expect(gitignore).not.toMatch(/^plan\/$/m);
    expect(gitignore).toMatch(/^\.context\/comprehension-log\.md$/m);
    expect(gitignore).toMatch(
      new RegExp(`^${RESEARCH_DATASET_PATH.replace(/[.]/g, "\\.")}$`, "m"),
    );
    expect(gitignore).toMatch(/^\.context\/triage-dataset\.jsonl$/m);
  });

  test(".gitignore: per-session shard telemetry is untracked while legacy lines stay", () => {
    expect(gitignore).toMatch(
      /^\.context\/sessions\/\*\/comprehension-log\.md$/m,
    );
    expect(gitignore).toMatch(
      /^\.context\/sessions\/\*\/research-dataset\.jsonl$/m,
    );
    expect(gitignore).toMatch(
      /^\.context\/sessions\/\*\/triage-dataset\.jsonl$/m,
    );
    // Legacy fallback lines stay for the no-id fallback.
    expect(gitignore).toMatch(/^\.context\/comprehension-log\.md$/m);
    expect(gitignore).toMatch(/^\.context\/research-dataset\.jsonl$/m);
    expect(gitignore).toMatch(/^\.context\/triage-dataset\.jsonl$/m);
  });

  test("start-session: step 2 lists only the three memory files (log never loaded in steps)", () => {
    const ctxPaths =
      sess
        .split(/\r?\n/)
        .filter((l) => /^[0-9]+\./.test(l.trim()))
        .join(" ")
        .match(/\.context\/[a-z-]+\.md/g) ?? [];
    expect([...new Set(ctxPaths)].sort()).toEqual([
      ".context/decisions.md",
      ".context/issues.md",
      ".context/progress.md",
    ]);
  });
});

describe("telemetry-writer — P0 research dataset sink (v0.6.2)", () => {
  test("research dataset is listed as an orchestrator metric sink with append-only handling", () => {
    expect(RAW_ORCHESTRATOR).toContain(RESEARCH_DATASET_PATH);
    const hard = RAW_ORCHESTRATOR.indexOf("Hard boundary");
    expect(hard).toBeGreaterThan(-1);
    expect(RAW_ORCHESTRATOR.slice(hard, hard + 600)).toContain("append-only");
  });
});
