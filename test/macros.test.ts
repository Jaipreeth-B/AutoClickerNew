import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decode, encode } from '../src/main/codec'
import { MacroLibrary, previewShared } from '../src/main/library'
import { MOD_KEYS } from '../src/shared/keys'
import type { MacroContent } from '../src/shared/types'

const screen = { x: 0, y: 0, width: 1000, height: 500 }
const content: MacroContent = {
  mode: 'sequence',
  schedule: { enabled: false, from: '09:00', to: '17:00', daily: false },
  repeat: { kind: 'count', count: 3, durationMs: 1000 },
  steps: [
    { id: '1', kind: 'click', x: 100, y: 50, button: 'left', double: false, delayMs: 20, anchor: { x: 1, y: 2, width: 3, height: 4, title: 'Inbox - me@example.com' } },
    { id: '2', kind: 'key', combo: { key: 'KeyV', mods: ['ctrl'] }, delayMs: 30 }
  ]
}
const newFile = (): string => join(mkdtempSync(join(tmpdir(), 'macros-')), 'macros.dat')

describe('codec', () => {
  it('reads back what it wrote, even when a chat app wrapped the lines', () => {
    const code = encode('macro', { hello: 'wörld' })
    expect(decode('macro', ` ${code.replace(/(.{20})/g, '$1\n')} `)).toEqual({ hello: 'wörld' })
  })

  it('hides the content and never repeats a code', () => {
    const [a, b] = [encode('macro', { name: 'secret' }), encode('macro', { name: 'secret' })]
    expect(a).not.toBe(b)
    expect(Buffer.from(a.slice(5), 'base64url').toString('latin1')).not.toContain('secret')
  })

  it('rejects changed, cut off, foreign and wrong-kind text', () => {
    const code = encode('macro', { a: 1 })
    const changed = code.slice(0, 40) + (code[40] === 'A' ? 'B' : 'A') + code.slice(41)
    for (const bad of [changed, code.slice(0, -4), 'ACM1.', 'ACM1.abc', 'hello', '', encode('library', { a: 1 })]) {
      expect(() => decode('macro', bad), bad).toThrow(/macro code/)
    }
  })
})

describe('MacroLibrary', () => {
  it('keeps many macros between sessions, encrypted on disk', () => {
    const file = newFile()
    const library = new MacroLibrary(file)
    const first = library.add({ name: 'Morning', content, screen })
    expect(library.add({ name: 'Morning', content, screen }).name).toBe('Morning (2)')
    library.update(first.id, { name: '  Daily  ' })
    const again = new MacroLibrary(file)
    expect(again.list().map((m) => m.name)).toEqual(['Daily', 'Morning (2)'])
    expect(again.find(first.id)?.content).toEqual(content)
    expect(readFileSync(file, 'utf8')).not.toMatch(/Daily|steps/)
    again.remove(first.id)
    expect(new MacroLibrary(file).macros).toHaveLength(1)
  })

  it('shares a macro without window titles', () => {
    const library = new MacroLibrary(newFile())
    const code = library.share(library.add({ name: 'Mine', content, screen }).id)!
    expect(JSON.stringify(decode('macro', code))).not.toContain('example.com')
    const friend = new MacroLibrary(newFile())
    friend.addShared(code, screen)
    const steps = (friend.macros[0].content as { steps: object[] }).steps
    expect(steps).toMatchObject([{ x: 100, y: 50, delayMs: 20, anchor: { x: 1, title: '' } }, { combo: { key: 'KeyV', mods: ['ctrl'] } }])
    expect(friend.macros[0].content.repeat).toEqual(content.repeat)
  })

  it('previews a code and fits it to another screen', () => {
    const library = new MacroLibrary(newFile())
    const code = library.share(library.add({ name: 'Mine', content, screen }).id)!
    const mine = { x: 0, y: 0, width: 2000, height: 1500 }
    expect(previewShared(code, mine)).toMatchObject({
      preview: { name: 'Mine', pressesKeys: true, otherScreen: { from: '1000 × 500' }, steps: ['Left click at 100, 50, then wait 20 ms', `Press ${MOD_KEYS.ctrl.label} + V, then wait 30 ms`] }
    })
    expect(library.addShared(code, mine).content).toMatchObject({ steps: [{ x: 200, y: 150 }, {}] })
    expect(library.addShared(code, null).content).toMatchObject({ steps: [{ x: 100, y: 50 }, {}] })
  })

  it('saves and shares a macro that presses keys on a schedule', () => {
    const keys: MacroContent = {
      mode: 'keys',
      keys: { combos: [{ key: 'KeyW', mods: [] }, { key: 'KeyS', mods: ['ctrl'] }], intervalMs: 250 },
      repeat: { kind: 'duration', count: 1, durationMs: 90_000 },
      schedule: { enabled: true, from: '22:00', to: '01:30', daily: true }
    }
    const library = new MacroLibrary(newFile())
    const code = library.share(library.add({ name: 'Keys', content: keys, screen }).id)!
    expect(library.addShared(code, { ...screen, width: 5 }).content).toEqual(keys)
    expect(previewShared(code, screen)).toMatchObject({ preview: { pressesKeys: true, steps: ['Press W', `Press ${MOD_KEYS.ctrl.label} + S`] } })
  })

  it('refuses empty macros', () => {
    const library = new MacroLibrary(newFile())
    expect(() => library.add({ name: 'x', content: { ...content, steps: [] } as MacroContent, screen })).toThrow()
    expect(previewShared(encode('macro', null), screen)).toHaveProperty('error')
  })

  it('keeps an unreadable file instead of overwriting it', () => {
    const file = newFile()
    writeFileSync(file, 'broken')
    const library = new MacroLibrary(file)
    library.add({ name: 'New', content, screen })
    expect(readFileSync(library.damagedCopy!, 'utf8')).toBe('broken')
    expect(readdirSync(join(file, '..'))).toHaveLength(2)
  })
})
