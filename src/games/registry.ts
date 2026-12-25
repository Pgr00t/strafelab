import type { GameModule } from '../core/types'

/** Every game the switcher knows about. A planned game shows up but can't be opened yet. */
export const games: GameModule[] = [
  {
    id: 'cs2',
    name: 'Counter-Strike 2',
    status: 'ready',
    // Above 34% of the weapon's top speed, movement starts to add inaccuracy.
    rules: { accurateBelow: 0.34 },
    sideNames: ['T', 'CT'],
    extension: '.dem',
    note: 'Reads match demo files.',
  },
  {
    id: 'valorant',
    name: 'Valorant',
    status: 'planned',
    rules: { accurateBelow: 0.25 },
    sideNames: ['Attack', 'Defense'],
    extension: '.vrf',
    note: 'Planned. The accuracy line still has to be measured on the current patch.',
  },
  {
    id: 'apex',
    name: 'Apex Legends',
    status: 'planned',
    rules: { accurateBelow: 1 },
    sideNames: ['Squad', 'Enemies'],
    extension: '',
    note: 'Planned. Apex has no replay file for normal matches, so it needs its own data source and metrics.',
  },
]

export const gameById = (id: string) => games.find((g) => g.id === id)!
