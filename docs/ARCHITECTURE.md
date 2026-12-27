# Architecture — local-first Claude Code

Goal: the most useful work per paid Claude token. A local model does the everyday work, Claude does what the local
model fails at, and the switch between them is explicit and visible. Nothing routes behind your back.

## 1. Two modes, two config dirs, one benchmark

```
              claude-local                          claude-cloud  (≈ plain `claude`)
                   │                                       │
   CLAUDE_CONFIG_DIR=~/.claude-local           CLAUDE_CONFIG_DIR unset → ~/.claude
   ANTHROPIC_BASE_URL=http://127.0.0.1:11434   every ANTHROPIC_* / model override removed
   every model alias → gemma4:e4b (64k)        your normal login (OAuth in ~/.claude)
   lean: 13.3k tokens per request              full: plugins, skills, agents (~35k)
                   │                                       ▲
                   └── handoff skill → .handoff/HANDOFF.md ┘  claude-cloud --handoff

              claude-bench: the same launcher, a fixed task suite, any Ollama model or backend URL
```

### Why a separate config dir for local mode

Measured with `/context` (Claude Code 2.1.337):

| Config | Tokens per request | Where it goes |
|---|---|---|
| Old `~/.claude` | **41.8k** | system 23.1k, skills 8.9k, agents 3.2k, memory 2.0k, MCP 0.7k |
| New `~/.claude` (plugins and skill overrides of this redesign applied with `--settings`) | **35.3k** measured; ~34.5k *estimated* with the agent changes | skills 4.2k, agents 1.4k |
| `~/.claude-local` (no project CLAUDE.md) | **13.3k** | system 11.2k incl. the appended local `CLAUDE.md`, skills 2.0k (15 built-in + handoff + debug); before the exclude, 1.6k more in any project under `$HOME` |

A local model gets a 64k window at most on 4 GB of VRAM, and Claude Code keeps ~33k of it as the autocompact
buffer, so 32k thrashes (BENCHMARK.md). With the normal config almost nothing would be left for the task; with the
lean one ~20k is. So `~/.claude-local` holds only what a small model can use:

| In `~/.claude-local` (links into `local/`) | Why |
|---|---|
| `CLAUDE.md`: local rules and when to hand off | small models need short, concrete rules |
| `settings.json`: the guard hooks, the same git/rm `ask` and credential `deny` rules as cloud, no web, no plugins, no MCP | safety is the same in both modes |
| `skills/handoff`, `skills/debug` | the two workflows a small model can follow |
| no agents, no plugins, no MCP, no Claude login | each costs context the model does not have; no login = no plan usage even if a variable leaks |
| `Agent` tool denied | measured: gemma spawned `Agent`/`Plan` subagents on itself (the same 4B model) for 885 s and never handed off |

Two Claude Code behaviours this works around (both measured, not assumed):

- **`$CLAUDE_CONFIG_DIR/CLAUDE.md` is not loaded** as user memory. A sentinel line in it was not seen by the
  model. `claude-local` therefore passes the file with `--append-system-prompt`.
- **`~/.claude/CLAUDE.md` loads as project memory** in any project under `$HOME` (it is `<ancestor>/.claude/CLAUDE.md`),
  which would put the 1.6k-token cloud routing rules into every local session. `local/settings.json` excludes it
  with `claudeMdExcludes: ["/home/*/.claude/CLAUDE.md"]`. A project's own `CLAUDE.md`/`AGENTS.md` still loads.

Transcripts live per config dir, so `--resume` does not cross modes; escalation uses a handoff file instead.

### Why no router or proxy

A proxy would have to guess task difficulty from the request text. It cannot see whether the model's last edit
passed its tests, it adds a process that can fail, and it risks your Claude login being used outside Claude Code.
The benchmark gave no reason to add one: the local model's failures were timeouts and wrong code, which a router
sees no better than you do. The handoff is a file you can read before you spend a token.

