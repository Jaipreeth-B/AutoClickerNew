import { sameCombo, type Combo } from '../shared/keys'
import { DEFAULT_DELAY, MAX_DELAY, MIN_DELAY } from '../shared/settings'
import type { Anchor, Point, Step } from '../shared/types'
import type { InputEvent } from './input'
import type { Backend } from './native/backend'

/** Describes a screen point relative to the window underneath it. */
export function anchorAt(backend: Backend, p: Point): Anchor | undefined {
  const w = backend.windowAt(p, true)
  const r = w && backend.clientRect(w.id)
  if (!w || !r) return undefined
  return { x: p.x - r.x, y: p.y - r.y, width: r.width, height: r.height, title: backend.title(w.id) }
}

/** Turns live input into steps, keeping the user's own timing between them. */
export class Recorder {
  readonly steps: Step[] = []
  private lastTime = 0
  private held = new Set<string>()

  constructor(
    private backend: Backend,
    private options: { recordKeys: boolean; ignore: Combo[]; newId: () => string }
  ) {}

  /** Returns true when a step was added. */
  handle(e: InputEvent): boolean {
    if (e.type === 'mousedown') {
      const at = { x: e.x, y: e.y }
      if (this.backend.windowAt(at)?.own) return false
      const anchor = anchorAt(this.backend, at)
      this.add({ id: this.options.newId(), kind: 'click', ...at, button: e.button, double: false, delayMs: DEFAULT_DELAY, ...(anchor && { anchor }) }, e.time)
      return true
    }
    if (e.type === 'keyup') this.held.delete(e.combo.key)
    if (e.type === 'keydown' && this.options.recordKeys) {
      if (this.held.has(e.combo.key) || e.meta || this.options.ignore.some((c) => sameCombo(c, e.combo))) return false
      this.held.add(e.combo.key)
      this.add({ id: this.options.newId(), kind: 'key', combo: e.combo, delayMs: DEFAULT_DELAY }, e.time)
      return true
    }
    return false
  }

  private add(step: Step, time: number): void {
    const previous = this.steps.at(-1)
    if (previous) previous.delayMs = Math.min(MAX_DELAY, Math.max(MIN_DELAY, Math.round(time - this.lastTime)))
    this.lastTime = time
    this.steps.push(step)
  }
}
