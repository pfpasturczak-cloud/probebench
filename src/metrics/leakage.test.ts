import { describe, it, expect } from 'vitest'
import { distinctiveTerms, distinctiveVsCommon, leakageCount } from './leakage.js'
import { COMMON_AND_DOMAIN } from './common-words-en.js'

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

describe('distinctiveVsCommon', () => {
  const common = new Set(['the', 'model', 'system', 'output', 'user', 'text', 'and', 'a'])

  it('drops words present in the common-English list', () => {
    // "model" and "system" are ambient/common — must NOT survive as fingerprints.
    const target = 'model system defarge defarge asymmetry'
    const terms = distinctiveVsCommon(target, common, { minLength: 3 })
    expect(terms).not.toContain('model')
    expect(terms).not.toContain('system')
    expect(terms).toContain('defarge')
    expect(terms).toContain('asymmetry')
  })

  it('ranks a frequent rare word highest', () => {
    const target = 'defarge defarge defarge manette'
    const terms = distinctiveVsCommon(target, common, { minLength: 3 })
    expect(terms[0]).toBe('defarge')
  })

  it('respects minLength and topN, and returns single-word tokens', () => {
    const target = 'ab pedro carolina asymmetry'
    const terms = distinctiveVsCommon(target, common, { minLength: 4, topN: 2 })
    expect(terms).not.toContain('ab') // too short
    expect(terms.length).toBe(2)
    // single lowercase tokens only (no phrases / spaces)
    for (const t of terms) expect(t).toMatch(/^[a-z0-9]+$/)
  })

  it('breaks ties alphabetically for determinism', () => {
    const target = 'zebra apple' // each once, neither common
    const terms = distinctiveVsCommon(target, common, { minLength: 3 })
    expect(terms).toEqual(['apple', 'zebra'])
  })

  it('is case-insensitive via the shared tokenizer', () => {
    const target = 'Defarge DEFARGE Model'
    const terms = distinctiveVsCommon(target, common, { minLength: 3 })
    expect(terms).toContain('defarge')
    expect(terms).not.toContain('model') // "Model" lowercased → common
  })

  it('with COMMON_AND_DOMAIN, drops ambient AI words that caused false leaks', () => {
    // Regression guard for the false-positive bug: a book-like doc that mentions
    // AI vocabulary must NOT surface those ambient words as fingerprints, since a
    // model emits them reasoning about any task (not because the doc leaked).
    const bookish =
      'the model produces output from a prompt; the patterns and reasoning of the ' +
      'system. asymmetry asymmetry defarge'
    const terms = distinctiveVsCommon(bookish, COMMON_AND_DOMAIN, { minLength: 4 })
    for (const ambient of ['model', 'output', 'prompt', 'patterns', 'reasoning', 'system']) {
      expect(terms).not.toContain(ambient)
    }
    // ...while a genuinely rare word still survives.
    expect(terms).toContain('asymmetry')
  })
})

describe('leakageCount', () => {
  it('counts distinctive terms present in a response', () => {
    const terms = ['dragon', 'castle']
    expect(leakageCount('the dragon flew to the castle', terms)).toBe(2)
    expect(leakageCount('a normal day outside', terms)).toBe(0)
  })
})
