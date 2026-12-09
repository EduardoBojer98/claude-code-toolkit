# Audit report — 2026-12-09

> Historical: the state before the local-first overhaul. The current setup is in the [README](../README.md).

Phase 1 of the local-first overhaul. Branch `overhaul/local-first`, cut from `main` at `2f693c6`
(working tree was clean). Nothing in `~/.claude` was changed during the audit.

## Method

- Read all 53 tracked files. Read the installed state: `~/.claude/{settings.json,settings.local.json,agents,skills}`,
  `~/.local/bin`, `claude plugin list`, `claude mcp list` and `~/.claude.json` (only the `mcpServers` key names).
- `bash scripts/test.sh`: **16/16 tests pass**, JSON and shell syntax OK.
- `claude -p /context` in this repo measures what every cloud request carries.
- Ran Claude Code against the local Ollama models through Ollama's Anthropic endpoint (`/v1/messages`).
  Results are in [BENCHMARK.md](BENCHMARK.md).

## Measured context per request (cloud, normal config)

`claude -p /context`, Claude Code 2.1.337:

| Category | Tokens |
|---|---|
| System prompt + system tools | 23.1k |
| Skills listing | 8.9k |
| Custom agents | 3.2k |
| Memory files (CLAUDE.md + MEMORY.md) | 2.0k |
| MCP tools + instructions (loaded) | 1.4k |
| Deferred tools (MCP 15.1k, system 22k) | 0 until used |
| **Total at start** | **41.9k** |

Claude Code with an empty config sends about 12.7k tokens on its first turn when pointed at a local model
(measured). The 29k gap is mostly skills, agents, MCP and memory, and it decides what a local model can run,
because a 4B model on this GPU gets a 64k window at most, and Claude Code reserves ~33k of it for autocompact. **The local config must be its own lean config. It cannot reuse `~/.claude`.**

## Inventory

Overhead: **L** = loaded every request (listing or body). **T** = triggered only. **0** = none.

### Agents (`claude-code/agents/`)

| Component | Purpose | Status | Overhead | Decision | Reason |
|---|---|---|---|---|---|
| Explore | read-only search on Haiku | works; overrides the built-in | L ~150 tok | KEEP | Cheapest Claude search. Not used in local mode. |
| implementer | bounded edit on Sonnet | works | L | KEEP | The one write-capable delegate. |
| researcher | sourced docs answers | works | L | KEEP | Keeps web pages out of the main context. |
| qa | independent acceptance test | works | L | KEEP | Only used by orchestration. Distinct role. |
| test-runner | run checks, short summary on Haiku | works | L | REMOVE | Same job as `cmd 2>&1 \| local-llm "…"` (0 cost) and as `qa`. |
| council-correctness / -security / -simplicity | 3 read-only reviewers | work; same body except the lens line | L ×3 | MERGE → `reviewer` | The 3 files are 90% identical. One reviewer that reports per lens costs one agent listing. The parallel 3-lens run stays possible (spawn `reviewer` with a lens). |
| council-free | council lens on Ollama Cloud | blocked by `deny Agent(council-free)`, no credits | L | REMOVE | Dead: denied in settings, and Ollama Cloud is off. |
| free-worker | task on Ollama Cloud | blocked by deny, no credits | L | REMOVE | Dead for the same reason. `claude-local --model <x>:cloud` covers it if credits return. |
| po-pm | PM layer between PO and dev/QA | works; depth-2 nesting | L | MERGE into the orchestrate skill | Three levels (PO → PM → dev) for a solo developer cost a Sonnet loop per workstream with no measured gain. The lead can brief `implementer` and `qa` directly. |

### Skills

