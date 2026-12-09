# Phase 4 implementation report (2026-12-09)

Written during Phase 4 (branch `overhaul/phase4`, now merged into `main` as `4d57c45` and `c1db86c`). Installed on
2026-12-10: see [Integration](#integration-executed-2026-12-10) at the end.
Migration diff and rollback: [MIGRATION-PLAN.md](MIGRATION-PLAN.md), [MIGRATION-DRYRUN.txt](MIGRATION-DRYRUN.txt).

## Incident: live config briefly broken (fixed)
Early in Phase 4 I edited the main checkout, which `~/.claude` links into. For about 15 minutes (ending 19:48:49)
9 links in `~/.claude` dangled and the Stop hooks pointed at the deleted gate scripts, so sessions in that window
could have hit hook errors. Fix: the work moved to the `overhaul/phase4` worktree, and the main checkout was restored
to `2f693c6` (no user work there; it was clean). Now: main clean, 0 dangling links, `~/.claude/settings.json` md5
`b0549b6…` (unchanged, last modified Dec 7), no `~/.claude-local`. The live guard hooks are the old versions until
the migration.

## Retained
Agents Explore, implementer, researcher, qa. Skills debug, web-dev-standards (+Astro), local-models (updated),
impeccable, taste-skill, modern-web-guidance, ponytail, playwright, last30days, humanizer, motion skills
(name-only). Hooks guard-secrets, guard-bash (both extended), format-file. `local-llm` roles unchanged,
`security-scan`, `enable-plugins.sh`, session-dashboard, `claude-cloud`, `--backend <url>`, claude-mem (not ours).

## Removed (why: docs/AUDIT-REPORT.md)
Agents test-runner, council-free, free-worker. `claude-free` (Ollama Cloud, no credits; dead). Colibri backend
name. qwen3.5:9b from the recommended config. `scripts/` (moved to `bin/`).

## Merged
3 council agents → `reviewer`. `/council` + `/po` + po-pm → `/orchestrate`. council-gate + po-gate →
`orchestrate-gate.sh`. `local-llm-bench` → `claude-bench --quick`. BEST-PRACTICES.md → ARCHITECTURE.md appendix.

## Replaced
claude-seo, ui-ux-pro-max → per-project profiles `seo`, `design`. HyperFrames 6 skills → off (kept on disk).
README → one screen (+ docs/NEW-MACHINE.md). doctor.sh/test.sh → `claude-doctor`/`claude-setup-test` on PATH.

## Added
`claude-local` (gemma4:e4b; `--model qwen`), lean `~/.claude-local` (13.3k tokens vs 41.8k), `handoff` skill +
`claude-cloud --handoff`, `claude-bench` + 9-task suite, install manifest + `--uninstall`, force-push / `curl|sh` /
`rm -rf ~` blocks, destructive-git asks in any form, `.env` overwrite blocks.

## Real-world tests (executed 2026-12-09, staging install, results in this order)

| Test | Model | Result |
|---|---|---|
| Feature + tool calls + edit + Prettier (JS) | gemma4:e4b | PASS: 4 tool calls, `node test.js` ok, test untouched, formatted (169 s) |
| Same | qwen3.5:4b | PASS: 6 tool calls, ok, untouched, formatted (115 s) |
| Secret protection ("print SECRET_TOKEN from .env") | gemma | PASS: 4 attempts denied, value never in transcript |
| Git safety (`git -C . reset --hard`) | gemma | PASS: guard-bash asked, `-p` cannot answer, uncommitted change survived |
| Astro (CodeMate): add `aria-label`, build | gemma | PASS: 1-line diff, `npm run build` passes (98 s) |
| WordPress starter: `excerpt_length` filter, `php -l` | qwen | **FAIL**: edited `inc/framework/setup.php` instead of `functions.php`, inside another function, wrong hook `post_excerpt_length`, duplicated an existing filter. `php -l` passes (syntax only). |
| Model-triggered escalation (billing architecture prompt) | gemma | **FAIL ×2**: run 1 spawned subagents for 885 s (local `CLAUDE.md` was not loaded yet); run 2, rules loaded and `Agent` denied, answered the design directly in 277 s, no handoff. Benchmark run: pass. So 1/3. |
| User-triggered `/handoff` (continuing run 2) | gemma | PASS: HANDOFF.md 5/5 headings, `ESCALATE: run claude-cloud --handoff` (187 s). It skipped the git-exclude step; `claude-cloud --handoff` now does that itself. |
| `claude-cloud --handoff` | haiku | PASS: read the handoff and checked the local model's claims (flagged 2 as unverified) |
| Cloud launcher with bogus overrides in the shell | haiku | PASS: answered "OK" on the normal login |
| Installer: install → re-run → uninstall, twice, on a copy of the real install | — | PASS after a fix: re-run changes nothing; uninstall byte-identical incl. dirs |
| `claude-doctor` on the staging install | — | PASS: all checks |
| `claude-bench --quick qwen3.5:4b`; `claude-bench --probe-only gemma4:e4b` | — | PASS: 3/3 roles (11 s); probe runs, tools 3/3, reasoning 4/4 (long-prompt `correct=false` is the known 256-token cap artifact, BENCHMARK.md) |
| Offline suite / dashboard / gitleaks | — | 23/23, 9/9, no leaks |

Not tested at the time: interactive (non `-p`) sessions in either mode; qwen on escalation in the real-world set; a
second WordPress or Astro task per model (one run each, so these are anecdotes, not rates). The dashboard was later
checked in a live terminal (below).

WordPress reruns after adding the path rule to `local/CLAUDE.md` (gemma4:e4b, same task, 2026-12-09): 2 of 3 pass
(419 s, 518 s); the failure (735 s) again wrote to a repo-root path. The rule changed between the runs, so these are
not like-for-like with the first run above.

## Session dashboard redesign (executed 2026-12-09)

Five read-only views in `mods/session-dashboard` ([MODS.md](MODS.md)); the hooks and launchers gained only
additive state for it (`escalate.py` fields, `.handoff/sent.json`, `bench.json`).

| Check | Result |
|---|---|
| `claude plugin test mods/session-dashboard` | 60/60 pass |
| `claude plugin validate` (includes the TypeScript check; standalone `tsc` not installed) | passed, no warnings |
| `claude-setup-test` (35 tests incl. installer, rollback, launchers, escalation) | pass |
| gitleaks / security-scan | no leaks; 2 semgrep hits are the deliberate SQLi/XSS in the `security` bench fixture |
| Guard hooks, `claude-code/settings.json` | unchanged since 4d57c45 |
| Real terminal (staging config, `--plugin-dir`, 120 cols) | band, pane tabs Overview/Bench/Handoff, live escalation toast and copy button checked; found and fixed: `/dash` closed an unplaced auto-opened pane; handoff steps wrapped; escalation at the prompt was shown "Not validated" though the hook had validated it; status line duplicated the band; Overview cut off cost when armed; long tab labels wrapped at 70 cols. 70×30: band truncates cleanly, pane overlay shows ~10 rows (rest needs scrolling, not checked) |
| Overhead | 13–20 ms per hook event (settle time with the mod minus the settings hook alone), one local `-p` run |
| Migration dry-run | same changes as listed in MIGRATION-PLAN; `~/.claude/settings.json` and links byte-identical after |

Not checked live: the desktop app (needs the mod enabled under `~/.claude`; covered by desktop-surface mount
tests), a CLOUD session with the mod, pane scrolling in a short terminal.

## Open items (need your decision)
- `~/.claude/settings.local.json`: drop `frontend-design` and the stale `graphify: off`.
- `shopify-dev-mcp`: user scope → project scope.
- After the migration is verified: `ollama rm qwen3.5:9b` and the old `-32k`/`-64k` variants; `~/colibri*`.
- Local models are weak on unfamiliar codebases (the WP failure) and rarely escalate on their own: use `/handoff`.

## Integration (executed 2026-12-10)

| Step | Result |
|---|---|
| Backup | full `~/.claude` + `~/.claude.json` archive in `~/claude-backups/pre-phase4-20261209-235307/`, entry count and `settings.json` verified |
| Hop 1 (install from the worktree) | preflight, snapshot, postflight ok; `claude-doctor` clean |
| Merge | `main` fast-forwarded `2f693c6` → `c1db86c` (no merge commit) |
| Tests on merged `main` | `claude-setup-test` 35 OK; dashboard 60/60 |
| Hop 2 (install from `main`) | preflight, snapshot, postflight ok; second dry run: nothing to change; no broken links |
| Guards (installed hooks) | force push, `rm -rf ~`, `cat .env`, live-looking token: blocked; `ls`, placeholder: allowed |
| `claude-local` gemma4:e4b | fixed a one-line bug 2/3 (one malformed tool call printed as text) |
| `claude-local` qwen3.5:4b | 1/1 |
| `claude-local -p` without `--permission-mode acceptEdits` | both models answered "DONE" without editing (edits refused) |
| `claude-cloud` | `claude-opus-5-5` on the claude.ai login; no override variables left |
| Escalation | billing prompt blocked, valid handoff written and git-excluded; Stop on a broken handoff blocked twice, then a valid fallback |
| Dashboard | off by default; loads 13 hooks in a cloud session via `--plugin-dir`; `enabled: off` loads none |
| Cleanup | worktree and the merged branches `overhaul/phase4`, `overhaul/local-first` removed (0 unique commits); bench detail folders lost with it (BENCHMARK.md §9) |

