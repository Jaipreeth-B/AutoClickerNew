import { describe, expect, it, vi } from 'vitest'
import { createBackend } from '../src/main/native'
import { buildPlan, runPlan, type Plan } from '../src/main/runner'
import { defaultSettings } from '../src/shared/settings'
import type { ClickStep, KeyStep } from '../src/shared/types'
import { fakeBackend, OWN } from './fake'

const click = (x: number, y: number, extra: Partial<ClickStep> = {}): ClickStep => ({
  id: `${x},${y}`, kind: 'click', x, y, button: 'left', double: false, delayMs: 1, ...extra
})
const key: KeyStep = { id: 'k', kind: 'key', combo: { key: 'KeyA', mods: ['ctrl'] }, delayMs: 1 }
const plan = (p: Partial<Plan>): Plan => ({
  steps: [], followCursor: false, repeat: { kind: 'count', count: 1, durationMs: 1000 }, windows: null, delivery: 'background', scale: true, ...p
})
/** Windows and macOS only have timers fine enough when asked, so ask the way the app does. */
const preciseTiming = process.platform === 'linux' ? null : createBackend().preciseTiming
const gapsOf = (times: number[]): number[] => times.slice(1).map((t, i) => t - times[i])
const input = (log: string[]): string[] => log.filter((l) => !l.startsWith('timing'))
const run = (p: Plan, f: ReturnType<typeof fakeBackend>, signal = new AbortController().signal) => runPlan(p, f.backend, signal, () => {})

