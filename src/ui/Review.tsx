import { useEffect, useMemo, useRef, useState } from 'react'
import { advise, analyse, type Fight, type PlayerStats } from '../core/analysis'
import { Flag, type GameModule, type GameRules, type Match } from '../core/types'
import { MapView } from './MapView'
import { Timeline } from './Timeline'

const PCT = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`)
const MS = (v: number | null) => (v === null ? '–' : `${Math.round(v)} ms`)
const NUM = (v: number | null) => (v === null ? '–' : `${Math.round(v)}`)
const RATES = [1, 0.5, 0.25, 0.1]

export function Review({ match, game }: { match: Match; game: GameModule }) {
  const analysis = useMemo(() => analyse(match, game.rules), [match, game])
  const [player, setPlayer] = useState(() => analysis.stats.reduce((best, s) => (s.kills > analysis.stats[best].kills ? s.player : best), 0))
  const fights = analysis.fights[player]
  const opener = (p: number) => Math.max(0, analysis.fights[p].findIndex((f) => f.kills.length > 0 && f.shots.length > 0))
  const [picked, setPicked] = useState(() => opener(player))
  const fight = fights[Math.min(picked, fights.length - 1)] as Fight | undefined

  const { from, to } = useMemo(() => {
    if (!fight) return { from: match.firstTick, to: match.firstTick + 1 }
    const round = match.rounds.find((r) => r.number === fight.round)!
    return {
      from: Math.max(round.start, Math.round(fight.start - match.tickRate * 1.5)),
      to: Math.min(round.end, Math.round(fight.end + match.tickRate * 0.75)),
    }
  }, [fight, match])

  const [tick, setTick] = useState(from)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(0.25)
  const at = useRef(from)
  const seek = (t: number) => {
    at.current = Math.min(to, Math.max(from, t))
    setTick(at.current)
  }

  // Start each fight on its first shot, so the graph and map show something useful at once.
  useEffect(() => {
    setPlaying(false)
    seek(fight?.shots[0]?.tick ?? fight?.start ?? from)
    // eslint-disable-next-line
  }, [fight, from])

  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      seek(at.current + ((now - last) / 1000) * match.tickRate * rate)
      last = now
      if (at.current >= to) setPlaying(false)
      else frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line
  }, [playing, rate, to])

  const toggle = () => {
    if (!playing && at.current >= to) seek(from)
    setPlaying(!playing)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('select, input, button, summary')) return
      if (e.code === 'Space') toggle()
      else if (e.code === 'ArrowRight') seek(Math.floor(at.current) + 1)
      else if (e.code === 'ArrowLeft') seek(Math.ceil(at.current) - 1)
      else return
      e.preventDefault()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  const choose = (p: number) => {
    setPlayer(p)
    setPicked(opener(p))
  }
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

      {fight ? (
        <section className="replay">
          <nav aria-label="Fights">
            <h2>Fights</h2>
            <ol>
              {fights.map((f, i) => (
                <li key={i}>
                  <button className={f === fight ? 'on' : ''} aria-current={f === fight} onClick={() => setPicked(i)}>
                    <span>Round {f.round}</span>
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
              <div className="rates" role="group" aria-label="Playback speed">
                {RATES.map((r) => (
                  <button key={r} className={r === rate ? 'on' : ''} aria-pressed={r === rate} onClick={() => setRate(r)}>
                    {r}×
                  </button>
                ))}
              </div>
              <span className="hint">Space plays, arrow keys step one tick</span>
            </div>
            <Timeline match={match} rules={game.rules} player={player} fight={fight} from={from} to={to} tick={tick} onSeek={(t) => { setPlaying(false); seek(t) }} />
            <MapView match={match} player={player} round={fight.round} tick={tick} shots={fight.shots} sideNames={game.sideNames} mapSpan={game.mapSpan} />
          </div>
        </section>
      ) : (
        <p className="notice">{name(player)} took part in no gunfights in this match.</p>
      )}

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

function Compare({ match, rules, stats, player, onPick }: { match: Match; rules: GameRules; stats: PlayerStats[]; player: number; onPick: (p: number) => void }) {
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
}

export const alive = (match: Match, p: number, tick: number) => (match.players[p].track.flags[Math.floor(tick) - match.firstTick] & Flag.Alive) !== 0
