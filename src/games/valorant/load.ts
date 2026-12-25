import { Flag, Key, type Hit, type Kill, type Match, type Player, type Round, type Shot, type Stage, type Track } from '../../core/types'
import { readReplay, type Movement, type Replay } from './reader'
import { agentName, gunName, ignoresSpeed, mapName, topSpeed, weaponLabel } from './weapons'

const Phase = { Reset: 2, BuyPhase: 3, Fighting: 4, Decided: 5 } as const
const HEAD = 1
/** Bodies that are out of play are parked far outside every map. */
const OUT_OF_PLAY = 30000
/** After this long without an update, a body is treated as standing still. */
const STALE_S = 0.5

export async function loadReplay(wasm: WebAssembly.Module, file: Uint8Array, onStage: (s: Stage) => void = () => {}): Promise<Match> {
  onStage('movement')
  const { replay, movement } = await readReplay(wasm, file)
  onStage('building')
  return buildMatch(replay, movement)
}

export function buildMatch(replay: Replay, movement: Movement): Match {
  const tickRate = replay.ticksPerSecond
  const spans = findRounds(replay)
  if (!spans.length) throw new Error('No finished rounds were found in this replay.')
  const firstTick = Math.max(0, spans[0].start - tickRate)
  const length = spans[spans.length - 1].end - firstTick + 1

  // A player is known by their own id and by the id of every body they had.
  const index = new Map<number, number>()
  replay.players.forEach((p, i) => {
    index.set(p.id, i)
    for (const b of p.bodies) index.set(b.id, i)
  })
  const sidesByRound = findSides(replay, spans)
  const rounds: Round[] = spans.map((r, i) => ({ ...r, sides: replay.players.map((p) => (p.team === null ? -1 : sidesByRound[i][p.team])) }))

  const names = playerNames(replay)
  const players: Player[] = replay.players.map((p, i) => ({
    id: String(p.id),
    name: names[i],
    team: rounds[0].sides[i] === 1 ? 1 : 0,
    track: buildTrack(replay, movement, i, index, firstTick, length),
  }))

  const inRound = (tick: number) => spans.some((r) => tick >= r.start && tick <= r.end)
  const sameTeam = (a: number, b: number) => a >= 0 && replay.players[a].team !== null && replay.players[a].team === replay.players[b].team

  const shots: Shot[] = []
  for (const s of replay.shots) {
    const player = index.get(s.body)
    const weapon = gunName(s.class)
    if (player === undefined || !weapon || !inRound(s.tick)) continue
    shots.push({ tick: s.tick, player, weapon, ignoreSpeed: ignoresSpeed(s.class), recordedInaccuracy: null, recoil: null })
    players[player].track.keys[s.tick - firstTick] |= Key.Fire
  }

  const hits: Hit[] = []
  for (const d of replay.damage) {
    const victim = index.get(d.victim)
    const attacker = index.get(d.attacker) ?? -1
    if (victim === undefined || !inRound(d.tick) || sameTeam(attacker, victim)) continue
    hits.push({ tick: d.tick, attacker, victim, damage: Math.round(d.amount), head: d.region === HEAD, weapon: weaponLabel(d.class), byGun: gunName(d.class) !== null })
  }

  const kills: Kill[] = []
  for (const k of replay.deaths) {
    const victim = index.get(k.victim)
    if (victim === undefined || !inRound(k.tick)) continue
    const attacker = index.get(k.killer) ?? -1
    // The death itself doesn't say how it happened, so look for the blow that caused it.
    const blow = replay.damage.find((d) => d.killed && index.get(d.victim) === victim && Math.abs(d.tick - k.tick) <= tickRate / 4)
    kills.push({
      tick: k.tick, victim, attacker: sameTeam(attacker, victim) ? -1 : attacker,
      weapon: weaponLabel(blow?.class ?? ''), head: blow?.region === HEAD,
    })
  }

  return { game: 'valorant', map: mapName(replay.map), tickRate, firstTick, length, players, rounds, shots, hits, kills }
}

/** A round runs from the end of the buy phase until it is decided. */
export function findRounds({ phases }: Pick<Replay, 'phases'>): { number: number; start: number; end: number }[] {
  const rounds: { number: number; start: number; end: number }[] = []
  let start: number | null = null
  for (const { tick, phase } of phases) {
    if (phase === Phase.Fighting) start = tick
    if (phase === Phase.Decided && start !== null) {
      rounds.push({ number: rounds.length + 1, start, end: tick })
      start = null
    }
  }
  return rounds
}

