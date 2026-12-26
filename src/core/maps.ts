/** Overhead map images, and where the game's coordinates fall on them. */

/** Turns a position into a place on the image: u = a·x + b·y + c and v = d·x + e·y + f, from 0 to 1, with v pointing down. */
export type Place = [a: number, b: number, c: number, d: number, e: number, f: number]

export interface Level {
  image: string
  /** Heights this floor covers. */
  min: number
  max: number
}

/** One entry of public/maps/<game>/index.json. The first level is the main one. */
export interface MapFile {
  place: Place
  levels: Level[]
}

export const placeOn = ([a, b, c, d, e, f]: Place, x: number, y: number): [number, number] => [a * x + b * y + c, d * x + e * y + f]

/** Which floor a height belongs to. */
export function levelAt(levels: Pick<Level, 'min' | 'max'>[], z: number): number {
  const i = levels.findIndex((l) => z >= l.min && z < l.max)
  return i < 0 ? 0 : i
}
