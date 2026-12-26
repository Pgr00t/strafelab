import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { JudgedShot } from '../core/analysis'
import { viewToGame } from '../core/axes'
import type { MapMesh } from '../core/mesh'
import { Flag, type Effect, type Match, type Round } from '../core/types'

export type Camera = 'eyes' | 'behind' | 'free'

/** Everything the picture depends on, apart from where the free camera is. */
export interface Moment {
  tick: number
  round: Round
  /** Every player's shots in this round. */
  shots: JudgedShot[]
  /** The player the graph is about. */
  player: number
  /** The player the camera follows. */
  watched: number
  camera: Camera
  /** Show players behind walls. */
  through: boolean
}

const RAD = Math.PI / 180
/** Eye heights and body heights in game units. */
const EYES = { standing: 64, crouched: 46 }
/** CS2's field of view is 90 degrees across on a 4:3 screen, and 40 at a sniper's first zoom. */
const upright = (across: number) => (2 * Math.atan(Math.tan((across / 2) * RAD) * 0.75)) / RAD
const VIEW = { normal: upright(90), scoped: upright(40) }
const CROUCH_S = 0.15
const TRACE_S = 0.35
const SMOKE_RADIUS = 144
const FIRE_RADIUS = 120
const POP_S = 0.25
/** The fallen stay up this long, so the shot that killed them still shows its target. */
const FALL_S = 0.3
const FAR = 12000
const EDGE_ANGLE = 32
const COLOR = { a: 0xf0883e, b: 0x58a6ff, good: 0x7cc4ff, bad: 0xff6b6b, other: 0xffe08a, dead: 0x7d7f85, sky: 0xa9bccb }

const X = new THREE.Vector3(1, 0, 0)

export const lookAlong = (pitch: number, yaw: number) => {
  const [p, y] = [pitch * RAD, yaw * RAD]
  return new THREE.Vector3(Math.cos(p) * Math.cos(y), Math.cos(p) * Math.sin(y), -Math.sin(p))
}

/** The short way round between two angles in degrees. */
export const turn = (from: number, to: number, f: number) => from + ((((to - from) % 360) + 540) % 360 - 180) * f

export interface Stance {
  feet: THREE.Vector3
  pitch: number
  yaw: number
  eyes: number
}

/** Where a player stands and looks, smoothly between two ticks. */
export function stanceAt(match: Match, player: number, tick: number): Stance {
  const t = match.players[player].track
  const last = match.length - 1
  const i = Math.min(last, Math.max(0, Math.floor(tick) - match.firstTick))
  const j = Math.min(last, i + 1)
  const f = tick - Math.floor(tick)
  const mix = (a: Int16Array) => a[i] + (a[j] - a[i]) * f
  // The file only says crouched or not, so ease between the two heights.
  const reach = Math.round((match.tickRate * CROUCH_S) / 2)
  let crouched = 0
  for (let k = -reach; k <= reach; k++) crouched += t.flags[Math.min(last, Math.max(0, i + k))] & Flag.Crouched ? 1 : 0
  return {
    feet: new THREE.Vector3(mix(t.x), mix(t.y), mix(t.z)),
    pitch: t.pitch ? mix(t.pitch) / 10 : 0,
    yaw: turn(t.yaw[i] / 10, t.yaw[j] / 10, f),
    eyes: EYES.standing + ((EYES.crouched - EYES.standing) * crouched) / (reach * 2 + 1),
  }
}

export const isAlive = (match: Match, player: number, tick: number) =>
  (match.players[player].track.flags[Math.min(match.length - 1, Math.max(0, Math.floor(tick) - match.firstTick))] & Flag.Alive) !== 0

/** The tick to stand at: now, or the last moment before this player died. */
export function lastAlive(match: Match, player: number, round: Round, tick: number): number {
  if (isAlive(match, player, tick)) return tick
  let t = Math.floor(tick)
  while (t > round.start && !isAlive(match, player, t)) t--
  return t
}

interface Body {
  group: THREE.Group
  top: THREE.Group
  legs: THREE.Mesh
  gun: THREE.Group
  label: THREE.Sprite
  skin: THREE.MeshLambertMaterial
  ghost: THREE.MeshBasicMaterial
  ghosts: THREE.Mesh[]
}

