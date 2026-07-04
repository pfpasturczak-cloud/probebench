import { describe, it, expect } from 'vitest'
import { responseLength } from './length.js'

describe('responseLength', () => {
  it('counts raw chars and tokenized words', () => {
    // "Hello, World!" => 13 chars, 2 words
    expect(responseLength('Hello, World!')).toEqual({ chars: 13, words: 2 })
  })

  it('handles empty input', () => {
    expect(responseLength('')).toEqual({ chars: 0, words: 0 })
  })
})