## 2. Commands

All are bash scripts in `claude-code/bin/`, linked into `~/.local/bin`. None changes your shell: each one `exec`s
`claude` with its variables set for that process only.

| Command | Does |
|---|---|
| `claude-local [--model gemma\|qwen\|<name>] [--backend ollama\|<url>] [--ctx N] [claude args]` | Checks that Ollama is up and the model is pulled; creates the `<model>-ctx65536` variant once (`ollama create`, no download: Ollama's Anthropic endpoint has no per-request context size). Unsets `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, Bedrock/Vertex switches; sets `CLAUDE_CONFIG_DIR=~/.claude-local`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN=local`, every model alias and the subagent model, `CLAUDE_CODE_MAX_CONTEXT_TOKENS`, telemetry off; appends `~/.claude-local/CLAUDE.md`. `--backend <url>` takes any Anthropic `/v1/messages` server (first model it lists). |
| `claude-cloud [--handoff] [claude args]` | Unsets `ANTHROPIC_BASE_URL/AUTH_TOKEN/MODEL/DEFAULT_*`, `CLAUDE_CODE_SUBAGENT_MODEL/MAX_CONTEXT_TOKENS`, `CLAUDE_CONFIG_DIR`, then runs `claude` on your login. `--handoff` starts with `.handoff/HANDOFF.md` plus `git diff --stat`. |
| `claude-bench [--backend ollama\|<url>] [--tasks a,b] [--timeout S] [--probe-only] model…` | See §5. `--quick` runs the digest-role checks (was `local-llm-bench`). |
| `claude-doctor [--quick]` | Read-only health check (was `scripts/doctor.sh`): tools, links, stale links, settings drift and leftovers, shell overrides, local config, Ollama models, plugins, MCP, `/context` for both modes. |
| `claude-setup-test` | Offline tests (was `scripts/test.sh`): JSON, shell syntax, hooks, gate, installer + rollback, launchers, bench checks. |
| `claude-desktop-sync [--list] [--dry-run]` | Python script, not bash. Copies `local_*.json` sidebar entries missing from the signed-in account/org (`~/.config/Claude/config.json`: `lastKnownAccountUuid`, `lastActiveOrgUuid`) out of the other folders under `claude-code-sessions/`. Drops `remoteMcpServersConfig` and `startedFromEnvironmentId`, tars a backup first, refuses while `claude-desktop` runs. The entries point at transcripts in `~/.claude/projects/` by `cliSessionId`, and those are already shared. |
| `local-llm`, `security-scan` | Unchanged. |

**`claude` itself is not aliased.** The desktop app and IDE plugins start `claude` directly. `claude` and
`claude-cloud` differ only in that `claude-cloud` strips overrides a shell might carry.

## 3. Escalation (local → Claude)

The model's own judgement is not trusted for this. Measured before the redesign: gemma4:e4b recognised a design
task, then decided it was "knowledge-based" and answered itself (1 of 3 runs escalated). So detection is done by a
hook, `escalate.py` (local mode only), and the model only writes the file:

| Trigger | Detected by | What happens |
|---|---|---|
| Design intent + risk area in the prompt (e.g. "design the architecture" + Stripe/PCI), 3+ risk areas, >5 files named, >2,000 chars | `UserPromptSubmit`, keyword classifier | the hook writes `.handoff/HANDOFF.md` itself and blocks the prompt with "run claude-cloud --handoff". Start the prompt with `local:` to keep it local. |
| Same command failed 3 times; 5 failed tool calls in a row; one file edited 8 times; 80 tool calls | `PostToolUse(Failure)` | escalation is armed: the model is told, and from then on every tool except reading and writing the handoff is denied |
| `/handoff` (you) | `UserPromptSubmit` / `Skill` | same as armed |
| Session ends while armed | `Stop` | the handoff is validated; if it is missing or invalid the model is sent back (2×), then the hook writes a fallback handoff from what it recorded (task, last error, edited files) |

**Validation** (`escalate.py check`, also run by `claude-cloud --handoff`): the five headings once each and in order,
no empty section, a real Task, an Open that says what is unsolved (not "none"), every listed file exists, nothing
that looks like a secret. `.handoff/` is added to `.git/info/exclude`. `claude-cloud --handoff` passes an invalid
file on with its problems listed rather than refusing, so `/handoff` always gets you to Claude.

Measured (2026-12-09, 16 runs, staging install): prompt-time 4/4 (3 prompts on gemma, 1 on qwen; <1 s, no model
call); failure loop 4/4 (gemma 3, qwen 1; armed after 3 failures, then the model wrote a valid handoff itself,
530–740 s); `/handoff` 3/3 valid (gemma); no false escalation on the feature and Astro tasks (2/2). The classifier
is a keyword rule, tested on 24 prompts in the unit tests (18 must stay local, 6 must escalate): it will miss design tasks phrased without its words, and
`/handoff` stays the manual fallback. The hook fails open: if it crashes, the session goes on.

`claude-cloud --handoff` gives Claude the file and `git diff --stat`, and tells it to verify the local model's
claims. Modified files stay in the working tree; nothing is committed or stashed. Nothing moves a task to Claude or
spends plan usage without you running `claude-cloud`.

## 4. Models

Chosen by measurement on this laptop (Ryzen 7 5800HS, 16 GB DDR4, RTX 3050 4 GB); data in
[BENCHMARK.md](BENCHMARK.md).

| Role | Model | Why |
|---|---|---|
| `claude-local` primary | **gemma4:e4b** | 8/9 tasks, 0 timeouts, 3/3 tool calls; with the escalate hook it wrote a valid handoff in 6/6 armed runs |
| `claude-local --model qwen` | **qwen3.5:4b** | fastest agent (median 170 s), 3/3 tool calls, lowest VRAM; does not hand off reliably |
| `local-llm -m general` | qwen3.5:4b | digests of test/build output and logs |
| `local-llm -m code` | qwen2.5-coder:3b | diffs and code (44 tok/s); text-only tool calls, so never an agent |
| `local-llm -m write` | phi4-mini | prose drafts |

Not used: qwen3.5:9b (same 7/9 as the 4B at twice the time) and Colibri (prompt processing 17–160× slower than
Ollama here; qwen3-coder-q3 cannot finish one agent turn in 30 minutes). `claude-local --backend <url>` keeps any
other Anthropic-compatible server testable with `claude-bench --backend <url>`.

## 5. Benchmark (`claude-bench`)

Per model: a raw probe through `/v1/messages` (TTFT and decode on a short and a ~24.9k-token prompt, 3 tool cases,
4 reasoning questions), then 9 tasks run through the real `claude-local` (explain, bugfix, feature, refactor,
unittest, security, docs, tooluse, escalate). Each task is scored only by its `check.sh`; every check fails on the
untouched fixture and passes with a reference solution (tested). Per task it saves the stream-json transcript
(kept on timeout), stderr, answer, diff, check output and 2-second resource samples (backend RSS, MemAvailable,
CPU, GPU, VRAM) under `bench/results/<stamp>/`, and a JSONL line with `outcome`: `pass`, `timeout`, `error`,
`no_tool_calls` or `wrong_answer`. It skips a model when less than 3 GB of RAM is free and stops each model after
its run.

## 6. Agents (cloud mode)

| Agent | Model | Job |
|---|---|---|
| Explore | haiku | read-only search |
| implementer | sonnet | bounded edit with a check |
| researcher | sonnet | sourced docs/web answer |
| reviewer | sonnet | read-only review: correctness, security and simplicity in one pass, or one lens if the brief names it |
| qa | sonnet | independent acceptance test, tries to break it |

Five instead of eleven. `local-llm` stays available for digests, but is no longer a standing rule (it was ignored).

## 7. Orchestration: one skill, one gate

`/orchestrate <task>` merges `/po` and `/council`: acceptance criteria, one plan approval, per task `implementer`
(or the lead itself) → its check → acceptance by the lead, final `qa` and `reviewer`, evidence file.
`/orchestrate --review <goal>` is the old council loop with one `reviewer` (three in parallel, one lens each, for
a large or risky diff). The PM layer is gone: the lead briefs `implementer` and `qa` directly.

`orchestrate-gate.sh` (Stop hook) blocks while `.orchestrate/status` is `planning|running|verifying`, and blocks
`done` while an acceptance criterion is unticked or `evidence/final.md` is missing. `approved`, `waiting-user`,
`waiting-agents` and `escalated` pass. At most 8 blocks in a row, then it sets `escalated` and lets go, so a stuck
loop always ends (tested).

## 8. Skills and plugins: global vs per project

One skill per job (2026-12-18 curation, see docs/ORCHESTRATION-PLAN.md). Global: debug, orchestrate,
web-dev-standards, local-models, switch-account, website-qa (pre-launch audit), hallmark (new designs), impeccable (critique/polish),
improve-animations, modern-web-guidance, ponytail, humanizer, playwright. `hooks/skill-router.py` names the right
skill per prompt. It also detects the project type from its files (WordPress, Shopify, custom site), and when a plugin is
off it has Claude read the skill file from `~/.claude/plugins/cache` (allowed read-only in settings), so nothing needs
enabling and the skill costs no context until it is used.
Removed as overlapping: taste-skill, ui-ux-pro-max, frontend-design, example-skills, plannotator, astryx,
playground, five extra animation skills, HyperFrames (in `~/.claude/skills/.trash/2026-12-18`).

Optional per project, for the plugin's MCP server, agents and hooks (`enable-plugins.sh <profile> .`, writes the project's git-ignored `.claude/settings.local.json`):
`wordpress` (official WordPress skills + wp-dev-skills), `shopify` (shopify-ai-toolkit), `seo` (claude-seo),
`cloudflare` (skills + MCP), `motion` (gsap), `figma`.

