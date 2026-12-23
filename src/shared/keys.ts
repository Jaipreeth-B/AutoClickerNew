/**
 * One table for every key the app understands. `id` is the browser's
 * KeyboardEvent.code, so the UI can use key events directly.
 */
export interface KeyDef {
  id: string
  label: string
  /** Electron accelerator name, used for global hotkeys. */
  accel: string
  /** Code reported by the global input hook (a scan code, with a prefix for extended keys). */
  hook: number
  /** Windows virtual-key code. */
  vk: number
  /** X11 keysym. */
  sym: number
  /** macOS virtual key code. */
  mac: number
  /** Produces text, so it is only allowed as a hotkey together with Ctrl or Alt. */
  typing: boolean
}

/** True in both the app and its pages when running on a Mac. */
export const IS_MAC = typeof process !== 'undefined' ? process.platform === 'darwin' : navigator.platform.startsWith('Mac')

/** "ctrl" is the shortcut key: Ctrl on Windows and Linux, Cmd on a Mac. Shared macros then work on both. */
export type Mod = 'ctrl' | 'shift' | 'alt'
export const MODS: readonly Mod[] = ['ctrl', 'shift', 'alt']

export interface Combo {
  key: string
  mods: Mod[]
}

const MAC_CODES: Record<string, number> = {
  KeyA: 0, KeyS: 1, KeyD: 2, KeyF: 3, KeyH: 4, KeyG: 5, KeyZ: 6, KeyX: 7, KeyC: 8, KeyV: 9, KeyB: 11, KeyQ: 12, KeyW: 13,
  KeyE: 14, KeyR: 15, KeyY: 16, KeyT: 17, KeyO: 31, KeyU: 32, KeyI: 34, KeyP: 35, KeyL: 37, KeyJ: 38, KeyK: 40, KeyN: 45, KeyM: 46,
  Digit1: 18, Digit2: 19, Digit3: 20, Digit4: 21, Digit5: 23, Digit6: 22, Digit7: 26, Digit8: 28, Digit9: 25, Digit0: 29,
  F1: 122, F2: 120, F3: 99, F4: 118, F5: 96, F6: 97, F7: 98, F8: 100, F9: 101, F10: 109, F11: 103, F12: 111,
  Numpad0: 82, Numpad1: 83, Numpad2: 84, Numpad3: 85, Numpad4: 86, Numpad5: 87, Numpad6: 88, Numpad7: 89, Numpad8: 91, Numpad9: 92,
  NumpadDecimal: 65, NumpadMultiply: 67, NumpadAdd: 69, NumpadDivide: 75, NumpadEnter: 76, NumpadSubtract: 78,
  Space: 49, Enter: 36, Tab: 48, Backspace: 51, Escape: 53, ArrowLeft: 123, ArrowRight: 124, ArrowDown: 125, ArrowUp: 126,
  PageUp: 116, PageDown: 121, Home: 115, End: 119, Insert: 114, Delete: 117,
  Minus: 27, Equal: 24, BracketLeft: 33, BracketRight: 30, Backslash: 42, Semicolon: 41, Quote: 39, Backquote: 50, Comma: 43, Period: 47, Slash: 44
}

const defs: KeyDef[] = []
const add = (id: string, label: string, accel: string, hook: number, vk: number, sym: number, typing = false): void => {
  defs.push({ id, label, accel, hook, vk, sym, mac: MAC_CODES[id], typing })
}

const rows: [string, number][] = [
  ['QWERTYUIOP', 16],
  ['ASDFGHJKL', 30],
  ['ZXCVBNM', 44]
]
for (const [letters, first] of rows) {
  ;[...letters].forEach((c, i) => {
    add(`Key${c}`, c, c, first + i, c.charCodeAt(0), c.toLowerCase().charCodeAt(0), true)
  })
}
for (let n = 0; n <= 9; n++) {
  add(`Digit${n}`, `${n}`, `${n}`, n === 0 ? 11 : n + 1, 0x30 + n, 0x30 + n, true)
}
for (let n = 1; n <= 12; n++) {
  add(`F${n}`, `F${n}`, `F${n}`, n <= 10 ? 58 + n : 76 + n, 0x6f + n, 0xffbd + n)
}
const numpadHook = [82, 79, 80, 81, 75, 76, 77, 71, 72, 73]
numpadHook.forEach((hook, n) => add(`Numpad${n}`, `Num ${n}`, `num${n}`, hook, 0x60 + n, 0xffb0 + n, true))