describe('runPlan on the screen', () => {
  it('plays the steps in order and loops the whole list', async () => {
    const f = fakeBackend()
    const result = await run(plan({ steps: [click(1, 2), click(3, 4, { button: 'right' }), key], repeat: { kind: 'count', count: 2, durationMs: 1000 } }), f)
    const once = ['left down 1,2', 'left up 1,2', 'right down 3,4', 'right up 3,4', 'key ctrl+KeyA down', 'key ctrl+KeyA up']
    expect(input(f.log)).toEqual([...once, ...once])
    expect(result.reason).toBe('finished')
  })

  it('double-clicks', async () => {
    const f = fakeBackend()
    await run(plan({ steps: [click(1, 2, { double: true })] }), f)
    expect(input(f.log)).toEqual(['left down 1,2', 'left up 1,2', 'left down 1,2', 'left up 1,2'])
  })

  it('clicks at the pointer without moving it when following the cursor', async () => {
    const f = fakeBackend()
    f.state.cursor = { x: 77, y: 88 }
    await run(plan({ steps: [click(1, 2)], followCursor: true }), f)
    expect(input(f.log)).toEqual(['left down 77,88', 'left up 77,88'])
  })

  it('repeats forever until stopped, promptly and without leaving a button down', async () => {
    const f = fakeBackend()
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 80)
    const started = performance.now()
    const result = await run(plan({ steps: [click(1, 2, { delayMs: 60_000 })], repeat: { kind: 'forever', count: 1, durationMs: 1000 } }), f, stop.signal)
    expect(result.reason).toBe('stopped')
    expect(performance.now() - started).toBeLessThan(1000)
    expect(input(f.log)).toEqual(['left down 1,2', 'left up 1,2'])
    expect(f.log.at(-1)).toBe('timing false')
  })

  it('waits for the window to be ready where the first click would be lost', async () => {
    const f = fakeBackend({ a: { x: 0, y: 0, width: 50, height: 50 } })
    f.backend.inactiveAt = () => (f.state.active === 'a' ? null : 'a')
    f.backend.activate = () => {
      f.log.push('activate')
      setTimeout(() => {
        f.log.push('active')
        f.state.active = 'a'
      }, 120)
    }
    await run(plan({ steps: [click(1, 2), click(3, 4)] }), f)
    expect(input(f.log)).toEqual(['activate', 'active', 'left down 1,2', 'left up 1,2', 'left down 3,4', 'left up 3,4'])
  })

  it('never clicks its own window', async () => {
    const f = fakeBackend({ [OWN]: { x: 0, y: 0, width: 50, height: 50 } })
    const result = await run(plan({ steps: [click(10, 10), click(100, 100)] }), f)
    expect(input(f.log)).toEqual(['left down 100,100', 'left up 100,100'])
    expect(result.skippedOwn).toBe(1)
  })

  it('keeps the average pace', async () => {
    const f = fakeBackend()
    if (preciseTiming) f.backend.preciseTiming = preciseTiming
    const times: number[] = []
    f.backend.mouse = (_button, down) => void (down && times.push(performance.now()))
    await run(plan({ steps: [click(1, 1, { delayMs: 10 })], repeat: { kind: 'count', count: 60, durationMs: 1000 } }), f)
    // The typical gap, not the total: a shared test computer sometimes stops for a moment, which says
    // nothing about the app. It is a little shorter than 10 while the app makes up for such a stop.
    const typical = gapsOf(times).sort((a, b) => a - b)[Math.floor(times.length / 2)]
    expect(typical).toBeGreaterThan(7)
    expect(typical).toBeLessThan(12)
  })

  it('makes up for a hiccup without a burst', async () => {
    // On a simulated clock, so that the speed of the test computer does not matter.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'performance', 'Date'] })
    try {
      const f = fakeBackend()
      const times: number[] = []
      f.backend.mouse = (_button, down) => {
        if (!down) return
        times.push(performance.now())
        // The computer is busy for a moment.
        if (times.length === 5) vi.advanceTimersByTime(80)
      }
      let done = false
      const running = run(plan({ steps: [click(1, 1, { delayMs: 20 })], repeat: { kind: 'count', count: 50, durationMs: 1000 } }), f).then(() => (done = true))
      while (!done) await vi.advanceTimersByTimeAsync(1)
      await running
      expect(times).toHaveLength(50)
      expect(times[49] - times[0]).toBeLessThanOrEqual(49 * 20 + 2)
      expect(Math.min(...gapsOf(times))).toBeGreaterThanOrEqual(10)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('runPlan in several windows', () => {
  const windows = () => ({
    a: { x: 0, y: 0, width: 100, height: 100 },
    b: { x: 200, y: 0, width: 100, height: 100 },
    big: { x: 0, y: 500, width: 200, height: 400 }
  })
  const anchor = { x: 10, y: 20, width: 100, height: 100, title: '' }

  it('sends each step to every window in the background', async () => {
    const f = fakeBackend(windows())
    await run(plan({ steps: [click(10, 20, { anchor }), key], windows: ['a', 'b'] }), f)
    expect(input(f.log)).toEqual([
      'a: left down 10,20', 'b: left down 10,20', 'a: left up 10,20', 'b: left up 10,20',
      'a: key ctrl+KeyA down', 'b: key ctrl+KeyA down', 'a: key ctrl+KeyA up', 'b: key ctrl+KeyA up'
    ])
  })

  it('clicks windows of one program in turn', async () => {
    const f = fakeBackend(windows())
    f.state.programs = { a: 'browser', b: 'browser' }
    await run(plan({ steps: [click(10, 20, { anchor })], windows: ['a', 'b'] }), f)
    expect(input(f.log)).toEqual(['a: left down 10,20', 'a: left up 10,20', 'b: left down 10,20', 'b: left up 10,20'])
  })

  it('uses real input where background input could reach the wrong window', async () => {
    const f = fakeBackend(windows())
    f.state.programs = { a: 'browser', b: 'browser' }
    Object.assign(f.backend, { oneWindowPerProgram: true })
    await run(plan({ steps: [click(10, 20, { anchor })], windows: ['a', 'b'] }), f)
    expect(input(f.log)).toEqual(['left down 10,20', 'left up 10,20', 'left down 210,20', 'left up 210,20'])
  })

  it('scales positions to the window size only when asked', async () => {
    const f = fakeBackend(windows())
    await run(plan({ steps: [click(10, 20, { anchor })], windows: ['big'] }), f)
    await run(plan({ steps: [click(10, 20, { anchor })], windows: ['big'], scale: false }), f)
    expect(input(f.log)).toEqual(['big: left down 20,80', 'big: left up 20,80', 'big: left down 10,20', 'big: left up 10,20'])
  })

  it('brings each window to the front and clicks for real in focus mode', async () => {
    const f = fakeBackend(windows())
    await run(plan({ steps: [click(10, 20, { anchor })], windows: ['a', 'b'], delivery: 'focus' }), f)
    expect(input(f.log)).toEqual(['left down 10,20', 'left up 10,20', 'left down 210,20', 'left up 210,20'])
  })

  it('asks again when a window is slow or loses the focus at first', async () => {
    const f = fakeBackend(windows())
    let asked = 0
    f.backend.activate = (id) => void (++asked === 2 && (f.state.active = id))
    const result = await run(plan({ steps: [click(10, 20, { anchor })], windows: ['a'], delivery: 'focus' }), f)
    expect(input(f.log)).toEqual(['left down 10,20', 'left up 10,20'])
    expect(result.notInFront).toBe(0)
  })

  it('sends no real input when a window refuses to come to the front', async () => {
    const f = fakeBackend(windows())
    f.state.refuseFocus.add('a')
    const result = await run(plan({ steps: [key], windows: ['a'], delivery: 'focus' }), f)
    expect(input(f.log)).toEqual([])
    expect(result.notInFront).toBe(1)
  })

  it('stops when all windows are gone', async () => {
    const f = fakeBackend(windows())
    const p = plan({ steps: [click(10, 20, { anchor, delayMs: 5 })], windows: ['a'], repeat: { kind: 'forever', count: 1, durationMs: 1000 } })
    setTimeout(() => delete (f.windows as Record<string, unknown>).a, 30)
    expect((await run(p, f)).reason).toBe('windows-closed')
  })
})

describe('runs with an end', () => {
  const forever = { count: 1, durationMs: 150 }

  it('stops after the chosen duration, even during a long wait', async () => {
    const f = fakeBackend()
    const started = performance.now()
    const result = await run(plan({ steps: [click(1, 2, { delayMs: 60_000 })], repeat: { kind: 'duration', ...forever } }), f)
    expect(result.reason).toBe('finished')
    expect(performance.now() - started).toBeGreaterThan(140)
    expect(performance.now() - started).toBeLessThan(600)
  })

  it('stops at the scheduled end, whichever way it repeats', async () => {
    for (const kind of ['forever', 'count', 'duration'] as const) {
      const f = fakeBackend()
      const repeat = { kind, count: 1_000_000, durationMs: 60_000 }
      const result = await run(plan({ steps: [click(1, 2, { delayMs: 20 })], repeat, until: Date.now() + 100 }), f)
      expect(result.reason).toBe('finished')
      expect(input(f.log).length).toBeGreaterThan(4)
      expect(input(f.log).length).toBeLessThan(16)
    }
  })

  it('does not press keys in its own window', async () => {
    const f = fakeBackend()
    f.state.active = OWN
    f.state.programs = { [OWN]: String(process.pid) }
    const result = await run(plan({ steps: [key] }), f)
    expect(input(f.log)).toEqual([])
    expect(result.skippedOwn).toBe(1)
  })
})

describe('buildPlan', () => {
  it('presses the chosen keys in turn', () => {
    const s = defaultSettings()
    const keys = { combos: [{ key: 'KeyW', mods: [] }, { key: 'KeyA', mods: [] }], intervalMs: 40 }
    expect(buildPlan({ ...s, mode: 'keys', keys }, [])).toMatchObject({ steps: [{ combo: keys.combos[0], delayMs: 40 }, { combo: keys.combos[1], delayMs: 40 }] })
    expect(buildPlan({ ...s, mode: 'keys' }, [])).toHaveProperty('error')
  })

  it("refuses to press the app's own hotkeys", () => {
    const s = defaultSettings()
    const f7 = { key: 'F7', mods: [] }
    expect(buildPlan({ ...s, mode: 'keys', keys: { combos: [f7], intervalMs: 40 } }, [])).toMatchObject({ error: expect.stringContaining('F7') })
    expect(buildPlan({ ...s, mode: 'sequence', steps: [{ ...key, combo: f7 }] }, [])).toHaveProperty('error')
  })

  it('explains what is missing', () => {
    const s = defaultSettings()
    expect(buildPlan({ ...s, mode: 'sequence' }, [])).toHaveProperty('error')
    expect(buildPlan({ ...s, single: { ...s.single, target: 'point' } }, [])).toHaveProperty('error')
    expect(buildPlan({ ...s, multibox: { ...s.multibox, enabled: true } }, [])).toHaveProperty('error')
    expect(buildPlan(s, ['a'])).toMatchObject({ windows: null, followCursor: true })
  })
})
