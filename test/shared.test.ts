import { UiohookKey } from 'uiohook-napi'
import { describe, expect, it } from 'vitest'
import { summarize } from '../src/shared/summary'
import { comboAccelerator, comboLabel, keyByHook, keyById, KEYS } from '../src/shared/keys'
import { defaultSettings, sanitize } from '../src/shared/settings'

describe('keys', () => {
  it('has no duplicate ids or hook codes', () => {
    expect(new Set(KEYS.map((k) => k.id)).size).toBe(KEYS.length)
    expect(new Set(KEYS.map((k) => k.hook)).size).toBe(KEYS.length)
  })

  it('agrees with the input hook about every key code', () => {
    for (const k of KEYS) {
      const name = k.id.replace(/^(Key|Digit)/, '') as keyof typeof UiohookKey
      expect(UiohookKey[name], k.id).toBe(k.hook)
    }
  })

  it('has a different Mac code for every key', () => {
    expect(new Set(KEYS.map((k) => k.mac)).size).toBe(KEYS.length)
    expect(KEYS.every((k) => Number.isInteger(k.mac))).toBe(true)
  })

  it('treats the numpad with Num Lock off as navigation keys', () => {
    expect(keyByHook(UiohookKey.NumpadHome)?.id).toBe('Home')
    expect(keyByHook(UiohookKey.NumpadArrowUp)?.id).toBe('ArrowUp')
  })

  it('formats combinations', () => {
    const c = { key: 'KeyA', mods: ['shift' as const, 'ctrl' as const] }
    expect(comboLabel(c)).toBe(process.platform === 'darwin' ? 'Cmd + Shift + A' : 'Ctrl + Shift + A')
    expect(comboAccelerator(c)).toBe('CommandOrControl+Shift+A')
    expect(keyById('F12')).toMatchObject({ vk: 0x7b, sym: 0xffc9 })
  })
})

describe('settings', () => {
  it('survives saving and loading', () => {
    const s = defaultSettings()
    s.steps = [
      { id: '1', kind: 'click', x: -5, y: 6, button: 'right', double: true, delayMs: 20, anchor: { x: 1, y: 2, width: 3, height: 4, title: 'T' } },
      { id: '2', kind: 'key', combo: { key: 'KeyA', mods: ['ctrl'] }, delayMs: 30 }
    ]
    expect(sanitize(JSON.parse(JSON.stringify(s)))).toEqual(s)
  })

  it('replaces damaged values with safe ones', () => {
    expect(sanitize(null)).toEqual(defaultSettings())
    const s = sanitize({
      mode: 'nope',
      single: { intervalMs: 0 },
      repeat: { kind: 'count', count: -3 },
      steps: [null, { kind: 'click', x: 'a' }, { kind: 'key', combo: { key: 'Bad' } }, { kind: 'click', x: 1, y: 2, delayMs: NaN }],
      hotkeys: { start: { key: 'Bad' } }
    })
    expect(s.mode).toBe('single')
    expect(s.single.intervalMs).toBe(1)
    expect(s.repeat.count).toBe(1)
    expect(s.steps).toMatchObject([{ kind: 'click', x: 1, y: 2, delayMs: 500 }])
    expect(s.hotkeys.start.key).toBe('F6')
  })
})

describe('summarize', () => {
  it('says what will happen', () => {
    const s = defaultSettings()
    expect(summarize(s, 0)).toBe('Left-click at your pointer every 100 ms, until you stop it.')
    s.mode = 'sequence'
    s.repeat = { kind: 'count', count: 1, durationMs: 1000 }
    s.multibox.enabled = true
    const k = { kind: 'key' as const, combo: { key: 'KeyA', mods: [] }, delayMs: 1 }
    s.steps = [{ ...k, id: '1' }, { ...k, id: '2' }]
    expect(summarize(s, 2)).toBe('Play 2 key presses in order in 2 windows, 1 time.')
    s.multibox.enabled = false
    s.mode = 'keys'
    s.keys = { combos: ['KeyW', 'KeyA'].map((key) => ({ key, mods: [] })), intervalMs: 500 }
    s.repeat = { kind: 'duration', count: 1, durationMs: 5_430_000 }
    expect(summarize(s, 0)).toBe('Press W, A, one key every 500 ms, for 1 h 30 min 30 sec.')
    s.repeat.kind = 'forever'
    s.schedule = { enabled: true, from: '22:00', to: '02:00', daily: true }
    expect(summarize(s, 0)).toBe('Press W, A, one key every 500 ms, between 22:00 and 02:00 every day.')
  })
})
