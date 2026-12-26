/**
 * Turns a map exported by export-textures.ps1 into one file for the 3D view: public/maps/cs2/textured/<map>.glb.
 * Usage: npm run textures -- path/to/de_mirage.zip
 * The result belongs to Valve, so it stays out of this repo.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { Logger, NodeIO, type Document } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, flatten, join as joinMeshes, meshopt, prune, simplify, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import { BufferAttribute, BufferGeometry, Vector3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { viewToGame } from '../src/core/axes'
import { readMesh } from '../src/core/mesh'
import { unzip } from './unzip'

/** Drifting dust and steam, which are flat cards that only look right in the game. */
const HAZE = 'csgo_effects.vfx'
/** Surfaces that only the map editor shows. */
const HIDDEN = /^(tools|sky)|\/(tools|skybox)\//i
/** How far apart the two versions of a map may be, in game units. */
const FAR_OFF = 24
/** How much a surface may move when its shape is simplified, as a share of the object's size. */
const SIMPLER = 0.001
const EMPTY = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4//8/AwAI/AL+p5qgoAAAAABJRU5ErkJggg=='

const [path] = process.argv.slice(2)
if (!path) throw new Error('Usage: npm run textures -- <exported map .zip or folder>')
const map = basename(path).replace(/\.zip$/, '')
if (!/^\w+$/.test(map)) throw new Error('Name the zip after its map, for example de_mirage.zip.')

const unpacked = statSync(path).isDirectory() ? null : mkdtempSync(join(tmpdir(), 'strafelab-'))
const folder = unpacked ?? path
try {
  if (unpacked) for (const [name, data] of unzip(readFileSync(path))) if (!/[\\/]/.test(name)) writeFileSync(join(unpacked, name), data)
  const model = readdirSync(folder).find((f) => f.endsWith('.gltf') && !f.includes('_physics'))
  if (!model) throw new Error('There is no .gltf file in it.')
  const haze = new Set<string>()
  const colours = keepColour(join(folder, model), haze)

  await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready, MeshoptDecoder.ready])
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
  const doc = await io.read(join(folder, model))
  doc.setLogger(new Logger(Logger.Verbosity.ERROR))
  strip(doc, haze)
  // Counted now, because the next step turns single-pixel textures into plain colours.
  const used = new Set(doc.getRoot().listMaterials().map((m) => m.getBaseColorTexture()))
  const dots = [...used].filter((t) => t?.getSize()?.every((n) => n === 1)).length
  if (dots > 15) console.warn(`${dots} textures are a single pixel, so their surfaces will look flat. Export the map again with the current script.`)
  // Simplified one object at a time, before objects with the same surface are joined.
  await doc.transform(prune(), dedup(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0, error: SIMPLER, lockBorder: true }))
  await doc.transform(flatten(), joinMeshes(), prune())
  checkPlace(doc)
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }))

  const out = new URL('../public/maps/cs2/textured/', import.meta.url)
  mkdirSync(out, { recursive: true })
  const glb = await io.writeBinary(doc)
  writeFileSync(new URL(`${map}.glb`, out), glb)
  const maps = readdirSync(out).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4))
  writeFileSync(new URL('index.json', out), JSON.stringify({ maps }))
  console.log(`${map}: ${colours} textures, ${doc.getRoot().listMeshes().length} meshes, ${(glb.length / 1e6).toFixed(0)} MB`)
} finally {
  if (unpacked) rmSync(unpacked, { recursive: true, force: true })
}

