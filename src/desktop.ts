/** What the Windows app offers the page. In a normal browser, `window.strafelab` is missing. */
export interface Moment {
  tick: number
  /** Console number of the player to watch. */
  slot: number | null
}

export interface OpenRequest extends Moment {
  demo: string
  /** The match, packed for the panel. */
  match: Uint8Array
}

export type GameStatus = 'closed' | 'starting' | 'connected'

export interface Desktop {
  pathOf: (file: File) => string
  open: (r: OpenRequest) => Promise<{ error: string | null }>
  moment: (m: Moment) => void
  stop: () => void
  onStatus: (f: (s: GameStatus) => void) => () => void
  /** A demo that was dropped on the program itself. */
  startFile: () => Promise<{ path: string; name: string; bytes: Uint8Array } | null>
}

/** What the panel window receives. */
export interface PanelFeed {
  onMatch: (f: (packed: Uint8Array) => void) => void
  onGame: (f: (message: unknown) => void) => void
  onNudge: (f: (ms: number) => void) => void
  ready: () => void
}

/** A file handed over by the program is rebuilt from its bytes, so its place on disk is kept here. */
const paths = new WeakMap<File, string>()

export function startFile(f: { path: string; name: string; bytes: Uint8Array }): File {
  const file = new File([f.bytes as Uint8Array<ArrayBuffer>], f.name)
  paths.set(file, f.path)
  return file
}

export const pathOf = (file: File) => paths.get(file) ?? window.strafelab!.pathOf(file)

declare global {
  interface Window {
    strafelab?: Desktop
    strafelabPanel?: PanelFeed
  }
}
