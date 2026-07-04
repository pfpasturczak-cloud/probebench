import type { CellKey } from './index.js'
import { cellKeyString } from './index.js'

/** Summary statistics for a group of values. */
export interface CellStat {
  n: number
  mean: number
  sd: number
}

/**
 * Mean and SAMPLE standard deviation (divided by n-1) of `values`.
 *
 * Uses the sample sd because each cell is a sample of repeated draws, not the
 * whole population. sd is 0 when n <= 1 (no spread definable); empty input
 * yields { n: 0, mean: 0, sd: 0 }.
 */
export function meanSd(values: number[]): CellStat {
  const n = values.length
  if (n === 0) return { n: 0, mean: 0, sd: 0 }

  const mean = values.reduce((sum, v) => sum + v, 0) / n
  if (n <= 1) return { n, mean, sd: 0 }

  const variance =
    values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (n - 1)
  return { n, mean, sd: Math.sqrt(variance) }
}

/**
 * Group `items` by their cell key and compute mean/sd per group.
 *
 * Returns a Map keyed by `cellKeyString(key)` so results are stable and easy
 * to look up.
 */
export function aggregateByCell(
  items: { key: CellKey; value: number }[],
): Map<string, CellStat> {
  const groups = new Map<string, number[]>()
  for (const { key, value } of items) {
    const k = cellKeyString(key)
    const arr = groups.get(k)
    if (arr) arr.push(value)
    else groups.set(k, [value])
  }

  const result = new Map<string, CellStat>()
  for (const [k, values] of groups) {
    result.set(k, meanSd(values))
  }
  return result
}