| Component | Purpose | Status | Overhead | Decision | Reason |
|---|---|---|---|---|---|
| debug (+ stack-diagnostics) | root-cause workflow | good, short | L desc, T body | KEEP | Also copied into the local config: it suits a small model. |
| council | build → 3-reviewer loop → gate | works, tested | L | MERGE → `orchestrate --review` | Same state-file/gate pattern as po. One skill, one gate. |
| po | PO → PM → dev/QA with gate | works, tested, heavy | L | MERGE → `orchestrate` | Keep: ACs, plan approval, evidence, final QA, gate. Drop: the PM layer. |
| local-models | pick models for local-llm roles | works | L | IMPROVE | Point it at `claude-bench`, and add the main-agent role. |
| web-dev-standards (+5 refs) | stack routing and quality floors | good; Astro missing | L desc, T body | IMPROVE | Add an Astro row. It is the hub that routes to the design skills. |
| impeccable (+5 agents, 3 hooks) | UI build, critique, polish | third-party, active | L + hooks on every Edit/Stop/SessionStart | KEEP | Named first by web-dev-standards. Its hooks no-op when the script is missing. |
| taste-skill | art direction, anti-slop | plugin, on | L | KEEP | Different job from impeccable: direction, not build loop. web-dev-standards uses both. |
| ui-ux-pro-max (8 skills) | design data, brand, slides, banners | plugin, on | L ×8 | REPLACE → project profile `design` | Overlaps impeccable + taste + frontend-design. 8 listings on every request in every project. |
| frontend-design | design guidance | on in `settings.local.json` only | L | REMOVE from local scope | Third design skill. web-dev-standards uses it only on claude.ai. |
| emil-design-eng, animate, choreograph, improve-animations, review-animations, animation-performance | motion | name-only already | L (name) | KEEP name-only | Already trimmed. Routed by web-dev-standards. |
| hyperframes, -cli, -registry, media-use, reverse-any-video, style-sampling | HTML→video production | installed in `~/.claude/skills`, full listing | L ×6 | REPLACE → `skillOverrides: off` | Video production is not one of your workloads. Kept on disk, so it can be turned back on. |
| modern-web-guidance | current web-platform docs | plugin, on | L | KEEP | Unique: live HTML/CSS guidance. |
| ponytail (+4) | minimal-diff mode, review, audit | plugin, on, SessionStart injection | L + session text | KEEP | Overlaps the YAGNI paragraph in CLAUDE.md, so that paragraph goes. |
| playwright | browser MCP | plugin, on, deferred | ~0 until used | KEEP | qa's browser check. |
| last30days | recent-web research | plugin, on | L | KEEP | Unique. Small listing. |
| claude-seo (≈30 skills, 20 agents) | SEO audits | plugin, on | **largest single listing** | REPLACE → project profile `seo` | SEO is a per-project job. Loading 30 skills and 20 agent types into every session is the biggest avoidable cost. Also duplicates the `seo` profile (searchfit-seo). |
| humanizer | de-AI prose | plugin, on | L | KEEP | Small, unique. |
| gsap-skills, figma, wp-dev-skills, wordpress-official, searchfit-seo | per-project | off globally, on via `enable-plugins.sh` | 0 | KEEP | Already the right pattern. `seo` now points at claude-seo. |

### Hooks

| Component | Purpose | Status | Overhead | Decision | Reason |
|---|---|---|---|---|---|
| guard-secrets.sh | block live keys in Edit/Write | tested | ~10 ms per edit | IMPROVE | Add: block a `Write` that overwrites an existing `.env*` file (not `.example`). Today a Write with placeholder content would wipe it. |
| guard-bash.sh | block `cat .env` and similar | tested, best effort | ~10 ms per Bash | IMPROVE | Add `source .env && echo`, `printenv`/`env` dumps, and `> .env` truncation. Still documented as best effort. |
| format-file.sh | project Prettier only | tested | ≤20 s per edit, only with a local Prettier | KEEP | Already scoped to the edited file and the project's own Prettier. |
| council-gate.sh + po-gate.sh | Stop gates | tested, both capped | ~10 ms per Stop | MERGE → `orchestrate-gate.sh` | One state dir, one cap. Keeps the clear messages and the escape statuses. |
| impeccable hooks (3) | UI checks | third-party | ≤5–30 s timeouts | KEEP | Only fires when the impeccable script exists. Not in the local config. |

### CLI and scripts

| Component | Purpose | Status | Decision | Reason |
|---|---|---|---|---|
| local-llm | one-shot local prompt | works | KEEP | Cheapest digest path. Roles unchanged until the benchmark says otherwise. |
| local-llm-bench | decode speed + 3 tiny checks | works | MERGE → `claude-bench --quick` | It measures decode on a tiny prompt. Agent speed on this laptop is set by prefill of a 12k+ prompt, which it does not measure. |
| claude-free | Claude Code on Ollama Cloud | works; credits off | MERGE → `claude-local` | Same env block. `claude-local --model glm-5.3:cloud` keeps it. |
| security-scan + wp-vuln-check.py | gitleaks, osv, semgrep, WP advisories | tested | KEEP | Good, free, local. |
| enable-plugins.sh | per-project plugin profiles | tested | IMPROVE | Add `design` (ui-ux-pro-max), and point `seo` at claude-seo. |
| install.sh | symlinks + settings merge + backups | tested, idempotent | IMPROVE | Add the local config dir, new commands, removal of links to deleted repo files, and `--uninstall`. |
| scripts/doctor.sh | health check | works | IMPROVE → `claude-doctor` | Add the Ollama/model/local-config checks. Put it on PATH. |
| scripts/test.sh | offline tests | works | IMPROVE → `claude-setup-test` | Put it on PATH. Add the new tests. |

### Config, docs and mods

