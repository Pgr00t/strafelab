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
    note: '',
    files: {
      extension: '.dem',
      prompt: 'Choose a CS2 demo, or drop one here',
      helpTitle: 'Where do I find my demos?',
      help: "In CS2, open Watch, then Your Matches, and download a match. The file is saved in the game's csgo/replays folder. Demos from FACEIT and other sites are often compressed, so unpack them first.",
      sample: './sample.bin',
      createWorker: () => new Worker(new URL('./cs2/worker.ts', import.meta.url), { type: 'module' }),
    },
  },
  {
    id: 'valorant',
    name: 'Valorant',
    status: 'planned',
    rules: { accurateBelow: 0.25 },
    sideNames: ['Attack', 'Defense'],
    note: 'Planned. The accuracy line still has to be measured on the current patch.',
    files: null,
  },
  {
    id: 'apex',
    name: 'Apex Legends',
    status: 'planned',
    rules: { accurateBelow: 1 },
    sideNames: ['Squad', 'Enemies'],
    note: 'Planned. Apex has no replay file for normal matches, so it needs its own data source and metrics.',
    files: null,
  },
]

export const gameById = (id: string) => games.find((g) => g.id === id)!
