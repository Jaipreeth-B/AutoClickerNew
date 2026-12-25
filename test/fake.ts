import type { Combo } from '../src/shared/keys'
import type { Rect } from '../src/shared/types'
import type { Backend } from '../src/main/native/backend'
import { contains } from '../src/shared/geometry'

export const OWN = 'own'

/** An in-memory desktop that logs all input it receives. */
export function fakeBackend(windows: Record<string, Rect> = {}) {
  const log: string[] = []
  const name = (c: Combo): string => [...c.mods, c.key].join('+')
  const state = { cursor: { x: 0, y: 0 }, active: null as string | null, refuseFocus: new Set<string>(), programs: {} as Record<string, string> }
  const backend: Backend = {
    screen: () => ({ x: 0, y: 0, width: 1000, height: 1000 }),
    cursor: () => ({ ...state.cursor }),
    moveTo: (p) => void (state.cursor = { x: p.x, y: p.y }),
    mouse: (b, down) => void log.push(`${b} ${down ? 'down' : 'up'} ${state.cursor.x},${state.cursor.y}`),
    key: (c, down) => void log.push(`key ${name(c)} ${down ? 'down' : 'up'}`),
    isHeld: () => false,
    windows: () => [],
    windowAt(p, skipOwn) {
      const id = Object.keys(windows).find((w) => contains(windows[w], p) && !(skipOwn && w === OWN))
      return id ? { id, own: id === OWN } : null
    },
    activeWindow: () => state.active,
    clientRect: (id) => windows[id] ?? null,
    title: (id) => `Title ${id}`,
    program: (id) => state.programs[id] ?? id,
    activate: (id) => void (state.refuseFocus.has(id) || (state.active = id)),
    sendMouse: (id, e) => void log.push(`${id}: ${'button' in e && e.button ? `${e.button} ` : ''}${e.type} ${e.x},${e.y}`),
    sendKey: (id, c, down) => void log.push(`${id}: key ${name(c)} ${down ? 'down' : 'up'}`),
    sendMod: (id, m, down) => void log.push(`${id}: ${m} ${down ? 'down' : 'up'}`),
    preciseTiming: (on) => void log.push(`timing ${on}`)
  }
  return { backend, log, state, windows }
}
