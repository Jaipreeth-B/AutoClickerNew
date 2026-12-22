import type { Anchor, Point, Rect } from './types'

export const contains = (r: Rect, p: Point): boolean => p.x >= r.x && p.y >= r.y && p.x < r.x + r.width && p.y < r.y + r.height

/** Converts a position inside one window to the matching position inside another. */
export function placeInWindow(from: Omit<Anchor, 'title'>, to: Rect, scale: boolean): Point {
  if (!scale || !from.width || !from.height || !to.width || !to.height) return { x: from.x, y: from.y }
  return { x: Math.round((from.x * to.width) / from.width), y: Math.round((from.y * to.height) / from.height) }
}