/** Draws one match in 3D. The map's shape comes from the game, the figures are plain stand-ins. */
export class Scene {
  readonly camera = new THREE.PerspectiveCamera(VIEW.normal, 1, 3, FAR)
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly walls: MeshBVH
  private readonly bodies: Body[]
  private readonly passing = new THREE.Group()
  private readonly ends = new Map<JudgedShot, THREE.Vector3>()
  private readonly hits: Map<string, number>
  private readonly shapes = {
    tracer: new THREE.CylinderGeometry(1, 1, 1, 6).rotateZ(-Math.PI / 2),
    ball: new THREE.SphereGeometry(1, 32, 20),
    disc: new THREE.CylinderGeometry(1, 1, 1, 40).rotateX(Math.PI / 2),
  }
  private readonly free = { at: new THREE.Vector3(), pitch: 0, yaw: 0 }

  constructor(canvas: HTMLCanvasElement, private readonly match: Match, map: MapMesh, textured: THREE.Group | null) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.camera.up.set(0, 0, 1)
    this.scene.background = new THREE.Color(COLOR.sky)
    this.scene.fog = new THREE.Fog(COLOR.sky, 2500, 9000)
    // Real textures are darker than the plain colours.
    const bright = textured ? 1.35 : 1
    this.scene.add(new THREE.HemisphereLight(0xe9f0f6, 0xb09c82, 2.6 * bright))
    const sun = new THREE.DirectionalLight(0xfff0d8, 1.9 * bright)
    sun.position.set(0.45, 0.8, 1.1)
    this.scene.add(sun, this.passing)

    const shape = new THREE.BufferGeometry()
    shape.setAttribute('position', new THREE.BufferAttribute(map.positions, 3))
    shape.setIndex(new THREE.BufferAttribute(map.triangles, 1))
    this.walls = new MeshBVH(shape)
    if (textured) this.scene.add(textured)
    else this.scene.add(...plainMap(shape))

