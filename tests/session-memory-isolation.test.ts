/**
 * #222 phase 3 — session-memory isolation: permission layer for the shard,
 * loader pins, and the contract-wide shared-write lint.
 *
 * The loaders (`/start-session` and orchestrator step 0.5) read legacy +
 * shard and fall back to the legacy path only when no usable session id
 * exists. The orchestrator permission map allows the shard files through the
 * V2 `edit` action (the translator folds V1 `write` and `edit` into `edit`)
 * while keeping the legacy allows for that fallback. A shared-write lint over
 * the contract documents rejects any sentence that pairs a write verb with a
 * legacy path unless it carries `legacy` or `fallback`. The two-writer
 * simulation proves every shared file stays byte-identical while each writer
 * only touches its own shard.
 */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";

import {
  COMPREHENSION_LOG_HEADER,
  appendComprehensionLog,
  comprehensionLogPath,
  createResearchRecorder,
  datasetPath,
} from "../plugin/src/comprehension.ts";
import {
  parseFrontmatterMap,
  parseFrontmatterScalar,
} from "../plugin/src/frontmatter-map.ts";
import {
  mapAction,
  matchesPattern,
  resolveEffect,
  toV2Permissions,
} from "../plugin/src/permissions.ts";
import type { PermissionRule } from "../plugin/src/permissions.ts";
import { makeTaskEvent } from "./contract-fields.ts";

const ROOT = join(import.meta.dir, "..");

const read = (file: string): string =>
  readFileSync(join(ROOT, file), "utf-8").replace(/\r\n/g, "\n");

