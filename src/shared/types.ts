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
  kind: 'forever' | 'count'
  count: number
}

export type HotkeyAction = 'start' | 'stop' | 'record' | 'capture' | 'mirror'
export const HOTKEY_ACTIONS: readonly HotkeyAction[] = ['start', 'stop', 'record', 'capture', 'mirror']

export interface Settings {
  mode: 'single' | 'sequence'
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

export interface WindowInfo {
  id: string
  title: string
  app: string
  minimized: boolean
  width: number
  height: number
}

export type Phase = 'idle' | 'countdown' | 'running' | 'recording' | 'picking' | 'capturing'

export interface AppState {
  settings: Settings
  phase: Phase
  /** Seconds left while counting down. */
  countdown: number
  progress: { loop: number; step: number; actions: number }
  mirroring: boolean
  windows: WindowInfo[]
  selected: string[]
  notice: { kind: 'info' | 'error'; text: string } | null
  hotkeyErrors: Partial<Record<HotkeyAction, string>>
  screen: Rect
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
}

export interface OverlayApi {
  picked(): void
  done(): void
  onPins(listener: (pins: (Point & { n: number })[]) => void): void
  onMode(listener: (mode: Settings['mode']) => void): void
}