Considered and not added: Context7 (researcher + allowed doc domains cover it without a global MCP listing),
Serena (overlaps Grep/Read at these repo sizes, ~20 tools), ast-grep MCP (the CLI works through Bash).

## 9. Hooks and permissions (both modes)

| Hook | Event | Does |
|---|---|---|
| guard-secrets | PreToolUse Edit/Write, and Bash via guard-bash | blocks live API keys/tokens in written content and in commands; blocks a `Write` over an existing `.env*` (templates excepted) |
| guard-bash | PreToolUse Bash | **blocks**: printing credential files or secret variables, env dumps (names only, or a filter for desktop/locale/path variables, passes), scripts reading `.env`, overwriting `.env`, force pushes in any form, `curl … \| sh`, `rm -rf` on `/` or `~`. **asks**: destructive git in any form, including `git -C dir …` and chains the prefix rules miss (`reset --hard`, `clean -f`, `checkout .`/`--`, `branch -D`, `stash drop/clear`, `switch -f/--discard-changes`, `restore`, `rebase`, history rewrites) |
| format-file | PostToolUse Edit/Write | the project's own Prettier, only with a Prettier config |
| orchestrate-gate | Stop (cloud) | see §7 |
| impeccable (3rd party) | Post/Stop/SessionStart (cloud) | no-op when not installed |