function frontmatterOf(relPath: string): string {
  const match = read(relPath).match(/^---\n([\s\S]*?)\n---/);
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

const ORCHESTRATOR = read("agents/orchestrator.md");
const START_SESSION = read("command/start-session.md");
const CLOSE_SESSION = read("command/close-session.md");

const SHARD_FILES = [
  "progress.md",
  "decisions.md",
  "issues.md",
  "comprehension-log.md",
  "research-dataset.jsonl",
  "triage-dataset.jsonl",
] as const;

const LEGACY_FILES = [
  ".context/progress.md",
  ".context/decisions.md",
  ".context/issues.md",
  ".context/comprehension-log.md",
  ".context/research-dataset.jsonl",
  ".context/triage-dataset.jsonl",
] as const;

/** Line of a step marker, up to the next numbered step or blank line. */
function stepOf(source: string, marker: string): string {
  const start = source.indexOf(marker);
  if (start === -1) return "";
  const rest = source.slice(start + marker.length);
  const next = rest.search(/\n(?:\d+\.|$)/);
  return next === -1 ? rest : rest.slice(0, next);
}

function sectionOf(source: string, heading: string): string {
  const start = source.indexOf(heading);
  if (start === -1) return "";
  const body = source.slice(start + heading.length);
  const next = body.search(/^#{1,6} /m);
  return next === -1 ? body : body.slice(0, next);
}

describe("#222 session-memory isolation — loader pins (S-C)", () => {
  test("orchestrator step 0.5 resolves the session id and reads legacy + shard", () => {
    const step = stepOf(ORCHESTRATOR, "0.5. **Session memory load**");
    expect(step).toContain(
      "resolve the session id (`OPENCODE_SESSION_ID`, or `execute`'s `sessionID`)",
    );
    expect(step).toContain(
      "read the legacy `.context/progress.md`, `.context/decisions.md`, `.context/issues.md`",
    );
    expect(step).toContain(
      "this session's shard `.context/sessions/<session-id>/`",
    );
    expect(step).toContain("`progress.md`, `decisions.md`, `issues.md`");
    expect(step).toContain(
      "create it at first write with the `plan:`/`started:` frontmatter",
    );
  });

  test("/start-session step 0.5 resolves the session id and reads legacy + shard", () => {
    const step = stepOf(START_SESSION, "0.5. **Session memory load**");
    expect(step).toContain(
      "resolve the session id (`OPENCODE_SESSION_ID`, or `execute`'s `sessionID`)",
    );
    expect(step).toContain(
      "read the legacy `.context/progress.md`, `.context/decisions.md`, `.context/issues.md`",
    );
    expect(step).toContain(
      "this session's shard `.context/sessions/<session-id>/`",
    );
    expect(step).toContain("`progress.md`, `decisions.md`, `issues.md`");
    expect(step).toContain(
      "create it at first write with the `plan:`/`started:` frontmatter",
    );
    expect(START_SESSION).toContain(
      "the loaded set stays exactly `.context/progress.md`, `.context/decisions.md`, `.context/issues.md` and their session-shard copies under `.context/sessions/<session-id>/`",
    );
  });

  test("the session id is charset-guarded before it becomes a path segment", () => {
    const guard =
      "empty or containing `/`, `\\`, `..`, whitespace, `#`, `:` or `.` → no id";
    expect(ORCHESTRATOR).toContain(guard);
    expect(CLOSE_SESSION).toContain(
      "empty or containing `/`, `\\`, `..`, whitespace, `#`, `:` or `.` → no id, legacy fallback",
    );
  });

  test("the legacy path stays the documented no-id fallback", () => {
    const memory = sectionOf(ORCHESTRATOR, "## Session Memory (.context/)");
    expect(memory).toContain(
      "Legacy `.context/progress.md`, `.context/decisions.md`, `.context/issues.md` are read-only history, read alongside the shard; without a session id, write the legacy path as today.",
    );
    expect(START_SESSION).toContain(
      "(the comprehension log is telemetry, not session memory)",
    );
  });
});

describe("#222 session-memory isolation — permission layer (S-B)", () => {
  const orchestratorRules = rulesOf("agents/orchestrator.md");
  const quickRules = rulesOf("agents/orchestrator-quick.md");
  const profilerRules = rulesOf("agents/profiler.md");

  test("every shard file resolves to allow for arbitrary synthetic session ids", () => {
    for (const sid of ["ses_fixture_alpha", "ses_fixture_beta", "ses_0000"]) {
      for (const file of SHARD_FILES) {
        const path = `.context/sessions/${sid}/${file}`;
        expect(
          `${path}=${resolveEffect(orchestratorRules, "edit", path)}`,
        ).toBe(`${path}=allow`);
      }
    }
  });

  test("V1 write folds to the V2 edit action and resolves the shard paths", () => {
    expect(mapAction("write")).toBe("edit");
    expect(mapAction("edit")).toBe("edit");
    for (const file of SHARD_FILES) {
      const path = `.context/sessions/ses_fixture_alpha/${file}`;
      expect(resolveEffect(orchestratorRules, mapAction("write"), path)).toBe(
        "allow",
      );
    }
  });

  test("`*` matches the session-id segment without widening the directory", () => {
    expect(
      matchesPattern(
        ".context/sessions/*/progress.md",
        ".context/sessions/ses_fixture_alpha/progress.md",
      ),
    ).toBe(true);
    expect(
      resolveEffect(
        orchestratorRules,
        "edit",
        ".context/sessions/ses_fixture_alpha/other.md",
      ),
    ).toBe("deny");
  });

  test("legacy allows stay as the no-id fallback and other rules are unchanged", () => {
    for (const path of LEGACY_FILES) {
      expect(`${path}=${resolveEffect(orchestratorRules, "edit", path)}`).toBe(
        `${path}=allow`,
      );
    }
    expect(resolveEffect(orchestratorRules, "edit", "src/app.ts")).toBe("deny");
    expect(
      resolveEffect(orchestratorRules, "edit", "plan/qa/13-example.md"),
    ).toBe("deny");
    expect(resolveEffect(orchestratorRules, "shell", "rm -rf .")).toBe("deny");
  });

  test("orchestrator-quick keeps no `.context/` allow (dead entries removed)", () => {
    const dead = [
      ...LEGACY_FILES,
      ...SHARD_FILES.map(
        (file) => `.context/sessions/ses_fixture_alpha/${file}`,
      ),
    ];
    for (const path of dead) {
      expect(`quick:${path}=${resolveEffect(quickRules, "edit", path)}`).toBe(
        `quick:${path}=deny`,
      );
    }
    expect(resolveEffect(quickRules, "edit", "plan/qa/13-example.md")).toBe(
      "deny",
    );
  });

  test("the profiler writes only its own shard and has no legacy allow", () => {
    for (const file of ["progress.md", "decisions.md", "issues.md"]) {
      const path = `.context/sessions/ses_fixture_alpha/${file}`;
      expect(
        `profiler:${path}=${resolveEffect(profilerRules, mapAction("write"), path)}`,
      ).toBe(`profiler:${path}=allow`);
      expect(
        `profiler:${path}=${resolveEffect(profilerRules, "edit", path)}`,
      ).toBe(`profiler:${path}=allow`);
    }
    for (const path of [
      ".context/progress.md",
      ".context/decisions.md",
      ".context/issues.md",
    ]) {
      expect(
        `profiler:${path}=${resolveEffect(profilerRules, mapAction("write"), path)}`,
      ).toBe(`profiler:${path}=deny`);
      expect(
        `profiler:${path}=${resolveEffect(profilerRules, "edit", path)}`,
      ).toBe(`profiler:${path}=deny`);
    }
    expect(
      resolveEffect(
        profilerRules,
        "edit",
        ".context/sessions/ses_fixture_alpha/other.md",
      ),
    ).toBe("deny");
    expect(resolveEffect(profilerRules, "edit", "src/app.ts")).toBe("deny");
  });
});

describe("#222 session-memory isolation — shared-write lint (S-C)", () => {
  const CONTRACT_DOCS = [
    "agents/orchestrator.md",
    "agents/orchestrator-quick.md",
    "agents/profiler.md",
    "AGENTS.md",
    "command/start-session.md",
    "command/close-session.md",
    "command/recall.md",
    "command/research-mode.md",
    "skills/comprehension-workflow/SKILL.md",
    "skills/workflow-intake/SKILL.md",
  ] as const;

  /**
   * The path-resolution sentence pinned verbatim once in each telemetry-bearing
   * document (plan 0222 phase 5): it resolves every legacy literal named in the
   * document to the session shard, leaving the legacy copies for the no-id
   * fallback. It must appear exactly once per document.
   */
  const PATH_RESOLUTION_SENTENCE =
    "Path resolution: the memory and telemetry files named here (`progress.md`, `decisions.md`, `issues.md`, `comprehension-log.md`, `research-dataset.jsonl`, `triage-dataset.jsonl`) live in the session shard `.context/sessions/<session-id>/`; the legacy `.context/` copies are read as history and written only without a session id (docs/CONFIGURATION.md#session-memory-isolation).";
  const PATH_RESOLUTION_DOCS = [
    "agents/orchestrator.md",
    "command/recall.md",
    "command/research-mode.md",
    "skills/comprehension-workflow/SKILL.md",
    "skills/workflow-intake/SKILL.md",
    "command/start-session.md",
  ] as const;

  const LEGACY_PATH =
    /\.context\/(?:progress|decisions|issues|comprehension-log)\.md|\.context\/(?:research|triage)-dataset\.jsonl/g;
  const WRITE_VERB =
    /\b(?:writ(?:e|es|ing|ten)|overwrit(?:e|es|ing|ten)|append(?:s|ed|ing)?|full-overwrite|flush\w*|updat(?:e|es|ing|ed)|record\w*)/i;
  // Only the conditional wording qualifies a legacy write: bare `legacy` no
  // longer does, so a sentence must state that the legacy copy is the no-id
  // fallback.
  const QUALIFIER =
    /without a session id|no session id|no-id fallback|legacy fallback/i;
  // The only positive exemption: a sentence that states the sink property
  // itself (append-only), not a write directive. The sentence-level exemption
  // is deliberately narrow; the sink sentences are pinned verbatim below.
  const SINK_PROPERTY =
    /sinks? .* are append-only|append-only — rows only|append-only telemetry/i;

  /**
   * The sink-property sentences the lint accepts without a qualifier. Pinned
   * verbatim so a reword that loses the sink-property wording fails instead of
   * silently weakening the lint. `ALLOWED` below stays empty: every other
   * sentence is handled by the QUALIFIER or SINK_PROPERTY rule, and no
   * per-sentence whitelist entry is permitted.
   */
  const SINK_SENTENCES: ReadonlyArray<{ doc: string; sentence: string }> = [
    {
      doc: "agents/orchestrator.md",
      sentence:
        "**Hard boundary**: all sinks (this log, `.context/research-dataset.jsonl`, `.context/triage-dataset.jsonl`) are append-only — rows only; the log is read only under explicit `/recall`, the datasets only inside their lifecycles; none is read at bootstrap.",
    },
    {
      doc: "skills/comprehension-workflow/SKILL.md",
      sentence:
        "**Hard boundary (v0.6.4)**: `.context/comprehension-log.md` and `.context/research-dataset.jsonl` (legacy fallback only without a session id) are append-only telemetry artifacts — the orchestrator appends rows and performs only one sanctioned bounded edit, and may read them ONLY under explicit user invocation (`/recall` for the log; the research lifecycle for the dataset).",
    },
    {
      doc: "command/research-mode.md",
      sentence:
        "**Hard boundary** (v0.6.4): while this mode is active, the dataset is the ONLY sink for research metrics; each task appends exactly one task-event line at task end — no intermediate or diagnostic rows, no other file receives research metrics.",
    },
    {
      doc: "skills/workflow-intake/SKILL.md",
      sentence: "**Sink rules** — append-only and write-only:",
    },
    {
      doc: "skills/workflow-intake/SKILL.md",
      sentence:
        "Append only: never overwrite, edit, delete, backfill or reorder rows; the first write creates the file.",
    },
  ];

  /**
   * Residual whitelist — deliberately EMPTY: every telemetry document carries
   * the path-resolution sentence, every legacy write sentence carries a
   * conditional no-id qualifier, and the sink-property sentences are pinned
   * verbatim in `SINK_SENTENCES`. Each entry is asserted to be present
   * verbatim so a stale whitelist fails instead of silently weakening the
   * lint.
   */
  const ALLOWED: Record<string, string[]> = {
    "agents/orchestrator.md": [],
    "agents/orchestrator-quick.md": [],
    "AGENTS.md": [],
    "command/start-session.md": [],
    "command/close-session.md": [],
    "command/recall.md": [],
    "command/research-mode.md": [],
    "skills/comprehension-workflow/SKILL.md": [],
    "skills/workflow-intake/SKILL.md": [],
  };

  function sentencesOf(relPath: string): string[] {
    const body = read(relPath).replace(/^---\n[\s\S]*?\n---\n/, "");
    return body
      .replace(/\s+/g, " ")
      .trim()
      .split(/(?<=[.!?])\s+/)
      .filter(Boolean);
  }

  function isViolation(sentence: string): boolean {
    LEGACY_PATH.lastIndex = 0;
    const paths = [...sentence.matchAll(LEGACY_PATH)];
    if (paths.length === 0) return false;
    if (!WRITE_VERB.test(sentence)) return false;
    if (SINK_PROPERTY.test(sentence)) return false;
    return !QUALIFIER.test(sentence);
  }

  test("the lint pattern flags an unqualified legacy write and accepts only the narrow exemptions", () => {
    expect(
      isViolation("Append a row to `.context/comprehension-log.md` now."),
    ).toBe(true);
    expect(
      isViolation(
        "All sinks (`.context/research-dataset.jsonl`) are append-only.",
      ),
    ).toBe(false);
    expect(
      isViolation("The log is append-only (`.context/comprehension-log.md`)."),
    ).toBe(true);
    expect(
      isViolation("Write `.context/progress.md` without a session id."),
    ).toBe(false);
    expect(
      isViolation("With no-id fallback, write `.context/progress.md`."),
    ).toBe(false);
    expect(
      isViolation("With legacy fallback, write `.context/progress.md`."),
    ).toBe(false);
    expect(isViolation("Write legacy `.context/progress.md`, as before.")).toBe(
      true,
    );
    expect(isViolation("Read `.context/progress.md` only at bootstrap.")).toBe(
      false,
    );
  });

  test("the sink-property sentences are pinned verbatim in their documents", () => {
    for (const { doc, sentence } of SINK_SENTENCES) {
      const normalized = read(doc).replace(/\s+/g, " ").trim();
      expect(`${doc}:${normalized.includes(sentence)}`).toBe(`${doc}:true`);
    }
  });

  test("the path-resolution sentence is pinned verbatim once per telemetry document", () => {
    for (const doc of PATH_RESOLUTION_DOCS) {
      const occurrences = read(doc).split(PATH_RESOLUTION_SENTENCE).length - 1;
      expect(`${doc}:${occurrences}`).toBe(`${doc}:1`);
    }
  });

  test("no contract sentence directs a write to a legacy path without a qualifier", () => {
    const violations: string[] = [];
    for (const doc of CONTRACT_DOCS) {
      const allowed = new Set(ALLOWED[doc] ?? []);
      const sentences = sentencesOf(doc);
      for (const sentence of sentences) {
        if (!isViolation(sentence)) continue;
        if (allowed.has(sentence)) continue;
        violations.push(`${doc}: ${sentence}`);
      }
    }
    expect(violations).toEqual([]);
  });

  test("every whitelisted sentence is present verbatim in its document", () => {
    for (const [doc, sentences] of Object.entries(ALLOWED)) {
      const present = new Set(sentencesOf(doc));
      for (const sentence of sentences) {
        expect(`${doc}:${present.has(sentence)}`).toBe(`${doc}:true`);
      }
    }
  });

  test("the AGENTS.md workflow examples route writes to the session shard", () => {
    const agents = read("AGENTS.md");
    expect(agents).toContain(
      "run the gate if LIGHT/DEEP — then update the session shard's `progress.md`.",
    );
    expect(agents).toContain(
      "It validates and integrates the outputs, updating the session shard's `progress.md`.",
    );
    expect(agents).toContain(
      "It verifies the resolution and appends an entry to the session shard's `issues.md`.",
    );
  });

  test("the residual whitelist is empty — no shared legacy write directive survives", () => {
    const residual = Object.entries(ALLOWED).flatMap(([doc, sentences]) =>
      sentences.map((sentence) => `${doc}: ${sentence}`),
    );
    expect(residual).toEqual([]);
  });
});

describe("#222 session-memory isolation — two-writer simulation (S-E)", () => {
  const rules = rulesOf("agents/orchestrator.md");
  const SESSIONS = [
    { id: "ses_fixture_alpha", plan: "0222", marker: "alpha" },
    { id: "ses_fixture_beta", plan: "none", marker: "beta" },
  ] as const;

  const SHARED_SEED: Record<string, string> = {
    ".context/progress.md": "# progress\n\n- shared legacy state\n",
    ".context/decisions.md": "# decisions\n\n- legacy decision\n",
    ".context/issues.md": "# issues\n\n- legacy issue\n",
    ".context/comprehension-log.md": "# comprehension telemetry\nlegacy row\n",
    ".context/research-dataset.jsonl": '{"legacy":"research"}\n',
    ".context/triage-dataset.jsonl": '{"legacy":"triage"}\n',
    ".context/comprehension/rec-001.md": "# record\n",
  };

  function sha256(path: string): string {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  }

  function walk(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else out.push(full);
    }
    return out;
  }

  function sharedHashes(root: string): Record<string, string> {
    const hashes: Record<string, string> = {};
    for (const full of walk(root)) {
      const rel = relative(root, full).split("\\").join("/");
      if (rel.startsWith(".context/sessions/")) continue;
      hashes[rel] = sha256(full);
    }
    return Object.fromEntries(
      Object.entries(hashes).sort(([a], [b]) => a.localeCompare(b)),
    );
  }

  function writeShard(
    root: string,
    sid: string,
    file: string,
    mode: "overwrite" | "append",
    content: string,
  ): void {
    const path = `.context/sessions/${sid}/${file}`;
    expect(`${path}=${resolveEffect(rules, mapAction("write"), path)}`).toBe(
      `${path}=allow`,
    );
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    if (mode === "overwrite") writeFileSync(full, content, "utf-8");
    else appendFileSync(full, content, "utf-8");
  }

  test("two sessions write only their shards; every shared file is byte-identical", () => {
    const root = mkdtempSync(join(tmpdir(), "kit-session-isolation-"));
    try {
      for (const [rel, content] of Object.entries(SHARED_SEED)) {
        const full = join(root, rel);
        mkdirSync(dirname(full), { recursive: true });
        writeFileSync(full, content, "utf-8");
      }
      const before = sharedHashes(root);

      for (const session of SESSIONS) {
        writeShard(
          root,
          session.id,
          "progress.md",
          "overwrite",
          `---\nplan: ${session.plan}\nstarted: 2026-12-17\n---\n# progress\n\n- ${session.marker} state\n`,
        );
        writeShard(
          root,
          session.id,
          "decisions.md",
          "append",
          `- 2026-12-17: ${session.marker} decision\n`,
        );
        writeShard(
          root,
          session.id,
          "issues.md",
          "append",
          `- 2026-12-17: ${session.marker} issue\n`,
        );
        writeShard(
          root,
          session.id,
          "comprehension-log.md",
          "append",
          `2026-12-17T00:00:00Z mode=LIGHT outcome=PASS session=${session.id}\n`,
        );
        writeShard(
          root,
          session.id,
          "research-dataset.jsonl",
          "append",
          `{"session_id":"${session.id}"}\n`,
        );
        writeShard(
          root,
          session.id,
          "triage-dataset.jsonl",
          "append",
          `{"session_id":"${session.id}"}\n`,
        );
      }

      const after = sharedHashes(root);
      expect(after).toEqual(before);

      for (const session of SESSIONS) {
        const shard = join(root, ".context", "sessions", session.id);
        expect(statSync(shard).isDirectory()).toBe(true);
        const progress = readFileSync(join(shard, "progress.md"), "utf-8");
        expect(progress).toContain(`plan: ${session.plan}`);
        expect(progress).toContain(`- ${session.marker} state`);
        expect(progress).not.toContain(
          session.marker === "alpha" ? "beta" : "alpha",
        );
        for (const file of SHARD_FILES) {
          expect(statSync(join(shard, file)).size).toBeGreaterThan(0);
        }
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("#222 session-memory isolation — profiler shard rotation (S-C)", () => {
  const PROFILER = read("agents/profiler.md");
  const DOCS = read("docs/CONFIGURATION.md");
  const rotation = sectionOf(PROFILER, "## Session shard rotation");
  const docsIsolation = sectionOf(DOCS, "### Session memory isolation");
  const profilerRules = rulesOf("agents/profiler.md");

  test("the rotation section sits after Memory Templates and before Plan Folder", () => {
    const iMemory = PROFILER.indexOf("## Memory Templates");
    const iRotation = PROFILER.indexOf("## Session shard rotation");
    const iPlan = PROFILER.indexOf("## Plan Folder");
    expect(iMemory).toBeGreaterThan(-1);
    expect(iRotation).toBeGreaterThan(iMemory);
    expect(iPlan).toBeGreaterThan(iRotation);
    expect(rotation.length).toBeGreaterThan(0);
  });

  test("a closed shard is a complete card carrying outcome with started older than 30 days", () => {
    expect(rotation).toContain("list `.context/sessions/*/`");
    expect(rotation).toContain(
      "list only shards whose frontmatter `started` is more than 30 days old BEFORE opening any card",
    );
    expect(rotation).toContain("carrying `outcome`");
    expect(rotation).toContain("`plan/complete/`");
    expect(rotation).toContain("more than 30 days old");
  });

  test("rotation is move-only into .context/archive/sessions and never rewrites", () => {
    expect(rotation).toContain(".context/archive/sessions/<session-id>/");
    expect(rotation).toContain("`mkdir -p .context/archive/sessions`");
    expect(rotation).toContain(
      "`mv .context/sessions/<session-id> .context/archive/sessions/<session-id>/`",
    );
    expect(rotation).toContain("verbatim");
    expect(rotation).toContain("never delete or rewrite");
  });

  test("open, current-session and existing-target shards are skipped and reported", () => {
    expect(rotation).toContain("never move an open shard");
    expect(rotation).toContain("the shard of the dispatching session");
    expect(rotation).toContain("target already exists, skip it and report it");
    expect(rotation).toContain("Report moved and skipped counts");
    expect(PROFILER).toContain("shard rotation moved/skipped counts");
    expect(sectionOf(PROFILER, "## Hard Boundaries")).toContain(
      "rotation moves, never deletes",
    );
  });

  test("profiler bash allowlist adds only the two rotation commands and no rm/delete allow", () => {
    const allowedShell = profilerRules
      .filter((rule) => rule.action === "shell" && rule.effect === "allow")
      .map((rule) => rule.resource);
    expect(allowedShell).toEqual([
      "npx repomix *",
      "find *",
      "ls *",
      "cat *",
      "head *",
      "wc *",
      "git ls-files *",
      "git status *",
      "mkdir -p .context/archive/sessions",
      "mv .context/sessions/* .context/archive/sessions/*",
    ]);
    for (const pattern of allowedShell) {
      expect(
        `${pattern}=${/\b(?:rm|rmdir|del|erase|unlink|delete|remove)\b/i.test(pattern)}`,
      ).toBe(`${pattern}=false`);
    }
    expect(
      profilerRules.some(
        (rule) =>
          rule.action === "shell" &&
          rule.resource === "find *-delete*" &&
          rule.effect === "deny",
      ),
    ).toBe(true);
  });

  test("the profiler mv allow reaches the pinned move and denies a different destination", () => {
    expect(
      resolveEffect(
        profilerRules,
        "shell",
        "mv .context/sessions/ses_fixture_alpha .context/archive/sessions/ses_fixture_alpha/",
      ),
    ).toBe("allow");
    expect(
      resolveEffect(
        profilerRules,
        "shell",
        "mv .context/sessions/ses_fixture_alpha .context/archive/sessions/ses_fixture_alpha",
      ),
    ).toBe("allow");
    expect(
      resolveEffect(
        profilerRules,
        "shell",
        "mv .context/sessions/ses_fixture_alpha .context/archive/other/ses_fixture_alpha/",
      ),
    ).toBe("deny");
    expect(
      resolveEffect(
        profilerRules,
        "shell",
        "mv .context/sessions/ses_fixture_alpha /tmp/elsewhere/",
      ),
    ).toBe("deny");
  });

  test("the profiler is on-demand after the one-time bootstrap seed (S4)", () => {
    for (const doc of [PROFILER, ORCHESTRATOR, read("AGENTS.md")]) {
      expect(doc).toContain("bootstrap seed once per repo, then on-demand");
      expect(doc).toContain("rotation due");
    }
  });

  test("docs/CONFIGURATION.md states the closed-shard rotation rule", () => {
    expect(docsIsolation).toContain(
      "Closed shards are rotated by the `profiler`",
    );
    expect(docsIsolation).toContain(
      "card under `plan/complete/` carrying `outcome`",
    );
    expect(docsIsolation).toContain("more than 30 days old");
    expect(docsIsolation).toContain(".context/archive/sessions/<session-id>/");
    expect(docsIsolation).toContain("move, never a delete or rewrite");
    expect(docsIsolation).toContain(
      "archive target already exists is skipped and reported",
    );
    expect(docsIsolation).toContain(
      "The rotation check scans only shards whose `started` is older than 30 days (name/date pre-filter) before reading the linked card.",
    );
  });

  test("the orchestrator bootstrap check delegates rotation to profiler", () => {
    expect(ORCHESTRATOR).toContain("OR session shard rotation is due");
    expect(ORCHESTRATOR).toContain("its `plan` card is in `plan/complete/`");
    expect(ORCHESTRATOR).toContain("`started` more than 30 days old");
  });
});

describe("#222 session-memory isolation — end-to-end two-session simulation", () => {
  const rules = rulesOf("agents/orchestrator.md");
  const TS_BOARD = join(ROOT, "plugin", "src", "plan-board.ts");
  const SESSIONS = ["ses_e2e_alpha", "ses_e2e_beta"] as const;
  const CARD = "0222-e2e";

  function sha256(path: string): string {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  }

  function walk(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else out.push(full);
    }
    return out;
  }

  function sharedHashes(root: string): Record<string, string> {
    const hashes: Record<string, string> = {};
    for (const full of walk(root)) {
      const rel = relative(root, full).split("\\").join("/");
      if (rel.startsWith(".context/sessions/")) continue;
      hashes[rel] = sha256(full);
    }
    return Object.fromEntries(
      Object.entries(hashes).sort(([a], [b]) => a.localeCompare(b)),
    );
  }

  function writeFixture(root: string, rel: string, content: string): void {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, "utf-8");
  }

  function frontmatterOf(markdown: string): string {
    const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    return match ? match[1] : "";
  }

  function runBoard(
    root: string,
    args: string[],
  ): { status: number | null; json: Record<string, unknown> | null } {
    const result = spawnSync(
      process.execPath,
      [TS_BOARD, ...args, "--root", root, "--json"],
      { encoding: "utf-8" },
    );
    const stdout = typeof result.stdout === "string" ? result.stdout : "";
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(stdout) as Record<string, unknown>;
    } catch {
      // Non-JSON stdout: json stays null.
    }
    return { status: result.status, json };
  }

  function boardCards(root: string): Map<string, string> {
    const cards = new Map<string, string>();
    for (const column of ["draft", "in-progress", "qa", "complete"]) {
      const dir = join(root, column);
      if (!existsSync(dir)) continue;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
        const fm = frontmatterOf(readFileSync(join(dir, entry.name), "utf-8"));
        const id = parseFrontmatterScalar(fm, "id");
        if (id === undefined) continue;
        cards.set(id, parseFrontmatterScalar(fm, "memory") ?? "");
      }
    }
    return cards;
  }

  /** Shard↔card link in both directions (SC3) over a fixture tree. */
  function linkViolations(root: string): string[] {
    const violations: string[] = [];
    const cards = boardCards(root);
    for (const [id, memory] of cards) {
      if (memory === "") continue;
      const shardProgress = join(
        root,
        ".context",
        "sessions",
        memory,
        "progress.md",
      );
      if (!existsSync(shardProgress)) {
        violations.push(`card ${id} -> missing shard ${memory}`);
        continue;
      }
      const plan = parseFrontmatterScalar(
        frontmatterOf(readFileSync(shardProgress, "utf-8")),
        "plan",
      );
      if (plan !== id) {
        violations.push(`card ${id} -> shard ${memory} plan=${String(plan)}`);
      }
    }
    const sessionsDir = join(root, ".context", "sessions");
    if (existsSync(sessionsDir)) {
      for (const entry of readdirSync(sessionsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const shardProgress = join(sessionsDir, entry.name, "progress.md");
        if (!existsSync(shardProgress)) continue;
        const plan = parseFrontmatterScalar(
          frontmatterOf(readFileSync(shardProgress, "utf-8")),
          "plan",
        );
        if (plan === undefined || plan === "none") continue;
        if (!cards.has(plan)) {
          violations.push(`shard ${entry.name} -> missing card ${plan}`);
        }
      }
    }
    return violations;
  }

  function shardWrite(
    root: string,
    sid: string,
    file: string,
    content: string,
    mode: "overwrite" | "append",
  ): void {
    const rel = `.context/sessions/${sid}/${file}`;
    expect(`${rel}=${resolveEffect(rules, mapAction("write"), rel)}`).toBe(
      `${rel}=allow`,
    );
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    if (mode === "overwrite") writeFileSync(full, content, "utf-8");
    else appendFileSync(full, content, "utf-8");
  }

  test("two sessions write memory and telemetry in interleaved turns; nothing outside .context/sessions/ changes", () => {
    const root = mkdtempSync(join(tmpdir(), "kit-session-e2e-writers-"));
    try {
      writeFixture(
        root,
        ".context/progress.md",
        "# progress\n\n- shared legacy state\n",
      );
      writeFixture(
        root,
        ".context/decisions.md",
        "# decisions\n\n- legacy decision\n",
      );
      writeFixture(root, ".context/issues.md", "# issues\n\n- legacy issue\n");
      writeFixture(
        root,
        ".context/comprehension-log.md",
        "# comprehension telemetry\nlegacy row\n",
      );
      writeFixture(
        root,
        ".context/research-dataset.jsonl",
        '{"legacy":"research"}\n',
      );
      writeFixture(
        root,
        ".context/triage-dataset.jsonl",
        '{"legacy":"triage"}\n',
      );
      writeFixture(root, ".context/comprehension/rec-001.md", "# record\n");
      const before = sharedHashes(root);

      for (const sid of SESSIONS) {
        const plan = sid === SESSIONS[0] ? CARD : "none";
        shardWrite(
          root,
          sid,
          "progress.md",
          `---\nplan: ${plan}\nstarted: 2026-12-17\n---\n# progress\n\n- ${sid} state\n`,
          "overwrite",
        );
      }

      // Two turns, sessions interleaved, so the appends are serialised the way
      // two live sessions writing to their own shards interleave on disk.
      for (let turn = 0; turn < 2; turn++) {
        for (const sid of SESSIONS) {
          shardWrite(
            root,
            sid,
            "decisions.md",
            `- 2026-12-17: ${sid} decision ${turn}\n`,
            "append",
          );
          shardWrite(
            root,
            sid,
            "issues.md",
            `- 2026-12-17: ${sid} issue ${turn}\n`,
            "append",
          );
          const row = `2026-12-17T0${turn}:00:00.000Z mode=LIGHT DCI=5/8 evaluator_conf=3 outcome=PASS user_conf=2 session=${sid}`;
          expect(appendComprehensionLog(root, row, sid)).toEqual({
            ok: true,
            path: join(
              root,
              ".context",
              "sessions",
              sid,
              "comprehension-log.md",
            ),
          });
          const recorder = createResearchRecorder(root, true, sid);
          expect(recorder.appendTask(makeTaskEvent())).toEqual({
            ok: true,
            noop: false,
          });
          shardWrite(
            root,
            sid,
            "triage-dataset.jsonl",
            `${JSON.stringify({ class: "LIGHT", session_id: sid })}\n`,
            "append",
          );
        }
      }

      expect(sharedHashes(root)).toEqual(before);
      for (const sid of SESSIONS) {
        const other = SESSIONS.find((s) => s !== sid) ?? "";
        const shard = join(root, ".context", "sessions", sid);
        const log = readFileSync(join(shard, "comprehension-log.md"), "utf-8");
        const lines = log.trimEnd().split("\n");
        expect(lines[0]).toBe(COMPREHENSION_LOG_HEADER);
        expect(
          lines.filter((line) => line === COMPREHENSION_LOG_HEADER),
        ).toHaveLength(1);
        expect(lines.slice(1)).toHaveLength(2);
        expect(log).not.toContain(other);
        expect(readFileSync(join(shard, "progress.md"), "utf-8")).toContain(
          `- ${sid} state`,
        );
        expect(readFileSync(join(shard, "issues.md"), "utf-8")).toContain(
          `${sid} issue`,
        );
        const datasetLines = readFileSync(
          join(shard, "research-dataset.jsonl"),
          "utf-8",
        )
          .trimEnd()
          .split("\n");
        expect(datasetLines).toHaveLength(2);
        for (const line of datasetLines) {
          expect(JSON.parse(line).session_id).toBe(sid);
        }
        const triage = readFileSync(
          join(shard, "triage-dataset.jsonl"),
          "utf-8",
        )
          .trimEnd()
          .split("\n");
        expect(triage).toHaveLength(2);
        for (const line of triage) {
          expect(JSON.parse(line).session_id).toBe(sid);
        }
      }
      expect(
        readFileSync(join(root, ".context", "comprehension-log.md"), "utf-8"),
      ).toBe("# comprehension telemetry\nlegacy row\n");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("second session claim on the same card exits 1 memory-claimed and leaves the card untouched", () => {
    const root = mkdtempSync(join(tmpdir(), "kit-session-e2e-claim-"));
    try {
      for (const column of ["draft", "in-progress", "qa", "complete"]) {
        mkdirSync(join(root, column), { recursive: true });
      }
      const cardPath = join(root, "in-progress", `${CARD}.md`);
      writeFixture(
        root,
        `in-progress/${CARD}.md`,
        `---\nid: ${CARD}\ntitle: E2E card\nstatus: in-progress\ncreated: 2026-12-17\nupdated: 2026-12-17\nowner: plan-writer\nexecutor: developer-fixer\noutcome: e2e\n---\n\n## Goal\n\nfixture\n`,
      );

      const first = runBoard(root, [
        "claim",
        "--id",
        CARD,
        "--memory",
        SESSIONS[0],
      ]);
      expect(first.status).toBe(0);
      expect(first.json?.ok).toBe(true);
      expect(first.json?.acquired).toBe(true);
      const claimed = readFileSync(cardPath, "utf-8");
      expect(claimed).toContain(`memory: ${SESSIONS[0]}`);

      const second = runBoard(root, [
        "claim",
        "--id",
        CARD,
        "--memory",
        SESSIONS[1],
      ]);
      expect(second.status).toBe(1);
      expect(second.json?.ok).toBe(false);
      expect(second.json?.code).toBe("memory-claimed");
      expect(second.json?.memory).toBe(SESSIONS[0]);
      expect(readFileSync(cardPath, "utf-8")).toBe(claimed);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("shard and card link in both directions on a fixture", () => {
    const root = mkdtempSync(join(tmpdir(), "kit-session-e2e-link-"));
    try {
      for (const column of ["draft", "in-progress", "qa", "complete"]) {
        mkdirSync(join(root, column), { recursive: true });
      }
      writeFixture(
        root,
        `in-progress/${CARD}.md`,
        `---\nid: ${CARD}\ntitle: E2E card\nstatus: in-progress\ncreated: 2026-12-17\nupdated: 2026-12-17\nowner: plan-writer\nexecutor: developer-fixer\nmemory: ${SESSIONS[0]}\n---\n\n## Goal\n\nfixture\n`,
      );
      writeFixture(
        root,
        `.context/sessions/${SESSIONS[0]}/progress.md`,
        `---\nplan: ${CARD}\nstarted: 2026-12-17\n---\n# progress\n`,
      );
      writeFixture(
        root,
        `.context/sessions/${SESSIONS[1]}/progress.md`,
        `---\nplan: none\nstarted: 2026-12-17\n---\n# progress\n`,
      );
      expect(linkViolations(root)).toEqual([]);

      writeFixture(
        root,
        `.context/sessions/${SESSIONS[0]}/progress.md`,
        `---\nplan: 0999-missing\nstarted: 2026-12-17\n---\n# progress\n`,
      );
      expect(linkViolations(root)).toContain(
        `card ${CARD} -> shard ${SESSIONS[0]} plan=0999-missing`,
      );
      writeFixture(
        root,
        `.context/sessions/${SESSIONS[0]}/progress.md`,
        `---\nplan: ${CARD}\nstarted: 2026-12-17\n---\n# progress\n`,
      );
      expect(linkViolations(root)).toEqual([]);

      writeFixture(
        root,
        `.context/sessions/${SESSIONS[1]}/progress.md`,
        `---\nplan: 0999-missing\nstarted: 2026-12-17\n---\n# progress\n`,
      );
      expect(linkViolations(root)).toContain(
        `shard ${SESSIONS[1]} -> missing card 0999-missing`,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("a run without a session id writes the legacy paths exactly as before", () => {
    const root = mkdtempSync(join(tmpdir(), "kit-session-e2e-legacy-"));
    try {
      expect(comprehensionLogPath(root)).toBe(
        join(root, ".context", "comprehension-log.md"),
      );
      expect(datasetPath(root)).toBe(
        join(root, ".context", "research-dataset.jsonl"),
      );
      const row =
        "2026-12-17T10:00:00.000Z mode=DEEP DCI=6/8 evaluator_conf=4 outcome=PASS user_conf=3 session=none";
      expect(appendComprehensionLog(root, row, "")).toEqual({
        ok: true,
        path: join(root, ".context", "comprehension-log.md"),
      });
      const recorder = createResearchRecorder(root, true, "");
      expect(recorder.appendTask(makeTaskEvent())).toEqual({
        ok: true,
        noop: false,
      });
      expect(
        resolveEffect(rules, mapAction("write"), ".context/progress.md"),
      ).toBe("allow");
      writeFixture(
        root,
        ".context/progress.md",
        "# progress\n\n- legacy state\n",
      );

      expect(
        readFileSync(join(root, ".context", "comprehension-log.md"), "utf-8"),
      ).toBe(`${COMPREHENSION_LOG_HEADER}\n${row}\n`);
      const dataset = readFileSync(
        join(root, ".context", "research-dataset.jsonl"),
        "utf-8",
      ).trim();
      expect(JSON.parse(dataset)).toEqual({
        ...makeTaskEvent(),
        session_id: "none",
      });
      expect(existsSync(join(root, ".context", "sessions"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
