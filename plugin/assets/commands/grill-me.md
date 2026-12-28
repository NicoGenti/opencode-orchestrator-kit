---
description: Grill an ambiguous request with the workflow-intake grilling protocol — design-tree rounds via the question tool, then restate and confirm before routing.
agent: orchestrator
---

Grill this request before routing anything:

$ARGUMENTS

When no arguments were given (the line above is empty), ask the user what to grill before starting — never guess or invent a request. Otherwise:

1. Load the `workflow-intake` skill and run its `## Grilling protocol` on the request above.
2. Work the design tree in rounds: exactly one `question` call per round with every frontier question in `questions[]`, each a numbered `header` of at most 30 characters, 2–4 concrete `options` with the recommended answer first and labelled `(Recommended)`, and a plain-text fallback when the tool is unavailable.
3. Append the settled answers append-only to the session shard's `.context/sessions/<session-id>/decisions.md` (`- YYYY-MM-DD: <content> — <why/status>`); never rewrite existing entries.
4. Restate the settled spec and explicitly confirm it with the user before routing or delegating. The restated spec itself is not persisted.
