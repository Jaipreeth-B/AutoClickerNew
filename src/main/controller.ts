import { BrowserWindow, clipboard, dialog, globalShortcut, powerSaveBlocker, screen as electronScreen, systemPreferences } from 'electron'
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { comboAccelerator, IS_MAC, keyById, MOD_KEYS, sameCombo } from '../shared/keys'
import { contentOf, isWorthKeeping, sameContent } from '../shared/macros'
import { nextWindow } from '../shared/schedule'
import { DEFAULT_DELAY, sanitize } from '../shared/settings'
import { HOTKEY_ACTIONS, type AppState, type HotkeyAction, type Point, type Settings, type SharedResult } from '../shared/types'
import { decode, encode } from './codec'
import { InputHook, type InputEvent } from './input'
import { MacroLibrary, previewShared, writeSafely } from './library'
import { Mirror } from './mirror'
import { createBackend } from './native'
import type { Backend } from './native/backend'
import { anchorAt, Recorder } from './recorder'
import { buildPlan, runPlan, sleep, type Plan, type RunResult } from './runner'

const COUNTDOWN_SECONDS = 3
const BROADCAST_MS = 50
/** While running, the counters only need to be readable. */
const RUNNING_BROADCAST_MS = 250
const SCHEDULE_CHECK_MS = 1000
const HOTKEY_WAIT_MS = 2000
const HOTKEY_CHECK_MS = 15
const SAVE_DELAY_MS = 300

const MACRO_FILES = [{ name: 'MechaMacro macro', extensions: ['acmacro'] }]

const ACTION_NAMES: Record<HotkeyAction, string> = {
  start: 'Start',
  stop: 'Stop',
  record: 'Record',
  capture: 'Add pointer position',
  mirror: 'Live mirroring'
}

/** Owns the app's state and ties hotkeys, the UI and the input code together. */
export class Controller {
  readonly state: AppState
  private backend: Backend | null = null
  private hook = new InputHook()
  private library: MacroLibrary
  private activity: AbortController | null = null
  private overlays: BrowserWindow[] = []
  private stopMirror: (() => void) | null = null
  private stopRecording: (() => void) | null = null
  private broadcastTimer: NodeJS.Timeout | null = null
  private slowBroadcast = false
  private sentPhase: AppState['phase'] = 'idle'
  private saveTimer: NodeJS.Timeout | null = null

  constructor(
    private file: string,
    private window: () => BrowserWindow | null,
    private loadPage: (window: BrowserWindow, page: 'overlay') => void
  ) {
    this.state = {
      settings: sanitize(this.readFile()),
      phase: 'idle',
      countdown: 0,
      startsAt: 0,
      progress: { loop: 0, step: 0, actions: 0 },
      mirroring: false,
      windows: [],
      selected: [],
      notice: null,
      hotkeyErrors: {},
      screen: { x: 0, y: 0, width: 1920, height: 1080 },
      macros: [],
      unsaved: false
    }
    try {
      this.backend = createBackend()
      this.state.screen = this.backend.screen()
    } catch (e) {
      this.state.notice = { kind: 'error', text: message(e) }
    }
    // macOS lets a program click and type only after the user allows it. This also shows the system's own prompt.
    if (IS_MAC && !systemPreferences.isTrustedAccessibilityClient(true)) {
      this.state.notice = {
        kind: 'error',
        text: 'Your Mac is blocking the clicks. Turn on MechaMacro in System Settings > Privacy & Security > Accessibility, then open it again.'
      }
    }
    this.library = new MacroLibrary(join(dirname(file), 'macros.dat'))
    if (this.library.damagedCopy) this.state.notice = { kind: 'error', text: `Your saved macros could not be read. The file was kept as ${this.library.damagedCopy}.` }
    this.macrosChanged()
    this.refreshWindows()
    this.registerHotkeys()
  }

  // Settings

  save(patch: Partial<Settings>): void {
    // The UI locks editing while something is running; this covers a change already on its way.
    if (this.state.phase !== 'idle') return
    this.apply(patch)
  }

  private apply(patch: Partial<Settings>): void {
    this.state.settings = sanitize({ ...this.state.settings, ...patch })
    this.checkUnsaved()
    if (patch.hotkeys) this.registerHotkeys()
    this.saveTimer ??= setTimeout(() => this.writeFile(), SAVE_DELAY_MS)
    this.broadcast()
  }

