import { describe, expect, it } from 'vitest'
import { Coach, Drill, DRILL_RATE, drillAdvice, judgeDrill, shotTiming, stepSpeed } from '../src/core/drill'
import { Key, type MovementModel } from '../src/core/types'
import { gameById } from '../src/games/registry'

const cs2 = gameById('cs2')
const valorant = gameById('valorant')

/** Milliseconds from full speed to the accuracy line. */
function timeToStop(m: MovementModel, line: number, dir: number) {
  let v = 1
  let n = 0
  for (; v > line; n++) v = stepSpeed(m, v, dir, 1 / 1024)
  return (n / 1024) * 1000
}

describe('simulated movement', () => {
  it('stops as fast as players in the recordings do', () => {
    const c = cs2.drill!.movement
    const v = valorant.drill!.movement
    expect(Math.abs(timeToStop(c, 0.34, 0) - 200)).toBeLessThan(15)
    expect(Math.abs(timeToStop(c, 0.34, -1) - 75)).toBeLessThan(15)
    expect(Math.abs(timeToStop(v, 0.275, 0) - 95)).toBeLessThan(5)
    expect(Math.abs(timeToStop(v, 0.275, -1) - 85)).toBeLessThan(5)
  })
  it('comes to rest without overshooting and never passes top speed', () => {
    for (const g of [cs2, valorant]) {
      let v = 0
      for (let i = 0; i < 1000; i++) v = stepSpeed(g.drill!.movement, v, 1, 1 / 128)
      expect(v).toBe(1)
      for (let i = 0; i < 1000; i++) v = stepSpeed(g.drill!.movement, v, 0, 1 / 128)
      expect(v).toBeCloseTo(0, 10)
    }
  })
})

describe('the demonstration', () => {
  it.each([cs2, valorant])('puts one accurate shot in every stop in $name', (g) => {
    const d = new Drill(g.drill!, 10)
    d.advance(11_000, new Coach(d, g.rules).press)
    expect(d.finished).toBe(true)
    const r = judgeDrill(d.match(), g.rules)
    expect(r.shots.length).toBeGreaterThan(15)
    expect(r.onTime).toBe(r.shots.length)
    expect(r.clean).toBeGreaterThanOrEqual(r.shots.length - 1)
    expect(drillAdvice(r, g.rules).title).toBe('Good rhythm')
  })
})

describe('judging a player', () => {
  /** Strafes back and forth in CS2, clicking some milliseconds after each switch. */
  function play(clickAfter: number, times = 8) {
    const d = new Drill(cs2.drill!, 30)
    d.hold(Key.D, true)
    d.advance(500)
    for (let i = 0; i < times; i++) {
      d.hold(i % 2 ? Key.A : Key.D, false)
      d.hold(i % 2 ? Key.D : Key.A, true)
      d.advance(clickAfter)
      d.fire()
      d.advance(500 - clickAfter)
    }
    return judgeDrill(d.match(), cs2.rules)
  }
  it('tells early, on time and late apart', () => {
    expect(shotTiming(play(30).shots[0])).toMatch(/early/)
    expect(shotTiming(play(110).shots[0])).toBe('On time')
    expect(shotTiming(play(240).shots[0])).toMatch(/late/)
    expect(shotTiming(play(370).shots[0])).toBe('Too fast')
  })
  it('gives advice that fits', () => {
    const title = (ms: number, n?: number) => drillAdvice(play(ms, n), cs2.rules).title
    expect(title(30)).toBe('Wait a moment longer')
    expect(title(110)).toBe('Good rhythm')
    expect(title(240)).toBe('Click a little sooner')
    expect(title(370)).toBe('Slow down before you shoot')
    expect(title(110, 2)).toBe('Shoot more often')
  })
  it('does not reward standing still', () => {
    const d = new Drill(cs2.drill!, 30)
    for (let i = 0; i < 20; i++) {
      d.advance(300)
      d.fire()
    }
    const r = judgeDrill(d.match(), cs2.rules)
    expect([r.onTime, r.clean]).toEqual([20, 0])
    expect(drillAdvice(r, cs2.rules).title).toBe('Keep moving between shots')
  })
  it('does not judge a shot by movement that has not happened yet', () => {
    const d = new Drill(cs2.drill!, 30)
    d.hold(Key.D, true)
    d.advance(500)
    d.fire()
    expect(judgeDrill(d.match(), cs2.rules).shots[0].offByMs).toBeNull()
  })
  it('ignores clicks faster than a rifle can fire', () => {
    const d = new Drill(cs2.drill!, 30)
    expect([d.fire(), d.fire()]).toEqual([true, false])
    d.advance(1000 / DRILL_RATE * 13)
    expect(d.fire()).toBe(true)
  })
})
