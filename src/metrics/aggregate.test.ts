import { describe, it, expect } from 'vitest'
import { meanSd, aggregateByCell } from './aggregate.js'
import { cellKeyString } from './index.js'

describe('meanSd', () => {
  it('computes mean and SAMPLE sd (n-1)', () => {
    const r = meanSd([2, 4, 4, 4, 5, 5, 7, 9])
    expect(r.n).toBe(8)
    expect(r.mean).toBe(5)
    // population sd is 2; sample sd (n-1) ~= 2.13809
    expect(r.sd).toBeCloseTo(2.13809, 4)
  })

  it('returns sd 0 for a single value', () => {
    expect(meanSd([7])).toEqual({ n: 1, mean: 7, sd: 0 })
  })

  it('returns zeros for empty input', () => {
    expect(meanSd([])).toEqual({ n: 0, mean: 0, sd: 0 })
  })
})

describe('aggregateByCell', () => {
  it('groups by cell key and computes per-cell stats', () => {
    const a = { task: 't', condition: 'c1', model: 'm' }
    const b = { task: 't', condition: 'c2', model: 'm' }
    const result = aggregateByCell([
      { key: a, value: 2 },
      { key: a, value: 4 },
      { key: b, value: 10 },
    ])

    const statA = result.get(cellKeyString(a))!
    const statB = result.get(cellKeyString(b))!

    expect(statA.n).toBe(2)
    expect(statA.mean).toBe(3)
    expect(statA.sd).toBeCloseTo(Math.sqrt(2), 6) // sample sd of [2,4]

    expect(statB).toEqual({ n: 1, mean: 10, sd: 0 })
  })
})
