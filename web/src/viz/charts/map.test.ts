import { describe, it, expect, beforeEach } from 'vitest'
import { map, zoomAt, labelVisibility, computeAnchors, placeVerdicts } from './map'
import { twoByTwoScored, twoByTwoScoreless } from '../__fixtures__/reportData'
import type { ReportData } from '../data'

/** A recording 2D-context stub — jsdom has no canvas, so we fake getContext. */
function stubCanvas() {
  const calls: string[] = []
  const ctx = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === 'canvas') return { width: 860, height: 540 }
        if (prop === 'measureText') return () => ({ width: 40 })
        return (...args: unknown[]) => {
          calls.push(`${prop}(${args.join(',')})`)
        }
      },
      set() {
        return true
      },
    },
  )
  const orig = HTMLCanvasElement.prototype.getContext
  // @ts-expect-error test stub
  HTMLCanvasElement.prototype.getContext = () => ctx
  return { calls, restore: () => (HTMLCanvasElement.prototype.getContext = orig) }
}

describe('map chart', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('requires at least one run', () => {
    expect(map.meta.requires(twoByTwoScored()).ok).toBe(true)
    expect(map.meta.requires({ experimentId: 'x', models: [], conditions: [], tasks: [], runs: [] }).ok).toBe(false)
  })

  it('renders a canvas and controls without throwing (scoreless works too)', () => {
    const stub = stubCanvas()
    try {
      const host = document.createElement('div')
      const cleanup = map.render(host, twoByTwoScoreless(), {})
      expect(host.querySelector('canvas')).toBeTruthy()
      expect(host.querySelectorAll('button').length).toBeGreaterThan(0) // zoom controls
      cleanup()
      expect(host.innerHTML).toBe('')
    } finally {
      stub.restore()
    }
  })
})

describe('zoomAt (pure)', () => {
  it('keeps the world point under the cursor fixed', () => {
    const v = { s: 1, tx: 0, ty: 0 }
    const sx = 300,
      sy = 200
    const worldBefore = { x: (sx - v.tx) / v.s, y: (sy - v.ty) / v.s }
    const next = zoomAt(v, sx, sy, 2)
    const worldAfter = { x: (sx - next.tx) / next.s, y: (sy - next.ty) / next.s }
    expect(worldAfter.x).toBeCloseTo(worldBefore.x, 6)
    expect(worldAfter.y).toBeCloseTo(worldBefore.y, 6)
  })

  it('clamps scale to [0.6, 7]', () => {
    let v = { s: 1, tx: 0, ty: 0 }
    for (let i = 0; i < 40; i++) v = zoomAt(v, 400, 270, 2)
    expect(v.s).toBeLessThanOrEqual(7 + 1e-9)
    for (let i = 0; i < 60; i++) v = zoomAt(v, 400, 270, 0.5)
    expect(v.s).toBeGreaterThanOrEqual(0.6 - 1e-9)
  })
})

describe('labelVisibility (pure)', () => {
  it('hides run labels below 2.1x and shows them above', () => {
    expect(labelVisibility(1).runLabels).toBe(false)
    expect(labelVisibility(2.1).runLabels).toBe(true)
  })
  it('adds the extra detail line at 3.6x', () => {
    expect(labelVisibility(2.5).extraLine).toBe(false)
    expect(labelVisibility(3.6).extraLine).toBe(true)
  })
  it('fades hubs out as zoom increases', () => {
    expect(labelVisibility(1).hubAlpha).toBeGreaterThan(labelVisibility(2).hubAlpha)
  })
})

describe('computeAnchors (pure)', () => {
  it('produces one anchor per run, mapped into the canvas box', () => {
    const d: ReportData = twoByTwoScored()
    const anchors = computeAnchors(d, 860, 540, 90)
    expect(anchors).toHaveLength(d.runs.length)
    for (const a of anchors) {
      expect(Number.isFinite(a.ax)).toBe(true)
      expect(Number.isFinite(a.ay)).toBe(true)
      expect(a.ax).toBeGreaterThanOrEqual(0)
      expect(a.ax).toBeLessThanOrEqual(860)
    }
  })

  it('carries the judged score as glow when scores exist, 0 when absent', () => {
    const scored = computeAnchors(twoByTwoScored(), 860, 540, 90)
    expect(scored.some((a) => a.score > 0)).toBe(true)
    const scoreless = computeAnchors(twoByTwoScoreless(), 860, 540, 90)
    expect(scoreless.every((a) => a.score === 0)).toBe(true)
  })
})

describe('placeVerdicts (pure)', () => {
  it('places every hub a label with no two boxes overlapping', () => {
    const hubs = [
      { key: 'a', hx: 200, hy: 200 },
      { key: 'b', hx: 210, hy: 205 }, // deliberately close
      { key: 'c', hx: 600, hy: 400 },
    ]
    const placed = placeVerdicts(hubs, (t) => t.length * 6)
    expect(placed).toHaveLength(3)
    // pairwise no-overlap of the chosen boxes
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const p = placed[i]
        const q = placed[j]
        const overlap = p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + q.h
        expect(overlap).toBe(false)
      }
    }
  })
})
