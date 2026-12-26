import { useEffect, useMemo, useRef, useState } from 'react'
import { speedRatio, type Fight, type JudgedShot } from '../core/analysis'
import { Key, type GameRules, type Match } from '../core/types'

type Lane = [name: string, key: number]
const LANES: Lane[] = [['W', Key.W], ['A', Key.A], ['S', Key.S], ['D', Key.D], ['Crouch', Key.Crouch], ['Walk', Key.Walk]]
const LEFT = 58
const RIGHT = 14
const TOP = 14
const PLOT = 190
const LANE = 17
const LANES_AT = TOP + PLOT + 30
const TOP_RATIO = 1.1

const VERDICT: Record<JudgedShot['verdict'], string> = { accurate: 'Accurate', moving: 'Too fast', air: 'In the air' }

/** Seconds, or minutes and seconds from one minute on, to match the round clock. */
const time = (s: number, digits: number) =>
  s < 60 ? `${digits && s % 1 ? s.toFixed(digits) : Number(s.toFixed(digits))} s` : `${Math.floor(s / 60)}:${(s % 60).toFixed(digits).padStart(digits ? digits + 3 : 2, '0')}`

interface Props {
  match: Match
  rules: GameRules
  player: number
  fight: Pick<Fight, 'shots' | 'quickStops'>
  from: number
  to: number
  tick: number
  onSeek: (t: number) => void
  /** Rows under the graph. */
  lanes?: Lane[]
  /** Tick that counts as 0 seconds. The start of the graph by default. */
  zero?: number
  /** Text above each shot. */
  shotLabel?: (s: JudgedShot) => string
}

