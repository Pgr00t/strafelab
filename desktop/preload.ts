import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Desktop, PanelFeed } from '../src/desktop'

const listen = (channel: string, f: (v: any) => void) => {
  const on = (_: unknown, v: unknown) => f(v)
  ipcRenderer.on(channel, on)
  return () => void ipcRenderer.off(channel, on)
}

const desktop: Desktop = {
  pathOf: (file) => webUtils.getPathForFile(file),
  open: (r) => ipcRenderer.invoke('open', r),
  moment: (m) => ipcRenderer.send('moment', m),
  stop: () => ipcRenderer.send('stop'),
  onStatus: (f) => listen('status', f),
  startFile: () => ipcRenderer.invoke('start-file'),
}
const panel: PanelFeed = {
  onMatch: (f) => void listen('match', f),
  onGame: (f) => void listen('game', f),
  onNudge: (f) => void listen('nudge', f),
  ready: () => ipcRenderer.send('panel-ready'),
}

if (location.pathname === '/overlay.html') contextBridge.exposeInMainWorld('strafelabPanel', panel)
else contextBridge.exposeInMainWorld('strafelab', desktop)
