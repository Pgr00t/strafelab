import { Flag, Key, type GameRules, type Match, type Track } from './types'

export type Verdict = 'accurate' | 'moving' | 'air'

export interface JudgedShot {
  index: number
  tick: number
  player: number
  weapon: string
  /** Speed as a share of top speed with this weapon. */
  ratio: number
  verdict: Verdict
  /** First bullet after a pause, the one that depends most on stopping. */
  first: boolean
  hit: boolean
  ignoreSpeed: boolean
  /** Time from becoming accurate to firing. Null if the player was not moving beforehand. */
  stopToShotMs: number | null
  /** Whether the stop used the opposite key. Null if there was no stop to judge. */
  counterStrafed: boolean | null
}

export interface Fight {
  player: number
  round: number
  start: number
  end: number
  shots: JudgedShot[]
  kills: number[]
  killedBy: number | null
  dealt: number
  taken: number
}

export interface PlayerStats {
  player: number
  kills: number
  deaths: number
  damagePerRound: number
  shots: number
  hitRate: number | null
  headshotKills: number | null
  accurateShots: number | null
  firstShots: number
  accurateFirstShots: number | null
  stopToShotMs: number | null
  stops: number
  counterStrafeRate: number | null
  keysPerMinute: number | null
}

const FIRST_SHOT_GAP_S = 0.4
const LOOK_BACK_S = 1
const FIGHT_GAP_S = 2.5
const OPPOSITE: [number, number][] = [
  [Key.W, Key.S],
  [Key.S, Key.W],
  [Key.A, Key.D],
  [Key.D, Key.A],
]

export const speedRatio = (t: Track, i: number) => (t.topSpeed[i] ? t.speed[i] / 10 / t.topSpeed[i] : 0)

const share = (n: number, of: number) => (of ? n / of : null)

