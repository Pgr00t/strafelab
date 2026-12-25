import { describe, expect, it } from 'vitest'
import { analyse, advise, judgeShots, median, usedOppositeKey, type PlayerStats } from '../src/core/analysis'
import { packMatch, unpackMatch } from '../src/core/pack'
import { Flag, Key, type Match, type Shot, type Track } from '../src/core/types'

const RULES = { accurateBelow: 0.34 }

/** Builds a track from [ticks, speed, keys] steps with a 200 u/s weapon. */
function track(steps: [number, number, number][], air = false): Track {
  const speeds = steps.flatMap(([n, v]) => Array(n).fill(v * 10))
  const keys = steps.flatMap(([n, , k]) => Array(n).fill(k))
  const n = speeds.length
  return {
    x: new Int16Array(n), y: new Int16Array(n), z: new Int16Array(n), yaw: new Int16Array(n),
    speed: Uint16Array.from(speeds), topSpeed: new Uint16Array(n).fill(200), keys: Uint8Array.from(keys),
    flags: new Uint8Array(n).fill(Flag.Alive | (air ? Flag.Air : 0)),
  }
}
const shot = (tick: number, player = 0): Shot => ({ tick, player, weapon: 'AK-47', ignoreSpeed: false, recordedInaccuracy: null, recoil: null })
function match(tracks: Track[], shots: Shot[]): Match {
  const length = tracks[0].speed.length
  return {
    game: 'cs2', map: 'test', tickRate: 64, firstTick: 0, length, shots, hits: [], kills: [],
    players: tracks.map((t, i) => ({ id: `${i}`, name: `P${i}`, team: 0, track: t })),
    rounds: [{ number: 1, start: 0, end: length - 1, sides: tracks.map(() => 0) }],
  }
}

describe('judging a shot', () => {
  it('is accurate at the line and not above it', () => {
    const at = (v: number) => judgeShots(match([track([[20, v, 0]])], [shot(10)]), RULES)[0].verdict
    expect(at(68)).toBe('accurate')
    expect(at(68.1)).toBe('moving')
  })
  it('never calls an airborne shot accurate', () => {
    expect(judgeShots(match([track([[20, 0, 0]], true)], [shot(10)]), RULES)[0].verdict).toBe('air')
  })
  it('measures the wait from the first accurate tick', () => {
    const t = track([[40, 200, Key.A], [30, 0, Key.D]])
    const [a] = judgeShots(match([t], [shot(40)]), RULES)
    const [b] = judgeShots(match([t], [shot(48)]), RULES)
    expect(a.stopToShotMs).toBe(0)
    expect(b.stopToShotMs).toBe(125)
    expect(b.counterStrafed).toBe(true)
  })
  it('has no stop to judge when the player was already still', () => {
    const [s] = judgeShots(match([track([[100, 0, 0]])], [shot(90)]), RULES)
    expect(s.stopToShotMs).toBeNull()
    expect(s.counterStrafed).toBeNull()
  })
  it('marks only the first bullet of a spray', () => {
    const r = judgeShots(match([track([[100, 0, 0]])], [shot(10), shot(16), shot(22), shot(60)]), RULES)
    expect(r.map((s) => s.first)).toEqual([true, false, false, true])
  })
})

describe('counter-strafing', () => {
  it('needs the opposite key soon after the first', () => {
    expect(usedOppositeKey(track([[10, 0, Key.A], [5, 0, Key.D]]), 0, 14, 10)).toBe(true)
    expect(usedOppositeKey(track([[10, 0, Key.A], [5, 0, 0]]), 0, 14, 10)).toBe(false)
    expect(usedOppositeKey(track([[10, 0, Key.A], [20, 0, 0], [5, 0, Key.D]]), 0, 34, 10)).toBe(false)
    expect(usedOppositeKey(track([[10, 0, Key.A], [5, 0, Key.W]]), 0, 14, 10)).toBe(false)
  })
})

describe('fights and advice', () => {
  it('splits fights by quiet time and keeps outcomes', () => {
    const m = match([track([[600, 0, 0]]), track([[600, 0, 0]])], [shot(10), shot(20), shot(400), shot(410)])
    m.kills.push({ tick: 20, attacker: 0, victim: 1, weapon: 'AK-47', head: true })
    const a = analyse(m, RULES)
    expect(a.fights[0]).toHaveLength(2)
    expect(a.fights[0][0].kills).toEqual([1])
    expect(a.fights[1][0].killedBy).toBe(0)
    expect(a.stats[0].headshotKills).toBe(1)
  })
  it('refuses to judge a tiny sample and flags the biggest gap otherwise', () => {
    const base: PlayerStats = {
      player: 0, kills: 0, deaths: 0, damagePerRound: 0, shots: 50, hitRate: 0.2, headshotKills: 0.5, accurateShots: 0.8, firstShots: 20,
      accurateFirstShots: 0.8, stopToShotMs: 120, stops: 12, counterStrafeRate: 0.7, keysPerMinute: 150,
    }
    const stats = [{ ...base, firstShots: 3 }, { ...base, player: 1, accurateFirstShots: 0.4 }, { ...base, player: 2 }, { ...base, player: 3 }]
    expect(advise(stats, 0).title).toMatch(/Too few/)
    expect(advise(stats, 1).title).toMatch(/Stop before/)
    expect(advise(stats, 2).title).toMatch(/not the weak spot/)
  })
  it('takes a proper median', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([1, 2, 3, 4])).toBe(2.5)
    expect(median([])).toBeNull()
  })
})

it('survives packing and unpacking', () => {
  const m = match([track([[9, 123, Key.W | Key.D]])], [shot(3)])
  expect(unpackMatch(packMatch(m))).toEqual(m)
})
