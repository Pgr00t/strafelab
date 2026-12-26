/** Finds CS2 and starts it. Nothing here touches the game's program files or its memory. */
import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const GAME = join('steamapps', 'common', 'Counter-Strike Global Offensive')

/** The only files Strafelab adds to the game folder, all in CS2's own settings folder. */
export const FILES = { feed: 'gamestate_integration_strafelab.cfg', start: 'strafelab.cfg', moment: 'strafelab_moment.cfg' }

export interface Install {
  steam: string
  cfg: string
}

async function steamFolder(): Promise<string | null> {
  if (process.env.STRAFELAB_STEAM) return process.env.STRAFELAB_STEAM
  try {
    const { stdout } = await run('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true })
    return /SteamPath\s+REG_SZ\s+(.+)/.exec(stdout)?.[1].trim() ?? null
  } catch {
    return null
  }
}

/** Steam lists its library folders in a small text file. */
export const libraries = (vdf: string) => [...vdf.matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1].replaceAll('\\\\', '\\'))

export async function findInstall(): Promise<Install | null> {
  const steam = await steamFolder()
  if (!steam) return null
  const list = join(steam, 'steamapps', 'libraryfolders.vdf')
  const folders = [steam, ...(existsSync(list) ? libraries(readFileSync(list, 'utf8')) : [])]
  const cfg = folders.map((f) => join(f, GAME, 'game', 'csgo', 'cfg')).find(existsSync)
  return cfg ? { steam, cfg } : null
}

export async function isRunning(): Promise<boolean> {
  if (process.platform !== 'win32') return process.env.STRAFELAB_RUNNING === '1'
  const { stdout } = await run('tasklist', ['/FI', 'IMAGENAME eq cs2.exe', '/NH'], { windowsHide: true })
  return stdout.toLowerCase().includes('cs2.exe')
}

export const write = (at: Install, file: string, text: string) => writeFileSync(join(at.cfg, file), text)

export function clean(at: Install) {
  for (const f of Object.values(FILES)) rmSync(join(at.cfg, f), { force: true })
}

/** Steam starts the game the normal way, so nothing about its protection changes. */
export function start(at: Install) {
  const steam = join(at.steam, process.platform === 'win32' ? 'steam.exe' : 'steam.sh')
  return new Promise<void>((resolve, reject) => {
    const p = spawn(steam, ['-applaunch', '730', '+exec', 'strafelab'], { detached: true, stdio: 'ignore' })
    p.once('error', reject)
    p.once('spawn', () => {
      p.unref()
      resolve()
    })
  })
}