  private readFile(): unknown {
    try {
      const text = readFileSync(this.file, 'utf8')
      // Version 1.0 saved plain JSON.
      return text.startsWith('{') ? JSON.parse(text) : decode('settings', text)
    } catch {
      return null // First start, or a damaged file: use the defaults.
    }
  }

  private writeFile(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    try {
      writeSafely(this.file, encode('settings', this.state.settings))
    } catch (e) {
      this.notify('error', `Your settings could not be saved: ${message(e)}`)
    }
  }

  // Running

  start({ countdown }: { countdown: boolean }): void {
    // A held hotkey repeats, so also look for a run that is only just starting.
    if (this.state.phase !== 'idle' || this.activity || !this.backend) return
    this.refreshWindows()
    const plan = buildPlan(this.state.settings, this.state.selected)
    if ('error' in plan) return this.notify('error', plan.error)
    const { schedule } = this.state.settings
    void this.during(async (signal) => {
      if (!countdown) await this.untilHotkeyReleased(signal)
      if (signal.aborted) return
      if (schedule.enabled) return this.runOnSchedule(signal, countdown)
      if (countdown && !(await this.countDown('countdown', signal))) return
      await this.runOnce(plan, signal)
    })
  }

  /** A held hotkey swallows the first keys on some systems, and its Ctrl or Alt would change them. */
  private async untilHotkeyReleased(signal: AbortSignal): Promise<void> {
    const { start } = this.state.settings.hotkeys
    const end = performance.now() + HOTKEY_WAIT_MS
    if (!this.backend!.isHeld(start)) return
    while (this.backend!.isHeld(start) && performance.now() < end && !signal.aborted) await sleep(HOTKEY_CHECK_MS, signal)
    await sleep(HOTKEY_CHECK_MS, signal)
  }

  private async runOnce(plan: Plan, signal: AbortSignal): Promise<RunResult> {
    this.state.phase = 'running'
    this.state.progress = { loop: 1, step: 0, actions: 0 }
    this.broadcast()
    const result = await runPlan(plan, this.backend!, signal, (p) => {
      this.state.progress = p
      this.broadcast()
    })
    this.reportRun(result)
    return result
  }

  /** Waits for the scheduled time, runs until its end, and does so again the next day if asked to. */
  private async runOnSchedule(signal: AbortSignal, countdown: boolean): Promise<void> {
    const { schedule } = this.state.settings
    // A sleeping computer would miss the start.
    const awake = powerSaveBlocker.start('prevent-app-suspension')
    try {
      let from = Date.now()
      do {
        const { start, end } = nextWindow(schedule, from)
        const early = Date.now() < start
        if (early) {
          this.state.phase = 'scheduled'
          this.state.startsAt = start
          this.broadcast()
          // Looking at the clock every so often stays right if it is changed.
          while (Date.now() < start && !signal.aborted) await sleep(Math.min(start - Date.now(), SCHEDULE_CHECK_MS), signal)
        } else if (countdown && !(await this.countDown('countdown', signal))) return
        if (signal.aborted) return
        // Windows may have been closed since the button was pressed.
        this.refreshWindows()
        const plan = buildPlan(this.state.settings, this.state.selected)
        if ('error' in plan) return this.notify('error', plan.error)
        const { reason } = await this.runOnce({ ...plan, until: end }, signal)
        if (reason !== 'finished') return
        from = end
      } while (schedule.daily)
    } finally {
      powerSaveBlocker.stop(awake)
    }
  }

  private reportRun({ reason, skippedOwn, notInFront }: RunResult): void {
    if (reason === 'windows-closed') this.notify('error', 'Stopped because every ticked window was closed.')
    else if (notInFront > 0) this.notify('error', `${notInFront} ${notInFront === 1 ? 'action was' : 'actions were'} skipped because a window did not come to the front.`)
    else if (skippedOwn > 0)
      this.notify('info', `Skipped ${skippedOwn} ${skippedOwn === 1 ? 'action' : 'actions'} because MechaMacro's own window was in the way. Move or minimize it next time.`)
    else if (reason === 'finished') this.notify('info', `Finished. ${this.state.progress.actions} ${this.state.progress.actions === 1 ? 'action' : 'actions'} done.`)
  }

  stop(): void {
    this.activity?.abort()
    this.stopRecording?.()
    this.overlayDone()
  }

  /** Runs one exclusive activity and always returns to idle. */
  private async during(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    this.activity = new AbortController()
    this.state.notice = null
    try {
      await work(this.activity.signal)
    } catch (e) {
      this.notify('error', message(e))
    } finally {
      this.activity = null
      this.state.phase = 'idle'
      this.broadcast()
    }
  }