Permission rules add a second layer: credential `Read` denies, `ask` for `git push`, `reset --hard`, `clean`,
`rebase`, `restore`, `checkout .`, `branch -D`, `stash drop/clear`, `switch -f`, `rm -rf`, and `deny` for
`git push --force/-f`. In non-interactive runs (`-p`) an "ask" cannot be answered and the command does not run
(tested). The hooks are best effort, not a sandbox: they read the command text.

Each hook reads the hook JSON on stdin, so it is tested by piping JSON into it (`claude-code/tests`).

**Links are live.** `~/.claude` and `~/.claude-local` link into the checkout the installer ran from, so an edit in
that checkout changes the running config at once. Develop larger changes on a branch in a separate worktree and
merge, then re-run the installer.

## 10. Installer, backup and rollback

`install.sh` plans every link first, then runs a **preflight** that aborts before any change: the checkout is clean
and at a commit, every link source exists, all settings files are valid JSON, and every hook command of ours (Stop
included) in the merged cloud settings and the local settings resolves to an executable script. It then writes a
**snapshot** (every link in the managed places with its target, plus `settings.json`) and verifies it with
`sha256sum -c`. It applies the links, retires links into this or the previously linked checkout that it no longer
manages (moved to the backup dir, never deleted), merges `settings.json` (your values win, lists unioned) plus
explicit migrations, and records every step, created dirs included, in `claude-setup-backups/<time>/manifest.txt`.
Any failing command, or a failed **postflight** (every link resolves, no dangling link into either checkout, every
hook command resolves in both configs), rolls the run back from that manifest. `--dry-run` changes nothing.
`--uninstall` undoes the newest run; runs undo newest first, so a worktree → main move is two runs and two undos.
Tested in a fake home: abort cases, a mid-install failure, two hops and both undos restore every file and link.

