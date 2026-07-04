import { describe, it, expect } from 'vitest'
import { typeTokenRatio } from './ttr.js'

describe('typeTokenRatio', () => {
  it('computes unique / total words', () => {
    // "the cat the dog" => 4 tokens, 3 unique => 0.75
    expect(typeTokenRatio('the cat the dog')).toBe(0.75)
  })

  it('is 1 when every word is unique', () => {
    expect(typeTokenRatio('a b c d')).toBe(1)
  })

  it('returns 0 for empty input (divide-by-zero guard)', () => {
    expect(typeTokenRatio('')).toBe(0)
    expect(typeTokenRatio('  !! ')).toBe(0)
  })
})
