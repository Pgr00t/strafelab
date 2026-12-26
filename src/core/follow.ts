import { Flag, type Match } from './types'

/** What the running game tells us about the demo it is playing. */
export interface GameState {
  map: string | null
  /** Id of the player on screen. */
  watching: string | null
  /** Where each living player is. */
  positions: Record<string, [x: number, y: number, z: number]>
}

/** A distance counts as "far" from here on, so one odd player can't outvote the rest. */
const FAR = 60
const NEAR = 15
/** Share of players that must be in place before a moment is trusted. */
const AGREE = 0.6
/** Silence this long means the demo is paused. The game only reports changes. */
const QUIET_MS = 350
const HISTORY_MS = 1200
const RATES = [0.1, 0.25, 0.5, 0.75, 1, 2, 4, 8]

/**
 * Works out which tick the game is showing. The game doesn't say, but it does say where
 * the players are, and the match file knows where they were at every tick.
 */
export class DemoClock {
  private readonly match: Match
  private readonly index: Map<string, number>
  private readonly history: { at: number; tick: number }[] = []
  private tick: number | null = null
  private matched = 0
  private at = 0
  private rate = 1

  constructor(match: Match) {
    this.match = match
    this.index = new Map(match.players.map((p, i) => [p.id, i]))
  }

  /** Feeds in one report. Returns whether it could be placed. */
  observe(state: GameState, at: number): boolean {
    const seen = Object.entries(state.positions).flatMap(([id, pos]) => (this.index.has(id) ? [{ p: this.index.get(id)!, pos }] : []))
    if (!seen.length) return false
    const { firstTick, length, tickRate } = this.match
    const expected = this.now(at)

    let found: number | null = null
    if (expected !== null) {
      const i = Math.round(expected) - firstTick
      found = this.best(seen, i - tickRate, i + tickRate, 1, i)
    }
    if (found === null) {
      // The viewer skipped to another moment, so look through the whole match: first roughly, then closely.
      const rough = this.best(seen, 0, length - 1, 8, expected === null ? 0 : Math.round(expected) - firstTick, FAR)
      if (rough !== null) found = this.best(seen, rough - 12, rough + 12, 1, rough)
    }
    if (found === null) return false

    const tick = found + firstTick
    const off = expected === null ? Infinity : Math.abs(tick - expected)
    // A small miss is smoothed out. A big one is either a new speed or a jump to another moment.
    this.tick = off > tickRate / 4 ? tick : expected! + (tick - expected!) * 0.35
    if (off > tickRate) this.history.length = 0
    this.matched = tick
    this.at = at
    this.history.push({ at, tick })
    while (at - this.history[0].at > HISTORY_MS) this.history.shift()
    this.measureRate()
    return true
  }

  /** The tick on screen right now, or null while it is unknown. */
  now(at: number): number | null {
    if (this.tick === null) return null
    if (at - this.at > QUIET_MS) return this.matched
    const { firstTick, length, tickRate } = this.match
    return Math.min(firstTick + length - 1, this.tick + ((at - this.at) / 1000) * tickRate * this.rate)
  }

  private measureRate() {
    const h = this.history
    const span = h[h.length - 1].at - h[0].at
    if (h.length < 4 || span < 300) return
    const t0 = h.reduce((n, p) => n + p.at, 0) / h.length
    const k0 = h.reduce((n, p) => n + p.tick, 0) / h.length
    const slope = h.reduce((n, p) => n + (p.at - t0) * (p.tick - k0), 0) / h.reduce((n, p) => n + (p.at - t0) ** 2, 0)
    const rate = Math.max(0, (slope * 1000) / this.match.tickRate)
    this.rate = rate < 0.03 ? 0 : (RATES.find((r) => Math.abs(r - rate) < r * 0.12) ?? rate)
  }

  /** The best-fitting index in a range. When several fit equally well, the one closest to `near` wins. */
  private best(seen: { p: number; pos: [number, number, number] }[], from: number, to: number, step: number, near: number, close = NEAR): number | null {
    let best: number | null = null
    let bestCost = Infinity
    for (let i = Math.max(0, from); i <= Math.min(this.match.length - 1, to); i += step) {
      let cost = 0
      let agree = 0
      for (const { p, pos } of seen) {
        const t = this.match.players[p].track
        const d = t.flags[i] & Flag.Alive ? (t.x[i] - pos[0]) ** 2 + (t.y[i] - pos[1]) ** 2 + (t.z[i] - pos[2]) ** 2 : Infinity
        cost += Math.min(d, FAR * FAR)
        if (d < close * close) agree++
      }
      cost /= seen.length
      if (agree < seen.length * AGREE) continue
      const tie = Math.abs(cost - bestCost) <= 1 && best !== null
      if (tie ? Math.abs(i - near) < Math.abs(best! - near) : cost < bestCost) best = i
      bestCost = Math.min(bestCost, cost)
    }
    return best
  }
}
