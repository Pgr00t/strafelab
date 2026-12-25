/** Builds public/sample.bin from a demo: first rounds only, with player names and ids removed. */
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import * as wasm from '@counterstrat/demoparser/wasm'
import { packMatch } from '../src/core/pack'
import type { Match, Track } from '../src/core/types'
import { loadDemo, type DemoParser } from '../src/games/cs2/load'

const [path, rounds = '4'] = process.argv.slice(2)
if (!path) throw new Error('Usage: npm run sample -- <demo.dem> [rounds]')
const full = loadDemo(wasm as unknown as DemoParser, readFileSync(path))
const keep = full.rounds.slice(0, Number(rounds))
const end = keep[keep.length - 1].end
const length = end - full.firstTick + 1
const within = <T extends { tick: number }>(a: T[]) => a.filter((e) => e.tick <= end)
const sample: Match = {
  ...full, length, rounds: keep, shots: within(full.shots), hits: within(full.hits), kills: within(full.kills),
  players: full.players.map((p, i) => ({
    ...p, id: String(i), name: `Player ${i + 1}`,
    track: Object.fromEntries(Object.entries(p.track).map(([k, a]) => [k, a.slice(0, length)])) as unknown as Track,
  })),
}
const out = gzipSync(packMatch(sample), { level: 9 })
writeFileSync('public/sample.bin', out)
console.log(`${keep.length} rounds, ${sample.shots.length} shots, ${(out.length / 1e6).toFixed(2)} MB`)
