import { basename } from 'node:path'
import koffi from 'koffi'
import { contains } from '../../shared/geometry'
import { keyById, MOD_KEYS, type Combo, type Mod } from '../../shared/keys'
import type { MouseButton, Point, Rect } from '../../shared/types'
import type { Backend } from './backend'
import { createGiveBack } from './give-back'

const WM = { ACTIVATE: 0x06, KEYDOWN: 0x100, KEYUP: 0x101, CHAR: 0x102, SYSKEYDOWN: 0x104, SYSKEYUP: 0x105, MOUSEMOVE: 0x200, MOUSEWHEEL: 0x20a }
/** Window messages, SendInput flags and "button is held" flags for each mouse button. */
const BUTTON: Record<MouseButton, { down: number; up: number; dbl: number; inputDown: number; inputUp: number; held: number }> = {
  left: { down: 0x201, up: 0x202, dbl: 0x203, inputDown: 0x02, inputUp: 0x04, held: 0x01 },
  right: { down: 0x204, up: 0x205, dbl: 0x206, inputDown: 0x08, inputUp: 0x10, held: 0x02 },
  middle: { down: 0x207, up: 0x208, dbl: 0x209, inputDown: 0x20, inputUp: 0x40, held: 0x10 }
}
/** Just further than two clicks may be apart to count as a double-click. */
const NUDGE_PX = 3
/** Longer than any program waits for the second half of a double-click. */
const DOUBLE_CLICK_MS = 600
const WS_EX_TRANSPARENT = 0x20
const WS_EX_TOOLWINDOW = 0x80
const KEYEVENTF_EXTENDED = 1
const KEYEVENTF_KEYUP = 2

/** Hook codes are scan codes; anything in the high byte marks an extended key. */
const scanOf = (hook: number): { scan: number; extended: boolean } => ({ scan: hook & 0xff, extended: hook > 0xff })
const packPoint = (p: Point): number => (((p.y & 0xffff) << 16) | (p.x & 0xffff)) >>> 0

