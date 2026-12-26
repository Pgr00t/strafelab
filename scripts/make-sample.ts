/** Builds a game's built-in sample from a CS2 demo or a Valorant replay: first rounds only, with player names and ids removed. */
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import * as wasm from '@counterstrat/demoparser/wasm'
import { packMatch } from '../src/core/pack'
import type { Match, Track } from '../src/core/types'
import { loadDemo, type DemoParser } from '../src/games/cs2/load'
import { loadReplay } from '../src/games/valorant/load'

const [path, rounds = '4'] = process.argv.slice(2)
if (!path) throw new Error('Usage: npm run sample -- <match.dem or match.vrf> [rounds]')
const valorant = path.endsWith('.vrf')
const readerFile = new URL('../src/games/valorant/reader.wasm', import.meta.url)
const full = valorant
  ? await loadReplay(await WebAssembly.compile(readFileSync(readerFile)), readFileSync(path))
  : loadDemo(wasm as unknown as DemoParser, readFileSync(path))
const keep = full.rounds.slice(0, Number(rounds))
const end = keep[keep.length - 1].end
const length = end - full.firstTick + 1
const within = <T extends { tick: number }>(a: T[]) => a.filter((e) => e.tick <= end)
const sample: Match = {
  ...full, length, rounds: keep, shots: within(full.shots), hits: within(full.hits), kills: within(full.kills),
  ...(full.effects && { effects: within(full.effects) }), ...(full.blinds && { blinds: within(full.blinds) }),
  players: full.players.map((p, i) => ({
    // Valorant players are already listed by agent instead of by name.
    ...p, id: String(i), name: valorant ? p.name : `Player ${i + 1}`,
    track: Object.fromEntries(Object.entries(p.track).map(([k, a]) => [k, a.slice(0, length)])) as unknown as Track,
  })),
}
const out = gzipSync(packMatch(sample), { level: 9 })
writeFileSync(valorant ? 'public/sample-valorant.bin' : 'public/sample.bin', out)
console.log(`${keep.length} rounds, ${sample.shots.length} shots, ${(out.length / 1e6).toFixed(2)} MB`)
