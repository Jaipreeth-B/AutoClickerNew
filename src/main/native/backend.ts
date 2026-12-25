import type { Combo, Mod } from '../../shared/keys'
import type { MouseButton, Point, Rect, WindowInfo } from '../../shared/types'

export type WindowMouseEvent = Point & { mods?: Mod[] } & (
    | { type: 'down' | 'up'; button: MouseButton; double?: boolean }
    | { type: 'move'; button?: MouseButton }
    | { type: 'wheel'; clicks: number }
  )

/** Everything the app needs from the operating system. Positions are physical screen pixels. */
export interface Backend {
  screen(): Rect
  cursor(): Point

  /** Real input, exactly as if the user did it. */
  moveTo(p: Point): void
  /**
   * macOS spends the first click on an inactive window on activating it. This names the window at a
   * point that has to be activated before a click there counts, or null if none does.
   */
  inactiveAt?(p: Point): string | null
  /** `second` marks the second press of a double-click, which macOS needs to be told. */
  mouse(button: MouseButton, down: boolean, second?: boolean): void
  key(combo: Combo, down: boolean): void
  /** Whether any key of this combination is physically down. */
  isHeld(combo: Combo): boolean

  windows(): WindowInfo[]
  /** The top-level window at a point. `skipOwn` looks through this app's own windows. */
  windowAt(p: Point, skipOwn?: boolean): { id: string; own: boolean } | null
  /**
   * macOS delivers background input to a program, which passes it to the window in use. So it cannot
   * tell two windows of one program apart, and typing would end up twice in the user's own window.
   */
  readonly oneWindowPerProgram?: boolean
  activeWindow(): string | null
  /** Content area in screen pixels, or null if the window is gone. */
  clientRect(id: string): Rect | null
  title(id: string): string
  /** Which running program a window belongs to. Two windows of one browser share theirs. */
  program(id: string): string
  activate(id: string): void
  /** Waits until the window's program answers, which it cannot do while it is still busy with earlier input. */
  answer?(id: string): void

  /** Input delivered to one window without focusing it. Positions are relative to its content area. */
  sendMouse(id: string, event: WindowMouseEvent): void
  sendKey(id: string, combo: Combo, down: boolean): void
  sendMod(id: string, mod: Mod, down: boolean): void

  /** Asks the OS for millisecond timers while clicking. */
  preciseTiming(on: boolean): void
}
