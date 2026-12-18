# Usage review — 2026-12-18

Source: 168 transcripts (main + subagent) from `~/.claude/projects` (Oct–Dec 2026; 176 sessions in Dec alone), excluding `/tmp` test runs. Also checked: `~/.claude/settings.json`, hooks, skills, agents, and project folders.

## 1. How Claude is actually used

| Area | Sessions | What |
|---|---|---|
| CodeMate-Website (Astro) | 49 | site build, redesign, copy |
| claude-setup | 31 | this toolkit |
| CodeMate (HQ app + business) | 28 + 16 | leads, cold emails, Serbian legal/company research, HQ app |
| wordpress-migration-plugin | 24 | plugin dev |
| job-search, linux-setup, small sites | ~15 | misc |

- **Models (turns):** Opus 19.9k (87%) · Sonnet 3.0k · Haiku 37. Output tokens: Opus 21.8M, Sonnet 3.2M.
- **Tools:** Bash 7.5k · Read 1.1k · built-in browser ~1k · WebFetch 338 · Write 329 · Playwright 176 · WebSearch 134 · Agent 98 · **Edit 97** · Grep 43.
- **Agents (98):** implementer 35 (5 forced to Opus) · general-purpose 26 · researcher 18 · qa 7 · po-pm 4 · reviewer 2 · **Explore 0**.
- **Skills (46 calls):** humanizer 18 · hallmark 6 · taste 4 · web-dev-standards 4 · impeccable 2 · pdf/docx 2 · plugin-authoring 2 · the rest 1 or 0.
- **Slash commands:** `/context` 19 · `/compact` 3 · `/orchestrate` 1. You check context a lot → sessions run long (43 auto-compactions).
- **Local stack:** `local-llm` 4 calls, `claude-local` 6, `security-scan` 4 — in 168 sessions.
- **Guards:** 38 blocks, all correct (credential prints, `.env` overwrite, `env` dumps). Working.

## 2. Problems found

1. **Edits bypass your hooks.** 1,130 `python3 -` heredocs + 515 `sed -i` vs 97 `Edit`. `guard-secrets.sh` and `format-file.sh` match only `Edit|Write`, so most file changes skip both. Also the cause of 13 "File has not been read yet" errors.
2. **Biggest project has no CLAUDE.md.** CodeMate-Website (49 sessions), wordpress-migration-plugin (24), Eduardo-Business (16): none. CodeMate has 12 lines. Each session re-discovers commands and context.
3. **Routing rules are ignored.** 87% Opus, Explore never used, local-llm ~never, Opus override on implementer despite `CLAUDE_CODE_SUBAGENT_MODEL=sonnet`. The routing table costs context every session and changes nothing.
4. **Impeccable hooks run globally** on every Edit/Write, every Stop and SessionStart, for a skill used twice.
5. **`orchestrate-gate.sh` runs on every Stop** for a skill used once.
6. **Plugins/skills loaded but unused:** plannotator (9 skills + plannotator-run), astryx, last30days, playground, example-skills, modern-web-guidance (marked MANDATORY, invoked 0×), animation skills (2 uses total), debug, local-models.
7. **Repeated manual workflow with no skill:** "You are CodeMate's copywriter…" cold-email prompts (Ireland/Canada, Australia, Serbian), lead finding, company research via WebFetch.
8. **Stale repo weight:** `bench/` (~30 files), `local-llm-bench`, `claude-bench`, `escalate.py`, docs `AUDIT-REPORT`, `IMPLEMENTATION-REPORT`, `MIGRATION-PLAN`, `MIGRATION-DRYRUN` — history, not used.
9. **Stale marketplaces:** 13 registered; claude-seo, gsap, ui-ux-pro-max, wordpress-official not enabled.
10. **Polling:** 11 blocked `sleep N; cat …` attempts — Claude waiting on background jobs the wrong way (harness already blocks it; harmless).

## 3. Recommendations (priority order)

| # | Change | Why | Effort |
|---|---|---|---|
| 1 | Add CLAUDE.md to CodeMate-Website, wordpress-migration-plugin, Eduardo-Business (template exists) | 89 sessions with no project context | small |
| 2 | Global CLAUDE.md: "Change files with Edit/Write, not python/sed" **or** make guard-bash catch `python3 -`/`sed -i` on secret paths | hooks currently bypassed | small |
| 3 | `cold-email` + `lead-research` skills (voice, language/formality, never-send, sources, output to HQ) | most repeated business workflow | medium |
| 4 | Move impeccable hooks + orchestrate-gate out of global Stop/SessionStart (project-level or only when a run file exists) | runs every turn for ~0 use | small |
| 5 | Disable globally: plannotator, plannotator-run, astryx, last30days, playground, example-skills; `name-only` modern-web-guidance | skill-list bloat in every session | small |
| 6 | Cut CLAUDE.md routing table to 3 lines (Explore for search, implementer for bounded edits, Sonnet default); drop local-llm rows or move to `docs/` | ignored text costs context | small |
| 7 | Archive `bench/`, migration/audit docs, local-llm-bench to a `archive/` branch | maintenance with no use | small |
| 8 | Remove unused marketplaces | clean config | trivial |
| 9 | Habit: new session per task instead of `/context` + compaction | 43 compactions, Opus re-reads huge cache | — |

## 4. Keep

humanizer · web-dev-standards · hallmark/taste (web work) · ponytail · implementer/researcher/qa agents · built-in browser · Playwright (176 real uses) · guard-bash / guard-secrets · switch-account · session-dashboard mod.

## Not covered

Hook script internals, mod code quality, per-project `settings.local.json` contents, cost in money (token counts only), sessions deleted before today.
