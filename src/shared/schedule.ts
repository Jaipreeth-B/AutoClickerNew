import type { Schedule } from './types'

export interface TimeWindow {
  start: number
  end: number
}

/** The window that is open at `now`, or else the next one to open. */
export function nextWindow({ from, to }: Schedule, now: number): TimeWindow {
  const at = (dayOffset: number, time: string): number => {
    const [hours, minutes] = time.split(':').map(Number)
    const d = new Date(now)
    // Setting the date parts, rather than adding 24 hours, stays right when the clocks change.
    d.setDate(d.getDate() + dayOffset)
    d.setHours(hours, minutes, 0, 0)
    return d.getTime()
  }
  const overnight = to <= from ? 1 : 0
  // Yesterday's window may still be open after midnight.
  for (const day of [-1, 0]) {
    const window = { start: at(day, from), end: at(day + overnight, to) }
    if (now < window.end) return window
  }
  return { start: at(1, from), end: at(1 + overnight, to) }
}
