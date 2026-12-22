import { globalShortcut, screen as electronScreen, BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { comboAccelerator, keyById, sameCombo } from '../shared/keys'
import { DEFAULT_DELAY, sanitize } from '../shared/settings'
import { HOTKEY_ACTIONS, type AppState, type HotkeyAction, type Point, type Settings } from '../shared/types'
import { InputHook, type InputEvent } from './input'
import { Mirror } from './mirror'
import { createBackend } from './native'
import type { Backend } from './native/backend'
import { anchorAt, Recorder } from './recorder'
import { buildPlan, runPlan, sleep, type RunResult } from './runner'

const COUNTDOWN_SECONDS = 3
const BROADCAST_MS = 50
const SAVE_DELAY_MS = 300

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
  private activity: AbortController | null = null
  private overlays: BrowserWindow[] = []
  private stopMirror: (() => void) | null = null
  private stopRecording: (() => void) | null = null
  private broadcastTimer: NodeJS.Timeout | null = null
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
      progress: { loop: 0, step: 0, actions: 0 },
      mirroring: false,
      windows: [],
      selected: [],
      notice: null,
      hotkeyErrors: {},
      screen: { x: 0, y: 0, width: 1920, height: 1080 }
    }
    try {
      this.backend = createBackend()
      this.state.screen = this.backend.screen()
    } catch (e) {
      this.state.notice = { kind: 'error', text: message(e) }
    }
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
    if (patch.hotkeys) this.registerHotkeys()
    this.saveTimer ??= setTimeout(() => this.writeFile(), SAVE_DELAY_MS)
    this.broadcast()
  }

  private readFile(): unknown {
    try {
      return JSON.parse(readFileSync(this.file, 'utf8'))
    } catch {
      return null // First start, or a damaged file: use the defaults.
    }
  }

  private writeFile(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      writeFileSync(this.file, JSON.stringify(this.state.settings, null, 2))
    } catch (e) {
      this.notify('error', `Your settings could not be saved: ${message(e)}`)
    }
  }

  // Running

  start({ countdown }: { countdown: boolean }): void {
    if (this.state.phase !== 'idle' || !this.backend) return
    this.refreshWindows()
    const plan = buildPlan(this.state.settings, this.state.selected)
    if ('error' in plan) return this.notify('error', plan.error)
    const backend = this.backend
    void this.during(async (signal) => {
      if (countdown && !(await this.countDown('countdown', signal))) return
      this.state.phase = 'running'
      this.state.progress = { loop: 1, step: 0, actions: 0 }
      this.broadcast()
      const result = await runPlan(plan, backend, signal, (p) => {
        this.state.progress = p
        this.broadcast()
      })
      this.reportRun(result)
    })
  }

  private reportRun({ reason, skippedOwn }: RunResult): void {
    if (reason === 'windows-closed') this.notify('error', 'Stopped because every ticked window was closed.')
    else if (skippedOwn > 0)
      this.notify('info', `Skipped ${skippedOwn} click(s) because AutoClicker's own window was in the way. Move or minimize it next time.`)
    else if (reason === 'finished') this.notify('info', `Finished. ${this.state.progress.actions} action(s) done.`)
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
      if (backend.windowAt(at)?.own) return this.notify('error', 'Your pointer was over AutoClicker. Move it to the spot you want clicked.')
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
      this.apply({ steps: [...settings.steps, { id: randomUUID(), kind: 'click', ...spot, button: 'left', double: false, delayMs }] })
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
        webPreferences: { preload: join(__dirname, '../preload/index.js') }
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
    const pins = mode === 'sequence' ? steps.flatMap((s, i) => (s.kind === 'click' ? [{ ...electronScreen.screenToDipPoint(s), n: i + 1 }] : [])) : []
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
      this.notify('info', recorder.steps.length ? `Recorded ${recorder.steps.length} step(s).` : 'Nothing was recorded.')
    }
    this.broadcast()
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
    if (this.state.selected.length < 2) return this.notify('error', 'Tick at least two windows to mirror between them.')
    const mirror = new Mirror(this.backend, () => ({
      windows: this.state.selected,
      settings: this.state.settings.multibox,
      ignore: Object.values(this.state.settings.hotkeys),
      paused: this.state.phase !== 'idle'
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
    this.state.notice = null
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
      else if (keyById(combo.key)?.typing && !combo.mods.some((m) => m !== 'shift')) errors[action] = 'Add Ctrl or Alt, or you could no longer type this key.'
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
    this.broadcastTimer ??= setTimeout(() => {
      this.broadcastTimer = null
      const w = this.window()
      if (w && !w.isDestroyed()) w.webContents.send('state', this.state)
    }, BROADCAST_MS)
  }

  dispose(): void {
    this.stop()
    this.stopMirror?.()
    if (this.saveTimer) this.writeFile()
    if (this.broadcastTimer) clearTimeout(this.broadcastTimer)
    globalShortcut.unregisterAll()
  }
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

function tryRegister(accelerator: string, callback: () => void): boolean {
  try {
    return globalShortcut.register(accelerator, callback)
  } catch {
    return false
  }
}
