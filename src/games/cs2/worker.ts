import init, * as wasm from '@counterstrat/demoparser/wasm'
import { loadDemo, type DemoParser } from './load'
import type { WorkerReply } from '../../core/types'

const reply = (m: WorkerReply, transfer: Transferable[] = []) => self.postMessage(m, { transfer })

self.onmessage = async (e: MessageEvent<File>) => {
  try {
    const bytes = new Uint8Array(await e.data.arrayBuffer())
    await init()
    const match = loadDemo(wasm as unknown as DemoParser, bytes, (stage) => reply({ type: 'stage', stage }))
    reply({ type: 'done', match }, match.players.flatMap((p) => Object.values(p.track).map((a) => a.buffer as ArrayBuffer)))
  } catch (err) {
    reply({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
