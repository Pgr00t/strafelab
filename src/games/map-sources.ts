import type { Place } from '../core/maps'

/** Reads the public map lists that `npm run maps` downloads from. */
export interface MapSource {
  name: string
  place: Place
  levels: { url: string; min: number; max: number }[]
}

const LOWEST = -100000
const HIGHEST = 100000
/** CS2's scale is in game units per pixel of a 1024-pixel image. */
const CS2_IMAGE = 1024

export function cs2Maps(list: any): MapSource[] {
  const out: MapSource[] = []
  for (const [name, m] of Object.entries<any>(list.maps)) {
    // Rush is a chain of small rooms with an image each, so one image can't cover it.
    if (name.startsWith('rush_')) continue
    const { pos_x: left, pos_y: top, scale, verticalsections } = m.radar_info ?? {}
    const urls: string[] = m.radar_paths ?? []
    // The same picture can be listed in more than one format. The first ending found wins.
    const find = (floor: string) =>
      ['_radar_psd.png', '_radar_tga.png', '_radar.png'].map((end) => urls.find((u) => u.endsWith(`/${name}${floor}${end}`))).find(Boolean)
    const main = find('')
    // Without its position, an image can't be lined up with the players.
    if (!main || ![left, top, scale].every(Number.isFinite)) continue
    const levels = [{ url: main, min: LOWEST, max: HIGHEST }]
    for (const [floor, range] of Object.entries<any>(verticalsections ?? {})) {
      const url = floor === 'default' ? main : find(`_${floor}`)
      if (!url) continue
      const level = { url, min: range.AltitudeMin, max: range.AltitudeMax }
      if (floor === 'default') levels[0] = level
      else levels.push(level)
    }
    const size = scale * CS2_IMAGE
    out.push({ name, place: [1 / size, 0, -left / size, 0, -1 / size, top / size], levels })
  }
  return out
}

export function valorantMaps(list: any): MapSource[] {
  return list.data
    .filter((m: any) => m.displayIcon && m.xMultiplier && m.yMultiplier)
    .map((m: any) => ({
      name: m.displayName,
      // Riot's image runs along the game's y axis, and our y is the game's y mirrored.
      place: [0, -m.xMultiplier, m.xScalarToAdd, m.yMultiplier, 0, m.yScalarToAdd],
      levels: [{ url: m.displayIcon, min: LOWEST, max: HIGHEST }],
    }))
}
