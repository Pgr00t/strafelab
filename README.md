# Strafelab

Strafelab reads a finished Counter-Strike 2 match and shows how fast you were moving at every bullet, which keys you pressed, and how long you waited after stopping.

![A fight in Strafelab, with speed, shots and keys on one timeline](docs/screenshot.png)

It runs in your browser. The demo file stays on your computer. Strafelab only reads that file and never touches the running game.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm run dev
```

Open the address it prints, then drop in a `.dem` file or try the sample match.

To find your demos in CS2, open Watch, then Your Matches, and download a match. The file is saved in `csgo/replays`. Unpack `.gz`, `.bz2` or `.zst` files first. CS:GO demos can't be read.

## What the numbers mean

| Number | Meaning |
| --- | --- |
| Accurate shot | Speed was at or below 34% of the weapon's top speed, with both feet on the ground |
| Opening bullet | First bullet after at least 0.4 seconds without firing |
| Stop to shot | Time from dropping below the 34% line to firing |
| Counter-strafed | The opposite movement key was pressed to stop |
| Key presses in fights | Movement and crouch presses per minute, from one second before the first shot to the last |

Shotguns and the Zeus are left out of the accuracy numbers, because speed matters little for them.

### How far to trust it

- Demos store 64 samples per second, so times are accurate to about 16 ms.
- CS2 also writes its own inaccuracy value for each bullet. On one matchmaking demo, 170 of 177 clean opening bullets agreed with Strafelab's verdict. Snipers, crouched shots and airborne shots were not part of that check.
- An accurate shot can still miss. Recoil, a recent landing or an unscoped sniper add error that the 34% line does not cover.
- The advice compares you with the other players in the same match, not with professionals.

## Adding a game

`src/core` knows nothing about Counter-Strike. A game needs two things:

1. An entry in `src/games/registry.ts` with its name and accuracy rule.
2. A loader that turns its files into the `Match` type in `src/core/types.ts`. `src/games/cs2` is the example to follow.

Only the CS2 loader is connected today. Valorant and Apex Legends appear in the game switcher as planned. Apex will also need metrics of its own.

## Tests

```sh
npm test                                   # quick checks
DEMO=path/to/match.dem npm test            # also checks a real demo
npm run sample -- path/to/match.dem 5      # rebuilds the sample, with names removed
```

## Credits

- Demo reading by [demoparser](https://github.com/LaihoE/demoparser), through the [@counterstrat/demoparser](https://github.com/counterstrat/demoparser) build. Both are MIT licensed. The sample match comes from demoparser's test file, with names and ids removed.
- The speed graph idea comes from [COPE](https://cope.run/) by HOUNGOUNGAGNE. Strafelab shares no code with it.

Strafelab is not affiliated with Valve, Riot Games or Electronic Arts. [MIT licensed](LICENSE).