  private async countDown(phase: 'countdown' | 'capturing', signal: AbortSignal): Promise<boolean> {
    this.state.phase = phase
    for (let left = COUNTDOWN_SECONDS; left > 0 && !signal.aborted; left--) {
      this.state.countdown = left
      this.broadcast()
      await sleep(1000, signal)
    }
    return !signal.aborted
  }

  // Adding spots

  capture({ countdown }: { countdown: boolean }): void {
    if (this.state.phase !== 'idle' || !this.backend) return
    const backend = this.backend
    void this.during(async (signal) => {
      if (countdown && !(await this.countDown('capturing', signal))) return
      const at = backend.cursor()
      if (backend.windowAt(at)?.own) return this.notify('error', 'Your pointer was over MechaMacro. Move it to the spot you want clicked.')
      this.addSpot(at)
    })
  }

  private addSpot(at: Point): void {
    const { settings } = this.state
    const anchor = this.backend ? anchorAt(this.backend, at) : undefined
    const spot = { x: at.x, y: at.y, ...(anchor && { anchor }) }
    if (settings.mode === 'single') this.apply({ single: { ...settings.single, target: 'point', point: spot } })
    else {
      const delayMs = settings.steps.at(-1)?.delayMs ?? DEFAULT_DELAY
      this.apply({ mode: 'sequence', steps: [...settings.steps, { id: randomUUID(), kind: 'click', ...spot, button: 'left', double: false, delayMs }] })
    }
  }

  pick(): void {
    if (this.state.phase !== 'idle' || !this.backend) return
    this.state.phase = 'picking'
    this.state.notice = null
    this.broadcast()
    this.window()?.hide()
    this.overlays = electronScreen.getAllDisplays().map((display) => {
      const overlay = new BrowserWindow({
        ...display.bounds,
        show: false,
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        hasShadow: false,
        skipTaskbar: true,
        enableLargerThanScreen: true,
        webPreferences: { preload: join(__dirname, '../preload/index.js'), spellcheck: false }
      })
      overlay.setAlwaysOnTop(true, 'screen-saver')
      overlay.webContents.on('did-finish-load', () => {
        overlay.webContents.send('overlay:mode', this.state.settings.mode)
        this.sendPins()
        overlay.show()
        overlay.focus()
      })
      // Alt+F4 on the overlay should bring the app back, not leave it hidden.
      overlay.on('closed', () => this.overlayDone())
      this.loadPage(overlay, 'overlay')
      return overlay
    })
  }

  overlayPicked(): void {
    if (this.state.phase !== 'picking' || !this.backend) return
    // Read the position from the system: the page only knows scaled coordinates.
    this.addSpot(this.backend.cursor())
    if (this.state.settings.mode === 'single') this.overlayDone()
    else this.sendPins()
  }

  overlayDone(): void {
    if (this.state.phase !== 'picking') return
    this.state.phase = 'idle'
    const overlays = this.overlays
    this.overlays = []
    for (const o of overlays) if (!o.isDestroyed()) o.destroy()
    this.window()?.show()
    this.broadcast()
  }

  private sendPins(): void {
    const { mode, steps } = this.state.settings
    const pins = mode === 'sequence' ? steps.flatMap((s, i) => (s.kind === 'click' ? [{ ...toDip(s), n: i + 1 }] : [])) : []
    for (const o of this.overlays) {
      if (o.isDestroyed()) continue
      const { x, y } = o.getBounds()
      o.webContents.send('overlay:pins', pins.map((p) => ({ n: p.n, x: p.x - x, y: p.y - y })))
    }
  }

  toggleRecording(): void {
    if (this.stopRecording) return this.stopRecording()
    if (this.state.phase !== 'idle' || !this.backend) return
    const { settings } = this.state
    const before = settings.steps
    const recorder = new Recorder(this.backend, {
      recordKeys: settings.recordKeys,
      ignore: Object.values(settings.hotkeys),
      newId: randomUUID
    })
    const unlisten = this.listen((e) => {
      if (recorder.handle(e)) this.apply({ mode: 'sequence', steps: [...before, ...recorder.steps] })
    })
    if (!unlisten) return
    this.apply({ mode: 'sequence' })
    this.state.phase = 'recording'
    this.state.notice = null
    this.stopRecording = () => {
      this.stopRecording = null
      unlisten()
      this.state.phase = 'idle'
      this.notify('info', recorder.steps.length ? `Recorded ${recorder.steps.length} ${recorder.steps.length === 1 ? 'step' : 'steps'}.` : 'Nothing was recorded.')
    }
    this.broadcast()
  }

