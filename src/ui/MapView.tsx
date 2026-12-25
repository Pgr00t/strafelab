import { useEffect, useMemo, useRef, useState } from 'react'
import type { JudgedShot } from '../core/analysis'
import { Flag, type Match } from '../core/types'
import { alive } from './Review'

const CELL = 24

/** The floor plan is drawn from where players walked, so any map works without artwork. */
function footprint(match: Match) {
  const cells = new Set<number>()
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const { track: t } of match.players)
    for (let i = 0; i < match.length; i += 4) {
      if (!(t.flags[i] & Flag.Alive) || t.flags[i] & Flag.Air) continue
      const cx = Math.floor(t.x[i] / CELL)
      const cy = Math.floor(t.y[i] / CELL)
      cells.add((cx + 2048) * 4096 + cy + 2048)
      x0 = Math.min(x0, t.x[i]); x1 = Math.max(x1, t.x[i])
      y0 = Math.min(y0, t.y[i]); y1 = Math.max(y1, t.y[i])
    }
  return { cells: [...cells].map((c) => [(Math.floor(c / 4096) - 2048) * CELL, ((c % 4096) - 2048) * CELL] as const), x0, x1, y0, y1 }
}

interface Props {
  match: Match
  player: number
  round: number
  tick: number
  shots: JudgedShot[]
  sideNames: [string, string]
  mapSpan: number
}

export function MapView({ match, player, round, tick, shots, sideNames, mapSpan }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const plan = useMemo(() => footprint(match), [match])
  const [whole, setWhole] = useState(false)
  const [width, setWidth] = useState(600)
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const height = 360
  const sides = match.rounds.find((r) => r.number === round)!.sides

  useEffect(() => {
    const o = new ResizeObserver((e) => setWidth(Math.max(280, e[0].contentRect.width)))
    o.observe(canvas.current!.parentElement!)
    const q = matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setDark(q.matches)
    q.addEventListener('change', onChange)
    return () => {
      o.disconnect()
      q.removeEventListener('change', onChange)
    }
  }, [])

  useEffect(() => {
    const c = canvas.current!
    const ratio = devicePixelRatio || 1
    if (c.width !== width * ratio) c.width = width * ratio
    if (c.height !== height * ratio) c.height = height * ratio
    const g = c.getContext('2d')!
    const css = getComputedStyle(c)
    const color = (n: string) => css.getPropertyValue(n).trim()
    g.setTransform(ratio, 0, 0, ratio, 0, 0)
    g.clearRect(0, 0, width, height)

    const at = (p: number) => {
      const t = match.players[p].track
      const i = Math.floor(tick) - match.firstTick
      const j = Math.min(match.length - 1, i + 1)
      const f = tick - Math.floor(tick)
      return { x: t.x[i] + (t.x[j] - t.x[i]) * f, y: t.y[i] + (t.y[j] - t.y[i]) * f, yaw: (t.yaw[i] / 10) * (Math.PI / 180) }
    }
    const me = at(player)
    const span = whole ? Math.max((plan.x1 - plan.x0) / (width - 40), (plan.y1 - plan.y0) / (height - 40)) : mapSpan / height
    const [cx, cy] = whole ? [(plan.x0 + plan.x1) / 2, (plan.y0 + plan.y1) / 2] : [me.x, me.y]
    const X = (v: number) => width / 2 + (v - cx) / span
    const Y = (v: number) => height / 2 - (v - cy) / span

    g.fillStyle = color('--floor')
    const s = CELL / span + 0.6
    for (const [px, py] of plan.cells) {
      const sx = X(px)
      const sy = Y(py) - s
      if (sx > -s && sx < width && sy > -s && sy < height) g.fillRect(sx, sy, s, s)
    }

    // The bullets fired so far, as short lines in the direction the player was looking.
    for (const shot of shots) {
      const age = tick - shot.tick
      if (age < 0 || age > match.tickRate * 0.6) continue
      const t = match.players[shot.player].track
      const i = shot.tick - match.firstTick
      const a = (t.yaw[i] / 10) * (Math.PI / 180)
      g.globalAlpha = 1 - age / (match.tickRate * 0.6)
      g.strokeStyle = color(shot.verdict === 'accurate' ? '--accurate' : '--bad')
      g.lineWidth = 2
      g.beginPath()
      g.moveTo(X(t.x[i]), Y(t.y[i]))
      g.lineTo(X(t.x[i] + Math.cos(a) * 900), Y(t.y[i] + Math.sin(a) * 900))
      g.stroke()
    }
    g.globalAlpha = 1

    g.font = '12px system-ui, sans-serif'
    g.textAlign = 'center'
    for (let p = 0; p < match.players.length; p++) {
      if (sides[p] < 0 || (p !== player && !alive(match, p, tick))) continue
      const pos = at(p)
      const px = X(pos.x)
      const py = Y(pos.y)
      if (px < -20 || px > width + 20 || py < -20 || py > height + 20) continue
      const r = p === player ? 8 : 6
      g.strokeStyle = g.fillStyle = color(sides[p] === 0 ? '--side-a' : '--side-b')
      g.lineWidth = 2.5
      g.beginPath()
      g.moveTo(px, py)
      g.lineTo(px + Math.cos(pos.yaw) * (r + 9), py - Math.sin(pos.yaw) * (r + 9))
      g.stroke()
      g.beginPath()
      if (sides[p] === 0) g.arc(px, py, r, 0, 7)
      else g.rect(px - r * 0.9, py - r * 0.9, r * 1.8, r * 1.8)
      g.fill()
      g.strokeStyle = color(p === player ? '--ink' : '--surface')
      g.lineWidth = 2
      g.stroke()
      g.lineWidth = 3
      g.strokeStyle = color('--surface')
      g.fillStyle = color(p === player ? '--ink' : '--quiet')
      g.strokeText(match.players[p].name, px, py - r - 8)
      g.fillText(match.players[p].name, px, py - r - 8)
    }
  }, [match, plan, player, sides, tick, shots, whole, width, dark, mapSpan])

  return (
    <figure className="map">
      <figcaption>
        <h2>Positions</h2>
        <ul className="legend">
          <li><i className="side-a" /> {sideNames[0]}</li>
          <li><i className="side-b" /> {sideNames[1]}</li>
        </ul>
        <button aria-pressed={whole} onClick={() => setWhole(!whole)}>
          {whole ? 'Follow player' : 'Show whole map'}
        </button>
      </figcaption>
      <div>
        <canvas ref={canvas} style={{ width, height }} role="img" aria-label="Player positions seen from above" />
      </div>
    </figure>
  )
}
