/** What the main loop is doing, from the engine's `session.state` plus the hooks that saw it start. */
export type Activity = {
  /** The engine's own word: busy, waiting on the person, or idle. */
  status: 'busy' | 'waiting' | 'idle'
  /** What it waits on (`permission prompt`, `input needed`, …) while `status` is `waiting`. */
  waitingFor: string
  /** While busy: 'thinking' (a model request) or 'tool' (a tool call), with the tool's short label. */
  doing: 'thinking' | 'tool' | ''
  label: string
  since: number
}

/** Counts this mod made from the events it saw. Cumulative over the session, unlike the context window. */
export type Live = {
  startedAt: number
  activity: Activity
  requests: number
  inTokens: number
  outTokens: number
  cacheRead: number
  cacheWrite: number
  toolCalls: number
  toolErrors: number
  /** Files written or edited, most recent last. */
  files: string[]
  agentsRunning: number
  agentsTotal: number
  /** Last id handed to an event or a safety entry. */
  seq: number
  budgetWarned: boolean
}

export type EventKind = 'prompt' | 'tool' | 'edit' | 'test' | 'build' | 'agent' | 'skill' | 'safety' | 'escalation' | 'handoff'
export type EventStatus = 'ok' | 'error' | 'blocked' | 'ask' | 'info' | 'running'

/** One timeline row. Text is already redacted. */
export type Event = { id: number; at: number; kind: EventKind; title: string; detail: string; status: EventStatus }

/** A settings hook (guard-bash, guard-secrets, escalate) refused or asked about a call or a prompt. */
export type SafetyEntry = {
  id: number
  at: number
  source: string
  decision: 'deny' | 'ask' | 'block'
  /** The tool, or `prompt` for a blocked prompt. */
  tool: string
  /** Command or path, redacted; never file contents. */
  target: string
  reason: string
}

export type Mode = { kind: 'LOCAL' | 'CLOUD' | 'UNKNOWN'; detail: string }

export type Escalation = {
  /** off: no escalate hook state for this session; unavailable: could not read; corrupt: unreadable JSON. */
  state: 'off' | 'idle' | 'armed' | 'resolved' | 'corrupt' | 'unavailable'
  reason: string
  resolved: string
  problems: string[]
  toolCalls: number
  streak: number
  stopBlocks: number
  handoffMtime: number
  updated: number
  note: string
}

export type Handoff = {
  state: 'none' | 'present' | 'unavailable'
  path: string
  mtimeMs: number
  /** Heading present, by section name, in the order escalate.py requires. */
  sections: [string, boolean][]
  open: string[]
  files: string[]
  /** yes: escalate.py validated this exact file; no: it found problems; unknown: not checked by the hook. */
  validated: 'yes' | 'no' | 'unknown'
  /** The hook wrote it after the model failed twice. */
  isFallback: boolean
  /** claude-cloud --handoff started a cloud session with this exact file (its sent.json marker). */
  sentAt: number
  note: string
}

export type Git = { state: 'ok' | 'none' | 'unavailable'; branch: string; changes: number; unpublished: number; note: string }

export type BenchRow = { model: string; task: string; outcome: string; secs: number }
export type Bench = {
  state: 'none' | 'running' | 'done' | 'interrupted' | 'stale' | 'off' | 'unavailable'
  model: string
  task: string
  models: string[]
  tasks: string[]
  started: number
  updated: number
  results: BenchRow[]
  /** Earlier runs: file name and [model, passed, total] per model. */
  history: { run: string; models: [string, number, number][] }[]
  note: string
}

/** What the mod read from outside its own hooks: env, usage, files, git. */
export type Ext = {
  mode: Mode
  model: string
  /** The live context window, as the status line has it; null until the engine reports one. */
  context: { tokens: number | null; window: number; percent: number | null } | null
  /** The engine's cost estimate; null where it keeps none. */
  cost: { usd: number; hasUnknownPrice: boolean } | null
  escalation: Escalation
  handoff: Handoff
  git: Git
  bench: Bench
  root: string
}

/** One subagent this session spawned, for the Crew card: running until its turn completes. */
export type CrewMember = { id: string; type: string; desc: string; at: number; state: 'running' | 'done' | 'failed' | 'stopped' }

/** The main loop's prompt cache: when a request last read or wrote it, and for how long a write lives. */
export type Cache = { lastAt: number; ttlMs: number }

export type Tab = 'overview' | 'activity' | 'safety' | 'handoff' | 'bench' | 'settings'
export type View = { tab: Tab; expanded: number; keyOnly: boolean; tick: number }

declare module 'claude-code' {
  interface PluginState {
    'session-dashboard': {
      live: Shaped<Live>
      events: Shaped<Event[]>
      safety: Shaped<SafetyEntry[]>
      ext: Shaped<Ext>
      view: Shaped<View>
      crew: Shaped<CrewMember[]>
      cache: Shaped<Cache>
    }
  }
}
