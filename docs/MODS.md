# Mods

One mod, `mods/session-dashboard`, holds the five views. They are **read-only observers**: they read state that
the engine, the hooks and the launchers already keep, and draw it. They never change a prompt, a tool call, a
permission, a setting, a file or Git state, and they start nothing (no benchmark, no handoff, no shell command).
The only actions are ones you click: copy a command, switch a tab, reset the counts.

## Architecture

```
 engine ($.session.usage, $.session.model, session.state, classic.* hook results)
 escalate.py   →  $CLAUDE_CONFIG_DIR/escalate/<session>.json   (required, resolved, problems, handoff_mtime)
 claude-cloud  →  <project>/.handoff/sent.json                  (which handoff file a cloud session got)
 claude-bench  →  ~/.local/state/claude-setup/bench.json         (running / done / interrupted, model, task)
 git           →  $.vcs.status (the engine runs `git status`; the mod never runs git)
                          │
                          ▼
     hooks/register.tsx: observers call next(e) first and return its result unchanged
                          │
        ┌─────────────────┼──────────────────────┬──────────────────┐
   Mode Band         Dashboard pane (/dash)   Status line      Toasts
   (above prompt)    6 tabs                   (opt-in)         (mode change, escalation)
```

Every hook is wrapped in `.catch(($, e, next) => next(e))`: a crash in the mod hands the event on as if the mod
were absent. Each pane section is drawn inside its own guard, so one broken section shows `Unavailable` and the
rest still draw.

## The five mods

| Mod | Where | Shows | Switch |
|---|---|---|---|
| 1 Mode Band | one row above the prompt | `LOCAL·CLOUD·UNKNOWN · model · ctx % · ⎇ branch +changes`; when escalation is armed, a **Copy handoff cmd** button | `band` |
| 2 Safety Log | Safety tab, one Overview row | each tool call the settings hooks denied or asked about, and prompts `escalate.py` blocked: time, source hook, tool, redacted target | `safetyLog` |
| 3 Handoff Card | Handoff tab, Overview rows | three separate states: **Generated** (file exists) → **Validated** (only when `escalate.py` recorded a verdict for this exact file) → **Sent** (only when `claude-cloud --handoff` recorded this exact file). Required sections, open items | always (part of the pane) |
| 4 Benchmark Progress | Bench tab, Overview row | the running model and task, done/total, elapsed, pass/fail/timeout from the results file, earlier runs | `benchmarks` |
| 5 Unified Status Line | the engine's status line | the same one-line summary as the band (same function); written only while the band is off, so nothing is said twice | `statusLine` |

Tabs: **Overview** (what is happening now), **Activity** (timeline, filterable), **Safety**, **Handoff**,
**Benchmarks**, **Settings** (current switches and where each value comes from). Keys `1`–`6` switch tabs.

Overview also has a **Crew** card and a **Prompt cache** card. Crew shows an animated Claude for the main loop
(thinking, working, waiting on you, idle) and one per subagent (working, done, failed), up to six. The sprites
hold still under reduced motion and on surfaces with no `Client` (VS Code, mobile). Prompt cache counts down from
the last main-loop request that read or wrote the cache (5 min, or 1 h when the API reports 1-hour writes): green
while warm, **COOLING** in the last fifth (or the last minute), **COLD** once it has expired. Hidden in LOCAL mode.

## Data sources and accuracy rules

