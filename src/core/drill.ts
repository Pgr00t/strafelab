import { findQuickStops, judgeShots, median, type JudgedShot, type QuickStop } from './analysis'
import { Flag, Key, type DrillRules, type GameRules, type Match, type MovementModel, type Track } from './types'

export const DRILL_RATE = 128
/** Standing still before the drill begins, so the graph always has a full window to show. */
export const LEAD_IN_S = 4
/** Clicks closer together than this don't fire, as with a rifle. */
const SHOT_GAP_S = 0.1
/** Below this, there is too little to give advice on. */
const MIN_SHOTS = 5
const SLOW_TO_LEAVE_MS = 150

/** One step of side-to-side movement. Speeds are shares of top speed, negative is left. */
export function stepSpeed(m: MovementModel, v: number, dir: number, dt: number): number {
  const speed = Math.abs(v)
  const loss = m.drag * Math.max(speed, m.minDragSpeed) + (dir === 0 ? m.brake : dir * v < 0 ? m.turn * speed : 0)
  const slowed = Math.sign(v) * Math.max(0, speed - loss * dt)
  return Math.min(1, Math.max(-1, slowed + dir * m.push * dt))
}

/** Records simulated movement in the same shape as a real match, so the same code judges it. */
export class Drill {
  readonly seconds: number
  readonly start = LEAD_IN_S * DRILL_RATE
  /** Last finished sample. */
  tick = this.start - 1
  velocity = 0
  /** Distance moved sideways, in the game's units. */
  position = 0
  keys = 0
  private readonly end: number
  private readonly rules: DrillRules
  private readonly track: Track
  private readonly shots: Match['shots'] = []
  private leftover = 0

  constructor(rules: DrillRules, seconds: number) {
    this.rules = rules
    this.seconds = seconds
    this.end = this.start + seconds * DRILL_RATE - 1
    const n = this.end + 1
    this.track = {
      x: new Int16Array(n), y: new Int16Array(n), z: new Int16Array(n), yaw: new Int16Array(n), speed: new Uint16Array(n),
      topSpeed: new Uint16Array(n).fill(rules.topSpeed), keys: new Uint8Array(n), flags: new Uint8Array(n).fill(Flag.Alive),
    }
  }

  get finished() {
    return this.tick >= this.end
  }

  get elapsed() {
    return (this.tick + 1 - this.start) / DRILL_RATE
  }

  hold(key: number, down: boolean) {
    this.keys = down ? this.keys | key : this.keys & ~key
  }

  fire(): boolean {
    const last = this.shots[this.shots.length - 1]
    if (this.finished || (last && this.tick - last.tick < SHOT_GAP_S * DRILL_RATE)) return false
    this.shots.push({ tick: this.tick, player: 0, weapon: this.rules.weapon, ignoreSpeed: false, recordedInaccuracy: null, recoil: null })
    return true
  }

  step() {
    if (this.finished) return
    const dir = (this.keys & Key.D ? 1 : 0) - (this.keys & Key.A ? 1 : 0)
    this.velocity = stepSpeed(this.rules.movement, this.velocity, dir, 1 / DRILL_RATE)
    this.position += (this.velocity * this.rules.topSpeed) / DRILL_RATE
    this.tick++
    this.track.speed[this.tick] = Math.round(Math.abs(this.velocity) * this.rules.topSpeed * 10)
    this.track.keys[this.tick] = this.keys
  }

  /** Moves the drill on by some milliseconds. `before` runs ahead of every step. */
  advance(ms: number, before?: () => void) {
    this.leftover += (ms / 1000) * DRILL_RATE
    while (this.leftover >= 1) {
      this.leftover--
      before?.()
      this.step()
    }
  }

  /** Everything recorded so far. */
  match(): Match {
    const length = this.tick + 1
    const t = this.track
    const cut = <A extends { subarray: (a: number, b: number) => A }>(a: A) => a.subarray(0, length)
    const track = {
      x: cut(t.x), y: cut(t.y), z: cut(t.z), yaw: cut(t.yaw), speed: cut(t.speed), topSpeed: cut(t.topSpeed), keys: cut(t.keys), flags: cut(t.flags),
    } as Track
    return {
      game: 'drill', map: 'Practice', tickRate: DRILL_RATE, firstTick: 0, length, hits: [], kills: [], shots: [...this.shots],
      players: [{ id: 'you', name: 'You', team: 0, track }], rounds: [{ number: 1, start: 0, end: length - 1, sides: [0] }],
    }
  }
}