    this.hits = new Map(match.hits.filter((h) => h.byGun).map((h) => [`${h.attacker}:${h.tick}`, h.victim]))
    this.bodies = match.players.map((p) => makeBody(p.name))
    for (const b of this.bodies) this.scene.add(b.group)
  }

  resize(width: number, height: number) {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2))
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
  }

  /** Turns the free camera by a drag, in degrees. */
  look(right: number, down: number) {
    this.free.yaw -= right
    this.free.pitch = Math.max(-89, Math.min(89, this.free.pitch + down))
  }

  /** Moves the free camera, in game units. */
  move(forward: number, right: number, up: number) {
    const ahead = lookAlong(this.free.pitch, this.free.yaw)
    const side = lookAlong(0, this.free.yaw - 90)
    this.free.at.addScaledVector(ahead, forward).addScaledVector(side, right)
    this.free.at.z += up
  }

  draw(m: Moment) {
    const { match } = this
    this.place(m)
    match.players.forEach((_, p) => this.pose(p, m))
    this.clearPassing()
    for (const e of match.effects ?? []) this.effect(e, m.tick)
    const fade = match.tickRate * TRACE_S
    for (const shot of m.shots) {
      const age = Math.floor(m.tick) - shot.tick
      if (age < 0) break
      if (age <= fade) this.tracer(shot, m, 1 - age / fade)
    }
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.clearPassing()
    this.scene.traverse((o) => {
      const { geometry, material } = o as THREE.Mesh
      geometry?.dispose()
      for (const one of [material].flat()) {
        ;(one as THREE.SpriteMaterial | undefined)?.map?.dispose()
        one?.dispose()
      }
    })
    Object.values(this.shapes).forEach((s) => s.dispose())
    this.renderer.dispose()
  }

  private place(m: Moment) {
    const { camera, free } = this
    let zoom = VIEW.normal
    if (m.camera !== 'free') {
      const tick = lastAlive(this.match, m.watched, m.round, m.tick)
      const s = stanceAt(this.match, m.watched, tick)
      const ahead = lookAlong(s.pitch, s.yaw)
      const eye = s.feet.clone().setZ(s.feet.z + s.eyes)
      if (m.camera === 'behind') {
        const over = eye.clone().setZ(eye.z + 22)
        const back = ahead.clone().negate()
        const wall = this.walls.raycastFirst(new THREE.Ray(over, back), THREE.DoubleSide)
        camera.position.copy(over).addScaledVector(back, Math.max(10, Math.min(120, (wall?.distance ?? Infinity) - 8)))
      } else {
        camera.position.copy(eye)
        const { flags } = this.match.players[m.watched].track
        if (flags[Math.floor(tick) - this.match.firstTick] & Flag.Scoped) zoom = VIEW.scoped
      }
      // Switching to the free camera carries on from here.
      free.at.copy(camera.position)
      free.pitch = s.pitch
      free.yaw = s.yaw
    } else camera.position.copy(free.at)
    camera.lookAt(camera.position.clone().add(lookAlong(free.pitch, free.yaw)))
    camera.fov = zoom
    camera.updateProjectionMatrix()
  }

  private pose(p: number, m: Moment) {
    const body = this.bodies[p]
    const side = m.round.sides[p]
    const last = lastAlive(this.match, p, m.round, m.tick)
    const alive = m.tick - last <= FALL_S * this.match.tickRate
    const s = stanceAt(this.match, p, last)
    // The watched player's own body would block the picture, in their eyes or with their back to a wall.
    const inTheWay = p === m.watched && m.camera !== 'free' && alive && this.camera.position.distanceTo(s.feet.clone().setZ(s.feet.z + s.eyes)) < 40
    body.group.visible = side >= 0 && !inTheWay
    if (!body.group.visible) return
    const color = side === 0 ? COLOR.a : COLOR.b
    body.skin.color.set(alive ? color : COLOR.dead)
    body.ghost.color.set(color)
    for (const g of body.ghosts) g.visible = m.through && alive
    const squash = (s.eyes - 18) / (EYES.standing - 18)
    body.legs.scale.z = squash
    body.top.position.z = s.eyes - EYES.standing
    body.gun.rotation.set(0, alive ? s.pitch * RAD : 0, 0)
    body.group.position.copy(s.feet)
    body.group.rotation.set(0, 0, s.yaw * RAD)
    if (!alive) {
      // The fallen lie on their back where they died.
      body.group.rotateY(-Math.PI / 2)
      body.group.position.z = this.floorUnder(s.feet) + 9
    }
    body.label.visible = alive && !(m.camera === 'behind' && p === m.watched)
    body.label.material.depthTest = !m.through
    const distance = this.camera.position.distanceTo(s.feet)
    const size = Math.max(2, distance * Math.tan((this.camera.fov / 2) * RAD) * 0.065)
    body.label.scale.set(size * body.label.userData.ratio, size, 1)
  }

  private floorUnder(feet: THREE.Vector3) {
    const hit = this.walls.raycastFirst(new THREE.Ray(feet.clone().setZ(feet.z + 30), new THREE.Vector3(0, 0, -1)), THREE.DoubleSide)
    return hit ? hit.point.z : feet.z
  }

  private tracer(shot: JudgedShot, m: Moment, strength: number) {
    const s = stanceAt(this.match, shot.player, shot.tick)
    const eye = s.feet.clone().setZ(s.feet.z + s.eyes)
    const [pitch, yaw] = this.match.shots[shot.index].aim ?? [s.pitch, s.yaw]
    const ahead = lookAlong(pitch, yaw)
    const victim = this.hits.get(`${shot.player}:${shot.tick}`)
    let end = this.ends.get(shot)
    if (!end) {
      const wall = this.walls.raycastFirst(new THREE.Ray(eye, ahead), THREE.DoubleSide)
      let reach = wall?.distance ?? 4000
      if (victim !== undefined) reach = stanceAt(this.match, victim, shot.tick).feet.setZ(0).distanceTo(eye.clone().setZ(0)) / Math.max(0.05, Math.hypot(ahead.x, ahead.y))
      end = eye.clone().addScaledVector(ahead, reach)
      this.ends.set(shot, end)
    }
    // Seen from the shooter's own eyes, the line starts further out so it doesn't cover the picture.
    const own = m.camera === 'eyes' && shot.player === m.watched
    const from = eye.clone().addScaledVector(ahead, own ? 70 : 34).addScaledVector(lookAlong(0, yaw - 90), own ? 9 : 5)
    from.z -= own ? 12 : 10
    const color = shot.player !== m.player ? COLOR.other : shot.verdict === 'accurate' ? COLOR.good : COLOR.bad
    const along = end.clone().sub(from)
    const line = new THREE.Mesh(this.shapes.tracer, glow(color, strength))
    line.position.copy(from).addScaledVector(along, 0.5)
    line.quaternion.setFromUnitVectors(X, along.clone().normalize())
    line.scale.set(along.length(), 0.45, 0.45)
    const mark = new THREE.Mesh(this.shapes.ball, glow(victim === undefined ? color : 0xffffff, strength))
    mark.position.copy(end)
    mark.scale.setScalar(victim === undefined ? 2.5 : 4)
    this.passing.add(line, mark)
  }

  private effect(e: Effect, tick: number) {
    const { tickRate } = this.match
    const age = (tick - e.tick) / tickRate
    const left = (e.until - tick) / tickRate
    const add = (shape: THREE.BufferGeometry, material: THREE.Material, size: [number, number, number], lift: number) => {
      const mesh = new THREE.Mesh(shape, material)
      mesh.position.set(e.x, e.y, e.z + lift)
      mesh.scale.set(...size)
      this.passing.add(mesh)
    }
    if (age < 0) return
    if (e.kind === 'smoke' && left > 0) {
      const r = SMOKE_RADIUS * Math.min(1, 0.3 + age * 0.9)
      const thick = Math.min(1, age * 2, left / 2) * 0.96
      const smoke = new THREE.MeshLambertMaterial({ color: 0xc9ccd0, transparent: true, opacity: thick, side: THREE.DoubleSide, emissive: 0x55585c })
      add(this.shapes.ball, smoke, [r, r, r * 0.85], r * 0.45)
      // From inside, the walls of the ball alone would leave the middle clear.
      const inside = this.camera.position.distanceTo(new THREE.Vector3(e.x, e.y, e.z + r * 0.45)) < r
      if (inside) {
        const fog = new THREE.Mesh(this.shapes.ball, new THREE.MeshBasicMaterial({ color: 0xb6b9bd, transparent: true, opacity: thick, side: THREE.BackSide, depthTest: false }))
        fog.position.copy(this.camera.position)
        fog.scale.setScalar(20)
        fog.renderOrder = 5
        this.passing.add(fog)
      }
    } else if (e.kind === 'fire' && left > 0) {
      const r = FIRE_RADIUS * Math.min(1, 0.35 + age * 0.5)
      add(this.shapes.disc, glow(0xff7a1a, 0.55 * Math.min(1, left * 2)), [r, r, 14], 7)
    } else if (age <= POP_S && (e.kind === 'flash' || e.kind === 'blast')) {
      const r = (e.kind === 'flash' ? 40 : 110) * (0.4 + age / POP_S)
      add(this.shapes.ball, glow(e.kind === 'flash' ? 0xffffff : 0xffb35c, 1 - age / POP_S), [r, r, r], 0)
    }
  }

  private clearPassing() {
    for (const o of this.passing.children) ((o as THREE.Mesh).material as THREE.Material).dispose()
    this.passing.clear()
  }
}

