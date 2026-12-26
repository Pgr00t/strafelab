/** Downloads the games' own overhead map images, and the numbers that place a player on them. Runs in Node, not in the page. */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { MapFile } from '../core/maps'
import { cs2Maps, valorantMaps } from './map-sources'

const sources = {
  cs2: { url: 'https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/data/available.json', read: cs2Maps },
  valorant: { url: 'https://valorant-api.com/v1/maps', read: valorantMaps },
}

const get = async (url: string) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)
  return res
}

/** The app works without the images, so a failed download is only reported. */
export async function getMaps(root: string, onlyMissing: boolean, say: (line: string) => void) {
  for (const [game, source] of Object.entries(sources)) {
    const folder = join(root, game)
    const index = join(folder, 'index.json')
    if (onlyMissing && existsSync(index)) continue
    try {
      const maps = source.read(await (await get(source.url)).json())
      mkdirSync(folder, { recursive: true })
      // The index is written last, so a download that stops halfway is tried again next time.
      rmSync(index, { force: true })
      const files: Record<string, MapFile> = {}
      await Promise.all(
        maps.map(async ({ name, levels, place }) => {
          const saved = await Promise.all(
            levels.map(async ({ url, ...range }, i) => {
              const image = `${name.replace(/[^\w-]/g, '_')}${i ? `_${i}` : ''}.png`
              writeFileSync(join(folder, image), new Uint8Array(await (await get(url)).arrayBuffer()))
              return { image, ...range }
            }),
          )
          files[name] = { place, levels: saved }
        }),
      )
      writeFileSync(index, JSON.stringify(files, null, 1))
      say(`${game}: ${maps.length} maps downloaded`)
    } catch (e) {
      say(`${game}: the map images could not be downloaded (${e instanceof Error ? e.message : e})`)
    }
  }
}
