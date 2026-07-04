import { describe, it, expect } from 'vitest'
import { orderRuns, seedFromString } from './order.js'

const specs = Array.from({ length: 30 }, (_, i) => ({
  model: i % 2 === 0 ? 'a' : 'b',
  conditionLabel: ['A', 'B', 'C'][i % 3],
  taskId: `t${i}`,
  regenIndex: 0,
}))

describe('orderRuns', () => {
  it('is a permutation (same multiset, reordered)', () => {
    const out = orderRuns(specs, 42)
    expect(out.length).toBe(specs.length)
    expect(new Set(out.map((s) => s.taskId))).toEqual(new Set(specs.map((s) => s.taskId)))
  })
  it('does not mutate the input', () => {
    const copy = specs.map((s) => ({ ...s }))
    orderRuns(specs, 42)
    expect(specs).toEqual(copy)
  })
  it('is deterministic given the seed', () => {
    expect(orderRuns(specs, 7)).toEqual(orderRuns(specs, 7))
  })
  it('different seeds generally give different orders', () => {
    expect(orderRuns(specs, 1)).not.toEqual(orderRuns(specs, 2))
  })
  it('actually reorders (not identity) for this seed', () => {
    const out = orderRuns(specs, 123)
    expect(out).not.toEqual(specs)
  })
  it('interleaves conditions — the first 3 entries are not all the same condition', () => {
    const out = orderRuns(specs, 99)
    const firstThree = out.slice(0, 3).map((s) => s.conditionLabel)
    expect(new Set(firstThree).size).toBeGreaterThan(1)
  })
  it('seedFromString is deterministic and returns a uint32', () => {
    const a = seedFromString('deadbeef')
    const b = seedFromString('deadbeef')
    expect(a).toBe(b)
    expect(Number.isInteger(a)).toBe(true)
    expect(a).toBeGreaterThanOrEqual(0)
    expect(a).toBeLessThanOrEqual(0xffffffff)
  })
})
