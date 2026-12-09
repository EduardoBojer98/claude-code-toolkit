import { expect, test } from 'claude-code/testing'
import { cacheState, trimCrew } from './register'
import { frame } from './critter'

// Nothing sits beneath the plugin in a test: each `on` here stands for the engine and the disk.
type World = {
  env?: Record<string, string>
  files?: Record<string, string>
  mtimes?: Record<string, number>
  model?: string
  usage?: unknown | 'fail'
  git?: { branch: string | null; changes: number; unpublished?: number } | null | 'fail'
  now?: number
  fsFails?: boolean
  toasts?: string[]
  statuses?: (string | undefined)[]
  copies?: string[]
  opened?: number[]
  toolResult?: unknown
  toolSeen?: unknown[]
  panes?: unknown[]
}

const SID = 'sess-1'
const CFG = '/home/u/.claude-local'
const ESC = `${CFG}/escalate/${SID}.json`
const HANDOFF = '/repo/.handoff/HANDOFF.md'
const SENT = '/repo/.handoff/sent.json'
const BENCH = '/home/u/.local/state/claude-setup/bench.json'
const LOCAL_ENV = { CLAUDE_LOCAL_ACTIVE: '1', ANTHROPIC_BASE_URL: 'http://127.0.0.1:11434', CLAUDE_CONFIG_DIR: CFG, HOME: '/home/u' }
const CLOUD_ENV = { HOME: '/home/u' }
const usage = (percent: number | null, tokens: number | null, window = 65536, cost?: { usd: number; hasUnknownPrice?: true }) => ({
  startedAt: 0, rateLimits: [],
  context: { window, ...(tokens == null ? {} : { tokens }), ...(percent == null ? {} : { percent }) },
  ...(cost ? { cost } : {}),
})
const GOOD_HANDOFF = '# Handoff\n## Task\nAdd a Stripe webhook handler for refunds\n## Context\n- Astro site\n## Files\n- `src/pay.ts`\n## Done\n- read code\n## Open\n- signature check unsolved\n- refund idempotency\n'

