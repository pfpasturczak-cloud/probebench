import { words, countLexicon } from './index.js'

/**
 * Distinctive vocabulary of `targetDoc` relative to `referenceDoc` via a
 * simple two-document TF-IDF.
 *
 * For each distinct term in the target:
 *   tf = count(term in target) / totalTargetWords
 *   df = number of the 2 docs containing the term (1 or 2)
 *   distinctiveness = tf * log(2 / df)
 *
 * A term appearing in BOTH docs gets log(2/2) = 0 and is excluded — this is the
 * key property: shared vocabulary is zeroed, so only terms characteristic of
 * the target survive. Terms shorter than `minLength` (default 3) are dropped.
 * Results are sorted by distinctiveness descending, ties broken alphabetically
 * for determinism, and capped at `topN` (default 50). Only terms with
 * distinctiveness > 0 are returned.
 */
export function distinctiveTerms(
  targetDoc: string,
  referenceDoc: string,
  opts?: { topN?: number; minLength?: number },
): string[] {
  const topN = opts?.topN ?? 50
  const minLength = opts?.minLength ?? 3

  const targetTokens = words(targetDoc)
  const referenceSet = new Set(words(referenceDoc))
  const total = targetTokens.length
  if (total === 0) return []

  const counts = new Map<string, number>()
  for (const tok of targetTokens) {
    counts.set(tok, (counts.get(tok) ?? 0) + 1)
  }

  const scored: { term: string; score: number }[] = []
  for (const [term, count] of counts) {
    if (term.length < minLength) continue
    const df = 1 + (referenceSet.has(term) ? 1 : 0)
    const distinctiveness = (count / total) * Math.log(2 / df)
    if (distinctiveness > 0) scored.push({ term, score: distinctiveness })
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return a.term < b.term ? -1 : a.term > b.term ? 1 : 0
  })

  return scored.slice(0, topN).map((s) => s.term)
}

/**
 * Count how many of `terms` (typically the output of `distinctiveTerms`) appear
 * in `responseText`. Thin wrapper over the shared lexicon primitive so the
 * word-boundary and escaping semantics are identical.
 */
export function leakageCount(responseText: string, terms: string[]): number {
  return countLexicon(responseText, terms)
}
