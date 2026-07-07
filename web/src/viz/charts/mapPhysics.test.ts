import { describe, it, expect } from 'vitest'
import { makeMapState, stepMap, maxVelocity, type MapState, type StepInput } from './mapPhysics'

/** Four hubs at the corners of a square, each with a small cloud of bodies. */
function fixtureState(): MapState {
  const hubs = [
    { key: 'a', hx: 200, hy: 200 },
    { key: 'b', hx: 600, hy: 200 },
    { key: 'c', hx: 200, hy: 400 },
    { key: 'd', hx: 600, hy: 400 },
  ]
  const bodies: { model: string; ax: number; ay: number }[] = []
  for (const h of hubs) {
    for (let i = 0; i < 5; i++) {
      bodies.push({ model: h.key, ax: h.hx + (i - 2) * 6, ay: h.hy + (i % 2) * 6 })
    }
  }
  return makeMapState(bodies, hubs)
}

const IDLE: StepInput = { pointer: { x: -1e4, y: -1e4, active: false }, dragHubKey: null, panning: false, viewScale: 1 }

/** Run n idle steps. */
function settle(state: MapState, n: number): MapState {
  let s = state
  for (let i = 0; i < n; i++) s = stepMap(s, IDLE)
  return s
}

describe('map physics', () => {
  it('settles to near-rest from its anchored start (maxV < 0.25 within 300 steps)', () => {
    const s = settle(fixtureState(), 300)
    expect(maxVelocity(s)).toBeLessThan(0.25)
  })

  it('reports asleep once settled and idle (within 300 steps)', () => {
    let s = fixtureState()
    let asleep = false
    for (let i = 0; i < 300; i++) {
      s = stepMap(s, IDLE)
      if (s.sleeping) {
        asleep = true
        break
      }
    }
    expect(asleep).toBe(true)
  })

  it('drags a hub and its cloud follows by roughly the coupling factor (~0.9x)', () => {
    let s = settle(fixtureState(), 200)
    const hub = s.hubs.find((h) => h.key === 'a')!
    const bodyStart = s.bodies.filter((b) => b.model === 'a').map((b) => ({ x: b.x, y: b.y }))
    const homeX = hub.hx
    // drag hub +200 in x, held for enough steps to let bodies catch up
    for (let i = 0; i < 200; i++) {
      s = stepMap(s, { pointer: { x: homeX + 200, y: hub.hy, active: true }, dragHubKey: 'a', panning: false, viewScale: 1 })
    }
    const bodyEnd = s.bodies.filter((b) => b.model === 'a').map((b) => ({ x: b.x, y: b.y }))
    const meanShift = bodyEnd.reduce((sum, b, i) => sum + (b.x - bodyStart[i].x), 0) / bodyEnd.length
    // coupling is 0.9, so bodies shift ~180px for a 200px hub move
    expect(meanShift).toBeGreaterThan(150)
    expect(meanShift).toBeLessThan(210)
  })

  it('returns bodies within 2px of home after a drag is released', () => {
    let s = settle(fixtureState(), 200)
    const hub = s.hubs.find((h) => h.key === 'a')!
    for (let i = 0; i < 120; i++) {
      s = stepMap(s, { pointer: { x: hub.hx + 200, y: hub.hy, active: true }, dragHubKey: 'a', panning: false, viewScale: 1 })
    }
    s = settle(s, 400) // release
    for (const b of s.bodies.filter((b) => b.model === 'a')) {
      expect(Math.hypot(b.x - b.ax, b.y - b.ay)).toBeLessThan(2)
    }
  })

  it('produces a finite push for coincident body centers (degeneracy guard)', () => {
    const state = makeMapState(
      [
        { model: 'a', ax: 300, ay: 300 },
        { model: 'a', ax: 300, ay: 300 }, // exactly coincident
      ],
      [{ key: 'a', hx: 300, hy: 300 }],
    )
    const s = stepMap(state, IDLE)
    for (const b of s.bodies) {
      expect(Number.isFinite(b.x)).toBe(true)
      expect(Number.isFinite(b.y)).toBe(true)
      expect(Number.isFinite(b.vx)).toBe(true)
      expect(Number.isFinite(b.vy)).toBe(true)
    }
  })

  it('never produces NaN over 500 steps with a moving pointer', () => {
    let s = fixtureState()
    for (let i = 0; i < 500; i++) {
      const px = 200 + (i % 400)
      s = stepMap(s, { pointer: { x: px, y: 300, active: true }, dragHubKey: null, panning: false, viewScale: 1 })
    }
    for (const b of s.bodies) {
      expect(Number.isNaN(b.x)).toBe(false)
      expect(Number.isNaN(b.y)).toBe(false)
    }
    for (const h of s.hubs) {
      expect(Number.isNaN(h.x)).toBe(false)
    }
  })
})
