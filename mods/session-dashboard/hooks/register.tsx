import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren } from 'claude-code'
import { frame, type Mood } from './critter'

import type { Bench, BenchRow, Cache, CrewMember, Escalation, Event, EventKind, EventStatus, Ext, Git, Handoff, Live, Mode, SafetyEntry, Tab, View } from '../types'

// A read-only observer. Every hook that wraps an engine event calls next(e) and returns its result untouched;
// nothing here changes a prompt, a tool call, a setting or a file. Every read fails soft to an "Unavailable" value.

const PANE = 'session-dashboard'
const NOT_READ = 'Not read yet'
const HANDOFF_CMD = 'claude-cloud --handoff'
const SECTIONS = ['Task', 'Context', 'Files', 'Done', 'Open'] // escalate.py's required order
const MAX_EVENTS = 150
const MAX_SAFETY = 80
const MAX_FILES = 200
const FIVE_MIN = 5 * 60_000
const HOUR = 60 * 60_000
const MAX_CREW = 6 // running agents always stay; finished ones fill what is left
const FILE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']
const QUIET_TOOLS = ['Read', 'Grep', 'Glob', 'LS', 'TodoWrite', 'ToolSearch']
const TABS: [Tab, string, string][] = [
  ['overview', 'Overview', 'Now'],
  ['activity', 'Activity', 'Log'],
  ['safety', 'Safety', 'Safe'],
  ['handoff', 'Handoff', 'Hand'],
  ['bench', 'Bench', 'Bench'],
  ['settings', 'Settings', 'Set'],
]

const unavailableEsc = (state: Escalation['state'], note: string): Escalation => ({
  state, note, reason: '', resolved: '', problems: [], toolCalls: 0, streak: 0, stopBlocks: 0, handoffMtime: 0, updated: 0,
})
const noHandoff = (state: Handoff['state'], note: string): Handoff => ({
  state, note, path: '', mtimeMs: 0, sections: [], open: [], files: [], validated: 'unknown', isFallback: false, sentAt: 0,
})
const noBench = (state: Bench['state'], note: string): Bench => ({
  state, note, model: '', task: '', models: [], tasks: [], started: 0, updated: 0, results: [], history: [],
})
const blankLive = (at = 0): Live => ({
  startedAt: at,
  activity: { status: 'idle', waitingFor: '', doing: '', label: '', since: at },
  requests: 0, inTokens: 0, outTokens: 0, cacheRead: 0, cacheWrite: 0, toolCalls: 0, toolErrors: 0,
  files: [], agentsRunning: 0, agentsTotal: 0, seq: 0, budgetWarned: false,
})
const blankExt = (): Ext => ({
  mode: { kind: 'UNKNOWN', detail: NOT_READ },
  model: '',
  context: null,
  cost: null,
  escalation: unavailableEsc('unavailable', 'Not read yet'),
  handoff: noHandoff('unavailable', 'Not read yet'),
  git: { state: 'unavailable', branch: '', changes: 0, unpublished: 0, note: 'Not read yet' },
  bench: noBench('none', ''),
  root: '',
})

// Shape tags: a value stored by an older version of this mod is read as the initial value, never half-matched.
const live = atom({ plugin: 'session-dashboard', key: 'live' } as const, blankLive(), { shape: 'live-1' })
const events = atom({ plugin: 'session-dashboard', key: 'events' } as const, [] as Event[], { shape: 'events-1' })
const safety = atom({ plugin: 'session-dashboard', key: 'safety' } as const, [] as SafetyEntry[], { shape: 'safety-1' })
const ext = atom({ plugin: 'session-dashboard', key: 'ext' } as const, blankExt(), { shape: 'ext-1' })
const crew = atom({ plugin: 'session-dashboard', key: 'crew' } as const, [] as CrewMember[], { shape: 'crew-1' })
const cache = atom({ plugin: 'session-dashboard', key: 'cache' } as const, { lastAt: 0, ttlMs: 0 } as Cache, { shape: 'cache-1' })
const view = atom({ plugin: 'session-dashboard', key: 'view' } as const, { tab: 'overview', expanded: 0, keyOnly: true, tick: 0 } as View, { shape: 'view-1' })

// ---------------------------------------------------------------------------
// Formatting

export function count(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k`
  return String(Math.round(n))
}

export function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${String(s % 60).padStart(2, '0')}s`
  return `${s}s`
}

// Session-relative stamp: unambiguous with no time zone to trust.
const stamp = (at: number, start: number): string => {
  const s = Math.max(0, Math.floor((at - start) / 1000))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return h ? `+${h}:${mm}:${ss}` : `+${mm}:${ss}`
}

const shortPath = (path: string, root = ''): string => {
  const rel = root && path.startsWith(root + '/') ? path.slice(root.length + 1) : path
  const parts = rel.split(/[\\/]/).filter(Boolean)
  return parts.length <= 3 ? rel : `…/${parts.slice(-2).join('/')}`
}

const shortModel = (m: string): string => m.replace(/^claude-/, '').replace(/-\d{8}$/, '')
const money = (usd: number): string => (usd < 10 ? `$${usd.toFixed(2)}` : `$${usd.toFixed(1)}`)
const bar = (pct: number, width: number): string => {
  const full = Math.round((Math.min(100, Math.max(0, pct)) / 100) * width)
  return '━'.repeat(full) + '╌'.repeat(Math.max(0, width - full))
}
const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1) + '…' : s)

