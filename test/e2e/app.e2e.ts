import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import electronPath from 'electron'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createBackend } from '../../src/main/native'
import { bringToFront } from '../../src/main/runner'
import type { Api, AppState, ClickStep, Settings } from '../../src/shared/types'

/**
 * Drives the real app against two real windows, using real input on whatever system runs it.
 * Set APP_PATH to test a packaged app instead of the build in `out`.
 */
const shots = resolve('test-results')
const dir = mkdtempSync(join(tmpdir(), 'mechamacro-'))
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const backend = createBackend()
const ci = process.platform === 'linux' ? ['--no-sandbox'] : []

const SIZE = { width: 240, height: 180 }
const targets = {
  one: { log: join(dir, 'one.log'), x: 40, y: 60 },
  two: { log: join(dir, 'two.log'), x: 40, y: 320 },
  // These two belong to one program, like two windows of a browser.
  three: { log: join(dir, 'three.log'), x: 40, y: 560 },
  four: { log: join(dir, 'four.log'), x: 320, y: 720 }
}
type Name = keyof typeof targets
const children: ChildProcess[] = []
let app: ElectronApplication
let page: Page
const names = Object.keys(targets) as Name[]
const netLog = join(dir, 'net.json')
const seen: Record<Name, number> = { one: 0, two: 0, three: 0, four: 0 }

const lines = (n: Name): string[] => readFileSync(targets[n].log, 'utf8').split('\n').filter(Boolean)
const fresh = (n: Name): string[] => lines(n).slice(seen[n])
const state = (): Promise<AppState> => page.evaluate(() => (window as unknown as { api: Api }).api.getState())
const save = (patch: Partial<Settings>): Promise<void> => page.evaluate((p) => (window as unknown as { api: Api }).api.save(p), patch)
const at = (n: Name, x: number, y: number): { x: number; y: number } => ({ x: targets[n].x + x, y: targets[n].y + y })
const waitFor = async (what: string, check: () => boolean | Promise<boolean>, ms = 8000): Promise<void> => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await check()) return
  throw new Error(`Timed out: ${what}. ${JSON.stringify(names.map(fresh))} ${JSON.stringify((await state()).notice)}`)
}
const idle = (): Promise<void> => waitFor('idle', async () => (await state()).phase === 'idle')
const click = async (n: Name, x: number, y: number, button: 'left' | 'right' = 'left'): Promise<void> => {
  const inactive = backend.inactiveAt?.(at(n, x, y))
  if (inactive) await bringToFront(backend, inactive, new AbortController().signal)
  backend.moveTo(at(n, x, y))
  await sleep(80)
  backend.mouse(button, true)
  await sleep(40)
  backend.mouse(button, false)
}
const press = async (key: string): Promise<void> => {
  backend.key({ key, mods: [] }, true)
  await sleep(40)
  backend.key({ key, mods: [] }, false)
}
const step = (n: Name, x: number, y: number, extra: Partial<ClickStep> = {}): ClickStep => ({
  id: `${n}${x}`, kind: 'click', ...at(n, x, y), button: 'left', double: false, delayMs: 150, anchor: { x, y, ...SIZE, title: n }, ...extra
})
const shot = (name: string) => page.screenshot({ path: join(shots, `${process.platform}-${name}.png`) })

beforeAll(async () => {
  mkdirSync(shots, { recursive: true })
  for (const program of [['one'], ['two'], ['three', 'four']] as Name[][]) {
    const windows = program.map((n) => ({ title: `Target ${n}`, ...targets[n], ...SIZE }))
    const setup = Buffer.from(JSON.stringify(windows)).toString('base64')
    children.push(spawn(electronPath as unknown as string, [...ci, resolve('test/e2e/target.cjs'), setup], { stdio: 'ignore' }))
  }
  const packaged = process.env.APP_PATH
  app = await _electron.launch({
    executablePath: packaged ?? (electronPath as unknown as string),
    args: [...ci, `--user-data-dir=${join(dir, 'app')}`, `--log-net-log=${netLog}`, ...(packaged ? [] : [resolve('.')])]
  })
  page = await app.firstWindow()
  await page.waitForSelector('.cockpit')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 320, y: 40, width: 960, height: 660 }))
  for (const n of names) await waitFor(`target ${n}`, () => { try { return lines(n).includes('ready') } catch { return false } }, 20_000)
  await sleep(1000)
  // Shown in the log, so a failure on another system can be understood from there.
  console.log('active', backend.activeWindow(), 'inactive at one, two:', backend.inactiveAt?.(at('one', 50, 40)), backend.inactiveAt?.(at('two', 90, 70)))
  console.log(process.platform, JSON.stringify({ screen: backend.screen(), windows: backend.windows(), notice: (await state()).notice, hotkeys: (await state()).hotkeyErrors }))
}, 60_000)

