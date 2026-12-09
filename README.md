# Claude Code Toolkit

A local-first [Claude Code](https://code.claude.com) setup for a full-stack web developer: a local model does the
everyday work for free, Claude does what the local model cannot, and the switch between them is explicit.

| Command | What it does |
|---|---|
| `claude-local` | Claude Code on a local Ollama model: **gemma4:e4b** (`--model qwen` for qwen3.5:4b). Lean config in `~/.claude-local`, no Claude login, 0 plan usage. |
| `claude-cloud` | Normal Claude Code with your login. Strips any local/API override first. `--handoff` continues a task a local session handed off. |
| `claude-bench` | Benchmark models as the Claude Code agent: speed probe + 9 checked tasks. `--quick` for the `local-llm` digest roles. |
| `claude-doctor` | Read-only health check: links, settings, local mode, Ollama, plugins, MCP, context per request. |
| `claude-setup-test` | Offline tests (no network, no usage). |
| `local-llm` | One-shot prompt to a local model for digests inside cloud sessions (`-m general\|code\|write`). |
| `security-scan` | gitleaks + OSV-Scanner + Semgrep + WordPress plugin advisories before a deploy. |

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

The installer symlinks into `~/.claude`, `~/.claude-local` and `~/.local/bin`, merges settings (your values
win), moves anything it replaces to `~/.claude/claude-setup-backups/<time>/`, and is safe to re-run.
`bash claude-code/install.sh --uninstall` undoes the newest run. Edit files in the repo, never in `~/.claude`:
the links make every repo change live. A new machine from scratch (packages, plugins, Ollama):
[docs/NEW-MACHINE.md](docs/NEW-MACHINE.md).

## Daily use

```bash
claude-local                    # start here: gemma4:e4b, local, free
claude-local --model qwen       # faster, weaker at handing off
claude-cloud                    # Claude, for what local can't do
```

**Escalation.** A local hook decides, not the model: design/architecture requests in a risk area (payments, auth,
security, multi-tenancy, compliance…) are handed off before the model starts, and a command failing 3 times (or a
similar loop) locks the session to writing `.handoff/HANDOFF.md`. The file is validated; if the model doesn't write a
valid one, the hook writes it. Type `/handoff` any time; start a prompt with `local:` to keep it local.
Then `claude-cloud --handoff` starts Claude with that file and `git diff --stat`, told to verify the claims.
Nothing switches to Claude without you running it.

In cloud sessions: `/orchestrate <task>` (acceptance criteria, implementer + qa, reviewer, proof) or
`/orchestrate --review <goal>` (build, then review until approved). Per-project plugin groups:
`bash claude-code/enable-plugins.sh <wordpress|seo|design|motion|figma> .`

## Safety (both modes)

Hooks block printing or overwriting `.env` and credential files, secret-variable echoes, force pushes, piping a
download into a shell and `rm -rf` on `/` or `~`; destructive git (`reset --hard`, `clean -f`, `branch -D`,
`stash drop`, `checkout .`, …) always asks, in any form. Permission rules deny reading credentials. Details:
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §9.

## Docs

- [ARCHITECTURE.md](docs/ARCHITECTURE.md): modes, launchers, escalation, models, agents, hooks, dashboard.
- [MODS.md](docs/MODS.md): the session-dashboard mod: views, data sources, switches, security, rollback.
- [BENCHMARK.md](docs/BENCHMARK.md): Ollama vs Colibri on this laptop, and why gemma4:e4b.
- [AUDIT-REPORT.md](docs/AUDIT-REPORT.md): every component and what happened to it.
- [MIGRATION-PLAN.md](docs/MIGRATION-PLAN.md): moving an existing install, backup and rollback.
- [claude-ai/SETUP.md](claude-ai/SETUP.md): the claude.ai side. [templates/CLAUDE.md](templates/CLAUDE.md): a project starter.