add('NumpadMultiply', 'Num *', 'nummult', 55, 0x6a, 0xffaa, true)
add('NumpadAdd', 'Num +', 'numadd', 78, 0x6b, 0xffab, true)
add('NumpadSubtract', 'Num -', 'numsub', 74, 0x6d, 0xffad, true)
add('NumpadDecimal', 'Num .', 'numdec', 83, 0x6e, 0xffae, true)
add('NumpadDivide', 'Num /', 'numdiv', 0x0e35, 0x6f, 0xffaf, true)
add('NumpadEnter', 'Num Enter', 'Enter', 0x0e1c, 0x0d, 0xff8d, true)

add('Space', 'Space', 'Space', 57, 0x20, 0x20, true)
add('Enter', 'Enter', 'Enter', 28, 0x0d, 0xff0d, true)
add('Tab', 'Tab', 'Tab', 15, 0x09, 0xff09, true)
add('Backspace', 'Backspace', 'Backspace', 14, 0x08, 0xff08, true)
add('Escape', 'Esc', 'Escape', 1, 0x1b, 0xff1b)
add('ArrowUp', '↑', 'Up', 0xe048, 0x26, 0xff52, true)
add('ArrowDown', '↓', 'Down', 0xe050, 0x28, 0xff54, true)
add('ArrowLeft', '←', 'Left', 0xe04b, 0x25, 0xff51, true)
add('ArrowRight', '→', 'Right', 0xe04d, 0x27, 0xff53, true)
add('PageUp', 'Page Up', 'PageUp', 0x0e49, 0x21, 0xff55)
add('PageDown', 'Page Down', 'PageDown', 0x0e51, 0x22, 0xff56)
add('Home', 'Home', 'Home', 0x0e47, 0x24, 0xff50)
add('End', 'End', 'End', 0x0e4f, 0x23, 0xff57)
add('Insert', 'Insert', 'Insert', 0x0e52, 0x2d, 0xff63)
add('Delete', 'Delete', 'Delete', 0x0e53, 0x2e, 0xffff, true)

add('Minus', '-', '-', 12, 0xbd, 0x2d, true)
add('Equal', '=', '=', 13, 0xbb, 0x3d, true)
add('BracketLeft', '[', '[', 26, 0xdb, 0x5b, true)
add('BracketRight', ']', ']', 27, 0xdd, 0x5d, true)
add('Backslash', '\\', '\\', 43, 0xdc, 0x5c, true)
add('Semicolon', ';', ';', 39, 0xba, 0x3b, true)
add('Quote', "'", "'", 40, 0xde, 0x27, true)
add('Backquote', '`', '`', 41, 0xc0, 0x60, true)
add('Comma', ',', ',', 51, 0xbc, 0x2c, true)
add('Period', '.', '.', 52, 0xbe, 0x2e, true)
add('Slash', '/', '/', 53, 0xbf, 0x2f, true)

export const KEYS: readonly KeyDef[] = defs

export const MOD_KEYS: Record<Mod, { label: string; accel: string; hooks: number[]; vk: number; scan: number; sym: number }> = {
  ctrl: { label: IS_MAC ? 'Cmd' : 'Ctrl', accel: 'CommandOrControl', hooks: IS_MAC ? [0x0e5b, 0x0e5c] : [29, 0x0e1d], vk: 0x11, scan: 29, sym: 0xffe3 },
  shift: { label: 'Shift', accel: 'Shift', hooks: [42, 54], vk: 0x10, scan: 42, sym: 0xffe1 },
  alt: { label: IS_MAC ? 'Option' : 'Alt', accel: 'Alt', hooks: [56, 0x0e38], vk: 0x12, scan: 56, sym: 0xffe9 }
}

const byId = new Map(KEYS.map((k) => [k.id, k]))
const byHook = new Map(KEYS.map((k) => [k.hook, k]))

export const keyById = (id: string): KeyDef | undefined => byId.get(id)

/** Looks up a key from a global hook code. */
export function keyByHook(code: number): KeyDef | undefined {
  const direct = byHook.get(code)
  if (direct) return direct
  // With Num Lock off the numpad reports 0xEExx; treat it as the matching navigation key.
  if (code >> 8 === 0xee) return byHook.get(0x0e00 | (code & 0xff)) ?? byHook.get(0xe000 | (code & 0xff))
  return undefined
}

export function modByHook(code: number): Mod | undefined {
  return MODS.find((m) => MOD_KEYS[m].hooks.includes(code))
}

export function comboLabel(c: Combo): string {
  return [...MODS.filter((m) => c.mods.includes(m)).map((m) => MOD_KEYS[m].label), keyById(c.key)?.label ?? c.key].join(' + ')
}

export function comboAccelerator(c: Combo): string {
  return [...MODS.filter((m) => c.mods.includes(m)).map((m) => MOD_KEYS[m].accel), keyById(c.key)?.accel ?? c.key].join('+')
}

export function sameCombo(a: Combo, b: Combo): boolean {
  return a.key === b.key && MODS.every((m) => a.mods.includes(m) === b.mods.includes(m))
}
