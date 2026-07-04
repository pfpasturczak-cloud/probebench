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
 * This is spend ACCOUNTING, so it is deliberately robust rather than strict: a
 * run whose model is absent from `prices` contributes 0 (no throw — this keeps
 * the ceiling check from crashing mid-run), and a run with null `usage_json`
 * (never executed) contributes 0.
 *
 * BUT an unpriced model contributing 0 is a ceiling-integrity hazard: real API
 * cost the ceiling cannot see. Callers should pass `onUnpricedModel` to surface
 * it (the scheduler warns once per model) so silent-$0 spend never passes
 * unnoticed.
 */
export function currentSpendUsd(
  db: Database.Database,
  experimentId: string,
  prices: PriceTable,
  onUnpricedModel?: (model: string) => void,
): number {
  const rows = db
    .prepare(
      'SELECT model, usage_json FROM runs WHERE experiment_id = ? AND usage_json IS NOT NULL',
    )
    .all(experimentId) as { model: string; usage_json: string }[]

  let total = 0
  for (const row of rows) {
    const price = prices[row.model]
    if (price === undefined) {
      onUnpricedModel?.(row.model) // surface: this model's real cost is invisible to the ceiling
      continue
    }
    const usage = JSON.parse(row.usage_json) as StoredUsage
    total +=
      (usage.promptTokens - usage.cachedTokens) * price.input +
      usage.cachedTokens * price.cacheRead +
      usage.completionTokens * price.output
  }
  return total
}
