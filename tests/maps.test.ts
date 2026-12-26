import { describe, expect, it } from 'vitest'
import { levelAt, placeOn } from '../src/core/maps'
import { cs2Maps, valorantMaps } from '../src/games/map-sources'

const radar = (name: string) => `https://example.test/images/radars/${name}.png`

describe('map images', () => {
  const [nuke] = cs2Maps({
    maps: {
      de_nuke: {
        radar_paths: [radar('de_nuke_lower_radar_psd'), radar('de_nuke_radar_psd')],
        radar_info: { pos_x: -3453, pos_y: 2887, scale: 7, verticalsections: { default: { AltitudeMax: 10000, AltitudeMin: -495 }, lower: { AltitudeMax: -495, AltitudeMin: -10000 } } },
      },
      // No position data, so it can't be lined up.
      de_lake: { radar_paths: [radar('de_lake_radar')] },
    },
  })
  it('puts CS2 positions on the image', () => {
    expect(placeOn(nuke.place, -3453, 2887).map((v) => v + 0)).toEqual([expect.closeTo(0), expect.closeTo(0)])
    expect(placeOn(nuke.place, -3453 + 7 * 1024, 2887 - 7 * 512)).toEqual([expect.closeTo(1), expect.closeTo(0.5)])
  })
  it('leaves out maps it cannot line up', () => {
    expect(cs2Maps({ maps: { de_lake: { radar_paths: [radar('de_lake_radar')] } } })).toEqual([])
  })
  it('picks the floor from the height', () => {
    expect(nuke.levels.map((l) => l.url)).toEqual([radar('de_nuke_radar_psd'), radar('de_nuke_lower_radar_psd')])
    expect(levelAt(nuke.levels, -400)).toBe(0)
    expect(levelAt(nuke.levels, -600)).toBe(1)
    expect(levelAt(nuke.levels, 99999)).toBe(0)
  })
  it('puts Valorant positions on the image, with our mirrored y', () => {
    const [m] = valorantMaps({ data: [{ displayName: 'Ascent', displayIcon: 'x', xMultiplier: 0.00007, yMultiplier: -0.00007, xScalarToAdd: 0.8, yScalarToAdd: 0.6 }, { displayName: 'The Range', displayIcon: null }] })
    const [gameX, gameY] = [1000, -2000]
    expect(placeOn(m.place, gameX, -gameY)).toEqual([expect.closeTo(gameY * 0.00007 + 0.8), expect.closeTo(gameX * -0.00007 + 0.6)])
  })
})
