import type { WorkerReply } from '../../core/types'
import { loadReplay } from './load'
import readerUrl from './reader.wasm?url'

const reply = (m: WorkerReply, transfer: Transferable[] = []) => self.postMessage(m, { transfer })

self.onmessage = async (e: MessageEvent<File>) => {
  try {
    const [bytes, wasm] = await Promise.all([e.data.arrayBuffer(), fetch(readerUrl).then((r) => r.arrayBuffer()).then((b) => WebAssembly.compile(b))])
    const match = await loadReplay(wasm, new Uint8Array(bytes), (stage) => reply({ type: 'stage', stage }))
    reply({ type: 'done', match }, match.players.flatMap((p) => Object.values(p.track).map((a) => a.buffer as ArrayBuffer)))
  } catch (err) {
    // A crash inside the reader has no message a player could use.
    const crashed = err instanceof WebAssembly.RuntimeError
    reply({ type: 'error', message: crashed ? 'This Valorant replay could not be read. The file may be damaged or too large.' : err instanceof Error ? err.message : String(err) })
  }
}
