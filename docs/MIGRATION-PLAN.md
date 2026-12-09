# Migration and rollback plan

**Done on 2026-12-10.** `main` was fast-forwarded to the Phase 4 commits (`4d57c45`, `c1db86c`) and installed in
two hops (steps 1–5 below); `~/.claude` now links into the main checkout `~/Documents/projects/claude-setup`. A full
backup taken before the migration is in `~/claude-backups/pre-phase4-20261209-235307/` (outside the repo; it holds
credentials, mode 600). Steps 6–7 are still open. This file stays as the record and the rollback guide.

## Ground rules

- Never touched by the migration: `~/.claude/.credentials.json` and `~/.claude.json` (login, MCP servers),
  `~/.claude/projects`, history, memory, `~/.claude/settings.local.json`, third-party skills and agents
  (impeccable, hyperframes, emil-design-eng), `~/.local/bin/claude-mem`, `~/colibri`, `~/colibri-models`, Ollama models.
- **Never edit a checkout while `~/.claude` points into it.** That is what broke the live config earlier
  (IMPLEMENTATION-REPORT.md). So the install goes in two hops, and a checkout is only changed while nothing links to it.
  `claude-doctor` fails if the live checkout has uncommitted changes.
- The installer refuses to run from a checkout with uncommitted changes, so links always serve a commit.

## Installer safeguards (each one tested)

| When | What | On failure |
|---|---|---|
| Preflight | clean git checkout at a commit; every link source exists; template, local and current `settings.json` are valid JSON; every hook command of ours in the merged `~/.claude/settings.json` and in `local/settings.json` (Stop included) resolves to an executable script; current hooks reported as `before:` | abort, nothing changed |
| Snapshot | every link in `~/.claude`, `agents/`, `skills/`, `hooks/`, `~/.claude-local`, `~/.local/bin` with its target, plus a copy of `settings.json`, in `claude-setup-backups/<time>/snapshot/`, then `sha256sum -c` and a byte compare | abort, nothing changed |
| Apply | links, retirement of links into this **or the previous** checkout, settings merge; every change goes into `manifest.txt` (created dirs included) | any failing command rolls the run back from the manifest |
| Postflight | every managed link resolves to its source; no dangling link into either checkout; every hook command of ours in both configs resolves | roll back, exit 1 |

## Steps (1–5 done 2026-12-10; 6–7 open)

| # | Step | Command | Undo |
|---|---|---|---|
| 1 | Hop 1: install from the worktree (links → worktree). From here on, do not edit the worktree. | `bash ~/Documents/projects/claude-setup-phase4/claude-code/install.sh --dry-run`, then without `--dry-run` | `bash …/claude-setup-phase4/claude-code/install.sh --uninstall` |
| 2 | Verify | `claude-setup-test`, `claude-doctor`, `claude-local -p "Reply OK"`, `claude-cloud -p "/status"`, one normal session | — |
| 3 | Merge into the main checkout (nothing links to it now) | `git -C ~/Documents/projects/claude-setup merge --ff-only overhaul/phase4` (or a merge commit as ediboieru@gmail.com) | `git reset --hard 2f693c6` (your OK) |
| 4 | Hop 2: install from main (re-points every link from the worktree to main, retires leftovers) | `bash ~/Documents/projects/claude-setup/claude-code/install.sh --dry-run`, then without | `--uninstall` (then hop 1's `--uninstall`) |
| 5 | Verify again (step 2), then remove the worktree | `git worktree remove ../claude-setup-phase4` | — |
| 6 | Optional, after you are happy: `ollama rm qwen3.5:9b` (6.6 GB) and the old `qwen3.5-4b-32k`/`-64k` and bench variants | `ollama rm …` | `ollama pull qwen3.5:9b` |
| 7 | Optional: delete `~/colibri` and `~/colibri-models` (~14 GB) | your call | re-clone / re-download |

Rolling back after step 5 needs the worktree only for hop 1's undo; hop 2's undo alone returns to the worktree
links, so keep the worktree until you are sure.

Two items the installer does not do, because they edit files this repo does not manage (each needs your OK):
- `~/.claude/settings.local.json` turns on `frontend-design` (a third design skill) and has a stale
  `graphify: off` override. Proposal: remove both lines.
- `shopify-dev-mcp` is a user-scope MCP server in `~/.claude.json` (loads everywhere). Proposal: remove it there
  and add it per Shopify project (`claude mcp add --scope project …`).

## What the install changes (dry-run against your real `~/.claude`)

Full output: [MIGRATION-DRYRUN.txt](MIGRATION-DRYRUN.txt): hop 1 (`install.sh --dry-run` from the worktree) against
your real `~/.claude`. Hop 2 changes only where the links point (worktree → main), with the same content.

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

## Mods (session-dashboard)

The installer does not enable the mod: `session-dashboard@claude-setup` stays `false` in `enabledPlugins`, and
local mode loads no plugins. Turn it on yourself after migration (`/plugin install …`, [MODS.md](MODS.md)).
What the redesign adds that runs without the mod, all additive and safe to keep after a rollback:
- `escalate.py` state file: new fields `problems`, `handoff`, `handoff_mtime`, written together whenever the hook
  validates the handoff (prompt escalation, Stop). `resolved` is still set only at Stop, which re-validates.
- `claude-cloud --handoff`: writes `<project>/.handoff/sent.json` (not on `CLAUDE_CLOUD_DRY_RUN`); `.handoff/`
  is already git-ignored.
- `claude-bench`: writes `~/.local/state/claude-setup/bench.json` (outside `~/.claude`; delete it freely). It
  already exists on this machine: the 2026-12-09 wp-filter bench run created it.

## Rollback

Each hop is one install run with its own manifest; undo them newest first. The phase-4 worktree was removed after
the migration, so recreate it first: hop 2's undo points the links back into it.
```bash
git -C ~/Documents/projects/claude-setup worktree add ../claude-setup-phase4 c1db86c
bash ~/Documents/projects/claude-setup/claude-code/install.sh --uninstall           # hop 2 → links back to the worktree
bash ~/Documents/projects/claude-setup/claude-code/install.sh --uninstall           # hop 1 → the pre-migration setup
```
Each undo removes the links that run created, puts back every link and file it moved, restores `settings.json`,
removes dirs it created (if empty), and keeps whatever it replaced in `~/.claude/claude-setup-backups/undo-<time>/`.
Tested in a fake home: two hops installed and undone in order restore every file and link exactly. Then, to return
the main checkout too: `git -C ~/Documents/projects/claude-setup reset --hard 2f693c6` (asks first).
Last resort: move `~/.claude` aside and unpack `home-claude.tar.zst` from the full backup in `~`.
A failed install rolls itself back; the verified snapshot of the state before it stays in
`claude-setup-backups/<time>/snapshot/` (`links.tsv`, `settings.json`, `SHA256SUMS`).

One piece:
- Settings only: `cp ~/.claude/claude-setup-backups/<time>/.claude/settings.json ~/.claude/settings.json`
- A removed agent or skill: `git show 2f693c6:claude-code/agents/<file> > …`, or move its link back from the backup dir.
- Local mode only: remove `~/.claude-local` (links only, no credentials) and the five `~/.local/bin/claude-*` links.
- A plugin for one project: `bash claude-code/enable-plugins.sh seo .`

## Verification after migration

`claude-setup-test` (offline), `claude-doctor` (all ok), a second `install.sh --dry-run` showing no changes,
`claude-local -p "Reply OK"` and `claude-local --model qwen -p "Reply OK"`, `claude-cloud -p "/status"` showing your
normal login, `/context` in a cloud session (~35k) and a local one (~13k).
