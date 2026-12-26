import type { Match, Track } from './types'

/** Saves a match as JSON plus one block of binary, used for the built-in sample. */
const FIELDS: [keyof Track, any][] = [
  ['x', Int16Array], ['y', Int16Array], ['z', Int16Array], ['speed', Uint16Array], ['topSpeed', Uint16Array],
  ['yaw', Int16Array], ['keys', Uint8Array], ['flags', Uint8Array],
]
const PITCH: [keyof Track, any] = ['pitch', Int16Array]

export function packMatch(match: Match): Uint8Array {
  const hasPitch = match.players.every((p) => p.track.pitch)
  const fields = hasPitch ? [...FIELDS, PITCH] : FIELDS
  const head = new TextEncoder().encode(JSON.stringify({ ...match, hasPitch, players: match.players.map(({ track: _, ...p }) => p) }))
  const parts: Uint8Array[] = [new Uint8Array(new Uint32Array([head.length]).buffer), head]
  for (const p of match.players) for (const [f] of fields) {
    const column = p.track[f]!
    parts.push(new Uint8Array(column.buffer, column.byteOffset, column.byteLength))
  }
  const out = new Uint8Array(parts.reduce((n, a) => n + a.length, 0))
  let at = 0
  for (const a of parts) {
    out.set(a, at)
    at += a.length
  }
  return out
}

export function unpackMatch(bytes: Uint8Array): Match {
  const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true)
  const { hasPitch, ...match } = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + size)))
  const fields = hasPitch ? [...FIELDS, PITCH] : FIELDS
  let at = 4 + size
  for (const p of match.players) {
    p.track = {}
    for (const [f, A] of fields) {
      const len = match.length * A.BYTES_PER_ELEMENT
      p.track[f] = new A(bytes.slice(at, at + len).buffer)
      at += len
    }
  }
  return match
}
