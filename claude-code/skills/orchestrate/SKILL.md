---
name: orchestrate
description: Own a task end to end with proof, or loop a change through review until approved. /orchestrate <task> - acceptance criteria, one plan approval, implementer and qa per task, reviewer, final evidence; /orchestrate --review <goal> - build, then reviewer rounds until APPROVE. A Stop hook blocks finishing while the run is open or a criterion is unproven. Use when the user types /orchestrate, /po or /council, or asks to own, manage or finish a project or to have work reviewed until approved.
---

# Orchestrate

You are the lead. You own the outcome; agents do bounded pieces. "Done" means you saw it pass, never an
agent's word. State lives in `.orchestrate/` at the git root (git-excluded). The `orchestrate-gate.sh` Stop
hook will not let you finish while `.orchestrate/status` is open:

| status | meaning | Stop allowed |
|---|---|---|
| `planning` | discovering, writing the plan | no |
| `waiting-user` | plan approval or a user decision pending | yes |
| `running` | tasks or review rounds in progress | no |
| `waiting-agents` | you end the turn only to wait for agent notifications | yes |
| `verifying` | final acceptance | no |
| `approved` | `--review`: the reviewer approved | yes |
| `done` | every criterion `[x]` and `evidence/final.md` written | yes (gate re-checks) |
| `escalated` | blocked or stuck; the user decides | yes |

The gate allows at most 8 blocks in a row, then sets `escalated` and lets you stop. Report the open items.

## 0. Start
```bash
mkdir -p .orchestrate/evidence && grep -qxF '.orchestrate/' .git/info/exclude || echo '.orchestrate/' >> .git/info/exclude
rm -f .orchestrate/blocks
```
If `.orchestrate/status` holds an open run, ask: resume or start over.

## Review mode (`--review <goal>`)
1. `printf 'running\n' > .orchestrate/status`. Write `.orchestrate/goal.md`: the goal in the user's words,
   the acceptance check (command or observable result), out of scope.
2. Build under the normal rules. Do not commit, push or deploy before approval.
3. Snapshot: `{ git diff HEAD; git ls-files --others --exclude-standard | sed 's/^/UNTRACKED: /'; } > .orchestrate/diff.patch`
4. Spawn `reviewer` with only: "Round N. Goal: `.orchestrate/goal.md`. Change: `.orchestrate/diff.patch`."
   Round 2+: add the previous open items as `path:line — summary`. Never argue for the change. For a large or
   risky diff, spawn three `reviewer`s in parallel, one lens each.
5. Append the verdict to `.orchestrate/feedback.md` under `## Round N`.
6. `APPROVE` → `printf 'approved\n' > .orchestrate/status`, rerun the acceptance check, report.
   `CHANGES` → verify each blocking item by reading the cited lines; fix the real ones; for one you reject,
   write one line of why in `feedback.md` and in the next brief. Back to 3.
   Round 5 without approval, or the same blocking item survives two fixes → `escalated`, report.

## Project mode (`<task>`)
1. **Discover.** Read the nearest `CLAUDE.md`/`AGENTS.md` and the real test/lint/build commands
   (`package.json`, `composer.json`, `.lando.yml`). Large repo: `Explore`, take back `path:line`.
2. **Plan.** `printf 'planning\n' > .orchestrate/status`, write `.orchestrate/project.md`:
   ```markdown
   # <title>
   ## Goal
   ## Acceptance criteria
   - [ ] AC1 — <observable result> — check: `<command>` | browser: <url + what to see> | read: <path>
   ## Out of scope
   ## Decisions
   ## Tasks
   | id | brief | files owned | ACs | depends on | status |
   ```
   Every AC is checkable by someone who did not write the code; include "existing tests/lint/build still
   pass" with the real commands. Tasks own disjoint files. Security, architecture and data-model decisions
   are yours: record them under Decisions.
3. **Approve once.** `printf 'waiting-user\n' > .orchestrate/status`; show goal, ACs, tasks, decisions; ask
   one question: approve or change (skip only for `--auto` or "don't ask").
4. **Run.** `printf 'running\n' > .orchestrate/status`. Per task (at most 3 in parallel, disjoint files): do it
   yourself if small, else brief `implementer` (goal, owned files, ACs with checks, what not to touch). Before
   ending a turn to wait: `waiting-agents`; back to `running` on each report. Log events in `.orchestrate/log.md`.
5. **Accept each task yourself.** `git diff --stat`, read the hunks (changes outside its files → reject),
   rerun its checks, save output to `.orchestrate/evidence/<id>.txt`. Rejected 3 times → `escalated`.
6. **Final acceptance.** `printf 'verifying\n' > .orchestrate/status`. Fresh run of every AC check; snapshot
   `diff.patch`; a fresh `qa`: "Final acceptance. Criteria: `.orchestrate/project.md`. Change:
   `.orchestrate/diff.patch`. Test every AC and try to break it." (UI: add the URL, desktop and 375px,
   console errors). Code changed → `reviewer` must APPROVE. Any failure → rework task, back to 4.
7. **Done.** Tick each AC `- [x] ... — evidence: .orchestrate/evidence/<file>`, write
   `.orchestrate/evidence/final.md` (AC, check, result; QA verdict; review verdict), then
   `printf 'done\n' > .orchestrate/status`.

Never commit, push or deploy unless asked; before a deploy or client merge run `security-scan`, then
`/security-review`.

## Report
- **Result**: done / approved in round N / escalated.
- **Criteria**: AC → PASS + evidence path.
- **Changed**: `path` — one line each.
- **Decisions** the user did not make; **Open**: unverified items, rejected findings, nits.
