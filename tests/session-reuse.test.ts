/**
 * tests/session-reuse.test.ts — release 1.7.0 F4 session reuse at 40% child
 * occupancy (#229).
 *
 * Pins the static prompt/doc surface plus the unchanged runtime contract:
 *   - `agents/orchestrator.md` `## Cache And Session Reuse` carries the #229
 *     rule: respawn the same child session (`sessionID`) while occupancy is
 *     at or below 40%, occupancy = child token usage (`input + cache.read`)
 *     against the model context window when exposed, above 40% a NEW child
 *     session with a one-shot handoff state summary, in-place compaction
 *     only where the runtime genuinely exposes it for sub-sessions, and an
 *     unknown signal (the kit does not measure it) preferring a new child
 *     session with a handoff summary;
 *   - the old "let the runtime compact it" same-session wording is gone;
 *   - `docs/CONFIGURATION.md` `### Session reuse` mirrors the rule and names
 *     the OpenCode 2 limitation (`plugin/src/runtime/opencode-plugin.ts`,
 *     `plugin/types/opencode-plugin-shim.d.ts` have no session-usage
 *     surface);
 *   - `README.md` keeps the 40% wording and the link;
 *   - negative pin: `PluginContext.session` in both runtime files exposes
 *     only `prompt` and optional `switchAgent` — no occupancy/usage API was
 *     added.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO_ROOT = join(import.meta.dir, "..");

/** Same normalization as intake-triage: compare content, not the CRLF host. */
const readNormalized = (relPath: string): string =>
  readFileSync(join(REPO_ROOT, relPath), "utf-8")
    .split(String.fromCharCode(13))
    .join("");

/** Slice between two headings (the second heading excluded). */
const between = (source: string, from: string, to: string): string => {
  const start = source.indexOf(from);
  if (start === -1) return "";
  const end = source.indexOf(to, start + from.length);
  return end === -1 ? source.slice(start) : source.slice(start, end);
};

