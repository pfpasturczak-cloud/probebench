import { describe, it, expect } from 'vitest'
import { BOOK_TERMS, CONTROL_TERMS, termsForCondition } from './leakTerms'

describe('leakTerms — real per-document fingerprints', () => {
  it('has non-empty, disjoint book and control lists', () => {
    expect(BOOK_TERMS.length).toBeGreaterThan(0)
    expect(CONTROL_TERMS.length).toBeGreaterThan(0)
    const overlap = BOOK_TERMS.filter((t) => CONTROL_TERMS.includes(t))
    expect(overlap).toEqual([])
  })

  it('keeps genuine book fingerprints', () => {
    // Words that only appear if Pedro's book was actually in context.
    for (const t of ['claude', 'pedro', 'gemini']) {
      expect(BOOK_TERMS).toContain(t)
    }
  })

  it('keeps genuine Dickens fingerprints', () => {
    for (const t of ['manette', 'defarge', 'carton']) {
      expect(CONTROL_TERMS).toContain(t)
    }
  })

  it('EXCLUDES ambient AI/tech words that used to be false positives', () => {
    // These are things a model emits reasoning about ANY task, not book leaks.
    for (const t of ['model', 'system', 'output', 'input', 'user', 'text', 'prompt', 'patterns']) {
      expect(BOOK_TERMS).not.toContain(t)
    }
  })

  it('all terms are single lowercase tokens (matches the tokenizer)', () => {
    for (const t of [...BOOK_TERMS, ...CONTROL_TERMS]) {
      expect(t).toMatch(/^[a-z0-9]+$/)
    }
  })

  it('routes conditions to the right list', () => {
    expect(termsForCondition('B — book')).toBe(BOOK_TERMS)
    expect(termsForCondition('C — control')).toBe(CONTROL_TERMS)
    expect(termsForCondition('mystery')).toEqual([])
  })
})
