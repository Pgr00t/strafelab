# Shot analysis in Rattle

The part of Strafelab that judges shots, written in [Rattle](https://github.com/anthropics/rattle): whether each shot was accurate, how long the player waited after stopping, and whether they stopped with the opposite key. It follows `judgeShots` in [`src/core/analysis.ts`](../src/core/analysis.ts).

It is an experiment. The app doesn't use it, since Rattle only makes programs for x86-64 Linux and can't target a browser.

**Nothing here is proved.** It was compiled with Rattle's starter compiler, which checks no contracts or borrows, so `src/main.rt` has no contracts yet. Proving it needs the full compiler, which Rattle's docs say takes a machine with 32 GB of memory several hours to build.

## Compile

Rattle has no ready-made compiler, so build AnTT from a clone of its repository first. Then, from this folder:

```sh
RATTLE=/path/to/rattle   # the clone of github.com/anthropics/rattle
cat > /tmp/crates <<END
core $RATTLE/rattle/library/core/src/lib.rt
std $PWD/small-std/src/lib.rt
app $PWD/src/main.rt std
END
ANTT=$RATTLE/antt/target/release/antt JOBS=3 WORK=/tmp/shots-work \
  $RATTLE/rattle/reference/stage0/stage0.sh --unproved /tmp/crates /tmp/shots
```

`small-std` stands in for Rattle's own `std`, which takes 17 GB of memory to compile this way. It has only the two calls that the program needs, to read its input and write its output.

On 4 cores, building AnTT took 6 minutes and compiling this about 15.

## Compare with the app

From the repository's root, after `npm install`:

```sh
npx tsx rattle/compare.ts /tmp/shots match.dem
```

It runs both on every player's shots in the demo, and prints any that differ. On the one real match tried so far, all 1,162 shots agree.
