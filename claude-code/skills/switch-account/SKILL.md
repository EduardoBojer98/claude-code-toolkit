---
name: switch-account
description: Prepare to continue this task on the user's other Claude account. Writes .handoff/HANDOFF.md and prints how to resume this exact session after switching to the other account. Use when the user types /switch-account or says they hit their usage limit and want to move to the other account.
---

# Switch account

Transcripts (`~/.claude/projects/`), memory, CLAUDE.md, skills and settings are shared by every login on
this machine. Only the desktop sidebar list is per account. So the other account can pick up this session itself;
the handoff file is the fallback when it can't.

1. Write `.handoff/HANDOFF.md` at the git root (or the current directory), with exactly these headings:

   ```markdown
   # Handoff
   ## Task
   <the user's request, in their words>
   ## Context
   <stack, how to run the checks, decisions made, anything learned about the code>
   ## Files
   - `path` — read | changed — one line on why
   ## Done
   - <what you did> — check: `<command>` → PASS/FAIL
   ## Open
   - <what is not finished, the next step, any exact error>
   ```

   Facts only ("not run" for anything unchecked). `## Open` is never "none". Only files that exist,
   repo-relative, in backticks. No secrets. Add `.handoff/` to `.git/info/exclude` if the line is missing.

2. Validate it: `python3 ~/.claude/hooks/claude-setup/escalate.py check .handoff/HANDOFF.md`; fix what it reports.

3. Find this session's id: the newest transcript for this folder,
   `ls -t ~/.claude/projects/$(pwd | sed 's#[/.]#-#g')/*.jsonl | head -1` (the file name without `.jsonl`).

4. Reply with only this, filled in:

   ```
   Handoff written: .handoff/HANDOFF.md
   Desktop: open Claude Desktop Account Manager and press Switch next to the other account. Don't sign out
            yourself: that ends the saved login. This session is then in the sidebar. If not: new session here, say
            "continue from .handoff/HANDOFF.md".
   Terminal: close this session, press Switch in Account Manager, then: claude --resume <session id>
   ```
