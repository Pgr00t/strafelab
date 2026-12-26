import type { GameState } from '../../core/follow'

/** Reads one message of CS2's Game State Integration, Valve's own feed for broadcast overlays. */
export function readGameState(message: any): GameState {
  const positions: GameState['positions'] = {}
  // CS2 sends everyone's position only to spectators, so the panel stays empty in a match the user is playing.
  for (const [id, p] of Object.entries<any>(message.allplayers ?? {})) {
    const pos = String(p?.position ?? '').split(',').map(Number)
    if (pos.length === 3 && pos.every(Number.isFinite) && p.state?.health !== 0) positions[id] = pos as [number, number, number]
  }
  return { map: message.map?.name ?? null, watching: message.player?.steamid ?? null, positions }
}

/** The settings file that makes CS2 send that feed to Strafelab. */
export const feedConfig = (port: number, token: string) => `"Strafelab"
{
  "uri" "http://127.0.0.1:${port}/game"
  "timeout" "1.0"
  "buffer" "0.0"
  "throttle" "0.05"
  "heartbeat" "0.5"
  "auth" { "token" "${token}" }
  "output" { "precision_position" "2" }
  "data"
  {
    "provider" "1"
    "map" "1"
    "player_id" "1"
    "player_state" "1"
    "allplayers_id" "1"
    "allplayers_state" "1"
    "allplayers_position" "1"
  }
}
`

/** Console commands that start the demo. F9 then goes to whatever is picked in Strafelab. */
export function startConfig(demoPath: string) {
  if (/["\r\n]/.test(demoPath)) throw new Error('CS2 cannot open a file with this name.')
  return `bind "F9" "exec strafelab_moment"\nplaydemo "${demoPath.replaceAll('\\', '/')}"\n`
}

export function momentConfig(tick: number, slot: number | null) {
  const lines = [`demo_gototick ${Math.max(0, Math.round(tick))}`]
  if (slot !== null) lines.unshift('spec_mode 1', `spec_player ${Math.round(slot)}`)
  return lines.join('\n') + '\n'
}
