# Claude Code Toolkit

A local-first [Claude Code](https://code.claude.com) setup for a full-stack web developer. A local model does the
everyday work for free; Claude does what the local model cannot; switching between them is explicit and
yours, never automatic.

[How it works](#how-it-works) · [Requirements](#requirements) · [Install](#install) · [Daily use](#daily-use) ·
[Escalation and handoff](#escalation-and-handoff) · [Two accounts](#two-accounts) · [What's included](#whats-included) ·
[Session dashboard](#session-dashboard) · [Benchmarks](#benchmarks) · [Security](#security) ·
[Update, troubleshoot, uninstall](#update-troubleshoot-uninstall) · [Docs](#docs)

## How it works

Two Claude Code configurations, each started by its own launcher:

| | `claude-local` | `claude-cloud` |
|---|---|---|
| Model | Ollama on this machine: **gemma4:e4b** (primary), **qwen3.5:4b** (`--model qwen`) | Claude, on your normal claude.ai login |
| Config | `~/.claude-local`: lean `CLAUDE.md`, guard hooks, escalation hook; no plugins, MCP or login | `~/.claude`: full setup with agents, skills, plugins |
| Cost | 0 plan usage | your plan |

The repo is installed as symlinks, so the repo is the source of truth: edit here, never in `~/.claude`.
Design, measurements and trade-offs: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Requirements

- Linux (built and tested on CachyOS/Arch) with `git`, `jq`, `python3`, `sha256sum`
- [Claude Code](https://code.claude.com), logged in with a claude.ai account (tested on 2.1.337)
- [Ollama](https://ollama.com) for local mode (tested on an RTX 3050 Laptop, 4 GB VRAM, 16 GB RAM)
- Optional: Node 24 (plugins, MCP), `gitleaks` + `osv-scanner` + `semgrep` (for `security-scan`), Lando/Docker (WordPress)

Full setup of a new machine, including the third-party plugins: [docs/NEW-MACHINE.md](docs/NEW-MACHINE.md).

## Install

```bash
git clone https://github.com/EduardoBojer98/claude-code-toolkit.git ~/Documents/projects/claude-setup
```

```bash
cd ~/Documents/projects/claude-setup && bash claude-code/install.sh --dry-run
```

```bash
bash claude-code/install.sh && claude-setup-test && claude-doctor
```

```bash
ollama pull gemma4:e4b && ollama pull qwen3.5:4b
```

The installer links into `~/.claude`, `~/.claude-local` and `~/.local/bin` and merges `settings.json` (your values
win). Before any change it checks that the checkout is clean and every link and hook resolves; it snapshots the
current state to `~/.claude/claude-setup-backups/<time>/` and rolls itself back if anything fails. Safe to re-run.
It never touches your login, `settings.local.json`, history, memory or third-party skills.

## Daily use

```bash
claude-local                    # start here: gemma4:e4b, local, free
```

```bash
claude-local --model qwen       # qwen3.5:4b: faster, weaker at handing off
```

```bash
claude-cloud                    # Claude, for what local can't do
```

- Non-interactive local runs that edit files need a permission mode:
  `claude-local -p "fix the failing test" --permission-mode acceptEdits`. Without it edits are refused, and a
  small model may still answer "done": check the diff.
- `claude-cloud` removes any `ANTHROPIC_BASE_URL`, token or model override from the environment first, so cloud
  work always runs on your normal login.
- Start a local prompt with `local:` to skip escalation for it.
- Per-project plugin groups (off globally to keep context small):
  `bash claude-code/enable-plugins.sh <wordpress|cloudflare|motion|figma> .`

## Escalation and handoff

In local mode a hook decides, not the model:

1. **At the prompt:** design or architecture requests in a risk area (payments, auth, security, multi-tenancy,
   compliance…) are blocked before the model runs, and the hook writes `.handoff/HANDOFF.md`.
2. **During work:** the same command failing 3 times, or a similar loop, locks the session to writing the handoff.
3. **At Stop:** the handoff is validated (sections Task, Context, Files, Done, Open; listed files exist; something
   is still open). An invalid one blocks the stop twice; then the hook writes a fallback handoff itself.
4. **You** run `claude-cloud --handoff`: Claude starts with the handoff and `git diff --stat` and is told to verify
   the local model's claims. `.handoff/` is kept out of Git.

Type `/handoff` in a local session to hand off on purpose. Details: [ARCHITECTURE.md](docs/ARCHITECTURE.md) §3.

## Two accounts

Use this to continue a task on your other Claude account. Every login on this machine shares transcripts
(`~/.claude/projects/`), memory, CLAUDE.md, skills and settings. The desktop app keeps only its sidebar list
per account (`~/.config/Claude/claude-code-sessions/<account>/<org>/`).

1. In the session, type `/switch-account`. It writes a validated `.handoff/HANDOFF.md` and prints the session id.
2. Close Claude sessions in terminals and VS Code, then press **Switch** in Claude Desktop Account Manager. It
   switches Desktop, the terminal and VS Code, and syncs the sidebar. Don't sign out yourself: that ends the
   saved login.
3. Desktop: open the session from the sidebar. Terminal: run `claude --resume <session id>`.
4. Fallback: start a new session in the same folder and say "continue from .handoff/HANDOFF.md".

Without Account Manager: sign out, sign in to the other account, quit the app, run `claude-desktop-sync` and reopen
it. `--list` shows accounts and session counts; `--dry-run` shows what would be copied.

`claude-desktop-sync` copies only the missing sidebar entries into the signed-in account. It drops
account-bound connector ids and backs up first (`~/.config/Claude/claude-code-sessions-backup-*.tar.gz`). It
refuses to run while the app is open. The file layout is undocumented, so an app update can break it.
Advertised plan limits "assume ordinary, individual usage". Using a second account to get around a limit is
your call under Anthropic's terms.

## What's included

| Kind | Name | Does |
|---|---|---|
| Command | `claude-local`, `claude-cloud` | the two launchers above |
| Command | `claude-bench` | benchmark models as the Claude Code agent (below) |
| Command | `claude-doctor` | read-only health check: links, hooks, settings, local mode, Ollama, plugins, context size |
| Command | `claude-setup-test` | offline test suite (no network, no usage) |
| Command | `claude-desktop-sync` | list the other account's desktop sessions in the signed-in account's sidebar ([Two accounts](#two-accounts)) |
| Command | `local-llm` | one-shot local prompt for digests inside cloud sessions (`-m general\|code\|write`) |
| Command | `security-scan` | gitleaks + OSV-Scanner + Semgrep + WordPress plugin advisories |
| Command | `open-higgsfield` | image and video studio ([wide-trace/open-higgsfield](https://github.com/wide-trace/open-higgsfield)): clones and installs on first run, serves localhost:3070 |
| Agent | `Explore`, `researcher` | codebase search; sourced answers from docs and the web |
| Agent | `implementer`, `qa`, `reviewer` | bounded edits; independent testing; read-only review |
| Skill | `/orchestrate` | own a task end to end with acceptance criteria and proof, or `--review` until approved |
| Skill | `debug`, `web-dev-standards`, `local-models` | root-cause debugging; web build standards; check for better local models |
| Skill | `/website-qa` | full website QA audit: 25-viewport sweep, functional, forms, a11y, performance, fixes, readiness report |
| Skill | `/switch-account` | handoff + resume steps for moving a task to your other account |
| Skill (local) | `/handoff` | write a validated handoff for `claude-cloud --handoff` |
| Hook | `guard-bash.sh`, `guard-secrets.sh` | block dangerous shell commands and credential leaks (both modes) |
| Hook | `escalate.py` | escalation and handoff validation (local mode) |
| Hook | `orchestrate-gate.sh`, `format-file.sh` | keep `/orchestrate` from stopping early; format edited files |

## Session dashboard

`mods/session-dashboard` is an optional Claude Code mod, **off by default**. It only observes and draws, never
changes a prompt, tool call, setting or file:

1. **Mode Band** above the prompt: LOCAL/CLOUD, model, context %, Git, and a copy button for the handoff command
2. **Safety Log:** each tool call a guard hook blocked or asked about, with credentials redacted
3. **Handoff Card:** generated → validated → sent, as three separate states
4. **Benchmark Progress:** the model and task `claude-bench` is running
5. **Status line:** the band's summary in the status line instead (opt-in)

Open the pane with `/dash`. Values it cannot verify show `Unavailable`. Install it in a cloud session (the
marketplace is registered by the settings template):

```
/plugin install session-dashboard@claude-setup
```

Local mode loads no plugins: try it there with
`claude-local --plugin-dir ~/Documents/projects/claude-setup/mods/session-dashboard`.
Switches, data sources and limits: [docs/MODS.md](docs/MODS.md).

## Benchmarks

```bash
claude-bench gemma4:e4b qwen3.5:4b          # speed probe + 10 checked tasks per model
```

```bash
claude-bench --tasks wp-filter,bugfix qwen3.5:4b
```

```bash
claude-bench --quick qwen2.5-coder:3b       # the local-llm digest roles
```

Results go to `bench/results/` (git-ignored). Findings and why gemma4:e4b is primary: [docs/BENCHMARK.md](docs/BENCHMARK.md).

## Security

In both modes the hooks block printing or overwriting `.env` and credential files, writing live-looking keys into
files, echoing secret variables, force pushes, piping a download into a shell, and `rm -rf` on `/` or `~`.
Destructive Git (`reset --hard`, `clean -f`, `branch -D`, `stash drop`, `checkout .`, …) always asks. Permission
rules deny reading credentials. Local mode never has a Claude login. Details: [ARCHITECTURE.md](docs/ARCHITECTURE.md) §9.

## Update, troubleshoot, uninstall

```bash
git -C ~/Documents/projects/claude-setup pull --ff-only && bash ~/Documents/projects/claude-setup/claude-code/install.sh && claude-doctor
```

```bash
claude plugin marketplace update claude-setup && claude plugin update session-dashboard@claude-setup
```

- **Something looks wrong:** `claude-doctor` names the problem and the fix; `claude-setup-test` runs the suite.
- **Local model slow or silent:** `ollama ps`, then `systemctl status ollama`.
- **Develop in a Git worktree,** not the main checkout: `~/.claude` serves the main checkout live, and
  `claude-doctor` fails while it has uncommitted changes.
- **Uninstall:** `bash claude-code/install.sh --uninstall` undoes the newest install run (repeat for older runs).
  Backups stay in `~/.claude/claude-setup-backups/`. Full rollback: [docs/MIGRATION-PLAN.md](docs/MIGRATION-PLAN.md#rollback).

## Docs

| Doc | For |
|---|---|
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | modes, launchers, escalation, models, agents, hooks, safety, installer |
| [MODS.md](docs/MODS.md) | the session dashboard: views, data sources, switches, security, rollback |
| [BENCHMARK.md](docs/BENCHMARK.md) | Ollama vs Colibri on a laptop, and the model choice |
| [NEW-MACHINE.md](docs/NEW-MACHINE.md) | full setup from scratch, third-party plugins |
| [MIGRATION-PLAN.md](docs/MIGRATION-PLAN.md) | how an existing install was migrated; backup and rollback |
| [IMPLEMENTATION-REPORT.md](docs/IMPLEMENTATION-REPORT.md), [AUDIT-REPORT.md](docs/AUDIT-REPORT.md) | history: what changed and why, test results |
| [claude-ai/SETUP.md](claude-ai/SETUP.md), [templates/CLAUDE.md](templates/CLAUDE.md) | the claude.ai side; a starter project `CLAUDE.md` |
