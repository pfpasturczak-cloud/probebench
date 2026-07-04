import { describe, it, expect } from 'vitest'
import {
  completionTokenCount,
  structuralRichness,
  latencyPerCompletionToken,
} from './engagement.js'
import { estimateTokens } from '../core/tokens.js'

describe('completionTokenCount', () => {
  it('uses the provided completionTokens when present', () => {
    expect(completionTokenCount({ text: 'hello world', completionTokens: 42 })).toBe(42)
  })

  it('falls back to the chars/4 estimate when absent', () => {
    const text = 'some text here'
    expect(completionTokenCount({ text })).toBe(estimateTokens(text))
  })
})

describe('structuralRichness', () => {
  it('counts paragraphs, list items, headings, and reasoning markers', () => {
    const md = [
      '# Title',
      '',
      'A paragraph, therefore it counts. However there is nuance.',
      '',
      '- item one',
      '- item two',
      '1. numbered',
      '',
      '## Subheading',
      '',
      'Because reasons, thus a conclusion.',
    ].join('\n')

    const r = structuralRichness(md)
    // Blocks separated by blank lines: [# Title], [para], [3 list lines], [## Sub], [para] => 5
    expect(r.paragraphs).toBe(5)
    expect(r.listItems).toBe(3)
    expect(r.headings).toBe(2)
    // markers: therefore, however, because, thus => 4
    expect(r.reasoningMarkers).toBe(4)
  })

  it('counts multi-word marker "on the other hand"', () => {
    expect(structuralRichness('On the other hand, no.').reasoningMarkers).toBe(1)
  })
})

describe('latencyPerCompletionToken', () => {
  it('returns null when latency is missing', () => {
    expect(latencyPerCompletionToken({ text: 'hi', completionTokens: 5 })).toBeNull()
  })

  it('returns null when the token denominator is zero', () => {
    expect(latencyPerCompletionToken({ text: '', completionTokens: 0, latencyMs: 100 })).toBeNull()
  })

  it('computes latencyMs / tokens otherwise', () => {
    expect(
      latencyPerCompletionToken({ text: 'x', completionTokens: 10, latencyMs: 200 }),
    ).toBe(20)
  })
})