/** Side of the red and the blue team in each round, worked out from which side won it. */
export function findSides({ results }: Pick<Replay, 'results'>, rounds: { start: number; end: number }[]): [number, number][] {
  let sides: [number, number] | null = null
  const found = rounds.map((r, i) => {
    const next = rounds[i + 1]?.start ?? Infinity
    const result = results.find((x) => x.tick >= r.start && x.tick < next && x.winner && x.winnerRole)
    if (result) {
      const winner = result.winnerRole === 'attacker' ? 0 : 1
      sides = result.winner === 'Red' ? [winner, 1 - winner] : [1 - winner, winner]
    }
    return sides
  })
  const first: [number, number] = found.find((s) => s !== null) ?? [0, 1]
  return found.map((s) => s ?? first)
}

/** Agents stand in for account names. When both teams have the same agent, the team is added. */
function playerNames(replay: Replay): string[] {
  const agents = replay.players.map((p) => agentName(p.bodies[0]?.class ?? ''))
  return agents.map((a, i) => {
    if (agents.filter((b) => b === a).length === 1) return a
    return `${a} (${['red', 'blue'][replay.players[i].team ?? -1] ?? 'no team'})`
  })
}

function buildTrack(replay: Replay, m: Movement, player: number, index: Map<number, number>, firstTick: number, length: number): Track {
  const t: Track = {
    x: new Int16Array(length), y: new Int16Array(length), z: new Int16Array(length), speed: new Uint16Array(length), topSpeed: new Uint16Array(length),
    yaw: new Int16Array(length), keys: new Uint8Array(length), flags: new Uint8Array(length),
  }
  const { bodies } = replay.players[player]
  const stale = STALE_S * replay.ticksPerSecond
  const lastTick = firstTick + length - 1

  bodies.forEach((body, b) => {
    const until = Math.min(lastTick, (bodies[b + 1]?.tick ?? Infinity) - 1)
    const [from, to] = rowsOf(m, body.id)
    for (let r = from; r < to; r++) {
      const last = Math.min(until, r + 1 < to ? m.tick[r + 1] - 1 : until)
      const parked = Math.abs(m.x[r]) > OUT_OF_PLAY || Math.abs(m.y[r]) > OUT_OF_PLAY
      for (let tick = Math.max(firstTick, body.tick, m.tick[r]); tick <= last; tick++) {
        const i = tick - firstTick
        const fresh = tick - m.tick[r] <= stale
        t.x[i] = m.x[r]
        // Valorant's y axis and turn direction mirror the ones the map view uses.
        t.y[i] = -m.y[r]
        t.z[i] = m.z[r]
        t.yaw[i] = -m.yaw[r]
        t.speed[i] = fresh ? m.speed[r] : 0
        t.keys[i] = fresh ? m.keys[r] : 0
        t.flags[i] = m.flags[r] | (parked ? 0 : Flag.Alive)
      }
    }
  })

  const ids = new Set(bodies.map((b) => b.id))
  fill(t.topSpeed, replay.held.filter((h) => ids.has(h.body)).map((h) => ({ tick: h.tick, value: topSpeed(h.class) })), firstTick, topSpeed(''))

  // Nobody comes back before the next round, apart from a few revives that get a new body.
  const returns = [...bodies.map((b) => b.tick), ...replay.phases.filter((p) => p.phase === Phase.Reset || p.phase === Phase.BuyPhase).map((p) => p.tick)].sort((a, b) => a - b)
  for (const d of replay.deaths) {
    if (index.get(d.victim) !== player) continue
    const back = returns.find((r) => r > d.tick) ?? Infinity
    for (let tick = Math.max(firstTick, d.tick); tick < Math.min(back, lastTick + 1); tick++) t.flags[tick - firstTick] &= ~Flag.Alive
  }
  return t
}

/** First and one-past-last movement row of a body. Rows are sorted by body. */
function rowsOf(m: Movement, body: number): [number, number] {
  const search = (wanted: number) => {
    let lo = 0
    let hi = m.body.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (m.body[mid] < wanted) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  return [search(body), search(body + 1)]
}

/** Writes each value from its tick until the next change. */
function fill(out: Uint16Array, changes: { tick: number; value: number }[], firstTick: number, initial: number) {
  out.fill(initial)
  for (const c of [...changes].sort((a, b) => a.tick - b.tick)) out.fill(c.value, Math.max(0, c.tick - firstTick))
}
