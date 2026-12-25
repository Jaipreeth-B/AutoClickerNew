import koffi from 'koffi'
import { contains } from '../../shared/geometry'
import { keyById, MOD_KEYS, type Mod } from '../../shared/keys'
import type { MouseButton, Point, Rect } from '../../shared/types'
import type { Backend } from './backend'

const BUTTON: Record<MouseButton, number> = { left: 1, middle: 2, right: 3 }
const EVENT = { KeyPress: 2, KeyRelease: 3, ButtonPress: 4, ButtonRelease: 5, MotionNotify: 6, FocusIn: 9, ClientMessage: 33 }
/** Event mask an X client selects to receive each event type. */
const MASK: Record<number, number> = { 2: 1, 3: 2, 4: 4, 5: 8, 6: 64 }
const NUM_LOCK = 0x10
/** Longer than any program waits for the second half of a double-click. */
const DOUBLE_CLICK_MS = 600
const MOD_STATE: Record<Mod, number> = { shift: 1, ctrl: 4, alt: 8 }

export function createX11Backend(): Backend {
  const x11 = koffi.load('libX11.so.6')
  const xtst = koffi.load('libXtst.so.6')

  const XOpenDisplay = x11.func('void *XOpenDisplay(const char *name)')
  const XDefaultRootWindow = x11.func('ulong XDefaultRootWindow(void *d)')
  const XDisplayWidth = x11.func('int XDisplayWidth(void *d, int screen)')
  const XDisplayHeight = x11.func('int XDisplayHeight(void *d, int screen)')
  const XFlush = x11.func('int XFlush(void *d)')
  const XFree = x11.func('int XFree(void *p)')
  const XInternAtom = x11.func('ulong XInternAtom(void *d, const char *name, bool onlyIfExists)')
  const XQueryPointer = x11.func(
    'bool XQueryPointer(void *d, ulong w, _Out_ ulong *root, _Out_ ulong *child, _Out_ int *rx, _Out_ int *ry, _Out_ int *wx, _Out_ int *wy, _Out_ uint *mask)'
  )
  const XGetWindowProperty = x11.func(
    'int XGetWindowProperty(void *d, ulong w, ulong prop, long offset, long length, bool del, ulong reqType, _Out_ ulong *type, _Out_ int *format, _Out_ ulong *n, _Out_ ulong *left, _Out_ void **data)'
  )
  const XGetGeometry = x11.func(
    'int XGetGeometry(void *d, ulong w, _Out_ ulong *root, _Out_ int *x, _Out_ int *y, _Out_ uint *width, _Out_ uint *height, _Out_ uint *border, _Out_ uint *depth)'
  )
  const XGetWindowAttributes = x11.func('int XGetWindowAttributes(void *d, ulong w, void *attributes)')
  const XTranslateCoordinates = x11.func(
    'bool XTranslateCoordinates(void *d, ulong from, ulong to, int x, int y, _Out_ int *dx, _Out_ int *dy, _Out_ ulong *child)'
  )
  const XSendEvent = x11.func('int XSendEvent(void *d, ulong w, bool propagate, long mask, void *event)')
  const XKeysymToKeycode = x11.func('uint8 XKeysymToKeycode(void *d, ulong sym)')
  const XQueryKeymap = x11.func('int XQueryKeymap(void *d, _Out_ uint8 *keys)')
  const XTestFakeMotionEvent = xtst.func('int XTestFakeMotionEvent(void *d, int screen, int x, int y, ulong delay)')
  const XTestFakeButtonEvent = xtst.func('int XTestFakeButtonEvent(void *d, uint button, bool press, ulong delay)')
  const XTestFakeKeyEvent = xtst.func('int XTestFakeKeyEvent(void *d, uint keycode, bool press, ulong delay)')

  const display = XOpenDisplay(null) as unknown
  if (!display) throw new Error('Could not connect to the X11 display. On Wayland, log in with an X11 session instead.')

  // Xlib's default handler ends the whole program when a window closes at the wrong moment.
  const ErrorHandler = koffi.proto('int XErrorHandler(void *d, void *event)')
  x11.func('void *XSetErrorHandler(XErrorHandler *handler)')(koffi.register(() => 0, koffi.pointer(ErrorHandler)))

  const root = XDefaultRootWindow(display) as number
  const atoms = new Map<string, number>()
  const atom = (name: string): number => {
    if (!atoms.has(name)) atoms.set(name, XInternAtom(display, name, false) as number)
    return atoms.get(name)!
  }

  const property = (w: number, name: string, max = 4096): { format: number; count: number; data: unknown } | null => {
    const [type, format, count, left, data] = [[0], [0], [0], [0], [null as unknown]]
    if (XGetWindowProperty(display, w, atom(name), 0, max, false, 0, type, format, count, left, data) !== 0 || !data[0]) return null
    return { format: format[0], count: Number(count[0]), data: data[0] }
  }
  const numbers = (w: number, name: string): number[] => {
    const p = property(w, name)
    if (!p) return []
    const out = p.format === 32 && p.count ? Array.from(koffi.decode(p.data, 'ulong', p.count) as ArrayLike<number | bigint>, Number) : []
    XFree(p.data)
    return out
  }
  const text = (w: number, name: string): string => {
    const p = property(w, name)
    if (!p) return ''
    const out = p.format === 8 && p.count ? Buffer.from(koffi.decode(p.data, 'uint8', p.count) as Uint8Array).toString('utf8') : ''
    XFree(p.data)
    return out
  }

  const translate = (from: number, to: number, p: Point): (Point & { child: number }) | null => {
    const [x, y, child] = [[0], [0], [0]]
    return XTranslateCoordinates(display, from, to, p.x, p.y, x, y, child) ? { x: x[0], y: y[0], child: Number(child[0]) } : null
  }
  const clientRect = (w: number): Rect | null => {
    const [r, x, y, width, height, border, depth] = [[0], [0], [0], [0], [0], [0], [0]]
    if (!XGetGeometry(display, w, r, x, y, width, height, border, depth)) return null
    const origin = translate(w, root, { x: 0, y: 0 })
    return origin && { x: origin.x, y: origin.y, width: width[0], height: height[0] }
  }
  const title = (w: number): string => text(w, '_NET_WM_NAME') || text(w, 'WM_NAME')
  const isOwn = (w: number): boolean => numbers(w, '_NET_WM_PID')[0] === process.pid
  const isHidden = (w: number): boolean => numbers(w, '_NET_WM_STATE').includes(atom('_NET_WM_STATE_HIDDEN'))

  /** True if some program is listening for these events on this window. */
  const listens = (w: number, mask: number): boolean => {
    const attributes = Buffer.alloc(136)
    // all_event_masks sits at byte 96 of XWindowAttributes on 64-bit systems.
    return (XGetWindowAttributes(display, w, attributes) as number) !== 0 && (attributes.readUInt32LE(96) & mask) !== 0
  }

  /** The innermost window at a point that wants this kind of event, which is where real input would go. */
  const targetAt = (top: number, at: Point, mask: number): { w: number; at: Point } => {
    let current = { w: top, at: { x: at.x, y: at.y } }
    let found = current
    for (let depth = 0; depth < 32; depth++) {
      const child = translate(current.w, current.w, current.at)?.child
      const inner = child ? translate(current.w, child, current.at) : null
      if (!child || !inner) break
      current = { w: child, at: { x: inner.x, y: inner.y } }
      if (listens(child, mask)) found = current
    }
    return found
  }

  const time = (): number => Math.floor(performance.now()) >>> 0
  /** Builds an XKeyEvent / XButtonEvent / XMotionEvent, which share this layout on 64-bit systems. */
  const send = (type: number, top: number, place: Point, state: number, detail: number): void => {
    const { w, at } = targetAt(top, place, MASK[type])
    const e = Buffer.alloc(192)
    const screen = translate(w, root, at) ?? at
    e.writeInt32LE(type, 0)
    e.writeInt32LE(1, 16)
    e.writeBigUInt64LE(BigInt(w), 32)
    e.writeBigUInt64LE(BigInt(root), 40)
    e.writeBigUInt64LE(BigInt(time()), 56)
    e.writeInt32LE(at.x, 64)
    e.writeInt32LE(at.y, 68)
    e.writeInt32LE(screen.x, 72)
    e.writeInt32LE(screen.y, 76)
    e.writeUInt32LE(state, 80)
    if (type !== EVENT.MotionNotify) e.writeUInt32LE(detail, 84)
    e.writeInt32LE(1, 88)
    XSendEvent(display, w, false, MASK[type], e)
    XFlush(display)
  }
  /**
   * Browsers ignore keys, and pull themselves to the front on a click, unless they think they are focused.
   * This tells only that window so; the real focus stays where it is.
   */
  const pretendFocus = (top: number): void => {
    if (numbers(root, '_NET_ACTIVE_WINDOW')[0] === top) return
    const e = Buffer.alloc(192)
    e.writeInt32LE(EVENT.FocusIn, 0)
    e.writeInt32LE(1, 16)
    e.writeBigUInt64LE(BigInt(top), 32)
    e.writeInt32LE(3, 44)
    XSendEvent(display, top, false, 1 << 21, e)
  }
  /**
   * Browsers count clicks across all their windows, so clicking two of them quickly would read as a
   * double-click. Clicks only count together if their lock keys match, so this flips Num Lock in the
   * events, never the real key, each time the window changes.
   */
  let lastPress = { top: 0, time: -Infinity, lock: 0 }
  const lockFor = (top: number): number => {
    const now = performance.now()
    const before = now - lastPress.time > DOUBLE_CLICK_MS ? pointerState() & NUM_LOCK : lastPress.lock
    const lock = top === lastPress.top && now - lastPress.time <= DOUBLE_CLICK_MS ? lastPress.lock : before ^ NUM_LOCK
    lastPress = { top, time: now, lock }
    return lock
  }
  const stateOf = (mods: Mod[] = []): number => mods.reduce((s, m) => s | MOD_STATE[m], 0)
  const keycode = (sym: number): number => XKeysymToKeycode(display, sym) as number

  /** Where each window was last clicked. Its keyboard input goes there too, or to the middle by default. */
  const lastClicked = new Map<number, Point>()
  const typingPlace = (top: number): Point => {
    const r = clientRect(top)
    return lastClicked.get(top) ?? { x: (r?.width ?? 2) >> 1, y: (r?.height ?? 2) >> 1 }
  }

  const pointerState = (): number => {
    const [r, c, x, y, wx, wy, mask] = [[0], [0], [0], [0], [0], [0], [0]]
    XQueryPointer(display, root, r, c, x, y, wx, wy, mask)
    return mask[0]
  }

  return {
    screen: () => ({ x: 0, y: 0, width: XDisplayWidth(display, 0), height: XDisplayHeight(display, 0) }),
    cursor() {
      const [r, c, x, y, wx, wy, m] = [[0], [0], [0], [0], [0], [0], [0]]
      XQueryPointer(display, root, r, c, x, y, wx, wy, m)
      return { x: x[0], y: y[0] }
    },

    moveTo(p) {
      XTestFakeMotionEvent(display, -1, p.x, p.y, 0)
      XFlush(display)
    },
    mouse(button, down) {
      XTestFakeButtonEvent(display, BUTTON[button], down, 0)
      XFlush(display)
    },
    key(combo, down) {
      const key = keyById(combo.key)
      if (!key) return
      const mods = combo.mods.map((m) => keycode(MOD_KEYS[m].sym))
      if (down) for (const m of mods) XTestFakeKeyEvent(display, m, true, 0)
      XTestFakeKeyEvent(display, keycode(key.sym), down, 0)
      if (!down) for (const m of mods.reverse()) XTestFakeKeyEvent(display, m, false, 0)
      XFlush(display)
    },

    isHeld(combo) {
      const keys = Buffer.alloc(32)
      XQueryKeymap(display, keys)
      const syms = [keyById(combo.key)?.sym ?? 0, ...combo.mods.map((m) => MOD_KEYS[m].sym)]
      return syms.map(keycode).some((code) => (keys[code >> 3] & (1 << (code & 7))) !== 0)
    },

    windows() {
      return numbers(root, '_NET_CLIENT_LIST')
        .filter((w) => !isOwn(w) && title(w))
        .map((w) => {
          const r = clientRect(w)
          const app = text(w, 'WM_CLASS').split('\0').filter(Boolean).at(-1) ?? ''
          return { id: String(w), title: title(w), app, minimized: isHidden(w), width: r?.width ?? 0, height: r?.height ?? 0 }
        })
    },
    windowAt(p, skipOwn = false) {
      for (const w of numbers(root, '_NET_CLIENT_LIST_STACKING').reverse()) {
        const own = isOwn(w)
        if ((own && skipOwn) || isHidden(w)) continue
        const r = clientRect(w)
        if (r && contains(r, p)) return { id: String(w), own }
      }
      return null
    },
    activeWindow() {
      const w = numbers(root, '_NET_ACTIVE_WINDOW')[0]
      return w ? String(w) : null
    },
    clientRect: (id) => clientRect(Number(id)),
    title: (id) => title(Number(id)),
    program: (id) => String(numbers(Number(id), '_NET_WM_PID')[0] ?? id),
    activate(id) {
      const e = Buffer.alloc(192)
      e.writeInt32LE(EVENT.ClientMessage, 0)
      e.writeInt32LE(1, 16)
      e.writeBigUInt64LE(BigInt(id), 32)
      e.writeBigUInt64LE(BigInt(atom('_NET_ACTIVE_WINDOW')), 40)
      e.writeInt32LE(32, 48)
      e.writeBigInt64LE(2n, 56)
      XSendEvent(display, root, false, (1 << 19) | (1 << 20), e)
      XFlush(display)
    },

    sendMouse(id, e) {
      const top = Number(id)
      const state = stateOf(e.mods)
      switch (e.type) {
        case 'down':
          pretendFocus(top)
          lastClicked.set(top, { x: e.x, y: e.y })
          send(EVENT.MotionNotify, top, e, state, 0)
          send(EVENT.ButtonPress, top, e, state | lockFor(top), BUTTON[e.button])
          return
        case 'up':
          send(EVENT.ButtonRelease, top, e, state | lastPress.lock | (0x80 << BUTTON[e.button]), BUTTON[e.button])
          return
        case 'move':
          send(EVENT.MotionNotify, top, e, state | (e.button ? 0x80 << BUTTON[e.button] : 0), 0)
          return
        case 'wheel': {
          const button = e.clicks > 0 ? 4 : 5
          for (let i = 0; i < Math.abs(e.clicks); i++) {
            send(EVENT.ButtonPress, top, e, state, button)
            send(EVENT.ButtonRelease, top, e, state, button)
          }
        }
      }
    },
    sendKey(id, combo, down) {
      const key = keyById(combo.key)
      if (!key) return
      const top = Number(id)
      if (down) pretendFocus(top)
      send(down ? EVENT.KeyPress : EVENT.KeyRelease, top, typingPlace(top), stateOf(combo.mods), keycode(key.sym))
    },
    sendMod(id, mod, down) {
      const top = Number(id)
      send(down ? EVENT.KeyPress : EVENT.KeyRelease, top, typingPlace(top), 0, keycode(MOD_KEYS[mod].sym))
    },

    preciseTiming: () => {}
  }
}
