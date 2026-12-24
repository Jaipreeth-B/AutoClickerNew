import '@fontsource/chakra-petch/latin-600.css'
import '@fontsource/chakra-petch/latin-700.css'
import type { OverlayApi } from '../../shared/types'

const { overlay } = window as unknown as { overlay: OverlayApi }
const get = (id: string): HTMLElement => document.getElementById(id)!

overlay.onMode((mode) => {
  get('hint').textContent =
    mode === 'single' ? 'Click the spot you want. Press Esc to cancel.' : 'Click each spot in order. When you are done, press Enter to confirm and exit.'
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
  const sight = get('sight')
  sight.style.left = `${e.clientX}px`
  sight.style.top = `${e.clientY}px`
  // Kept on the screen at the right and bottom edges.
  const at = get('at')
  at.textContent = `${e.clientX}, ${e.clientY}`
  at.style.translate = `${e.clientX > innerWidth - 170 ? '-200px' : '0'} ${e.clientY > innerHeight - 60 ? '-56px' : '0'}`
})
addEventListener('mousedown', (e) => {
  if (e.button !== 0) return
  overlay.picked()
  const sight = get('sight')
  sight.classList.remove('fired')
  void sight.offsetWidth // Restarts the animation.
  sight.classList.add('fired')
})
// On release, so that the right-click does not open a menu in the window below.
addEventListener('mouseup', (e) => {
  if (e.button === 2) overlay.done()
})
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || e.key === 'Enter') overlay.done()
})