export function Timeline({ match, rules, player, fight, from, to, tick, onSeek, lanes = LANES, zero = from, shotLabel }: Props) {
  const height = LANES_AT + lanes.length * LANE + 6
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(800)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    const o = new ResizeObserver((e) => setWidth(Math.max(280, e[0].contentRect.width)))
    o.observe(box.current!)
    return () => o.disconnect()
  }, [])

  const track = match.players[player].track
  const inner = width - LEFT - RIGHT
  const x = (t: number) => LEFT + ((t - from) / (to - from || 1)) * inner
  const y = (r: number) => TOP + PLOT * (1 - Math.min(r, TOP_RATIO) / TOP_RATIO)

  const drawing = useMemo(() => {
    let line = ''
    for (let t = from; t <= to; t++) line += `${line ? 'L' : 'M'}${x(t).toFixed(1)} ${y(speedRatio(track, t - match.firstTick)).toFixed(1)}`
    const bars: { lane: number; a: number; b: number }[] = []
    lanes.forEach(([, bit], lane) => {
      let start = -1
      for (let t = from; t <= to + 1; t++) {
        const down = t <= to && (track.keys[t - match.firstTick] & bit) !== 0
        if (down && start < 0) start = t
        if (!down && start >= 0) {
          bars.push({ lane, a: start, b: t })
          start = -1
        }
      }
    })
    return { line, bars }
    // eslint-disable-next-line
  }, [track, from, to, width])

  const tickAt = (clientX: number) => {
    const left = box.current!.getBoundingClientRect().left
    return Math.min(to, Math.max(from, Math.round(from + ((clientX - left - LEFT) / inner) * (to - from))))
  }

  const seconds = (to - from) / match.tickRate
  const step = [0.25, 0.5, 1, 2, 5, 10, 20].find((s) => seconds / s <= width / 90) ?? 30
  const firstMark = Math.max(0, Math.ceil((from - zero) / match.tickRate / step))
  const lastMark = Math.floor((to - zero) / match.tickRate / step)
  const marks = Array.from({ length: Math.max(0, lastMark - firstMark + 1) }, (_, i) => (firstMark + i) * step)
  const shown = hover ?? Math.floor(tick)
  const i = shown - match.firstTick
  // Snap to a nearby shot, so a 10-pixel dot is easy to read.
  const shot = fight.shots.reduce<JudgedShot | null>((best, s) => {
    const d = Math.abs(s.tick - shown)
    return d <= ((to - from) / inner) * 8 && (!best || d < Math.abs(best.tick - shown)) ? s : best
  }, null)
  const keys = lanes.filter(([, bit]) => track.keys[i] & bit).map(([n]) => n)
  const lineY = y(rules.accurateBelow)
  const stop = fight.quickStops.find((q) => shown >= q.start && shown <= q.end)

  return (
    <figure className="timeline">
      <figcaption>
        <h2>Speed at every shot</h2>
        <ul className="legend">
          <li><Mark verdict="accurate" /> Accurate shot</li>
          <li><Mark verdict="moving" /> Fired too fast</li>
          <li><Mark verdict="air" /> Fired in the air</li>
          <li><i className="stop-key used" /> Quick stop with a shot</li>
          <li><i className="stop-key" /> Quick stop, no shot</li>
        </ul>
      </figcaption>
      <p className="readout" aria-live="off">
        <span>{time(Math.max(0, (shown - zero) / match.tickRate), 2)}</span>
        <span>{Math.round(speedRatio(track, i) * 100)}% speed</span>
        <span>{keys.length ? keys.join(' + ') : 'No keys'}</span>
        {shot && (
          <span>
            {shot.weapon}: {shot.ignoreSpeed ? 'speed matters little' : `${VERDICT[shot.verdict].toLowerCase()} at ${Math.round(shot.ratio * 100)}%`}
            {shot.hit ? ', hit' : ''}
            {shot.offByMs !== null && !shot.ignoreSpeed ? `, ${Math.round(Math.abs(shot.offByMs))} ms too ${shot.offByMs < 0 ? 'early' : 'late'}` : ''}
            {match.shots[shot.index]?.offAim !== undefined ? `, bullet went ${match.shots[shot.index].offAim!.toFixed(1)}° off aim` : ''}
            {shot.stopToShotMs !== null ? `, ${Math.round(shot.stopToShotMs)} ms after slowing down` : ''}
          </span>
        )}
        {stop && (
          <span>
            Quick stop: slow for {Math.round(stop.slowMs)} ms, {stop.shotToMoveMs === null ? 'no shot' : `moving again ${Math.round(stop.shotToMoveMs)} ms after the last shot`}
          </span>
        )}
      </p>
      <div ref={box}>
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`Speed over ${seconds.toFixed(1)} seconds with ${fight.shots.length} shots marked`}
          onPointerMove={(e) => {
            setHover(tickAt(e.clientX))
            if (e.buttons & 1) onSeek(tickAt(e.clientX))
          }}
          onPointerLeave={() => setHover(null)}
          onPointerDown={(e) => onSeek(tickAt(e.clientX))}
        >
          <rect x={LEFT} y={lineY} width={inner} height={TOP + PLOT - lineY} className="zone" />
          {fight.quickStops.filter((q) => q.end >= from && q.start <= to).map((q) => {
            const a = x(Math.max(from, q.start))
            const w = x(Math.min(to, q.end + 1)) - a
            return (
              <g key={q.start}>
                <rect x={a} y={lineY} width={w} height={TOP + PLOT - lineY} className={q.shots ? 'stop used' : 'stop'} />
                {w >= 19 && <text x={a + w / 2} y={lineY - 5} textAnchor="middle">{Math.round(q.slowMs)}</text>}
              </g>
            )
          })}
          {[0, 0.5, 1].map((r) => (
            <g key={r}>
              <line x1={LEFT} x2={LEFT + inner} y1={y(r)} y2={y(r)} className="grid" />
              <text x={LEFT - 8} y={y(r) + 4} textAnchor="end">{r * 100}%</text>
            </g>
          ))}
          <line x1={LEFT} x2={LEFT + inner} y1={lineY} y2={lineY} className="limit" />
          <text x={LEFT - 8} y={lineY + 4} textAnchor="end" className="strong">{+(rules.accurateBelow * 100).toFixed(1)}%</text>
          {marks.map((s) => (
            <text key={s} x={x(zero + s * match.tickRate)} y={TOP + PLOT + 17} textAnchor={zero + s * match.tickRate > from ? 'middle' : 'start'}>{time(s, step < 1 ? 2 : 0)}</text>
          ))}
          <path d={drawing.line} className="speed" />
          {lanes.map(([name], n) => (
            <g key={name}>
              <text x={LEFT - 8} y={LANES_AT + n * LANE + 12} textAnchor="end">{name}</text>
              <line x1={LEFT} x2={LEFT + inner} y1={LANES_AT + (n + 1) * LANE} y2={LANES_AT + (n + 1) * LANE} className="grid" />
            </g>
          ))}
          {drawing.bars.map((b, n) => (
            <rect key={n} x={x(b.a)} width={Math.max(1.5, x(Math.min(b.b, to)) - x(b.a))} y={LANES_AT + b.lane * LANE + 3} height={LANE - 5} rx={2} className="key" />
          ))}
          {tick >= from && tick <= to && <line x1={x(tick)} x2={x(tick)} y1={TOP} y2={height} className="now" />}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={TOP} y2={height} className="hover" />}
          {fight.shots.map((s) => (
            <g key={s.index}>
              {shotLabel && <text x={x(s.tick)} y={y(s.ratio) - 11} textAnchor="middle" className="strong halo-text">{shotLabel(s)}</text>}
              <Dot cx={x(s.tick)} cy={y(s.ratio)} verdict={s.verdict} />
            </g>
          ))}
        </svg>
      </div>
    </figure>
  )
}

/** Shape carries the verdict as well as colour: dot, cross, triangle. */
function Dot({ cx, cy, verdict }: { cx: number; cy: number; verdict: JudgedShot['verdict'] }) {
  if (verdict === 'accurate') return <circle cx={cx} cy={cy} r={4.5} className="shot accurate" />
  if (verdict === 'air') return <path d={`M${cx} ${cy - 5.5}L${cx + 5.5} ${cy + 4.5}H${cx - 5.5}Z`} className="shot air" />
  return (
    <g>
      <path d={`M${cx - 4.5} ${cy - 4.5}l9 9m0 -9l-9 9`} className="shot moving halo" />
      <path d={`M${cx - 4.5} ${cy - 4.5}l9 9m0 -9l-9 9`} className="shot moving" />
    </g>
  )
}

const Mark = ({ verdict }: { verdict: JudgedShot['verdict'] }) => (
  <svg width="14" height="14" aria-hidden="true">
    <Dot cx={7} cy={7} verdict={verdict} />
  </svg>
)
