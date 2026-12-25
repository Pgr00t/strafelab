import { useEffect, useRef, useState } from 'react'
import { speedRatio, type Fight } from '../core/analysis'
import { Coach, Drill, DRILL_RATE, drillAdvice, judgeDrill, LEAD_IN_S, shotTiming, type DrillResult, type Phase } from '../core/drill'
import { Key, type DrillRules, type GameModule, type Match } from '../core/types'
import { Timeline } from './Timeline'

type Mode = 'demo' | 'ready' | 'live' | 'done'

const ROUND_S = 30
const WINDOW = LEAD_IN_S * DRILL_RATE
const RATES = [1, 0.5, 0.25]
const LANES: [string, number][] = [['A', Key.A], ['D', Key.D], ['Click', Key.Fire]]
/** A longer gap means the tab was in the background, so the drill pauses instead of jumping. */
const MAX_FRAME_MS = 100
const FEEDBACK_S = 0.7

export function Practice({ game }: { game: GameModule }) {
  if (!game.drill)
    return (
      <main className="start">
        <h1>No practice for {game.name} yet</h1>
        <p className="notice">The drill needs to know how fast players speed up and stop, and that has not been measured for this game.</p>
      </main>
    )
  return <Trainer game={game} rules={game.drill} />
}

const bestKey = (game: string) => `strafelab.best.${game}`
function readBest(game: string): number {
  try {
    return Number(localStorage.getItem(bestKey(game))) || 0
  } catch {
    return 0
  }
}
function saveBest(game: string, n: number) {
  try {
    localStorage.setItem(bestKey(game), String(n))
  } catch {
    // Private windows can refuse storage. The drill works without it.
  }
}

function newRun(game: GameModule, rules: DrillRules) {
  const drill = new Drill(rules, ROUND_S)
  return { drill, coach: new Coach(drill, game.rules), last: null as number | null }
}