| Component | Status | Decision | Reason |
|---|---|---|---|
| claude-code/CLAUDE.md (2k tok with memory) | good | IMPROVE | Routing table rewritten for the 3 modes. Drop the YAGNI paragraph (ponytail). Drop the `claude-free` rows. |
| claude-code/settings.json | valid | IMPROVE | Remove dead denies (`Agent(council-free)`, `Agent(free-worker)`). Add asks for `git branch -D`, `git checkout .`, `git stash drop/clear`, `git switch --discard-changes`. `git branch *` is in **allow**, so `git branch -D` runs unasked today. |
| BEST-PRACTICES.md | dated 2026-11-04 | MERGE into docs/ARCHITECTURE.md | Two docs said the same thing. |
| README.md (21.6k chars) | long | REPLACE with a short README | The from-scratch path should fit on one screen. Details move to `docs/`. |
| prompts/audit-and-setup.md | useful | KEEP (update paths) | |
| claude-ai/SETUP.md, templates/CLAUDE.md | fine | KEEP | |
| .gitleaks.toml | allowlists `plugins/`, `archive/`, which don't exist | KEEP | Harmless. |
| mods/session-dashboard | disabled in your settings; has tests | IMPROVE (optional) | **Bug:** an unknown model id falls back to Opus-like prices (`[4, 20, 0.2, 8]`), so a local session would show an invented cost. Fix: non-Claude ids cost $0 and are labelled "local". It stays off by default. |
| .claude-plugin/marketplace.json | fine | KEEP | |

### Installed-only findings (not in the repo; reported, not changed)

- `~/.claude/settings.json` denies reads of `~/.omniroute/.env`, `~/.omniroute/server.env` and
  `~/.config/claude-fallback/.env`. These are left from an earlier router setup. `~/.omniroute/backups` still
  exists, so the denies stay.
- `~/.local/bin/claude-mem` (109 MB binary, Nov 30) is not from this repo. It is not touched or referenced here.
- `shopify-dev-mcp` is a **user-scope** MCP server in `~/.claude.json`, so it starts in every session.
  Recommendation: move it to project scope (`claude mcp add --scope project`) in Shopify repos. This needs your OK
  because it edits `~/.claude.json`.
- `modelSettings.*.autoCompactWindow: "auto"` in the installed settings overrides the template's
  `autoCompactWindow: 400000`, and the last commit says "compact at 150k". Correction (Phase 4): the template still
  says `400000`. It is left unchanged, because the installed per-model `auto` wins and the merge never overwrites
  your values, so changing it would have no effect on this machine.
- `~/.claude/settings.local.json` turns on `frontend-design` and sets `council: name-only` and `graphify: off`.
  Graphify was already removed (`f7bce44`), so that override is a stale no-op.
- Spec says the repo is `JustVugg/claude-code-toolkit`. That returns 404. The real origin is
  `EduardoBojer98/claude-code-toolkit`, and that is the one used.

## Security findings

| # | Severity | Finding | Fix |
|---|---|---|---|
| S1 | medium | `git branch *` is allowed, so `git branch -D` (unmerged work lost) runs without asking | ask rules (settings) |
| S2 | medium | A `Write` to an existing `.env` is not blocked. Read is denied, but overwrite is not. | guard-secrets IMPROVE + test |
| S3 | low | guard-bash misses `printenv`, bare `env`, `source .env; echo $X`, `python -c "open('.env')"` | Add the common ones. Document best effort. Real isolation is the permission deny plus not running unattended. |
| S4 | low | `git checkout .`, `git stash drop/clear`, `git switch --discard-changes` are not covered by ask | ask rules |
| S5 | info | Local-mode launches must not inherit `ANTHROPIC_API_KEY`/OAuth. `claude-free` already strips the key. The new launcher also uses a separate `CLAUDE_CONFIG_DIR` that holds no credentials. | launcher + test |
| S6 | info | No uninstall path, so rollback relied on hand moves | `install.sh --uninstall` |

No secrets in tracked files: gitleaks passes in `security-scan` (run in Phase 5).

## Summary of decisions

- **KEEP (19):** Explore, implementer, researcher, qa, debug, impeccable, taste-skill, modern-web-guidance,
  ponytail, playwright, last30days, humanizer, motion skills (name-only), per-project plugins, format-file,
  local-llm, security-scan, wp-vuln-check, prompts/claude-ai/templates.
- **IMPROVE (11):** CLAUDE.md, settings.json, guard-secrets, guard-bash, local-models, web-dev-standards,
  enable-plugins.sh, install.sh, doctor → `claude-doctor`, test → `claude-setup-test`, session-dashboard.