// Belt and braces under $.session.redact: obvious key=value secrets and bearer tokens.
const LOCAL_MASK: [RegExp, string][] = [
  [/((?:api[_-]?key|secret|token|passw(?:or)?d|pwd|auth)[A-Za-z_]*\s*[=:]\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1[REDACTED]'],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/g, '$1[REDACTED]'],
  [/\b(sk|pk|rk|ghp|gho|ghs|xox[abp])[-_][A-Za-z0-9_-]{12,}/g, '[REDACTED]'],
]
export const mask = (s: string): string => LOCAL_MASK.reduce((t, [re, to]) => t.replace(re, to), s)

async function clean($: EngineInterface, text: string, max = 400): Promise<string> {
  const cut = clip(text.replace(/\s+/g, ' ').trim(), max)
  try {
    return mask(await $.session.redact(cut))
  } catch {
    return mask(cut)
  }
}

// ---------------------------------------------------------------------------
// Readers. Each returns an "unavailable" value on any failure; none writes anything.

async function readJson($: EngineInterface, path: string, maxBytes = 512_000): Promise<{ ok: true; value: unknown } | { ok: false; why: 'missing' | 'corrupt' | 'unreadable' | 'too large' }> {
  try {
    if (!(await $.fs.exists(path))) return { ok: false, why: 'missing' }
    const st = await $.fs.stat(path)
    if (st.size > maxBytes) return { ok: false, why: 'too large' }
    const text = await $.fs.read(path)
    try {
      return { ok: true, value: JSON.parse(text) }
    } catch {
      return { ok: false, why: 'corrupt' }
    }
  } catch {
    return { ok: false, why: 'unreadable' }
  }
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

// Mode comes from the launcher (claude-local exports CLAUDE_LOCAL_ACTIVE=1), never from the model's name.
export async function readMode($: EngineInterface): Promise<Mode> {
  try {
    const isLocal = (await $.env.get('CLAUDE_LOCAL_ACTIVE')) === '1'
    const base = (await $.env.get('ANTHROPIC_BASE_URL')) ?? ''
    const host = base.replace(/^https?:\/\//, '').replace(/\/.*$/, '')
    if (isLocal) return { kind: 'LOCAL', detail: host ? `claude-local → ${host}` : 'claude-local' }
    if (!base) return { kind: 'CLOUD', detail: 'Anthropic API' }
    return { kind: 'UNKNOWN', detail: `custom backend ${host}` }
  } catch {
    return { kind: 'UNKNOWN', detail: 'Unavailable' }
  }
}

async function configDir($: EngineInterface): Promise<string> {
  const dir = await $.env.get('CLAUDE_CONFIG_DIR')
  return dir || `${(await $.env.get('HOME')) ?? ''}/.claude-local`
}

// escalate.py keeps $CLAUDE_CONFIG_DIR/escalate/<session id>.json: the single source of truth.
async function readEscalation($: EngineInterface, mode: Mode): Promise<Escalation> {
  try {
    const sid = (await $.session.id()).replace(/[^A-Za-z0-9_-]/g, '_')
    const got = await readJson($, `${await configDir($)}/escalate/${sid}.json`)
    if (!got.ok) {
      if (got.why === 'missing') {
        return mode.kind === 'LOCAL'
          ? unavailableEsc('idle', 'Not armed (the hook has recorded nothing yet)')
          : unavailableEsc('off', 'The escalate hook runs in local mode only')
      }
      return unavailableEsc(got.why === 'corrupt' ? 'corrupt' : 'unavailable', `State file ${got.why}`)
    }
    const s = got.value as Record<string, unknown>
    if (!s || typeof s !== 'object') return unavailableEsc('corrupt', 'State file is not an object')
    const required = str(s.required)
    const resolved = str(s.resolved)
    return {
      state: resolved ? 'resolved' : required ? 'armed' : 'idle',
      reason: required,
      resolved,
      problems: Array.isArray(s.problems) ? s.problems.filter((p): p is string => typeof p === 'string') : [],
      toolCalls: num(s.tools),
      streak: num(s.streak),
      stopBlocks: num(s.stop_blocks),
      handoffMtime: num(s.handoff_mtime),
      updated: num(s.updated),
      note: '',
    }
  } catch {
    return unavailableEsc('unavailable', 'Could not read the escalate state')
  }
}

export function parseHandoff(text: string): Pick<Handoff, 'sections' | 'open' | 'files'> {
  const found = new Set([...text.matchAll(/^##\s+(\w+)/gm)].map(m => m[1] ?? ''))
  const body = (name: string): string => {
    const m = new RegExp(`^##\\s+${name}\\b[^\\n]*\\n([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, 'm').exec(text)
    return m?.[1] ?? ''
  }
  const bullets = (s: string): string[] =>
    s.split('\n').map(l => l.replace(/^\s*[-*]\s+/, '').trim()).filter(l => l && !/^<!--/.test(l))
  return {
    sections: SECTIONS.map(s => [s, found.has(s)] as [string, boolean]),
    open: bullets(body('Open')).slice(0, 12),
    files: [...body('Files').matchAll(/`([^`]+)`/g)].map(m => m[1] ?? '').slice(0, 20),
  }
}

async function readHandoff($: EngineInterface, root: string, esc: Escalation): Promise<Handoff> {
  if (!root) return noHandoff('unavailable', 'No project folder')
  const path = `${root}/.handoff/HANDOFF.md`
  try {
    if (!(await $.fs.exists(path))) return noHandoff('none', 'No handoff in this project')
    const st = await $.fs.stat(path)
    if (st.size > 200_000) return { ...noHandoff('unavailable', 'Handoff file is too large to read'), path }
    const parsed = parseHandoff(await $.fs.read(path))
    // The hook's verdict counts only for the exact file it checked (same mtime).
    const sameFile = esc.handoffMtime > 0 && Math.abs(esc.handoffMtime * 1000 - st.mtimeMs) < 1000
    const validated: Handoff['validated'] = !sameFile ? 'unknown' : esc.problems.length ? 'no' : 'yes' // problems + mtime are written together
    const sent = await readJson($, `${root}/.handoff/sent.json`, 4096)
    const marker = sent.ok ? (sent.value as Record<string, unknown>) : {}
    const sentAt = sent.ok && num(marker.mtime) === Math.floor(st.mtimeMs / 1000) ? num(marker.at) * 1000 : 0
    return {
      state: 'present', note: '', path, mtimeMs: st.mtimeMs, ...parsed,
      validated, isFallback: sameFile && esc.resolved === 'fallback', sentAt,
    }
  } catch {
    return { ...noHandoff('unavailable', 'Could not read the handoff file'), path }
  }
}

// Git through the engine's vcs API (it runs read-only `git status` itself); never a shell from here.
async function readGit($: EngineInterface, cwd: string): Promise<{ git: Git; root: string }> {
  try {
    const copy = await $.vcs.detect({ path: cwd })
    if (!copy) return { git: { state: 'none', branch: '', changes: 0, unpublished: 0, note: 'Not a Git repository' }, root: cwd }
    const st = await $.vcs.status({ path: copy.root })
    const branch = copy.branch ?? (copy.revision ? `detached ${copy.revision.slice(0, 7)}` : '')
    if (st.unknown !== undefined) return { git: { state: 'unavailable', branch, changes: 0, unpublished: 0, note: st.unknown }, root: copy.root }
    return { git: { state: 'ok', branch, changes: st.changes.length, unpublished: st.unpublished, note: '' }, root: copy.root }
  } catch {
    return { git: { state: 'unavailable', branch: '', changes: 0, unpublished: 0, note: 'Git status unavailable' }, root: cwd }
  }
}

async function benchFile($: EngineInterface): Promise<string> {
  const state = (await $.env.get('XDG_STATE_HOME')) || `${(await $.env.get('HOME')) ?? ''}/.local/state`
  return `${state}/claude-setup/bench.json`
}

export function benchRows(jsonl: string): BenchRow[] {
  const rows: BenchRow[] = []
  for (const line of jsonl.split('\n')) {
    try {
      const r = JSON.parse(line)
      if (r?.kind === 'task') rows.push({ model: str(r.model), task: str(r.task), outcome: str(r.outcome), secs: num(r.secs) })
    } catch {
      // a line cut off mid-write: skipped, never guessed
    }
  }
  return rows
}

// claude-bench writes bench.json at each step; results come from its own results .jsonl, never estimated.
async function readBench($: EngineInterface, now: number): Promise<Bench> {
  try {
    const got = await readJson($, await benchFile($), 64_000)
    if (!got.ok) return got.why === 'missing' ? noBench('none', 'No benchmark has run with progress reporting') : noBench('unavailable', `Progress file ${got.why}`)
    const b = got.value as Record<string, unknown>
    const out = str(b.out)
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
    let results: BenchRow[] = []
    const history: Bench['history'] = []
    if (out && (await $.fs.exists(out)) && (await $.fs.stat(out)).size < 2_000_000) results = benchRows(await $.fs.read(out))
    const dir = out.replace(/\/[^/]*$/, '')
    if (dir && (await $.fs.exists(dir))) {
      const runs = (await $.fs.list(dir))
        .filter(f => f.kind === 'file' && f.name.endsWith('.jsonl') && `${dir}/${f.name}` !== out)
        .map(f => f.name).sort().slice(-5)
      for (const run of runs) {
        const rows = benchRows(await $.fs.read(`${dir}/${run}`))
        const models = [...new Set(rows.map(r => r.model))].map(m => {
          const mine = rows.filter(r => r.model === m)
          return [m, mine.filter(r => r.outcome === 'pass').length, mine.length] as [string, number, number]
        })
        if (models.length) history.push({ run: run.replace(/\.jsonl$/, ''), models })
      }
    }
    let state = str(b.state) as Bench['state']
    if (!['running', 'done', 'interrupted'].includes(state)) return noBench('unavailable', 'Progress file has an unknown state')
    const updated = num(b.updated) * 1000
    // No update for a whole task timeout plus slack: the run died without saying so.
    if (state === 'running' && now - updated > (num(b.timeout) + 300) * 1000) state = 'stale'
    return {
      state, note: '', model: str(b.model), task: str(b.task), models: list(b.models), tasks: list(b.tasks),
      started: num(b.started) * 1000, updated, results, history,
    }
  } catch {
    return noBench('unavailable', 'Could not read benchmark progress')
  }
}

// ---------------------------------------------------------------------------
// Event bookkeeping

export const classify = (tool: string, command: string): EventKind => {
  if (FILE_TOOLS.includes(tool)) return 'edit'
  if (tool === 'Agent' || tool === 'Task') return 'agent'
  if (tool === 'Skill') return 'skill'
  if (tool === 'Bash') {
    if (/\b(test|tests|jest|vitest|pytest|phpunit|unittest|mocha|cargo test|go test)\b/.test(command)) return 'test'
    if (/\b(build|tsc|webpack|make|lint|eslint|stylelint|phpcs)\b|php -l/.test(command)) return 'build'
  }
  return 'tool'
}

const toolTarget = (tool: string, args: Record<string, unknown>): string => {
  if (tool === 'Bash') return str(args.command)
  const path = str(args.file_path) || str(args.notebook_path) || str(args.path)
  if (path) return path
  if (tool === 'Agent' || tool === 'Task') return str(args.description)
  if (tool === 'Skill') return str(args.skill)
  return str(args.pattern) || str(args.query) || str(args.url)
}

// Attribution by the hooks' own message prefixes; anything else is named generically, never guessed.
export const sourceOf = (reason: string): string =>
  /^Blocked by guard-bash/.test(reason) ? 'guard-bash'
  : /^Blocked by guard-secrets/.test(reason) ? 'guard-secrets'
  : /Escalation required|handed off|handoff/i.test(reason) ? 'escalate'
  : 'settings hook'

// ---------------------------------------------------------------------------

// Options as the hooks read them; set once per load by register.
type Cfg = { opt: (k: string, dflt: string) => string; isOn: (k: string, dflt?: string) => boolean; warnAt: number; critAt: number; refreshMs: number; budget: number; hasBudget: boolean }
function makeCfg(options: Readonly<Record<string, unknown>>): Cfg {
  const opt = (k: string, dflt: string) => (typeof options[k] === 'string' ? (options[k] as string) : dflt)
  const budget = Number(opt('budget', 'none'))
  return {
    opt,
    isOn: (k, dflt = 'on') => opt(k, dflt) === 'on',
    warnAt: Number(opt('contextWarn', '60')) || 60,
    critAt: Number(opt('contextCritical', '85')) || 85,
    refreshMs: opt('refresh', '10') === 'off' ? 0 : (Number(opt('refresh', '10')) || 10) * 1000,
    budget,
    hasBudget: Number.isFinite(budget) && budget > 0,
  }
}
let cfg = makeCfg({})
// Module variables start over on a reload; both only throttle reads.
let lastGit = 0
let lastBenchMtime = -1

const now = ($: EngineInterface) => $.clock.now().catch(() => 0)

const addEvent = async ($: EngineInterface, kind: EventKind, title: string, detail: string, status: EventStatus) => {
  const at = await now($)
  let id = 0
  await update($, live, l => ((id = l.seq + 1), { ...l, seq: id }))
  await update($, events, list => [...list, { id, at, kind, title, detail, status }].slice(-MAX_EVENTS))
}

const setActivity = ($: EngineInterface, patch: Partial<Live['activity']>) =>
  now($).then(at => update($, live, l => ({ ...l, activity: { ...l.activity, since: at, ...patch } })))

// One formatter for the band and the status line, so the two never disagree.
const summary = (x: Ext, l: Live): { text: string; color?: string; dim?: boolean }[] => {
  const parts: { text: string; color?: string; dim?: boolean }[] = []
  parts.push({ text: x.mode.kind, color: x.mode.kind === 'LOCAL' ? 'success' : x.mode.kind === 'CLOUD' ? 'claude' : 'warning' })
  parts.push({ text: x.model ? shortModel(x.model) : 'model Unavailable', dim: !x.model })
  const pct = x.context?.percent
  parts.push(pct == null ? { text: 'ctx Unavailable', dim: true } : { text: `ctx ${pct}%`, color: pct >= cfg.critAt ? 'error' : pct >= cfg.warnAt ? 'warning' : undefined })
  if (x.mode.kind === 'CLOUD' && x.cost) parts.push({ text: x.cost.hasUnknownPrice ? 'cost Unavailable' : `~${money(x.cost.usd)}`, dim: true })
  if (x.git.state === 'ok') parts.push({ text: `⎇ ${x.git.branch || '?'}${x.git.changes ? ` +${x.git.changes}` : ''}`, color: x.git.changes ? 'warning' : undefined })
  if (x.escalation.state === 'armed') parts.push({ text: 'ESCALATION ARMED', color: 'error' })
  else if (x.escalation.state === 'resolved') parts.push({ text: 'handoff ready', color: 'warning' })
  const a = l.activity
  if (a.status === 'waiting') parts.push({ text: `waiting: ${a.waitingFor || 'you'}`, color: 'permission' })
  return parts
}

const refresh = async ($: EngineInterface, what: { usage?: boolean; esc?: boolean; git?: boolean; bench?: boolean; mode?: boolean }) => {
  try {
    const prev = await read($, ext)
    const next: Ext = { ...prev }
    if (what.mode) next.mode = await readMode($)
    if (what.usage) {
      try {
        next.model = await $.session.model()
      } catch {
        // keep the last model
      }
      try {
        const u = await $.session.usage()
        next.context = { tokens: u.context.tokens ?? null, window: u.context.window, percent: u.context.percent ?? null }
        next.cost = u.cost ? { usd: u.cost.usd, hasUnknownPrice: u.cost.hasUnknownPrice === true } : null
      } catch {
        next.context = null
        next.cost = null
      }
    }
    const at = await now($)
    if (what.git && at - lastGit > 3000) {
      lastGit = at
      const g = await readGit($, await $.session.cwd().catch(() => ''))
      next.git = g.git
      next.root = g.root
    }
    if (what.esc) {
      next.escalation = await readEscalation($, next.mode)
      next.handoff = await readHandoff($, next.root, next.escalation)
    }
    if (what.bench) next.bench = cfg.isOn('benchmarks') ? await readBench($, at) : noBench('off', 'Turned off (benchmarks option)')
    await update($, ext, () => next)

    const isUp = (st: Escalation['state']) => st === 'armed' || st === 'resolved'
    if (!isUp(prev.escalation.state) && isUp(next.escalation.state)) {
      await addEvent($, 'escalation', 'Escalation armed', next.escalation.reason, 'blocked')
      $.ui.toast(`Escalation armed: ${clip(next.escalation.reason, 80)}. Next: ${HANDOFF_CMD}`, { timeoutMs: 8000 })
    }
    if (prev.escalation.state !== 'resolved' && next.escalation.state === 'resolved') {
      await addEvent($, 'handoff', next.escalation.resolved === 'fallback' ? 'Fallback handoff written by the hook' : 'Handoff validated', next.handoff.path, 'info')
    }
    if (prev.handoff.sentAt === 0 && next.handoff.sentAt > 0) await addEvent($, 'handoff', 'Handoff sent to a cloud session', next.handoff.path, 'ok')

    const l = await read($, live)
    if (cfg.isOn('statusLine', 'off') && !cfg.isOn('band')) $.ui.status(summary(next, l).map(p => p.text).join(' · '))
    if (cfg.hasBudget && !l.budgetWarned && next.mode.kind === 'CLOUD' && next.cost && !next.cost.hasUnknownPrice && next.cost.usd >= cfg.budget) {
      await update($, live, s => ({ ...s, budgetWarned: true }))
      $.ui.toast(`Session cost estimate passed $${cfg.budget}`)
    }
  } catch {
    // Observation only: a failed refresh leaves the last values on screen.
  }
}

const openPane = ($: EngineInterface) => $.ui.open({ id: PANE, title: 'Session' }).catch(() => undefined)
const isPaneShown = async ($: EngineInterface) => (await $.ui.panes().catch(() => [])).some(p => p.id === PANE && p.isPlaced && p.isShown)
/** /dash, the band button and the desktop menu row: close a shown pane, else (re)open it. */
const togglePane = async ($: EngineInterface): Promise<'opened' | 'closed'> => {
  if (await isPaneShown($)) {
    await $.ui.close({ id: PANE })
    return 'closed'
  }
  await refresh($, { usage: true, esc: true, git: true })
  await openPane($)
  return 'opened'
}

const recordSafety = async ($: EngineInterface, s: Omit<SafetyEntry, 'id' | 'at'>) => {
  const at = await now($)
  let id = 0
  await update($, live, l => ((id = l.seq + 1), { ...l, seq: id }))
  await update($, safety, list => [...list, { ...s, id, at }].slice(-MAX_SAFETY))
  await addEvent($, 'safety', `${s.decision === 'ask' ? 'Asked' : 'Blocked'} by ${s.source}: ${s.tool}`, `${s.target}\n${s.reason}`, s.decision === 'ask' ? 'ask' : 'blocked')
}

const copyCmd = ($: EngineInterface, surface: Parameters<EngineInterface['ui']['copy']>[0]['surface']) =>
  $.ui.copy({ text: HANDOFF_CMD, surface }).then(() => undefined, () => undefined)

/** Warm, cooling (under a fifth of its life, or a minute, left), cold (expired), or none (no cached request yet). */
export const cacheState = (k: Cache, at: number): { state: 'none' | 'warm' | 'cooling' | 'cold'; leftMs: number } => {
  if (!k.lastAt || !k.ttlMs) return { state: 'none', leftMs: 0 }
  const leftMs = k.lastAt + k.ttlMs - at
  return { state: leftMs <= 0 ? 'cold' : leftMs < Math.max(60_000, k.ttlMs / 5) ? 'cooling' : 'warm', leftMs }
}

/** Keeps every running agent and the newest finished ones, oldest first, MAX_CREW in all. */
export const trimCrew = (c: CrewMember[]): CrewMember[] => {
  const keep = MAX_CREW - c.filter(m => m.state === 'running').length
  const done = c.filter(m => m.state !== 'running').slice(-Math.max(0, keep))
  return c.filter(m => m.state === 'running' || done.includes(m))
}

export const register: Register = (on, options) => {
  if (options.enabled === 'off') return // global switch: no hooks at all

  cfg = makeCfg(options)
  const { opt, isOn, warnAt, critAt, refreshMs, budget, hasBudget } = cfg


  on('session.start', async ($, e, next) => {
    const started = await next(e)
    try {
      const at = await now($)
      let isFresh = false
      await update($, live, l => (l.startedAt > 0 ? l : ((isFresh = true), blankLive(at))))
      await $.command.register({
        name: 'dash',
        description: 'Session dashboard: /dash toggles it; /dash overview|activity|safety|handoff|bench|settings opens a tab; /dash reset',
      })
      await refresh($, { mode: true, usage: true, git: true, esc: true, bench: true })
      if (isFresh && isOn('autoOpen')) await openPane($)
      if (refreshMs) {
        // Redraws timers, and re-reads benchmark progress only when its file changed (or a run may have gone stale).
        $.clock.every(refreshMs, () => {
          void (async () => {
            const open = (await $.ui.panes().catch(() => [])).some(p => p.id === PANE && p.isPlaced)
            if (open) await update($, view, v => ({ ...v, tick: v.tick + 1 }))
            if (!isOn('benchmarks')) return
            const st = await $.fs.stat(await benchFile($)).catch(() => null)
            const m = st?.mtimeMs ?? 0
            if (m !== lastBenchMtime || (await read($, ext)).bench.state === 'running') {
              lastBenchMtime = m
              await refresh($, { bench: true })
            }
          })().catch(() => undefined)
        })
      }
    } catch {
      // never cost the session its start
    }
    return started
  }).catch(($, e, next) => next(e)) // a failure here replays what next(e) settled to; nothing runs twice

  on('command.run', { command: 'dash' }, async ($, e) => {
    const arg = (e.args ?? '').trim().toLowerCase()
    if (arg === 'reset') {
      const at = await now($)
      await update($, live, () => blankLive(at))
      await update($, events, () => [])
      await update($, safety, () => [])
      await update($, crew, () => [])
      await update($, cache, () => ({ lastAt: 0, ttlMs: 0 }))
      return { text: 'Session dashboard counts reset.' }
    }
    const tab = TABS.find(([t, label]) => t === arg || label.toLowerCase() === arg)?.[0]
    if (tab) {
      await update($, view, v => ({ ...v, tab }))
      await refresh($, { usage: true, esc: true, bench: tab === 'bench', git: true })
      await openPane($)
      return { text: `Session dashboard: ${tab}.` }
    }
    // A pane opened unasked on a narrow terminal waits unplaced: /dash then shows it, never closes it.
    if (arg === 'open') {
      await refresh($, { usage: true, esc: true, git: true })
      await openPane($)
      return { text: 'Session dashboard opened.' }
    }
    return { text: `Session dashboard ${await togglePane($)}.` }
  })

  on('session.state', async ($, e, next) => {
    const r = await next(e)
    try {
      await setActivity($, e.status === 'busy' ? { status: 'busy' } : { status: e.status, waitingFor: e.waitingFor ?? '', doing: '', label: '' })
      if (e.status === 'idle') await refresh($, { usage: true, git: true, esc: true })
    } catch {
      // observation only
    }
    return r
  }).catch(($, e, next) => next(e)) // a failure here replays what next(e) settled to; nothing runs twice

  on('turn.step', async function* ($, e, next) {
    if (!e.agentId) await setActivity($, { status: 'busy', doing: 'thinking', label: '' }).catch(() => undefined)
    const result = yield* next(e)
    try {
      const u = result.usage
      if (u) {
        await update($, live, l => ({
          ...l,
          requests: l.requests + 1,
          inTokens: l.inTokens + (u.input_tokens || 0),
          outTokens: l.outTokens + (u.output_tokens || 0),
          cacheRead: l.cacheRead + (u.cache_read_input_tokens || 0),
          cacheWrite: l.cacheWrite + (u.cache_creation_input_tokens || 0),
        }))
        if (!e.agentId) await refresh($, { usage: true })
        // Each main-loop request that touched the cache restarts its clock; the write's lifetime says 5 min or 1 h.
        if (!e.agentId && (u.cache_read_input_tokens || u.cache_creation_input_tokens)) {
          const at = await now($)
          const ttl = u.ephemeral_1h_input_tokens ? HOUR : u.ephemeral_5m_input_tokens ? FIVE_MIN : 0
          await update($, cache, k => ({ lastAt: at, ttlMs: ttl || k.ttlMs || FIVE_MIN }))
        }
      }
    } catch {
      // observation only
    }
    return result
  })


  on('classic.UserPromptSubmit', async ($, e, next) => {
    const r = await next(e)
    try {
      const prompt = str((e as unknown as Record<string, unknown>).prompt)
      await addEvent($, 'prompt', await clean($, prompt, 160), '', r.block ? 'blocked' : 'info')
      if (r.block && isOn('safetyLog')) {
        await recordSafety($, { source: sourceOf(r.block), decision: 'block', tool: 'prompt', target: await clean($, prompt, 120), reason: await clean($, r.block, 600) })
      }
      await refresh($, { esc: true })
    } catch {
      // observation only
    }
    return r
  }).catch(($, e, next) => next(e)) // a failure here replays what next(e) settled to; nothing runs twice

  // The settings hooks (guard-bash, guard-secrets, escalate) run beneath this one: their verdict is next(e)'s
  // result. It is returned exactly as it came; this hook only reads it.
  if (isOn('safetyLog')) {
    on('classic.PreToolUse', async ($, e, next) => {
      const r = await next(e)
      try {
        const verdict = r.deny !== undefined ? 'deny' : r.ask !== undefined ? 'ask' : ''
        if (verdict) {
          const reason = (verdict === 'deny' ? r.deny : r.ask) ?? ''
          await recordSafety($, {
            source: sourceOf(reason),
            decision: verdict,
            tool: e.tool,
            target: await clean($, toolTarget(e.tool, e as unknown as Record<string, unknown>), 200), // command or path, never contents
            reason: await clean($, reason, 600),
          })
        }
      } catch {
        // observation only
      }
      return r
    }).catch(($, e, next) => next(e)) // a failure here replays what next(e) settled to; nothing runs twice
  }

  // The escalate hook beneath has written its state by the time next(e) resolves.
  on('classic.PostToolUse', async ($, e, next) => {
    const r = await next(e)
    await refresh($, { esc: true })
    return r
  }).catch(($, e, next) => next(e)) // a failure here replays what next(e) settled to; nothing runs twice
  on('classic.PostToolUseFailure', async ($, e, next) => {
    const r = await next(e)
    await refresh($, { esc: true })
    return r
  }).catch(($, e, next) => next(e)) // a failure here replays what next(e) settled to; nothing runs twice
  on('classic.Stop', async ($, e, next) => {
    const r = await next(e)
    await refresh($, { esc: true })
    return r
  }).catch(($, e, next) => next(e)) // a failure here replays what next(e) settled to; nothing runs twice

  on('tool.call', async ($, e, next) => {
    const args = e as unknown as Record<string, unknown>
    const target = toolTarget(e.tool, args)
    if (!e.agentId) await setActivity($, { status: 'busy', doing: 'tool', label: `${e.tool}${target ? ` ${clip(mask(target.replace(/\s+/g, ' ')), 60)}` : ''}` }).catch(() => undefined)
    const ran = await next(e)
    try {
      const isDenied = 'deny' in ran && ran.deny !== undefined
      const isError = isDenied || ('isError' in ran && (ran as { isError?: unknown }).isError === true)
      const path = FILE_TOOLS.includes(e.tool) ? target : ''
      await update($, live, l => ({
        ...l,
        toolCalls: l.toolCalls + 1,
        toolErrors: l.toolErrors + (isError ? 1 : 0),
        files: path && !isError ? [...l.files.filter(f => f !== path), path].slice(-MAX_FILES) : l.files,
      }))
      const shown = FILE_TOOLS.includes(e.tool) ? target : await clean($, target, 300)
      const detail = isDenied ? await clean($, String((ran as { deny: string }).deny), 400) : ''
      await addEvent($, classify(e.tool, str(args.command)), `${e.tool}${e.agentId ? ` (agent ${e.agentId.slice(-4)})` : ''}`, [shown, detail].filter(Boolean).join('\n'), isDenied ? 'blocked' : isError ? 'error' : 'ok')
      if (!e.agentId) await setActivity($, { doing: 'thinking', label: '' })
      if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash'].includes(e.tool)) await refresh($, { git: true })
    } catch {
      // Bookkeeping only: it never costs the tool its result.
    }
    return ran
  }).catch(($, e, next) => next(e)) // a failure here replays what next(e) settled to; nothing runs twice

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    try {
      if (started.deny === undefined && started.agentId) {
        await update($, live, l => ({ ...l, agentsRunning: l.agentsRunning + 1, agentsTotal: l.agentsTotal + 1 }))
        await addEvent($, 'agent', `Agent ${e.subagentType} started`, await clean($, e.description, 200), 'running')
        const member: CrewMember = { id: started.agentId, type: e.subagentType || 'agent', desc: await clean($, e.description, 60), at: await now($), state: 'running' }
        await update($, crew, c => trimCrew([...c, member]))
      }
    } catch {
      // observation only
    }
    return started
  }).catch(($, e, next) => next(e)) // a failure here replays what next(e) settled to; nothing runs twice

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    try {
      if (e.agentId) {
        await update($, live, l => ({ ...l, agentsRunning: Math.max(0, l.agentsRunning - 1) }))
        const ok = !e.isAborted && e.reason === 'answer'
        const state = e.isAborted ? 'stopped' : ok ? 'done' : 'failed'
        await update($, crew, c => c.map(m => (m.id === e.agentId && m.state === 'running' ? { ...m, state } : m)))
        await addEvent($, 'agent', `Agent …${e.agentId.slice(-4)} ${e.isAborted ? 'stopped' : ok ? 'finished' : 'failed'}`, duration(e.durationMs), ok ? 'ok' : 'error')
      } else {
        await refresh($, { usage: true, git: true, esc: true })
      }
    } catch {
      // observation only
    }
    return done
  }).catch(($, e, next) => next(e)) // a failure here replays what next(e) settled to; nothing runs twice

  // ---- Drawing ----------------------------------------------------------------


  // The band: one row above the prompt, the same facts as the status line.
  if (isOn('band')) {
    on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
      const x = await read($, ext)
      if (e.props.hasSurvey || x.mode.detail === NOT_READ) return next(e) // nothing until the first read: no flash of "UNKNOWN"
      const { Box, Button, Text } = $.ui.resolve(e)
      const l = await read($, live)
      const parts = summary(x, l)
      const isArmed = x.escalation.state === 'armed' || x.escalation.state === 'resolved'
      return (
        <Box flexDirection="row" gap={1}>
          <Box flexGrow={1} flexShrink={1}>
            <Text wrap="truncate-end">
              {parts.map((p, i) => (
                <Text color={p.color} dimColor={p.dim} weight={i === 0 ? 'bold' : undefined}>
                  {i ? ' · ' : ''}
                  {p.text}
                </Text>
              ))}
            </Text>
          </Box>
          {isArmed ? <Button key="copy-handoff" label="Copy handoff cmd" onPress={press => copyCmd($, press.surface)} /> : null}
          <Button key="toggle-dash" label="Dashboard" onPress={() => togglePane($).then(() => undefined)} />
        </Box>
      )
    })
  }

  // Desktop right-click menu: one row that shows or hides the pane, wherever the click was.
  on('ui.render', { component: 'ContextMenu' }, async ($, e) => {
    const { Button, Text } = $.ui.resolve(e)
    const isShown = await isPaneShown($)
    return (
      <Button key="toggle-dash" onPress={() => togglePane($).then(() => undefined)}>
        {isShown ? 'Hide session dashboard' : 'Show session dashboard'} <Text dimColor>/dash</Text>
      </Button>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const els = $.ui.resolve(e)
    const { Box, Button, Text } = els
    const x = await read($, ext)
    const l = await read($, live)
    const v = await read($, view)
    const s = await read($, safety)
    const c = await read($, crew)
    const k = await read($, cache)
    const t = await now($)
    const cols = Math.max(24, e.props.bodyColumns ?? 48)
    // Long tab labels only when the whole row fits ("n: Label" + 2 spaces each), else short ones, never a wrapped row.
    const isShortTabs = TABS.reduce((n, [, label]) => n + label.length + 5, 0) > cols

    // A section that throws draws "Unavailable" alone; the rest of the pane still draws.
    const guard = (name: string, draw: () => RenderChildren): RenderChildren => {
      try {
        return draw()
      } catch {
        return <Text color="warning">{name}: Unavailable (this section failed to draw)</Text>
      }
    }
    const heading = (text: string, right = '', color?: string) => (
      <Box flexDirection="row" justifyContent="space-between" gap={1}>
        <Text weight="bold"><Text color="claude">▍</Text>{text}</Text>
        {right ? <Text color={color} dimColor={!color} weight={color ? 'bold' : undefined}>{right}</Text> : null}
      </Box>
    )
    const kv = (label: string, value: string, color?: string, dim = false) => (
      <Box flexDirection="row" justifyContent="space-between" gap={1}>
        <Text dimColor>{label}</Text>
        <Text color={color} dimColor={dim} wrap="truncate-end">{value}</Text>
      </Box>
    )
    // Overview sections sit in rounded cards; a section with nothing to say draws no empty box.
    const CARD_INSET = 4 // border and padding, both sides
    const boxed = (name: string, draw: () => RenderChildren): RenderChildren => {
      const body = guard(name, draw)
      return body == null ? null : <Box flexDirection="column" borderStyle="round" borderColor="subtle" paddingX={1}>{body}</Box>
    }
    const copyButton = <Button key="copy-cmd" label={`Copy ${HANDOFF_CMD}`} variant="primary" onPress={press => copyCmd($, press.surface)} />

    // --- header: which mode, which model, what it is doing ---
    const modeColor = x.mode.kind === 'LOCAL' ? 'success' : x.mode.kind === 'CLOUD' ? 'claude' : 'warning'
    const a = l.activity
    const [actMark, actColor, actText] =
      a.status === 'waiting' ? ['◆', 'permission', `Waiting for you: ${a.waitingFor || 'input'}`]
      : a.status === 'busy' ? (a.doing === 'tool' ? ['●', 'suggestion', `Running ${a.label}`] : ['●', 'claude', 'Thinking'])
      : ['○', 'subtle', 'Idle']
    const header = () => (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between" gap={1}>
          <Text wrap="truncate-end">
            <Text color={modeColor} weight="bold" inverse>{` ${x.mode.kind} `}</Text>
            <Text weight="bold"> {x.model ? shortModel(x.model) : 'model Unavailable'}</Text>
          </Text>
          <Text dimColor tabular>{duration(t - l.startedAt)}</Text>
        </Box>
        <Text dimColor wrap="truncate-end">{x.mode.detail}</Text>
        <Box flexDirection="row" justifyContent="space-between" gap={1}>
          <Text wrap="truncate-end">
            <Text color={actColor}>{actMark}</Text> {actText}
          </Text>
          <Text dimColor tabular>{a.status === 'idle' ? '' : duration(t - a.since)}</Text>
        </Box>
      </Box>
    )

    const tabs = (
      <Box flexDirection="row" flexWrap="wrap" columnGap={isShortTabs ? 1 : 2}>
        {TABS.map(([id, label, short], i) => (
          <Button key={`tab-${id}`} plain hotkey={String(i + 1)} label={isShortTabs ? short : label} onPress={() => update($, view, w => ({ ...w, tab: id, expanded: 0 })).then(() => undefined)}>
            {v.tab === id ? <Text color="claude" weight="bold" underline>{isShortTabs ? short : label}</Text> : <Text dimColor>{isShortTabs ? short : label}</Text>}
          </Button>
        ))}
      </Box>
    )

    // --- sections, each drawn from one source ---
    const contextCard = () => {
      const c = x.context
      if (!c || c.percent == null) {
        return (
          <Box flexDirection="column">
            {heading('Context window', 'Unavailable')}
            <Text dimColor>The engine reports it after the first reply.</Text>
          </Box>
        )
      }
      const pct = c.percent
      const color = pct >= critAt ? 'error' : pct >= warnAt ? 'warning' : 'success'
      return (
        <Box flexDirection="column">
          {heading('Context window', `${pct}%`, color)}
          <Text color={color}>{bar(pct, Math.min(cols - 2 - CARD_INSET, 60))}</Text>
          <Text dimColor wrap="truncate-end">
            {c.tokens == null ? `window ${count(c.window)}` : `${count(c.tokens)} of ${count(c.window)} · ${count(Math.max(0, c.window - c.tokens))} left`}
          </Text>
          {pct >= critAt ? <Text color="error">Nearly full: /compact at a break, or /clear for a new task.</Text> : null}
        </Box>
      )
    }

    const cacheCard = () => {
      if (x.mode.kind === 'LOCAL') return null // a local model keeps no prompt cache
      const { state, leftMs } = cacheState(k, t)
      if (state === 'none') return null
      const ttl = k.ttlMs >= HOUR ? '1 h' : '5 min'
      const color = state === 'warm' ? 'success' : state === 'cooling' ? 'warning' : 'error'
      const right = state === 'cold' ? `COLD · ${duration(-leftMs)} ago` : `${state === 'cooling' ? 'COOLING · ' : ''}${duration(leftMs)} left`
      return (
        <Box flexDirection="column">
          {heading(`Prompt cache (${ttl})`, right, color)}
          <Text color={color}>{bar(Math.max(0, Math.round((leftMs / k.ttlMs) * 100)), Math.min(cols - 2 - CARD_INSET, 60))}</Text>
          {state === 'cold'
            ? <Text dimColor wrap="wrap">Expired: the next message re-writes the whole context (slower, costs more).</Text>
            : state === 'cooling' ? <Text dimColor wrap="wrap">Send the next message soon to keep it warm.</Text> : null}
        </Box>
      )
    }

    const escCard = () => {
      const sx = x.escalation
      const [label, color] =
        sx.state === 'armed' ? ['ARMED', 'error']
        : sx.state === 'resolved' ? [sx.resolved === 'fallback' ? 'Handoff written (fallback)' : 'Handoff written', 'warning']
        : sx.state === 'idle' ? ['Not armed', 'success']
        : sx.state === 'off' ? ['Off', undefined]
        : ['Unavailable', 'warning']
      return (
        <Box flexDirection="column">
          {heading('Escalation', label, color)}
          {sx.reason ? <Text wrap="wrap">{sx.reason}</Text> : <Text dimColor wrap="truncate-end">{sx.note || `${sx.toolCalls} tool calls · failure streak ${sx.streak}`}</Text>}
          {sx.state === 'armed' || sx.state === 'resolved' ? copyButton : null}
        </Box>
      )
    }

    const step = (isDone: boolean | null, label: string) => (
      <Text color={isDone ? 'success' : isDone === false ? 'error' : undefined} dimColor={isDone == null}>
        {isDone ? '✓' : isDone === false ? '✗' : '·'} {label}
      </Text>
    )
    const pipeline = () => {
      const ho = x.handoff
      if (ho.state !== 'present') return <Text dimColor>{ho.note}</Text>
      return (
        <Box flexDirection="column">
          {step(true, 'Generated')}
          {step(ho.validated === 'yes' ? true : ho.validated === 'no' ? false : null, ho.validated === 'unknown' ? 'Not validated by hook' : ho.isFallback ? 'Validated (fallback)' : ho.validated === 'no' ? 'Failed validation' : 'Validated')}
          {step(ho.sentAt > 0 ? true : null, ho.sentAt > 0 ? 'Sent to cloud' : 'Not sent')}
        </Box>
      )
    }

    // One row on Overview (the Handoff tab has the steps), so cost stays on screen in a short pane.
    const handoffRow = () => {
      const ho = x.handoff
      if (ho.state !== 'present') return kv('Handoff', ho.note, undefined, true)
      const checked = ho.validated === 'unknown' ? 'not validated' : ho.isFallback ? 'fallback' : ho.validated === 'no' ? 'failed validation' : 'validated'
      return kv('Handoff', `generated · ${checked} · ${ho.sentAt > 0 ? 'sent' : 'not sent'}`, ho.validated === 'no' && !ho.isFallback ? 'error' : ho.validated === 'yes' ? 'success' : 'warning')
    }

    const gitRow = () => {
      const g = x.git
      if (g.state !== 'ok') return kv('Git', g.note || 'Unavailable', undefined, true)
      return kv('Git', `⎇ ${g.branch || 'Unavailable'} · ${g.changes ? `${g.changes} changed` : 'clean'}${g.unpublished ? ` · ${g.unpublished} unpushed` : ''}`, g.changes ? 'warning' : 'success')
    }

    const safetyRow = () => {
      if (!isOn('safetyLog')) return kv('Safety', 'Off (safetyLog option)', undefined, true)
      const last = s.at(-1)
      if (!last) return kv('Safety', 'Nothing blocked', 'success')
      const blocked = s.filter(en => en.decision !== 'ask').length
      return kv('Safety', `${[blocked && `${blocked} blocked`, s.length - blocked && `${s.length - blocked} asked`].filter(Boolean).join(' · ')} · last: ${last.source}`, blocked ? 'error' : 'warning')
    }

    const benchRow = () => {
      const b = x.bench
      if (b.state !== 'running' && b.state !== 'stale') return null
      const total = b.models.length * b.tasks.length
      return kv('Benchmark', `${b.state === 'stale' ? 'STALE · ' : ''}${b.model} · ${b.task} (${Math.min(total, b.results.length + 1)}/${total || '?'})`, b.state === 'stale' ? 'warning' : 'suggestion')
    }

    const sessionCard = () => {
      const prompt = l.inTokens + l.cacheRead + l.cacheWrite
      return (
        <Box flexDirection="column">
          {heading('Session')}
          {kv('Requests · tool calls', `${l.requests} · ${l.toolCalls}${l.toolErrors ? ` (${l.toolErrors} failed)` : ''}`)}
          {kv('Files edited', String(l.files.length))}
          {l.agentsTotal ? kv('Agents', `${l.agentsTotal}${l.agentsRunning ? ` (${l.agentsRunning} running)` : ''}`) : null}
          {kv('Tokens, cumulative', `in ${count(prompt)} · out ${count(l.outTokens)}`)}
          {prompt > 0 ? kv('Cache hit', `${Math.round((l.cacheRead / prompt) * 100)}%`) : null}
          {x.mode.kind === 'LOCAL'
            ? kv('Cost', 'n/a (local model)', undefined, true)
            : !x.cost || x.cost.hasUnknownPrice || x.mode.kind !== 'CLOUD'
              ? kv('Cost', 'Unavailable', undefined, true)
              : kv('Cost (estimate)', money(x.cost.usd), 'claude')}
        </Box>
      )
    }

    // Crew: an animated Claude for the main loop and one for each subagent. Surfaces with no Client get the still pose.
    const critter = (key: string, mood: Mood, name: string, note: string) =>
      'Client' in els ? (
        <els.Client key={`crew-${key}`} module="./critter.tsx" props={{ mood, name, note }} />
      ) : (
        <Box flexDirection="column" width={11}>
          {frame(mood, 0).map((row, i) => <Text color="claude" dimColor={i > 0 && (mood === 'idle' || mood === 'done')}>{row}</Text>)}
          <Text weight="bold" wrap="truncate-end">{name}</Text>
          <Text dimColor wrap="truncate-end">{note}</Text>
        </Box>
      )
    const crewCard = () => {
      const mainMood: Mood = a.status === 'waiting' ? 'wait' : a.status === 'busy' ? (a.doing === 'tool' ? 'work' : 'think') : 'idle'
      const agentMood = (m: CrewMember): Mood => (m.state === 'running' ? 'work' : m.state === 'done' ? 'done' : m.state === 'failed' ? 'fail' : 'idle')
      const running = c.filter(m => m.state === 'running').length
      return (
        <Box flexDirection="column">
          {heading('Crew', running ? `${running} agent${running > 1 ? 's' : ''} working` : '', running ? 'claude' : undefined)}
          <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
            {critter('main', mainMood, 'Claude', a.status === 'busy' && a.doing === 'tool' ? a.label.split(' ')[0] ?? '' : actText.split(':')[0] ?? '')}
            {c.map(m => critter(m.id, agentMood(m), m.type, m.state === 'running' ? duration(t - m.at) : m.state))}
          </Box>
        </Box>
      )
    }

    const overview = () => (
      <Box flexDirection="column" gap={1}>
        {boxed('Crew', crewCard)}
        {boxed('Context', contextCard)}
        {boxed('Cache', cacheCard)}
        {boxed('Escalation', escCard)}
        {boxed('Status', () => (
          <Box flexDirection="column">
            {guard('Handoff', handoffRow)}
            {guard('Git', gitRow)}
            {guard('Safety', safetyRow)}
            {guard('Benchmark', benchRow)}
          </Box>
        ))}
        {boxed('Session', sessionCard)}
      </Box>
    )

    const MARK: Record<EventStatus, [string, string | undefined]> = {
      ok: ['✓', 'success'], error: ['✗', 'error'], blocked: ['■', 'error'], ask: ['?', 'warning'], info: ['›', undefined], running: ['●', 'suggestion'],
    }
    const activityTab = async () => {
      const all = await read($, events)
      const isQuiet = (ev: Event) => ev.kind === 'tool' && ev.status === 'ok' && QUIET_TOOLS.some(q => ev.title.startsWith(q))
      const shown = (v.keyOnly ? all.filter(ev => !isQuiet(ev)) : all).slice(-40).reverse()
      return (
        <Box flexDirection="column">
          <Box flexDirection="row" justifyContent="space-between" gap={1}>
            <Text weight="bold">Timeline · {all.length}</Text>
            <Button key="filter" plain label={v.keyOnly ? 'Key events ▾' : 'All events ▾'} onPress={() => update($, view, w => ({ ...w, keyOnly: !w.keyOnly })).then(() => undefined)} />
          </Box>
          {shown.length === 0 ? <Text dimColor>Nothing yet.</Text> : null}
          {shown.map(ev => {
            const [mark, color] = MARK[ev.status]
            const isOpen = v.expanded === ev.id
            const first = ev.detail.split('\n')[0]
            return (
              <Box key={`ev-${ev.id}`} flexDirection="column">
                <Button key={`evb-${ev.id}`} plain label={ev.title} onPress={() => update($, view, w => ({ ...w, expanded: w.expanded === ev.id ? 0 : ev.id })).then(() => undefined)}>
                  <Text wrap="truncate-end">
                    <Text dimColor tabular>{stamp(ev.at, l.startedAt)} </Text>
                    <Text color={color}>{mark}</Text> <Text dimColor>{ev.kind.padEnd(10)}</Text>
                    {ev.title}
                    {!isOpen && first ? <Text dimColor> {shortPath(first, x.root)}</Text> : null}
                  </Text>
                </Button>
                {isOpen && ev.detail ? (
                  <Box paddingLeft={2} flexDirection="column">
                    {ev.detail.split('\n').map(line => <Text dimColor wrap="wrap">{shortPath(line, x.root)}</Text>)}
                  </Box>
                ) : null}
              </Box>
            )
          })}
        </Box>
      )
    }

    const safetyTab = () => {
      if (!isOn('safetyLog')) return <Text dimColor>The safety log is off (safetyLog option).</Text>
      const bySource: Record<string, number> = {}
      for (const en of s) bySource[en.source] = (bySource[en.source] ?? 0) + 1
      return (
        <Box flexDirection="column" gap={1}>
          <Box flexDirection="column">
            {heading('Safety hooks', s.length ? `${s.length} events` : 'Nothing blocked', s.length ? 'warning' : 'success')}
            <Text dimColor wrap="wrap">
              {Object.entries(bySource).map(([k, n]) => `${k} ×${n}`).join('  ') || 'guard-bash, guard-secrets and escalate have not refused or asked about anything.'}
            </Text>
          </Box>
          {s.slice(-25).reverse().map(en => (
            <Box key={`sf-${en.id}`} flexDirection="column">
              <Text wrap="truncate-end">
                <Text dimColor tabular>{stamp(en.at, l.startedAt)} </Text>
                <Text color={en.decision === 'ask' ? 'warning' : 'error'} weight="bold">{en.decision === 'ask' ? 'ASK' : 'BLOCK'}</Text>
                <Text> {en.source}</Text>
                <Text dimColor> · {en.tool}</Text>
              </Text>
              {en.target ? <Text wrap="truncate-end">  {shortPath(en.target, x.root)}</Text> : null}
              <Text dimColor wrap="wrap" maxLines={3}>  {en.reason}</Text>
            </Box>
          ))}
        </Box>
      )
    }

    const handoffTab = () => {
      const ho = x.handoff
      const sx = x.escalation
      return (
        <Box flexDirection="column" gap={1}>
          {guard('Escalation', escCard)}
          {sx.state !== 'off' && sx.state !== 'unavailable' && sx.state !== 'corrupt' ? (
            <Box flexDirection="column">
              {kv('Tool calls · failure streak', `${sx.toolCalls} · ${sx.streak}`)}
              {kv('Handoffs rejected at Stop', String(sx.stopBlocks))}
            </Box>
          ) : null}
          <Box flexDirection="column">
            {heading('Handoff file', ho.state === 'present' ? `${duration(t - ho.mtimeMs)} ago` : '')}
            {ho.path ? <Text dimColor wrap="truncate-start">{shortPath(ho.path, x.root)}</Text> : null}
            {guard('Pipeline', pipeline)}
          </Box>
          {ho.state === 'present' ? (
            <Box flexDirection="column">
              <Text weight="bold">Required sections</Text>
              <Box flexDirection="row" flexWrap="wrap" gap={2}>
                {ho.sections.map(([name, ok]) => <Text color={ok ? 'success' : 'error'}>{ok ? '✓' : '✗'} {name}</Text>)}
              </Box>
            </Box>
          ) : null}
          {sx.problems.length && ho.validated === 'no' ? (
            <Box flexDirection="column">
              <Text weight="bold" color="error">Problems the hook found</Text>
              {sx.problems.slice(0, 8).map(p => <Text wrap="wrap">• {p}</Text>)}
            </Box>
          ) : null}
          {ho.open.length ? (
            <Box flexDirection="column">
              <Text weight="bold">Unresolved · {ho.open.length}</Text>
              {ho.open.map(o => <Text wrap="wrap">• {o}</Text>)}
            </Box>
          ) : null}
          {ho.files.length ? (
            <Box flexDirection="column">
              <Text weight="bold">Files · {ho.files.length}</Text>
              {ho.files.map(f => <Text wrap="truncate-start">{f}</Text>)}
            </Box>
          ) : null}
          {ho.state === 'present' ? copyButton : null}
        </Box>
      )
    }

    const benchTab = () => {
      const b = x.bench
      if (b.state === 'none' || b.state === 'off' || b.state === 'unavailable') {
        return (
          <Box flexDirection="column">
            {heading('Benchmark', b.state === 'unavailable' ? 'Unavailable' : b.state === 'off' ? 'Off' : 'None')}
            <Text dimColor wrap="wrap">{b.note || 'Unavailable'}</Text>
          </Box>
        )
      }
      const total = b.models.length * b.tasks.length
      const done = b.results.length
      const by = (o: string) => b.results.filter(r => r.outcome === o).length
      const color = b.state === 'running' ? 'suggestion' : b.state === 'done' ? 'success' : 'warning'
      return (
        <Box flexDirection="column" gap={1}>
          <Box flexDirection="column">
            {heading('Benchmark', b.state.toUpperCase(), color)}
            {b.state === 'running' || b.state === 'stale' ? kv('Now', `${b.model} · ${b.task}`) : null}
            {total ? <Text color={color}>{bar((done / total) * 100, Math.min(cols - 12, 40))} {done}/{total}</Text> : null}
            {kv('Elapsed', duration((b.state === 'running' ? t : b.updated) - b.started))}
            {b.state === 'stale' ? <Text color="warning" wrap="wrap">No progress for longer than a task's timeout: the run probably died.</Text> : null}
            {kv('Pass · fail · timeout', `${by('pass')} · ${done - by('pass') - by('timeout')} · ${by('timeout')}`)}
          </Box>
          {b.results.length ? (
            <Box flexDirection="column">
              <Text weight="bold">Results</Text>
              {b.results.slice(-20).map(r => (
                <Box flexDirection="row" justifyContent="space-between" gap={1}>
                  <Text wrap="truncate-end">
                    <Text color={r.outcome === 'pass' ? 'success' : r.outcome === 'timeout' ? 'warning' : 'error'}>{r.outcome === 'pass' ? '✓' : '✗'}</Text> {r.task} <Text dimColor>{shortModel(r.model)}</Text>
                  </Text>
                  <Text dimColor tabular>{r.outcome === 'pass' ? '' : `${r.outcome} `}{r.secs}s</Text>
                </Box>
              ))}
            </Box>
          ) : null}
          {b.history.length ? (
            <Box flexDirection="column">
              <Text weight="bold">Earlier runs</Text>
              {b.history.slice().reverse().map(run => (
                <Text dimColor wrap="truncate-end">{run.run.slice(0, 15)}  {run.models.map(([m, p, n]) => `${shortModel(m)} ${p}/${n}`).join(' · ')}</Text>
              ))}
            </Box>
          ) : null}
        </Box>
      )
    }

    const settingsTab = () => {
      const rows: [string, string][] = [
        ['Dashboard · enabled', 'on'],
        ['Mode band · band', opt('band', 'on')],
        ['Status line · statusLine', opt('statusLine', 'off')],
        ['Safety log · safetyLog', opt('safetyLog', 'on')],
        ['Benchmarks · benchmarks', opt('benchmarks', 'on')],
        ['Open at start · autoOpen', opt('autoOpen', 'on')],
        ['Context warn / critical', `${warnAt}% / ${critAt}%`],
        ['Refresh', refreshMs ? `every ${refreshMs / 1000}s` : 'on events only'],
        ['Cost alert · budget', hasBudget ? `$${budget}` : 'none'],
      ]
      return (
        <Box flexDirection="column" gap={1}>
          <Box flexDirection="column">
            {heading('Settings', 'read-only here')}
            {rows.map(([k, val]) => kv(k, val, val === 'off' || val === 'none' ? undefined : 'success', val === 'off' || val === 'none'))}
          </Box>
          <Box flexDirection="column">
            <Text weight="bold">Change a setting</Text>
            <Text dimColor wrap="wrap">/plugin → session-dashboard → Configure (or pluginConfigs in settings.json). Each feature turns off on its own; a change reloads the mod.</Text>
          </Box>
          <Box flexDirection="column">
            <Text weight="bold">Emergency off</Text>
            <Text dimColor wrap="wrap">enabled = off registers no hooks at all. Or: claude plugin disable session-dashboard@claude-setup</Text>
          </Box>
          <Button key="reset" label="Reset counts" onPress={async () => {
            const at = await now($)
            await update($, live, () => blankLive(at))
            await update($, events, () => [])
            await update($, safety, () => [])
            await update($, crew, () => [])
            await update($, cache, () => ({ lastAt: 0, ttlMs: 0 }))
          }} />
        </Box>
      )
    }

    const body =
      v.tab === 'activity' ? await activityTab().catch(() => <Text color="warning">Activity: Unavailable</Text>)
      : v.tab === 'safety' ? guard('Safety', safetyTab)
      : v.tab === 'handoff' ? guard('Handoff', handoffTab)
      : v.tab === 'bench' ? guard('Benchmarks', benchTab)
      : v.tab === 'settings' ? guard('Settings', settingsTab)
      : overview()

    return (
      <Box flexDirection="column" gap={1} paddingX={1}>
        {guard('Header', header)}
        {tabs}
        {body}
      </Box>
    )
  })
}
