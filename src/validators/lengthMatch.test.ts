import { describe, it, expect } from 'vitest'
import { lengthMatch } from './lengthMatch.js'
import type { ValidatorContext } from './index.js'
import type { ExperimentConfig, ValidatorRef } from '../core/types.js'

function makeCtx(
  conditions: { label: string; documents: string[] }[],
  tokensByHash: Record<string, number>,
): ValidatorContext {
  const config = {
    conditions: conditions.map((c) => ({
      label: c.label,
      documents: c.documents,
      systemPrompt: null,
      prefix: null,
      suffix: null,
    })),
  } as unknown as ExperimentConfig
  return {
    config,
    docTokens: (hash: string) => tokensByHash[hash] ?? 0,
  }
}

const ref = (args: Record<string, unknown>): ValidatorRef => ({ rule: 'length-match', args })

describe('lengthMatch', () => {
  it('passes when the two conditions are within tolerance', () => {
    const ctx = makeCtx(
      [
        { label: 'B', documents: ['hb'] },
        { label: 'C', documents: ['hc'] },
      ],
      { hb: 100, hc: 105 },
    )
    const v = lengthMatch(ref({ conditionA: 'B', conditionB: 'C', tolerance: 0.1 }), ctx)
    expect(v.ok).toBe(true)
    expect(v.rule).toBe('length-match')
  })

  it('blocks when the two conditions differ beyond tolerance', () => {
    const ctx = makeCtx(
      [
        { label: 'B', documents: ['hb'] },
        { label: 'C', documents: ['hc'] },
      ],
      { hb: 100, hc: 200 },
    )
    const v = lengthMatch(ref({ conditionA: 'B', conditionB: 'C', tolerance: 0.1 }), ctx)
    expect(v.ok).toBe(false)
    expect(v.level).toBe('block')
    expect(v.message).toMatch(/length mismatch/)
  })

  it('sums token counts across multiple documents per condition', () => {
    const ctx = makeCtx(
      [
        { label: 'B', documents: ['b1', 'b2'] },
        { label: 'C', documents: ['c1'] },
      ],
      { b1: 60, b2: 40, c1: 100 },
    )
    const v = lengthMatch(ref({ conditionA: 'B', conditionB: 'C', tolerance: 0.05 }), ctx)
    expect(v.ok).toBe(true)
  })

  it('blocks when a condition label does not exist', () => {
    const ctx = makeCtx([{ label: 'B', documents: ['hb'] }], { hb: 100 })
    const v = lengthMatch(ref({ conditionA: 'B', conditionB: 'MISSING', tolerance: 0.1 }), ctx)
    expect(v.ok).toBe(false)
    expect(v.level).toBe('block')
    expect(v.message).toMatch(/MISSING/)
  })

  it('blocks when a condition has zero tokens (empty doc set)', () => {
    const ctx = makeCtx(
      [
        { label: 'B', documents: ['hb'] },
        { label: 'C', documents: [] },
      ],
      { hb: 100 },
    )
    const v = lengthMatch(ref({ conditionA: 'B', conditionB: 'C', tolerance: 0.1 }), ctx)
    expect(v.ok).toBe(false)
    expect(v.level).toBe('block')
    expect(v.message).toMatch(/C/)
  })

  it('BLOCKS a word-matched but token-short control (the confound this rule exists to catch)', () => {
    // Realistic Remarkable Half numbers: the book is ~49,840 tokens (markdown +
    // technical prose runs "hot", ~1.4 tok/word). A Dickens control trimmed to
    // the same WORD count tokenizes cooler and lands well under in TOKENS — the
    // exact token gap (position, attention dilution, cost) the control must not
    // have. Matching on tokens, this must BLOCK: 49,840 vs 42,500 ≈ 14.7% > 10%.
    const ctx = makeCtx(
      [
        { label: 'B-book', documents: ['book'] },
        { label: 'C-control', documents: ['control'] },
      ],
      { book: 49840, control: 42500 },
    )
    const v = lengthMatch(
      ref({ conditionA: 'B-book', conditionB: 'C-control', tolerance: 0.1 }),
      ctx,
    )
    expect(v.ok).toBe(false)
    expect(v.level).toBe('block')
    expect(v.message).toMatch(/length mismatch/)
  })
})
