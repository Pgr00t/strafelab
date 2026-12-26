import type { GameModule } from '../core/types'

/** Every game the switcher knows about. A planned game shows up but can't be opened yet. */
export const games: GameModule[] = [
  {
    id: 'cs2',
    name: 'Counter-Strike 2',
    status: 'ready',
    // Above 34% of the weapon's top speed, movement starts to add inaccuracy.
    rules: { accurateBelow: 0.34, oppositeKeyMatters: true },
    // Source's movement formula: sv_friction 5.2, sv_accelerate 5.5, sv_stopspeed 80, for an AK-47 at 215 units per second.
    drill: {
      weapon: 'AK-47', topSpeed: 215,
      movement: { push: 5.5, drag: 5.2, minDragSpeed: 80 / 215, brake: 0, turn: 0 },
      basis: "It uses Counter-Strike's published movement settings with an AK-47, checked against the sample match.",
    },
    sideNames: ['T', 'CT'],
    mapSpan: 1700,
    has3D: true,
    gotoCommand: (tick) => `demo_gototick ${tick}`,
    note: '',
    files: {
      extension: '.dem',
      prompt: 'Choose a CS2 demo, or drop one here',
      helpTitle: 'Where do I find my demos?',
      help: "In CS2, open Watch, then Your Matches, and download a match. The file is saved in the game's csgo/replays folder. Demos from FACEIT and other sites are often compressed, so unpack them first.",
      sample: { url: './sample.bin', label: 'Try a sample match' },
      createWorker: () => new Worker(new URL('./cs2/worker.ts', import.meta.url), { type: 'module' }),
    },
  },
  {
    id: 'valorant',
    name: 'Valorant',
    status: 'ready',
    // Riot set this "deadzone" to 27.5% of the weapon's running speed in patch 3.0.
    // Letting go stops a runner in about 95 ms, and the opposite key saves only about 10 ms of that.
    rules: { accurateBelow: 0.275, oppositeKeyMatters: false },
    // Fitted to five clean stops and five clean starts in the sample recording.
    drill: {
      weapon: 'Vandal', topSpeed: 540,
      movement: { push: 4.4, drag: 3.4, minDragSpeed: 0, brake: 5.6, turn: 3.4 },
      basis: 'Riot does not publish its movement formula, so this copies the few stops and starts in a short recording.',
    },
    sideNames: ['Attack', 'Defense'],
    mapSpan: 3200,
    // Nobody publishes the shapes of Valorant's maps, and guessed heights would mislead.
    has3D: false,
    gotoCommand: null,
    note: '',
    files: {
      extension: '.vrf',
      prompt: 'Choose a Valorant replay, or drop one here',
      helpTitle: 'Where do I find my replays?',
      help: 'In Valorant, open Career, then Match History, pick a match and download its replay. On Windows the file is saved in %LOCALAPPDATA%\\VALORANT\\Saved\\Demos. Players are listed by agent, so pick the one you played.',
      sample: { url: './sample-valorant.bin', label: 'Try a short practice recording' },
      createWorker: () => new Worker(new URL('./valorant/worker.ts', import.meta.url), { type: 'module' }),
    },
  },
  {
    id: 'apex',
    name: 'Apex Legends',
    status: 'planned',
    rules: { accurateBelow: 1, oppositeKeyMatters: false },
    drill: null,
    sideNames: ['Squad', 'Enemies'],
    mapSpan: 1700,
    has3D: false,
    gotoCommand: null,
    note: 'Planned. Apex has no replay file for normal matches, so it needs its own data source and metrics.',
    files: null,
  },
]

export const gameById = (id: string) => games.find((g) => g.id === id)!
