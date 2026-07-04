import { describe, it, expect } from 'vitest'
import { estimateTokens } from './tokens.js'

describe('estimateTokens', () => {
  it('is zero for empty string', () => {
    expect(estimateTokens('')).toBe(0)
  })
  it('uses a chars/4 heuristic (rounded up)', () => {
    expect(estimateTokens('abcd')).toBe(1)
    expect(estimateTokens('abcde')).toBe(2)
  })
})
