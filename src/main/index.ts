import { app, BrowserWindow, ipcMain, session } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Settings } from '../shared/types'
import { Controller } from './controller'

let mainWindow: BrowserWindow | null = null

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1180,
    height: 880,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: '#0c0f13',
    autoHideMenuBar: true,
    title: 'MechaMacro',
    // The spell checker would download a dictionary, and this app should never go online.
    webPreferences: { preload: join(__dirname, '../preload/index.js'), spellcheck: false }
  })
  window.once('ready-to-show', () => window.show())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  loadPage(window, 'index')
  return window
}

export function loadPage(window: BrowserWindow, page: 'index' | 'overlay'): void {
  const dev = process.env.ELECTRON_RENDERER_URL
  if (dev) void window.loadURL(`${dev}/${page}.html`)
  else void window.loadFile(join(__dirname, `../renderer/${page}.html`))
}

app.commandLine.appendSwitch('disable-component-update')
// The window hardly ever moves, so it does without the graphics process and its memory.
// Macs always draw with the graphics chip, and doing it without costs them more.
if (process.platform !== 'darwin') app.disableHardwareAcceleration()

// Up to version 1.3.1 the app was called AutoClicker. People who had it keep their macros and settings.
const oldFolder = join(app.getPath('appData'), 'AutoClicker')
if (!app.commandLine.hasSwitch('user-data-dir') && existsSync(oldFolder)) app.setPath('userData', oldFolder)

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore()
    mainWindow?.focus()
  })

  void app.whenReady().then(() => {
    // Turning it off for each window is not enough: the dictionary belongs to the session.
    session.defaultSession.setSpellCheckerEnabled(false)
    session.defaultSession.setSpellCheckerLanguages([])
    const controller = new Controller(join(app.getPath('userData'), 'settings.json'), () => mainWindow, loadPage)

    ipcMain.handle('getState', () => controller.state)
    ipcMain.on('save', (_e, patch: Partial<Settings>) => controller.save(patch))
    ipcMain.on('start', () => controller.start({ countdown: true }))
    ipcMain.on('stop', () => controller.stop())
    ipcMain.on('record', () => controller.toggleRecording())
    ipcMain.on('pick', () => controller.pick())
    ipcMain.on('capture', () => controller.capture({ countdown: true }))
    ipcMain.on('mirror', () => controller.toggleMirror())
    ipcMain.on('refreshWindows', () => controller.refreshWindows())
    ipcMain.on('toggleWindow', (_e, id: string) => controller.toggleWindow(id))
    ipcMain.on('suspendHotkeys', (_e, suspended: boolean) => controller.suspendHotkeys(suspended))
    ipcMain.on('dismissNotice', () => controller.dismissNotice())
    ipcMain.on('saveMacro', (_e, name: string) => controller.saveMacro(name))
    ipcMain.on('updateMacro', () => controller.updateMacro())
    ipcMain.on('openMacro', (_e, id: string) => controller.openMacro(id))
    ipcMain.on('playMacro', (_e, id: string) => controller.playMacro(id))
    ipcMain.on('renameMacro', (_e, id: string, name: string) => controller.renameMacro(id, name))
    ipcMain.on('deleteMacro', (_e, id: string) => controller.deleteMacro(id))
    ipcMain.handle('shareCode', (_e, id: string) => controller.shareCode(id))
    ipcMain.on('copyCode', (_e, id: string) => controller.copyCode(id))
    ipcMain.on('exportMacro', (_e, id: string) => void controller.exportMacro(id))
    ipcMain.handle('readShared', (_e, code: string) => controller.readShared(code))
    ipcMain.handle('openShared', () => controller.openShared())
    ipcMain.on('addShared', (_e, code: string, fit: boolean) => controller.addShared(code, fit))
    ipcMain.on('overlay:picked', () => controller.overlayPicked())
    ipcMain.on('overlay:done', () => controller.overlayDone())

    mainWindow = createWindow()
    mainWindow.on('focus', () => controller.refreshWindows())
    mainWindow.on('closed', () => {
      mainWindow = null
      app.quit()
    })
    app.on('will-quit', () => controller.dispose())
  })
}