const glow = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false })

/** Opens a map exported from the player's own CS2, textures included. */
export async function loadTextured(url: string): Promise<THREE.Group> {
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url)
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    const from = o.material as THREE.MeshStandardMaterial
    if (from.map) from.map.anisotropy = 8
    // The game's baked light isn't exported, so plain daylight from the scene stands in for it.
    o.material = new THREE.MeshLambertMaterial({
      map: from.map, color: from.color, side: from.side, transparent: from.transparent, opacity: from.opacity, alphaTest: from.alphaTest,
      depthWrite: from.depthWrite, vertexColors: from.vertexColors,
      // Decals lie exactly on a wall and would flicker without a nudge.
      polygonOffset: from.transparent, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    })
    from.dispose()
  })
  const group = new THREE.Group()
  group.matrixAutoUpdate = false
  group.matrix.copy(viewToGame)
  group.add(scene)
  return group
}

/** The collision shape itself. Without textures, corners are hard to tell apart, so sharp ones get a thin line. */
function plainMap(shape: THREE.BufferGeometry): THREE.Object3D[] {
  const lines = new THREE.LineBasicMaterial({ color: 0x2b2620, transparent: true, opacity: 0.4 })
  return [new THREE.Mesh(shape, stone()), new THREE.LineSegments(new THREE.EdgesGeometry(shape, EDGE_ANGLE), lines)]
}

