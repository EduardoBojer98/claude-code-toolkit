---
name: handoff
description: Hand the current task to Claude (cloud). Writes .handoff/HANDOFF.md with the task, context, files, work done and open problems, so `claude-cloud --handoff` can continue it. Use when the task is beyond you, a check failed twice, or the user types /handoff.
---

# Handoff

Write `.handoff/HANDOFF.md` at the git root (or the current directory). Use exactly these headings:

```markdown
# Handoff
## Task
<the user's request, in their words>
## Context
<stack, how to run the checks, anything you learned about the code>
## Files
- `path` — read | changed — one line on why
## Done
- <what you did> — check: `<command>` → PASS/FAIL
## Open
- <what is not solved, the exact error, what you tried>
```

Rules:
- Facts only: commands you ran and what they printed. Write "not run" for anything you did not check.
- `## Open` must say what is still unsolved (never "none"): that is what Claude picks up.
- List only files that exist, as repo-relative paths in backticks.
- No secrets, no `.env` contents.
- Add `.handoff/` to `.git/info/exclude` if it is a git repo and the line is not there yet.

Then reply: `ESCALATE: run claude-cloud --handoff` and stop.
