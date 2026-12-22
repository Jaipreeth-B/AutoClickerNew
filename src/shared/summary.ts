import { comboLabel } from './keys'
import type { Settings, Step } from './types'

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

export function duration(ms: number): string {
  if (ms >= 60_000 && ms % 6000 === 0) return `${ms / 60_000} min`
  if (ms >= 1000 && ms % 100 === 0) return `${ms / 1000} sec`
  return `${ms} ms`
}

/** One plain sentence that says exactly what Start will do. */
export function summarize(s: Settings, windows: number): string {
  let what: string
  if (s.mode === 'sequence') {
    if (s.steps.length === 0) return 'Add your first spot to get going.'
    const clicks = s.steps.filter((x) => x.kind === 'click').length
    const keys = s.steps.length - clicks
    what = `Play ${[clicks && plural(clicks, 'click'), keys && plural(keys, 'key press', 'key presses')].filter(Boolean).join(' and ')} in order`
  } else {
    const { target, point, button, double, intervalMs } = s.single
    if (target === 'point' && !point) return 'Pick the spot you want clicked.'
    const verb = `${double ? 'Double' : button[0].toUpperCase() + button.slice(1)}-click`
    what = `${verb} ${target === 'cursor' ? 'at your pointer' : 'one spot'} every ${duration(intervalMs)}`
  }
  const where = s.multibox.enabled ? ` in ${plural(windows, 'window')}` : ''
  const often = s.repeat.kind === 'forever' ? ', until you stop it' : `, ${plural(s.repeat.count, 'time')}`
  return `${what}${where}${often}.`
}

export function describeStep(s: Step): string {
  const what =
    s.kind === 'key'
      ? `Press ${comboLabel(s.combo)}`
      : `${s.button[0].toUpperCase() + s.button.slice(1)} ${s.double ? 'double-click' : 'click'} at ${s.x}, ${s.y}`
  return `${what}, then wait ${duration(s.delayMs)}`
}
