import { Flag, Key, type Blind, type Effect, type Hit, type Kill, type Match, type Player, type Round, type Shot, type Stage, type Track } from '../../core/types'
import { gunName, ignoresSpeed, topSpeed, weaponLabel } from './weapons'

type Row = Record<string, any>

/** The two parser calls we need, so tests and the browser can pass in their own build. */
export interface DemoParser {
  parseHeader(file: Uint8Array): Map<string, string> | Row
  parseEvents(file: Uint8Array, names: string[], player: string[], other: string[]): (Map<string, any> | Row)[]
  parseTicks(file: Uint8Array, props: string[], ticks: null, players: null, columns: true): Map<string, any[]> | Row
}

const plain = (v: Map<string, any> | Row): Row => (v instanceof Map ? Object.fromEntries(v) : v)

const TICK_RATE = 64
const DUCK = 'CCSPlayerPawn.CCSPlayer_MovementServices.m_flDuckAmount'
const EVENTS = ['fire_bullets', 'weapon_fire', 'player_hurt', 'player_death', 'round_freeze_end', 'round_end', 'player_blind', 'smokegrenade_detonate', 'smokegrenade_expired', 'inferno_startburn', 'inferno_expire', 'flashbang_detonate', 'hegrenade_detonate']
const PROPS = ['X', 'Y', 'Z', 'yaw', 'pitch', 'FORWARD', 'LEFT', 'BACK', 'RIGHT', 'is_walking', 'DUCK', 'FIRE', 'active_weapon_name', 'is_scoped', 'is_alive', 'is_airborne', 'team_num', DUCK]
const TEAM_T = 2
const TEAM_CT = 3
const EFFECTS: Record<string, { kind: Effect['kind']; ends?: string; seconds: number }> = {
  smokegrenade_detonate: { kind: 'smoke', ends: 'smokegrenade_expired', seconds: 22 },
  inferno_startburn: { kind: 'fire', ends: 'inferno_expire', seconds: 7 },
  flashbang_detonate: { kind: 'flash', seconds: 0 },
  hegrenade_detonate: { kind: 'blast', seconds: 0 },
}
/** Faster than any player can run, so a jump this big is a respawn. */
const TELEPORT_SPEED = 1500

export function loadDemo(parser: DemoParser, file: Uint8Array, onStage: (s: Stage) => void = () => {}): Match {
  const magic = new TextDecoder().decode(file.subarray(0, 7))
  if (magic === 'HL2DEMO') throw new Error('This is a CS:GO demo. Only CS2 demos can be read.')
  if (magic !== 'PBDEMS2') throw new Error('This is not a CS2 demo. If it ends in .gz, .bz2 or .zst, unpack it first.')

  onStage('events')
  const header = plain(parser.parseHeader(file))
  const events = parser.parseEvents(file, EVENTS, [], ['total_rounds_played', 'is_warmup_period']).map(plain)
  events.sort((a, b) => a.tick - b.tick)

  const spans = findRounds(events)
  if (!spans.length) throw new Error('No finished rounds were found in this demo.')
  const firstTick = Math.max(0, spans[0].start - TICK_RATE)
  const lastTick = spans[spans.length - 1].end
  const length = lastTick - firstTick + 1

  onStage('movement')
  const cols = plain(parser.parseTicks(file, PROPS, null, null, true))

  // The parser leaves out a column it has no data for.
  const missing: any[] = []
  for (const p of PROPS) cols[p] ??= missing

  onStage('building')
  const inRound = (tick: number) => spans.some((r) => tick >= r.start && tick <= r.end)
  const { players, index, teamAt } = buildPlayers(cols, firstTick, length)
  const rounds: Round[] = spans.map((r) => ({
    ...r,
    sides: players.map((_, p) => {
      const team = teamAt[p][r.start - firstTick]
      return team === TEAM_T ? 0 : team === TEAM_CT ? 1 : -1
    }),
  }))

  const bullets = new Map<string, Row>()
  for (const e of events) if (e.event_name === 'fire_bullets') bullets.set(`${e.user_steamid}:${e.tick}`, e)

  const shots: Shot[] = []
  const hits: Hit[] = []
  const kills: Kill[] = []
  const blinds: Blind[] = []
  const health = new Map<number, number>()
  for (const e of events) {
    if (e.event_name === 'round_freeze_end') health.clear()
    if (!inRound(e.tick)) continue
    const user = index.get(e.user_steamid)
    const attacker = index.get(e.attacker_steamid) ?? -1
    if (user === undefined) continue
    if (e.event_name === 'weapon_fire') {
      const weapon = gunName(e.weapon)
      if (!weapon) continue
      const b = bullets.get(`${e.user_steamid}:${e.tick}`)
      shots.push({
        tick: e.tick, player: user, weapon, ignoreSpeed: ignoresSpeed(e.weapon),
        recordedInaccuracy: b?.inaccuracy != null ? b.inaccuracy * 1000 : null,
        recoil: b?.recoil_index ?? null,
        ...(b?.angles_x != null && b.angles_y != null && { aim: [round2(b.angles_x), round2(b.angles_y)] as [number, number] }),
      })
    } else if (e.event_name === 'player_hurt') {
      // The game reports the full force of a killing shot, so cap it at the health that was left.
      const damage = Math.min(e.dmg_health, health.get(user) ?? 100)
      health.set(user, e.health)
      if (sameTeam(attacker, user, e.tick)) continue
      hits.push({ tick: e.tick, attacker, victim: user, damage, head: e.hitgroup === 'head', weapon: weaponLabel(e.weapon), byGun: gunName(e.weapon) !== null })
    } else if (e.event_name === 'player_blind') {
      blinds.push({ tick: e.tick, player: user, seconds: round2(e.blind_duration) })
    } else if (e.event_name === 'player_death') {
      // A teamkill still counts as a death, but not as a kill.
      kills.push({ tick: e.tick, attacker: sameTeam(attacker, user, e.tick) ? -1 : attacker, victim: user, weapon: weaponLabel(e.weapon), head: !!e.headshot })
    }
  }

  function sameTeam(a: number, b: number, tick: number) {
    return a >= 0 && teamAt[a][tick - firstTick] === teamAt[b][tick - firstTick]
  }

  return { game: 'cs2', map: String(header.map_name ?? 'unknown map'), tickRate: TICK_RATE, firstTick, length, players, rounds, shots, hits, kills, effects: findEffects(events.filter((e) => inRound(e.tick))), blinds }
}

