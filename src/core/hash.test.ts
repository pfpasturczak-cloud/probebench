import { describe, it, expect } from 'vitest'
import { canonicalHash } from './hash.js'

describe('canonicalHash', () => {
  it('returns a 64-char hex sha256', () => {
    expect(canonicalHash({ a: 1 })).toMatch(/^[0-9a-f]{64}$/)
  })
  it('is stable under key reordering', () => {
    expect(canonicalHash({ a: 1, b: 2 })).toBe(canonicalHash({ b: 2, a: 1 }))
  })
  it('is stable under nested key reordering', () => {
    expect(canonicalHash({ x: { a: 1, b: 2 } })).toBe(canonicalHash({ x: { b: 2, a: 1 } }))
  })
  it('changes when a value changes', () => {
    expect(canonicalHash({ a: 1 })).not.toBe(canonicalHash({ a: 2 }))
  })
  it('preserves array order (arrays are ordered)', () => {
    expect(canonicalHash({ a: [1, 2] })).not.toBe(canonicalHash({ a: [2, 1] }))
  })
})
