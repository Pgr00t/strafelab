import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { analyse } from '../src/core/analysis'
import { Flag, type Match } from '../src/core/types'
import { findRounds, loadDemo, type DemoParser } from '../src/games/cs2/load'
import { topSpeed } from '../src/games/cs2/weapons'

const none = {} as DemoParser

describe('CS2 files', () => {
  it('explains files it cannot read', () => {
    expect(() => loadDemo(none, new TextEncoder().encode('HL2DEMO\0'))).toThrow(/CS:GO/)
    expect(() => loadDemo(none, new Uint8Array([0x1f, 0x8b, 8]))).toThrow(/unpack/)
  })
  it('keeps the real match when a server restarts the score', () => {
    const e = (event_name: string, tick: number, n: number, is_warmup_period = false) => ({ event_name, tick, total_rounds_played: n, is_warmup_period })
    const rounds = findRounds([
      e('round_freeze_end', 1, 0, true), e('round_end', 5, 0, true),
      e('round_freeze_end', 10, 0), e('round_end', 20, 0),
      e('round_freeze_end', 30, 1), e('round_end', 40, 1),
      e('round_freeze_end', 50, 0), e('round_end', 60, 0),
      e('round_end', 70, 1),
    ])
    expect(rounds).toEqual([{ number: 1, start: 50, end: 60 }])
  })
  it('knows scoped speeds', () => {
    expect(topSpeed('AWP', false)).toBe(200)
    expect(topSpeed('AWP', true)).toBe(100)
    expect(topSpeed('Karambit', false)).toBe(250)
  })
})

const demo = process.env.DEMO
describe.skipIf(!demo || !existsSync(demo))('a real demo (set DEMO=path)', () => {
  it('agrees with the inaccuracy the game recorded', async () => {
    const wasm = await import('@counterstrat/demoparser/wasm')
    const match: Match = loadDemo(wasm as unknown as DemoParser, readFileSync(demo!))
    const { shots, stats } = analyse(match, { accurateBelow: 0.34, oppositeKeyMatters: true })

    // First bullets fired standing up on the ground: extra inaccuracy mostly comes from movement.
    // Snipers are left out because being unscoped costs them far more than moving does.
    const snipers = ['AWP', 'SSG 08', 'G3SG1', 'SCAR-20']
    const candidates = shots.filter((s) => {
      const raw = match.shots[s.index]
      const flags = match.players[s.player].track.flags[s.tick - match.firstTick]
      return !s.ignoreSpeed && !snipers.includes(s.weapon) && raw.recoil !== null && raw.recoil < 0.05 && !(flags & (Flag.Air | Flag.Crouched | Flag.Scoped))
    })
    const best = new Map<string, number>()
    // A weapon needs at least one shot fired standing still to give a baseline.
    for (const s of candidates) if (s.ratio < 0.1) best.set(s.weapon, Math.min(best.get(s.weapon) ?? Infinity, match.shots[s.index].recordedInaccuracy!))
    const clean = candidates.filter((s) => best.has(s.weapon))
    const wrong = clean.filter((s) => (match.shots[s.index].recordedInaccuracy! > best.get(s.weapon)! * 1.3) !== (s.verdict === 'moving'))
    console.log(`${clean.length - wrong.length} of ${clean.length} clean first bullets agree`)
    console.log(wrong.map((s) => `${s.weapon} speed ${(s.ratio * 100).toFixed(0)}% recorded ${match.shots[s.index].recordedInaccuracy!.toFixed(1)} best ${best.get(s.weapon)!.toFixed(1)}`).join('\n'))
    expect(clean.length).toBeGreaterThan(50)
    expect(wrong.length / clean.length).toBeLessThan(0.1)
    for (const s of stats) expect(s.damagePerRound).toBeLessThan(200)
    console.log(stats.map((s) => s.damagePerRound.toFixed(0)).join(' '))
  }, 60_000)
})