const round2 = (v: number) => Math.round(v * 100) / 100

/** Smokes and fires last until the game says they are gone, or their usual time when the round ends first. */
export function findEffects(events: Row[]): Effect[] {
  const out: Effect[] = []
  events.forEach((e, i) => {
    const found = EFFECTS[e.event_name]
    if (!found || e.x == null) return
    // Entity numbers are reused, so only the next matching end counts.
    const end = found.ends && events.slice(i + 1).find((x) => x.event_name === found.ends && x.entityid === e.entityid)
    out.push({ kind: found.kind, tick: e.tick, until: end ? end.tick : e.tick + found.seconds * TICK_RATE, x: Math.round(e.x), y: Math.round(e.y), z: Math.round(e.z) })
  })
  return out
}

/**
 * A round runs from the end of freeze time to the round result. Restarts (knife rounds,
 * warm-ups on league servers) reuse a round number, so the last one with each number wins.
 */
export function findRounds(events: Row[]): { number: number; start: number; end: number }[] {
  const byNumber = new Map<number, { number: number; start: number; end: number }>()
  let start: Row | null = null
  for (const e of events) {
    if (e.is_warmup_period) continue
    if (e.event_name === 'round_freeze_end') start = e
    if (e.event_name === 'round_end' && start) {
      const number = start.total_rounds_played + 1
      // The score went back, so everything recorded after this number belongs to a scrapped match.
      for (const n of byNumber.keys()) if (n >= number) byNumber.delete(n)
      byNumber.set(number, { number, start: start.tick, end: e.tick })
      start = null
    }
  }
  return [...byNumber.values()].sort((a, b) => a.start - b.start)
}

function emptyTrack(n: number): Track {
  return {
    x: new Int16Array(n), y: new Int16Array(n), z: new Int16Array(n), speed: new Uint16Array(n), topSpeed: new Uint16Array(n),
    yaw: new Int16Array(n), pitch: new Int16Array(n), keys: new Uint8Array(n), flags: new Uint8Array(n),
  }
}

function buildPlayers(c: Row, firstTick: number, length: number) {
  const index = new Map<string, number>()
  const players: Player[] = []
  const teamAt: Uint8Array[] = []
  const last: { tick: number; x: number; y: number }[] = []

  for (let r = 0; r < c.tick.length; r++) {
    const team = c.team_num[r]
    const i = c.tick[r] - firstTick
    if (i < 0 || i >= length || (team !== TEAM_T && team !== TEAM_CT)) continue
    const id = String(c.steamid[r])
    let p = index.get(id)
    if (p === undefined) {
      p = players.length
      index.set(id, p)
      players.push({ id, name: c.name[r] ?? 'Unknown', team: team === TEAM_T ? 0 : 1, track: emptyTrack(length) })
      teamAt.push(new Uint8Array(length))
      last.push({ tick: -2, x: 0, y: 0 })
    }
    teamAt[p][i] = team
    const t = players[p].track
    const x = c.X[r]
    const y = c.Y[r]
    if (x == null || y == null) continue
    t.x[i] = x
    t.y[i] = y
    t.z[i] = c.Z[r] ?? 0
    t.yaw[i] = (c.yaw[r] ?? 0) * 10
    t.pitch![i] = (c.pitch[r] ?? 0) * 10
    // Speed comes from the distance covered since the previous tick. The parser's own
    // velocity column arrives one tick late, which is enough to misjudge a shot.
    const l = last[p]
    if (l.tick === i - 1) {
      const v = Math.hypot(x - l.x, y - l.y) * TICK_RATE
      t.speed[i] = v > TELEPORT_SPEED ? 0 : Math.round(v * 10)
    }
    last[p] = { tick: i, x, y }
    t.topSpeed[i] = topSpeed(c.active_weapon_name[r], !!c.is_scoped[r])
    t.keys[i] =
      (c.FORWARD[r] ? Key.W : 0) | (c.LEFT[r] ? Key.A : 0) | (c.BACK[r] ? Key.S : 0) | (c.RIGHT[r] ? Key.D : 0) |
      (c.DUCK[r] ? Key.Crouch : 0) | (c.is_walking[r] ? Key.Walk : 0) | (c.FIRE[r] ? Key.Fire : 0)
    t.flags[i] =
      (c.is_alive[r] ? Flag.Alive : 0) | (c.is_airborne[r] ? Flag.Air : 0) | ((c[DUCK][r] ?? 0) > 0.5 ? Flag.Crouched : 0) | (c.is_scoped[r] ? Flag.Scoped : 0)
  }
  return { players, index, teamAt }
}
