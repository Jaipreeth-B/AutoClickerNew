import { comboLabel } from './keys'
import type { MacroContent, Settings, Step } from './types'

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

export function duration(ms: number): string {
  if (ms >= 60_000 && ms % 6000 === 0) return `${ms / 60_000} min`
  if (ms >= 1000 && ms % 100 === 0) return `${ms / 1000} sec`
  return `${ms} ms`
}

/** 5400000 as "1 h 30 min". */
export function longDuration(ms: number): string {
  const total = Math.round(ms / 1000)
  const parts = [
    [Math.floor(total / 3600), 'h'],
    [Math.floor((total % 3600) / 60), 'min'],
    [total % 60, 'sec']
  ] as const
  return parts.filter(([n]) => n > 0).map(([n, unit]) => `${n} ${unit}`).join(' ') || '0 sec'
}

/** One plain sentence that says exactly what Start will do. */
export function summarize(s: Settings, windows: number): string {
  let what: string
  if (s.mode === 'sequence') {
    if (s.steps.length === 0) return 'Add your first spot to get going.'
    const clicks = s.steps.filter((x) => x.kind === 'click').length
    const keys = s.steps.length - clicks
    what = `Play ${[clicks && plural(clicks, 'click'), keys && plural(keys, 'key press', 'key presses')].filter(Boolean).join(' and ')} in order`
  } else if (s.mode === 'keys') {
    const { combos, intervalMs } = s.keys
    if (combos.length === 0) return 'Choose the keys you want pressed.'
    const shown = combos.slice(0, 4).map(comboLabel).join(', ')
    what = `Press ${combos.length > 4 ? `${shown} and ${combos.length - 4} more` : shown}, one key every ${duration(intervalMs)}`
  } else {
    const { target, point, button, double, intervalMs } = s.single
    if (target === 'point' && !point) return 'Pick the spot you want clicked.'
    const verb = `${double ? 'Double' : button[0].toUpperCase() + button.slice(1)}-click`
    what = `${verb} ${target === 'cursor' ? 'at your pointer' : 'one spot'} every ${duration(intervalMs)}`
  }
  const where = s.multibox.enabled ? ` in ${plural(windows, 'window')}` : ''
  const { kind, count, durationMs } = s.repeat
  const { enabled, from, to, daily } = s.schedule
  const often =
    kind === 'count' ? `, ${plural(count, 'time')}` : kind === 'duration' ? `, for ${longDuration(durationMs)}` : enabled ? '' : ', until you stop it'
  return `${what}${where}${often}${enabled ? `, between ${from} and ${to}${daily ? ' every day' : ''}` : ''}.`
}

export function describeStep(s: Step): string {
  const what =
    s.kind === 'key'
      ? `Press ${comboLabel(s.combo)}`
      : `${s.button[0].toUpperCase() + s.button.slice(1)} ${s.double ? 'double-click' : 'click'} at ${s.x}, ${s.y}`
  return `${what}, then wait ${duration(s.delayMs)}`
}

/** Everything a macro will do, line by line. */
export function describeSteps(c: MacroContent): string[] {
  if (c.mode === 'sequence') return c.steps.map(describeStep)
  return c.mode === 'keys' ? c.keys.combos.map((k) => `Press ${comboLabel(k)}`) : []
}
