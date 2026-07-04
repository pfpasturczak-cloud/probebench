import { words } from './index.js'

/**
 * Type-token ratio: the fraction of tokens that are distinct.
 *
 * A rough lexical-diversity signal in [0, 1]; 1 means every word is unique.
 * Returns 0 when there are no words (guards divide-by-zero). Note this metric
 * is sensitive to length — longer texts trend lower — so compare only within
 * comparable lengths.
 */
export function typeTokenRatio(text: string): number {
  const toks = words(text)
  if (toks.length === 0) return 0
  const unique = new Set(toks).size
  return unique / toks.length
}
