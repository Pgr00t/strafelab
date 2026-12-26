interface Gun {
  name: string
  /** Running speed with this gun out, in centimetres per second. */
  speed: number
  ignoresSpeed?: boolean
}

/** Keyed by the class name the replay uses, which often differs from the name in the game. */
const GUNS: Record<string, Gun> = {
  BasePistol_C: { name: 'Classic', speed: 573 },
  SawedOffShotgun_C: { name: 'Shorty', speed: 540, ignoresSpeed: true },
  AutomaticPistol_C: { name: 'Frenzy', speed: 573 },
  LugerPistol_C: { name: 'Ghost', speed: 573 },
  CompactPistol_C: { name: 'Bandit', speed: 573 },
  RevolverPistol_C: { name: 'Sheriff', speed: 540 },
  Vector_C: { name: 'Stinger', speed: 573 },
  SubMachineGun_MP5_C: { name: 'Spectre', speed: 573 },
  PumpShotgun_C: { name: 'Bucky', speed: 506, ignoresSpeed: true },
  AutomaticShotgun_C: { name: 'Judge', speed: 506, ignoresSpeed: true },
  AssaultRifle_Burst_C: { name: 'Bulldog', speed: 540 },
  DMR_C: { name: 'Guardian', speed: 540 },
  AssaultRifle_ACR_C: { name: 'Phantom', speed: 540 },
  AssaultRifle_AK_C: { name: 'Vandal', speed: 540 },
  LeverSniperRifle_C: { name: 'Marshal', speed: 540 },
  DS_Gun_C: { name: 'Outlaw', speed: 540 },
  BoltSniper_C: { name: 'Operator', speed: 513 },
  LightMachineGun_C: { name: 'Ares', speed: 513 },
  HeavyMachineGun_C: { name: 'Odin', speed: 513 },
  // No published speed was found for these three, so they borrow the closest gun's.
  BattleRifle_C: { name: 'Warden', speed: 540 },
  Gun_Deadeye_Q_Pistol_C: { name: 'Headhunter', speed: 540 },
  Gun_Deadeye_X_Giantslayer_Prototype_FireRatePrototype_C: { name: 'Tour de Force', speed: 513 },
}

/** With the knife, the spike or an ability out. */
const DEFAULT_SPEED = 675

const gun = (classPath: string): Gun | undefined => GUNS[classPath.slice(classPath.lastIndexOf('.') + 1)]

export const topSpeed = (classPath: string) => gun(classPath)?.speed ?? DEFAULT_SPEED
export const gunName = (classPath: string): string | null => gun(classPath)?.name ?? null
export const ignoresSpeed = (classPath: string) => gun(classPath)?.ignoresSpeed ?? false

/** Names what did the damage. Spike blasts and falls name no weapon, only the victim's own body. */
export function damageLabel(d: { class: string; causer: string }): string {
  if (d.class.includes('/Melee/')) return 'knife'
  if (!d.class && (!d.causer || /_PC_C$/.test(d.causer))) return 'spike or fall'
  return gunName(d.class) ?? 'ability'
}

const AGENTS: Record<string, string> = {
  AggroBot: 'Gekko', BountyHunter: 'Fade', Breach: 'Breach', Cable: 'Deadlock', Cashew: 'Tejo', Clay: 'Raze', Deadeye: 'Chamber',
  Grenadier: 'KAY/O', Guide: 'Skye', Gumshoe: 'Cypher', Hunter: 'Sova', Iris: 'Miks', Killjoy: 'Killjoy', Mage: 'Harbor',
  Nox: 'Vyse', Pandemic: 'Viper', Paprika: 'Hush', Phoenix: 'Phoenix', Pine: 'Veto', Rift: 'Astra', Sarge: 'Brimstone',
  Sequoia: 'Iso', Smonk: 'Clove', Sprinter: 'Neon', Stealth: 'Yoru', Terra: 'Waylay', Thorne: 'Sage', Vampire: 'Reyna',
  Wraith: 'Omen', Wushu: 'Jett',
}

/** The replay names agents by their working titles. A new agent shows its working title until it is added here. */
export function agentName(classPath: string): string {
  const title = /\/Characters\/([^/]+)\//.exec(classPath)?.[1] ?? 'Unknown'
  return AGENTS[title] ?? title
}

const MAPS: Record<string, string> = {
  Ascent: 'Ascent', Bonsai: 'Split', Canyon: 'Fracture', Duality: 'Bind', Foxtrot: 'Breeze', Infinity: 'Abyss',
  Jam: 'Lotus', Juliett: 'Sunset', Pitt: 'Pearl', Plummet: 'Summit', Port: 'Icebox', Rook: 'Corrode', Triad: 'Haven',
}

export function mapName(path: string): string {
  const title = path.slice(path.lastIndexOf('/') + 1)
  return MAPS[title] ?? title
}
