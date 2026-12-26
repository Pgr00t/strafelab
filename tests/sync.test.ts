import { describe, expect, it } from 'vitest'
import { offsetFrom, tickAt, videoTimeAt } from '../src/core/sync'

describe('lining up a recording', () => {
  // Tick 6400 is on screen 40 seconds into a 100-second recording.
  const offset = offsetFrom(6400, 40, 64)
  it('finds any other moment from one shared moment', () => {
    expect(videoTimeAt(offset, 6400 + 64 * 5, 64, 100)).toBeCloseTo(45)
    expect(tickAt(offset, 45, 64)).toBeCloseTo(6400 + 64 * 5)
  })
  it('knows what the recording leaves out', () => {
    expect(videoTimeAt(offset, 6400 - 64 * 41, 64, 100)).toBeNull()
    expect(videoTimeAt(offset, 6400 + 64 * 60, 64, 100)).toBeNull()
  })
})
