import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { app, BrowserWindow, globalShortcut, ipcMain, screen, shell } from 'electron'
import type { GameStatus, Moment, OpenRequest } from '../src/desktop'
import { feedConfig, momentConfig, startConfig } from '../src/games/cs2/live'
import { getMaps } from '../src/games/get-maps'
import { clean, FILES, findInstall, isRunning, start, write, type Install } from './cs2'
import { serve } from './server'

const PANEL = { width: 440, height: 330, margin: 18 }
/** The panel hides when CS2 has said nothing for this long. */
const GONE_MS = 4000
/** Playback in the game starts a little before the chosen shot. */
const LEAD_TICKS = 96

const token = randomBytes(16).toString('hex')
const demoIn = (args: string[]) => args.slice(1).find((a) => a.toLowerCase().endsWith('.dem'))
let startPath = demoIn(process.argv)
let port = 0
let main: BrowserWindow | null = null
let panel: BrowserWindow | null = null
let install: Install | null = null
let packed: Uint8Array | null = null
let lastMessage = 0
let hidden = false
let status: GameStatus = 'closed'

const setStatus = (s: GameStatus) => {
  if (s === status) return
  status = s
  main?.webContents.send('status', s)
}

function onGame(message: any) {
  lastMessage = Date.now()
  if (!packed) return
  setStatus('connected')
  panel?.webContents.send('game', message)
  if (panel && !hidden && !panel.isVisible()) panel.showInactive()
}

/** A window of its own above the game. It ignores the mouse, so CS2 keeps every click. */
function openPanel() {
  panel?.destroy()
  const { workArea } = screen.getPrimaryDisplay()
  panel = new BrowserWindow({
    width: PANEL.width, height: PANEL.height,
    x: workArea.x + workArea.width - PANEL.width - PANEL.margin,
    y: workArea.y + Math.round((workArea.height - PANEL.height) / 2),
    show: false, frame: false, transparent: true, resizable: false, focusable: false, skipTaskbar: true, hasShadow: false,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), spellcheck: false, backgroundThrottling: false },
  })
  panel.setAlwaysOnTop(true, 'screen-saver')
  panel.setIgnoreMouseEvents(true)
  panel.on('closed', () => (panel = null))
  lock(panel)
  panel.loadURL(`http://127.0.0.1:${port}/overlay.html`)
}

function stop() {
  packed = null
  panel?.destroy()
  if (install) clean(install)
  setStatus('closed')
}

/** Pages can't lead anywhere else. Links open in the normal browser. */
function lock(w: BrowserWindow) {
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })
}

const setMoment = (m: Moment) => install && write(install, FILES.moment, momentConfig(m.tick - LEAD_TICKS, m.slot))

ipcMain.handle('open', async (_, r: OpenRequest): Promise<{ error: string | null }> => {
  try {
    if (!r.demo) return { error: 'Strafelab could not tell where this demo is saved. Open it again from its folder.' }
    install = await findInstall()
    if (!install) return { error: 'CS2 was not found. It has to be installed through Steam.' }
    // CS2 reads its settings files only while starting.
    if (await isRunning()) return { error: 'CS2 is already open. Close it, then press the button again.' }
    write(install, FILES.feed, feedConfig(port, token))
    write(install, FILES.start, startConfig(r.demo))
    setMoment(r)
    packed = r.match
    hidden = false
    openPanel()
    setStatus('starting')
    await start(install)
    return { error: null }
  } catch (e) {
    stop()
    return { error: e instanceof Error ? e.message : String(e) }
  }
})
ipcMain.on('moment', (_, m: Moment) => {
  if (packed) setMoment(m)
})
ipcMain.on('stop', stop)
ipcMain.on('panel-ready', () => packed && panel?.webContents.send('match', packed))
ipcMain.handle('start-file', () => {
  const path = startPath
  return path ? { path, name: basename(path), bytes: new Uint8Array(readFileSync(path)) } : null
})

setInterval(() => {
  if (panel?.isVisible() && Date.now() - lastMessage > GONE_MS) panel.hide()
}, 1000)

// A demo dropped on the program while it is open goes to the window that is already there.
if (!app.requestSingleInstanceLock()) app.exit()
app.on('second-instance', (_, args) => {
  const demo = demoIn(args)
  if (demo) {
    stop()
    startPath = demo
    main?.reload()
  }
  main?.focus()
})

app.whenReady().then(async () => {
  const maps = join(app.getPath('userData'), 'maps')
  const ready = getMaps(maps, true, console.log)
  port = await serve(join(__dirname, '..', 'dist'), maps, token, onGame)
  main = new BrowserWindow({ width: 1440, height: 940, title: 'Strafelab', autoHideMenuBar: true, webPreferences: { preload: join(__dirname, 'preload.cjs'), spellcheck: false } })
  main.on('closed', () => {
    main = null
    app.quit()
  })
  lock(main)
  // The first start waits a moment for the map images.
  await Promise.race([ready, new Promise((r) => setTimeout(r, 15_000))])
  main.loadURL(`http://127.0.0.1:${port}/`)

  const nudge = (ms: number) => panel?.webContents.send('nudge', ms)
  globalShortcut.register('Control+Alt+G', () => {
    hidden = !hidden
    if (hidden) panel?.hide()
    else if (Date.now() - lastMessage < GONE_MS) panel?.showInactive()
  })
  globalShortcut.register('Control+Alt+Left', () => nudge(-25))
  globalShortcut.register('Control+Alt+Right', () => nudge(25))
})
app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  if (install) clean(install)
})
app.on('window-all-closed', () => app.quit())
