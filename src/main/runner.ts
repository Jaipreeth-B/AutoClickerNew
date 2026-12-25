import { placeInWindow } from '../shared/geometry'
import { comboLabel, sameCombo } from '../shared/keys'
import type { ClickStep, KeyStep, Repeat, Settings, Step } from '../shared/types'
import type { Backend } from './native/backend'
import { clickTurns, wouldMixUp } from './turns'

export interface Plan {
  steps: Step[]
  /** Click wherever the pointer is instead of at the step's own position. */
  followCursor: boolean
  repeat: Repeat
  /** Stop at this time of the clock, in milliseconds. */
  until?: number
  /** Windows to play in, or null to click at fixed screen positions. */
  windows: string[] | null
  delivery: Settings['multibox']['delivery']
  scale: boolean
}

export interface Progress {
  loop: number
  step: number
  actions: number
}

export interface RunResult {
  reason: 'finished' | 'stopped' | 'windows-closed'
  /** Clicks not made because this app's own window was in the way. */
  skippedOwn: number
  /** Clicks and keys not sent because a window did not come to the front. */
  notInFront: number
}

export function buildPlan(s: Settings, selected: string[]): Plan | { error: string } {
  const windows = s.multibox.enabled ? selected : null
  if (windows && windows.length === 0) return { error: 'Tick at least one window in the Multiple windows tab first.' }
  if (s.schedule.enabled && s.schedule.from === s.schedule.to) return { error: 'The schedule needs an end time that differs from its start time.' }
  const pressed = s.mode === 'keys' ? s.keys.combos : s.mode === 'sequence' ? s.steps.flatMap((x) => (x.kind === 'key' ? [x.combo] : [])) : []
  const hotkey = pressed.find((c) => Object.values(s.hotkeys).some((h) => sameCombo(h, c)))
  if (hotkey) return { error: `${comboLabel(hotkey)} is one of MechaMacro's own hotkeys. Remove it here, or change it in the Hotkeys tab.` }
  const common = { repeat: s.repeat, windows, delivery: s.multibox.delivery, scale: s.multibox.scale }
  if (s.mode === 'sequence') {
    if (s.steps.length === 0) return { error: 'Your list is empty. Add a spot first.' }
    return { ...common, steps: s.steps, followCursor: false }
  }
  if (s.mode === 'keys') {
    if (s.keys.combos.length === 0) return { error: 'Choose at least one key first.' }
    const steps = s.keys.combos.map((combo, i): KeyStep => ({ id: `key-${i}`, kind: 'key', combo, delayMs: s.keys.intervalMs }))
    return { ...common, steps, followCursor: false }
  }
  const { target, point, button, double, intervalMs } = s.single
  if (target === 'point' && !point) return { error: 'Pick a spot to click first.' }
  const step: ClickStep = { id: 'single', kind: 'click', x: 0, y: 0, ...point, button, double, delayMs: intervalMs }
  return { ...common, steps: [step], followCursor: target === 'cursor' }
}

/** Resolves after `ms`, or as soon as the signal aborts. Always yields so a stop hotkey can get through. */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    if (ms <= 0) return void setImmediate(resolve)
    const finish = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    signal.addEventListener('abort', finish)
  })
}

/** Longest wait for a window to come to the front. Slow computers and busy programs need a while. */
const FOCUS_LIMIT_MS = 1000
const FOCUS_CHECK_MS = 15
const FOCUS_RETRY_MS = 300
/** A window has to take its click before the next one comes to the front, or the click is lost. */
const FOCUS_LEAVE_MS = 60
/** Being in front is not yet being ready for input. */
const FOCUS_SETTLE_MS = 40
const MAX_HOLD_MS = 20
/** Waits shorter than this are about keeping a pace; longer ones are never cut short to catch up. */
const FAST_MS = 100
/** Below this there is no pace to keep, just clicking as fast as it goes. */
const FASTEST_PACE_MS = 5
const CATCH_UP_MS = 200

/** Resolves to false if the window did not come to the front. */
export async function bringToFront(backend: Backend, id: string, signal: AbortSignal): Promise<boolean> {
  if (backend.activeWindow() === id) return true
  let asked = -Infinity
  for (const end = performance.now() + FOCUS_LIMIT_MS; performance.now() < end && !signal.aborted; ) {
    // Another window may get in the way, or the program may be busy, so ask again now and then.
    if (performance.now() - asked > FOCUS_RETRY_MS) {
      backend.activate(id)
      asked = performance.now()
    }
    await sleep(FOCUS_CHECK_MS, signal)
    if (backend.activeWindow() !== id) continue
    await sleep(FOCUS_SETTLE_MS, signal)
    backend.answer?.(id)
    if (!signal.aborted && backend.activeWindow() === id) return true
  }
  return false
}