| Value | Source | When it can't be verified |
|---|---|---|
| Mode | `CLAUDE_LOCAL_ACTIVE=1` (set by `claude-local`) → LOCAL; no `ANTHROPIC_BASE_URL` → CLOUD; any other base URL → UNKNOWN. Never from the model name. | UNKNOWN |
| Model | `$.session.model()` | `Unavailable` |
| Context | `$.session.usage().context` (current tokens / window, the engine's own numbers) | `Unavailable` until the engine reports it (after the first reply) |
| Tokens | sum of `turn.complete` usage: **cumulative**, labelled so, never mixed with context | `0` until a turn completes |
| Cost | `$.session.usage().cost.usd`, CLOUD only. No price table in the mod. | LOCAL: `n/a (local model)`; unknown price or UNKNOWN mode: `Unavailable` |
| Activity | `session.state` (busy / waiting / idle), `turn.step`, `tool.call` | `Idle` |
| Escalation | the hook's state file, read as-is | `Not armed`; corrupt file: `Unavailable` |
| Handoff | `.handoff/HANDOFF.md`, matched to the hook's `handoff_mtime` and `sent.json`'s `mtime` | each step stays unticked |
| Safety | the result of `next(e)` on `classic.PreToolUse` (the settings hooks ran beneath the mod) and `classic.UserPromptSubmit` | empty list |
| Git | `$.vcs.status` | `No repository` / `Unavailable` |
| Benchmark | `bench.json` + the results `.jsonl` it names (cut-off lines skipped); `running` older than timeout + 5 min → **stale** | `No benchmark` / `Unavailable` |

Credentials are redacted twice before anything is stored or drawn: `$.session.redact`, then a local pattern for
keys, tokens, `Bearer`, `password=` and URL credentials. For `guard-secrets` blocks only the path is kept, never
the content.

## Surfaces

- **Terminal:** band and status line always; the pane opens as a sidebar. Below 144 columns the engine does not
  seat a pane nobody asked for, so auto-open waits and `/dash` shows it. When the six long tab labels do not fit one
  row, short ones are used; every row truncates, nothing overflows sideways. In a short terminal the pane is an
  overlay a few rows tall: the rest of the body is below the fold.
- **Desktop app:** the same pane as a side panel; the band above the prompt.
- **`claude -p` / SDK:** no surface: the pane, band and toasts are skipped; hooks still pass everything through.

## Configuration

`/config`, or `pluginConfigs` in the config dir's `settings.json` (strings):

| Option | Values (default first) | Does |
|---|---|---|
| `enabled` | `on`, `off` | emergency switch: `off` registers nothing at all |
| `band` | `on`, `off` | Mode Band |
| `statusLine` | `off`, `on` | status line; draws only while `band` is `off` |
| `safetyLog` | `on`, `off` | Safety Log (with `off` the mod does not hook `PreToolUse`) |
| `benchmarks` | `on`, `off` | Benchmark Progress |
| `autoOpen` | `on`, `off` | open the pane at session start |
| `contextWarn` / `contextCritical` | `60` / `85` (50–95) | context colour thresholds, % |
| `refresh` | `10`, `5`, `30`, `off` | seconds between re-reads of files and Git; `off`: only on events |
| `budget` | `none`, `1`…`25` | toast once CLOUD cost passes it (USD, engine's figure) |

```json
{ "pluginConfigs": { "session-dashboard": { "options": { "band": "off", "statusLine": "on" } } } }
```

Turning it on: cloud: `/plugin install session-dashboard@claude-setup` (it is
`false` in `enabledPlugins` by default). Local mode loads no plugins; to try it there:
`claude-local --plugin-dir <repo>/mods/session-dashboard`.

## Security

- Observers only: every hook returns `next(e)`'s result unchanged (tested: PreToolUse allow, ask, deny,
  `updatedInput` and `{}` give the same outcome with and without the mod).
- No `$.process`, no network, no `prompt.compose`, no file writes. Files read: the escalate state file, the
  handoff dir, `bench.json` and its results file.
- `$.vcs.status` makes the engine run `git status` in the project on each refresh and event, at most every 3 s.
- Values stored in `$.state` are redacted first; the session's state is not written to disk by the mod.

## Limitations

- Desktop app: verified by mount tests only. A live desktop check needs the mod enabled in `~/.claude`, which
  this phase does not touch.
- Git status uses `$.vcs`, marked experimental in this Claude Code build; if it changes, the Git row shows
  `Unavailable`.
- Context and cost come only from the engine; Ollama models report no price, so LOCAL never shows a dollar figure.
- `Sent` means `claude-cloud --handoff` started a session with that file, not that the cloud model read it.
- The Safety Log sees what reaches `PreToolUse`/`UserPromptSubmit`; blocks from other layers (permission
  rules alone, sandbox) are not listed.
- Benchmark progress needs the `claude-bench` that writes `bench.json`; older runs show only their results.

## Rollback

- One session: `/config` → `enabled: off`, or `/plugin disable session-dashboard`.
- Everywhere: `"session-dashboard@claude-setup": false` in `enabledPlugins` (the default).
- Code: the mod is self-contained in `mods/session-dashboard`; the three writers it reads (`escalate.py` state fields,
  `claude-cloud`'s `sent.json`, `claude-bench`'s `bench.json`) only add files or fields and can stay.

## Develop

```
claude plugin validate mods/session-dashboard
claude plugin test mods/session-dashboard
```
