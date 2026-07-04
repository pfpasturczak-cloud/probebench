import type { ReactNode } from 'react'

/** Escape a string for safe use inside a RegExp. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Split `text` on any of `terms` (case-insensitive) and wrap each match in a
 * <mark>, returning an array of plain strings interleaved with <mark> elements.
 *
 * Pure and deterministic: the source text's original casing is preserved inside
 * each <mark>; only matching is case-insensitive. Guards empty text (→ []) and
 * empty terms (→ the whole text as a single string node).
 *
 * The term list is intentionally NOT baked in here — callers pass the
 * distinctive vocabulary for the relevant condition (see leakTerms.ts). That
 * keeps this highlighter generic and lets a future task feed real per-document
 * terms without touching this code.
 */
export function highlightTerms(text: string, terms: string[]): ReactNode[] {
  if (!text) return []
  const cleaned = terms.filter((t) => t && t.trim() !== '')
  if (cleaned.length === 0) return [text]

  // Longest-first so a longer phrase wins over a substring of it
  // (e.g. "collaborative partner" before "collaboration").
  const ordered = [...cleaned].sort((a, b) => b.length - a.length)
  const pattern = new RegExp(`(${ordered.map(escapeRegExp).join('|')})`, 'gi')

  const nodes: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  let key = 0
  while ((match = pattern.exec(text)) !== null) {
    const start = match.index
    const end = start + match[0].length
    // Guard against zero-length matches (shouldn't happen with escaped terms).
    if (end === start) {
      pattern.lastIndex++
      continue
    }
    if (start > last) nodes.push(text.slice(last, start))
    nodes.push(<mark key={`m${key++}`}>{match[0]}</mark>)
    last = end
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}
