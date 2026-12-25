import { useCallback, useEffect, useState } from 'react'
import type { Match } from '../core/types'
import { gameById, games } from '../games/registry'
import { Review } from './Review'
import { openDemo, openSample, STAGE_TEXT } from './open'

type State = { at: 'start'; error?: string } | { at: 'loading'; text: string } | { at: 'review'; match: Match; sample: boolean }

export function App() {
  const [gameId, setGameId] = useState('cs2')
  const [state, setState] = useState<State>({ at: 'start' })
  const [over, setOver] = useState(false)
  const game = gameById(gameId)
  const loading = state.at === 'loading'

  const open = useCallback(async (load: () => Promise<Match>, text: string, sample: boolean) => {
    setState({ at: 'loading', text })
    try {
      setState({ at: 'review', match: await load(), sample })
    } catch (e) {
      setState({ at: 'start', error: e instanceof Error ? e.message : String(e) })
    }
  }, [])

  const openFile = useCallback(
    (file: File | undefined) => {
      if (file) open(() => openDemo(file, (s) => setState({ at: 'loading', text: STAGE_TEXT[s] })), 'Opening the file', false)
    },
    [open],
  )

  // Dropping a file anywhere works, on the start screen and during a review.
  useEffect(() => {
    const ready = game.status === 'ready' && !loading
    const drag = (e: DragEvent) => {
      e.preventDefault()
      setOver(ready && e.type === 'dragover')
    }
    const drop = (e: DragEvent) => {
      e.preventDefault()
      setOver(false)
      if (ready) openFile(e.dataTransfer?.files[0])
    }
    addEventListener('dragover', drag)
    addEventListener('dragleave', drag)
    addEventListener('drop', drop)
    return () => {
      removeEventListener('dragover', drag)
      removeEventListener('dragleave', drag)
      removeEventListener('drop', drop)
    }
  }, [game, loading, openFile])

  return (
    <div className={over ? 'app over' : 'app'}>
      <header>
        <strong className="brand">Strafelab</strong>
        <label className="game">
          <span>Game</span>
          <select
            value={gameId}
            disabled={loading}
            onChange={(e) => {
              setGameId(e.target.value)
              setState({ at: 'start' })
            }}
          >
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
                {g.status === 'planned' ? ' (planned)' : ''}
              </option>
            ))}
          </select>
        </label>
        {state.at === 'review' && (
          <>
            <span className="where">
              {state.match.map}, {state.match.rounds.length} rounds{state.sample ? ', sample match' : ''}
            </span>
            <button onClick={() => setState({ at: 'start' })}>Open another match</button>
          </>
        )}
      </header>

      {state.at === 'review' ? (
        <Review key={state.match.firstTick + state.match.map} match={state.match} game={game} />
      ) : (
        <main className="start">
          <h1>See why your shots miss</h1>
          <p className="lead">
            Strafelab reads a finished match and shows your speed at every bullet, the keys you pressed, and how long you waited after stopping.
          </p>
          {game.status === 'planned' ? (
            <p className="notice">{game.note}</p>
          ) : loading ? (
            <div className="drop busy" role="status">
              <strong>{state.text}…</strong>
              <span>A full match usually takes several seconds.</span>
            </div>
          ) : (
            <>
              <label className="drop">
                <input type="file" accept={game.extension} onChange={(e) => openFile(e.target.files?.[0])} />
                <strong>Choose a CS2 demo, or drop one here</strong>
                <span>A .dem file. It stays on your computer.</span>
              </label>
              {state.at === 'start' && state.error && (
                <p className="error" role="alert">
                  {state.error}
                </p>
              )}
              <button className="plain" onClick={() => open(openSample, 'Loading the sample', true)}>
                Try a sample match
              </button>
              <details>
                <summary>Where do I find my demos?</summary>
                <p>
                  In CS2, open Watch, then Your Matches, and download a match. The file is saved in the game's <code>csgo/replays</code> folder. Demos from
                  FACEIT and other sites are often compressed, so unpack them first.
                </p>
              </details>
            </>
          )}
        </main>
      )}
    </div>
  )
}
