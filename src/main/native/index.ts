import type { Backend } from './backend'
import { createWindowsBackend } from './windows'
import { createX11Backend } from './x11'

export function createBackend(): Backend {
  switch (process.platform) {
    case 'win32':
      return createWindowsBackend()
    case 'linux':
      return createX11Backend()
    default:
      throw new Error('AutoClicker works on Windows and on Linux with X11. This system is not supported yet.')
  }
}