/** Body of one Markdown heading, up to the next heading of any level. */
const sectionOf = (source: string, heading: string): string => {
  const start = source.indexOf(heading);
  if (start === -1) return "";
  const body = source.slice(start + heading.length);
  const next = body.search(/^#{1,6} /m);
  return next === -1 ? body : body.slice(0, next);
};

const ORCH = readNormalized("agents/orchestrator.md");
const DOCS = readNormalized("docs/CONFIGURATION.md");
const README = readNormalized("README.md");
const RUNTIME_TS = readNormalized("plugin/src/runtime/opencode-plugin.ts");
const SHIM = readNormalized("plugin/types/opencode-plugin-shim.d.ts");

const ORCH_SECTION = between(
  ORCH,
  "## Cache And Session Reuse",
  "## Comprehension Gate",
);
const DOCS_REUSE = sectionOf(DOCS, "### Session reuse");
const README_LINE = README.split("\n").find((line) =>
  line.includes("docs/CONFIGURATION.md#prompt-caching-and-session-reuse"),
);

/** The declared `session: { ... };` member of `PluginContext`. */
const sessionBlock = (source: string): string => {
  const start = source.indexOf("session: {");
  if (start === -1) return "";
  const end = source.indexOf("};", start);
  return end === -1 ? source.slice(start) : source.slice(start, end + 2);
};

describe("session-reuse — orchestrator.md Cache And Session Reuse", () => {
  test("the section exists and keeps the configuration pointer", () => {
    expect(ORCH_SECTION.length).toBeGreaterThan(0);
    expect(ORCH_SECTION).toContain(
      'Configuration lives in `README.md` ("Prompt caching and session reuse")',
    );
    expect(ORCH_SECTION).toContain("warming never reaches subagent sessions");
  });

  test("keeps the same-bounded-task bullet and the carve-outs verbatim", () => {
    expect(ORCH_SECTION).toContain(
      "- Reuse the previous `subagent` call's `sessionID` only while the next delegation continues the same bounded task; state in one line which you did.",
    );
    expect(ORCH_SECTION).toContain(
      "- Start a new child session for a new feature or a security-sensitive, context-heavy, or isolation-sensitive task; never across unrelated tasks or after a possibly-stale failed verification.",
    );
  });

  test("states the at-or-below-40% same-session respawn rule", () => {
    expect(ORCH_SECTION).toMatch(
      /Respawn the same child session \(the previous child's `sessionID`\)/,
    );
    expect(ORCH_SECTION).toMatch(/at or below 40%/);
    expect(ORCH_SECTION).toMatch(/continues the same bounded task/);
    expect(ORCH_SECTION).toMatch(/prompt-cache hit/);
  });

  test("defines occupancy as input + cache.read against the context window", () => {
    expect(ORCH_SECTION).toContain("`input + cache.read`");
    expect(ORCH_SECTION).toMatch(/child token usage/);
    expect(ORCH_SECTION).toMatch(/model context window/);
    expect(ORCH_SECTION).toMatch(
      /when the runtime or provider exposes that signal/,
    );
  });

  test("above 40% opens a NEW child session with a one-shot handoff summary", () => {
    expect(ORCH_SECTION).toMatch(/Above 40%, do NOT reuse the session/);
    expect(ORCH_SECTION).toMatch(
      /open a NEW child session for the continuation/,
    );
    expect(ORCH_SECTION).toMatch(/one-shot handoff state summary/);
    expect(ORCH_SECTION).toMatch(
      /shipped commits, touched files, remaining steps/,
    );
    expect(ORCH_SECTION).toMatch(
      /already in the child's final report or background result/,
    );
  });

  test("sanctions in-place compaction only where genuinely exposed", () => {
    expect(ORCH_SECTION).toMatch(
      /In-place compaction of the same session is sanctioned only where the runtime genuinely exposes it for sub-sessions/,
    );
    expect(ORCH_SECTION).toMatch(/never assume it exists/);
  });

  test("treats an absent signal as unknown and prefers a new child session", () => {
    expect(ORCH_SECTION).toMatch(
      /When no signal is exposed, occupancy is unknown/,
    );
    expect(ORCH_SECTION).toMatch(/the kit does not measure it/);
    expect(ORCH_SECTION).toMatch(
      /prefer a new child session with a handoff summary over guessing/,
    );
  });

  test("the old same-session compaction wording is gone", () => {
    expect(ORCH).not.toMatch(/let the runtime compact it/i);
    expect(ORCH).not.toMatch(
      /Compaction precedes a new session for a continuing task/i,
    );
    expect(ORCH).not.toMatch(
      /exceeds 40% and the runtime or provider exposes that signal, reuse the same session/i,
    );
  });
});

describe("session-reuse — docs/CONFIGURATION.md mirror and limitation", () => {
  test("the Session reuse section mirrors the 40% rule", () => {
    expect(DOCS_REUSE.length).toBeGreaterThan(0);
    expect(DOCS_REUSE).toMatch(
      /Respawn the same child session \(the previous child's `sessionID`\)/,
    );
    expect(DOCS_REUSE).toMatch(/at or below 40%/);
    expect(DOCS_REUSE).toContain("`input + cache.read`");
    expect(DOCS_REUSE).toMatch(
      /open a NEW child session for the continuation and pass a one-shot handoff state summary/,
    );
    expect(DOCS_REUSE).toMatch(
      /In-place compaction of the same session is sanctioned only where the runtime genuinely exposes it for sub-sessions/,
    );
    expect(DOCS_REUSE).toMatch(/the kit does not measure it/);
    expect(DOCS_REUSE).not.toMatch(/compact\/summarize in the same session/);
  });

  test("documents the OpenCode 2 PluginContext limitation with both runtime files", () => {
    expect(DOCS_REUSE).toContain("OpenCode 2");
    expect(DOCS_REUSE).toContain("`PluginContext`");
    expect(DOCS_REUSE).toContain(
      "plugin/src/runtime/opencode-plugin.ts:110-138",
    );
    expect(DOCS_REUSE).toContain(
      "plugin/types/opencode-plugin-shim.d.ts:102-130",
    );
    expect(DOCS_REUSE).toMatch(
      /exposes no session read, usage or child-result surface/,
    );
    expect(DOCS_REUSE).toMatch(/cannot observe child occupancy/);
    expect(DOCS_REUSE).toMatch(/policy stays prompt-level/);
    expect(DOCS_REUSE).toMatch(/no API or measurement/);
  });

  test("docs keep the canonical pointer to the orchestrator policy", () => {
    expect(DOCS_REUSE).toContain("`## Cache And Session Reuse`");
    expect(DOCS_REUSE).toContain("`agents/orchestrator.md`");
  });
});

describe("session-reuse — README link and wording", () => {
  test("README keeps the 40% wording and the session-reuse link", () => {
    expect(README_LINE).toBeDefined();
    expect(README_LINE).toMatch(/same-session reuse up to 40% child occupancy/);
    expect(README_LINE).toContain(
      "docs/CONFIGURATION.md#prompt-caching-and-session-reuse",
    );
  });
});

describe("session-reuse — no fake occupancy API in the runtime contract", () => {
  test("opencode-plugin.ts PluginContext.session exposes only prompt and switchAgent", () => {
    const block = sessionBlock(RUNTIME_TS);
    expect(block).toContain("prompt(input: Record<string, unknown>)");
    expect(block).toContain("switchAgent?(");
    expect(block).not.toMatch(/usage|occupancy|token|compact|contextWindow/i);
  });

  test("the shim PluginContext.session exposes only prompt and switchAgent", () => {
    const block = sessionBlock(SHIM);
    expect(block).toContain("prompt(input: Record<string, unknown>)");
    expect(block).toContain("switchAgent?(");
    expect(block).not.toMatch(/usage|occupancy|token|compact|contextWindow/i);
  });
});