/** Points the model at the shrunken colour textures and drops the rest. Returns how many are used. */
function keepColour(file: string, haze: Set<string>): number {
  const gltf = JSON.parse(readFileSync(file, 'utf8'))
  const used = new Set<number>()
  const isMissing = (image: any) => ![image.uri?.replace(/\.png$/i, '.jpg'), image.uri].some((f) => f && existsSync(join(folder, decodeURIComponent(f))))
  for (const m of gltf.materials ?? []) {
    const colour = m.pbrMetallicRoughness?.baseColorTexture
    const black = m.extras?.vmat?.ShaderName === 'csgo_black_unlit.vfx'
    if (m.extras?.vmat?.ShaderName === HAZE) haze.add(m.name)
    const lost = colour && isMissing(gltf.images[gltf.textures[colour.index].source])
    if (lost) console.warn(`missing texture, drawn in grey: ${m.name}`)
    m.pbrMetallicRoughness = {
      baseColorFactor: black ? [0, 0, 0, 1] : lost ? [0.25, 0.25, 0.25, 1] : m.pbrMetallicRoughness?.baseColorFactor,
      ...(!lost && { baseColorTexture: colour }), metallicFactor: 0,
    }
    for (const extra of ['normalTexture', 'occlusionTexture', 'emissiveTexture', 'emissiveFactor', 'extensions', 'extras']) delete m[extra]
    if (colour && !lost) used.add(gltf.textures[colour.index].source)
  }
  let found = 0
  ;(gltf.images ?? []).forEach((image: any, i: number) => {
    const jpg = image.uri?.replace(/\.png$/i, '.jpg')
    const real = !used.has(i) || !image.uri ? undefined : [jpg, image.uri].find((f) => existsSync(join(folder, decodeURIComponent(f))))
    if (real) found++
    image.uri = real ?? EMPTY
    image.mimeType = real?.endsWith('.jpg') ? 'image/jpeg' : 'image/png'
  })
  writeFileSync(file, JSON.stringify(gltf))
  return found
}

/** Leaves only visible surfaces, with nothing on them that the 3D view doesn't use. */
function strip(doc: Document, haze: Set<string>) {
  for (const mesh of doc.getRoot().listMeshes())
    for (const p of mesh.listPrimitives()) {
      if (HIDDEN.test(p.getMaterial()?.getName() ?? '') || haze.has(p.getMaterial()?.getName() ?? '')) {
        p.dispose()
        continue
      }
      for (const name of p.listSemantics()) if (!['POSITION', 'NORMAL', 'TEXCOORD_0', 'COLOR_0'].includes(name)) p.setAttribute(name, null)
      for (const t of p.listTargets()) t.dispose()
    }
  for (const e of doc.getRoot().listExtensionsUsed()) e.dispose()
}

/** Players stand where the collision shapes are, so the textured map has to match them. */
function checkPlace(doc: Document) {
  const shape = new URL(`../public/maps/cs2/3d/${map}.mesh`, import.meta.url)
  if (!existsSync(shape)) return console.warn('The collision shape of this map is not downloaded, so its place could not be checked.')
  const corners: number[] = []
  const v = new Vector3()
  for (const node of doc.getRoot().listNodes()) {
    const m = node.getWorldMatrix()
    for (const p of node.getMesh()?.listPrimitives() ?? []) {
      const position = p.getAttribute('POSITION')!
      const index = p.getIndices()
      for (let i = 0; i < (index?.getCount() ?? position.getCount()); i++) {
        const [x, y, z] = position.getElement(index ? index.getScalar(i) : i, [0, 0, 0])
        v.set(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14])
        v.applyMatrix4(viewToGame)
        corners.push(v.x, v.y, v.z)
      }
    }
  }
  const bvh = new MeshBVH(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(corners), 3)))
  const file = readFileSync(shape)
  const { positions, triangles } = readMesh(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer)
  const gaps: number[] = []
  for (let k = 0; k < 2000; k++) {
    const t = Math.floor((k / 2000) * (triangles.length / 3)) * 3
    v.set(0, 0, 0)
    for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) v.setComponent(a, v.getComponent(a) + positions[triangles[t + c] * 3 + a] / 3)
    gaps.push(bvh.closestPointToPoint(v)!.distance)
  }
  gaps.sort((a, b) => a - b)
  const [half, most] = [gaps[1000], gaps[1800]].map((g) => g.toFixed(1))
  console.log(`${map}: ${corners.length / 9} triangles, half of the collision shape is within ${half} units of a textured surface, 90% within ${most}`)
  if (gaps[1000] > FAR_OFF) throw new Error('The textured map does not line up with the collision shape.')
}
