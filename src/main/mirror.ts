import { placeInWindow } from '../shared/geometry'
import { sameCombo, type Combo, type Mod } from '../shared/keys'
import type { MouseButton, Point, Settings } from '../shared/types'
import type { InputEvent } from './input'
import type { Backend, WindowMouseEvent } from './native/backend'

/**
 * Copies what the user does in one ticked window to all the other ticked windows.
 * Every press is remembered with the windows that received it, so its release always
 * goes to the same ones, even if the focus has moved on. Otherwise keys would stick.
 */
export class Mirror {
  private keys = new Map<string, { combo: Combo; to: string[] }>()
  private mods = new Map<Mod, string[]>()
  private buttons = new Map<MouseButton, { source: string; to: string[] }>()

  constructor(
    private backend: Backend,
    private options: () => {
      windows: string[]
      settings: Settings['multibox']
      ignore: Combo[]
      /** True while a macro is running, whose own clicks must not be copied again. */
      paused: boolean
    }
  ) {}

  handle(e: InputEvent): void {
    const { windows, settings, ignore, paused } = this.options()
    const others = (source: string | null | undefined): string[] =>
      !paused && source && windows.includes(source) ? windows.filter((w) => w !== source) : []

    switch (e.type) {
      case 'moddown': {
        // Alt opens menus and switches windows, so it stays with the window in front.
        if (!settings.mirrorKeys || e.mod === 'alt' || this.mods.has(e.mod)) return
        const to = others(this.backend.activeWindow())
        if (to.length === 0) return
        this.mods.set(e.mod, to)
        for (const w of to) this.backend.sendMod(w, e.mod, true)
        return
      }
      case 'modup':
        for (const w of this.mods.get(e.mod) ?? []) this.backend.sendMod(w, e.mod, false)
        this.mods.delete(e.mod)
        return
      case 'keydown': {
        if (!settings.mirrorKeys || e.meta || e.combo.mods.includes('alt') || ignore.some((c) => sameCombo(c, e.combo))) return
        const to = others(this.backend.activeWindow())
        if (to.length === 0) return
        this.keys.set(e.combo.key, { combo: e.combo, to })
        for (const w of to) this.backend.sendKey(w, e.combo, true)
        return
      }
      case 'keyup': {
        const held = this.keys.get(e.combo.key)
        for (const w of held?.to ?? []) this.backend.sendKey(w, held!.combo, false)
        this.keys.delete(e.combo.key)
        return
      }
      case 'mousedown': {
        if (!settings.mirrorMouse) return
        const source = this.backend.windowAt(e)?.id
        const to = others(source)
        if (!source || to.length === 0) return
        this.buttons.set(e.button, { source, to })
        this.sendMouse(source, to, e, { type: 'down', button: e.button, mods: e.mods })
        return
      }
      case 'mouseup': {
        const held = this.buttons.get(e.button)
        this.buttons.delete(e.button)
        if (held) this.sendMouse(held.source, held.to, e, { type: 'up', button: e.button, mods: e.mods })
        return
      }
      case 'mousemove':
        // Only drags are copied; plain pointer movement would flood the other windows.
        for (const [button, held] of this.buttons) this.sendMouse(held.source, held.to, e, { type: 'move', button })
        return
      case 'wheel': {
        if (!settings.mirrorMouse || e.clicks === 0) return
        const source = this.backend.windowAt(e)?.id
        if (source) this.sendMouse(source, others(source), e, { type: 'wheel', clicks: e.clicks })
      }
    }
  }

  /** Lets go of everything still held in the other windows. */
  release(): void {
    for (const { combo, to } of this.keys.values()) for (const w of to) this.backend.sendKey(w, combo, false)
    for (const [mod, to] of this.mods) for (const w of to) this.backend.sendMod(w, mod, false)
    for (const [button, { source, to }] of this.buttons) this.sendMouse(source, to, this.backend.cursor(), { type: 'up', button })
    this.keys.clear()
    this.mods.clear()
    this.buttons.clear()
  }

  private sendMouse(source: string, to: string[], at: Point, event: DistributiveOmit<WindowMouseEvent, 'x' | 'y'>): void {
    const from = this.backend.clientRect(source)
    if (!from) return
    const inside = { x: at.x - from.x, y: at.y - from.y, width: from.width, height: from.height }
    for (const w of to) {
      const rect = this.backend.clientRect(w)
      if (rect) this.backend.sendMouse(w, { ...event, ...placeInWindow(inside, rect, this.options().settings.scale) })
    }
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
