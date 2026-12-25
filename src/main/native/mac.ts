import koffi from 'koffi'
import { contains } from '../../shared/geometry'
import { keyById, type Mod } from '../../shared/keys'
import type { MouseButton, Point, Rect } from '../../shared/types'
import type { Backend } from './backend'
import { createGiveBack } from './give-back'

const BUTTON: Record<MouseButton, { number: number; down: number; up: number; drag: number }> = {
  left: { number: 0, down: 1, up: 2, drag: 6 },
  right: { number: 1, down: 3, up: 4, drag: 7 },
  middle: { number: 2, down: 25, up: 26, drag: 27 }
}
const MOUSE_MOVED = 5
const MOD: Record<Mod, { key: number; flag: number }> = {
  ctrl: { key: 55, flag: 0x100000 },
  shift: { key: 56, flag: 0x20000 },
  alt: { key: 58, flag: 0x80000 }
}
/** macOS sets this for arrows, F keys and the keys around them. */
const FN_FLAG = 0x800000
const FN_KEYS = /^(F\d+|Arrow.*|Page.*|Home|End|Insert|Delete)$/

const FIELD = { clickState: 1, buttonNumber: 3, window: 51, windowUnderPointer: 91, windowHandlingPointer: 92 }
const UTF8 = 0x08000100
const ON_SCREEN_ONLY = 1
const EXCLUDE_DESKTOP = 16
/** The window list is slow to fetch, and is asked for before every click. */
const LIST_MAX_AGE_MS = 30
const ACTIVE_MAX_AGE_MS = 250
/** How long the pointer may take to get where it was sent. */
const SETTLE_MS = 100

/** NSActivityUserInitiatedAllowingIdleSystemSleep and NSActivityLatencyCritical. */
const TIME_CRITICAL = 0xff00efffffn

type Ref = unknown
interface Win {
  id: number
  pid: number
  layer: number
  alpha: number
  app: string
  title: string
  rect: Rect
}

