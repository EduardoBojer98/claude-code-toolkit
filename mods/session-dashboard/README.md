# session-dashboard

A Claude Code mod: a read-only view of the current session. One-line **Mode Band** above the prompt, a `/dash`
pane with six tabs (Overview, Activity, Safety, Handoff, Benchmarks, Settings), an opt-in status line, and toasts
on mode change and escalation. It observes and draws; it never changes a prompt, tool call, setting or file.

Full description, data sources, switches, security and rollback: [docs/MODS.md](../../docs/MODS.md).

## Use

| Command | Does |
|---|---|
| `/dash` | show or hide the pane (a narrow terminal seats it only when you ask); also the **Dashboard** button on the band, and **Show/Hide session dashboard** in the desktop right-click menu |
| `/dash <tab>` | open on `overview`, `activity`, `safety`, `handoff`, `bench` or `settings` (`1`–`6` inside the pane) |
| `/dash reset` | start the counts over |

Values the mod cannot verify show `Unavailable`; LOCAL sessions show no dollar figure.

## Settings

```json
{ "pluginConfigs": { "session-dashboard": { "options": { "enabled": "on", "band": "on", "statusLine": "off" } } } }
```

`enabled: off` is the emergency switch: the mod registers nothing.

## Install

```
/plugin install session-dashboard@claude-setup
```

Local mode loads no plugins: `claude-local --plugin-dir <repo>/mods/session-dashboard`.

## Develop

```
claude plugin validate mods/session-dashboard
claude plugin test mods/session-dashboard
```