function Trainer({ game, rules }: { game: GameModule; rules: DrillRules }) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const [mode, setMode] = useState<Mode>(still ? 'ready' : 'demo')
  const [rates, setRates] = useState({ demo: 0.25, drill: 1 })
  const [view, setView] = useState(0)
  const [best, setBest] = useState(() => readBest(game.id))
  const [, redraw] = useState(0)
  const run = useRef(newRun(game, rules))
  const rate = mode === 'demo' ? rates.demo : rates.drill

  const begin = (next: Mode) => {
    run.current = newRun(game, rules)
    setMode(next)
    // Otherwise Space would press the button that was just clicked.
    ;(document.activeElement as HTMLElement | null)?.blur()
  }

  /** Runs the drill up to a moment on the browser's clock. */
  const catchUp = (now: number) => {
    const r = run.current
    const ms = r.last === null ? 0 : Math.min(MAX_FRAME_MS, Math.max(0, now - r.last))
    r.last = Math.max(now, r.last ?? now)
    r.drill.advance(ms * rate, mode === 'demo' ? r.coach.press : undefined)
  }

  useEffect(() => {
    if (mode !== 'demo' && mode !== 'live') return
    let frame = requestAnimationFrame(function step(now) {
      catchUp(now)
      if (run.current.drill.finished) {
        if (mode === 'live') {
          setView(run.current.drill.tick)
          setMode('done')
          return
        }
        run.current = newRun(game, rules)
      }
      redraw((n) => n + 1)
      frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line
  }, [mode, rate])

  // The event's own time is used, so timing doesn't depend on the screen's frame rate.
  const press = (key: number, down: boolean, at: number) => {
    const r = run.current
    if (mode === 'ready' && down && key !== Key.Fire) {
      r.last = at
      setMode('live')
    } else if (mode !== 'live') return
    else catchUp(at)
    r.drill.hold(key, down)
    if (key === Key.Fire && down) r.drill.fire()
    redraw((n) => n + 1)
  }

  useEffect(() => {
    if (mode !== 'ready' && mode !== 'live') return
    const keyFor: Record<string, number> = { KeyA: Key.A, KeyD: Key.D, Space: Key.Fire }
    const onKey = (e: KeyboardEvent) => {
      if (e.type === 'keydown' && e.code === 'Escape') return begin('ready')
      const key = keyFor[e.code]
      const down = e.type === 'keydown'
      if (!key || e.repeat) return
      if (down && (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest('select, input, button'))) return
      if (down) e.preventDefault()
      press(key, down, e.timeStamp)
    }
    const onPointer = (e: PointerEvent) => {
      if (e.button !== 0) return
      const down = e.type === 'pointerdown'
      if (down && (e.target as HTMLElement).closest('header, button, input, select, a')) return
      press(Key.Fire, down, e.timeStamp)
    }
    const letGo = () => run.current.drill.hold(Key.A | Key.D | Key.Fire, false)
    addEventListener('keydown', onKey)
    addEventListener('keyup', onKey)
    addEventListener('pointerdown', onPointer)
    addEventListener('pointerup', onPointer)
    addEventListener('blur', letGo)
    return () => {
      removeEventListener('keydown', onKey)
      removeEventListener('keyup', onKey)
      removeEventListener('pointerdown', onPointer)
      removeEventListener('pointerup', onPointer)
      removeEventListener('blur', letGo)
    }
  })

  const { drill, coach } = run.current
  const match = drill.match()
  const result = judgeDrill(match, game.rules)
  const to = mode === 'done' ? view : drill.tick
  const from = to - WINDOW + 1
  const fight: Fight = {
    player: 0, round: 1, start: from, end: to, kills: [], killedBy: null, dealt: 0, taken: 0,
    shots: result.shots.filter((s) => s.tick >= from && s.tick <= to),
    quickStops: result.quickStops.filter((q) => q.end >= from && q.start <= to),
  }

  useEffect(() => {
    if (mode !== 'done' || rates.drill !== 1 || result.clean <= best) return
    setBest(result.clean)
    saveBest(game.id, result.clean)
    // eslint-disable-next-line
  }, [mode])

  const advice = mode === 'done' ? drillAdvice(result, game.rules) : INTRO[mode]
  const cap = (key: number, name: string, className = '') => (
    <button
      className={`${className} ${drill.keys & key ? 'down' : ''}`}
      aria-label={key === Key.Fire ? 'Shoot' : `Hold ${name}`}
      disabled={mode === 'demo' || mode === 'done'}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        press(key, true, e.timeStamp)
      }}
      onPointerUp={(e) => press(key, false, e.timeStamp)}
      onPointerCancel={(e) => press(key, false, e.timeStamp)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {name}
    </button>
  )

  return (
    <main className={`review practice ${mode}`}>
      <section className="summary">
        <div className="advice">
          <h1>{advice.title}</h1>
          <p>{advice.detail}</p>
        </div>
        {mode === 'done' && <Results result={result} best={best} counted={rates.drill === 1} />}
      </section>

      <div className="stage">
        <div className="controls">
          {mode === 'demo' ? (
            <button className="play" onClick={() => begin('ready')}>Try it yourself</button>
          ) : (
            <>
              {mode !== 'ready' && <button className="play" onClick={() => begin('ready')}>{mode === 'done' ? 'Go again' : 'Start over'}</button>}
              <button onClick={() => begin('demo')}>Watch the rhythm</button>
            </>
          )}
          <div className="rates" role="group" aria-label="Speed">
            {RATES.map((r) => (
              <button
                key={r}
                className={r === rate ? 'on' : ''}
                aria-pressed={r === rate}
                disabled={mode === 'live' || mode === 'done'}
                onClick={(e) => {
                  setRates(mode === 'demo' ? { ...rates, demo: r } : { ...rates, drill: r })
                  e.currentTarget.blur()
                }}
              >
                {r}×
              </button>
            ))}
          </div>
          {mode === 'live' && (
            <span className="count">
              {result.clean} clean {result.clean === 1 ? 'stop' : 'stops'}, {Math.ceil((ROUND_S - drill.elapsed) / rate)} s left
            </span>
          )}
        </div>

        {mode !== 'done' && (
          <>
            <Arena match={match} result={result} limit={game.rules.accurateBelow} position={drill.position / rules.topSpeed} ready={mode === 'ready'} />
            <div className="inputs">
              <div className="caps">
                {cap(Key.A, 'A')}
                {cap(Key.D, 'D')}
                {cap(Key.Fire, 'Click', 'mouse')}
              </div>
              <Steps opposite={game.rules.oppositeKeyMatters} phase={mode === 'demo' ? coach.phase : null} />
            </div>
          </>
        )}

        <Timeline
          match={match} rules={game.rules} player={0} fight={fight} from={from} to={to} tick={to} onSeek={() => {}}
          lanes={LANES} zero={drill.start} shotLabel={shotTiming}
        />
        {mode === 'done' && (
          <label className="look">
            <span className="hint">Drag to look back over the drill</span>
            <input type="range" min={WINDOW - 1} max={drill.tick} value={view} onChange={(e) => setView(Number(e.target.value))} />
          </label>
        )}
        <p className="hint">
          This is a simulation for learning the timing, not a copy of {game.name}. {rules.basis} It leaves out aim, recoil, and the delay of your screen and
          connection.
        </p>
      </div>
    </main>
  )
}

