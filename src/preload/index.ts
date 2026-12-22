import { contextBridge, ipcRenderer } from 'electron'
import type { Api, OverlayApi } from '../shared/types'

const send = (channel: string) => (...args: unknown[]) => ipcRenderer.send(channel, ...args)

const api: Api = {
  getState: () => ipcRenderer.invoke('getState'),
  onState(listener) {
    const handler = (_e: unknown, state: Parameters<typeof listener>[0]): void => listener(state)
    ipcRenderer.on('state', handler)
    return () => ipcRenderer.off('state', handler)
  },
  save: send('save'),
  start: () => ipcRenderer.send('start'),
  stop: () => ipcRenderer.send('stop'),
  record: () => ipcRenderer.send('record'),
  pick: () => ipcRenderer.send('pick'),
  capture: () => ipcRenderer.send('capture'),
  mirror: () => ipcRenderer.send('mirror'),
  refreshWindows: () => ipcRenderer.send('refreshWindows'),
  toggleWindow: send('toggleWindow'),
  suspendHotkeys: send('suspendHotkeys'),
  dismissNotice: () => ipcRenderer.send('dismissNotice'),
  saveMacro: send('saveMacro'),
  updateMacro: () => ipcRenderer.send('updateMacro'),
  openMacro: send('openMacro'),
  playMacro: send('playMacro'),
  renameMacro: send('renameMacro'),
  deleteMacro: send('deleteMacro'),
  shareCode: (id) => ipcRenderer.invoke('shareCode', id),
  copyCode: send('copyCode'),
  exportMacro: send('exportMacro'),
  readShared: (code) => ipcRenderer.invoke('readShared', code),
  openShared: () => ipcRenderer.invoke('openShared'),
  addShared: send('addShared')
}

const overlay: OverlayApi = {
  picked: () => ipcRenderer.send('overlay:picked'),
  done: () => ipcRenderer.send('overlay:done'),
  onPins: (listener) => void ipcRenderer.on('overlay:pins', (_e, pins) => listener(pins)),
  onMode: (listener) => void ipcRenderer.on('overlay:mode', (_e, mode) => listener(mode))
}

contextBridge.exposeInMainWorld('api', api)
contextBridge.exposeInMainWorld('overlay', overlay)
