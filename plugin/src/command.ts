import { readAsset } from "./assets";

/** A kit command packaged from plugin/assets/commands/. */
export interface PackagedCommand {
  name: string;
  description: string;
  agent: string;
  /** Markdown body of the command file (frontmatter stripped, trimmed). */
  body: string;
}

function frontmatterValue(
  frontmatter: string,
  key: string,
): string | undefined {
  const value = new RegExp(`^${key}:\\s*(.+)$`, "m").exec(frontmatter)?.[1];
  return value?.trim();
}

function loadPackagedCommand(assetName: string, name: string): PackagedCommand {
  const raw = readAsset(`commands/${assetName}.md`);
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) {
    throw new Error(`packaged ${assetName}.md has no frontmatter block`);
  }
  const description = frontmatterValue(match[1], "description");
  const agent = frontmatterValue(match[1], "agent");
  if (!description || !agent) {
    throw new Error(
      `packaged ${assetName}.md frontmatter needs description and agent`,
    );
  }
  return {
    name,
    description,
    agent,
    body: raw.replace(/^---\r?\n[\s\S]*?\r?\n---/, "").trim(),
  };
}

/** Load the packaged /start-session command (mirrors command/start-session.md). */
export function loadPackagedStartSession(): PackagedCommand {
  return loadPackagedCommand("start-session", "start-session");
}

/** Load the packaged /recall command (mirrors command/recall.md). */
export function loadPackagedRecall(): PackagedCommand {
  return loadPackagedCommand("recall", "recall");
}

/** Load the packaged /quick command (mirrors command/quick.md). */
export function loadPackagedQuick(): PackagedCommand {
  return loadPackagedCommand("quick", "quick");
}

/** Load the packaged /research-mode command (mirrors command/research-mode.md). */
export function loadPackagedResearchMode(): PackagedCommand {
  return loadPackagedCommand("research-mode", "research-mode");
}

/** Load the packaged /close-session command (mirrors command/close-session.md). */
export function loadPackagedCloseSession(): PackagedCommand {
  return loadPackagedCommand("close-session", "close-session");
}

/** Load the packaged /grill-me command (mirrors command/grill-me.md). */
export function loadPackagedGrillMe(): PackagedCommand {
  return loadPackagedCommand("grill-me", "grill-me");
}

/**
 * Render a command body for delivery: replace every `$ARGUMENTS` placeholder
 * with the trimmed incoming prompt text (empty string when the host supplied
 * no text). The text is inserted literally: dollar replacement patterns
 * ($$, $&, $` and $') in the prompt are never interpreted.
 * Bodies without the placeholder are returned byte-identical.
 */
export function renderCommandBody(body: string, prompt: unknown): string {
  const rawText =
    typeof prompt === "object" && prompt !== null
      ? (prompt as { text?: unknown }).text
      : undefined;
  const text = typeof rawText === "string" ? rawText.trim() : "";
  return body.replaceAll("$ARGUMENTS", () => text);
}

/** Every command the plugin registers, in stable order. */
export function loadPackagedCommands(): PackagedCommand[] {
  return [
    loadPackagedStartSession(),
    loadPackagedQuick(),
    loadPackagedRecall(),
    loadPackagedResearchMode(),
    loadPackagedCloseSession(),
    loadPackagedGrillMe(),
  ];
}
