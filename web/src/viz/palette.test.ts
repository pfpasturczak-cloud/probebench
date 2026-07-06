import { describe, it, expect } from 'vitest'
import { MODEL_COLORS, colorFor, brightFor } from './palette'

describe('palette', () => {
  it('maps the four locked model families to their fixed colors, by full model id', () => {
    expect(colorFor('deepseek/deepseek-v4-pro', 0)).toBe('#b3382c')
    expect(colorFor('anthropic/claude-opus-4.8', 1)).toBe('#c0761f')
    expect(colorFor('google/gemini-3.1-pro-preview', 2)).toBe('#3b5fa8')
    expect(colorFor('openai/gpt-5.5', 3)).toBe('#33756b')
  })

  it('maps the bright (dark-skin) variants for the locked families', () => {
    expect(brightFor('deepseek/deepseek-v4-pro', 0)).toBe('#ff6a55')
    expect(brightFor('anthropic/claude-opus-4.8', 1)).toBe('#f2a03d')
    expect(brightFor('google/gemini-3.1-pro-preview', 2)).toBe('#7d9cff')
    expect(brightFor('openai/gpt-5.5', 3)).toBe('#3cc9a7')
  })

  it('is case-insensitive and substring-based on the family name', () => {
    expect(colorFor('DeepSeek-Chat', 0)).toBe('#b3382c')
    expect(colorFor('some/gpt-4o-mini', 0)).toBe('#33756b')
  })

  it('assigns unknown models distinct fallback colors by index — no collision for 8', () => {
    const unknown = Array.from({ length: 8 }, (_, i) => `vendor/model-${i}`)
    const colors = unknown.map((m, i) => colorFor(m, i))
    expect(new Set(colors).size).toBe(8)
  })

  it('is deterministic: same (model, index) → same color', () => {
    expect(colorFor('vendor/x', 5)).toBe(colorFor('vendor/x', 5))
  })

  it('exposes the known table for direct lookup', () => {
    expect(MODEL_COLORS.deepseek.hex).toBe('#b3382c')
    expect(MODEL_COLORS.gpt.bright).toBe('#3cc9a7')
  })
})
