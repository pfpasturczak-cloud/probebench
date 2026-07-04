import type Database from 'better-sqlite3'
import type { PriceTable } from '../core/pricing.js'

/** Shape of the `usage_json` blob persisted on each executed run. */
interface StoredUsage {
  promptTokens: number
  completionTokens: number
  cachedTokens: number
}

/**
 * Actual dollars spent so far by an experiment: the sum, over every run that
 * has a non-null `usage_json`, of the billed cost of that run's token usage at
 * the run's own model price.
 *
 * Per run: cached prompt tokens are billed at `cacheRead`, the remaining prompt
 * tokens at `input`, and completion tokens at `output`:
 *   (promptTokens - cachedTokens) * input + cachedTokens * cacheRead
 *     + completionTokens * output
 *
 * This is spend ACCOUNTING, so it is deliberately robust rather than strict:
 * a run whose model is absent from `prices` contributes 0 (no throw — pricing
 * gaps are the estimator's concern, not the ceiling's), and a run with null
 * `usage_json` (never executed) contributes 0.
 */
export function currentSpendUsd(
  db: Database.Database,
  experimentId: string,
  prices: PriceTable,
): number {
  const rows = db
    .prepare(
      'SELECT model, usage_json FROM runs WHERE experiment_id = ? AND usage_json IS NOT NULL',
    )
    .all(experimentId) as { model: string; usage_json: string }[]

  let total = 0
  for (const row of rows) {
    const price = prices[row.model]
    if (price === undefined) continue // unknown model → 0, do not throw
    const usage = JSON.parse(row.usage_json) as StoredUsage
    total +=
      (usage.promptTokens - usage.cachedTokens) * price.input +
      usage.cachedTokens * price.cacheRead +
      usage.completionTokens * price.output
  }
  return total
}