## 11. Dashboard

`session-dashboard` is an optional, off-by-default mod with five read-only views: Mode Band, Safety Log, Handoff
Card, Benchmark Progress and a status line ([MODS.md](MODS.md)). Mode comes from the launcher's
`CLAUDE_LOCAL_ACTIVE` flag, never the model name; context and cost only from the engine (`Unavailable`
otherwise, no price table). Escalation and handoff state come from `escalate.py`'s state file and
`claude-cloud`'s `.handoff/sent.json`; benchmark progress from `claude-bench`'s
`~/.local/state/claude-setup/bench.json`. Every hook passes the event on unchanged.

## Appendix: context checklist (was BEST-PRACTICES.md, checked 2026-11-04)

| # | Do this | Why (source) | Token impact |
|---|---|---|---|
| 1 | Global and project `CLAUDE.md` under ~200 lines (ours: < 100, tested); concrete, checkable rules; add a rule only after the same mistake twice | Longer files cost more and are followed less ([CC/memory](https://code.claude.com/docs/en/memory), [CC/costs](https://code.claude.com/docs/en/costs)) | every turn: 1.9k for ours (measured 2026-11-04) |
| 2 | Maintainer notes in `<!-- -->` comments | Block HTML comments are stripped before injection (CC/memory) | saves the comment's tokens every turn |
| 3 | `@imports` only for organisation | Imported files load with the parent; no saving (CC/memory) | none |
| 4 | File-type rules in `.claude/rules/*.md` with `paths:` | Loaded only when matching files are touched (CC/memory) | moves them from every turn to on use |
| 5 | Procedures and reference → skills; keep `SKILL.md` < 500 lines, detail one level deep in `references/` | Only the description loads every turn; body on invoke; references when read ([CC/skills](https://code.claude.com/docs/en/skills), [PL best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)) | ~100 tokens/skill every turn |
| 6 | Skill descriptions: what + when, trigger words first, third person; ≤ 1,024 chars for claude.ai, 1,536 in Claude Code | Truncated beyond that; the description is how Claude picks it (CC/skills, PL overview) | every turn |
| 7 | Hide skills you rarely use: `skillOverrides` `name-only`/`user-invocable-only`/`off` (not for plugin skills: those go off per plugin); plugins you need in one project → per-project profile | Listings are paid every turn; `skillOverrides` doesn't affect plugin skills ([CC/skills](https://code.claude.com/docs/en/skills#override-skill-visibility-from-settings)) | **−1.6k/turn here** (measured 2026-11-04: 4.3k → 2.7k) |
| 8 | Must-always-hold rules → hooks, not prose | CLAUDE.md is context, not enforcement; hooks cost 0 tokens unless they print ([CC/features-overview](https://code.claude.com/docs/en/features-overview), CC/costs) | 0 |
| 9 | Deterministic checks → scripts/CLIs (`security-scan`, tests) | Only their output enters context (PL best practices) | output only |
| 10 | Prefer CLIs (`gh`, `rg`, `lando`, `shopify`) over MCP; disable unused MCP servers | MCP tool search defers schemas, but names + server instructions still load (CC/costs, [CC/mcp](https://code.claude.com/docs/en/mcp)) | ~10.5k deferred names here |
| 11 | Subagents for noisy or isolated work (search, test runs, docs); main thread for iterative work | Keeps logs out of the main context; their tokens still count ([CC/sub-agents](https://code.claude.com/docs/en/sub-agents)) | moves bulk off the main context |
| 12 | Cheap models for cheap work: Explore on Haiku, research/bounded edits on Sonnet, the decision on the main model | Agents inherit the main model unless set (CC/sub-agents); measured −45% list cost on a repo search (2026-10-28) | large on delegated work |
| 13 | Effort by task: `low` renames/quick edits, `medium` routine work (the default on Opus/Sonnet/Haiku 5.5), `high` bugs and edge cases, `xhigh`/`max` hard problems. On 5.5 set it per model with `/effort` (saved in `modelSettings`); a top-level `effortLevel` in user settings doesn't apply to Opus 5.5 | Opus 5.5 at `medium` matches or beats Opus 5 at `high` in Anthropic's tests ([CC/model-config](https://code.claude.com/docs/en/model-config#adjust-effort-level)) | thinking is billed as output |
| 14 | Pick model and effort at session start | Changing model breaks the prompt cache (so does a skill with `model:` frontmatter); effort changes keep it on the 5.5 models and Fable 5.1 ([CC/prompt-caching](https://code.claude.com/docs/en/prompt-caching)) | a cache miss re-reads everything once |
| 15 | `/clear` between unrelated tasks (`/rename` first to find it later) | Free and resets context (CC/costs) | biggest single saver |
| 16 | `/compact <focus>` at a natural break, not mid-task; `/rewind` when you went down a wrong path | Compaction is itself a large request; rewind keeps the cache (CC/prompt-caching) | — |
| 17 | Plan mode (Shift+Tab) for multi-file or unclear changes; Esc early to correct | Avoids expensive rework (CC/costs) | saves wasted turns |
| 18 | Requests name files/functions, say what "done" looks like, give a check (test, screenshot) | Vague requests trigger broad scanning (CC/costs); context engineering: smallest high-signal context ([Anthropic engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)) | fewer reads |
| 19 | claude.ai: short preferences; one project per client with short instructions; remove stale knowledge; memory isolated per client project | Instructions and knowledge apply to every chat in the project ([support 9519177](https://support.claude.com/en/articles/9519177), [11817273](https://support.claude.com/en/articles/11817273), [11647753](https://support.claude.com/en/articles/11647753)) | per chat |
| 20 | Check what loads: `/context`, `/usage`, `/skill-doctor`, `/doctor prompt-audit` | Built-in measurement; `/usage` also shows the prompt-cache hit rate; `/doctor prompt-audit` needs the bundled `claude-api` skill not `off` (`name-only` is fine) ([CC/memory](https://code.claude.com/docs/en/memory), [CC/costs](https://code.claude.com/docs/en/costs)) | — |
| 21 | Subagents that get everything from the brief: `omitClaudeMd: true` (ours: all but `implementer`) | Skips CLAUDE.md in that subagent ([CC/sub-agents](https://code.claude.com/docs/en/sub-agents#supported-frontmatter-fields), v2.1.271+) | −1.9k per spawn |

Not verified this time: the claude.ai Styles help page (404), MCP tool-search token figures, a community
