import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { DemoClock, type GameState } from '../src/core/follow'
import { unpackMatch } from '../src/core/pack'
import { Flag } from '../src/core/types'
import { feedConfig, momentConfig, readGameState, startConfig } from '../src/games/cs2/live'

const match = unpackMatch(new Uint8Array(gunzipSync(readFileSync('public/sample.bin'))))

/** What the game would report at a tick, with its own rounding. */
function report(tick: number, only?: number): GameState {
  const i = Math.floor(tick) - match.firstTick
  const positions: GameState['positions'] = {}
  match.players.forEach((p, n) => {
    if ((only === undefined || only === n) && p.track.flags[i] & Flag.Alive) positions[p.id] = [p.track.x[i] + 0.4, p.track.y[i] - 0.3, p.track.z[i] + 0.2]
  })
  return { map: match.map, watching: match.players[0].id, positions }
}

/** Plays from a tick at some speed, with uneven reports, and returns the worst error in ticks after settling. */
function play(clock: DemoClock, tick: number, rate: number, from: number, seconds = 3, settle = 1) {
  let worst = 0
  let next = 0
  for (let ms = 0; ms < seconds * 1000; ms += 7) {
    const truth = tick + (ms / 1000) * match.tickRate * rate
    if (ms >= next) {
      clock.observe(report(truth), from + ms)
      next = ms + 60 + ((ms * 7) % 50)
    }
    if (ms > settle * 1000) worst = Math.max(worst, Math.abs(clock.now(from + ms)! - truth))
  }
  return worst
}

describe('following the demo in the game', () => {
  const r = match.rounds[1]
  it('finds the moment from nothing', () => {
    const clock = new DemoClock(match)
    expect(clock.now(0)).toBeNull()
    expect(clock.observe(report(r.start + 1500), 0)).toBe(true)
    expect(Math.abs(clock.now(0)! - (r.start + 1500))).toBeLessThanOrEqual(1)
  })
  it.each([1, 0.5, 0.25, 2, 4, 8])('stays within two ticks per unit of speed at %s×', (rate) => {
    expect(play(new DemoClock(match), r.start + 600, rate, 0)).toBeLessThan(2 * Math.max(1, rate))
  })
  it('follows a jump and a pause', () => {
    const clock = new DemoClock(match)
    play(clock, r.start + 600, 1, 0)
    expect(play(clock, match.rounds[3].start + 900, 1, 3000)).toBeLessThan(2)
    // Paused: the game goes quiet, then repeats itself.
    const still = match.rounds[3].start + 900 + 3 * 64
    clock.observe(report(still), 6010)
    expect(Math.abs(clock.now(7000)! - still)).toBeLessThanOrEqual(1)
  })
  it('copes with one player and with strangers', () => {
    const clock = new DemoClock(match)
    expect(clock.observe({ map: null, watching: null, positions: { nobody: [0, 0, 0] } }, 0)).toBe(false)
    expect(clock.observe({ map: null, watching: null, positions: { [match.players[0].id]: [30000, 30000, 0] } }, 0)).toBe(false)
    expect(clock.now(0)).toBeNull()
  })
})

describe('talking to CS2', () => {
  it('reads its messages', () => {
    const s = readGameState({
      map: { name: 'de_mirage' }, player: { steamid: '1' },
      allplayers: { 1: { position: '1.50, -2.00, 3.25', state: { health: 80 } }, 2: { position: '0.00, 0.00, 0.00', state: { health: 0 } } },
    })
    expect(s).toEqual({ map: 'de_mirage', watching: '1', positions: { 1: [1.5, -2, 3.25] } })
    // In a live match only the player's own data arrives.
    expect(readGameState({ player: { steamid: '1', position: '1, 2, 3', state: { health: 100 } } }).positions).toEqual({})
  })
  it('writes its settings', () => {
    expect(feedConfig(4000, 'abc')).toContain('"uri" "http://127.0.0.1:4000/game"')
    expect(startConfig('C:\\My demos\\a.dem')).toContain('playdemo "C:/My demos/a.dem"')
    expect(() => startConfig('a"; quit; ".dem')).toThrow()
    expect(momentConfig(1234.4, 4)).toBe('spec_mode 1\nspec_player 4\ndemo_gototick 1234\n')
  })
})