export function median(values: number[]): number | null {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** True when a movement key was released and its opposite pressed between two samples. */
export function usedOppositeKey(t: Track, from: number, to: number, reach: number): boolean {
  for (const [held, opposite] of OPPOSITE) {
    let lastHeld = -Infinity
    for (let i = Math.max(0, from); i <= to; i++) {
      const k = t.keys[i]
      if (k & held && !(k & opposite)) lastHeld = i
      else if (k & opposite && !(k & held) && i - lastHeld <= reach) return true
    }
  }
  return false
}

export function judgeShots(match: Match, rules: GameRules): JudgedShot[] {
  const { tickRate, firstTick } = match
  const lookBack = Math.round(LOOK_BACK_S * tickRate)
  const gap = FIRST_SHOT_GAP_S * tickRate
  const previous = new Map<number, number>()
  const hitTicks = new Set(match.hits.filter((h) => h.byGun).map((h) => `${h.attacker}:${h.tick}`))

  return match.shots.map((shot, index) => {
    const t = match.players[shot.player].track
    const i = shot.tick - firstTick
    const ratio = speedRatio(t, i)
    const air = (t.flags[i] & Flag.Air) !== 0
    const verdict: Verdict = air ? 'air' : ratio <= rules.accurateBelow ? 'accurate' : 'moving'
    const first = shot.tick - (previous.get(shot.player) ?? -Infinity) >= gap
    previous.set(shot.player, shot.tick)

    let stopToShotMs: number | null = null
    let counterStrafed: boolean | null = null
    if (first && verdict === 'accurate') {
      let j = i - 1
      while (j >= 0 && i - j <= lookBack && speedRatio(t, j) <= rules.accurateBelow) j--
      if (j >= 0 && i - j <= lookBack && !(t.flags[j] & Flag.Air)) {
        stopToShotMs = ((i - j - 1) / tickRate) * 1000
        const reach = Math.round(0.15 * tickRate)
        // Look only at the slowdown itself, so later strafing doesn't count.
        counterStrafed = usedOppositeKey(t, j - reach, Math.min(i, j + 2), reach)
      }
    }
    return {
      index, tick: shot.tick, player: shot.player, weapon: shot.weapon, ratio, verdict, first,
      hit: hitTicks.has(`${shot.player}:${shot.tick}`), ignoreSpeed: shot.ignoreSpeed,
      stopToShotMs, counterStrafed,
    }
  })
}

export function findFights(match: Match, shots: JudgedShot[], player: number): Fight[] {
  type Mark = { tick: number; add: (f: Fight) => void }
  const marks: Mark[] = []
  for (const s of shots) if (s.player === player) marks.push({ tick: s.tick, add: (f) => f.shots.push(s) })
  for (const h of match.hits) {
    if (!h.byGun) continue
    if (h.attacker === player) marks.push({ tick: h.tick, add: (f) => (f.dealt += h.damage) })
    if (h.victim === player) marks.push({ tick: h.tick, add: (f) => (f.taken += h.damage) })
  }
  for (const k of match.kills) {
    if (k.attacker === player && k.victim !== player) marks.push({ tick: k.tick, add: (f) => f.kills.push(k.victim) })
    if (k.victim === player) marks.push({ tick: k.tick, add: (f) => (f.killedBy = k.attacker) })
  }
  marks.sort((a, b) => a.tick - b.tick)

  const fights: Fight[] = []
  let current: Fight | null = null
  for (const m of marks) {
    const round = match.rounds.find((r) => m.tick >= r.start && m.tick <= r.end)
    if (!round) continue
    if (!current || current.round !== round.number || m.tick - current.end > FIGHT_GAP_S * match.tickRate) {
      current = { player, round: round.number, start: m.tick, end: m.tick, shots: [], kills: [], killedBy: null, dealt: 0, taken: 0 }
      fights.push(current)
    }
    current.end = m.tick
    m.add(current)
  }
  // A lone shot that touched nobody is usually a wallbang or a warm-up tap, not a fight.
  return fights.filter((f) => f.shots.length > 1 || f.dealt || f.taken || f.kills.length || f.killedBy !== null)
}

function keyPresses(t: Track, from: number, to: number): number {
  let n = 0
  for (let i = Math.max(1, from); i <= to; i++) {
    let pressed = t.keys[i] & ~t.keys[i - 1] & (Key.W | Key.A | Key.S | Key.D | Key.Crouch)
    while (pressed) {
      n++
      pressed &= pressed - 1
    }
  }
  return n
}

export function playerStats(match: Match, shots: JudgedShot[], fights: Fight[], player: number): PlayerStats {
  const all = shots.filter((s) => s.player === player)
  const judged = all.filter((s) => !s.ignoreSpeed)
  const first = judged.filter((s) => s.first)
  const stops = first.filter((s) => s.stopToShotMs !== null)
  const kills = match.kills.filter((k) => k.attacker === player && k.victim !== player)
  const damage = match.hits.filter((h) => h.attacker === player && h.victim !== player).reduce((n, h) => n + h.damage, 0)
  const t = match.players[player].track

  let presses = 0
  let ticks = 0
  for (const f of fights) {
    if (!f.shots.length) continue
    let a = f.shots[0].tick - match.firstTick - match.tickRate
    const b = f.shots[f.shots.length - 1].tick - match.firstTick
    a = Math.max(0, a)
    presses += keyPresses(t, a, b)
    ticks += b - a
  }

  return {
    player,
    kills: kills.length,
    deaths: match.kills.filter((k) => k.victim === player).length,
    damagePerRound: match.rounds.length ? damage / match.rounds.length : 0,
    shots: all.length,
    hitRate: share(all.filter((s) => s.hit).length, all.length),
    headshotKills: share(kills.filter((k) => k.head).length, kills.length),
    accurateShots: share(judged.filter((s) => s.verdict === 'accurate').length, judged.length),
    firstShots: first.length,
    accurateFirstShots: share(first.filter((s) => s.verdict === 'accurate').length, first.length),
    stopToShotMs: median(stops.map((s) => s.stopToShotMs!)),
    stops: stops.length,
    counterStrafeRate: share(stops.filter((s) => s.counterStrafed).length, stops.length),
    keysPerMinute: ticks ? presses / (ticks / match.tickRate / 60) : null,
  }
}

export interface Analysis {
  shots: JudgedShot[]
  fights: Fight[][]
  stats: PlayerStats[]
}

export function analyse(match: Match, rules: GameRules): Analysis {
  const shots = judgeShots(match, rules)
  const fights = match.players.map((_, p) => findFights(match, shots, p))
  return { shots, fights, stats: match.players.map((_, p) => playerStats(match, shots, fights[p], p)) }
}

export interface Advice {
  title: string
  detail: string
}

const MIN_SAMPLE = 8
const pct = (v: number) => `${Math.round(v * 100)}%`

/** Picks the one habit furthest behind the rest of the match. */
export function advise(stats: PlayerStats[], player: number): Advice {
  const me = stats[player]
  if (me.firstShots < MIN_SAMPLE)
    return { title: 'Too few shots to judge', detail: `This player fired ${me.firstShots} opening bullets. Load a longer match for a fair reading.` }

  const others = stats.filter((s) => s.player !== player && s.firstShots >= MIN_SAMPLE)
  const typical = (f: (s: PlayerStats) => number | null) => median(others.map(f).filter((v): v is number => v !== null))
  const found: (Advice & { gap: number })[] = []

  const acc = typical((s) => s.accurateFirstShots)
  if (acc && me.accurateFirstShots !== null && me.accurateFirstShots < acc)
    found.push({
      gap: (acc - me.accurateFirstShots) / acc,
      title: 'Stop before you shoot',
      detail: `${pct(1 - me.accurateFirstShots)} of opening bullets were fired while moving too fast or in the air. The match median is ${pct(1 - acc)}.`,
    })

  const wait = typical((s) => (s.stops >= MIN_SAMPLE ? s.stopToShotMs : null))
  if (wait !== null && me.stops >= MIN_SAMPLE && me.stopToShotMs !== null && me.stopToShotMs > wait)
    found.push({
      gap: Math.min(1, (me.stopToShotMs - wait) / Math.max(wait, 100)) * 0.6,
      title: 'Shoot sooner after stopping',
      detail: `Opening bullets came ${Math.round(me.stopToShotMs)} ms after becoming accurate. The match median is ${Math.round(wait)} ms.`,
    })

  const cs = typical((s) => (s.stops >= MIN_SAMPLE ? s.counterStrafeRate : null))
  if (cs && me.stops >= MIN_SAMPLE && me.counterStrafeRate !== null && me.counterStrafeRate < cs)
    found.push({
      gap: ((cs - me.counterStrafeRate) / cs) * 0.8,
      title: 'Tap the opposite key to stop',
      detail: `${pct(me.counterStrafeRate)} of stops used the opposite key. The match median is ${pct(cs)}.`,
    })

  found.sort((a, b) => b.gap - a.gap)
  if (found.length && found[0].gap > 0.05) return found[0]
  return { title: 'Movement is not the weak spot', detail: 'Stopping and shot timing are level with or better than the match median. Look at where the fights were taken instead.' }
}
