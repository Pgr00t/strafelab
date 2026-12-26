import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { JudgedShot } from '../core/analysis'
import { readMesh, type MapMesh } from '../core/mesh'
import { Flag, type GameModule, type Match, type Round } from '../core/types'
import { MomentLabels } from './Playback'
import type { Group } from 'three'
import { isAlive, loadTextured, Scene, type Camera, type Moment } from './scene'

const CAMERAS: { id: Camera; label: string }[] = [
  { id: 'eyes', label: "Player's eyes" },
  { id: 'behind', label: 'Behind' },
  { id: 'free', label: 'Free camera' },
]
/** Degrees per pixel of drag. */
const DRAG = 0.2
/** Free camera speed, in game units per second. */
const FLY = 700
const FLY_FAST = 2200
const FLY_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight']

type Shape = { state: 'loading' } | { state: 'none'; why: string } | { state: 'ready'; mesh: MapMesh; textured: Group | null }

function useShape(match: Match): Shape {
  const [shape, setShape] = useState<Shape>({ state: 'loading' })
  useEffect(() => {
    let live = true
    const name = match.map.slice(match.map.lastIndexOf('/') + 1)
    const load = async (): Promise<Shape> => {
      const folder = `./maps/${match.game}/3d/`
      // A missing file can come back as the app's own page, which fails to parse.
      const index: { maps: string[] } | null = await fetch(`${folder}index.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      if (!index) return { state: 'none', why: 'The 3D maps are not downloaded yet. Run "npm run maps", then reload.' }
      if (!index.maps.includes(name)) return { state: 'none', why: `There is no 3D version of ${name}. Switch to Map to see this match from above.` }
      const res = await fetch(`${folder}${name}.mesh`)
      const mesh = readMesh(await res.arrayBuffer())
      const pretty = `./maps/${match.game}/textured/`
      const own: { maps: string[] } | null = await fetch(`${pretty}index.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      // A textured map that won't open is no reason to show nothing.
      const textured = own?.maps.includes(name) ? await loadTextured(`${pretty}${name}.glb`).catch(() => null) : null
      return { state: 'ready', mesh, textured }
    }
    setShape({ state: 'loading' })
    load()
      .catch((): Shape => ({ state: 'none', why: 'The 3D map could not be opened. Run "npm run maps", then reload.' }))
      .then((s) => live && setShape(s))
    return () => {
      live = false
    }
  }, [match])
  return shape
}

interface Props {
  match: Match
  game: GameModule
  player: number
  round: Round
  tick: number
  shots: JudgedShot[]
  switcher: ReactNode
}

export default function View3D({ match, game, player, round, tick, shots, switcher }: Props) {
  const figure = useRef<HTMLElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<Scene | null>(null)
  const shape = useShape(match)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [camera, setCamera] = useState<Camera>('eyes')
  const [through, setThrough] = useState(false)
  const [other, setOther] = useState<number | null>(null)
  const [size, setSize] = useState({ width: 600, height: 440 })
  const watched = other !== null && round.sides[other] >= 0 ? other : player

  // Picking another player for the graph moves the camera to them too.
  useEffect(() => setOther(null), [player])

  useEffect(() => {
    const box = canvas.current!.parentElement!
    const o = new ResizeObserver(() => setSize({ width: Math.max(280, box.clientWidth), height: box.clientHeight }))
    o.observe(box)
    return () => o.disconnect()
  }, [])

  useEffect(() => {
    if (shape.state !== 'ready') return
    try {
      scene.current = new Scene(canvas.current!, match, shape.mesh, shape.textured)
    } catch {
      setFailed(true)
      return
    }
    setReady(true)
    return () => {
      scene.current?.dispose()
      scene.current = null
      setReady(false)
    }
  }, [shape, match])

  const moment: Moment = { tick, round, shots, player, watched, camera, through }
  const latest = useRef(moment)
  latest.current = moment
  useEffect(() => {
    scene.current?.resize(size.width, size.height)
  }, [ready, size])
  useEffect(() => {
    scene.current?.draw(latest.current)
  }, [ready, size, tick, round, shots, player, watched, camera, through])

  // The free camera flies while its keys are held.
  const held = useRef(new Set<string>())
  const frame = useRef(0)
  const fly = () => {
    let last = performance.now()
    const step = (now: number) => {
      const keys = held.current
      const far = (Math.max(0, now - last) / 1000) * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? FLY_FAST : FLY)
      last = now
      const way = (plus: string, minus: string) => (Number(keys.has(plus)) - Number(keys.has(minus))) * far
      scene.current?.move(way('KeyW', 'KeyS'), way('KeyD', 'KeyA'), way('KeyE', 'KeyQ'))
      scene.current?.draw(latest.current)
      frame.current = [...keys].some((k) => !k.startsWith('Shift')) ? requestAnimationFrame(step) : 0
    }
    frame.current = requestAnimationFrame(step)
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  const onKeyDown = (e: KeyboardEvent) => {
    if (!FLY_KEYS.includes(e.code) || e.metaKey || e.ctrlKey || e.altKey) return
    held.current.add(e.code)
    if (camera !== 'free') setCamera('free')
    if (!frame.current && !e.code.startsWith('Shift')) fly()
  }
  const onDrag = (e: PointerEvent) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    if (camera !== 'free') setCamera('free')
    scene.current?.look(e.movementX * DRAG, e.movementY * DRAG)
    if (camera === 'free') scene.current?.draw(latest.current)
  }

  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen()
    else figure.current!.requestFullscreen().catch(() => {})
    // Space should play the match, not press this button again.
    canvas.current!.focus()
  }

  const alive = isAlive(match, watched, tick)
  const { track } = match.players[watched]
  const i = Math.floor(tick) - match.firstTick
  const speed = track.speed[i] / 10
  const steady = speed <= track.topSpeed[i] * game.rules.accurateBelow && !(track.flags[i] & Flag.Air)
  /** How white a flashbang has turned the screen. It holds, then fades. */
  const white = useMemo(() => {
    let most = 0
    for (const b of match.blinds ?? []) {
      const left = b.tick + b.seconds * match.tickRate - tick
      if (b.player === watched && b.tick <= tick && left > 0) most = Math.max(most, Math.min(1, left / (b.seconds * match.tickRate * 0.6)))
    }
    return most
  }, [match, watched, tick])
  const inEyes = camera === 'eyes'
  const why = failed ? "This browser can't draw 3D. Switch to Map to see this match from above." : shape.state === 'none' ? shape.why : ''

  return (
    <figure className="map three" ref={figure}>
      <figcaption>
        <h2>Match playback</h2>
        {switcher}
        <ul className="legend">
          <li><i className="side-a" /> {game.sideNames[0]}</li>
          <li><i className="side-b" /> {game.sideNames[1]}</li>
        </ul>
        <button onClick={toggleFull}>Full screen</button>
      </figcaption>
      <div className="cameras">
        <div className="rates" role="group" aria-label="Camera">
          {CAMERAS.map((c) => (
            <button key={c.id} className={c.id === camera ? 'on' : ''} aria-pressed={c.id === camera} onClick={() => setCamera(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        <label>
          <span>Watch</span>
          <select value={watched} onChange={(e) => { setOther(Number(e.target.value)); if (camera === 'free') setCamera('eyes') }}>
            {match.players.map((p, i) => round.sides[i] >= 0 && (
              <option key={p.id} value={i}>
                {p.name} ({game.sideNames[round.sides[i]]}{isAlive(match, i, tick) ? '' : ', dead'})
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={through} onChange={(e) => setThrough(e.target.checked)} />
          See through walls
        </label>
      </div>
      <div className="screen">
        <canvas
          ref={canvas}
          tabIndex={0}
          role="img"
          aria-label="The match in 3D at this moment. Drag to look around, W A S D to fly."
          onKeyDown={onKeyDown}
          onKeyUp={(e) => held.current.delete(e.code)}
          onBlur={() => held.current.clear()}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={onDrag}
        />
        {inEyes && alive && <div className="flashed" style={{ opacity: white }} />}
        {ready && inEyes && alive && <i className={steady ? 'aim steady' : 'aim'} />}
        {ready && camera !== 'free' && (
          <p className="speedo">
            {alive ? <>{match.players[watched].name}, speed <strong className={steady ? 'steady' : 'unsteady'}>{Math.round(speed)}</strong>: {steady ? 'steady enough to shoot' : 'too fast to shoot straight'}</> : `${match.players[watched].name} is dead. This is where they fell.`}
          </p>
        )}
        <MomentLabels match={match} round={round} tick={tick} />
        {!ready && <p className="waiting">{why || 'Loading the 3D map'}</p>}
      </div>
      <p className="hint">Drag the picture to look around, then fly with W A S D, Q and E. Hold Shift to go faster. Space plays.</p>
    </figure>
  )
}