export type Phase = 'move' | 'stop' | 'shoot'

/** Plays the rhythm by itself: strafe, slow down, shoot, strafe back. */
export class Coach {
  phase: Phase = 'move'
  private readonly drill: Drill
  private readonly rules: GameRules
  private dir: number = Key.D
  private ticks = 0

  constructor(drill: Drill, rules: GameRules) {
    this.drill = drill
    this.rules = rules
  }

  /** Decides the keys for the next step. */
  press = () => {
    const d = this.drill
    const ms = (++this.ticks / DRILL_RATE) * 1000
    const slow = Math.abs(d.velocity) <= this.rules.accurateBelow
    const go = (phase: Phase) => {
      this.phase = phase
      this.ticks = 0
    }
    const turn = () => {
      d.hold(this.dir, false)
      this.dir = this.dir === Key.D ? Key.A : Key.D
      d.hold(this.dir, true)
    }
    if (this.phase === 'move') {
      d.hold(this.dir, true)
      if (ms >= 60) d.hold(Key.Fire, false)
      if (ms < 420) return
      go('stop')
      // The opposite key both stops the player and starts the next strafe.
      if (this.rules.oppositeKeyMatters) turn()
      else d.hold(this.dir, false)
    } else if (this.phase === 'stop' && slow) {
      go('shoot')
    } else if (this.phase === 'shoot' && ms >= 20 && !(d.keys & Key.Fire)) {
      d.hold(Key.Fire, true)
      d.fire()
    } else if (this.phase === 'shoot' && ms >= 60) {
      if (!this.rules.oppositeKeyMatters) turn()
      go('move')
    }
  }
}

export interface DrillResult {
  shots: JudgedShot[]
  quickStops: QuickStop[]
  /** Quick stops with a shot in them. */
  clean: number
  onTime: number
  early: number
  late: number
  /** Median time from the last shot in a stop to moving again. */
  shotToMoveMs: number | null
}

export function judgeDrill(match: Match, rules: GameRules): DrillResult {
  const shots = judgeShots(match, rules)
  const quickStops = findQuickStops(match, rules, 0, shots)
  const used = quickStops.filter((q) => q.shots)
  return {
    shots, quickStops, clean: used.length,
    onTime: shots.filter((s) => s.verdict === 'accurate').length,
    early: shots.filter((s) => s.offByMs !== null && s.offByMs < 0).length,
    late: shots.filter((s) => s.offByMs !== null && s.offByMs > 0).length,
    shotToMoveMs: median(used.map((q) => q.shotToMoveMs!)),
  }
}

export function shotTiming(s: JudgedShot): string {
  if (s.verdict === 'accurate') return 'On time'
  if (s.offByMs === null) return 'Too fast'
  return `${Math.round(Math.abs(s.offByMs))} ms ${s.offByMs < 0 ? 'early' : 'late'}`
}

export function drillAdvice(r: DrillResult, rules: GameRules): { title: string; detail: string } {
  const n = r.shots.length
  const slowDown = rules.oppositeKeyMatters ? 'tap the opposite key' : 'let go of the key'
  if (n < MIN_SHOTS) return { title: 'Shoot more often', detail: `You fired ${n} ${n === 1 ? 'shot' : 'shots'}. Try to fit one into every change of direction.` }
  if (r.onTime / n < 0.7) {
    const lost = n - r.onTime - r.early - r.late
    if (lost >= r.early && lost >= r.late)
      return { title: 'Slow down before you shoot', detail: `${lost} of ${n} shots came nowhere near a stop. Strafe, ${slowDown}, then click.` }
    if (r.early >= r.late)
      return { title: 'Wait a moment longer', detail: `${r.early} of ${n} shots came before your speed was under the line. Start to ${slowDown} first, then click.` }
    return { title: 'Click a little sooner', detail: `${r.late} of ${n} shots came after you had sped up again.` }
  }
  if (r.clean < n * 0.5)
    return { title: 'Keep moving between shots', detail: `Your shots were accurate, but only ${r.clean} quick ${r.clean === 1 ? 'stop' : 'stops'} had one. Strafe again after each shot.` }
  if (r.shotToMoveMs !== null && r.shotToMoveMs > SLOW_TO_LEAVE_MS)
    return { title: 'Move again sooner', detail: `You stayed slow for ${Math.round(r.shotToMoveMs)} ms after shooting. Press the next key as soon as you click.` }
  return { title: 'Good rhythm', detail: `${r.onTime} of ${n} shots were on time, and you kept moving. Now try for more stops in the same time.` }
}

