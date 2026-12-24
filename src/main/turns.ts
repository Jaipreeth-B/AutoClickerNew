import type { Backend } from './native/backend'

/** True if background input could reach the wrong window. See `oneWindowPerProgram`. */
export function wouldMixUp(backend: Backend, windows: string[]): boolean {
  if (!backend.oneWindowPerProgram) return false
  const user = backend.activeWindow()
  const all = user && !windows.includes(user) ? [...windows, user] : windows
  return new Set(all.map((w) => backend.program(w))).size < all.length
}

/**
 * Splits windows into turns that hold at most one window of each program.
 * While a mouse button is down in one of its windows, a program sends every click there,
 * so two of its windows can never be clicked at the same time.
 */
export function clickTurns(backend: Backend, windows: string[]): string[][] {
  const turns: string[][] = []
  const used = new Map<string, number>()
  for (const w of windows) {
    const program = backend.program(w)
    const turn = used.get(program) ?? 0
    used.set(program, turn + 1)
    ;(turns[turn] ??= []).push(w)
  }
  return turns
}
