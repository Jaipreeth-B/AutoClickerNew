import { describe, expect, it } from 'vitest'
import { Relay } from '../src/main/relay'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** One program with several windows, where keys go to whichever is active, a moment after they are pressed. */
function program(windows: string[], switchMs = 25) {
  const text: Record<string, string> = Object.fromEntries(windows.map((w) => [w, '']))
  const state = { active: windows[0], holding: false, broken: '', slowest: 0 }
  const arrive = (key: string): void => void setTimeout(() => (text[state.active] += key), 3)
  const relay = new Relay({
    hold: (on) => void (state.holding = on),
    async focus(id) {
      if (id === state.broken) return false
      await sleep(2 + Math.random() * switchMs)
      state.active = id
      return true
    },
    key: (_id, combo, down) => void (down && arrive(combo.key)),
    click: (_id, click) => void arrive(`<${click as string}>`),
    sleep
  })
  const press = (key: string, down: boolean): void => {
    const held = state.holding
    if (!held && down) arrive(key)
    relay.key(windows[0], windows.slice(1), { key, mods: [] }, down, held)
  }
  const type = async (letters: string, period: number, hold: number): Promise<void> => {
    for (const key of letters) {
      press(key, true)
      setTimeout(() => press(key, false), hold * (0.8 + Math.random() * 0.4))
      await sleep(period * (0.6 + Math.random() * 0.8))
    }
    await sleep(hold * 1.5)
  }
  const settled = async (): Promise<void> => {
    for (let i = 0; i < 600 && relay.busy; i++) await sleep(5)
    await sleep(30)
  }
  return { text, state, relay, type, settled }
}

const LETTERS = 'the quick brown fox jumps over the lazy dog'

describe('Relay', () => {
  // The last one holds each key past the next one, as fast typists do.
  it.concurrent.each([
    [250, 60], [160, 60], [120, 50], [90, 40], [60, 30], [100, 130]
  ])('gives four windows the same text, typing a key every %i ms', { timeout: 30_000 }, async (period, hold) => {
    const p = program(['a', 'b', 'c', 'd'])
    await p.type(LETTERS, period, hold)
    await p.settled()
    expect(p.text).toEqual({ a: LETTERS, b: LETTERS, c: LETTERS, d: LETTERS })
    expect(p.state).toMatchObject({ active: 'a', holding: false })
  })

  it('keeps clicks and keys in order', async () => {
    const p = program(['a', 'b', 'c'])
    p.relay.click('a', ['b', 'c'], 'field')
    await p.type('hi', 80, 40)
    p.relay.click('a', ['b', 'c'], 'send')
    await p.settled()
    expect(p.text).toEqual({ a: 'hi', b: '<field>hi<send>', c: '<field>hi<send>' })
  })

  it('goes on without a window that cannot be reached', async () => {
    const p = program(['a', 'b', 'c'])
    p.state.broken = 'b'
    await p.type('hi', 100, 40)
    await p.settled()
    expect(p.text).toEqual({ a: 'hi', b: '', c: 'hi' })
  })

  it('stops without losing anything the user typed', async () => {
    const p = program(['a', 'b', 'c'])
    await p.type('hello', 50, 30)
    p.relay.stop()
    await p.settled()
    expect(p.text.a).toBe('hello')
    expect(p.state).toMatchObject({ active: 'a', holding: false })
  })
})
