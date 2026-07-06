import { describe, it, expect } from 'vitest'
import { project } from './project'

/**
 * 12 points in 4-D built so three of the four columns track a hidden scalar t:
 * col0 = t, col1 = 2t, col3 = -t, while col2 is deterministic off-axis wobble.
 * The dominant direction of variance is therefore the t-axis, and PC1 should
 * recover it — points ordered by t come out monotone along x (up to a sign
 * flip, which PCA is free to choose).
 */
function correlatedRows(): number[][] {
  return Array.from({ length: 12 }, (_, i) => {
    const t = i - 5.5 // centered range, spans negative→positive
    return [t, 2 * t, Math.sin(i) * 0.5, -t]
  })
}

/** True if xs is monotone non-decreasing OR non-increasing. */
function isMonotone(xs: number[]): boolean {
  const nondec = xs.every((v, i) => i === 0 || v >= xs[i - 1] - 1e-9)
  const noninc = xs.every((v, i) => i === 0 || v <= xs[i - 1] + 1e-9)
  return nondec || noninc
}

describe('project', () => {
  it('returns one finite {x, y} per row, normalized within [-1, 1]', () => {
    const out = project(correlatedRows())
    expect(out).toHaveLength(12)
    for (const p of out) {
      expect(Number.isFinite(p.x)).toBe(true)
      expect(Number.isFinite(p.y)).toBe(true)
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1 + 1e-9)
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1 + 1e-9)
    }
  })

  it('scales so at least one axis reaches the ±1 edge', () => {
    const out = project(correlatedRows())
    const maxX = Math.max(...out.map((p) => Math.abs(p.x)))
    expect(maxX).toBeCloseTo(1, 6)
  })

  it('is deterministic — two calls give identical output (fixed init, no randomness)', () => {
    expect(project(correlatedRows())).toEqual(project(correlatedRows()))
  })

  it('PC1 recovers the dominant direction: points ordered by t are monotone in x', () => {
    // rows are already in ascending-t order, so x should be monotone (up to sign)
    const xs = project(correlatedRows()).map((p) => p.x)
    expect(isMonotone(xs)).toBe(true)
  })

  it('degenerate input (all points identical) → all zeros, no NaN', () => {
    const rows = Array.from({ length: 6 }, () => [3, 3, 3, 3])
    const out = project(rows)
    for (const p of out) {
      expect(p.x).toBe(0)
      expect(p.y).toBe(0)
    }
  })

  it('drops a zero-variance column without producing NaN', () => {
    // col1 is constant (sd 0) — must be ignored, not divide-by-zero.
    const rows = Array.from({ length: 8 }, (_, i) => [i - 4, 5, (i - 4) * 0.3])
    const out = project(rows)
    for (const p of out) {
      expect(Number.isFinite(p.x)).toBe(true)
      expect(Number.isFinite(p.y)).toBe(true)
    }
  })
})
