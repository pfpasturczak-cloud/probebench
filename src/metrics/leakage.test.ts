import { describe, it, expect } from 'vitest'
import { distinctiveTerms, leakageCount } from './leakage.js'

describe('distinctiveTerms', () => {
  it('excludes terms present in BOTH docs (idf = 0)', () => {
    const target = 'shared shared unique'
    const reference = 'shared shared other'
    const terms = distinctiveTerms(target, reference, { minLength: 1 })
    expect(terms).not.toContain('shared')
    expect(terms).toContain('unique')
  })

  it('ranks a frequent target-only term highly', () => {
    const target = 'dragon dragon dragon castle'
    const reference = 'weather forecast today'
    const terms = distinctiveTerms(target, reference, { minLength: 3 })
    expect(terms[0]).toBe('dragon')
  })

  it('caps output at topN', () => {
    const target = 'alpha bravo charlie delta echo'
    const reference = 'nothing here matches'
    const terms = distinctiveTerms(target, reference, { topN: 2, minLength: 3 })
    expect(terms.length).toBe(2)
  })

  it('filters terms shorter than minLength', () => {
    const target = 'ab abc abcd'
    const reference = 'zzz'
    const terms = distinctiveTerms(target, reference, { minLength: 3 })
    expect(terms).not.toContain('ab')
    expect(terms).toContain('abc')
    expect(terms).toContain('abcd')
  })

  it('breaks ties alphabetically for determinism', () => {
    // banana and apple each appear once, only in target => equal tf, equal idf.
    const target = 'banana apple'
    const reference = 'other words'
    const terms = distinctiveTerms(target, reference, { minLength: 3 })
    expect(terms).toEqual(['apple', 'banana'])
  })
})

describe('leakageCount', () => {
  it('counts distinctive terms present in a response', () => {
    const terms = ['dragon', 'castle']
    expect(leakageCount('the dragon flew to the castle', terms)).toBe(2)
    expect(leakageCount('a normal day outside', terms)).toBe(0)
  })
})
