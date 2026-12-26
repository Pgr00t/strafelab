import { Matrix4 } from 'three'

const METRES_PER_UNIT = 0.0254

/** Exported maps are in metres with y up. CS2 uses inches with z up. */
export const viewToGame = new Matrix4()
  .set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1)
  .multiply(new Matrix4().makeScale(1 / METRES_PER_UNIT, 1 / METRES_PER_UNIT, 1 / METRES_PER_UNIT))
