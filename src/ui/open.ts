import { unpackMatch } from '../core/pack'
import type { Match } from '../core/types'
import type { Stage } from '../games/cs2/load'
import type { WorkerReply } from '../games/cs2/worker'

export const STAGE_TEXT: Record<Stage, string> = {
  events: 'Reading shots and rounds',
  movement: 'Reading movement',
  building: 'Putting the match together',
}

/** Reads a demo in a background thread. The file never leaves the computer. */
export function openDemo(file: File, onStage: (s: Stage) => void): Promise<Match> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../games/cs2/worker.ts', import.meta.url), { type: 'module' })
    const finish = (act: () => void) => {
      worker.terminate()
      act()
    }
    worker.onmessage = (e: MessageEvent<WorkerReply>) => {
      const m = e.data
      if (m.type === 'stage') onStage(m.stage)
      else if (m.type === 'done') finish(() => resolve(m.match))
      else finish(() => reject(new Error(m.message)))
    }
    worker.onerror = (e) => finish(() => reject(new Error(e.message || 'The demo reader stopped unexpectedly. The file may be too large for this browser.')))
    worker.postMessage(file)
  })
}

export async function openSample(): Promise<Match> {
  const res = await fetch('./sample.bin')
  if (!res.ok) throw new Error('The sample match could not be loaded.')
  let bytes = new Uint8Array(await res.arrayBuffer())
  // Some hosts unpack gzip files on the way, so check before unpacking.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b)
    bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  return unpackMatch(bytes)
}
