import { describe, it, expect } from 'vitest'
import { DEFAULT_PRICE_TABLE } from './pricing.js'

describe('DEFAULT_PRICE_TABLE', () => {
  it('includes DeepSeek V4 Pro at its verified OpenRouter per-token price', () => {
    // Verified live against OpenRouter 2026-07-05 (per-token USD).
    expect(DEFAULT_PRICE_TABLE['deepseek/deepseek-v4-pro-20260423']).toEqual({
      input: 0.000000435,
      output: 0.00000087,
      cacheRead: 0.000000003625,
    })
  })

  it('includes DeepSeek V4 Flash at its verified OpenRouter per-token price', () => {
    expect(DEFAULT_PRICE_TABLE['deepseek/deepseek-v4-flash-20260423']).toEqual({
      input: 0.00000009,
      output: 0.00000018,
      cacheRead: 0.000000018,
    })
  })
})
