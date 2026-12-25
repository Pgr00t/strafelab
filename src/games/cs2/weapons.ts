/** Top running speed per weapon, in units per second: [normal, scoped]. */
const SPEEDS: Record<string, [number, number?]> = {
  'Glock-18': [240], 'USP-S': [240], P2000: [240], 'Dual Berettas': [240], P250: [240], 'Tec-9': [240],
  'Five-SeveN': [240], 'CZ75-Auto': [240], 'Desert Eagle': [230], 'R8 Revolver': [220],
  Nova: [220], XM1014: [215], 'MAG-7': [225], 'Sawed-Off': [210],
  'MAC-10': [240], MP9: [240], MP7: [220], 'MP5-SD': [235], 'UMP-45': [230], P90: [230], 'PP-Bizon': [240],
  'Galil AR': [215], FAMAS: [220], 'AK-47': [215], M4A4: [225], 'M4A1-S': [225], 'SG 553': [210, 150], AUG: [220, 150],
  'SSG 08': [230, 230], AWP: [200, 100], G3SG1: [215, 120], 'SCAR-20': [215, 120],
  M249: [195], Negev: [150], 'Zeus x27': [220],
  Flashbang: [245], 'Smoke Grenade': [245], 'High Explosive Grenade': [245], Molotov: [245],
  'Incendiary Grenade': [245], 'Decoy Grenade': [245],
}

/** Knives and the bomb leave the player at full speed. */
const DEFAULT_SPEED = 250

export function topSpeed(weapon: string | null, scoped: boolean): number {
  const s = weapon ? SPEEDS[weapon] : undefined
  if (!s) return DEFAULT_SPEED
  return scoped && s[1] ? s[1] : s[0]
}

const GUNS: Record<string, string> = {
  glock: 'Glock-18', usp_silencer: 'USP-S', usp_silencer_off: 'USP-S', hkp2000: 'P2000', elite: 'Dual Berettas', p250: 'P250',
  tec9: 'Tec-9', fiveseven: 'Five-SeveN', cz75a: 'CZ75-Auto', deagle: 'Desert Eagle', revolver: 'R8 Revolver',
  nova: 'Nova', xm1014: 'XM1014', mag7: 'MAG-7', sawedoff: 'Sawed-Off', mac10: 'MAC-10', mp9: 'MP9', mp7: 'MP7',
  mp5sd: 'MP5-SD', ump45: 'UMP-45', p90: 'P90', bizon: 'PP-Bizon', galilar: 'Galil AR', famas: 'FAMAS', ak47: 'AK-47',
  m4a1: 'M4A4', m4a1_silencer: 'M4A1-S', m4a1_silencer_off: 'M4A1-S', sg556: 'SG 553', aug: 'AUG', ssg08: 'SSG 08',
  awp: 'AWP', g3sg1: 'G3SG1', scar20: 'SCAR-20', m249: 'M249', negev: 'Negev', taser: 'Zeus x27',
}

const SPEED_MATTERS_LITTLE = new Set(['nova', 'xm1014', 'mag7', 'sawedoff', 'taser'])

const short = (raw: string) => raw.replace(/^weapon_/, '')

/** Display name of a gun, or null for knives, grenades and the bomb. */
export const gunName = (raw: string): string | null => GUNS[short(raw)] ?? null
export const ignoresSpeed = (raw: string) => SPEED_MATTERS_LITTLE.has(short(raw))

export function weaponLabel(raw: string): string {
  const s = short(raw)
  if (GUNS[s]) return GUNS[s]
  if (s.startsWith('knife') || s.includes('bayonet')) return 'knife'
  return ({ hegrenade: 'HE grenade', inferno: 'fire', molotov: 'fire', incgrenade: 'fire', planted_c4: 'bomb', world: 'fall damage' } as Record<string, string>)[s] ?? s
}
