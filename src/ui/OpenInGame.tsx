import { useEffect, useState } from 'react'
import { packMatch } from '../core/pack'
import type { Match } from '../core/types'
import { pathOf, type GameStatus } from '../desktop'

const AGREED = 'strafelab.cs2-files'

interface Props {
  match: Match
  file: File
  tick: number
  player: number
  playing: boolean
}

/** Starts CS2 on this demo, with the graph drawn over it. Only the Windows app can do this. */
export function OpenInGame({ match, file, tick, player, playing }: Props) {
  const desktop = window.strafelab!
  const [status, setStatus] = useState<GameStatus>('closed')
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const slot = match.players[player].slot ?? null
  useEffect(() => desktop.onStatus(setStatus), [desktop])

  // F9 in the game goes to whatever is picked here.
  useEffect(() => {
    if (status !== 'closed' && !playing) desktop.moment({ tick, slot })
  }, [desktop, status, playing, tick, slot])

  const open = async () => {
    localStorage.setItem(AGREED, 'yes')
    setAsking(false)
    setError(null)
    setError((await desktop.open({ demo: pathOf(file), match: packMatch(match), tick, slot })).error)
  }

  return (
    <div className="ingame">
      {status === 'closed' ? (
        <button className="play" onClick={() => (localStorage.getItem(AGREED) ? open() : setAsking(true))}>Watch in CS2 with the graph on top</button>
      ) : (
        <button onClick={desktop.stop}>Stop following CS2</button>
      )}
      {status === 'starting' && <span>CS2 is starting. The graph appears once the demo plays.</span>}
      {status === 'connected' && <span>Connected. Press F9 in CS2 to go to the moment picked here.</span>}
      {asking && (
        <div className="notice">
          <p>
            Strafelab adds three small text files to CS2's settings folder: one makes the game report player positions to this computer, two hold console commands. It also sets the F9 key in CS2. The files are removed when Strafelab closes. The game's own files stay as they are, and CS2 starts normally through Steam.
          </p>
          <p>Set CS2 to Fullscreen Windowed in its video settings, or the graph stays hidden behind the game.</p>
          <button className="play" onClick={open}>Add them and open CS2</button> <button onClick={() => setAsking(false)}>Not now</button>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