  // Saved macros

  private macrosChanged(): void {
    this.state.macros = this.library.list()
    this.checkUnsaved()
    this.broadcast()
  }

  private checkUnsaved(): void {
    const current = contentOf(this.state.settings)
    this.state.unsaved = isWorthKeeping(current) && !this.library.macros.some((m) => sameContent(m.content, current))
  }

  /** Runs a change to the library, which writes to disk and may fail. */
  private changeMacros(change: () => void): void {
    if (this.state.phase !== 'idle') return
    this.state.notice = null
    try {
      change()
    } catch (e) {
      this.notify('error', message(e))
    }
    this.macrosChanged()
  }

  saveMacro(name: string): void {
    this.changeMacros(() => {
      const macro = this.library.add({ name, content: contentOf(this.state.settings), screen: this.state.screen })
      this.apply({ openMacro: macro.id })
      this.notify('info', `Saved "${macro.name}". Start it any time from My macros.`)
    })
  }

  updateMacro(): void {
    const id = this.state.settings.openMacro
    if (id) this.changeMacros(() => this.library.update(id, { content: contentOf(this.state.settings), screen: this.state.screen }))
  }

  openMacro(id: string): void {
    const macro = this.library.find(id)
    if (macro) this.save({ ...macro.content, openMacro: id })
  }

  playMacro(id: string): void {
    this.openMacro(id)
    if (this.state.settings.openMacro === id) this.start({ countdown: true })
  }

  renameMacro(id: string, name: string): void {
    this.changeMacros(() => this.library.update(id, { name }))
  }

  deleteMacro(id: string): void {
    this.changeMacros(() => {
      this.library.remove(id)
      if (this.state.settings.openMacro === id) this.apply({ openMacro: null })
    })
  }

  shareCode(id: string): string | null {
    return this.library.share(id)
  }

  copyCode(id: string): void {
    const code = this.library.share(id)
    if (code) clipboard.writeText(code)
  }

  async exportMacro(id: string): Promise<void> {
    const code = this.library.share(id)
    const window = this.window()
    if (!code || !window) return
    const name = this.library.find(id)!.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'macro'
    const { filePath } = await dialog.showSaveDialog(window, { defaultPath: `${name}.acmacro`, filters: MACRO_FILES })
    if (!filePath) return
    try {
      writeFileSync(filePath, code)
      this.notify('info', `Saved to ${filePath}.`)
    } catch (e) {
      this.notify('error', message(e))
    }
  }

  readShared(code: string): SharedResult {
    return previewShared(code, this.state.screen)
  }