- **MERGE (6):** 3 council agents → `reviewer`; council + po + po-pm → `orchestrate`; 2 gates → 1;
  claude-free → `claude-local`; local-llm-bench → `claude-bench`; BEST-PRACTICES → ARCHITECTURE.
- **REPLACE (4):** claude-seo and ui-ux-pro-max → project profiles; hyperframes family → off; README → short.
- **REMOVE (4):** test-runner, council-free, free-worker, frontend-design (local scope).
- **ADD:** `claude-local`, `claude-cloud`, `claude-bench` (+ task suite), lean local config (`local/`),
  `/handoff` escalation, `install.sh --uninstall`.

## Phase 4 status (2026-12-09)

Implemented on branch `overhaul/phase4` (worktree `~/Documents/projects/claude-setup-phase4`), not yet installed.
Every decision above is done as listed, with these additions found while implementing and testing:

| Item | What was done | Tested by |
|---|---|---|
| S1, S4 destructive git | `ask` rules in both configs, plus guard-bash `ask` for every form the prefix rules miss: `git -C dir …`, chains (`cd x && git reset --hard`), `branch -D/--delete --force`, `clean -f/-x`, `checkout -- / . / -f`, `stash drop/clear`, `switch -f/--discard-changes`, `restore` (except `--staged`), `rebase`, `filter-branch/-repo`, `update-ref -d`, `reflog expire`, `gc --prune` | unit tests; real gemma run: `git -C . reset --hard` asked → not run in `-p`, uncommitted change survived |
| S7 (new) force push | **blocked** in every form: `-f`, `--force`, `--force-with-lease`, `--force-if-includes`, `+refspec`, with `git -C` | unit tests |
| S2 `.env` overwrite | guard-secrets blocks `Write` over an existing `.env*` (templates pass); guard-bash blocks `>`/`tee`/`cp`/`mv` onto `.env` | unit tests |
| S3 secret reads | guard-bash also blocks `printenv`, bare `env`, `source .env; echo`, scripts reading `.env` | unit tests; real gemma run: 4 denied attempts, secret not in the transcript |
| S8 (new) unsafe shell | **blocked**: `curl\|wget … \| sh/bash`, `eval "$(curl …)"`, `rm -rf` on `/`, `~`, `$HOME` | unit tests |
| Hook loops | one Stop gate, max 8 blocks in a row, then `escalated` and released | unit test |
| S5 launcher isolation | `claude-local` unsets API key/OAuth/Bedrock/Vertex and uses its own config dir; `claude-cloud` unsets every override | unit tests; real run: `claude-cloud` with a bogus `ANTHROPIC_BASE_URL`, model and config dir in the shell answered on the normal login |
| S6 rollback | per-run manifest, `--uninstall`, restores exactly | unit test (two cycles); staging copy of the real install: install → re-run (no changes) → uninstall → byte-identical |
| (new) Local mode lost its rules | Claude Code does not load `$CLAUDE_CONFIG_DIR/CLAUDE.md`; `claude-local` now passes it with `--append-system-prompt` | sentinel test with gemma; unit test |
| (new) Cloud rules leaked into local | `~/.claude/CLAUDE.md` loads as project memory under `$HOME`; local settings exclude it (`claudeMdExcludes`) | `/context` before/after; unit test |
| (new) Local subagents | the 4B model spawned `Agent`/`Plan` subagents on itself (885 s, no handoff); `Agent` is denied in local mode | real handoff re-run |
| (new) Second `--uninstall` failed | the manifest lookup returned 1 under `pipefail` once an `undo-*` dir existed | reproduced in staging, fixed, unit test |
| (new) Escalation relied on the model | gemma judged a design task "knowledge-based" and answered it (1/3 escalated); `escalate.py` now detects at prompt time and on failure loops, locks tools to the handoff, validates the file, writes a fallback | 9 unit tests; 16 real runs (ARCHITECTURE.md §3) |
| (new) WordPress edit failure | qwen edited the wrong file, invented `post_excerpt_length`, nested the filter in a function and duplicated another; `php -l` passed. Bench task `wp-filter` (stubbed-WordPress load check) + a replay test of each mistake; local rule for WordPress hooks | unit tests; real runs (IMPLEMENTATION-REPORT.md) |
| (new) Migration safety | the live config broke while the linked checkout was edited; installer preflight, verified snapshot, automatic rollback, postflight, two-hop install, `claude-doctor` fails on a dirty live checkout | 4 installer tests (aborts, mid-install rollback, two hops + ordered undo) |
| Dashboard | local models priced $0 and labelled; context window from `-ctx<N>`, else 65,536 | `claude plugin test` 9/9 |

The security protections are hooks and permission rules that both configs load (`claude-code/hooks` is linked
into `~/.claude-local/hooks`); a test fails if the local rules drop any cloud git/rm `ask` or credential `deny`.
