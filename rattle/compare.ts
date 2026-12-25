// Compares the Rattle program with the app's own analysis on a CS2 demo:
//   npx tsx rattle/compare.ts PROGRAM match.dem
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { judgeShots } from '../src/core/analysis'
import { loadDemo, type DemoParser } from '../src/games/cs2/load'

const [program, demo] = process.argv.slice(2)
if (!program || !demo) throw new Error('usage: npx tsx rattle/compare.ts PROGRAM match.dem')

const wasm = await import('@counterstrat/demoparser/wasm')
const match = loadDemo(wasm as unknown as DemoParser, readFileSync(demo))
if (match.tickRate !== 64) throw new Error(`the Rattle program expects 64 ticks a second, not ${match.tickRate}`)
const judged = judgeShots(match, { accurateBelow: 0.34 })

let same = 0
let total = 0
match.players.forEach(({ track }, player) => {
  const shots = judged.filter((s) => s.player === player)
  const ticks = track.speed.length
  const input = Buffer.alloc(8 + ticks * 6 + shots.length * 4)
  input.writeUInt32LE(ticks, 0)
  input.writeUInt32LE(shots.length, 4)
  for (let i = 0; i < ticks; i++) {
    const at = 8 + i * 6
    input.writeUInt16LE(track.speed[i], at)
    input.writeUInt16LE(track.topSpeed[i], at + 2)
    input[at + 4] = track.keys[i]
    input[at + 5] = track.flags[i]
  }
  shots.forEach((s, i) => input.writeUInt32LE(s.tick - match.firstTick, 8 + ticks * 6 + i * 4))

  const run = spawnSync(program, { input, maxBuffer: 1 << 26 })
  if (run.status !== 0) throw new Error(`player ${player}: the program ended with ${run.status ?? run.signal ?? run.error}`)
  const lines = run.stdout.toString().split('\n').slice(0, -1)
  if (lines.length !== shots.length) throw new Error(`player ${player}: ${lines.length} lines for ${shots.length} shots`)
  shots.forEach((s, i) => {
    const ticksToShot = s.stopToShotMs === null ? '-' : Math.round((s.stopToShotMs * match.tickRate) / 1000)
    const swap = s.counterStrafed === null ? '-' : s.counterStrafed ? 'yes' : 'no'
    const expected = `${s.verdict} ${s.first ? 'first' : 'later'} ${ticksToShot} ${swap}`
    total++
    if (lines[i] === expected) same++
    else console.log(`player ${player}, tick ${s.tick}: app "${expected}", Rattle "${lines[i]}"`)
  })
})
console.log(`${same} of ${total} shots agree, ${match.players.length} players`)
if (same !== total || !total) process.exitCode = 1
