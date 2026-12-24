/** A background click can bring its window to the front late, so watch for that this long. */
const WATCH_MS = 600
const CHECK_MS = 40

/**
 * Some windows come to the front when they are clicked in the background.
 * This returns the focus to the window the user was in once the clicks are done.
 */
export function createGiveBack(system: {
  /** The window that takes the user's input, or null while that is changing. */
  active(): string | null
  /** The window drawn in front. */
  front(): string | null
  activate(id: string): void
}): { before(id: string): void; after(): void } {
  let userWindow: string | null = null
  let timer: NodeJS.Timeout | null = null
  const clicked = new Set<string>()
  const pause = (): void => {
    if (timer) clearInterval(timer)
    timer = null
  }
  return {
    before(id) {
      pause()
      // Clicking in the user's own window means that they have moved to another one.
      if (userWindow === null || userWindow === id) userWindow = system.active() ?? system.front()
      clicked.add(id)
    },
    after() {
      pause()
      const end = performance.now() + WATCH_MS
      timer = setInterval(() => {
        const front = system.front()
        // Only take the focus from a window we clicked, never from one the user chose.
        if (userWindow && front && system.active() !== userWindow && (front === userWindow || clicked.has(front))) system.activate(userWindow)
        if (performance.now() < end) return
        pause()
        userWindow = null
        clicked.clear()
      }, CHECK_MS)
    }
  }
}
