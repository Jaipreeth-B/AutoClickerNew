import { describe, expect, it } from 'vitest'
import type { InputEvent } from '../src/main/input'
import { Mirror } from '../src/main/mirror'
import { Recorder } from '../src/main/recorder'
import type { Combo, Mod } from '../src/shared/keys'
import { defaultSettings } from '../src/shared/settings'
import { fakeBackend, OWN } from './fake'

const windows = () => ({
  a: { x: 0, y: 0, width: 100, height: 100 },
  b: { x: 200, y: 0, width: 200, height: 200 },
  other: { x: 0, y: 500, width: 100, height: 100 }
})
const key = (type: 'keydown' | 'keyup', code: string, mods: Mod[] = [], time = 0): InputEvent => ({ type, combo: { key: code, mods }, meta: false, time })
const mouse = (type: 'mousedown' | 'mouseup', x: number, y: number, time = 0): InputEvent => ({ type, button: 'left', x, y, mods: [], time })
const F6: Combo = { key: 'F6', mods: [] }

describe('Mirror', () => {
  const setup = () => {
    const f = fakeBackend(windows())
    const options = { windows: ['a', 'b'], settings: defaultSettings().multibox, ignore: [F6], paused: false }
    return { ...f, options, mirror: new Mirror(f.backend, () => options) }
  }

  it('copies keys from the active window to the others, but not hotkeys or Alt combinations', () => {
    const { mirror, log, state } = setup()
    state.active = 'a'
    mirror.handle(key('keydown', 'KeyW'))
    mirror.handle(key('keyup', 'KeyW'))
    mirror.handle(key('keydown', 'F6'))
    mirror.handle(key('keydown', 'F4', ['alt']))
    expect(log).toEqual(['b: key KeyW down', 'b: key KeyW up'])
  })

  it('ignores windows that are not ticked', () => {
    const { mirror, log, state } = setup()
    state.active = 'other'
    mirror.handle(key('keydown', 'KeyW'))
    mirror.handle(mouse('mousedown', 10, 510))
    expect(log).toEqual([])
  })

  it('releases a key where it was pressed, even after the focus moved', () => {
    const { mirror, log, state } = setup()
    state.active = 'a'
    mirror.handle(key('keydown', 'KeyW'))
    state.active = 'other'
    mirror.handle(key('keyup', 'KeyW'))
    expect(log).toEqual(['b: key KeyW down', 'b: key KeyW up'])
  })

  it('lets go of everything when mirroring stops', () => {
    const { mirror, log, state } = setup()
    state.active = 'a'
    mirror.handle({ type: 'moddown', mod: 'shift' })
    mirror.handle(key('keydown', 'KeyW', ['shift']))
    log.length = 0
    mirror.release()
    mirror.release()
    expect(log.sort()).toEqual(['b: key shift+KeyW up', 'b: shift up'])
  })

  it('copies clicks and drags, scaled to the other window', () => {
    const { mirror, log } = setup()
    mirror.handle({ type: 'mousemove', x: 5, y: 5 })
    mirror.handle(mouse('mousedown', 10, 20))
    mirror.handle({ type: 'mousemove', x: 30, y: 20 })
    mirror.handle(mouse('mouseup', 30, 20))
    mirror.handle({ type: 'wheel', x: 10, y: 10, clicks: -1 })
    expect(log).toEqual(['b: left down 20,40', 'b: left move 60,40', 'b: left up 60,40', 'b: wheel 20,20'])
  })

  it('clicks windows of one program in turn, after the button is up', async () => {
    const { mirror, log, state, options } = setup()
    options.windows = ['a', 'b', 'other']
    state.programs = { a: 'browser', b: 'browser' }
    mirror.handle(mouse('mousedown', 10, 20))
    expect(log).toEqual(['other: left down 10,20'])
    mirror.handle(mouse('mouseup', 10, 20))
    await new Promise((r) => setTimeout(r, 60))
    expect(log).toEqual(['other: left down 10,20', 'other: left up 10,20', 'b: left down 20,40', 'b: left up 20,40'])
  })

  it('keeps to one window of each program where the system cannot tell them apart', () => {
    const { mirror, log, state, options, backend } = setup()
    options.windows = ['a', 'b', 'other']
    state.programs = { a: 'browser', b: 'browser' }
    Object.assign(backend, { oneWindowPerProgram: true })
    state.active = 'a'
    mirror.handle(key('keydown', 'KeyW'))
    mirror.handle(key('keyup', 'KeyW'))
    expect(log).toEqual(['other: key KeyW down', 'other: key KeyW up'])
  })

  it('copies nothing while a macro runs, and respects the switches', () => {
    const { mirror, log, state, options } = setup()
    state.active = 'a'
    options.paused = true
    mirror.handle(key('keydown', 'KeyW'))
    mirror.handle(mouse('mousedown', 10, 20))
    options.paused = false
    options.settings = { ...options.settings, mirrorKeys: false, mirrorMouse: false }
    mirror.handle(key('keydown', 'KeyW'))
    mirror.handle(mouse('mousedown', 10, 20))
    expect(log).toEqual([])
  })
})

describe('Recorder', () => {
  const setup = (recordKeys: boolean) => {
    const f = fakeBackend({ [OWN]: { x: 800, y: 0, width: 50, height: 50 }, ...windows() })
    let n = 0
    return new Recorder(f.backend, { recordKeys, ignore: [F6], newId: () => `id${n++}` })
  }

  it('keeps the order, timing and place inside the window', () => {
    const r = setup(false)
    r.handle(mouse('mousedown', 210, 20, 1000))
    r.handle(mouse('mouseup', 210, 20, 1050))
    r.handle(mouse('mousedown', 5, 6, 1700))
    expect(r.steps).toMatchObject([
      { x: 210, y: 20, delayMs: 700, anchor: { x: 10, y: 20, width: 200, height: 200, title: 'Title b' } },
      { x: 5, y: 6, delayMs: 500 }
    ])
  })

  it('skips clicks on AutoClicker itself', () => {
    const r = setup(false)
    expect(r.handle(mouse('mousedown', 810, 10))).toBe(false)
  })

  it('records keys only when asked, without repeats or hotkeys', () => {
    const off = setup(false)
    off.handle(key('keydown', 'KeyA'))
    expect(off.steps).toEqual([])

    const on = setup(true)
    on.handle(key('keydown', 'KeyA', ['ctrl'], 0))
    on.handle(key('keydown', 'KeyA', ['ctrl'], 30))
    on.handle(key('keyup', 'KeyA', [], 60))
    on.handle(key('keydown', 'F6', [], 70))
    on.handle(key('keydown', 'KeyA', [], 90))
    expect(on.steps).toMatchObject([
      { kind: 'key', combo: { key: 'KeyA', mods: ['ctrl'] }, delayMs: 90 },
      { kind: 'key', combo: { key: 'KeyA', mods: [] } }
    ])
  })
})
