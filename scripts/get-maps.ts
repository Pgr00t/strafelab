/**
 * Downloads the games' own overhead map images, and the numbers that place a player on them, into public/maps.
 * The images belong to Valve and Riot Games, so they are not kept in this repo.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import type { MapFile } from '../src/core/maps'
import { cs2Maps, valorantMaps } from '../src/games/map-sources'

const sources = {
  cs2: { url: 'https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main/data/available.json', read: cs2Maps },
  valorant: { url: 'https://valorant-api.com/v1/maps', read: valorantMaps },
}

const onlyMissing = process.argv.includes('--missing')
const get = async (url: string) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)
  return res
}

for (const [game, source] of Object.entries(sources)) {
  const folder = new URL(`../public/maps/${game}/`, import.meta.url)
  const index = new URL('index.json', folder)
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
            writeFileSync(new URL(image, folder), new Uint8Array(await (await get(url)).arrayBuffer()))
            return { image, ...range }
          }),
        )
        files[name] = { place, levels: saved }
      }),
    )
    writeFileSync(index, JSON.stringify(files, null, 1))
    console.log(`${game}: ${maps.length} maps downloaded`)
  } catch (e) {
    // The app still works without the images, so this never stops it from starting.
    console.warn(`${game}: the map images could not be downloaded (${e instanceof Error ? e.message : e}). Try again with: npm run maps`)
  }
}
