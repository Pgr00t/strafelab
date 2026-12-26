import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Fight, JudgedShot } from '../core/analysis'
import { levelAt, placeOn, type MapFile, type Place } from '../core/maps'
import { Flag, type GameModule, type Match, type Round } from '../core/types'

const HEIGHT = 440
/** How long a bullet's line and a kill message stay up, in seconds of game time. */
const TRACE_S = 0.35
const FEED_S = 5
/** The game's images are made for a dark background, so these stay the same in light mode. */
const COLOR = { a: '#f0883e', b: '#58a6ff', ink: '#ffffff', quiet: '#c9c9c9', halo: '#0d0f12', good: '#7cc4ff', bad: '#ff6b6b', other: '#ffe08a' }

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

type Artwork = { state: 'loading' } | { state: 'none'; why: string } | { state: 'ready'; map: MapFile; images: HTMLImageElement[] }

function useArtwork(game: string, map: string): Artwork {
  const [art, setArt] = useState<Artwork>({ state: 'loading' })
  useEffect(() => {
    let live = true
    const load = async (): Promise<Artwork> => {
      const folder = `./maps/${game}/`
      // A missing file can come back as the app's own page, which fails to parse.
      const index: Record<string, MapFile> | null = await fetch(`${folder}index.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      if (!index) return { state: 'none', why: 'The map images are not downloaded yet. Run "npm run maps", then reload.' }
      const found = index[map.slice(map.lastIndexOf('/') + 1)]
      if (!found) return { state: 'none', why: `There is no official overhead image for ${map}, so only positions are shown.` }
      const images = await Promise.all(
        found.levels.map(async (l) => {
          const img = new Image()
          img.src = folder + l.image
          await img.decode()
          return img
        }),
      )
      return { state: 'ready', map: found, images }
    }
    setArt({ state: 'loading' })
    load()
      .catch((): Artwork => ({ state: 'none', why: 'The map image could not be opened. Run "npm run maps", then reload.' }))
      .then((a) => live && setArt(a))
    return () => {
      live = false
    }
  }, [game, map])
  return art
}

/** Without an image, north is up and one step is one game unit. */
const PLAIN: Place = [1, 0, 0, 0, -1, 0]

const alive = (match: Match, p: number, tick: number) => (match.players[p].track.flags[Math.floor(tick) - match.firstTick] & Flag.Alive) !== 0

interface Props {
  match: Match
  game: GameModule
  player: number
  round: Round
  tick: number
  /** Every player's shots in this round. */
  shots: JudgedShot[]
  sample: boolean
  /** Buttons to change to the 3D view, for games that have one. */
  switcher: ReactNode
}

export function Playback({ match, game, player, round, tick, shots, sample, switcher }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const art = useArtwork(match.game, match.map)
  const [follow, setFollow] = useState(false)
  const [width, setWidth] = useState(600)
  const place = art.state === 'ready' ? art.map.place : PLAIN

  useEffect(() => {
    const o = new ResizeObserver((e) => setWidth(Math.max(280, e[0].contentRect.width)))
    o.observe(canvas.current!.parentElement!)
    return () => o.disconnect()
  }, [])

  /** The part of the map that was played on, so empty edges of the image don't waste space. */
  const played = useMemo(() => {
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity]
    for (const { track: t } of match.players)
      for (let i = 0; i < match.length; i += 8) {
        if (!(t.flags[i] & Flag.Alive)) continue
        const [u, v] = placeOn(place, t.x[i], t.y[i])
        u0 = Math.min(u0, u); u1 = Math.max(u1, u)
        v0 = Math.min(v0, v); v1 = Math.max(v1, v)
      }
    // With few players, much of the map goes unused. Show all of it, so the place is easy to recognise.
    if (art.state === 'ready' && Math.max(u1 - u0, v1 - v0) < 0.6) return { u0: 0, u1: 1, v0: 0, v1: 1 }
    return { u0, u1, v0, v1 }
  }, [match, place, art])

  const kills = useMemo(() => match.kills.filter((k) => k.tick >= round.start && k.tick <= round.end), [match, round])
  const hits = useMemo(() => new Map(match.hits.filter((h) => h.byGun).map((h) => [`${h.attacker}:${h.tick}`, h.victim])), [match])

  useEffect(() => {
    const c = canvas.current!
    const ratio = devicePixelRatio || 1
    if (c.width !== Math.round(width * ratio)) c.width = Math.round(width * ratio)
    if (c.height !== HEIGHT * ratio) c.height = HEIGHT * ratio
    const g = c.getContext('2d')!
    g.setTransform(ratio, 0, 0, ratio, 0, 0)
    g.clearRect(0, 0, width, HEIGHT)

    const now = Math.floor(tick) - match.firstTick
    const next = Math.min(match.length - 1, now + 1)
    const between = tick - Math.floor(tick)
    const stand = (p: number, i = now, j = next, f = between) => {
      const t = match.players[p].track
      const x = t.x[i] + (t.x[j] - t.x[i]) * f
      const y = t.y[i] + (t.y[j] - t.y[i]) * f
      const [u, v] = placeOn(place, x, y)
      const a = (t.yaw[i] / 10) * (Math.PI / 180)
      // Turn the view direction the same way as the map.
      const [du, dv] = [place[0] * Math.cos(a) + place[1] * Math.sin(a), place[3] * Math.cos(a) + place[4] * Math.sin(a)]
      const n = Math.hypot(du, dv) || 1
      return { u, v, z: t.z[i], du: du / n, dv: dv / n }
    }

    const me = stand(player)
    const perUnit = Math.hypot(place[0], place[3])
    const fit = Math.min((width - 60) / (played.u1 - played.u0 || 1), (HEIGHT - 60) / (played.v1 - played.v0 || 1))
    const zoom = follow ? HEIGHT / (game.mapSpan * perUnit) : fit
    const [cu, cv] = follow ? [me.u, me.v] : [(played.u0 + played.u1) / 2, (played.v0 + played.v1) / 2]
    const X = (u: number) => width / 2 + (u - cu) * zoom
    const Y = (v: number) => HEIGHT / 2 + (v - cv) * zoom

    const floor = art.state === 'ready' ? levelAt(art.map.levels, me.z) : 0
    if (art.state === 'ready') g.drawImage(art.images[floor], X(0), Y(0), zoom, zoom)
    const elsewhere = (z: number) => art.state === 'ready' && levelAt(art.map.levels, z) !== floor

    // Where players have died this round.
    for (const k of kills) {
      if (k.tick > tick) break
      const i = k.tick - match.firstTick
      const s = stand(k.victim, i, i, 0)
      const [x, y] = [X(s.u), Y(s.v)]
      g.globalAlpha = elsewhere(s.z) ? 0.35 : 0.85
      g.beginPath()
      g.moveTo(x - 5, y - 5); g.lineTo(x + 5, y + 5)
      g.moveTo(x + 5, y - 5); g.lineTo(x - 5, y + 5)
      g.strokeStyle = COLOR.halo
      g.lineWidth = 5
      g.stroke()
      g.strokeStyle = round.sides[k.victim] === 0 ? COLOR.a : COLOR.b
      g.lineWidth = 2.5
      g.stroke()
    }

    // Bullets, in the direction the shooter was looking. A bullet that hit ends at the player it hit.
    const fade = match.tickRate * TRACE_S
    for (const shot of shots) {
      const age = Math.floor(tick) - shot.tick
      if (age < 0) break
      if (age > fade) continue
      const i = shot.tick - match.firstTick
      const s = stand(shot.player, i, i, 0)
      const victim = hits.get(`${shot.player}:${shot.tick}`)
      const end = victim === undefined ? null : stand(victim, i, i, 0)
      const reach = game.mapSpan * 0.6 * perUnit
      g.globalAlpha = 1 - (age / fade) * 0.85
      g.strokeStyle = shot.player !== player ? COLOR.other : shot.verdict === 'accurate' ? COLOR.good : COLOR.bad
      g.lineWidth = shot.player === player ? 2.5 : 1.5
      g.setLineDash(end ? [] : [6, 4])
      g.beginPath()
      g.moveTo(X(s.u), Y(s.v))
      if (end) g.lineTo(X(end.u), Y(end.v))
      else g.lineTo(X(s.u + s.du * reach), Y(s.v + s.dv * reach))
      g.stroke()
      g.setLineDash([])
      if (end) {
        g.beginPath()
        g.arc(X(end.u), Y(end.v), 13, 0, 7)
        g.stroke()
      }
    }

    g.font = '12px system-ui, sans-serif'
    g.textAlign = 'center'
    // The chosen player is drawn last, on top of everyone else.
    const order = match.players.map((_, p) => p).sort((a, b) => Number(a === player) - Number(b === player))
    for (const p of order) {
      if (round.sides[p] < 0 || !alive(match, p, tick)) continue
      const s = stand(p)
      const [x, y] = [X(s.u), Y(s.v)]
      if (x < -20 || x > width + 20 || y < -20 || y > HEIGHT + 20) continue
      const r = p === player ? 8 : 6
      g.globalAlpha = elsewhere(s.z) ? 0.45 : 1
      g.fillStyle = round.sides[p] === 0 ? COLOR.a : COLOR.b
      const angle = Math.atan2(s.dv, s.du)
      const cone = g.createRadialGradient(x, y, r, x, y, r + 34)
      cone.addColorStop(0, `${g.fillStyle}99`)
      cone.addColorStop(1, `${g.fillStyle}00`)
      const solid = g.fillStyle
      g.fillStyle = cone
      g.beginPath()
      g.moveTo(x, y)
      g.arc(x, y, r + 34, angle - 0.45, angle + 0.45)
      g.fill()
      g.fillStyle = solid
      g.beginPath()
      if (round.sides[p] === 0) g.arc(x, y, r, 0, 7)
      else g.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8)
      g.fill()
      g.strokeStyle = p === player ? COLOR.ink : COLOR.halo
      g.lineWidth = 2
      g.stroke()
      g.lineWidth = 3
      g.strokeStyle = COLOR.halo
      g.fillStyle = p === player ? COLOR.ink : COLOR.quiet
      g.strokeText(match.players[p].name, x, y - r - 7)
      g.fillText(match.players[p].name, x, y - r - 7)
    }
    g.globalAlpha = 1
  }, [match, game, place, art, played, player, round, tick, shots, kills, hits, follow, width])

  const command = sample ? null : game.gotoCommand?.(Math.floor(tick))

  return (
    <figure className="map">
      <figcaption>
        <h2>Match playback</h2>
        {switcher}
        <ul className="legend">
          <li><i className="side-a" /> {game.sideNames[0]}</li>
          <li><i className="side-b" /> {game.sideNames[1]}</li>
        </ul>
        <button aria-pressed={follow} onClick={() => setFollow(!follow)}>
          {follow ? 'Show whole map' : 'Zoom to player'}
        </button>
      </figcaption>
      <div className="screen">
        <canvas ref={canvas} style={{ width, height: HEIGHT }} role="img" aria-label="Players on the map at this moment, seen from above" />
        <MomentLabels match={match} round={round} tick={tick} />
      </div>
      {art.state === 'none' && <p className="hint">{art.why}</p>}
      {command && <GameLink command={command} />}
    </figure>
  )
}

/** The round, its time and the latest kills, laid over a picture of the match. */
export function MomentLabels({ match, round, tick }: { match: Match; round: Round; tick: number }) {
  const feed = match.kills.filter((k) => k.tick >= round.start && k.tick <= tick && tick - k.tick < FEED_S * match.tickRate)
  const who = (p: number) =>
    p < 0 ? <span>The map</span> : <span className={round.sides[p] === 0 ? 'a' : 'b'}>{match.players[p].name}</span>
  return (
    <>
      <p className="when">
        <strong>Round {round.number}</strong> {clock((tick - round.start) / match.tickRate)}
      </p>
      <ul className="feed">
        {feed.map((k) => (
          <li key={`${k.tick}:${k.victim}`}>
            {who(k.attacker)} {k.weapon}{k.head ? ', headshot' : ''} {who(k.victim)}
          </li>
        ))}
      </ul>
    </>
  )
}

/** The game itself shows the moment with its own graphics. */
function GameLink({ command }: { command: string }) {
  const [copied, setCopied] = useState('')
  return (
    <p className="hint goto">
      To see this moment in the game itself, open the demo there and enter <code>{command}</code> in the console.
      <button onClick={() => navigator.clipboard.writeText(command).then(() => setCopied(command), () => {})}>{copied === command ? 'Copied' : 'Copy'}</button>
    </p>
  )
}

interface BarProps {
  match: Match
  player: number
  round: Round
  fights: Fight[]
  shots: JudgedShot[]
  span: (f: Fight) => { from: number; to: number }
  tick: number
  onSeek: (t: number) => void
}

/** The whole round on one line, with the player's fights, their shots and every kill. */
export function RoundBar({ match, player, round, fights, shots, span, tick, onSeek }: BarProps) {
  const at = (t: number) => `${((t - round.start) / (round.end - round.start || 1)) * 100}%`
  const time = clock((tick - round.start) / match.tickRate)
  return (
    <div className="bar">
      <span>{time}</span>
      <div>
        <svg width="100%" height="30" aria-hidden="true">
          <rect y="13" width="100%" height="4" rx="2" className="rail" />
          {fights.filter((f) => f.round === round.number).map((f) => {
            const { from, to } = span(f)
            return <rect key={f.start} x={at(from)} y="7" width={`${((to - from) / (round.end - round.start || 1)) * 100}%`} height="16" rx="3" className="part" />
          })}
          {shots.map((s) => (
            <line key={s.index} x1={at(s.tick)} x2={at(s.tick)} y1="9" y2="21" className={s.verdict === 'accurate' ? 'good' : 'bad'} />
          ))}
          {match.kills.filter((k) => k.tick >= round.start && k.tick <= round.end).map((k) => (
            <circle key={`${k.tick}:${k.victim}`} cx={at(k.tick)} cy="3.5" r="3" className={k.attacker === player || k.victim === player ? 'kill mine' : 'kill'} />
          ))}
          <line x1={at(tick)} x2={at(tick)} y1="0" y2="30" className="head" />
        </svg>
        <input type="range" min={round.start} max={round.end} value={Math.floor(tick)} aria-label="Moment in the round" aria-valuetext={time} onChange={(e) => onSeek(Number(e.target.value))} />
      </div>
      <span>{clock((round.end - round.start) / match.tickRate)}</span>
      <small>Shaded: this player's fights. Dots: kills.</small>
    </div>
  )
}
