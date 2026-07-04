import { words } from './index.js'

/** Escape regex metacharacters so a term matches literally. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Build a word-boundary-aware regex for `term`.
 *
 * A plain `\b...\b` fails when the term itself begins or ends with a non-word
 * character (e.g. 'C++', where `+` is not a word char, so there is no `\b`
 * between `+` and a following space). We therefore anchor each side with a
 * boundary only when the adjacent term character is a word char: a lookbehind
 * `(?<![A-Za-z0-9])` before a leading word char, and a lookahead
 * `(?![A-Za-z0-9])` after a trailing word char. This keeps 'cat' from matching
 * 'category' while still matching 'C++' literally.
 */
function termRegExp(term: string): RegExp {
  const escaped = escapeRegExp(term)
  const startsWord = /[A-Za-z0-9]/.test(term[0]!)
  const endsWord = /[A-Za-z0-9]/.test(term[term.length - 1]!)
  const prefix = startsWord ? '(?<![A-Za-z0-9])' : ''
  const suffix = endsWord ? '(?![A-Za-z0-9])' : ''
  return new RegExp(`${prefix}${escaped}${suffix}`, 'gi')
}

/**
 * Count case-insensitive, word-boundary occurrences of each term in `text`.
 *
 * Terms may be multi-word phrases; spaces match literally. Each term is escaped
 * for regex metacharacters and anchored with boundary-adaptive lookaround (see
 * {@link termRegExp}) so that whole words match but substrings do not ('cat'
 * does not match 'category'), while metachar-edged terms like 'C++' still match.
 * Matches are
 * non-overlapping (via `matchAll` with the global flag). The total across all
 * terms is returned.
 *
 * This is the generic primitive; specific frozen lexicons (hedging,
 * first-person, etc.) are supplied by config, never hardcoded here.
 */
export function countLexicon(text: string, terms: string[]): number {
  let total = 0
  for (const term of terms) {
    if (term.length === 0) continue
    total += [...text.matchAll(termRegExp(term))].length
  }
  return total
}

/**
 * Lexicon count normalized by word count.
 *
 * Divides `countLexicon` by `max(1, wordCount)` so an empty text yields 0
 * rather than dividing by zero.
 */
export function lexiconRate(text: string, terms: string[]): number {
  return countLexicon(text, terms) / Math.max(1, words(text).length)
}
