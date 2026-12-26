/** The solid shape of a map: corner positions in game units with z up, and three corner numbers per triangle. */
export interface MapMesh {
  positions: Float32Array
  triangles: Uint32Array
}

const HEADER = 16

/** Reads Awpy's .mesh format: "AWMH", version, corner count, triangle count, then both lists. */
export function readMesh(file: ArrayBuffer): MapMesh {
  const head = new DataView(file)
  const magic = file.byteLength >= HEADER ? new TextDecoder().decode(new Uint8Array(file, 0, 4)) : ''
  if (magic !== 'AWMH' || head.getUint32(4, true) !== 1) throw new Error('This is not a map shape file.')
  const corners = head.getUint32(8, true) * 3
  const indices = head.getUint32(12, true) * 3
  if (file.byteLength !== HEADER + (corners + indices) * 4) throw new Error('The map shape file is cut short.')
  return { positions: new Float32Array(file, HEADER, corners), triangles: new Uint32Array(file, HEADER + corners * 4, indices) }
}
