import type { OverlayApi } from '../../shared/types'

const { overlay } = window as unknown as { overlay: OverlayApi }
const get = (id: string): HTMLElement => document.getElementById(id)!

overlay.onMode((mode) => {
  get('hint').textContent =
    mode === 'single' ? 'Click the spot you want. Press Esc to cancel.' : 'Click each spot in order. Press Esc or right-click when done.'
})
overlay.onPins((pins) => {
  get('pins').replaceChildren(
    ...pins.map(({ x, y, n }) => {
      const pin = document.createElement('div')
      pin.className = 'pin'
      pin.textContent = String(n)
      pin.style.left = `${x}px`
      pin.style.top = `${y}px`
      return pin
    })
  )
})

addEventListener('mousemove', (e) => {
  get('across').style.top = `${e.clientY}px`
  get('down').style.left = `${e.clientX}px`
})
addEventListener('mousedown', (e) => {
  if (e.button === 0) overlay.picked()
})
// On release, so that the right-click does not open a menu in the window below.
addEventListener('mouseup', (e) => {
  if (e.button === 2) overlay.done()
})
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || e.key === 'Enter') overlay.done()
})
