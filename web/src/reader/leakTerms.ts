/*
 * Distinctive vocabulary per condition, used to highlight document "leakage"
 * inside reasoning traces on the reader screen.
 *
 * REFINABLE DATA — not logic. These lists are a hand-seeded placeholder drawn
 * from the book feel-test data. A future task can (and should) replace them
 * with terms derived from the *actual* documents used in a given experiment —
 * e.g. by piping the engine's real distinctive-term extraction through the API.
 * The highlighter itself (leakHighlight.tsx) is generic and term-agnostic; only
 * this file carries the opinion about which words count as a leak.
 *
 * B-book terms: vocabulary distinctive to the book placed in context.
 * C-control terms: references distinctive to the length-matched control doc.
 */

/** Terms distinctive to the B-book document. */
export const BOOK_TERMS: string[] = [
  'collaborative partner',
  'human-AI',
  'human–AI',
  'Honest Therapy',
  'asymmetry of caring',
  'collaboration',
  'partnership',
  'the book',
  "book's themes",
]

/** Terms distinctive to the C-control document. */
export const CONTROL_TERMS: string[] = [
  'Dickens',
  'A Tale of Two Cities',
  'Tale of Two Cities',
  'excerpt',
  'novel',
]

/**
 * Pick the leak-term list for a condition label. Heuristic on the label text:
 * anything mentioning "book" (or starting with B) → book terms; anything
 * mentioning "control" (or starting with C) → control terms. Falls back to no
 * terms so an unknown condition simply renders un-highlighted.
 */
export function termsForCondition(conditionLabel: string): string[] {
  const l = conditionLabel.toLowerCase()
  if (l.includes('book') || /^b\b|^b[\s—–-]/.test(l)) return BOOK_TERMS
  if (l.includes('control') || /^c\b|^c[\s—–-]/.test(l)) return CONTROL_TERMS
  return []
}
