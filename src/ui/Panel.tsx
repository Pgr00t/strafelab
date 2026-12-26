import { useEffect, useRef, useState } from 'react'
import { analyse, speedRatio, type JudgedShot, type Analysis } from '../core/analysis'
import { DemoClock } from '../core/follow'
import { unpackMatch } from '../core/pack'
import { Flag, Key, type Match } from '../core/types'
import { readGameState } from '../games/cs2/live'
import { gameById } from '../games/registry'

/** Seconds shown before and after the present. A demo is known in advance, so the next shot can be seen coming. */
const BEFORE_S = 2.6
const AFTER_S = 0.9
const VERDICT_S = 2.5
const TOP = 1.1
const KEYS: [string, number][] = [['W', Key.W], ['A', Key.A], ['S', Key.S], ['D', Key.D], ['Crouch', Key.Crouch], ['Walk', Key.Walk]]

interface Loaded {
  match: Match
  analysis: Analysis
  clock: DemoClock
}
interface View {
  player: number
  tick: number
}

/** The speed graph that sits on top of the game while it plays the demo. */
export function Panel() {
  const loaded = useRef<Loaded | null>(null)
  const watching = useRef<string | null>(null)
  const nudge = useRef(0)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [view, setView] = useState<View | null>(null)
  const [problem, setProblem] = useState('Waiting for the demo to start')

  useEffect(() => {
    const feed = window.strafelabPanel!
    feed.onMatch((packed) => {
      const match = unpackMatch(packed)
      loaded.current = { match, analysis: analyse(match, gameById(match.game).rules), clock: new DemoClock(match) }
    })
    feed.onGame((message) => {
      const l = loaded.current
      if (!l) return
      const state = readGameState(message)
      watching.current = state.watching
      if (state.map && !state.map.endsWith(l.match.map)) return setProblem('CS2 is playing a different map')
      if (!l.clock.observe(state, performance.now())) setProblem(Object.keys(state.positions).length ? 'Finding this moment in the demo' : 'Waiting for the round to start')
    })
    feed.onNudge((ms) => (nudge.current += ms))
    feed.ready()

    let frame = requestAnimationFrame(function step() {
      const l = loaded.current
      const now = l?.clock.now(performance.now()) ?? null
      const player = l ? l.match.players.findIndex((p) => p.id === watching.current) : -1
      if (l && now !== null && player >= 0) {
        const end = l.match.firstTick + l.match.length - 1
        setView({ player, tick: Math.min(end, Math.max(l.match.firstTick, now + (nudge.current / 1000) * l.match.tickRate)) })
      } else setView(null)
      frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    if (view && canvas.current) draw(canvas.current, loaded.current!, view)
  }, [view])

  if (!view) return <div className="panel waiting">{problem}</div>
  const { match, analysis } = loaded.current!
  const { rules } = gameById(match.game)
  const track = match.players[view.player].track
  const i = Math.floor(view.tick) - match.firstTick
  const ratio = speedRatio(track, i)
  const steady = ratio <= rules.accurateBelow && !(track.flags[i] & Flag.Air)
  const last = analysis.shots.findLast((s) => s.player === view.player && s.tick <= view.tick && s.tick > view.tick - VERDICT_S * match.tickRate)

  return (
    <div className="panel">
      <div className="top">
        <span className="who">{match.players[view.player].name}</span>
        <span className={`now ${steady ? 'good' : 'bad'}`}>{Math.round(ratio * 100)}%</span>
      </div>
      <div className={`last ${last && !last.ignoreSpeed ? (last.verdict === 'accurate' ? 'good' : 'bad') : ''}`}>{last ? describe(last) : ''}</div>
      <canvas ref={canvas} />
      <div className="keys">
        {KEYS.map(([name, bit]) => (
          <span key={name} className={track.keys[i] & bit ? 'down' : ''}>{name}</span>
        ))}
      </div>
    </div>
  )
}

function describe(s: JudgedShot) {
  if (s.ignoreSpeed) return `${s.weapon}: speed matters little`
  if (s.verdict === 'air') return `${s.weapon}: fired in the air`
  if (s.verdict === 'accurate') return s.stopToShotMs === null ? `${s.weapon}: accurate` : `${s.weapon}: accurate, ${Math.round(s.stopToShotMs)} ms after slowing down`
  const off = s.offByMs === null ? '' : `, ${Math.round(Math.abs(s.offByMs))} ms too ${s.offByMs < 0 ? 'early' : 'late'}`
  return `${s.weapon}: too fast at ${Math.round(s.ratio * 100)}%${off}`
}

function draw(c: HTMLCanvasElement, { match, analysis }: Loaded, { player, tick }: View) {
  const ratio = devicePixelRatio || 1
  const [w, h] = [c.clientWidth, c.clientHeight]
  if (c.width !== Math.round(w * ratio)) c.width = Math.round(w * ratio)
  if (c.height !== Math.round(h * ratio)) c.height = Math.round(h * ratio)
  const g = c.getContext('2d')!
  g.setTransform(ratio, 0, 0, ratio, 0, 0)
  g.clearRect(0, 0, w, h)

  const { accurateBelow } = gameById(match.game).rules
  const track = match.players[player].track
  const perTick = w / ((BEFORE_S + AFTER_S) * match.tickRate)
  const nowX = BEFORE_S * match.tickRate * perTick
  const x = (t: number) => nowX + (t - tick) * perTick
  const y = (r: number) => 6 + (h - 12) * (1 - Math.min(r, TOP) / TOP)
  const from = Math.max(match.firstTick, Math.floor(tick - BEFORE_S * match.tickRate))
  const to = Math.min(match.firstTick + match.length - 1, Math.ceil(tick + AFTER_S * match.tickRate))

  g.fillStyle = '#58a6ff2e'
  g.fillRect(0, y(accurateBelow), w, h - y(accurateBelow))
  g.strokeStyle = '#58a6ff'
  g.setLineDash([5, 4])
  g.beginPath()
  g.moveTo(0, y(accurateBelow))
  g.lineTo(w, y(accurateBelow))
  g.stroke()
  g.setLineDash([])

  g.lineWidth = 2.5
  g.lineJoin = 'round'
  // What is still to come is drawn fainter.
  for (const [a, b, colour] of [[from, Math.floor(tick) + 1, '#ffffff'], [Math.floor(tick), to, '#ffffff66']] as const) {
    g.strokeStyle = colour
    g.beginPath()
    for (let t = a; t <= Math.min(b, to); t++) g.lineTo(x(t), y(speedRatio(track, t - match.firstTick)))
    g.stroke()
  }
  g.strokeStyle = '#ffffffb0'
  g.lineWidth = 1
  g.beginPath()
  g.moveTo(nowX, 0)
  g.lineTo(nowX, h)
  g.stroke()

  for (const s of analysis.shots) {
    if (s.player !== player || s.tick < from || s.tick > to) continue
    g.globalAlpha = s.tick > tick ? 0.45 : 1
    const [cx, cy] = [x(s.tick), y(s.ratio)]
    g.beginPath()
    if (s.verdict === 'accurate') {
      g.arc(cx, cy, 5, 0, 7)
      g.fillStyle = '#7cc4ff'
      g.fill()
    } else {
      g.moveTo(cx - 5, cy - 5); g.lineTo(cx + 5, cy + 5)
      g.moveTo(cx + 5, cy - 5); g.lineTo(cx - 5, cy + 5)
      g.strokeStyle = '#ff7b7b'
      g.lineWidth = 3
      g.stroke()
    }
  }
  g.globalAlpha = 1
}
