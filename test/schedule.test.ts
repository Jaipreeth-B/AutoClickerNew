import { describe, expect, it } from 'vitest'
import { nextWindow } from '../src/shared/schedule'

const at = (day: number, h: number, m = 0): number => new Date(2026, 11, day, h, m).getTime()
const day = { enabled: true, from: '09:00', to: '17:30', daily: true }
const night = { ...day, from: '22:00', to: '02:00' }

describe('nextWindow', () => {
  it('waits for today, is open during the day, and moves on to tomorrow', () => {
    expect(nextWindow(day, at(10, 8))).toEqual({ start: at(10, 9), end: at(10, 17, 30) })
    expect(nextWindow(day, at(10, 12))).toEqual({ start: at(10, 9), end: at(10, 17, 30) })
    expect(nextWindow(day, at(10, 17, 30))).toEqual({ start: at(11, 9), end: at(11, 17, 30) })
    expect(nextWindow(day, at(31, 20))).toEqual({ start: at(32, 9), end: at(32, 17, 30) })
  })

  it('goes past midnight', () => {
    expect(nextWindow(night, at(10, 23))).toEqual({ start: at(10, 22), end: at(11, 2) })
    expect(nextWindow(night, at(11, 1))).toEqual({ start: at(10, 22), end: at(11, 2) })
    expect(nextWindow(night, at(11, 2))).toEqual({ start: at(11, 22), end: at(12, 2) })
    expect(nextWindow(night, at(11, 12))).toEqual({ start: at(11, 22), end: at(12, 2) })
  })
})
