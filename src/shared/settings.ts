import { keyById, MODS, type Combo } from './keys'
import { HOTKEY_ACTIONS, type Anchor, type MouseButton, type Point, type Settings, type Step } from './types'

export const MIN_DELAY = 1
export const MAX_DELAY = 24 * 60 * 60 * 1000
export const DEFAULT_DELAY = 500

export function defaultSettings(): Settings {
  return {
    mode: 'single',
    single: { target: 'cursor', point: null, button: 'left', double: false, intervalMs: 100 },
    keys: { combos: [], intervalMs: 500 },
    steps: [],
    repeat: { kind: 'forever', count: 10, durationMs: 10 * 60_000 },
    schedule: { enabled: false, from: '09:00', to: '17:00', daily: false },
    recordKeys: false,
    hotkeys: {
      start: { key: 'F6', mods: [] },
      stop: { key: 'F7', mods: [] },
      record: { key: 'F8', mods: [] },
      capture: { key: 'F9', mods: [] },
      mirror: { key: 'F10', mods: [] }
    },
    openMacro: null,
    multibox: { enabled: false, delivery: 'background', scale: true, mirrorMouse: true, mirrorKeys: true }
  }
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d)
const int = (v: unknown, d: number, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d
const oneOf = <T extends string>(v: unknown, options: readonly T[], d: T): T => (options.includes(v as T) ? (v as T) : d)
const buttons: readonly MouseButton[] = ['left', 'right', 'middle']
const COORD = 1_000_000
const MAX_KEYS = 200
const time = (v: unknown, d: string): string => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d)

function combo(v: unknown): Combo | null {
  const o = obj(v)
  if (typeof o.key !== 'string' || !keyById(o.key)) return null
  const mods = Array.isArray(o.mods) ? o.mods : []
  return { key: o.key, mods: MODS.filter((m) => mods.includes(m)) }
}

function anchor(v: unknown): Anchor | undefined {
  const o = obj(v)
  if (typeof o.x !== 'number' || typeof o.y !== 'number') return undefined
  return {
    x: int(o.x, 0, -COORD, COORD),
    y: int(o.y, 0, -COORD, COORD),
    width: int(o.width, 0, 0, COORD),
    height: int(o.height, 0, 0, COORD),
    title: typeof o.title === 'string' ? o.title : ''
  }
}

function point(v: unknown): (Point & { anchor?: Anchor }) | null {
  const o = obj(v)
  if (typeof o.x !== 'number' || typeof o.y !== 'number') return null
  const a = anchor(o.anchor)
  return { x: int(o.x, 0, -COORD, COORD), y: int(o.y, 0, -COORD, COORD), ...(a ? { anchor: a } : {}) }
}

function step(v: unknown, index: number): Step | null {
  const o = obj(v)
  const id = typeof o.id === 'string' && o.id ? o.id : `step-${index}`
  const delayMs = int(o.delayMs, DEFAULT_DELAY, MIN_DELAY, MAX_DELAY)
  if (o.kind === 'key') {
    const c = combo(o.combo)
    return c && { id, kind: 'key', combo: c, delayMs }
  }
  const p = point(o)
  return p && { id, kind: 'click', ...p, button: oneOf(o.button, buttons, 'left'), double: bool(o.double, false), delayMs }
}

/** Turns anything (a saved file, a partial update) into valid settings. */
export function sanitize(input: unknown): Settings {
  const d = defaultSettings()
  const o = obj(input)
  const single = obj(o.single)
  const repeat = obj(o.repeat)
  const hotkeys = obj(o.hotkeys)
  const keys = obj(o.keys)
  const schedule = obj(o.schedule)
  const multibox = obj(o.multibox)
  return {
    mode: oneOf(o.mode, ['single', 'keys', 'sequence'], d.mode),
    single: {
      target: oneOf(single.target, ['cursor', 'point'], d.single.target),
      point: point(single.point),
      button: oneOf(single.button, buttons, 'left'),
      double: bool(single.double, false),
      intervalMs: int(single.intervalMs, d.single.intervalMs, MIN_DELAY, MAX_DELAY)
    },
    keys: {
      combos: (Array.isArray(keys.combos) ? keys.combos : []).map(combo).filter((c): c is Combo => c !== null).slice(0, MAX_KEYS),
      intervalMs: int(keys.intervalMs, d.keys.intervalMs, MIN_DELAY, MAX_DELAY)
    },
    steps: (Array.isArray(o.steps) ? o.steps : []).map(step).filter((s): s is Step => s !== null),
    repeat: {
      kind: oneOf(repeat.kind, ['forever', 'count', 'duration'], 'forever'),
      count: int(repeat.count, d.repeat.count, 1, 1_000_000),
      durationMs: int(repeat.durationMs, d.repeat.durationMs, 1000, MAX_DELAY)
    },
    schedule: {
      enabled: bool(schedule.enabled, false),
      from: time(schedule.from, d.schedule.from),
      to: time(schedule.to, d.schedule.to),
      daily: bool(schedule.daily, false)
    },
    recordKeys: bool(o.recordKeys, false),
    hotkeys: Object.fromEntries(HOTKEY_ACTIONS.map((a) => [a, combo(hotkeys[a]) ?? d.hotkeys[a]])) as Settings['hotkeys'],
    openMacro: typeof o.openMacro === 'string' ? o.openMacro : null,
    multibox: {
      enabled: bool(multibox.enabled, false),
      delivery: oneOf(multibox.delivery, ['background', 'focus'], 'background'),
      scale: bool(multibox.scale, true),
      mirrorMouse: bool(multibox.mirrorMouse, true),
      mirrorKeys: bool(multibox.mirrorKeys, true)
    }
  }
}