const INTRO: Record<Exclude<Mode, 'done'>, { title: string; detail: string }> = {
  demo: { title: 'Strafe, dip, shoot, move again', detail: 'Watch the keys and the speed line. Each click lands while the line is inside the blue zone, where shots are accurate.' },
  ready: { title: 'Your turn', detail: 'Hold A or D to begin. Click, or press Space, each time your speed drops into the blue zone, then strafe the other way. The drill lasts 30 seconds of game time.' },
  live: { title: 'Keep the rhythm going', detail: 'Shoot when the crosshair closes and turns blue. Press Esc to start over.' },
}

function Steps({ opposite, phase }: { opposite: boolean; phase: Phase | null }) {
  const steps: [Phase, string][] = [
    ['move', 'Hold A or D'],
    ['stop', opposite ? 'Switch to the opposite key' : 'Let go of the key'],
    ['shoot', opposite ? 'Click as your speed dips' : 'Click, then go the other way'],
  ]
  return (
    <ol className="steps">
      {steps.map(([p, text]) => (
        <li key={p} className={p === phase ? 'on' : ''}>{text}</li>
      ))}
    </ol>
  )
}

function Results({ result: r, best, counted }: { result: DrillResult; best: number; counted: boolean }) {
  const n = r.shots.length
  const rows: [string, string, string][] = [
    ['Clean stops', `${r.clean}`, counted ? `best ${Math.max(best, r.clean)}` : 'best counts at 1× only'],
    ['Shots on time', n ? `${Math.round((r.onTime / n) * 100)}%` : '–', `${r.onTime} of ${n}`],
    ['Early or late', `${r.early} / ${r.late}`, 'near misses'],
    ['Shot to moving', r.shotToMoveMs === null ? '–' : `${Math.round(r.shotToMoveMs)} ms`, 'median'],
  ]
  return (
    <dl>
      {rows.map(([label, value, sub]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value} <small>{sub}</small></dd>
        </div>
      ))}
    </dl>
  )
}

/** A stand-in for the view in game: the crosshair opens with speed, and shots fired too fast scatter. */
function Arena({ match, result, limit, position, ready }: { match: Match; result: DrillResult; limit: number; position: number; ready: boolean }) {
  const now = match.length - 1
  const ratio = speedRatio(match.players[0].track, now)
  const steady = ratio <= limit
  const gap = 7 + Math.max(0, ratio - limit) * 55
  const last = result.shots.at(-1)
  const say = last && now - last.tick < FEEDBACK_S * DRILL_RATE ? last : null
  // The world slides the other way as the player strafes. Nearer posts slide faster.
  const posts = (spacing: number, depth: number) => {
    const shift = (((-position * depth) % spacing) + spacing) % spacing
    return Array.from({ length: Math.ceil(1600 / spacing) + 2 }, (_, i) => -800 + (i - 1) * spacing + shift)
  }
  return (
    <div className="arena">
      <svg viewBox="-150 -125 300 250" aria-hidden="true">
        {posts(150, 120).map((x, i) => <rect key={i} x={x} y={-70} width={34} height={130} className="post" />)}
        <line x1={-1200} x2={1200} y1={60} y2={60} className="ground" />
        {posts(110, 330).map((x, i) => <line key={i} x1={x} x2={x * 1.5} y1={60} y2={125} className="ground" />)}
        <g className="dummy">
          <circle cy={-52} r={15} />
          <rect x={-24} y={-33} width={48} height={58} rx={10} />
          <rect x={-20} y={20} width={16} height={46} rx={5} />
          <rect x={4} y={20} width={16} height={46} rx={5} />
        </g>
        {result.shots.slice(-10).map((s) => {
          const spread = s.verdict === 'accurate' ? 7 : 30 + s.ratio * 60
          // Any fixed angle per shot will do, as long as it doesn't change between frames.
          const angle = s.index * 2.4
          const cx = Math.cos(angle) * spread
          const cy = Math.sin(angle) * spread * 0.7
          return <circle key={s.index} cx={cx} cy={cy} r={4.5} className={s.verdict === 'accurate' ? 'hole' : 'miss'} />
        })}
        <path d={`M${-gap - 13} 0H${-gap}M${gap} 0H${gap + 13}M0 ${-gap - 13}V${-gap}M0 ${gap}V${gap + 13}`} className={steady ? 'cross steady' : 'cross'} />
      </svg>
      {ready ? (
        <p className="say">Hold A or D to begin</p>
      ) : (
        say && <p className={`say ${say.verdict === 'accurate' ? 'good' : 'bad'}`}>{shotTiming(say)}</p>
      )}
    </div>
  )
}
