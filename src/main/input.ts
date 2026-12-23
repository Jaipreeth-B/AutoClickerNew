import { uIOhook, type UiohookKeyboardEvent, type UiohookMouseEvent, type UiohookWheelEvent } from 'uiohook-napi'
import { IS_MAC, keyByHook, modByHook, type Combo, type Mod } from '../shared/keys'
import type { MouseButton, Point } from '../shared/types'

/** What the user physically does, wherever the focus is. */
export type InputEvent =
  | ({ type: 'mousedown' | 'mouseup'; button: MouseButton; mods: Mod[]; time: number } & Point)
  | ({ type: 'mousemove' } & Point)
  | ({ type: 'wheel'; clicks: number } & Point)
  /** `meta` is the system key we do not support: Windows on a PC, Control on a Mac. */
  | { type: 'keydown' | 'keyup'; combo: Combo; meta: boolean; time: number }
  | { type: 'moddown' | 'modup'; mod: Mod }

type Raw = { altKey: boolean; ctrlKey: boolean; shiftKey: boolean; metaKey: boolean }
const mods = (e: Raw): Mod[] => [
  ...((IS_MAC ? e.metaKey : e.ctrlKey) ? (['ctrl'] as const) : []),
  ...(e.shiftKey ? (['shift'] as const) : []),
  ...(e.altKey ? (['alt'] as const) : [])
]
const BUTTONS: Record<number, MouseButton> = { 1: 'left', 2: 'right', 3: 'middle' }

/** Runs the global input hook only while something is listening. */
export class InputHook {
  private listeners = new Set<(e: InputEvent) => void>()

  constructor() {
    const mouse = (type: 'mousedown' | 'mouseup') => (e: UiohookMouseEvent) => {
      const button = BUTTONS[e.button as number]
      if (button) this.emit({ type, button, x: e.x, y: e.y, mods: mods(e), time: performance.now() })
    }
    const key = (dir: 'down' | 'up') => (e: UiohookKeyboardEvent) => {
      const mod = modByHook(e.keycode)
      if (mod) return this.emit({ type: `mod${dir}`, mod })
      const def = keyByHook(e.keycode)
      if (def) this.emit({ type: `key${dir}`, combo: { key: def.id, mods: mods(e) }, meta: IS_MAC ? e.ctrlKey : e.metaKey, time: performance.now() })
    }
    uIOhook.on('mousedown', mouse('mousedown'))
    uIOhook.on('mouseup', mouse('mouseup'))
    uIOhook.on('mousemove', (e) => this.emit({ type: 'mousemove', x: e.x, y: e.y }))
    // The hook reports a positive rotation when scrolling down; we use positive for up.
    uIOhook.on('wheel', (e: UiohookWheelEvent) => this.emit({ type: 'wheel', x: e.x, y: e.y, clicks: -Math.sign(e.rotation) }))
    uIOhook.on('keydown', key('down'))
    uIOhook.on('keyup', key('up'))
  }

  listen(listener: (e: InputEvent) => void): () => void {
    if (this.listeners.size === 0) uIOhook.start()
    this.listeners.add(listener)
    return () => {
      if (this.listeners.delete(listener) && this.listeners.size === 0) uIOhook.stop()
    }
  }

  private emit(e: InputEvent): void {
    for (const l of [...this.listeners]) l(e)
  }
}