export async function runPlan(
  plan: Plan,
  backend: Backend,
  signal: AbortSignal,
  onProgress: (p: Progress) => void
): Promise<RunResult> {
  let skippedOwn = 0
  let notInFront = 0
  let actions = 0
  let windows = plan.windows
  const done = (reason: RunResult['reason']): RunResult => ({ reason, skippedOwn, notInFront })

  // Hold the button briefly, since some programs miss instant presses. The release always happens.
  const press = async (step: Step, send: (down: boolean, second: boolean) => void): Promise<void> => {
    const presses = step.kind === 'click' && step.double ? 2 : 1
    const hold = Math.min(MAX_HOLD_MS, Math.floor(step.delayMs / (presses * 3)))
    for (let i = 0; i < presses; i++) {
      send(true, i === 1)
      if (hold > 0) await sleep(hold, signal)
      send(false, i === 1)
    }
    actions++
  }

  const pressForReal = (step: Step): Promise<void> =>
    press(step, (down, second) => (step.kind === 'key' ? backend.key(step.combo, down) : backend.mouse(step.button, down, second)))

  const playOnScreen = async (step: Step): Promise<void> => {
    if (step.kind === 'click') {
      const at = plan.followCursor ? backend.cursor() : step
      if (backend.windowAt(at)?.own) {
        skippedOwn++
        return
      }
      const inactive = backend.inactiveAt?.(at)
      if (inactive) await bringToFront(backend, inactive, signal)
      if (signal.aborted) return
      if (!plan.followCursor) backend.moveTo(at)
    } else {
      // Pressing Space in this app would press its own Stop button.
      const active = backend.activeWindow()
      if (active && backend.program(active) === String(process.pid)) {
        skippedOwn++
        return
      }
    }
    await pressForReal(step)
  }

  /** Where a step lands inside each window, or null when it has no position there. */
  const anchorFor = (step: ClickStep, targets: string[]): { x: number; y: number; width: number; height: number } | null => {
    if (!plan.followCursor && step.anchor) return step.anchor
    const at = plan.followCursor ? backend.cursor() : step
    const under = plan.followCursor ? backend.windowAt(at)?.id : targets[0]
    if (!under || !targets.includes(under)) return null
    const r = backend.clientRect(under)
    return r && { x: at.x - r.x, y: at.y - r.y, width: r.width, height: r.height }
  }

  const playInWindows = async (step: Step, targets: string[]): Promise<void> => {
    const from = step.kind === 'click' ? anchorFor(step, targets) : null
    if (step.kind === 'click' && !from) return

    if (plan.delivery === 'background' && !wouldMixUp(backend, targets)) {
      if (step.kind === 'key') {
        return press(step, (down) => {
          for (const id of targets) backend.sendKey(id, step.combo, down)
        })
      }
      for (const turn of clickTurns(backend, targets)) {
        if (signal.aborted) return
        const places = turn.map((id) => {
          const rect = backend.clientRect(id)
          return { id, at: from && rect ? placeInWindow(from, rect, plan.scale) : { x: 0, y: 0 } }
        })
        await press(step, (down, second) => {
          for (const { id, at } of places) backend.sendMouse(id, { type: down ? 'down' : 'up', ...at, button: step.button, double: second })
        })
      }
      return
    }

    for (const id of targets) {
      if (signal.aborted) return
      // Never send real input to whatever else happens to be in front.
      if (!(await bringToFront(backend, id, signal))) {
        if (!signal.aborted) notInFront++
        continue
      }
      const rect = backend.clientRect(id)
      if (!rect) continue
      if (from) {
        const at = placeInWindow(from, rect, plan.scale)
        backend.moveTo({ x: rect.x + at.x, y: rect.y + at.y })
      }
      await pressForReal(step)
      if (targets.length > 1) {
        // The input may still be on its way at first, so ask twice. A busy window takes longer to answer.
        for (let i = 0; i < 2; i++) {
          await sleep(FOCUS_LEAVE_MS / 2, signal)
          backend.answer?.(id)
        }
      }
    }
  }

  backend.preciseTiming(true)
  try {
    let next = performance.now()
    const { kind, count, durationMs } = plan.repeat
    const end = Math.min(plan.until ?? Infinity, kind === 'duration' ? Date.now() + durationMs : Infinity)
    for (let loop = 1; kind !== 'count' || loop <= count; loop++) {
      for (let i = 0; i < plan.steps.length; i++) {
        if (signal.aborted) return done('stopped')
        if (Date.now() >= end) return done('finished')
        const step = plan.steps[i]
        if (windows) {
          windows = windows.filter((id) => backend.clientRect(id) !== null)
          if (windows.length === 0) return done('windows-closed')
          await playInWindows(step, windows)
        } else {
          await playOnScreen(step)
        }
        onProgress({ loop, step: i, actions })
        // Schedule from the previous deadline so timer error does not add up. Fast clicking may also make up
        // for a short hiccup, but only by waiting up to half as long, never in a burst.
        const fast = step.delayMs >= FASTEST_PACE_MS && step.delayMs < FAST_MS
        next = Math.max(next + step.delayMs, performance.now() - (fast ? CATCH_UP_MS : 0))
        await sleep(Math.min(Math.max(next - performance.now(), fast ? step.delayMs / 2 : 0), Math.max(end - Date.now(), 0)), signal)
      }
    }
    return done(signal.aborted ? 'stopped' : 'finished')
  } finally {
    backend.preciseTiming(false)
  }
}
