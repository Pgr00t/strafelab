import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { analyse } from '../src/core/analysis'
import { Flag, Key } from '../src/core/types'
import { gameById } from '../src/games/registry'
import { buildMatch, findRounds, findSides, loadReplay } from '../src/games/valorant/load'
import { readReplay, type Movement, type Replay } from '../src/games/valorant/reader'

const reader = WebAssembly.compile(readFileSync(new URL('../src/games/valorant/reader.wasm', import.meta.url)))
const VANDAL = '/Game/Equippables/Guns/Rifles/AK/AssaultRifle_AK.AssaultRifle_AK_C'
const KNIFE = '/Game/Equippables/Melee/Ability_Melee_Base.Ability_Melee_Base_C'
const body = (agent: string) => `/Game/Characters/${agent}/${agent}_PC.${agent}_PC_C`

/** Two players, one round from tick 200 to 600. Sage runs at 500 cm/s until tick 300, then stands still. */
function replay(change: Partial<Replay> = {}): [Replay, Movement] {
  const rows: number[][] = []
  for (let tick = 100; tick <= 700; tick++) rows.push([tick, 10, tick, 50, 0, tick < 300 ? 5000 : 0, 900, tick < 300 ? Key.W : 0, 0])
  for (let tick = 100; tick <= 700; tick++) rows.push([tick, 20, 900, 0, 0, 0, 0, 0, 0])
  const c = (n: number) => rows.map((r) => r[n])
  const movement: Movement = {
    tick: Uint32Array.from(c(0)), body: Uint32Array.from(c(1)), x: Int16Array.from(c(2)), y: Int16Array.from(c(3)), z: Int16Array.from(c(4)),
    speed: Uint16Array.from(c(5)), yaw: Int16Array.from(c(6)), keys: Uint8Array.from(c(7)), flags: Uint8Array.from(c(8)),
  }
  return [{
    branch: 'test', map: '/Game/Maps/Triad/Triad', ticksPerSecond: 128, samples: rows.length,
    players: [
      { id: 1, team: 0, bodies: [{ tick: 50, id: 10, class: body('Thorne') }] },
      { id: 2, team: 1, bodies: [{ tick: 50, id: 20, class: body('Wushu') }] },
    ],
    phases: [{ tick: 60, phase: 3 }, { tick: 200, phase: 4 }, { tick: 600, phase: 5 }, { tick: 650, phase: 2 }],
    results: [{ tick: 600, round: 0, winner: 'Red', winnerRole: 'attacker' }],
    held: [{ tick: 60, body: 10, class: KNIFE }, { tick: 250, body: 10, class: VANDAL }],
    shots: [
      { tick: 150, body: 10, class: VANDAL, origin: null, offAim: null },
      { tick: 280, body: 10, class: VANDAL, origin: null, offAim: null },
      { tick: 400, body: 10, class: VANDAL, origin: null, offAim: null },
    ],
    damage: [{ tick: 400, victim: 20, attacker: 1, amount: 160, region: 1, killed: true, class: VANDAL, causer: '' }],
    deaths: [{ tick: 402, killer: 10, victim: 20 }],
    revives: [],
    scores: [],
    ...change,
  }, movement]
}

