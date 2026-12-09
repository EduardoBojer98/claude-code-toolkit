# Migration and rollback plan

State on 2026-12-09: Phase 4 is implemented on branch `overhaul/phase4` in the worktree
`~/Documents/projects/claude-setup-phase4`. The main checkout `~/Documents/projects/claude-setup` (branch
`overhaul/local-first`) is unchanged at `2f693c6`, which is what `~/.claude` links to today. **Nothing in `~/.claude`,
`~/.claude-local` or `~/.local/bin` has been changed.** Every step below waits for your explicit approval.

## Ground rules

- Never touched by the migration: `~/.claude/.credentials.json` and `~/.claude.json` (login, MCP servers),
  `~/.claude/projects`, history, memory, `~/.claude/settings.local.json`, third-party skills and agents
  (impeccable, hyperframes, emil-design-eng), `~/.local/bin/claude-mem`, `~/colibri`, `~/colibri-models`, Ollama models.
- Everything the installer replaces is moved to `~/.claude/claude-setup-backups/<time>/`, never deleted, and listed
  in that run's `manifest.txt`. `install.sh --uninstall` replays the manifest backwards.
- `~/.claude` links into the checkout. The moment the new files land in the main checkout, the old links to
  removed files break, so step 2 runs straight after step 1.

## Steps (need your OK)

| # | Step | Command | Undo |
|---|---|---|---|
| 1 | Bring the branch into the main checkout (needs commits: one on `overhaul/phase4`, then a merge). `bench/results/` is git-ignored (raw transcripts; the numbers are in BENCHMARK.md) | `git -C ~/Documents/projects/claude-setup-phase4 add -A && git -c user.email=ediboieru@gmail.com commit …`, then in the main checkout `git merge overhaul/phase4` | `git reset --hard 2f693c6` in the main checkout (your OK) |
| 2 | Preview, then install | `bash claude-code/install.sh --dry-run`, then `bash claude-code/install.sh` | `bash claude-code/install.sh --uninstall` |
| 3 | Check | `claude-setup-test`, `claude-doctor`, `claude-local -p "Reply OK"`, `claude-cloud -p "/status"` | — |
| 4 | Remove the worktree | `git worktree remove ../claude-setup-phase4` | — |
| 5 | Optional, after you are happy: `ollama rm qwen3.5:9b` (6.6 GB) and the old `qwen3.5-4b-32k`/`-64k` and bench variants | `ollama rm …` | `ollama pull qwen3.5:9b` |
| 6 | Optional: delete `~/colibri` and `~/colibri-models` (~14 GB) | your call | re-clone / re-download |

Two items the installer does not do, because they edit files this repo does not manage (each needs your OK):
- `~/.claude/settings.local.json` turns on `frontend-design` (a third design skill) and has a stale
  `graphify: off` override. Proposal: remove both lines.
- `shopify-dev-mcp` is a user-scope MCP server in `~/.claude.json` (loads everywhere). Proposal: remove it there
  and add it per Shopify project (`claude mcp add --scope project …`).

## What the install changes (dry-run against your real `~/.claude`)

Full output: [MIGRATION-DRYRUN.txt](MIGRATION-DRYRUN.txt) (run with `CLAUDE_SETUP_LINK_ROOT` pointing at the main
checkout, so the link targets are the real ones).

**Add (new links):**
- `~/.claude/agents/reviewer.md`, `~/.claude/skills/orchestrate`
- `~/.claude-local/` (new dir): `CLAUDE.md`, `settings.json`, `hooks`, `skills/handoff`, `skills/debug`
- `~/.local/bin/`: `claude-local`, `claude-cloud`, `claude-bench`, `claude-doctor`, `claude-setup-test`

**Replace (same link, new content behind it):** `~/.claude/CLAUDE.md`, the hooks dir (`guard-bash.sh`,
`guard-secrets.sh`, new `orchestrate-gate.sh`), `skills/debug`, `skills/local-models`, `skills/web-dev-standards`,
`agents/{Explore,implementer,qa,researcher}.md`, `~/.local/bin/{local-llm,security-scan}`.

**Remove (links moved to the backup dir):**
- agents `council-correctness`, `council-security`, `council-simplicity`, `council-free`, `free-worker`, `po-pm`, `test-runner`
- skills `council`, `po`
- `~/.local/bin/claude-free`, `~/.local/bin/local-llm-bench` (now `claude-bench --quick`)

**`~/.claude/settings.json` (backed up first; your other values untouched):**
- `enabledPlugins`: `claude-seo` and `ui-ux-pro-max` → `false` (per project: `enable-plugins.sh seo|design`)
- `hooks.Stop`: `council-gate.sh` and `po-gate.sh` entries → one `orchestrate-gate.sh` entry
- `permissions.allow`: − `claude-free -p *`, − `local-llm-bench *`; + `claude-setup-test`, `claude-doctor`
- `permissions.ask`: + `git checkout .`, `git branch -D *`, `git branch --delete --force *`, `git stash drop *`,
  `git stash clear`, `git switch --discard-changes *`, `git switch -f *`
- `permissions.deny`: − `Agent(council-free)`, − `Agent(free-worker)`
- `skillOverrides`: + the six HyperFrames skills `off`

## Old vs new

| | Old (installed) | New |
|---|---|---|
| Cloud context per request | 41.8k measured | 35.3k measured with the plugin/skill changes; ~34.5k estimated with the agent changes |
| Local mode | `claude-free` on Ollama Cloud (no credits) | `claude-local` on gemma4:e4b / qwen3.5:4b, 13.3k per request, own config, no login |
| Escalation | none | `handoff` skill → `claude-cloud --handoff` |
| Agents | 11 | 5 (Explore, implementer, researcher, reviewer, qa) |
| Orchestration | `/po` + `/council`, 2 Stop gates, PM layer | `/orchestrate`, 1 gate, capped |
| Destructive git | prefix ask rules (missed `git -C`, chains, `branch -D`) | ask rules + guard-bash ask in any form; force push blocked |
| `.env` | Read denied | Read denied, overwrite blocked (Write and shell), echo/dump blocked |
| Rollback | manual moves | `install.sh --uninstall` from a manifest |
| Health/tests | `scripts/doctor.sh`, `scripts/test.sh` | `claude-doctor`, `claude-setup-test` on PATH |

## Rollback

Everything the install did:
```bash
bash claude-code/install.sh --uninstall
```
It removes the links that run created, puts back every link and file it moved, restores `settings.json`, and keeps
whatever it replaced in `~/.claude/claude-setup-backups/undo-<time>/`. Then, to return the checkout too:
`git -C ~/Documents/projects/claude-setup reset --hard 2f693c6` (asks first) and the old links resolve again.

One piece:
- Settings only: `cp ~/.claude/claude-setup-backups/<time>/.claude/settings.json ~/.claude/settings.json`
- A removed agent or skill: `git show 2f693c6:claude-code/agents/<file> > …`, or move its link back from the backup dir.
- Local mode only: remove `~/.claude-local` (links only, no credentials) and the five `~/.local/bin/claude-*` links.
- A plugin for one project: `bash claude-code/enable-plugins.sh seo .`

## Verification after migration

`claude-setup-test` (offline), `claude-doctor` (all ok), a second `install.sh --dry-run` showing no changes,
`claude-local -p "Reply OK"` and `claude-local --model qwen -p "Reply OK"`, `claude-cloud -p "/status"` showing your
normal login, `/context` in a cloud session (~35k) and a local one (~13k).
