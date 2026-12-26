/**
 * Downloads the solid shapes of CS2's maps into public/maps/cs2/3d, for the 3D view.
 * They come from the game's own collision data, extracted by awpy-data after each game update.
 * They belong to Valve, so they are not kept in this repo.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { unzip } from './unzip'

const RELEASES = 'https://github.com/pnxenopoulos/awpy-data/releases'
const folder = new URL('../public/maps/cs2/3d/', import.meta.url)
const index = new URL('index.json', folder)

const get = async (url: string) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(300_000) })
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

if (!process.argv.includes('--missing') || !existsSync(index)) {
  try {
    const { release_key: release, artifacts } = JSON.parse((await get(`${RELEASES}/latest/download/manifest.json`)).toString())
    const { bytes, sha256 } = artifacts['geometry.zip']
    console.log(`cs2: downloading 3D maps, ${Math.round(bytes / 1e6)} MB`)
    const zip = await get(`${RELEASES}/download/${release}/geometry.zip`)
    if (createHash('sha256').update(zip).digest('hex') !== sha256) throw new Error('the download is damaged')
    const maps = [...unzip(zip)].filter(([name]) => /^\w+\.mesh$/.test(name))
    // The index is written last, so a download that stops halfway is tried again next time.
    rmSync(folder, { recursive: true, force: true })
    mkdirSync(folder, { recursive: true })
    for (const [name, data] of maps) writeFileSync(new URL(name, folder), data)
    writeFileSync(index, JSON.stringify({ release, maps: maps.map(([name]) => name.slice(0, -'.mesh'.length)) }))
    console.log(`cs2: ${maps.length} 3D maps downloaded`)
  } catch (e) {
    // The app still works without them, so this never stops it from starting.
    console.warn(`cs2: the 3D maps could not be downloaded (${e instanceof Error ? e.message : e}). Try again with: npm run maps`)
  }
}