/** Positions are screen points from the top left, which is also what the input hook reports. */
export function createMacBackend(): Backend {
  const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
  const services = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices')

  koffi.struct('CGPoint', { x: 'double', y: 'double' })
  koffi.struct('CGRect', { x: 'double', y: 'double', width: 'double', height: 'double' })

  const CFRelease = cf.func('void CFRelease(void *ref)')
  const CFStringCreateWithCString = cf.func('void *CFStringCreateWithCString(void *allocator, const char *text, uint32 encoding)')
  const CFStringGetCString = cf.func('bool CFStringGetCString(void *string, _Out_ uint8 *buffer, long size, uint32 encoding)')
  const CFArrayGetCount = cf.func('long CFArrayGetCount(void *array)')
  const CFArrayGetValueAtIndex = cf.func('void *CFArrayGetValueAtIndex(void *array, long index)')
  const CFDictionaryGetValue = cf.func('void *CFDictionaryGetValue(void *dictionary, void *key)')
  const CFNumberGetValue = cf.func('bool CFNumberGetValue(void *number, long type, _Out_ double *value)')
  const CFBooleanGetValue = cf.func('bool CFBooleanGetValue(void *boolean)')
  const CFBooleanTrue = koffi.decode(cf.symbol('kCFBooleanTrue', 'void *'), 'void *') as Ref

  const CGEventCreate = services.func('void *CGEventCreate(void *source)')
  const CGEventGetLocation = services.func('CGPoint CGEventGetLocation(void *event)')
  const CGEventCreateMouseEvent = services.func('void *CGEventCreateMouseEvent(void *source, uint32 type, CGPoint at, uint32 button)')
  const CGEventCreateKeyboardEvent = services.func('void *CGEventCreateKeyboardEvent(void *source, uint16 key, bool down)')
  // The C function takes a variable number of wheels, which Apple silicon passes differently.
  const CGEventCreateScrollWheelEvent = services.func(
    'void *CGEventCreateScrollWheelEvent2(void *source, uint32 units, uint32 wheels, int32 wheel1, int32 wheel2, int32 wheel3)'
  )
  const CGEventSetLocation = services.func('void CGEventSetLocation(void *event, CGPoint at)')
  const CGEventSetFlags = services.func('void CGEventSetFlags(void *event, uint64 flags)')
  const CGEventSetIntegerValueField = services.func('void CGEventSetIntegerValueField(void *event, uint32 field, int64 value)')
  // Also not in Apple's headers. Windows in the background ignore a click that lacks it.
  const CGEventSetWindowLocation = services.func('void CGEventSetWindowLocation(void *event, CGPoint at)')
  const CGEventPost = services.func('void CGEventPost(uint32 tap, void *event)')
  const CGEventPostToPid = services.func('void CGEventPostToPid(int32 pid, void *event)')
  const CGEventSourceKeyState = services.func('bool CGEventSourceKeyState(int32 state, uint16 key)')
  const CGWindowListCopyWindowInfo = services.func('void *CGWindowListCopyWindowInfo(uint32 options, uint32 window)')
  const CGRectMakeWithDictionaryRepresentation = services.func('bool CGRectMakeWithDictionaryRepresentation(void *dictionary, _Out_ CGRect *rect)')
  const CGGetActiveDisplayList = services.func('int32 CGGetActiveDisplayList(uint32 max, _Out_ uint32 *displays, _Out_ uint32 *count)')
  const CGDisplayBounds = services.func('CGRect CGDisplayBounds(uint32 display)')

  const AXUIElementCreateApplication = services.func('void *AXUIElementCreateApplication(int32 pid)')
  const AXUIElementSetMessagingTimeout = services.func('int32 AXUIElementSetMessagingTimeout(void *element, float seconds)')
  const AXUIElementCopyAttributeValue = services.func('int32 AXUIElementCopyAttributeValue(void *element, void *name, _Out_ void **value)')
  const AXUIElementSetAttributeValue = services.func('int32 AXUIElementSetAttributeValue(void *element, void *name, void *value)')
  const AXUIElementPerformAction = services.func('int32 AXUIElementPerformAction(void *element, void *name)')
  // Not in Apple's headers, but the only link between the two ways macOS names a window.
  const AXUIElementGetWindow = services.func('int32 _AXUIElementGetWindow(void *element, _Out_ uint32 *id)')

  const objc = koffi.load('/usr/lib/libobjc.A.dylib')
  const selector = objc.func('void *sel_registerName(const char *name)')
  const processInfo = objc.func('void *objc_getClass(const char *name)')('NSProcessInfo') as Ref
  // One C function that has to be declared once for each way it is called.
  const send = objc.func('void *objc_msgSend(void *target, void *selector)')
  const beginActivity = objc.func('void *objc_msgSend(void *target, void *selector, uint64 options, void *reason)')
  const endActivity = objc.func('void objc_msgSend(void *target, void *selector, void *activity)')

  const strings = new Map<string, Ref>()
  const str = (text: string): Ref => {
    if (!strings.has(text)) strings.set(text, CFStringCreateWithCString(null, text, UTF8))
    return strings.get(text)
  }
  const text = (ref: Ref): string => {
    if (!ref) return ''
    const buffer = Buffer.alloc(1024)
    return CFStringGetCString(ref, buffer, buffer.length, UTF8) ? buffer.toString('utf8', 0, buffer.indexOf(0)) : ''
  }
  const number = (ref: Ref): number => {
    const value = [0]
    return ref && CFNumberGetValue(ref, 13, value) ? value[0] : 0
  }

  // Windows

  const fetchWindows = (options: number): Win[] => {
    const list = CGWindowListCopyWindowInfo(options | EXCLUDE_DESKTOP, 0) as Ref
    if (!list) return []
    const found: Win[] = []
    const count = CFArrayGetCount(list) as number
    for (let i = 0; i < count; i++) {
      const info = CFArrayGetValueAtIndex(list, i) as Ref
      const get = (key: string): Ref => CFDictionaryGetValue(info, str(key))
      const r = { x: 0, y: 0, width: 0, height: 0 }
      const bounds = get('kCGWindowBounds')
      if (bounds) CGRectMakeWithDictionaryRepresentation(bounds, r)
      found.push({
        id: number(get('kCGWindowNumber')),
        pid: number(get('kCGWindowOwnerPID')),
        layer: number(get('kCGWindowLayer')),
        alpha: number(get('kCGWindowAlpha')),
        app: text(get('kCGWindowOwnerName')),
        title: text(get('kCGWindowName')),
        rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
      })
    }
    CFRelease(list)
    return found
  }
  let staleBefore = -Infinity
  const cached = (options: number): (() => Win[]) => {
    let at = -Infinity
    let list: Win[] = []
    return () => {
      if (at < staleBefore || performance.now() - at > LIST_MAX_AGE_MS) {
        list = fetchWindows(options)
        at = performance.now()
      }
      return list
    }
  }
  /** Front to back. */
  const onScreen = cached(ON_SCREEN_ONLY)
  /** Also windows that are minimized or on another desktop. */
  const everywhere = cached(0)
  const isNormal = (w: Win): boolean => w.layer === 0 && w.alpha > 0 && w.rect.width > 40 && w.rect.height > 40
  const find = (id: string): Win | undefined => onScreen().find((w) => w.id === Number(id)) ?? everywhere().find((w) => w.id === Number(id))

  /** Runs `use` for each window of a program, through the accessibility system. */
  const eachAccessible = (pid: number, use: (window: Ref, id: number, app: Ref) => void): void => {
    // Asking our own process would make the app wait for itself.
    if (pid === process.pid) return
    const app = AXUIElementCreateApplication(pid) as Ref
    AXUIElementSetMessagingTimeout(app, 0.5)
    const list = [null as Ref]
    if (AXUIElementCopyAttributeValue(app, str('AXWindows'), list) === 0 && list[0]) {
      const count = CFArrayGetCount(list[0]) as number
      for (let i = 0; i < count; i++) {
        const window = CFArrayGetValueAtIndex(list[0], i) as Ref
        const id = [0]
        if (AXUIElementGetWindow(window, id) === 0) use(window, id[0], app)
      }
      CFRelease(list[0])
    }
    CFRelease(app)
  }
  /** Titles are hidden from the window list unless the user allows screen recording, so ask here instead. */
  const accessibleTitles = (pid: number): Map<number, string> => {
    const titles = new Map<number, string>()
    eachAccessible(pid, (window, id) => {
      const value = [null as Ref]
      if (AXUIElementCopyAttributeValue(window, str('AXTitle'), value) !== 0 || !value[0]) return
      titles.set(id, text(value[0]))
      CFRelease(value[0])
    })
    return titles
  }

  // Input

  const post = (event: Ref, pid?: number): void => {
    if (!event) return
    if (pid === undefined) CGEventPost(0, event)
    else CGEventPostToPid(pid, event)
    CFRelease(event)
  }
  const flagsOf = (mods: Mod[] = []): number => mods.reduce((f, m) => f | MOD[m].flag, 0)
  const cursor = (): Point => {
    const event = CGEventCreate(null) as Ref
    const p = CGEventGetLocation(event) as Point
    CFRelease(event)
    return { x: Math.round(p.x), y: Math.round(p.y) }
  }
  // The pointer arrives a moment after it is moved, so a click right away must not ask where it is.
  let aimed: { at: Point; time: number } | null = null
  const clickPoint = (): Point => (aimed && performance.now() - aimed.time < SETTLE_MS ? aimed.at : cursor())
  const mouseEvent = (type: number, at: Point, button: number, clicks: number, flags = 0): Ref => {
    const event = CGEventCreateMouseEvent(null, type, { x: at.x, y: at.y }, button) as Ref
    CGEventSetIntegerValueField(event, FIELD.buttonNumber, button)
    CGEventSetIntegerValueField(event, FIELD.clickState, clicks)
    CGEventSetFlags(event, flags)
    return event
  }
  const keyEvent = (combo: { key: string; mods: Mod[] }, down: boolean): Ref => {
    const key = keyById(combo.key)
    if (!key) return null
    const event = CGEventCreateKeyboardEvent(null, key.mac, down) as Ref
    CGEventSetFlags(event, flagsOf(combo.mods) | (FN_KEYS.test(combo.key) ? FN_FLAG : 0))
    return event
  }
  const modEvent = (mod: Mod, down: boolean, flags: number): Ref => {
    const event = CGEventCreateKeyboardEvent(null, MOD[mod].key, down) as Ref
    CGEventSetFlags(event, flags)
    return event
  }

  const displays = (): Rect[] => {
    const ids = new Uint32Array(16)
    const count = [0]
    CGGetActiveDisplayList(16, ids, count)
    return Array.from(ids.slice(0, count[0]), (d) => CGDisplayBounds(d) as Rect)
  }
  /** The Dock and others keep invisible windows over the whole screen that let clicks through. */
  const coversDisplay = ({ rect }: Win): boolean =>
    displays().some((d) => rect.x <= d.x && rect.y <= d.y && rect.x + rect.width >= d.x + d.width && rect.y + rect.height >= d.y + d.height)
  const frontWindow = (): Win | undefined => onScreen().find(isNormal)
  /** Being drawn in front comes first; only an active program with this window focused takes clicks. */
  const takesInput = (w: Win): boolean => {
    if (w.pid === process.pid) return true
    const app = AXUIElementCreateApplication(w.pid) as Ref
    AXUIElementSetMessagingTimeout(app, 0.5)
    const value = [null as Ref]
    // Programs that do not answer are taken to be ready, since there is no better information.
    let ready = true
    if (AXUIElementCopyAttributeValue(app, str('AXFrontmost'), value) === 0 && value[0]) {
      ready = CFBooleanGetValue(value[0]) as boolean
      CFRelease(value[0])
    }
    if (ready && AXUIElementCopyAttributeValue(app, str('AXFocusedWindow'), value) === 0 && value[0]) {
      const id = [0]
      if (AXUIElementGetWindow(value[0], id) === 0) ready = id[0] === w.id
      CFRelease(value[0])
    }
    CFRelease(app)
    return ready
  }
  let checked: { list: Win[]; id: string | null; until: number } | null = null
  /** The window that takes input, or null while the system is still switching. */
  const activeWindow = (): string | null => {
    const list = onScreen()
    if (checked?.list !== list) {
      const front = frontWindow()
      const id = front ? String(front.id) : null
      const now = performance.now()
      // Asking a program takes time that fast clicking does not have. While the same window
      // stays in front, a "yes" holds for a moment; a "no" is always asked again.
      if (checked && id !== null && id === checked.id && now < checked.until) checked.list = list
      else checked = { list, id: front && takesInput(front) ? id : null, until: now + ACTIVE_MAX_AGE_MS }
    }
    return checked.id
  }
  const activate = (id: string): void => {
    const w = find(id)
    if (!w) return
    eachAccessible(w.pid, (window, windowId, app) => {
      if (windowId !== w.id) return
      AXUIElementSetAttributeValue(window, str('AXMain'), CFBooleanTrue)
      AXUIElementPerformAction(window, str('AXRaise'))
      AXUIElementSetAttributeValue(app, str('AXFrontmost'), CFBooleanTrue)
    })
    staleBefore = performance.now()
    checked = null
  }

  // A click brings its window to the front even when sent in the background.
  const giveBack = createGiveBack({ active: activeWindow, front: () => (frontWindow() ? String(frontWindow()!.id) : null), activate })

  let activity: Ref = null

  return {
    oneWindowPerProgram: true,
    screen() {
      const all = displays()
      const x = Math.min(...all.map((r) => r.x))
      const y = Math.min(...all.map((r) => r.y))
      return { x, y, width: Math.max(...all.map((r) => r.x + r.width)) - x, height: Math.max(...all.map((r) => r.y + r.height)) - y }
    },
    cursor,

    moveTo(p) {
      aimed = { at: { x: p.x, y: p.y }, time: performance.now() }
      post(mouseEvent(MOUSE_MOVED, p, 0, 0))
    },
    inactiveAt(p) {
      // Menus and other floating things take clicks as they are.
      const top = onScreen().find((w) => w.alpha > 0 && contains(w.rect, p) && (w.layer === 0 || !coversDisplay(w)))
      if (!top || !isNormal(top) || top.pid === process.pid || String(top.id) === activeWindow()) return null
      return String(top.id)
    },
    mouse(button, down, second = false) {
      const b = BUTTON[button]
      post(mouseEvent(down ? b.down : b.up, clickPoint(), b.number, second ? 2 : 1))
    },
    key(combo, down) {
      let flags = 0
      if (down) for (const m of combo.mods) post(modEvent(m, true, (flags |= MOD[m].flag)))
      post(keyEvent(combo, down))
      if (down) return
      flags = flagsOf(combo.mods)
      for (const m of [...combo.mods].reverse()) post(modEvent(m, false, (flags &= ~MOD[m].flag)))
    },

    isHeld: (combo) => [keyById(combo.key)?.mac ?? 0xffff, ...combo.mods.map((m) => MOD[m].key)].some((code) => CGEventSourceKeyState(0, code) as boolean),

    windows() {
      const titles = new Map<number, Map<number, string>>()
      return fetchWindows(ON_SCREEN_ONLY)
        .filter((w) => isNormal(w) && w.pid !== process.pid)
        .map((w) => {
          if (!titles.has(w.pid)) titles.set(w.pid, accessibleTitles(w.pid))
          const title = titles.get(w.pid)!.get(w.id) || w.title || w.app
          return { id: String(w.id), title, app: w.app, minimized: false, width: w.rect.width, height: w.rect.height }
        })
    },
    windowAt(p, skipOwn = false) {
      const w = onScreen().find((x) => x.alpha > 0 && contains(x.rect, p) && (x.pid === process.pid ? !skipOwn : isNormal(x)))
      return w ? { id: String(w.id), own: w.pid === process.pid } : null
    },
    activeWindow,
    clientRect: (id) => find(id)?.rect ?? null,
    title(id) {
      const w = find(id)
      return w ? accessibleTitles(w.pid).get(w.id) || w.title || w.app : ''
    },
    program: (id) => String(find(id)?.pid ?? id),
    answer(id) {
      const w = find(id)
      if (!w || w.pid === process.pid) return
      const app = AXUIElementCreateApplication(w.pid) as Ref
      AXUIElementSetMessagingTimeout(app, 1)
      const value = [null as Ref]
      if (AXUIElementCopyAttributeValue(app, str('AXFocusedWindow'), value) === 0 && value[0]) CFRelease(value[0])
      CFRelease(app)
    },
    activate,

    sendMouse(id, e) {
      const w = find(id)
      if (!w) return
      const at = { x: w.rect.x + e.x, y: w.rect.y + e.y }
      const aim = (event: Ref): void => {
        CGEventSetIntegerValueField(event, FIELD.window, w.id)
        CGEventSetIntegerValueField(event, FIELD.windowUnderPointer, w.id)
        CGEventSetIntegerValueField(event, FIELD.windowHandlingPointer, w.id)
        CGEventSetWindowLocation(event, { x: e.x, y: e.y })
        post(event, w.pid)
      }
      const flags = flagsOf(e.mods)
      if (e.type === 'wheel') {
        const event = CGEventCreateScrollWheelEvent(null, 1, 1, e.clicks * 3, 0, 0) as Ref
        CGEventSetLocation(event, at)
        return aim(event)
      }
      if (e.type === 'move') return aim(mouseEvent(e.button ? BUTTON[e.button].drag : MOUSE_MOVED, at, e.button ? BUTTON[e.button].number : 0, 0, flags))
      const b = BUTTON[e.button]
      if (e.type === 'down') {
        giveBack.before(id)
        aim(mouseEvent(MOUSE_MOVED, at, 0, 0, flags))
      }
      aim(mouseEvent(e.type === 'down' ? b.down : b.up, at, b.number, e.double ? 2 : 1, flags))
      if (e.type === 'up') giveBack.after()
    },
    sendKey(id, combo, down) {
      const w = find(id)
      if (w) post(keyEvent(combo, down), w.pid)
    },
    sendMod(id, mod, down) {
      const w = find(id)
      if (w) post(modEvent(mod, down, down ? MOD[mod].flag : 0), w.pid)
    },

    preciseTiming(on) {
      // macOS slows down the timers of programs the user is not looking at, which is the usual case here.
      const info = send(processInfo, selector('processInfo')) as Ref
      if (on && !activity) {
        const token = beginActivity(info, selector('beginActivityWithOptions:reason:'), TIME_CRITICAL, str('Clicking')) as Ref
        activity = send(token, selector('retain')) as Ref
      } else if (!on && activity) {
        endActivity(info, selector('endActivity:'), activity)
        send(activity, selector('release'))
        activity = null
      }
    }
  }
}
