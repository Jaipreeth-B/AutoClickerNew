import type { Combo } from './keys'

export interface Point {
  x: number
  y: number
}

export interface Rect extends Point {
  width: number
  height: number
}

export type MouseButton = 'left' | 'right' | 'middle'

/** Where a point sits inside the window it was picked in, so it can be replayed in other windows. */
export interface Anchor extends Rect {
  title: string
}

export interface ClickStep {
  id: string
  kind: 'click'
  /** Physical screen pixels. */
  x: number
  y: number
  button: MouseButton
  double: boolean
  /** Wait after this step, in milliseconds. */
  delayMs: number
  anchor?: Anchor
}

export interface KeyStep {
  id: string
  kind: 'key'
  combo: Combo
  delayMs: number
}

export type Step = ClickStep | KeyStep

export interface Repeat {
  kind: 'forever' | 'count' | 'duration'
  count: number
  durationMs: number
}

/** Times of day as HH:MM. An end before the start means the next day. */
export interface Schedule {
  enabled: boolean
  from: string
  to: string
  daily: boolean
}

export type HotkeyAction = 'start' | 'stop' | 'record' | 'capture' | 'mirror'
export const HOTKEY_ACTIONS: readonly HotkeyAction[] = ['start', 'stop', 'record', 'capture', 'mirror']

export interface Settings {
  mode: 'single' | 'keys' | 'sequence'
  /** Keys pressed one after the other, wherever the user is typing. */
  keys: { combos: Combo[]; intervalMs: number }
  schedule: Schedule
  single: {
    target: 'cursor' | 'point'
    point: (Point & { anchor?: Anchor }) | null
    button: MouseButton
    double: boolean
    intervalMs: number
  }
  steps: Step[]
  repeat: Repeat
  recordKeys: boolean
  hotkeys: Record<HotkeyAction, Combo>
  /** The saved macro the current clicks came from. */
  openMacro: string | null
  multibox: {
    /** Play the clicks in every ticked window rather than at fixed screen positions. */
    enabled: boolean
    /** background: message the windows directly. focus: bring each to the front and use real input. */
    delivery: 'background' | 'focus'
    /** Stretch positions when windows differ in size. */
    scale: boolean
    mirrorMouse: boolean
    mirrorKeys: boolean
  }
}

/** The part of the settings that a macro keeps: what to click and how often. */
export type MacroContent = Pick<Settings, 'repeat' | 'schedule'> &
  ({ mode: 'single'; single: Settings['single'] } | { mode: 'keys'; keys: Settings['keys'] } | { mode: 'sequence'; steps: Step[] })

export interface Macro {
  id: string
  name: string
  content: MacroContent
  /** The screen it was made on. */
  screen: Rect
}

export interface MacroInfo {
  id: string
  name: string
  summary: string
}

/** What a shared code would do, shown before it is added. */
export interface MacroPreview extends Omit<MacroInfo, 'id'> {
  steps: string[]
  pressesKeys: boolean
  /** Set when it was made on a screen of another size. */
  otherScreen: { from: string; to: string } | null
}

export type SharedResult = { code: string; preview: MacroPreview } | { error: string } | null

export interface WindowInfo {
  id: string
  title: string
  app: string
  minimized: boolean
  width: number
  height: number
}

export type Phase = 'idle' | 'scheduled' | 'countdown' | 'running' | 'recording' | 'picking' | 'capturing'

export interface AppState {
  settings: Settings
  phase: Phase
  /** Seconds left while counting down. */
  countdown: number
  /** When a scheduled run begins, while waiting for it. */
  startsAt: number
  progress: { loop: number; step: number; actions: number }
  mirroring: boolean
  windows: WindowInfo[]
  selected: string[]
  notice: { kind: 'info' | 'error'; text: string } | null
  hotkeyErrors: Partial<Record<HotkeyAction, string>>
  screen: Rect
  macros: MacroInfo[]
  /** The current clicks are worth keeping but are not saved as they are now. */
  unsaved: boolean
}

export interface Api {
  getState(): Promise<AppState>
  onState(listener: (state: AppState) => void): () => void
  save(patch: Partial<Settings>): void
  start(): void
  stop(): void
  record(): void
  pick(): void
  capture(): void
  mirror(): void
  refreshWindows(): void
  toggleWindow(id: string): void
  suspendHotkeys(suspended: boolean): void
  dismissNotice(): void
  /** Saves the current clicks as a new macro. */
  saveMacro(name: string): void
  /** Saves the current clicks over the open macro. */
  updateMacro(): void
  openMacro(id: string): void
  playMacro(id: string): void
  renameMacro(id: string, name: string): void
  deleteMacro(id: string): void
  shareCode(id: string): Promise<string | null>
  copyCode(id: string): void
  exportMacro(id: string): void
  readShared(code: string): Promise<SharedResult>
  /** Null when the user cancels. */
  openShared(): Promise<SharedResult>
  addShared(code: string, fitScreen: boolean): void
}

export interface OverlayApi {
  picked(): void
  done(): void
  onPins(listener: (pins: (Point & { n: number })[]) => void): void
  onMode(listener: (mode: Settings['mode']) => void): void
}
