import { deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { unzip } from '../scripts/unzip'
import { readMesh } from '../src/core/mesh'
import { packMatch, unpackMatch } from '../src/core/pack'
import { Flag, type Match, type Track } from '../src/core/types'
import { findEffects } from '../src/games/cs2/load'
import { lastAlive, lookAlong, stanceAt, turn } from '../src/ui/scene'

function meshFile() {
  const file = new ArrayBuffer(16 + 9 * 4 + 3 * 4)
  new Uint8Array(file).set(new TextEncoder().encode('AWMH'))
  new Uint32Array(file, 4, 3).set([1, 3, 1])
  new Float32Array(file, 16, 9).set([0, 0, 0, 10, 0, 0, 0, 10, 5])
  new Uint32Array(file, 52, 3).set([0, 1, 2])
  return file
}

function match(pitch: boolean): Match {
  const track: Track = {
    x: new Int16Array([0, 10, 20, 20]), y: new Int16Array(4), z: new Int16Array(4), speed: new Uint16Array(4), topSpeed: new Uint16Array(4),
    yaw: new Int16Array([1790, -1790, -1790, -1790]), keys: new Uint8Array(4), flags: new Uint8Array([Flag.Alive, Flag.Alive, 0, 0]),
    ...(pitch && { pitch: new Int16Array([0, 100, 100, 100]) }),
  }
  const round = { number: 1, start: 100, end: 103, sides: [0] }
  return { game: 'cs2', map: 'de_test', tickRate: 64, firstTick: 100, length: 4, players: [{ id: '0', name: 'A', team: 0, track }], rounds: [round], shots: [], hits: [], kills: [] }
}

describe('3D maps', () => {
  it('reads a map shape', () => {
    const { positions, triangles } = readMesh(meshFile())
    expect([...positions.slice(6)]).toEqual([0, 10, 5])
    expect([...triangles]).toEqual([0, 1, 2])
  })
  it('refuses other and broken files', () => {
    expect(() => readMesh(new TextEncoder().encode('<!doctype html><html>').buffer as ArrayBuffer)).toThrow(/not a map/)
    expect(() => readMesh(meshFile().slice(0, 60))).toThrow(/cut short/)
  })
  it('unpacks a zip file', () => {
    const [name, data] = [Buffer.from('a.mesh'), deflateRawSync(Buffer.from('hello hello hello'))]
    const local = Buffer.alloc(30)
    local.writeUInt16LE(name.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50)
    entry.writeUInt16LE(8, 10)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt16LE(name.length, 28)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50)
    end.writeUInt16LE(1, 10)
    end.writeUInt32LE(local.length + name.length + data.length, 16)
    expect(unzip(Buffer.concat([local, name, data, entry, name, end])).get('a.mesh')!.toString()).toBe('hello hello hello')
  })
})

describe('3D view', () => {
  it('looks the way the game does: positive pitch is down', () => {
    const v = lookAlong(90, 0)
    expect(v.z).toBeCloseTo(-1)
    expect(lookAlong(0, 90).y).toBeCloseTo(1)
  })
  it('turns the short way round', () => {
    expect(turn(179, -179, 0.5)).toBeCloseTo(180)
    expect(turn(10, 350, 0.5)).toBeCloseTo(0)
  })
  it('moves smoothly between ticks', () => {
    const s = stanceAt(match(true), 0, 100.5)
    expect(s.feet.x).toBeCloseTo(5)
    expect(s.pitch).toBeCloseTo(5)
    expect(s.yaw).toBeCloseTo(180)
  })
  it('stays where a player fell', () => {
    const m = match(true)
    expect(lastAlive(m, 0, m.rounds[0], 103)).toBe(101)
  })
})

describe('what a match carries', () => {
  it('keeps up and down aim in a sample, and does without it', () => {
    const back = unpackMatch(packMatch(match(true)))
    expect([...back.players[0].track.pitch!]).toEqual([0, 100, 100, 100])
    expect([...back.players[0].track.flags]).toEqual([1, 1, 0, 0])
    expect(unpackMatch(packMatch(match(false))).players[0].track.pitch).toBeUndefined()
  })
  it('ends a smoke with its own end, even when its number is reused', () => {
    const e = (event_name: string, tick: number) => ({ event_name, tick, entityid: 7, x: 1.4, y: 2, z: 3 })
    const effects = findEffects([e('smokegrenade_detonate', 10), e('smokegrenade_expired', 900), e('smokegrenade_detonate', 2000), e('flashbang_detonate', 2100)])
    expect(effects.map((x) => [x.kind, x.tick, x.until])).toEqual([['smoke', 10, 900], ['smoke', 2000, 2000 + 22 * 64], ['flash', 2100, 2100]])
  })
})