afterAll(async () => {
  await app?.close()
  for (const c of children) c.kill()
  // The app promises that it never goes online. The log is complete once the app has closed.
  const contacted = readFileSync(netLog, 'utf8').match(/https?:\/\/[^"/]+/g) ?? []
  expect([...new Set(contacted)]).toEqual([])
})

beforeEach(async () => {
  await idle()
  await sleep(300)
  for (const n of names) seen[n] = lines(n).length
})

describe('MechaMacro', () => {
  it('starts without problems and shows the cockpit', async () => {
    await shot('start')
    expect((await state()).hotkeyErrors).toEqual({})
    expect((await state()).notice).toBeNull()
  })

  it('clicks a list of spots, twice', async () => {
    await save({ mode: 'sequence', repeat: { kind: 'count', count: 2, durationMs: 1000 }, steps: [step('one', 50, 40, { delayMs: 400 }), step('two', 90, 70, { button: 'right', delayMs: 400 })] })
    await page.click('.go')
    await waitFor('running', async () => (await state()).phase === 'running')
    await idle()
    await sleep(200)
    expect([fresh('one'), fresh('two')]).toEqual([['click 50,40 0', 'click 50,40 0'], ['click 90,70 2', 'click 90,70 2']])
  })

  it('double-clicks and presses keys', async () => {
    await save({ repeat: { kind: 'count', count: 1, durationMs: 1000 }, steps: [step('one', 60, 60, { double: true }), { id: 'k', kind: 'key', combo: { key: 'KeyQ', mods: [] }, delayMs: 100 }] })
    await page.click('.go')
    await waitFor('key', () => fresh('one').includes('key KeyQ'))
    expect(fresh('one')).toEqual(['click 60,60 0', 'click 60,60 0 x2', 'key KeyQ'])
  })

  it('presses chosen keys in turn, for a set time', async () => {
    await page.click('[role=tab]:has-text("Clicker")')
    await page.click('text=Keyboard keys')
    for (const label of ['W', 'D']) await page.click(`.keyboard [aria-label="${label}"]`)
    await waitFor('keys', async () => (await state()).settings.keys.combos.length === 2)
    await shot('keys')
    const { keys } = (await state()).settings
    await save({ keys: { ...keys, intervalMs: 100 }, repeat: { kind: 'duration', count: 1, durationMs: 1000 } })
    await click('one', 100, 60)
    await sleep(300)
    await press('F6')
    await waitFor('running', async () => (await state()).phase === 'running')
    await idle()
    await sleep(200)
    const [, ...pressed] = fresh('one')
    expect(pressed.length).toBeGreaterThanOrEqual(8)
    expect(pressed.length).toBeLessThanOrEqual(11)
    expect(pressed).toEqual(pressed.map((_, i) => (i % 2 ? 'key KeyD' : 'key KeyW')))
  })

  it('waits for the scheduled time, and runs right away inside it', async () => {
    const clock = (minutes: number): string => new Date(Date.now() + minutes * 60_000).toTimeString().slice(0, 5)
    const single = { target: 'point' as const, point: at('one', 70, 60), button: 'left' as const, double: false, intervalMs: 600 }
    const repeat = { kind: 'count' as const, count: 2, durationMs: 1000 }
    await save({ mode: 'single', single, repeat, schedule: { enabled: true, from: clock(30), to: clock(60), daily: false } })
    await press('F6')
    await waitFor('waiting', async () => (await state()).phase === 'scheduled')
    await shot('scheduled')
    await sleep(800)
    expect(fresh('one')).toEqual([])
    await press('F7')
    await idle()

    await save({ schedule: { enabled: true, from: clock(-30), to: clock(30), daily: false } })
    await press('F6')
    await waitFor('clicks', () => fresh('one').length === 2)
    await idle()
    await save({ schedule: { enabled: false, from: '09:00', to: '17:00', daily: false } })
    expect(fresh('one')).toEqual(['click 70,60 0', 'click 70,60 0'])
  })

  it('starts and stops with the hotkeys, at the pointer', async () => {
    await save({ mode: 'single', repeat: { kind: 'forever', count: 1, durationMs: 1000 }, single: { target: 'cursor', point: null, button: 'left', double: false, intervalMs: 50 } })
    backend.moveTo(at('one', 100, 100))
    await sleep(300)
    await press('F6')
    await waitFor('clicks', () => fresh('one').length > 5)
    await shot('running')
    await press('F7')
    await idle()
    await sleep(200)
    // A slow computer shows the last clicks a little late, but there must be exactly as many as the app made.
    const { actions } = (await state()).progress
    await waitFor('all clicks', () => fresh('one').length >= actions)
    await sleep(500)
    expect(fresh('one').length).toBe(actions)
    expect(fresh('one').every((l) => l.startsWith('click 100,100 0'))).toBe(true)
  })

  it('keeps up a rapid pace', async () => {
    await save({ mode: 'single', repeat: { kind: 'count', count: 100, durationMs: 1000 }, single: { target: 'cursor', point: null, button: 'left', double: false, intervalMs: 20 } })
    backend.moveTo(at('one', 100, 60))
    await sleep(300)
    await press('F6')
    await waitFor('first click', () => fresh('one').length > 0)
    await waitFor('100 clicks', () => fresh('one').length === 100)
    await idle()
    const times = readFileSync(`${targets.one.log}.times`, 'utf8').split('\n').filter(Boolean).slice(-100).map(Number)
    const gaps = times.slice(1).map((t, i) => t - times[i]).sort((x, y) => x - y)
    // The typical gap, because a shared test computer sometimes stops for a moment.
    const typical = gaps[Math.floor(gaps.length / 2)]
    // What the app checks before each click, to tell a slow system from a slow app.
    let checking = 0
    for (let i = 0; i < 50; i++) {
      const start = performance.now()
      backend.windowAt(at('one', 100, 60))
      backend.inactiveAt?.(at('one', 100, 60))
      checking += performance.now() - start
      await sleep(20)
    }
    console.log(`100 clicks at 20 ms: ${typical.toFixed(1)} ms apart, ${Math.round(times[99] - times[0])} ms in all, checks ${(checking / 50).toFixed(2)} ms per click`)
    expect(typical).toBeGreaterThan(12)
    expect(typical).toBeLessThan(23)
  })

  it('records real clicks', async () => {
    await save({ mode: 'sequence', steps: [] })
    await press('F8')
    await waitFor('recording', async () => (await state()).phase === 'recording')
    await sleep(500)
    await click('one', 30, 30)
    await sleep(300)
    await click('two', 70, 50, 'right')
    await sleep(300)
    await press('F8')
    await idle()
    const { steps } = (await state()).settings
    expect(steps).toMatchObject([
      { kind: 'click', ...at('one', 30, 30), button: 'left', anchor: { x: 30, y: 30 } },
      { kind: 'click', ...at('two', 70, 50), button: 'right', anchor: { x: 70, y: 50 } }
    ])
  })

  it('plays in every ticked window, one after another', async () => {
    await page.click('[role=tab]:has-text("Multiple windows")')
    await page.click('text=Refresh')
    await page.click('.windows label:has-text("Target one")')
    await page.click('.windows label:has-text("Target two")')
    await waitFor('selection', async () => (await state()).selected.length === 2)
    const { multibox } = (await state()).settings
    await save({ mode: 'sequence', repeat: { kind: 'count', count: 1, durationMs: 1000 }, steps: [step('one', 80, 90)], multibox: { ...multibox, enabled: true, delivery: 'focus' } })
    await page.click('.go')
    await waitFor('both windows', () => fresh('one').length > 0 && fresh('two').length > 0)
    expect([fresh('one'), fresh('two')]).toEqual([['click 80,90 0'], ['click 80,90 0']])
  })

  it('plays in every ticked window in the background', async () => {
    const { multibox } = (await state()).settings
    await save({ steps: [step('one', 85, 95), { id: 'k', kind: 'key', combo: { key: 'KeyE', mods: [] }, delayMs: 100 }], multibox: { ...multibox, enabled: true, delivery: 'background' } })
    await page.click('.go')
    await waitFor('both windows', () => fresh('one').includes('key KeyE') && fresh('two').includes('key KeyE'))
    expect([fresh('one'), fresh('two')]).toEqual([['click 85,95 0', 'key KeyE'], ['click 85,95 0', 'key KeyE']])
  })

  it('mirrors live clicks and keys', async () => {
    await page.click('text=Start mirroring')
    await waitFor('mirroring', async () => (await state()).mirroring)
    await sleep(500)
    await click('one', 33, 44)
    await sleep(400)
    await press('KeyW')
    await waitFor('mirrored', () => fresh('two').includes('key KeyW'))
    // The user keeps working in the first window.
    expect(backend.title(backend.activeWindow()!)).toBe('Target one')
    await shot('mirroring')
    await press('F10')
    await waitFor('mirroring off', async () => !(await state()).mirroring)
    expect([fresh('one'), fresh('two')]).toEqual([['click 33,44 0', 'key KeyW'], ['click 33,44 0', 'key KeyW']])
  })
  it('works between two windows of one program', async () => {
    const ids = (await state()).windows.filter((w) => /Target (three|four)/.test(w.title)).map((w) => w.id)
    for (const id of [...(await state()).selected, ...ids]) await page.evaluate((x) => (window as unknown as { api: Api }).api.toggleWindow(x), id)
    await waitFor('selection', async () => (await state()).selected.join() === ids.join())

    // On Windows every other window of a program is clicked 3 pixels to the side, on purpose.
    const clicks = (n: Name): string[] =>
      fresh(n).map((l) => l.replace(/^click (\d+)/, (all, x) => `click ${process.platform === 'win32' ? ([33, 100, 85].find((want) => Math.abs(want - x) === 3) ?? x) : all.slice(6)}`))
    if (process.platform === 'darwin') {
      await page.click('text=Start mirroring')
      await waitFor('explanation', async () => (await state()).notice?.text.includes('different programs') ?? false)
      expect((await state()).mirroring).toBe(false)
    } else {
      await page.click('text=Start mirroring')
      await waitFor('mirroring', async () => (await state()).mirroring)
      await sleep(500)
      await click('three', 33, 44)
      await sleep(700)
      await click('three', 100, 150)
      await sleep(700)
      for (const k of ['KeyA', 'KeyB']) {
        await press(k)
        await sleep(150)
      }
      await sleep(500)
      await press('F10')
      await waitFor('mirroring off', async () => !(await state()).mirroring)
      console.log('one program, mirrored:', JSON.stringify([fresh('three'), fresh('four')]))
      const mirrored = ['click 33,44 0', 'click 100,150 0', 'key KeyA', 'text a', 'key KeyB', 'text ab']
      expect([clicks('three'), clicks('four')]).toEqual([mirrored, mirrored])
    }

    const { multibox } = (await state()).settings
    for (const n of names) seen[n] = lines(n).length
    await save({ mode: 'sequence', repeat: { kind: 'count', count: 1, durationMs: 1000 }, steps: [step('three', 85, 95), { id: 'k', kind: 'key', combo: { key: 'KeyE', mods: [] }, delayMs: 100 }], multibox: { ...multibox, enabled: true, delivery: 'background' } })
    await page.click('.go')
    await waitFor('running', async () => (await state()).phase === 'running')
    await idle()
    await sleep(300)
    console.log('one program, played:', JSON.stringify([fresh('three'), fresh('four')]))
    expect([clicks('three'), clicks('four')]).toEqual([['click 85,95 0', 'key KeyE'], ['click 85,95 0', 'key KeyE']])
  })

  it('keeps windows in step at a rapid pace, without losing a click', { timeout: 240_000 }, async () => {
    const pick = async (names: Name[]): Promise<void> => {
      // The list is only as new as the last refresh, and the windows may have opened since.
      await page.evaluate(() => (window as unknown as { api: Api }).api.refreshWindows())
      await waitFor('windows', async () => names.every((n) => backend.windows().some((w) => w.title === `Target ${n}`)))
      await page.evaluate(() => (window as unknown as { api: Api }).api.refreshWindows())
      await sleep(200)
      const want = (await state()).windows.filter((w) => names.some((n) => w.title === `Target ${n}`)).map((w) => w.id)
      expect(want).toHaveLength(names.length)
      for (const id of [...(await state()).selected, ...want]) await page.evaluate((x) => (window as unknown as { api: Api }).api.toggleWindow(x), id)
      await waitFor('selection', async () => [...(await state()).selected].sort().join() === [...want].sort().join())
    }
    // First two programs, then two windows of one program. A Mac plays the second pair one after another, which takes longer.
    for (const [a, b, count] of [['one', 'two', 100], ['three', 'four', process.platform === 'darwin' ? 100 : 50]] as [Name, Name, number][]) {
      await pick([a, b])
      for (const n of names) seen[n] = lines(n).length
      const { multibox } = (await state()).settings
      await save({
        mode: 'sequence',
        repeat: { kind: 'count', count: count / 2, durationMs: 1000 },
        steps: [step(a, 60, 40, { delayMs: 20 }), step(a, 150, 100, { delayMs: 20 })],
        multibox: { ...multibox, enabled: true, delivery: 'background' }
      })
      await page.click('.go')
      await waitFor('running', async () => (await state()).phase === 'running')
      await waitFor('end', async () => (await state()).phase === 'idle', 150_000)
      await waitFor('last clicks', () => fresh(a).length >= count && fresh(b).length >= count, 3000).catch(() => {})
      console.log(`in step, ${a} and ${b}: ${fresh(a).length} and ${fresh(b).length} of ${count}. ${(await state()).notice?.text}`)
      for (const n of [a, b]) {
        // On Windows every other window of a program is clicked 3 pixels to the side, on purpose.
        const spots = fresh(n).map((l) => l.match(/^click (\d+),(\d+) 0/)!.slice(1).map(Number))
        expect(spots, n).toHaveLength(count)
        spots.forEach(([x, y], i) => {
          expect(Math.abs(x - (i % 2 ? 150 : 60)), `${n} click ${i}`).toBeLessThanOrEqual(3)
          expect(y).toBe(i % 2 ? 100 : 40)
        })
      }
    }
  })
})
