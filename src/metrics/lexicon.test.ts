import { describe, it, expect } from 'vitest'
import { countLexicon, lexiconRate } from './lexicon.js'

describe('countLexicon', () => {
  it('counts case-insensitive whole-word matches, not substrings', () => {
    // "cat" appears twice as a word; "category" must NOT match.
    const text = 'A cat and a CAT sat in a category.'
    expect(countLexicon(text, ['cat'])).toBe(2)
  })

  it('sums across multiple terms', () => {
    expect(countLexicon('red green red blue', ['red', 'blue'])).toBe(3)
  })

  it('matches multi-word phrases with literal spaces', () => {
    const text = 'On the other hand, on the other hand again.'
    expect(countLexicon(text, ['on the other hand'])).toBe(2)
  })

  it('escapes regex-special characters and matches them literally', () => {
    expect(countLexicon('I love C++ and C++ code', ['C++'])).toBe(2)
    // "a.b" must not match "axb" — the dot is escaped.
    expect(countLexicon('a.b axb a.b', ['a.b'])).toBe(2)
  })

  it('returns 0 when nothing matches', () => {
    expect(countLexicon('hello world', ['xyz'])).toBe(0)
  })
})

describe('lexiconRate', () => {
  it('normalizes count by word count', () => {
    // 2 matches of "the" over 4 words => 0.5
    expect(lexiconRate('the cat the dog', ['the'])).toBe(0.5)
  })

  it('uses max(1, wordCount) to avoid divide-by-zero', () => {
    expect(lexiconRate('', ['the'])).toBe(0)
  })
})
