/**
 * Canonical identifier of the tokenizer that produces `documents.token_count`.
 * Recorded in the export manifest so token-based comparisons (e.g. the
 * length-match validator) are auditable and apples-to-apples against ONE counter
 * — real model tokenizers disagree, so the manifest must name which was used.
 * Update this string if {@link estimateTokens} is ever swapped for a real one.
 */
export const TOKENIZER_ID = 'estimateTokens:chars/4-heuristic'

/**
 * Estimate the number of tokens in `text` using a crude chars/4 heuristic.
 *
 * This is a rough approximation intended only for cost pre-estimation (e.g.
 * checking a request against a spend ceiling before dispatching it). It is not
 * accurate per-model and will diverge from any real tokenizer.
 *
 * TODO: swap this for a real, model-aware tokenizer once we need accurate
 * accounting rather than a pre-flight estimate.
 *
 * An empty string yields 0.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}
