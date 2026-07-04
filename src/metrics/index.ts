/**
 * Shared types and primitives for the metrics layer.
 *
 * Every metric in this directory is a PURE function: no DB, no network, no
 * global state. This file defines the common vocabulary (types, a tokenizer,
 * and a cell-key helper) and re-exports the public metric functions from the
 * sibling modules at the bottom.
 */

/** A single model response plus optional accounting/latency metadata. */
export interface ResponseSample {
  text: string
  completionTokens?: number
  latencyMs?: number
}

/** Identifies one experiment cell: a (task, condition, model) triple. */
export interface CellKey {
  task: string
  condition: string
  model: string
}

/**
 * Tokenize `text` into lowercase word tokens.
 *
 * Lowercases first, then splits on any run of non-alphanumeric characters and
 * drops empty tokens. This is the shared tokenizer all lexical metrics use so
 * that counts are consistent across the layer.
 */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .filter((w) => w.length > 0)
}

/** Stable string key for a cell, used to group aggregates. */
export function cellKeyString(k: CellKey): string {
  return `${k.task}|${k.condition}|${k.model}`
}

// --- Public re-exports from the sibling metric modules ---
export { responseLength } from './length.js'
export { typeTokenRatio } from './ttr.js'
export { countLexicon, lexiconRate } from './lexicon.js'
export { distinctiveTerms, leakageCount } from './leakage.js'
export {
  completionTokenCount,
  structuralRichness,
  latencyPerCompletionToken,
} from './engagement.js'
export { meanSd, aggregateByCell } from './aggregate.js'
export type { CellStat } from './aggregate.js'