  async openShared(): Promise<SharedResult> {
    const window = this.window()
    if (!window) return null
    const { filePaths } = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: MACRO_FILES })
    if (!filePaths[0]) return null
    try {
      return this.readShared(readFileSync(filePaths[0], 'utf8'))
    } catch (e) {
      return { error: message(e) }
    }
  }

  addShared(code: string, fitScreen: boolean): void {
    this.changeMacros(() => {
      const macro = this.library.addShared(code, fitScreen ? this.state.screen : null)
      this.notify('info', `Added "${macro.name}".`)
    })
  }

  // Multiple windows

  refreshWindows(): void {
    if (!this.backend) return
    this.state.windows = this.backend.windows()
    const open = new Set(this.state.windows.map((w) => w.id))
    this.state.selected = this.state.selected.filter((id) => open.has(id))
    this.broadcast()
  }

  toggleWindow(id: string): void {
    const { selected, windows } = this.state
    if (selected.includes(id)) this.state.selected = selected.filter((w) => w !== id)
    else if (windows.some((w) => w.id === id)) this.state.selected = [...selected, id]
    this.broadcast()
  }

  toggleMirror(): void {
    if (this.stopMirror) return this.stopMirror()
    if (!this.backend) return
    this.refreshWindows()
    const { selected } = this.state
    if (selected.length < 2) return this.notify('error', 'Tick at least two windows to mirror between them.')
    const backend = this.backend
    const programs = new Set(selected.map((id) => backend.program(id))).size
    if (backend.oneWindowPerProgram && programs < 2)
      return this.notify('error', 'A Mac can only mirror between different programs, such as Chrome and Safari. For windows of one program, use "Play in all ticked windows".')
    const mirror = new Mirror(this.backend, () => ({
      windows: this.state.selected,
      settings: this.state.settings.multibox,
      ignore: Object.values(this.state.settings.hotkeys),
      paused: this.state.phase !== 'idle' && this.state.phase !== 'scheduled'
    }))
    const unlisten = this.listen((e) => mirror.handle(e))
    if (!unlisten) return
    this.stopMirror = () => {
      this.stopMirror = null
      unlisten()
      mirror.release()
      this.state.mirroring = false
      this.broadcast()
    }
    this.state.mirroring = true
    this.state.notice =
      backend.oneWindowPerProgram && programs < selected.length
        ? { kind: 'info', text: 'Some ticked windows belong to the same program. A Mac can only mirror to one window of each.' }
        : null
    this.broadcast()
  }

  private listen(listener: (e: InputEvent) => void): (() => void) | null {
    try {
      return this.hook.listen(listener)
    } catch (e) {
      this.notify('error', `Could not listen to the mouse and keyboard: ${message(e)}`)
      return null
    }
  }

  // Hotkeys

  suspendHotkeys(suspended: boolean): void {
    if (suspended) globalShortcut.unregisterAll()
    else this.registerHotkeys()
  }

  private registerHotkeys(): void {
    globalShortcut.unregisterAll()
    const { hotkeys } = this.state.settings
    const oneKey = sameCombo(hotkeys.start, hotkeys.stop)
    const run: Record<HotkeyAction, () => void> = {
      start: () => (oneKey && this.state.phase !== 'idle' ? this.stop() : this.start({ countdown: false })),
      stop: () => this.stop(),
      record: () => this.toggleRecording(),
      capture: () => this.capture({ countdown: false }),
      mirror: () => this.toggleMirror()
    }
    const errors: AppState['hotkeyErrors'] = {}
    HOTKEY_ACTIONS.forEach((action, i) => {
      if (action === 'stop' && oneKey) return
      const combo = hotkeys[action]
      const clash = HOTKEY_ACTIONS.slice(0, i).find((other) => sameCombo(hotkeys[other], combo))
      if (clash) errors[action] = `Already used for "${ACTION_NAMES[clash]}".`
      else if (keyById(combo.key)?.typing && !combo.mods.some((m) => m !== 'shift')) errors[action] = `Add ${MOD_KEYS.ctrl.label} or ${MOD_KEYS.alt.label}, or you could no longer type this key.`
      else if (!tryRegister(comboAccelerator(combo), run[action])) errors[action] = 'Another program already uses this key. Choose a different one.'
    })
    this.state.hotkeyErrors = errors
    this.broadcast()
  }

  // Talking to the UI

  private notify(kind: 'info' | 'error', text: string): void {
    this.state.notice = { kind, text }
    this.broadcast()
  }

  dismissNotice(): void {
    this.state.notice = null
    this.broadcast()
  }

  /** Sends the state to the UI, at most every few milliseconds however fast the clicking is. */
  private broadcast(): void {
    const counting = this.state.phase === 'running' && this.sentPhase === 'running'
    // Counters can wait, but the end of a run must show at once, or its Stop button swallows a click on Start.
    if (!counting && this.broadcastTimer && this.slowBroadcast) {
      clearTimeout(this.broadcastTimer)
      this.broadcastTimer = null
    }
    if (this.broadcastTimer) return
    this.slowBroadcast = counting
    this.broadcastTimer = setTimeout(
      () => {
        this.broadcastTimer = null
        this.sentPhase = this.state.phase
        const w = this.window()
        if (w && !w.isDestroyed()) w.webContents.send('state', this.state)
      },
      counting ? RUNNING_BROADCAST_MS : BROADCAST_MS
    )
  }

  dispose(): void {
    this.stop()
    this.stopMirror?.()
    if (this.saveTimer) this.writeFile()
    if (this.broadcastTimer) clearTimeout(this.broadcastTimer)
    globalShortcut.unregisterAll()
  }
}

/** macOS already uses scaled points everywhere, and has no conversion function. */
const toDip = (p: Point): Point => (IS_MAC ? { x: p.x, y: p.y } : electronScreen.screenToDipPoint(p))

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

function tryRegister(accelerator: string, callback: () => void): boolean {
  try {
    return globalShortcut.register(accelerator, callback)
  } catch {
    return false
  }
}