describe('Valorant replays', () => {
  it('explains files it cannot read', async () => {
    await expect(loadReplay(await reader, new TextEncoder().encode('not a replay'))).rejects.toThrow(/not a Valorant replay/)
  })

  it('joins movement, shots and kills', () => {
    const match = buildMatch(...replay())
    expect(match.map).toBe('Haven')
    expect(match.players.map((p) => p.name)).toEqual(['Sage', 'Jett'])
    expect(match.rounds).toEqual([{ number: 1, start: 200, end: 600, sides: [0, 1] }])
    expect(match.kills).toEqual([{ tick: 402, attacker: 0, victim: 1, weapon: 'Vandal', head: true }])

    const { shots } = analyse(match, { accurateBelow: 0.275, oppositeKeyMatters: false })
    // The one fired in the buy phase is left out.
    expect(shots.map((s) => [s.verdict, s.hit])).toEqual([['moving', false], ['accurate', true]])
    expect(shots[0].ratio).toBeCloseTo(500 / 540)

    const { track } = match.players[0]
    const at = (tick: number) => tick - match.firstTick
    expect(track.topSpeed[at(249)]).toBe(675)
    expect(track.topSpeed[at(250)]).toBe(540)
    // Mirrored for the map view.
    expect([track.y[at(250)], track.yaw[at(250)]]).toEqual([-50, -900])
  })

  it('marks a player dead until the next round', () => {
    const match = buildMatch(...replay())
    const flags = match.players[1].track.flags
    expect(flags[401 - match.firstTick] & Flag.Alive).toBeTruthy()
    expect(flags[402 - match.firstTick] & Flag.Alive).toBe(0)
    expect(flags[600 - match.firstTick] & Flag.Alive).toBe(0)
  })

  it('tells apart two players on the same agent', () => {
    const [r, m] = replay()
    r.players[1].bodies[0].class = body('Thorne')
    expect(buildMatch(r, m).players.map((p) => p.name)).toEqual(['Sage (red)', 'Sage (blue)'])
  })

  it('does not credit damage or kills on teammates', () => {
    const [r, m] = replay()
    r.players[1].team = 0
    const match = buildMatch(r, m)
    expect(match.hits).toEqual([])
    expect(match.kills[0].attacker).toBe(-1)
  })

  it('skips a round that was never decided', () => {
    const phases = [4, 5, 2, 3, 4].map((phase, i) => ({ tick: i * 10, phase }))
    expect(findRounds({ phases, deaths: [] })).toEqual([{ number: 1, start: 0, decided: 10, end: 10 }])
  })

  it('keeps the first start when the fighting phase is announced twice', () => {
    const phases = [3, 4, 4, 5].map((phase, i) => ({ tick: i * 10, phase }))
    expect(findRounds({ phases, deaths: [] })[0].start).toBe(10)
  })

  it('counts late kills but not dying to the spike after the round, like the scoreboard', () => {
    const late = buildMatch(...replay({ deaths: [{ tick: 630, killer: 10, victim: 20 }, { tick: 610, killer: 10, victim: 10 }] }))
    expect(late.rounds[0].end).toBe(630)
    expect(late.kills.map((k) => [k.attacker, k.victim])).toEqual([[0, 1]])
    const spike = buildMatch(...replay({ deaths: [{ tick: 500, killer: 20, victim: 20 }] }))
    expect(spike.kills.map((k) => [k.attacker, k.victim])).toEqual([[-1, 1]])
  })

  it('brings a revived player back', () => {
    const match = buildMatch(...replay({ revives: [{ tick: 450, player: 2 }] }))
    const flags = match.players[1].track.flags
    expect(flags[449 - match.firstTick] & Flag.Alive).toBe(0)
    expect(flags[450 - match.firstTick] & Flag.Alive).toBeTruthy()
  })

  it('leaves a player on the map while a duel takes them off it', () => {
    const [r, m] = replay()
    // Rows start at tick 100, so this covers ticks 300 to 359.
    for (let row = 200; row < 260; row++) m.x[row] = -32768
    const match = buildMatch(r, m)
    const { track } = match.players[0]
    const i = 320 - match.firstTick
    expect([track.x[i], track.flags[i] & Flag.Alive]).toEqual([299, Flag.Alive])
  })

  it('follows the side switch, and keeps the last known sides when a result is missing', () => {
    const rounds = [0, 100, 200].map((start) => ({ start, end: start + 50 }))
    const results = [
      { tick: 50, round: 0, winner: 'Blue', winnerRole: 'defender' },
      { tick: 250, round: 2, winner: 'Blue', winnerRole: 'attacker' },
    ]
    expect(findSides({ results }, rounds)).toEqual([[0, 1], [0, 1], [1, 0]])
  })
})

const file = process.env.REPLAY
describe.skipIf(!file || !existsSync(file))('a real replay (set REPLAY=path)', () => {
  it('has every shot starting where the shooter stood', async () => {
    const { replay, movement } = await readReplay(await reader, readFileSync(file!))
    const match = buildMatch(replay, movement)
    console.log(`${match.map}, ${match.rounds.length} rounds: ${match.players.map((p) => p.name).join(', ')}`)
    console.log(`${match.shots.length} shots, ${match.hits.length} hits, ${match.kills.length} kills`)
    const bodies = new Map(replay.players.flatMap((p, i) => p.bodies.map((b) => [b.id, i] as const)))
    const off: number[] = []
    for (const s of replay.shots) {
      const i = s.tick - match.firstTick
      if (!s.origin || i < 0 || i >= match.length) continue
      const { track } = match.players[bodies.get(s.body)!]
      off.push(Math.hypot(track.x[i] - s.origin[0], track.y[i] + s.origin[1]))
    }
    off.sort((a, b) => a - b)
    console.log(`Shots checked: ${off.length}. Typical distance from the shooter: ${off[off.length >> 1]?.toFixed(1)} cm`)
    // One tick of running is about 5 cm, so a larger typical distance means the two are out of step.
    if (off.length) expect(off[off.length >> 1]).toBeLessThan(5)

    // The scoreboard and the deaths are stored separately, so they check each other.
    let wrong = 0
    replay.players.forEach((p, i) => {
      const score = replay.scores.find((x) => x.player === p.id)
      if (score && score.kills !== match.kills.filter((k) => k.attacker === i).length) wrong++
      if (score && score.deaths !== match.kills.filter((k) => k.victim === i).length) wrong++
    })
    console.log(`Scoreboard numbers that differ: ${wrong} of ${replay.players.length * 2}`)
    expect(wrong).toBeLessThanOrEqual(replay.players.length / 5)

    // Slow first bullets from these guns should go where they were aimed, and fast ones should not.
    const { shots } = analyse(match, gameById('valorant').rules)
    const clean = shots.filter((s) => s.first && s.verdict !== 'air' && ['Vandal', 'Phantom', 'Ghost', 'Sheriff'].includes(s.weapon) && match.shots[s.index].offAim !== undefined)
    const agree = clean.filter((s) => (match.shots[s.index].offAim! <= 0.4) === (s.verdict === 'accurate'))
    console.log(`Verdict agrees with the bullet for ${agree.length} of ${clean.length} opening bullets`)
    if (clean.length >= 50) expect(agree.length / clean.length).toBeGreaterThan(0.85)
  }, 60_000)
})
