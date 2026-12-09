import type { ClientModule } from 'claude-code'

// A small animated Claude for the Crew card. Runs on the drawing thread: its own frame clock, no $.state writes.

export type Mood = 'work' | 'think' | 'wait' | 'idle' | 'done' | 'fail'
export type CritterProps = { mood: Mood; name: string; note: string }

const W = 11 // every row padded to this, so the card never jiggles
const HEAD = ' ▐▛███▜▌', BLINK = ' ▐█████▌', OUCH = ' ▐▛▀▀▀▜▌'
const BODY = '▝▜█████▛▘', CHEER = '▗▟█████▙▖'
const LEGS = ['  ▘▘ ▝▝', '  ▝▝ ▘▘']
const SPARK = ['✻', '✽', '✶', '✳']

const pad = (s: string | undefined, shift = 0) => (' '.repeat(Math.max(0, shift)) + (s ?? '')).padEnd(W).slice(0, W)

/** Four rows (effect, head, body, legs) for a mood at a frame; frame 0 is the still pose. */
export function frame(mood: Mood, f: number): [string, string, string, string] {
  const i = f % 4
  switch (mood) {
    case 'work': {
      const sway = i === 1 ? 1 : i === 3 ? -1 : 0 // a little shuffle while it works
      return [pad(`   ${SPARK[i]}`), pad(HEAD, 1 + sway), pad(BODY, 1 + sway), pad(LEGS[i % 2], 1 + sway)]
    }
    case 'think':
      return [pad(`    ${'·'.repeat(i)}`), pad(i === 3 ? BLINK : HEAD, 1), pad(BODY, 1), pad(LEGS[0], 1)]
    case 'wait':
      return [pad(i % 2 ? '' : '    ?'), pad(HEAD, 1), pad(i % 2 ? CHEER : BODY, 1), pad(LEGS[0], 1)]
    case 'idle':
      return [pad(['', '     z', '     zZ', '     zZz'][i]), pad(BLINK, 1), pad(BODY, 1), pad(LEGS[0], 1)]
    case 'done':
      return [pad('    ✓'), pad(HEAD, 1), pad(i % 2 ? CHEER : BODY, 1), pad(LEGS[0], 1)]
    case 'fail':
      return [pad('    ✗'), pad(OUCH, 1), pad(BODY, 1), pad(LEGS[0], 1)]
  }
}

const MARK_COLOR: Record<Mood, string> = { work: 'claude', think: 'claude', wait: 'permission', idle: 'subtle', done: 'success', fail: 'error' }

const Critter: ClientModule<CritterProps, number> = (p, surface) => {
  const { Box, Text } = surface.elements
  if (surface.state === undefined) {
    surface.setState(0)
    // Rests with nobody looking; reduced motion keeps the still pose.
    surface.every(300, () => {
      if (surface.isWindowFocused && !surface.isMotionReduced) surface.setState((surface.state ?? 0) + 1)
    })
  }
  const f = surface.isMotionReduced ? 0 : surface.state ?? 0
  const [fx, head, body, legs] = frame(p.mood, f)
  const isDim = p.mood === 'idle' || p.mood === 'done'
  return (
    <Box flexDirection="column" width={W}>
      <Text color={MARK_COLOR[p.mood]}>{fx}</Text>
      <Text color="claude" dimColor={isDim}>{head}</Text>
      <Text color="claude" dimColor={isDim}>{body}</Text>
      <Text color="claude" dimColor={isDim}>{legs}</Text>
      <Text weight="bold" wrap="truncate-end">{p.name}</Text>
      <Text dimColor wrap="truncate-end">{p.note}</Text>
    </Box>
  )
}
export default Critter
