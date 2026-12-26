import { useCallback, useEffect, useState } from 'react'
import type { Match } from '../core/types'
import { startFile } from '../desktop'
import { gameById, games } from '../games/registry'
import { Practice } from './Practice'
import { Review } from './Review'
import { isVideo } from './Recording'
import { openMatch, openSample, STAGE_TEXT } from './open'

type State = { at: 'start'; error?: string } | { at: 'loading'; text: string } | { at: 'review'; match: Match; sample: boolean; file: File | null }

export function App() {
  const [gameId, setGameId] = useState('cs2')
  const [state, setState] = useState<State>({ at: 'start' })
  const [video, setVideo] = useState<File | null>(null)
  const [over, setOver] = useState(false)
  const [practising, setPractising] = useState(false)
  const game = gameById(gameId)
  const files = game.status === 'ready' ? game.files : null
  const loading = state.at === 'loading'

  const open = useCallback(async (load: () => Promise<Match>, text: string, file: File | null) => {
    setPractising(false)
    setVideo(null)
    setState({ at: 'loading', text })
    try {
      setState({ at: 'review', match: await load(), sample: file === null, file })
    } catch (e) {
      setState({ at: 'start', error: e instanceof Error ? e.message : String(e) })
    }
  }, [])

  const openFile = useCallback(
    (file: File | undefined) => {
      if (file && files) open(() => openMatch(files, file, (s) => setState({ at: 'loading', text: STAGE_TEXT[s] })), 'Opening the file', file)
    },
    [open, files],
  )

  // A demo dropped on the Windows program itself opens straight away.
  useEffect(() => {
    window.strafelab?.startFile().then((f) => f && openFile(startFile(f)))
    // eslint-disable-next-line
  }, [])

  // Dropping a file anywhere works, on the start screen and during a review.
  useEffect(() => {
    const ready = files !== null && !loading
    const reviewing = state.at === 'review'
    const drag = (e: DragEvent) => {
      e.preventDefault()
      setOver(ready && e.type === 'dragover')
    }
    const drop = (e: DragEvent) => {
      e.preventDefault()
      setOver(false)
      if (!ready) return
      // A match and its recording can be dropped together, or the recording later on.
      const dropped = [...(e.dataTransfer?.files ?? [])]
      const recording = dropped.find(isVideo)
      const replay = dropped.find((f) => !isVideo(f))
      if (replay) openFile(replay)
      if (recording && (replay || reviewing)) setVideo(recording)
      else if (recording) setState({ at: 'start', error: 'Open the match file first, then add its video. You can also drop both together.' })
    }
    addEventListener('dragover', drag)
    addEventListener('dragleave', drag)
    addEventListener('drop', drop)
    return () => {
      removeEventListener('dragover', drag)
      removeEventListener('dragleave', drag)
      removeEventListener('drop', drop)
    }
  }, [files, loading, openFile, state.at])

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
        <nav className="modes" aria-label="Mode">
          <button className={practising ? '' : 'on'} aria-current={!practising} onClick={() => setPractising(false)}>Review</button>
          <button className={practising ? 'on' : ''} aria-current={practising} disabled={loading} onClick={() => setPractising(true)}>Practice</button>
        </nav>
        {state.at === 'review' && !practising && (
          <>
            <span className="where">
              {state.match.map}, {state.match.rounds.length} {state.match.rounds.length === 1 ? 'round' : 'rounds'}{state.sample ? ', sample' : ''}
            </span>
            <button onClick={() => setState({ at: 'start' })}>Open another match</button>
          </>
        )}
      </header>

      {practising ? (
        <Practice key={game.id} game={game} />
      ) : state.at === 'review' ? (
        <Review key={state.match.firstTick + state.match.map} match={state.match} game={game} sample={state.sample} file={state.file} video={video} onVideo={setVideo} />
      ) : (
        <main className="start">
          <h1>See why your shots miss</h1>
          <p className="lead">
            Strafelab reads a finished match and shows your speed at every bullet, the keys you pressed, and how long you waited after stopping.
          </p>
          {!files ? (
            <p className="notice">{game.note}</p>
          ) : loading ? (
            <div className="drop busy" role="status">
              <strong>{state.text}…</strong>
              <span>A full match usually takes several seconds.</span>
            </div>
          ) : (
            <>
              <label className="drop">
                <input type="file" accept={files.extension} onChange={(e) => openFile(e.target.files?.[0])} />
                <strong>{files.prompt}</strong>
                <span>A {files.extension} file. It stays on your computer.</span>
              </label>
              {state.at === 'start' && state.error && (
                <p className="error" role="alert">
                  {state.error}
                </p>
              )}
              {files.sample && (
                <button className="plain" onClick={() => open(() => openSample(files.sample!.url), 'Loading the sample', null)}>
                  {files.sample.label}
                </button>
              )}
              <details>
                <summary>{files.helpTitle}</summary>
                <p>{files.help}</p>
              </details>
            </>
          )}
        </main>
      )}
    </div>
  )
}
