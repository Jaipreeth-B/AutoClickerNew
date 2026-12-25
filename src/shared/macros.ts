import { defaultSettings, sanitize } from './settings'
import type { Macro, MacroContent, Point, Rect, Settings } from './types'

export const MAX_NAME = 60

export function contentOf(s: Settings): MacroContent {
  const { repeat, schedule } = s
  if (s.mode === 'single') return { mode: s.mode, single: s.single, repeat, schedule }
  if (s.mode === 'keys') return { mode: s.mode, keys: s.keys, repeat, schedule }
  return { mode: s.mode, steps: s.steps, repeat, schedule }
}

/** Full settings for a macro, for code that works with those. */
export const settingsFor = (content: MacroContent): Settings => ({ ...defaultSettings(), ...content })

export const sameContent = (a: MacroContent, b: MacroContent): boolean => JSON.stringify(a) === JSON.stringify(b)

/** True when there is something the user would have to redo. */
export function isWorthKeeping(c: MacroContent): boolean {
  if (c.mode === 'sequence') return c.steps.length > 0
  if (c.mode === 'keys') return c.keys.combos.length > 0
  return c.single.target === 'point' && c.single.point !== null
}

export const cleanName = (name: unknown): string =>
  (typeof name === 'string' ? name.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, MAX_NAME) : '') || 'My macro'

/** Turns loaded or shared data into a valid macro, or null if there is nothing usable in it. */
export function sanitizeMacro(input: unknown): Omit<Macro, 'id'> | null {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const content = contentOf(sanitize(o.content))
  if (!o.content || (content.mode !== 'single' && !isWorthKeeping(content))) return null
  const r = (o.screen && typeof o.screen === 'object' ? o.screen : {}) as Record<string, unknown>
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return { name: cleanName(o.name), content, screen: { x: n(r.x), y: n(r.y), width: n(r.width), height: n(r.height) } }
}

function mapPoints(c: MacroContent, change: <T extends Point>(p: T) => T): MacroContent {
  if (c.mode === 'keys') return c
  if (c.mode === 'sequence') return { ...c, steps: c.steps.map((s) => (s.kind === 'click' ? change(s) : s)) }
  return { ...c, single: { ...c.single, point: c.single.point && change(c.single.point) } }
}

export const sameSize = (a: Rect, b: Rect): boolean => !a.width || !a.height || (a.width === b.width && a.height === b.height)

/** Moves screen positions to the matching place on another screen. */
export function fitToScreen(c: MacroContent, from: Rect, to: Rect): MacroContent {
  if (!from.width || !from.height) return c
  return mapPoints(c, (p) => ({
    ...p,
    x: Math.round(((p.x - from.x) * to.width) / from.width + to.x),
    y: Math.round(((p.y - from.y) * to.height) / from.height + to.y)
  }))
}

/** Window titles can hold names and email addresses, so they are not shared. */
export const withoutTitles = (c: MacroContent): MacroContent =>
  mapPoints(c, (p) => ('anchor' in p && p.anchor ? { ...p, anchor: { ...(p.anchor as object), title: '' } } : p))