function world(on: any, w: World = {}) {
  const files = w.files ?? {}
  const dirs = new Set(Object.keys(files).map(p => p.replace(/\/[^/]*$/, '')))
  on('command.register', () => ({ value: { command: 'dash' } }))
  on('ui.open', () => (w.opened?.push(1), { value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: w.panes ?? [] }))
  on('ui.toast', (_: unknown, e: { text: string }) => (w.toasts?.push(e.text), { value: undefined }))
  on('ui.status', (_: unknown, e: { text?: string }) => (w.statuses?.push(e.text), { value: undefined }))
  on('ui.copy', (_: unknown, e: { text: string }) => (w.copies?.push(e.text), { value: { isCopied: true } }))
  on('clock.now', () => ({ value: w.now ?? 1_000_000 }))
  on('clock.every', () => ({ value: undefined }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.state', (_: unknown, e: { status: string }) => ({ status: e.status }))
  on('env.get', (_: unknown, e: { name: string }) => ({ value: (w.env ?? (LOCAL_ENV as Record<string, string>))[e.name] }))
  on('session.id', () => ({ value: SID }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('session.model', () => ({ value: w.model ?? 'gemma4:e4b-ctx65536' }))
  on('session.usage', () => {
    if (w.usage === 'fail') throw new Error('no usage')
    return { value: w.usage ?? usage(null, null) }
  })
  on('session.redact', (_: unknown, e: { text: string }) => ({ value: e.text.replace(/sk-ant-[A-Za-z0-9_-]+/g, '[REDACTED]') }))
  const fsGuard = () => {
    if (w.fsFails) throw new Error('EIO')
  }
  on('fs.exists', (_: unknown, e: { path: string }) => (fsGuard(), { value: e.path in files || dirs.has(e.path) }))
  on('fs.stat', (_: unknown, e: { path: string }) => {
    fsGuard()
    if (!(e.path in files)) throw new Error('ENOENT')
    return { value: { kind: 'file', size: files[e.path]!.length, mtimeMs: w.mtimes?.[e.path] ?? 500_000, isLink: false } }
  })
  on('fs.read', (_: unknown, e: { path: string }) => (fsGuard(), { value: files[e.path] }))
  on('fs.list', (_: unknown, e: { path: string }) => ({
    value: Object.keys(files).filter(p => p.replace(/\/[^/]*$/, '') === e.path).map(p => ({ name: p.slice(e.path.length + 1), kind: 'file' })),
  }))
  on('vcs.detect', () => {
    if (w.git === 'fail') throw new Error('git broke')
    const g = w.git === undefined ? { branch: 'main', changes: 0 } : w.git
    return g ? { vcs: 'git', root: '/repo', mainRoot: '/repo', revision: 'abc1234def', branch: g.branch, defaultBranch: 'main', remote: null } : null
  })
  on('vcs.status', () => {
    const g = w.git && w.git !== 'fail' ? w.git : { changes: 0, unpublished: 0 }
    return { changes: Array.from({ length: g.changes }, (_, i) => ({ path: `f${i}`, state: 'modified' })), unpublished: g.unpublished ?? 0 }
  })
  on('tool.call', (_: unknown, e: unknown) => (w.toolSeen?.push(e), (w.toolResult ?? { result: {} }) as never))
}

const PANE = (surface: 'terminal' | 'desktop', bodyColumns = 64) =>
  ({
    plugin: 'session-dashboard', component: 'Pane', requestId: 'session-dashboard', surface,
    props: { title: 'Session', isFocused: false, bodyColumns, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
  }) as const
const BAND = (surface: 'terminal' | 'desktop') =>
  ({ plugin: 'session-dashboard', component: 'AbovePrompt', surface, props: { bodyColumns: 100, hasSurvey: false } }) as never

const start = ($: any, surface: 'terminal' | 'desktop' = 'desktop') => $.session.start({ cwd: '/repo', surface, isInteractive: true })
const texts = async (ui: any): Promise<string> => (await ui.findAll({ type: 'Text' })).map((t: { text: string }) => t.text).join('\n')
const openTab = (ui: any, key: string) => ui.press({ key: `tab-${key}` })

// ---- mode, model, context, cost ------------------------------------------------

test('LOCAL comes from the launcher flag: badge, model, context, no price', async ($, on) => {
  world(on, { usage: usage(42, 27_500, 65_536, { usd: 3.21, hasUnknownPrice: true }) })
  await start($)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount(PANE(surface))
    const all = await texts(ui)
    expect(all).toContain(' LOCAL ')
    expect(all).toContain('gemma4:e4b-ctx65536')
    expect(all).toContain('42%')
    expect(all).toContain('28k of 66k · 38k left')
    expect(all).toContain('n/a (local model)')
    expect(all).not.toContain('$3.21') // an engine estimate for an unpriced local model is never shown
    await ui.unmount()
  }
})

test('a local-looking model name without the flag is never called LOCAL', async ($, on) => {
  world(on, { env: CLOUD_ENV, model: 'qwen3.5-4b-ctx65536' })
  await start($)
  const ui = await $.ui.mount(PANE('desktop'))
  const all = await texts(ui)
  expect(all).toContain(' CLOUD ')
  expect(all).not.toContain(' LOCAL ')
  await ui.unmount()
})

test('a custom base URL without the flag is UNKNOWN, not cloud', async ($, on) => {
  world(on, { env: { HOME: '/home/u', ANTHROPIC_BASE_URL: 'https://gw.example.com/v1' } })
  await start($)
  const ui = await $.ui.mount(PANE('desktop'))
  const all = await texts(ui)
  expect(all).toContain(' UNKNOWN ')
  expect(all).toContain('custom backend gw.example.com')
  expect(all).toContain('Unavailable') // cost
  await ui.unmount()
})

test('CLOUD shows the engine cost estimate', async ($, on) => {
  world(on, { env: CLOUD_ENV, model: 'claude-opus-5-5', usage: usage(12, 120_000, 1_000_000, { usd: 1.5 }) })
  await start($)
  const ui = await $.ui.mount(PANE('desktop'))
  expect(await ui.find({ type: 'Text', text: '$1.50' })).toBeTruthy()
  await ui.unmount()
})

test('CLOUD with an unknown model price shows Unavailable, not a guess', async ($, on) => {
  world(on, { env: CLOUD_ENV, model: 'claude-new-x', usage: usage(12, 120_000, 1_000_000, { usd: 1.5, hasUnknownPrice: true }) })
  await start($)
  const ui = await $.ui.mount(PANE('desktop'))
  const all = await texts(ui)
  expect(all).not.toContain('$1.50')
  expect(all).toContain('Unavailable')
  await ui.unmount()
})

test('no usage from the engine: context and model say Unavailable, nothing invented', async ($, on) => {
  world(on, { usage: 'fail', model: '' })
  await start($)
  const ui = await $.ui.mount(PANE('terminal'))
  const all = await texts(ui)
  expect(all).toContain('The engine reports it after the first reply.')
  expect(all).toContain('model Unavailable')
  await ui.unmount()
})

for (const [pct, color] of [[40, 'success'], [60, 'warning'], [85, 'error']] as const) {
  test(`context ${pct}% is ${color} (thresholds 60/85)`, async ($, on) => {
    world(on, { usage: usage(pct, pct * 655, 65_536) })
    await start($)
    const ui = await $.ui.mount(PANE('desktop'))
    expect((await ui.find({ type: 'Text', text: `${pct}%` }))?.props.color).toBe(color)
    expect(!!(await ui.find({ type: 'Text', text: /Nearly full/ }))).toBe(pct >= 85)
    await ui.unmount()
  })
}

test('custom thresholds move the colours', { options: { contextWarn: '50', contextCritical: '80' } }, async ($, on) => {
  world(on, { usage: usage(80, 52_000, 65_536) })
  await start($)
  const ui = await $.ui.mount(PANE('desktop'))
  expect((await ui.find({ type: 'Text', text: '80%' }))?.props.color).toBe('error')
  await ui.unmount()
})

test('cumulative tokens are kept apart from the live context window', async ($, on) => {
  world(on, { usage: usage(10, 6_500) })
  on('turn.step', async function* (_: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: { model: 'x', input_tokens: 1_000, output_tokens: 2_000, cache_read_input_tokens: 9_000, cache_creation_input_tokens: 0 } } as never
  })
  await start($)
  for (let i = 0; i < 2; i++) for await (const _ of ($.turn.step as any)({ turnId: 't', index: i, model: 'x', messageCount: 1 })) void _
  const ui = await $.ui.mount(PANE('desktop'))
  const all = await texts(ui)
  expect(all).toContain('in 20k · out 4.0k') // two requests summed
  expect(all).toContain('90%') // cache hit: 18k of 20k prompt tokens
  expect(all).toContain('6.5k of 66k') // the window, not the sum
  await ui.unmount()
})

// ---- escalation and handoff -------------------------------------------------

test('escalation armed: ARMED with the hook reason, a toast, and a copy button for the cloud command', async ($, on) => {
  const w: World = { toasts: [], copies: [], files: { [ESC]: JSON.stringify({ required: '`node test.js` failed 3 times', tools: 14, streak: 3 }) } }
  world(on, w)
  await start($)
  expect(w.toasts!.some(t => /Escalation armed/.test(t))).toBe(true)
  const ui = await $.ui.mount(PANE('desktop'))
  expect((await ui.find({ type: 'Text', text: 'ARMED' }))?.props.color).toBe('error')
  expect(await ui.find({ type: 'Text', text: /node test\.js` failed 3 times/ })).toBeTruthy()
  await ui.press({ key: 'copy-cmd' })
  expect(w.copies).toEqual(['claude-cloud --handoff'])
  await ui.unmount()
})

for (const [name, files, env, expected] of [
  ['missing state in local mode', {}, LOCAL_ENV, 'Not armed'],
  ['missing state in cloud mode', {}, CLOUD_ENV, 'Off'],
  ['corrupt state file', { [ESC]: '{"required": ' }, LOCAL_ENV, 'Unavailable'],
  ['state file that is not an object', { [ESC]: '42' }, LOCAL_ENV, 'Unavailable'],
] as const) {
  test(`escalation with ${name}: ${expected}, no crash`, async ($, on) => {
    world(on, { files: { ...files }, env: { ...env } })
    await start($)
    const ui = await $.ui.mount(PANE('terminal'))
    expect(await ui.find({ type: 'Text', text: expected })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: 'ARMED' })).toBeFalsy()
    await ui.unmount()
  })
}

test('handoff validated by the hook for this exact file, then sent to cloud', async ($, on) => {
  const files = {
    [ESC]: JSON.stringify({ required: 'design task', resolved: 'valid', problems: [], handoff_mtime: 500, handoff: HANDOFF }),
    [HANDOFF]: GOOD_HANDOFF,
    [SENT]: JSON.stringify({ mtime: 500, at: 600, valid: true }),
  }
  world(on, { files, mtimes: { [HANDOFF]: 500_000 } })
  await start($)
  const ui = await $.ui.mount(PANE('desktop'))
  await openTab(ui, 'handoff')
  const all = await texts(ui)
  expect(all).toContain('✓ Generated')
  expect(all).toContain('✓ Validated')
  expect(all).toContain('✓ Sent to cloud')
  for (const s of ['Task', 'Context', 'Files', 'Done', 'Open']) expect(all).toContain(`✓ ${s}`)
  expect(all).toContain('• signature check unsolved')
  expect(all).toContain('src/pay.ts')
  await ui.unmount()
})

test('a handoff the hook has not checked is "Generated", never "Validated" or "Sent"', async ($, on) => {
  // The marker names an older file (other mtime): not this handoff.
  world(on, { files: { [HANDOFF]: GOOD_HANDOFF, [SENT]: JSON.stringify({ mtime: 1, at: 2 }) }, mtimes: { [HANDOFF]: 500_000 } })
  await start($)
  const ui = await $.ui.mount(PANE('desktop'))
  expect(await texts(ui)).toContain('generated · not validated · not sent')
  await openTab(ui, 'handoff')
  const all = await texts(ui)
  expect(all).toContain('✓ Generated')
  expect(all).toContain('· Not validated by hook')
  expect(all).toContain('· Not sent')
  expect(all).not.toContain('✓ Validated')
  await ui.unmount()
})

test('a handoff that failed validation lists the hook problems and missing sections', async ($, on) => {
  const files = {
    [ESC]: JSON.stringify({ required: 'x', problems: ['section Open is empty', 'missing section Done'], handoff_mtime: 500, stop_blocks: 1 }),
    [HANDOFF]: '## Task\nSomething long enough here\n## Context\n- c\n## Files\n## Open\n',
  }
  world(on, { files, mtimes: { [HANDOFF]: 500_000 } })
  await start($)
  const ui = await $.ui.mount(PANE('terminal'))
  await openTab(ui, 'handoff')
  const all = await texts(ui)
  expect(all).toContain('✗ Failed validation')
  expect(all).toContain('✗ Done')
  expect(all).toContain('• missing section Done')
  await ui.unmount()
})

test('the fallback handoff the hook wrote is labelled as such', async ($, on) => {
  const files = { [ESC]: JSON.stringify({ required: 'x', resolved: 'fallback', problems: [], handoff_mtime: 500 }), [HANDOFF]: GOOD_HANDOFF }
  world(on, { files, mtimes: { [HANDOFF]: 500_000 } })
  await start($)
  const ui = await $.ui.mount(PANE('desktop'))
  const top = await texts(ui)
  expect(top).toContain('Handoff written (fallback)')
  expect(top).toContain('generated · fallback · not sent')
  await openTab(ui, 'handoff')
  expect(await texts(ui)).toContain('✓ Validated (fallback)')
  await ui.unmount()
})

// ---- safety ------------------------------------------------------------------

test('a guard-bash block is logged with source, decision and redacted target; the verdict passes through unchanged', async ($, on) => {
  world(on)
  on('classic.PreToolUse', () => ({ deny: 'Blocked by guard-bash: this command would print a credential file into the conversation.' }))
  await start($)
  const got = await $.tool.call({ tool: 'Bash', command: 'ANTHROPIC_API_KEY=sk-ant-abc123def456ghi789 cat .env' })
  expect(JSON.stringify(got)).toContain('Blocked by guard-bash') // the model still gets the hook's own reason
  const ui = await $.ui.mount(PANE('desktop'))
  await openTab(ui, 'safety')
  const all = await texts(ui)
  expect(all).toContain('BLOCK')
  expect(all).toContain(' guard-bash')
  expect(all).not.toContain('sk-ant-abc123')
  expect(all).toContain('[REDACTED]')
  await ui.unmount()
})

test('guard-secrets on a Write shows the path only, never the content', async ($, on) => {
  world(on)
  on('classic.PreToolUse', () => ({ deny: 'Blocked by guard-secrets: the content for config.js contains what looks like a live credential (sk-live-1234…).' }))
  await start($)
  await $.tool.call({ tool: 'Write', file_path: '/repo/config.js', content: 'const k = "TOPSECRETCONTENT"' })
  const ui = await $.ui.mount(PANE('desktop'))
  await openTab(ui, 'safety')
  const all = await texts(ui)
  expect(all).toContain('guard-secrets')
  expect(all).toContain('config.js')
  expect(all).not.toContain('TOPSECRETCONTENT')
  await ui.unmount()
})

// Pass-through proof: each settings-hook verdict gives the same outcome with the mod as with it switched off.
const baseline: Record<string, string> = {}
const VERDICTS = [{ allow: true }, { ask: 'Confirm git reset --hard' }, {}, { updatedInput: { command: 'ls -la' } }, { deny: 'Blocked by guard-bash: no' }] as const
for (const [mode, options] of [['without the mod', { enabled: 'off' }], ['with the mod', {}]] as const) {
  for (const verdict of VERDICTS) {
    test(`PreToolUse ${JSON.stringify(verdict)}: same outcome ${mode}`, { options }, async ($, on) => {
      const w: World = { toolSeen: [], toolResult: { result: { stdout: 'ran' } } }
      world(on, w)
      on('classic.PreToolUse', () => verdict)
      await start($)
      const got = await $.tool.call({ tool: 'Bash', command: 'ls' }).catch((err: unknown) => ({ threw: String(err) }))
      const outcome = JSON.stringify({ got, seen: (w.toolSeen as { command?: string }[]).map(e => e.command) })
      const key = JSON.stringify(verdict)
      if (mode === 'without the mod') baseline[key] = outcome
      else expect(outcome).toBe(baseline[key])
    })
  }
}

test('a prompt the escalate hook blocked is logged as escalate, block result unchanged', async ($, on) => {
  world(on)
  const res = { block: 'Escalation required (design + payments). The handoff is in .handoff/HANDOFF.md' }
  on('classic.UserPromptSubmit', () => res)
  await start($)
  expect(await $.classic.UserPromptSubmit({ prompt: 'design the billing system' } as never)).toEqual(res)
  const ui = await $.ui.mount(PANE('desktop'))
  await openTab(ui, 'safety')
  expect(await ui.find({ type: 'Text', text: ' escalate' })).toBeTruthy()
  await ui.unmount()
})

test('safetyLog off: blocks are not recorded', { options: { safetyLog: 'off' } }, async ($, on) => {
  world(on)
  on('classic.PreToolUse', () => ({ deny: 'Blocked by guard-bash: x' }))
  await start($)
  await $.tool.call({ tool: 'Bash', command: 'cat .env' })
  const ui = await $.ui.mount(PANE('desktop'))
  expect(await ui.find({ type: 'Text', text: 'Off (safetyLog option)' })).toBeTruthy()
  await openTab(ui, 'activity')
  expect(await ui.find({ type: 'Text', text: /guard-bash/ })).toBeFalsy()
  await ui.unmount()
})

// ---- git ----------------------------------------------------------------------

for (const [name, git, expected] of [
  ['clean', { branch: 'main', changes: 0 }, '⎇ main · clean'],
  ['dirty', { branch: 'overhaul/phase4', changes: 3, unpublished: 2 }, '⎇ overhaul/phase4 · 3 changed · 2 unpushed'],
  ['not a repository', null, 'Not a Git repository'],
  ['failing', 'fail', 'Git status unavailable'],
] as const) {
  test(`git ${name}`, async ($, on) => {
    world(on, { git: git as World['git'] })
    await start($)
    const ui = await $.ui.mount(PANE('desktop'))
    expect(await ui.find({ type: 'Text', text: expected })).toBeTruthy()
    await ui.unmount()
  })
}

// ---- benchmarks -----------------------------------------------------------------

const OUT = '/repo/bench/results/20261209-120000-ollama.jsonl'
const benchFiles = (state: string, updated: number) => ({
  [BENCH]: JSON.stringify({ state, model: 'gemma4:e4b', task: 'wp-filter', out: OUT, models: ['gemma4:e4b', 'qwen3.5:4b'], tasks: ['astro', 'wp-filter'], timeout: 1200, started: 900, updated }),
  [OUT]: '{"kind":"probe","model":"gemma4:e4b"}\n{"kind":"task","model":"gemma4:e4b","task":"astro","outcome":"pass","secs":120}\n{"kind":"task","model":"gemma4:e4b","task":"x","outco',
  '/repo/bench/results/20261201-090000-ollama.jsonl': '{"kind":"task","model":"qwen3.5:4b","task":"a","outcome":"pass","secs":1}\n{"kind":"task","model":"qwen3.5:4b","task":"b","outcome":"timeout","secs":9}\n',
})

test('a running benchmark: model, task, real progress from completed rows only, history', async ($, on) => {
  world(on, { files: benchFiles('running', 990), now: 1_000_000 })
  await start($)
  const ui = await $.ui.mount(PANE('desktop'))
  expect(await ui.find({ type: 'Text', text: 'gemma4:e4b · wp-filter (2/4)' })).toBeTruthy() // overview line
  await openTab(ui, 'bench')
  const all = await texts(ui)
  expect(all).toContain('RUNNING')
  expect(all).toMatch(/ 1\/4$/m) // one completed row; the cut-off line is not counted
  expect(all).toContain('qwen3.5:4b 1/2')
  await ui.unmount()
})

for (const [state, updated, expected] of [['done', 990, 'DONE'], ['interrupted', 990, 'INTERRUPTED'], ['running', 10, 'STALE']] as const) {
  test(`benchmark ${state} (updated ${updated}) shows ${expected}`, async ($, on) => {
    world(on, { files: benchFiles(state, updated), now: 3_000_000 })
    await start($)
    const ui = await $.ui.mount(PANE('desktop'))
    await openTab(ui, 'bench')
    expect(await ui.find({ type: 'Text', text: expected })).toBeTruthy()
    await ui.unmount()
  })
}

for (const [name, files, expected] of [
  ['missing', {}, 'No benchmark has run with progress reporting'],
  ['malformed', { [BENCH]: '{not json' }, 'Progress file corrupt'],
  ['unknown state', { [BENCH]: '{"state":"exploded"}' }, 'Progress file has an unknown state'],
] as const) {
  test(`benchmark progress ${name}: graceful`, async ($, on) => {
    world(on, { files: { ...files } })
    await start($)
    const ui = await $.ui.mount(PANE('terminal'))
    await openTab(ui, 'bench')
    expect(await ui.find({ type: 'Text', text: expected })).toBeTruthy()
    await ui.unmount()
  })
}

// ---- activity ---------------------------------------------------------------------

test('activity timeline: prompts, tests, edits, with a key-events filter', async ($, on) => {
  world(on)
  on('classic.UserPromptSubmit', () => ({}))
  await start($)
  await $.classic.UserPromptSubmit({ prompt: 'fix the failing price test' } as never)
  await $.tool.call({ tool: 'Bash', command: 'npm test -- price' })
  await $.tool.call({ tool: 'Edit', file_path: '/repo/src/price.js', old_string: 'a', new_string: 'b' })
  await $.tool.call({ tool: 'Read', file_path: '/repo/src/other.js' })
  const ui = await $.ui.mount(PANE('desktop', 90))
  await openTab(ui, 'activity')
  let all = await texts(ui)
  expect(all).toContain('fix the failing price test')
  expect(all).toMatch(/test\s+Bash/)
  expect(all).toMatch(/edit\s+Edit/)
  expect(all).not.toContain('other.js') // quiet reads hidden under "Key events"
  await ui.press({ key: 'filter' })
  all = await texts(ui)
  expect(all).toContain('other.js')
  await ui.unmount()
})

test('activity status follows the engine: waiting on a permission prompt, then idle', async ($, on) => {
  world(on)
  await start($)
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  let ui = await $.ui.mount(PANE('desktop'))
  expect(await ui.find({ type: 'Text', text: /Waiting for you: permission prompt/ })).toBeTruthy()
  await ui.unmount()
  await $.session.state({ status: 'idle' })
  ui = await $.ui.mount(PANE('desktop'))
  expect(await ui.find({ type: 'Text', text: /Idle/ })).toBeTruthy()
  await ui.unmount()
})

// ---- band, status line, switches --------------------------------------------------

test('the band shows mode, model, context, git and escalation in one row, on both surfaces', async ($, on) => {
  world(on, { usage: usage(33, 21_000), git: { branch: 'main', changes: 2 }, files: { [ESC]: JSON.stringify({ required: 'loop' }) } })
  await start($)
  for (const surface of ['terminal', 'desktop'] as const) {
    const band = await $.ui.mount(BAND(surface))
    const all = await texts(band)
    for (const s of ['LOCAL', 'gemma4:e4b-ctx65536', 'ctx 33%', '⎇ main +2', 'ESCALATION ARMED']) expect(all).toContain(s)
    expect(await band.find({ type: 'Button', key: 'copy-handoff' })).toBeTruthy()
    await band.unmount()
  }
})

test('band off: no band', { options: { band: 'off' } }, async ($, on) => {
  world(on)
  await start($)
  const band = await $.ui.mount(BAND('terminal')).catch(() => undefined)
  expect(band ? await band.find({ type: 'Text', text: /LOCAL/ }) : undefined).toBeFalsy()
  await band?.unmount()
})

test('status line is off by default', async ($, on) => {
  const w: World = { statuses: [], usage: usage(20, 13_000) }
  world(on, w)
  await start($)
  expect(w.statuses).toEqual([])
})

test('status line on (band off) carries the same summary the band would', { options: { statusLine: 'on', band: 'off' } }, async ($, on) => {
  const w: World = { statuses: [], usage: usage(20, 13_000) }
  world(on, w)
  await start($)
  expect(w.statuses!.at(-1)).toBe('LOCAL · gemma4:e4b-ctx65536 · ctx 20% · ⎇ main')
})

test('enabled off: no hooks at all, tool calls untouched', { options: { enabled: 'off' } }, async ($, on) => {
  world(on, { toolResult: { result: { stdout: 'exact' } } })
  await start($)
  expect(await $.tool.call({ tool: 'Bash', command: 'ls' })).toEqual({ result: { stdout: 'exact' } })
  const ui = await $.ui.mount(PANE('desktop')).catch(() => undefined)
  expect(ui ? await ui.find({ type: 'Text', text: /LOCAL|Overview/ }) : undefined).toBeFalsy()
  await ui?.unmount()
})

test('every optional feature off: the pane still draws', { options: { band: 'off', safetyLog: 'off', benchmarks: 'off', refresh: 'off', autoOpen: 'off' } }, async ($, on) => {
  world(on)
  await start($)
  const ui = await $.ui.mount(PANE('desktop'))
  await openTab(ui, 'bench')
  expect(await ui.find({ type: 'Text', text: 'Turned off (benchmarks option)' })).toBeTruthy()
  await openTab(ui, 'settings')
  expect(await ui.find({ type: 'Text', text: 'read-only here' })).toBeTruthy()
  await ui.unmount()
})

// ---- failure isolation -------------------------------------------------------------

test('a failing disk, git and usage: tool results unchanged, every tab still draws', async ($, on) => {
  world(on, { fsFails: true, git: 'fail', usage: 'fail', toolResult: { result: { stdout: 'exact' } } })
  await start($)
  expect(await $.tool.call({ tool: 'Edit', file_path: '/repo/a.ts', old_string: 'a', new_string: 'b' })).toEqual({ result: { stdout: 'exact' } })
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount(PANE(surface))
    await openTab(ui, 'overview') // the chosen tab is the session's, kept across mounts
    const all = await texts(ui)
    expect(all).toContain(' LOCAL ')
    expect(all).toContain('Git status unavailable')
    for (const tab of ['activity', 'safety', 'handoff', 'bench', 'settings']) {
      await openTab(ui, tab)
      expect((await texts(ui)).length).toBeGreaterThan(0)
    }
    await ui.unmount()
  }
})

test('a tool that errors still returns its own result', async ($, on) => {
  world(on, { toolResult: { result: { stderr: 'boom' }, isError: true } })
  await start($)
  expect(await $.tool.call({ tool: 'Bash', command: 'npm run build' })).toEqual({ result: { stderr: 'boom' }, isError: true })
})

test('repeated start keeps counts and opens the pane only on a fresh session', async ($, on) => {
  const w: World = { opened: [] }
  world(on, w)
  await start($)
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await start($)
  await start($)
  expect(w.opened!.length).toBe(1)
  const ui = await $.ui.mount(PANE('desktop'))
  expect(await ui.find({ type: 'Text', text: '0 · 1' })).toBeTruthy() // requests · tool calls
  await ui.unmount()
})

test('a value stored by the old dashboard is read as blank', async ($, on) => {
  on('state.get', () => ({ value: { value: { calls: 99 }, version: 1 } }))
  const ui = await $.ui.mount(PANE('desktop'))
  expect(await ui.find({ type: 'Text', text: /model Unavailable/ })).toBeTruthy()
  await ui.unmount()
})

// ---- layout ---------------------------------------------------------------------------

test('narrow terminal: short tab labels, bar fits the width', async ($, on) => {
  world(on, { usage: usage(50, 32_768) })
  await start($, 'terminal')
  const ui = await $.ui.mount(PANE('terminal', 32))
  for (const label of ['Now', 'Log', 'Safe', 'Hand', 'Bench', 'Set']) expect(await ui.find({ type: 'Text', text: label })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: 'Overview' })).toBeFalsy()
  const bar = await ui.find({ type: 'Text', text: /^━/ })
  expect(bar!.text.length).toBeLessThanOrEqual(30)
  await ui.unmount()
})

test('/dash shows a pane that waits unplaced (narrow terminal) instead of closing it', async ($, on) => {
  const w: World = { opened: [], panes: [{ id: 'session-dashboard', title: 'Session', isShown: false, isFocused: false, isPlaced: false }] }
  world(on, w)
  await start($, 'terminal')
  const r = await $.command.run({ command: 'dash', args: '' } as never)
  expect(JSON.stringify(r)).toContain('opened')
})

test('status line stays empty while the band shows the same summary', { options: { statusLine: 'on' } }, async ($, on) => {
  const w: World = { statuses: [], usage: usage(20, 13_000) }
  world(on, w)
  await start($)
  expect(w.statuses).toEqual([])
})

// ---- crew and prompt cache ------------------------------------------------------

test('every sprite frame is 11 columns wide, so the crew never jiggles', () => {
  for (const mood of ['work', 'think', 'wait', 'idle', 'done', 'fail'] as const)
    for (let f = 0; f < 4; f++) for (const row of frame(mood, f)) expect(row.length).toBe(11)
})

test('trimCrew keeps every running agent and drops the oldest finished ones', () => {
  const m = (id: string, state: 'running' | 'done') => ({ id, type: 'Explore', desc: '', at: 0, state })
  const kept = trimCrew([m('d1', 'done'), m('d2', 'done'), m('r1', 'running'), m('r2', 'running'), m('r3', 'running'), m('r4', 'running'), m('r5', 'running')])
  expect(kept.map(k => k.id)).toEqual(['d2', 'r1', 'r2', 'r3', 'r4', 'r5'])
})

test('crew: an animated Claude for the main loop and one per subagent, running then done', async ($, on) => {
  const w: World = { env: CLOUD_ENV }
  world(on, w)
  on('agent.spawn', () => ({ model: 'haiku', agentId: 'agent-abcd' }) as never)
  on('turn.complete', () => ({ text: '' }) as never)
  await start($)
  await ($.agent.spawn as any)({ prompt: 'find it', description: 'Find callers', subagentType: 'Explore' })
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount(PANE(surface))
    expect((await ui.find({ type: 'Client', key: 'crew-main' }))?.props.props).toMatchObject({ name: 'Claude', mood: 'idle' })
    expect((await ui.find({ type: 'Client', key: 'crew-agent-abcd' }))?.props.props).toMatchObject({ name: 'Explore', mood: 'work' })
    expect(await texts(ui)).toContain('1 agent working')
    await ui.unmount()
  }
  await ($.turn.complete as any)({ agentId: 'agent-abcd', reason: 'answer', answer: 'found', isAborted: false, durationMs: 4000, turnId: 't' })
  const ui = await $.ui.mount(PANE('desktop'))
  expect((await ui.find({ type: 'Client', key: 'crew-agent-abcd' }))?.props.props).toMatchObject({ mood: 'done', note: 'done' })
  await ui.unmount()
})

test('cacheState: warm, cooling in the last minute of 5, cold once expired', () => {
  const k = { lastAt: 1, ttlMs: 300_000 }
  expect(cacheState({ lastAt: 0, ttlMs: 0 }, 5).state).toBe('none')
  expect(cacheState(k, 100_001)).toEqual({ state: 'warm', leftMs: 200_000 })
  expect(cacheState(k, 250_000).state).toBe('cooling')
  expect(cacheState(k, 301_001)).toEqual({ state: 'cold', leftMs: -1_000 })
  expect(cacheState({ lastAt: 1, ttlMs: 3_600_000 }, 3_000_000).state).toBe('cooling') // under a fifth of an hour
})

test('prompt cache card: counts down from the last cached request, then says it went cold', async ($, on) => {
  const w: World = { env: CLOUD_ENV, now: 1_000_000 }
  world(on, w)
  on('turn.step', async function* (_: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn',
      usage: { model: 'x', input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 9_000, cache_creation_input_tokens: 500, ephemeral_5m_input_tokens: 500, ephemeral_1h_input_tokens: 0 } } as never
  })
  await start($)
  for await (const _ of ($.turn.step as any)({ turnId: 't', index: 0, model: 'x', messageCount: 1 })) void _
  w.now = 1_060_000
  let ui = await $.ui.mount(PANE('desktop'))
  expect(await texts(ui)).toContain('Prompt cache (5 min)')
  expect(await texts(ui)).toContain('4m 00s left')
  await ui.unmount()
  w.now = 1_400_000
  ui = await $.ui.mount(PANE('desktop'))
  expect(await texts(ui)).toContain('COLD')
  await ui.unmount()
})

test('prompt cache card: hidden on a local model and before any cached request', async ($, on) => {
  world(on, {})
  await start($)
  const ui = await $.ui.mount(PANE('desktop'))
  expect(await texts(ui)).not.toContain('Prompt cache')
  await ui.unmount()
})

// ---- show / hide controls -------------------------------------------------------

test('the band Dashboard button reopens a closed pane and closes a shown one', async ($, on) => {
  const w: World = { opened: [], panes: [] }
  const closed: string[] = []
  world(on, w)
  on('ui.close', (_: unknown, e: { id: string }) => (closed.push(e.id), { value: undefined }) as never)
  await start($, 'terminal')
  const before = w.opened!.length
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount(BAND(surface))
    w.panes = []
    await ui.press({ key: 'toggle-dash' })
    w.panes = [{ id: 'session-dashboard', isPlaced: true, isShown: true }]
    await ui.press({ key: 'toggle-dash' })
    await ui.unmount()
  }
  expect(w.opened!.length - before).toBe(2)
  expect(closed).toEqual(['session-dashboard', 'session-dashboard'])
})

test('desktop right-click menu has a show/hide row for the pane', async ($, on) => {
  const w: World = { opened: [], panes: [] }
  world(on, w)
  await start($)
  const menu = { plugin: 'session-dashboard', surface: 'desktop', component: 'ContextMenu', props: {} } as const
  let ui = await $.ui.mount(menu as never)
  expect(JSON.stringify(await ui.find({ type: 'Button', key: 'toggle-dash' }))).toContain('Show session dashboard')
  const before = w.opened!.length
  await ui.press({ key: 'toggle-dash' })
  expect(w.opened!.length - before).toBe(1)
  await ui.unmount()
  w.panes = [{ id: 'session-dashboard', isPlaced: true, isShown: true }]
  ui = await $.ui.mount(menu as never)
  expect(JSON.stringify(await ui.find({ type: 'Button', key: 'toggle-dash' }))).toContain('Hide session dashboard')
  await ui.unmount()
})
