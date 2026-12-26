/** What readers/valorant returns. Every tick is 1/128 of a second from the start of the file. */
export interface Replay {
  branch: string
  map: string
  ticksPerSecond: number
  samples: number
  players: { id: number; team: 0 | 1 | null; bodies: { tick: number; id: number; class: string }[] }[]
  /** 2 reset, 3 buy phase, 4 fighting starts, 5 round decided, 6 side switch. */
  phases: { tick: number; phase: number }[]
  results: { tick: number; round: number; winner: string | null; winnerRole: string | null }[]
  held: { tick: number; body: number; class: string }[]
  shots: { tick: number; body: number; class: string; origin: [number, number, number] | null; offAim: number | null }[]
  /** `region` 1 is the head. */
  damage: { tick: number; victim: number; attacker: number; amount: number; region: number; killed: boolean; class: string; causer: string }[]
  deaths: { tick: number; killer: number; victim: number }[]
  revives: { tick: number; player: number }[]
  /** The game's own scoreboard at the end of the file. */
  scores: { player: number; kills: number; deaths: number }[]
}

/** Movement rows, sorted by body and then tick. */
export interface Movement {
  tick: Uint32Array
  body: Uint32Array
  x: Int16Array
  y: Int16Array
  z: Int16Array
  /** Tenths of a centimetre per second. */
  speed: Uint16Array
  /** Tenths of a degree, clockwise seen from above. */
  yaw: Int16Array
  keys: Uint8Array
  flags: Uint8Array
}

interface ReaderExports {
  memory: WebAssembly.Memory
  alloc(length: number): number
  read(pointer: number, length: number): number
}

export async function readReplay(wasm: WebAssembly.Module, file: Uint8Array): Promise<{ replay: Replay; movement: Movement }> {
  const { exports } = await WebAssembly.instantiate(wasm, {})
  const { memory, alloc, read } = exports as unknown as ReaderExports
  const input = alloc(file.length) >>> 0
  new Uint8Array(memory.buffer, input, file.length).set(file)
  const output = read(input, file.length) >>> 0

  const [total, jsonLength] = new Uint32Array(memory.buffer, output, 2)
  // Copy the answer out, so the reader's memory can be released.
  const answer = memory.buffer.slice(output, output + total) as ArrayBuffer
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(answer, 8, jsonLength))) as Replay | { error: string }
  if ('error' in json) throw new Error(explain(json.error))

  const n = json.samples
  let at = 8 + jsonLength
  const column = <T>(Type: { new (b: ArrayBuffer, o: number, n: number): T; BYTES_PER_ELEMENT: number }): T => {
    const c = new Type(answer, at, n)
    at += n * Type.BYTES_PER_ELEMENT
    return c
  }
  const movement: Movement = {
    tick: column(Uint32Array), body: column(Uint32Array), x: column(Int16Array), y: column(Int16Array), z: column(Int16Array),
    speed: column(Uint16Array), yaw: column(Int16Array), keys: column(Uint8Array), flags: column(Uint8Array),
  }
  return { replay: json, movement }
}

function explain(error: string): string {
  if (/file magic/.test(error)) return 'This is not a Valorant replay. Choose a .vrf file.'
  if (/unsupported branch/.test(error)) return "This replay is from a Valorant patch the reader doesn't know yet."
  return `This Valorant replay could not be read: ${error}.`
}
