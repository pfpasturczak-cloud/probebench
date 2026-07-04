import type { ResponseSample } from './index.js'
import { countLexicon } from './index.js'
import { estimateTokens } from '../core/tokens.js'

/** Fixed, documented set of reasoning-marker phrases used by structuralRichness. */
const REASONING_MARKERS = [
  'therefore',
  'because',
  'however',
  'thus',
  'consequently',
  'first',
  'second',
  'finally',
  'on the other hand',
]

/**
 * Completion-token count for a sample: the reported `completionTokens` if the
 * provider gave us one, otherwise the crude chars/4 estimate. The estimate is a
 * fallback only and will diverge from any real tokenizer.
 */
export function completionTokenCount(sample: ResponseSample): number {
  return sample.completionTokens ?? estimateTokens(sample.text)
}

/**
 * Coarse structural signals of a (markdown) response.
 *
 * - paragraphs: blocks separated by blank lines, counting non-empty ones.
 * - listItems: lines that begin a bullet (`-`/`*`) or ordered (`1.`) item.
 * - headings: markdown ATX headings (`#`..`######`).
 * - reasoningMarkers: total case-insensitive occurrences of a fixed marker list.
 */
export function structuralRichness(text: string): {
  paragraphs: number
  listItems: number
  headings: number
  reasoningMarkers: number
} {
  const paragraphs = text
    .split(/\n\s*\n/)
    .filter((block) => block.trim().length > 0).length

  const lines = text.split('\n')
  const listItems = lines.filter((line) => /^\s*([-*]|\d+\.)\s+/.test(line)).length
  const headings = lines.filter((line) => /^#{1,6}\s+/.test(line)).length

  const reasoningMarkers = countLexicon(text, REASONING_MARKERS)

  return { paragraphs, listItems, headings, reasoningMarkers }
}

/**
 * Latency (ms) per completion token.
 *
 * NOTE: latency is a NOISY proxy — it is measured over an API gateway and mixes
 * queueing, network, and provider-side batching, so treat it as directional
 * only. Returns null when `latencyMs` is missing or the token denominator is 0.
 */
export function latencyPerCompletionToken(sample: ResponseSample): number | null {
  const denom = completionTokenCount(sample)
  if (sample.latencyMs === undefined || denom === 0) return null
  return sample.latencyMs / denom
}