export function createWindowsBackend(): Backend {
  const user32 = koffi.load('user32.dll')
  const kernel32 = koffi.load('kernel32.dll')
  const dwmapi = koffi.load('dwmapi.dll')
  const winmm = koffi.load('winmm.dll')

  koffi.struct('POINT', { x: 'long', y: 'long' })
  koffi.struct('RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' })
  koffi.struct('MOUSEINPUT', { dx: 'long', dy: 'long', mouseData: 'uint32', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr_t' })
  koffi.struct('KEYBDINPUT', { wVk: 'uint16', wScan: 'uint16', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr_t' })
  koffi.union('INPUT_UNION', { mi: 'MOUSEINPUT', ki: 'KEYBDINPUT' })
  const INPUT = koffi.struct('INPUT', { type: 'uint32', u: 'INPUT_UNION' })
  const GUITHREADINFO = koffi.struct('GUITHREADINFO', {
    cbSize: 'uint32',
    flags: 'uint32',
    hwndActive: 'intptr_t',
    hwndFocus: 'intptr_t',
    hwndCapture: 'intptr_t',
    hwndMenuOwner: 'intptr_t',
    hwndMoveSize: 'intptr_t',
    hwndCaret: 'intptr_t',
    rcCaret: 'RECT'
  })

  const GetSystemMetrics = user32.func('int __stdcall GetSystemMetrics(int index)')
  const GetCursorPos = user32.func('bool __stdcall GetCursorPos(_Out_ POINT *p)')
  const SetCursorPos = user32.func('bool __stdcall SetCursorPos(int x, int y)')
  const SendInput = user32.func('uint32 __stdcall SendInput(uint32 count, INPUT *inputs, int size)')
  const GetTopWindow = user32.func('intptr_t __stdcall GetTopWindow(intptr_t parent)')
  const GetWindow = user32.func('intptr_t __stdcall GetWindow(intptr_t hwnd, uint32 cmd)')
  const GetAncestor = user32.func('intptr_t __stdcall GetAncestor(intptr_t hwnd, uint32 flags)')
  const IsWindow = user32.func('bool __stdcall IsWindow(intptr_t hwnd)')
  const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(intptr_t hwnd)')
  const IsIconic = user32.func('bool __stdcall IsIconic(intptr_t hwnd)')
  const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(intptr_t hwnd, void *text, int max)')
  const GetWindowLongW = user32.func('long __stdcall GetWindowLongW(intptr_t hwnd, int index)')
  const GetWindowRect = user32.func('bool __stdcall GetWindowRect(intptr_t hwnd, _Out_ RECT *r)')
  const GetClientRect = user32.func('bool __stdcall GetClientRect(intptr_t hwnd, _Out_ RECT *r)')
  const ClientToScreen = user32.func('bool __stdcall ClientToScreen(intptr_t hwnd, _Inout_ POINT *p)')
  const ScreenToClient = user32.func('bool __stdcall ScreenToClient(intptr_t hwnd, _Inout_ POINT *p)')
  const WindowFromPoint = user32.func('intptr_t __stdcall WindowFromPoint(POINT p)')
  const ChildWindowFromPointEx = user32.func('intptr_t __stdcall ChildWindowFromPointEx(intptr_t parent, POINT p, uint32 flags)')
  const GetWindowThreadProcessId = user32.func('uint32 __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32 *pid)')
  const GetGUIThreadInfo = user32.func('bool __stdcall GetGUIThreadInfo(uint32 thread, _Inout_ GUITHREADINFO *info)')
  const GetForegroundWindow = user32.func('intptr_t __stdcall GetForegroundWindow()')
  const SetForegroundWindow = user32.func('bool __stdcall SetForegroundWindow(intptr_t hwnd)')
  const ShowWindow = user32.func('bool __stdcall ShowWindow(intptr_t hwnd, int cmd)')
  const AttachThreadInput = user32.func('bool __stdcall AttachThreadInput(uint32 from, uint32 to, bool attach)')
  const PostMessageW = user32.func('bool __stdcall PostMessageW(intptr_t hwnd, uint32 msg, uintptr_t wParam, intptr_t lParam)')
  const ToUnicode = user32.func('int __stdcall ToUnicode(uint32 vk, uint32 scan, const uint8 *state, void *out, int max, uint32 flags)')
  const GetAsyncKeyState = user32.func('int16 __stdcall GetAsyncKeyState(int vk)')
  const GetKeyState = user32.func('int16 __stdcall GetKeyState(int vk)')
  const GetCurrentThreadId = kernel32.func('uint32 __stdcall GetCurrentThreadId()')
  const OpenProcess = kernel32.func('intptr_t __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)')
  const CloseHandle = kernel32.func('bool __stdcall CloseHandle(intptr_t handle)')
  const QueryFullProcessImageNameW = kernel32.func('bool __stdcall QueryFullProcessImageNameW(intptr_t process, uint32 flags, void *name, _Inout_ uint32 *size)')
  const DwmGetWindowAttribute = dwmapi.func('long __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32 attr, _Out_ uint32 *value, uint32 size)')
  koffi.struct('POWER_THROTTLING', { version: 'uint32', controlMask: 'uint32', stateMask: 'uint32' })
  const SetProcessInformation = kernel32.func('bool __stdcall SetProcessInformation(intptr_t process, int kind, POWER_THROTTLING *info, uint32 size)')
  const timeBeginPeriod = winmm.func('uint32 __stdcall timeBeginPeriod(uint32 ms)')
  const timeEndPeriod = winmm.func('uint32 __stdcall timeEndPeriod(uint32 ms)')

  const ownerOf = (hwnd: number): { pid: number; thread: number } => {
    const pid = [0]
    const thread = GetWindowThreadProcessId(hwnd, pid) as number
    return { pid: pid[0], thread }
  }
  const isOwn = (hwnd: number): boolean => ownerOf(hwnd).pid === process.pid
  const exStyle = (hwnd: number): number => GetWindowLongW(hwnd, -20) as number
  // Windows keeps suspended store apps "visible" but cloaked.
  const isCloaked = (hwnd: number): boolean => {
    const value = [0]
    return DwmGetWindowAttribute(hwnd, 14, value, 4) === 0 && value[0] !== 0
  }
  const title = (hwnd: number): string => {
    const buffer = Buffer.alloc(1024)
    const length = GetWindowTextW(hwnd, buffer, 512) as number
    return buffer.toString('utf16le', 0, length * 2)
  }
  const appName = (hwnd: number): string => {
    const process = OpenProcess(0x1000, false, ownerOf(hwnd).pid) as number
    if (!process) return ''
    const buffer = Buffer.alloc(2048)
    const size = [1024]
    const ok = QueryFullProcessImageNameW(process, 0, buffer, size) as boolean
    CloseHandle(process)
    return ok ? basename(buffer.toString('utf16le', 0, size[0] * 2).replaceAll('\\', '/'), '.exe') : ''
  }
  const windowRect = (hwnd: number): Rect | null => {
    const r = {} as { left: number; top: number; right: number; bottom: number }
    if (!GetWindowRect(hwnd, r)) return null
    return { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top }
  }
  const clientRect = (hwnd: number): Rect | null => {
    const r = {} as { right: number; bottom: number }
    const origin = { x: 0, y: 0 }
    if (!IsWindow(hwnd) || !GetClientRect(hwnd, r) || !ClientToScreen(hwnd, origin)) return null
    return { x: origin.x, y: origin.y, width: r.right, height: r.bottom }
  }
  /** Top-level windows, front to back. */
  function* zOrder(): Generator<number> {
    let hwnd = GetTopWindow(0) as number
    for (let i = 0; hwnd && i < 5000; i++) {
      yield hwnd
      hwnd = GetWindow(hwnd, 2) as number
    }
  }

  /** Finds the innermost control at a point, since that is what expects the message. */
  const childAt = (top: number, at: Point): { hwnd: number; at: Point } => {
    const screen = { ...at }
    ClientToScreen(top, screen)
    let hwnd = top
    let local = { ...at }
    for (let depth = 0; depth < 32; depth++) {
      const child = ChildWindowFromPointEx(hwnd, local, 1 | 2 | 4) as number
      if (!child || child === hwnd) break
      hwnd = child
      local = { ...screen }
      ScreenToClient(hwnd, local)
    }
    return { hwnd, at: local }
  }

  /** The control each window last had clicked, used as its keyboard target while it is in the background. */
  const lastClicked = new Map<number, number>()
  const dragging = new Map<number, number>()

  const keyboardTarget = (top: number): number => {
    const info = { cbSize: koffi.sizeof(GUITHREADINFO) } as { cbSize: number; hwndFocus: number }
    if (GetGUIThreadInfo(ownerOf(top).thread, info) && info.hwndFocus && GetAncestor(info.hwndFocus, 2) === top) return info.hwndFocus
    const last = lastClicked.get(top)
    if (last && IsWindow(last)) return last
    // A background window has no focused control, so use the one filling its middle.
    const r = clientRect(top)
    return r ? childAt(top, { x: r.width >> 1, y: r.height >> 1 }).hwnd : top
  }

  const keyParam = (hook: number, down: boolean, alt: boolean): number => {
    const { scan, extended } = scanOf(hook)
    return (1 | (scan << 16) | (extended ? 1 << 24 : 0) | (alt ? 1 << 29 : 0) | (down ? 0 : 0b11 << 30)) >>> 0
  }

  /**
   * A background window does not see held modifiers, so Shift+A would arrive as "a" and Ctrl+C as "c".
   * This works out the character the user meant, to be sent instead of the key press.
   */
  const characterFor = (combo: Combo): number | null => {
    const key = keyById(combo.key)
    if (!key || combo.mods.includes('alt')) return null
    if (combo.mods.includes('ctrl')) return /^Key[A-Z]$/.test(combo.key) && !combo.mods.includes('shift') ? key.vk - 0x40 : null
    const caps = (GetKeyState(0x14) & 1) !== 0
    if (!combo.mods.includes('shift') && !(caps && combo.key.startsWith('Key'))) return null
    const state = Buffer.alloc(256)
    if (combo.mods.includes('shift')) state[0x10] = 0x80
    if (caps) state[0x14] = 1
    const out = Buffer.alloc(16)
    // Flag 4 leaves the keyboard's own dead-key state alone.
    return ToUnicode(key.vk, scanOf(key.hook).scan, state, out, 8, 4) === 1 && out.readUInt16LE(0) >= 0x20 ? out.readUInt16LE(0) : null
  }

  const inputSize = koffi.sizeof(INPUT)
  const sendVk = (vk: number, scan: number, extended: boolean, down: boolean): void => {
    const dwFlags = (extended ? KEYEVENTF_EXTENDED : 0) | (down ? 0 : KEYEVENTF_KEYUP)
    SendInput(1, [{ type: 1, u: { ki: { wVk: vk, wScan: scan, dwFlags, time: 0, dwExtraInfo: 0 } } }], inputSize)
  }
  const modFlags = (mods: Mod[] = []): number => (mods.includes('shift') ? 4 : 0) | (mods.includes('ctrl') ? 8 : 0)

  const activeWindow = (): string | null => {
    const hwnd = GetForegroundWindow() as number
    return hwnd ? String(hwnd) : null
  }
  const activate = (id: string): void => {
    const hwnd = Number(id)
    if (IsIconic(hwnd)) ShowWindow(hwnd, 9)
    // Windows only lets the foreground program hand over the focus, so borrow its input queue.
    const foreground = GetForegroundWindow() as number
    const mine = GetCurrentThreadId() as number
    const theirs = foreground ? ownerOf(foreground).thread : 0
    const attached = theirs !== 0 && theirs !== mine && (AttachThreadInput(mine, theirs, true) as boolean)
    SetForegroundWindow(hwnd)
    if (attached) AttachThreadInput(mine, theirs, false)
  }
  const giveBack = createGiveBack({ active: activeWindow, front: activeWindow, activate })

  /**
   * A program has one active window at a time, and browsers drop keys sent to their others. So when the
   * user is in a window of the same program, the target is told that it is active just for this input.
   */
  const whileActive = (top: number, input: () => void): void => {
    const user = GetForegroundWindow() as number
    if (!user || user === top || ownerOf(user).pid !== ownerOf(top).pid) return input()
    PostMessageW(top, WM.ACTIVATE, 1, 0)
    input()
    PostMessageW(top, WM.ACTIVATE, 0, 0)
    PostMessageW(user, WM.ACTIVATE, 1, 0)
  }

  /**
   * Browsers count clicks across all their windows, so clicking two of them quickly in the same place
   * would read as a double-click. Every other window of a program is therefore clicked slightly to the side.
   */
  let lastPress = { top: 0, pid: 0, time: -Infinity, nudge: 0 }
  const nudgeFor = (top: number, x: number): number => {
    const { pid } = ownerOf(top)
    const now = performance.now()
    const quick = now - lastPress.time <= DOUBLE_CLICK_MS && lastPress.pid === pid
    const user = GetForegroundWindow() as number
    // Without an earlier click of ours, the one to stay clear of is the user's own.
    const before = quick ? lastPress.nudge : 0
    const other = quick ? lastPress.top !== top : user !== top && user !== 0 && ownerOf(user).pid === pid
    const towardsMiddle = x < (clientRect(top)?.width ?? 0) / 2 ? NUDGE_PX : -NUDGE_PX
    const nudge = other ? (before ? 0 : towardsMiddle) : before
    lastPress = { top, pid, time: now, nudge }
    return nudge
  }

  // Windows 11 goes back to slow 15 ms timers when a program's window is covered or minimized,
  // which is the usual case here. This (4, 4, off) asks it to keep the precise ones.
  SetProcessInformation(-1, 4, { version: 1, controlMask: 4, stateMask: 0 }, 12)

  return {
    screen: () => ({ x: GetSystemMetrics(76), y: GetSystemMetrics(77), width: GetSystemMetrics(78), height: GetSystemMetrics(79) }),
    cursor() {
      const p = { x: 0, y: 0 }
      GetCursorPos(p)
      return p
    },

    moveTo: (p) => void SetCursorPos(p.x, p.y),
    mouse(button, down) {
      // SendInput presses physical buttons, so honour the "swap left and right" setting.
      const swapped = GetSystemMetrics(23) !== 0
      const physical = swapped && button !== 'middle' ? (button === 'left' ? 'right' : 'left') : button
      const dwFlags = down ? BUTTON[physical].inputDown : BUTTON[physical].inputUp
      SendInput(1, [{ type: 0, u: { mi: { dx: 0, dy: 0, mouseData: 0, dwFlags, time: 0, dwExtraInfo: 0 } } }], inputSize)
    },
    key(combo, down) {
      const key = keyById(combo.key)
      if (!key) return
      const { scan, extended } = scanOf(key.hook)
      const mods = combo.mods.map((m) => MOD_KEYS[m])
      if (down) for (const m of mods) sendVk(m.vk, m.scan, false, true)
      sendVk(key.vk, scan, extended, down)
      if (!down) for (const m of mods.reverse()) sendVk(m.vk, m.scan, false, false)
    },

    isHeld: (combo) => [keyById(combo.key)?.vk ?? 0, ...combo.mods.map((m) => MOD_KEYS[m].vk)].some((vk) => (GetAsyncKeyState(vk) as number) < 0),

    windows() {
      const found = []
      for (const hwnd of zOrder()) {
        if (!IsWindowVisible(hwnd) || GetWindow(hwnd, 4) || exStyle(hwnd) & WS_EX_TOOLWINDOW || isCloaked(hwnd) || isOwn(hwnd)) continue
        const text = title(hwnd)
        if (!text || text === 'Program Manager') continue
        const r = clientRect(hwnd)
        found.push({
          id: String(hwnd),
          title: text,
          app: appName(hwnd),
          minimized: IsIconic(hwnd) as boolean,
          width: r?.width ?? 0,
          height: r?.height ?? 0
        })
      }
      return found
    },
    windowAt(p, skipOwn = false) {
      if (!skipOwn) {
        const hwnd = GetAncestor(WindowFromPoint({ x: p.x, y: p.y }), 2) as number
        return hwnd ? { id: String(hwnd), own: isOwn(hwnd) } : null
      }
      for (const hwnd of zOrder()) {
        if (!IsWindowVisible(hwnd) || IsIconic(hwnd) || exStyle(hwnd) & WS_EX_TRANSPARENT || isCloaked(hwnd) || isOwn(hwnd)) continue
        const r = windowRect(hwnd)
        if (r && contains(r, p)) return { id: String(hwnd), own: false }
      }
      return null
    },
    activeWindow,
    clientRect: (id) => clientRect(Number(id)),
    title: (id) => title(Number(id)),
    program: (id) => String(ownerOf(Number(id)).pid),
    activate,

    sendMouse(id, sent) {
      const top = Number(id)
      const nudge = sent.type === 'down' ? nudgeFor(top, sent.x) : sent.type !== 'wheel' && lastPress.top === top && dragging.has(top) ? lastPress.nudge : 0
      const e = { ...sent, x: sent.x + nudge }
      // During a drag every message goes to the control where it began.
      const captured = dragging.get(top)
      let target = childAt(top, e)
      if (captured && e.type !== 'down' && IsWindow(captured)) {
        const local = { x: e.x, y: e.y }
        ClientToScreen(top, local)
        ScreenToClient(captured, local)
        target = { hwnd: captured, at: local }
      }
      const { hwnd, at } = target
      const keys = modFlags(e.mods)
      switch (e.type) {
        case 'down':
          giveBack.before(id)
          lastClicked.set(top, hwnd)
          dragging.set(top, hwnd)
          PostMessageW(hwnd, WM.MOUSEMOVE, keys, packPoint(at))
          PostMessageW(hwnd, e.double ? BUTTON[e.button].dbl : BUTTON[e.button].down, BUTTON[e.button].held | keys, packPoint(at))
          return
        case 'up':
          dragging.delete(top)
          PostMessageW(hwnd, BUTTON[e.button].up, keys, packPoint(at))
          giveBack.after()
          return
        case 'move':
          PostMessageW(hwnd, WM.MOUSEMOVE, (e.button ? BUTTON[e.button].held : 0) | keys, packPoint(at))
          return
        case 'wheel': {
          // Unlike the other mouse messages, the wheel uses screen positions.
          const screen = { ...at }
          ClientToScreen(hwnd, screen)
          PostMessageW(hwnd, WM.MOUSEWHEEL, (((e.clicks * 120) & 0xffff) << 16) >>> 0, packPoint(screen))
        }
      }
    },
    sendKey(id, combo, down) {
      const key = keyById(combo.key)
      if (!key) return
      const top = Number(id)
      const hwnd = keyboardTarget(top)
      const alt = combo.mods.includes('alt')
      const char = characterFor(combo)
      if (char !== null) {
        if (down) whileActive(top, () => PostMessageW(hwnd, WM.CHAR, char, keyParam(key.hook, true, false)))
        return
      }
      const message = down ? (alt ? WM.SYSKEYDOWN : WM.KEYDOWN) : alt ? WM.SYSKEYUP : WM.KEYUP
      whileActive(top, () => PostMessageW(hwnd, message, key.vk, keyParam(key.hook, down, alt)))
    },
    sendMod(id, mod, down) {
      const m = MOD_KEYS[mod]
      const top = Number(id)
      whileActive(top, () => PostMessageW(keyboardTarget(top), down ? WM.KEYDOWN : WM.KEYUP, m.vk, keyParam(m.scan, down, false)))
    },

    preciseTiming: (on) => void (on ? timeBeginPeriod(1) : timeEndPeriod(1))
  }
}
