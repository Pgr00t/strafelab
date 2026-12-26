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
- **To see it in CS2 itself**, choose **Map**, open the same demo in the game and enter the `demo_gototick` command shown under the map.

### In 3D (Counter-Strike 2)

![A fight seen through a player's eyes in 3D](docs/3d.png)

CS2 matches open in 3D, in step with the graph. Choose **Map** for the view from above.

- **Player's eyes** shows what a player was looking at. **Watch** switches to anyone in the round, so you can also see a fight from the enemy's side. The crosshair is blue when a shot would be accurate and red when the player is too fast.
- **Behind** follows a player from over the shoulder.
- **Free camera** goes anywhere. Drag to look, fly with W, A, S, D, Q and E.
- **See through walls** shows where everyone was at that moment.

The map is the solid shape the game uses for collisions, simplified to about 8 game units (15 cm). It has no textures, and glass is left out. Players are plain figures, not the game's models. Bullets follow the direction the game recorded, without the random spread of each shot. Smokes and fires are drawn at their recorded place and time, but with a fixed round shape. Weapons, grenades in flight and the bomb are not drawn.

`npm run dev` downloads the shapes of 22 maps (47 MB) the first time. They come from the current version of the game, so an old demo can differ where Valve has changed the map. On the sample match, 90% of the positions checked are within 13 units of the 3D floor, most of them within 3. Only Mirage has been checked this way. Workshop maps have no 3D version.

**With the game's own textures:** on a Windows PC with CS2, export a map from your copy of the game, then add the zip it makes. Do this once per map.

```sh
powershell -ExecutionPolicy Bypass -File scripts/export-textures.ps1 -Map de_mirage
npm run textures -- path/to/de_mirage.zip
```

The export only reads the game's files. It downloads [Source 2 Viewer](https://s2v.app), checks it, and keeps everything in the `strafelab-textures` folder in your user folder. The game's baked lighting isn't part of the export. The textures belong to Valve, so don't share them or add them to this repo.

Valorant has no 3D view, because nobody publishes the shapes of its maps.

**With your own video:** choose **Add your video of this match**, or drop the video on the page. Line it up once by picking the same kill in both, and from then on the video, map and graph move together. The video stays on your computer, and the browser remembers how it was lined up. It shows whoever recorded it, whichever player is picked in Strafelab. MP4 and WebM work best.

The map images belong to Valve and Riot Games, so they are not in this repo. `npm run dev` downloads them the first time. After a game update, run `npm run maps` to get the newest ones. A map without an official overhead image, such as most workshop maps, shows positions only. The overhead map does not show smokes, grenades or the bomb yet.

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

- Checked on nine full matches from patch 13.11, with 13 to 28 rounds each. Kills and deaths matched the game's own scoreboard in 178 of 180 numbers. Damage has not been compared with the scoreboard.
- Replays store 128 samples per second. In those matches, shots started a typical 0.4 cm from where the shooter was recorded standing.
- Replays also store where each bullet went. For opening bullets from the Vandal, Phantom, Ghost and Sheriff, 3,910 of 4,056 agreed with Strafelab's verdict: accurate shots landed within 0.4° of the aim, and shots over the line did not.
- Replays store the direction a player asked to move in, not the keys. W, A, S and D are worked out from that and the view direction.
- The 27.5% line is the "deadzone" [Riot set in patch 3.0](https://playvalorant.com/en-sg/news/game-updates/valorant-patch-notes-3-0/). Weapon speeds come from community tables. No figure was found for the Warden, Headhunter and Tour de Force, so they use the closest gun's speed.
- Counter-strafing is not scored. In those matches, letting go of the key brought a running player under the line in about 102 ms (CS2: about 200 ms), and tapping the opposite key in about 94 ms.
- Speed while aiming down sights is measured against the normal running speed.
- A duel in Iso's ultimate takes place off the map, so those players are shown where they were taken from.
- Neon's ultimate is left out of the shot numbers, because it stays accurate while running.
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
- The shapes of CS2's maps are downloaded from [awpy-data](https://github.com/pnxenopoulos/awpy-data), which extracts them from the game. They are the property of Valve.
- 3D drawing by [three.js](https://threejs.org) and [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh), both MIT licensed. Map export by [Source 2 Viewer](https://github.com/ValveResourceFormat/ValveResourceFormat), MIT licensed, and [glTF Transform](https://gltf-transform.dev), MIT licensed.
- Valorant map images are downloaded from [Valorant-API](https://valorant-api.com). Strafelab was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.
- The speed graph idea comes from [COPE](https://cope.run/) by HOUNGOUNGAGNE. Strafelab shares no code with it.

Strafelab is not affiliated with Valve, Riot Games or Electronic Arts. [MIT licensed](LICENSE).