/** The map file holds shapes only, so surfaces are coloured by which way they face. */
function stone() {
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, side: THREE.DoubleSide })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlace;')
      .replace(
        '#include <color_fragment>',
        `vec3 faces = normalize(cross(dFdx(vPlace), dFdy(vPlace)));
        float flatness = smoothstep(0.6, 0.85, abs(faces.z));
        diffuseColor.rgb = mix(vec3(0.66, 0.57, 0.45), vec3(0.40, 0.39, 0.37), flatness);`,
      )
  }
  return material
}

function makeBody(name: string): Body {
  const group = new THREE.Group()
  const top = new THREE.Group()
  const skin = new THREE.MeshLambertMaterial()
  const dark = new THREE.MeshLambertMaterial({ color: 0x23262b })
  const ghost = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthFunc: THREE.GreaterDepth, depthWrite: false })
  const ghosts: THREE.Mesh[] = []
  const part = (parent: THREE.Object3D, shape: THREE.BufferGeometry, material: THREE.Material, at: [number, number, number]) => {
    const mesh = new THREE.Mesh(shape, material)
    mesh.position.set(...at)
    const behind = new THREE.Mesh(shape, ghost)
    behind.renderOrder = 4
    mesh.add(behind)
    ghosts.push(behind)
    parent.add(mesh)
    return mesh
  }
  const standing = (radius: number, length: number) => new THREE.CapsuleGeometry(radius, length, 6, 14).rotateX(Math.PI / 2)

  // Legs hang from a hip that the crouch squashes towards the floor.
  const legs = new THREE.CapsuleGeometry(4.6, 26, 6, 12).rotateX(Math.PI / 2)
  const pair = legs.clone().translate(0, 5.5, 17.6)
  const leg = part(group, pair, dark, [0, 0, 0])
  part(leg, legs.translate(0, -5.5, 17.6), dark, [0, 0, 0])
  part(top, standing(8.5, 13).scale(0.8, 1.15, 1), skin, [0, 0, 43])
  part(top, new THREE.SphereGeometry(5.4, 20, 16).scale(1.05, 0.95, 1.15), skin, [1, 0, 64])
  part(top, new THREE.BoxGeometry(4, 7, 3), dark, [5, 0, 65])

  const gun = new THREE.Group()
  gun.position.set(2, 0, 52)
  part(gun, new THREE.BoxGeometry(32, 2, 4), dark, [21, -5, 1])
  part(gun, new THREE.BoxGeometry(3, 2, 7), dark, [16, -5, -4])
  for (const y of [-9, 9]) {
    const arm = part(gun, new THREE.CapsuleGeometry(2.7, 13, 4, 10).rotateZ(Math.PI / 2), skin, [y < 0 ? 6 : 12, y * 0.62, -2])
    arm.rotation.z = y < 0 ? 0.25 : -0.55
  }
  top.add(gun)

  const label = makeLabel(name)
  label.position.set(0, 0, 82)
  top.add(label)
  group.add(top)
  return { group, top, legs: leg, gun, label, skin, ghost, ghosts }
}

function makeLabel(name: string) {
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d')!
  const font = '600 40px system-ui, sans-serif'
  g.font = font
  canvas.width = Math.ceil(g.measureText(name).width) + 24
  canvas.height = 56
  g.font = font
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineWidth = 9
  g.lineJoin = 'round'
  g.strokeStyle = '#0d0f12'
  g.strokeText(name, canvas.width / 2, 29)
  g.fillStyle = '#fff'
  g.fillText(name, canvas.width / 2, 29)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, fog: false }))
  sprite.renderOrder = 6
  sprite.userData.ratio = canvas.width / canvas.height
  return sprite
}
