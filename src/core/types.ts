/** The match format every game module produces. Nothing here is specific to one game. */

export const Key = { W: 1, A: 2, S: 4, D: 8, Crouch: 16, Walk: 32, Fire: 64 } as const
export const Flag = { Alive: 1, Air: 2, Crouched: 4, Scoped: 8 } as const

/** One sample per tick. Values are packed into integers so a full match stays small. */
export interface Track {
  x: Int16Array
  y: Int16Array
  z: Int16Array
  /** Horizontal speed, tenths of a unit per second. */
  speed: Uint16Array
  /** Top speed with the weapon in hand, units per second. */
  topSpeed: Uint16Array
  /** View direction, tenths of a degree. */
  yaw: Int16Array
  /** Up and down view direction, tenths of a degree, down is positive. Missing when the reader doesn't have it. */
  pitch?: Int16Array
  keys: Uint8Array
  flags: Uint8Array
}

export interface Player {
  id: string
  name: string
  /** Side the player started on, 0 or 1. */
  team: 0 | 1
  track: Track
}

export interface Round {
  number: number
  start: number
  end: number
  /** Side of each player in this round: 0 = attackers, 1 = defenders, -1 = absent. */
  sides: number[]
}

export interface Shot {
  tick: number
  player: number
  weapon: string
  /** Speed rules don't describe this weapon well (shotguns, for example). */
  ignoreSpeed: boolean
  /** Inaccuracy the game itself recorded, in thousandths. Null when the file lacks it. */
  recordedInaccuracy: number | null
  /** 0 on the first bullet of a spray. Null when the file lacks it. */
  recoil: number | null
  /** Direction the gun pointed, recoil included, in degrees: up and down, then around. */
  aim?: [pitch: number, yaw: number]
  /** Degrees between where the player aimed and where the bullet went, for games that record it. */
  offAim?: number
}

export interface Hit {
  tick: number
  attacker: number
  victim: number
  damage: number
  head: boolean
  weapon: string
  byGun: boolean
}

export interface Kill {
  tick: number
  attacker: number
  victim: number
  weapon: string
  head: boolean
}

/** Something thrown that changes what players can see or where they can go. */
export interface Effect {
  kind: 'smoke' | 'fire' | 'flash' | 'blast'
  tick: number
  /** Tick it is gone. The same as `tick` for flashes and blasts. */
  until: number
  x: number
  y: number
  z: number
}

export interface Blind {
  tick: number
  player: number
  seconds: number
}

export interface Match {
  game: string
  map: string
  tickRate: number
  /** Tick of index 0 in every track. */
  firstTick: number
  length: number
  players: Player[]
  rounds: Round[]
  shots: Shot[]
  hits: Hit[]
  kills: Kill[]
  /** Missing when the reader doesn't have them. */
  effects?: Effect[]
  blinds?: Blind[]
}

export interface GameRules {
  /** A shot is accurate when speed is at or below this share of top speed. */
  accurateBelow: number
  /** Whether tapping the opposite key stops a player much faster than letting go. */
  oppositeKeyMatters: boolean
}

/** Side-to-side movement for the practice drill. Speeds are shares of top speed, rates are per second. */
export interface MovementModel {
  /** Speed gained while a key is held. */
  push: number
  /** Speed lost in proportion to current speed. */
  drag: number
  /** Below this speed, drag stops shrinking. */
  minDragSpeed: number
  /** Extra constant loss when no key is held. */
  brake: number
  /** Extra drag while the held key points against the movement. */
  turn: number
}

export interface DrillRules {
  weapon: string
  /** In the game's own units per second. */
  topSpeed: number
  movement: MovementModel
  /** How the simulated movement was made, in words for the player. */
  basis: string
}

export type Stage = 'events' | 'movement' | 'building'

/** What a game's background reader sends back. */
export type WorkerReply = { type: 'stage'; stage: Stage } | { type: 'done'; match: Match } | { type: 'error'; message: string }

/** Everything the start screen needs to open this game's files. */
export interface GameFiles {
  /** What the player should drop in, for example ".dem". */
  extension: string
  prompt: string
  helpTitle: string
  help: string
  /** The built-in sample, if there is one. */
  sample: { url: string; label: string } | null
  createWorker: () => Worker
}

export interface GameModule {
  id: string
  name: string
  status: 'ready' | 'planned'
  rules: GameRules
  /** Movement for the practice drill. Null if there is no drill for this game. */
  drill: DrillRules | null
  sideNames: [string, string]
  /** Height of the close-up map view, in the game's own distance units. */
  mapSpan: number
  /** Whether the shapes of this game's maps can be downloaded for the 3D view. */
  has3D: boolean
  /** Console command that takes the game's own replay player to a tick. Null if there is none. */
  gotoCommand: ((tick: number) => string) | null
  /** Shown instead of the file picker while the game is planned. */
  note: string
  /** Null until the game's reader is connected. */
  files: GameFiles | null
}
