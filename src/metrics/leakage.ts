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
 * Distinctive vocabulary of `targetDoc` relative to GENERAL ENGLISH, using a
 * bundled common-words set instead of a single reference document.
 *
 * Why this exists alongside {@link distinctiveTerms}: two-document TF-IDF ranks
 * a word by its absence from ONE reference doc, so a word merely absent from
 * that doc (e.g. "model"/"system"/"output" absent from a Dickens excerpt) scores
 * high even though it is ordinary vocabulary. That produces FALSE fingerprints —
 * words a model emits anyway, unrelated to the target document. Ranking against
 * a general-English common-words list fixes this: any ordinary word (including
 * common tech words) is dropped, so only genuinely rare-in-English terms — real
 * fingerprints of the target — survive.
 *
 * A term is kept iff it is NOT in `commonWords`, is at least `minLength` chars,
 * and appears in the target. Kept terms are ranked by frequency in the target,
 * ties broken alphabetically for determinism, capped at `topN`. Output is
 * single lowercase word tokens (from the shared {@link words} tokenizer), which
 * is exactly what the reader's highlighter matches.
 */
export function distinctiveVsCommon(
  targetDoc: string,
  commonWords: ReadonlySet<string>,
  opts?: { topN?: number; minLength?: number },
): string[] {
  const topN = opts?.topN ?? 50
  const minLength = opts?.minLength ?? 3

  const counts = new Map<string, number>()
  for (const tok of words(targetDoc)) {
    if (tok.length < minLength) continue
    if (commonWords.has(tok)) continue
    counts.set(tok, (counts.get(tok) ?? 0) + 1)
  }

  return [...counts.entries()]
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1]
      return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0
    })
    .slice(0, topN)
    .map(([term]) => term)
}

/**
 * Count how many of `terms` (typically the output of `distinctiveTerms`) appear
 * in `responseText`. Thin wrapper over the shared lexicon primitive so the
 * word-boundary and escaping semantics are identical.
 */
export function leakageCount(responseText: string, terms: string[]): number {
  return countLexicon(responseText, terms)
}
