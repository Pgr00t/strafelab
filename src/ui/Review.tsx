import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { advise, analyse, type Fight, type PlayerStats } from '../core/analysis'
import { tickAt } from '../core/sync'
import { type GameModule, type GameRules, type Match } from '../core/types'
import { clock, Playback, RoundBar } from './Playback'
import { AddRecording, RecordingPanel, useRecording } from './Recording'
import { Timeline } from './Timeline'

/** The 3D code is large, so it loads only when it is used. */
const View3D = lazy(() => import('./View3D'))

const PCT = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`)
const MS = (v: number | null) => (v === null ? '–' : `${Math.round(v)} ms`)
const NUM = (v: number | null) => (v === null ? '–' : `${Math.round(v)}`)
const RATES = [1, 0.5, 0.25, 0.1]

const NO_FIGHT: Pick<Fight, 'shots' | 'quickStops'> = { shots: [], quickStops: [] }
/** Length of the graph while no fight is going on. */
const QUIET_S = 6

interface Props {
  match: Match
  game: GameModule
  sample: boolean
  /** The player's own video of this match. */
  video: File | null
  onVideo: (f: File | null) => void
}

export function Review({ match, game, sample, video: videoFile, onVideo }: Props) {
  const analysis = useMemo(() => analyse(match, game.rules), [match, game])
  const [player, setPlayer] = useState(() => analysis.stats.reduce((best, s) => (s.kills > analysis.stats[best].kills ? s.player : best), 0))
  const fights = analysis.fights[player]
  const opener = (p: number) => Math.max(0, analysis.fights[p].findIndex((f) => f.kills.length > 0 && f.shots.length > 0))
  /** The graph and playback leave a little room around each fight. */
  const span = (f: Fight) => {
    const r = match.rounds.find((r) => r.number === f.round)!
    return {
      from: Math.max(r.start, Math.round(f.start - match.tickRate * 1.5)),
      to: Math.min(r.end, Math.round(f.end + match.tickRate * 0.75)),
    }
  }
  /** A fight opens on its first shot, so the graph and playback show something useful at once. */
  const opening = (f: Fight | undefined) => f?.shots[0]?.tick ?? f?.start ?? match.rounds[0].start

  const [picked, setPicked] = useState(() => opener(player))
  const [tick, setTick] = useState(() => opening(fights[opener(player)]))
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(0.25)
  const [whole, setWhole] = useState(false)
  const [in3D, setIn3D] = useState(game.has3D)
  const at = useRef(tick)
  const recording = useRecording(match, videoFile)
  const { timeAt, offset } = recording

  const round = match.rounds.find((r) => tick >= r.start && tick <= r.end)!
  const covers = (f: Fight | undefined) => f !== undefined && f.round === round.number && tick >= span(f).from && tick <= span(f).to
  // Fights can overlap at the edges, so the one that was picked goes first.
  const current = covers(fights[picked]) ? picked : fights.findIndex(covers)
  const fight = fights[current] as Fight | undefined
  const { from, to } = useMemo(() => {
    if (fight) return span(fight)
    const page = QUIET_S * match.tickRate
    const from = round.start + Math.floor((tick - round.start) / page) * page
    return { from, to: Math.min(round.end, from + page) }
    // eslint-disable-next-line
  }, [fight, round, fight ? 0 : Math.floor((tick - round.start) / (QUIET_S * match.tickRate))])
  const roundShots = useMemo(() => analysis.shots.filter((s) => s.tick >= round.start && s.tick <= round.end), [analysis, round])
  const myShots = useMemo(() => roundShots.filter((s) => s.player === player), [roundShots, player])

  const seek = (t: number) => {
    at.current = Math.min(round.end, Math.max(round.start, t))
    setTick(at.current)
  }
  const jump = (t: number) => {
    setPlaying(false)
    at.current = t
    setTick(t)
  }
  const pick = (i: number, list = fights) => {
    setPicked(i)
    setWhole(false)
    jump(opening(list[i]))
  }

  // Playback stops at the end of the fight, or of the round when the whole round is wanted.
  const stopAt = whole || !fight ? round.end : to
  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    const video = recording.video.current
    let frame = requestAnimationFrame(function step(now) {
      const time = timeAt(at.current)
      if (video && time !== null && !(video.ended && time > video.currentTime - 0.1)) {
        // The recording sets the pace, so the map and graph can't drift away from it.
        if (video.paused) {
          if (Math.abs(video.currentTime - time) > 0.005) video.currentTime = time
          video.playbackRate = rate
          // Slowed-down sound is only noise.
          video.muted = rate < 0.5
          video.play().catch((e: DOMException) => {
            if (e.name === 'NotAllowedError') video.muted = true
          })
        } else if (!video.seeking) at.current = Math.min(stopAt, Math.max(at.current, tickAt(offset!, video.currentTime, match.tickRate)))
      } else {
        if (video && !video.paused) video.pause()
        advance(now)
      }
      last = now
      setTick(at.current)
      if (at.current >= stopAt) setPlaying(false)
      else frame = requestAnimationFrame(step)
    })
    const advance = (now: number) => {
      // The first frame can carry a time from just before playback started.
      at.current = Math.min(stopAt, at.current + (Math.max(0, now - last) / 1000) * match.tickRate * rate)
    }
    return () => {
      cancelAnimationFrame(frame)
      video?.pause()
    }
    // eslint-disable-next-line
  }, [playing, rate, stopAt, timeAt(tick) === null, offset])

  // While paused, the recording shows the same instant as the map.
  useEffect(() => {
    const time = playing ? null : timeAt(tick)
    if (time !== null) recording.show(time)
    // eslint-disable-next-line
  }, [playing, tick, timeAt(tick)])

  const toggle = () => {
    if (!playing && at.current >= stopAt) seek(whole || !fight ? round.start : from)
    setPlaying(!playing)
  }
  const previousShot = myShots.findLast((s) => s.tick < Math.floor(tick))
  const nextShot = myShots.find((s) => s.tick > tick)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('select, input, button, summary')) return
      if (e.code === 'Space') toggle()
      else if (e.code === 'ArrowRight') e.shiftKey ? nextShot && jump(nextShot.tick) : jump(Math.min(round.end, Math.floor(at.current) + 1))
      else if (e.code === 'ArrowLeft') e.shiftKey ? previousShot && jump(previousShot.tick) : jump(Math.max(round.start, Math.ceil(at.current) - 1))
      else return
      e.preventDefault()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  const choose = (p: number) => {
    setPlayer(p)
    pick(opener(p), analysis.fights[p])
  }
  const switcher = game.has3D && (
    <div className="rates" role="group" aria-label="Playback view">
      <button className={in3D ? 'on' : ''} aria-pressed={in3D} onClick={() => setIn3D(true)}>3D</button>
      <button className={in3D ? '' : 'on'} aria-pressed={!in3D} onClick={() => setIn3D(false)}>Map</button>
    </div>
  )
  const me = analysis.stats[player]
  const advice = advise(analysis.stats, player, game.rules)
  const name = (p: number) => match.players[p]?.name ?? 'the map'

  return (
    <main className="review">
      <section className="summary">
        <label>
          <span>Player</span>
          <select value={player} onChange={(e) => choose(Number(e.target.value))}>
            {match.players.map((p, i) => (
              <option key={p.id} value={i}>
                {p.name} ({analysis.stats[i].kills} kills)
              </option>
            ))}
          </select>
        </label>
        <div className="advice">
          <h1>{advice.title}</h1>
          <p>{advice.detail}</p>
        </div>
        <dl>
          <Stat label="Opening bullets accurate" value={PCT(me.accurateFirstShots)} sub={`${me.firstShots} fired`} />
          <Stat label="Stop to shot" value={MS(me.stopToShotMs)} sub={`median of ${me.stops} stops`} />
          {game.rules.oppositeKeyMatters && <Stat label="Counter-strafed stops" value={PCT(me.counterStrafeRate)} sub={`of ${me.stops} stops`} />}
          <Stat label="Quick stops with a shot" value={PCT(me.quickStopsUsed)} sub={`of ${me.quickStops} between strafes`} />
          {!game.rules.oppositeKeyMatters && <Stat label="Slow per quick stop" value={MS(me.quickStopMs)} sub="median, with a shot" />}
        </dl>
      </section>

      <section className="replay">
        <nav aria-label="Fights">
          <h2>Fights</h2>
          <ol>
            {!fights.length && <li className="none">{name(player)} took part in no gunfights in this match.</li>}
            {fights.map((f, i) => (
              <li key={i}>
                <button className={i === current ? 'on' : ''} aria-current={i === current} onClick={() => pick(i)}>
                  <span>Round {f.round}, {clock((opening(f) - match.rounds.find((r) => r.number === f.round)!.start) / match.tickRate)}</span>
                  <span>{outcome(f, name)}</span>
                  <small>{shotCount(f)}</small>
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <div className="stage">
          <div className="controls">
            <button className="play" onClick={toggle}>
              {playing ? 'Pause' : 'Play'}
            </button>
            <div className="rates" role="group" aria-label="How much to play">
              <button className={whole ? '' : 'on'} aria-pressed={!whole} onClick={() => (fight ? setWhole(false) : fights.length && pick(Math.min(picked, fights.length - 1)))}>
                This fight
              </button>
              <button className={whole ? 'on' : ''} aria-pressed={whole} onClick={() => setWhole(true)}>
                Whole round
              </button>
            </div>
            <div className="rates" role="group" aria-label="Playback speed">
              {RATES.map((r) => (
                <button key={r} className={r === rate ? 'on' : ''} aria-pressed={r === rate} onClick={() => setRate(r)}>
                  {r}×
                </button>
              ))}
            </div>
            <div className="rates" role="group" aria-label="Jump between shots">
              <button disabled={!previousShot} onClick={() => jump(previousShot!.tick)}>Previous shot</button>
              <button disabled={!nextShot} onClick={() => jump(nextShot!.tick)}>Next shot</button>
            </div>
            <label className="round">
              <span>Round</span>
              <select value={round.number} onChange={(e) => { setWhole(true); jump(match.rounds.find((r) => r.number === Number(e.target.value))!.start) }}>
                {match.rounds.map((r) => (
                  <option key={r.number}>{r.number}</option>
                ))}
              </select>
            </label>
            <span className="hint">Space plays. Arrow keys step one tick, or one shot with Shift.</span>
          </div>
          <RoundBar match={match} player={player} round={round} fights={fights} shots={myShots} span={span} tick={tick} onSeek={jump} />
          {!videoFile && <AddRecording onPick={onVideo} />}
          <div className={videoFile ? 'sync with-video' : 'sync'}>
            {videoFile && <RecordingPanel recording={recording} tick={tick} tickRate={match.tickRate} onPick={onVideo} onHold={() => setPlaying(false)} />}
            {in3D ? (
              <Suspense fallback={<figure className="map three">Loading the 3D view</figure>}>
                <View3D match={match} game={game} player={player} round={round} tick={tick} shots={roundShots} switcher={switcher} />
              </Suspense>
            ) : (
              <Playback match={match} game={game} player={player} round={round} tick={tick} shots={roundShots} sample={sample} switcher={switcher} />
            )}
            <Timeline match={match} rules={game.rules} player={player} fight={fight ?? NO_FIGHT} from={from} to={to} zero={round.start} tick={tick} onSeek={jump} />
          </div>
        </div>
      </section>

      <Compare match={match} rules={game.rules} stats={analysis.stats} player={player} onPick={choose} />
    </main>
  )
}

const Stat = ({ label, value, sub }: { label: string; value: string; sub: string }) => (
  <div>
    <dt>{label}</dt>
    <dd>
      {value} <small>{sub}</small>
    </dd>
  </div>
)

function outcome(f: Fight, name: (p: number) => string) {
  const parts: string[] = []
  if (f.kills.length === 1) parts.push(`Killed ${name(f.kills[0])}`)
  else if (f.kills.length) parts.push(`${f.kills.length} kills`)
  if (f.killedBy !== null) parts.push(parts.length ? 'then died' : f.killedBy < 0 ? 'Died' : `Died to ${name(f.killedBy)}`)
  if (!parts.length) parts.push(f.dealt ? `${f.dealt} damage dealt` : f.taken ? `${f.taken} damage taken` : 'No damage')
  return parts.join(', ')
}

function shotCount(f: Fight) {
  const judged = f.shots.filter((s) => !s.ignoreSpeed)
  if (!judged.length) return f.shots.length ? `${f.shots.length} shots` : 'Did not shoot'
  return `${judged.filter((s) => s.verdict === 'accurate').length} of ${judged.length} ${judged.length === 1 ? 'bullet' : 'bullets'} accurate`
}

const Compare = memo(function Compare({ match, rules, stats, player, onPick }: { match: Match; rules: GameRules; stats: PlayerStats[]; player: number; onPick: (p: number) => void }) {
  const rows = [...stats].sort((a, b) => match.players[a.player].team - match.players[b.player].team || b.kills - a.kills)
  return (
    <section className="compare">
      <h2>Everyone in this match</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Player</th>
              <th>Kills</th>
              <th>Deaths</th>
              <th>Damage per round</th>
              <th>Bullets that hit</th>
              <th>Opening bullets accurate</th>
              <th>Stop to shot</th>
              {rules.oppositeKeyMatters && <th>Counter-strafed</th>}
              <th>Quick stops with a shot</th>
              <th>Slow per quick stop</th>
              <th>Keys per minute</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s, i) => (
              <tr key={s.player} className={`${s.player === player ? 'on' : ''} ${i && match.players[rows[i - 1].player].team !== match.players[s.player].team ? 'split' : ''}`}>
                <th scope="row">
                  <button onClick={() => onPick(s.player)}>{match.players[s.player].name}</button>
                </th>
                <td>{s.kills}</td>
                <td>{s.deaths}</td>
                <td>{NUM(s.damagePerRound)}</td>
                <td>{PCT(s.hitRate)}</td>
                <td>{PCT(s.accurateFirstShots)}</td>
                <td>{MS(s.stopToShotMs)}</td>
                {rules.oppositeKeyMatters && <td>{PCT(s.counterStrafeRate)}</td>}
                <td>{PCT(s.quickStopsUsed)}</td>
                <td>{MS(s.quickStopMs)}</td>
                <td>{NUM(s.keysPerMinute)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}, (a, b) => a.match === b.match && a.player === b.player)
