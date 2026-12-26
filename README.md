# Strafelab

Strafelab reads a finished Counter-Strike 2 or Valorant match and shows how fast you were moving at every bullet, which keys you pressed, and how long you waited after stopping.

![A fight in Strafelab, with the match on the map next to speed, shots and keys](docs/screenshot.png)

It runs in your browser. The match file stays on your computer. Strafelab only reads that file and never touches the running game.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm run dev
```

Open the address it prints, pick your game, then drop in a match file or try the sample.

**Counter-Strike 2:** open Watch, then Your Matches, and download a match. The file is saved in `csgo/replays`. Unpack `.gz`, `.bz2` or `.zst` files first. CS:GO demos can't be read.

**Valorant:** open Career, then Match History, and download a match's replay. On Windows the `.vrf` file is saved in `%LOCALAPPDATA%\VALORANT\Saved\Demos`. Players are listed by agent, not by name.

## Match playback

The match plays back on the game's own overhead map, next to the speed graph. Both always show the same moment.

- **Pick a fight** to land on its first shot, then step through with **Previous shot** and **Next shot**, or one tick at a time with the arrow keys.
- **Whole round** plays everything from start to finish. Drag along the round bar to go to any moment.
- **Lines** are bullets. A solid line ends at the player it hit. A dashed line shows where the shooter was looking. Crosses mark deaths.
- **To see it in 3D in CS2**, open the same demo in the game and enter the `demo_gototick` command shown under the map. A demo stores positions, not video, so Strafelab can't show the first-person view itself.

**With your own video:** choose **Add your video of this match**, or drop the video on the page. Line it up once by picking the same kill in both, and from then on the video, map and graph move together. The video stays on your computer, and the browser remembers how it was lined up. It shows whoever recorded it, whichever player is picked in Strafelab. MP4 and WebM work best.

The map images belong to Valve and Riot Games, so they are not in this repo. `npm run dev` downloads them the first time. After a game update, run `npm run maps` to get the newest ones. A map without an official overhead image, such as most workshop maps, shows positions only. Smokes, grenades and the bomb are not drawn yet.

## Watch in CS2 with the graph on top

On Windows, Strafelab can draw the speed graph over CS2 while the game plays your demo.

**Status:** early. It has run once with CS2 itself, following a real demo in Fullscreen Windowed at 2560x1440. The F9 jump and the exact timing have not been checked separately yet.

1. Build it with `./scripts/package-windows.sh` (needs bash and Node), then unpack `release/Strafelab-windows.zip` on the Windows PC.
2. In CS2's video settings, choose **Fullscreen Windowed**, then close the game.
3. Drop your `.dem` file on `Strafelab.exe`, and choose **Watch in CS2 with the graph on top**.

The panel shows the player you are watching: speed, keys, shots, and how early or late the last shot was. In CS2, **F9** goes to the moment picked in Strafelab. **Ctrl+Alt+G** hides the panel, and **Ctrl+Alt+Left/Right** shifts it by 25 ms if it is slightly off.

How it works, and what it means for VAC:

- The panel is a separate window above the game. Nothing is loaded into CS2, its program files stay as they are, and its memory is not read.
- CS2 reports player positions through Game State Integration, Valve's own feed for broadcast overlays. Strafelab compares them with the demo to find the exact moment.
- CS2 starts normally through Steam. Strafelab adds three text files to `game/csgo/cfg` and removes them when it closes. The F9 key stays set in CS2 until you change it.
- Valve has not reviewed or approved this program. It only follows a demo you opened in it, and shows nothing during a live match.

## Practice

Choose **Practice** at the top to train the rhythm: strafe, let your speed dip under the line, shoot, and move again.

![The practice drill, with keys, crosshair and a live speed graph](docs/practice.png)

- **Watch** the demonstration first. It plays the keys and clicks in slow motion.
- **Try it yourself** with A, D and the mouse button (or Space) for 30 seconds of game time. The crosshair closes and turns blue when a shot would be accurate, and every shot is marked on time, early or late.
- **Look back** over the drill afterwards, with one tip on what to change. A clean stop is a quick stop with a shot in it.

The drill is a simulation, so use it to learn the timing and then confirm it in a replay. It leaves out aim, recoil and screen or network delay.

- **CS2** uses the game's movement settings (friction 5.2, acceleration 5.5, stop speed 80) and an AK-47. From full speed it takes about 200 ms to get under the line by letting go and about 75 ms with the opposite key, close to the sample match.
- **Valorant** has no published formula. The drill is fitted to five stops and five starts in the sample recording, made with a pistol or knife, and applies them to the Vandal.

## What the numbers mean

| Number | Meaning |
| --- | --- |
| Accurate shot | Speed was at or below the game's accuracy line, with both feet on the ground. The line is 34% of the weapon's top speed in CS2 and 27.5% in Valorant |
| Opening bullet | First bullet after at least 0.4 seconds without firing |
| Stop to shot | Time from dropping below the accuracy line to firing |
| Counter-strafed | The opposite movement key was pressed to stop |
| Quick stop | A slowdown under the accuracy line for up to one second, with movement before and after it. The graph shades each one and shows its length in milliseconds |
| Quick stops with a shot | Share of quick stops around a fight's shots that had a bullet in them |
| Slow per quick stop | Median time under the line, for quick stops with a shot |
| Key presses in fights | Movement and crouch presses per minute, from one second before the first shot to the last |

Shotguns and the Zeus are left out of the accuracy numbers, because speed matters little for them.

### How far to trust it

**Counter-Strike 2**

- Demos store 64 samples per second, so times are accurate to about 16 ms.
- CS2 also writes its own inaccuracy value for each bullet. On one matchmaking demo, 170 of 177 clean opening bullets agreed with Strafelab's verdict. Snipers, crouched shots and airborne shots were not part of that check.
- An accurate shot can still miss. Recoil, a recent landing or an unscoped sniper add error that the 34% line does not cover.

**Valorant**

- This is an early version. It has only been tried on seven short practice recordings with one player each, from patches 12.08 to 13.01. Kills, enemy damage and full ten-player matches have not been checked against a real file yet.
- Replays store 128 samples per second. In those recordings, all 15 shots taken during rounds started within 1 cm of where the shooter was recorded standing, but only one of them was fired while moving.
- Replays store the direction a player asked to move in, not the keys. W, A, S and D are worked out from that and the view direction.
- The 27.5% line is the "deadzone" [Riot set in patch 3.0](https://playvalorant.com/en-sg/news/game-updates/valorant-patch-notes-3-0/). Weapon speeds come from community tables. No figure was found for the Warden, Headhunter and Tour de Force, so they use the closest gun's speed.
- Counter-strafing is not scored. In the recordings, letting go of the key brought a running player under the line in about 95 ms (CS2: about 200 ms). The few opposite-key stops were only about 10 ms faster.
- No recording contains a quick stop, so that part has only been checked on CS2 and made-up movement.
- Speed while aiming down sights is measured against the normal running speed.
- A player revived in the same round may stay marked as dead on the map.
- Replays are read with [vrfkit](https://github.com/yakisoba0728/vrfkit), a community project that Riot has not approved. A new patch can stop it working until it is updated.

**Both games**

- The advice compares you with the other players in the same match, not with professionals.

## Adding a game

`src/core` knows nothing about Counter-Strike. A game needs two things:

1. An entry in `src/games/registry.ts` with its name and accuracy rule.
2. A loader that turns its files into the `Match` type in `src/core/types.ts`. `src/games/cs2` is the example to follow.

For the practice drill, add the game's movement to its `drill` entry in the registry, or leave it `null`.

The CS2 and Valorant loaders are connected. Apex Legends appears in the game switcher as planned, and will also need metrics of its own.

The Valorant reader is written in Rust and compiled to WebAssembly. The compiled file is in the repo, so you only need Rust to change it: edit `readers/valorant`, then run `readers/valorant/build.sh`.

## Tests

```sh
npm test                                   # quick checks
DEMO=path/to/match.dem npm test            # also checks a real CS2 demo
REPLAY=path/to/match.vrf npm test          # also checks a real Valorant replay
npm run sample -- path/to/match.dem 5      # rebuilds a sample, with names removed
```

## Credits

- Demo reading by [demoparser](https://github.com/LaihoE/demoparser), through the [@counterstrat/demoparser](https://github.com/counterstrat/demoparser) build. Both are MIT licensed. The sample match comes from demoparser's test file, with names and ids removed.
- Valorant replay reading by [vrfkit](https://github.com/yakisoba0728/vrfkit), Apache 2.0, with a [small change](readers/valorant/vrfkit-browser.patch) so it runs in a browser. Its notices are in [public/valorant-reader-licenses.txt](public/valorant-reader-licenses.txt). The practice recording comes from the test files of [ValorantReplayParser](https://github.com/michel-giehl/ValorantReplayParser), MIT licensed, with account ids removed.
- CS2 map images and their positions are downloaded from [cs2-map-icons](https://github.com/MurkyYT/cs2-map-icons), which extracts them from the game. They are the property of Valve.
- Valorant map images are downloaded from [Valorant-API](https://valorant-api.com). Strafelab was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.
- The speed graph idea comes from [COPE](https://cope.run/) by HOUNGOUNGAGNE. Strafelab shares no code with it.

Strafelab is not affiliated with Valve, Riot Games or Electronic Arts. [MIT licensed](LICENSE).
