/** Lines a recording up with the match. Both run at real speed, so one shared moment is enough. */

/** Second of the recording that shows tick 0. It can be negative or past the end. */
export type Offset = number

export const offsetFrom = (tick: number, videoTime: number, tickRate: number): Offset => videoTime - tick / tickRate

export const tickAt = (offset: Offset, videoTime: number, tickRate: number) => (videoTime - offset) * tickRate

/** Where in the recording a tick is, or null when the recording doesn't cover it. */
export function videoTimeAt(offset: Offset, tick: number, tickRate: number, duration: number): number | null {
  const t = offset + tick / tickRate
  return t >= 0 && t < duration - 0.05 ? t : null
}
