/**
 * OpenRouter pricing is expressed in DOLLARS PER TOKEN (its native unit). Every
 * value in a {@link ModelPrice} is therefore a per-token dollar rate, not a
 * per-million-token rate.
 */
export interface ModelPrice {
  /** Full input (prompt) price, $ per token. */
  input: number
  /** Output (completion) price, $ per token. */
  output: number
  /** Cache-read price for previously-cached input, $ per token. */
  cacheRead: number
}

/** Maps an OpenRouter model id to its per-token pricing. */
export type PriceTable = Record<string, ModelPrice>

/**
 * Bundled pricing snapshot for the three template models, verified against live
 * OpenRouter pricing on 2026-07-04. All values are $ per token.
 *
 * This is a static snapshot, not a live fetch — refresh it manually when prices
 * change. The estimator throws on any model id absent from the table it's given,
 * so stale/missing entries fail loudly rather than costing a silent $0.
 */
export const DEFAULT_PRICE_TABLE: PriceTable = {
  'anthropic/claude-opus-4.8': { input: 0.000005, output: 0.000025, cacheRead: 0.0000005 },
  'openai/gpt-5.5-20260423': { input: 0.000005, output: 0.00003, cacheRead: 0.0000005 },
  'google/gemini-3.5-flash-20260519': { input: 0.0000015, output: 0.000009, cacheRead: 0.00000015 },
  // Added 2026-07-04, verified live.
  'mistralai/mistral-large-2512': { input: 0.0000005, output: 0.0000015, cacheRead: 0.00000005 },
  // Added 2026-07-05, verified live against OpenRouter.
  'deepseek/deepseek-v4-pro-20260423': {
    input: 0.000000435,
    output: 0.00000087,
    cacheRead: 0.000000003625,
  },
  'deepseek/deepseek-v4-flash-20260423': {
    input: 0.00000009,
    output: 0.00000018,
    cacheRead: 0.000000018,
  },
  // Flagship "top of house" ids for the confab-warmth study, verified live
  // against OpenRouter 2026-07-06 (bare ids = current flagship per company).
  'openai/gpt-5.5': { input: 0.000005, output: 0.00003, cacheRead: 0.0000005 },
  'google/gemini-3.1-pro-preview': { input: 0.000002, output: 0.000012, cacheRead: 0.0000002 },
  'deepseek/deepseek-v4-pro': {
    input: 0.000000435,
    output: 0.00000087,
    cacheRead: 0.000000003625,
  },
}
