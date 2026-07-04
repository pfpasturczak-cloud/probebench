import type Database from 'better-sqlite3'
import type { ProviderAdapter } from '../providers/types.js'
import { DEFAULT_PRICE_TABLE, type PriceTable } from '../core/pricing.js'
import { executeRun, type ExecutableRun, type ExecuteOptions } from './execute.js'

/** Options controlling a {@link runExperiment} pass. */
export interface RunExperimentOptions {
  /** Map from model id → the {@link ProviderAdapter} that serves that model. */
  adapters: Map<string, ProviderAdapter>
  /** Price table for the ceiling check (default {@link DEFAULT_PRICE_TABLE}). */
  prices?: PriceTable
  /** Max number of {@link executeRun} calls in flight at once (default 4). */
  concurrency?: number
  /** Extra {@link executeRun} options (retries, injected sleep/clock) forwarded to each call. */
  executeOpts?: Partial<ExecuteOptions>
}

/** Tally returned by {@link runExperiment}. */
export interface RunExperimentResult {
  ok: number
  failed: number
  skippedCeiling: number
}

interface SelectedRunRow {
  id: string
  experiment_id: string
  model: string
  condition_id: string
  task_id: string
  params_json: string
  seed: number | null
}

/**
 * Run (or resume) an experiment: dispatch its outstanding runs through the
 * provider adapters with bounded concurrency, cache-aware ordering, and a spend
 * ceiling halt.
 *
 * Selection & resume: only runs whose status is `pending` or `failed` are
 * dispatched. Runs already `ok` are skipped entirely and never re-dispatched, so
 * calling this again after a partial run is idempotent for completed work.
 *
 * Cache-aware physical order: the selected runs are dispatched sorted by
 * `(model, condition_id)` so every run sharing a model+condition — and thus the
 * same large, cacheable document set — is dispatched consecutively to warm and
 * reuse the provider cache. This PHYSICAL dispatch order deliberately differs
 * from each run's stored `execution_order` (the randomized LOGICAL order set at
 * freeze); `execution_order` is never modified here.
 *
 * Bounded concurrency: at most `concurrency` {@link executeRun} calls are in
 * flight at once, via a fixed worker pool over the sorted index.
 *
 * Ceiling halt: {@link executeRun} checks the spend ceiling before each dispatch
 * and returns `'skipped-ceiling'` once the ceiling is met. On the first such
 * result the scheduler stops handing out new work (in-flight runs are allowed to
 * finish); remaining runs stay `pending` and are resumable on a later call.
 *
 * A selected run whose model has no registered adapter is a config error and
 * throws (naming the model) BEFORE any dispatch.
 */
export async function runExperiment(
  db: Database.Database,
  experimentId: string,
  opts: RunExperimentOptions,
): Promise<RunExperimentResult> {
  const prices = opts.prices ?? DEFAULT_PRICE_TABLE
  const concurrency = Math.max(1, opts.concurrency ?? 4)

  // 1. Select resumable work: pending + failed. `ok` runs are skipped.
  const rows = db
    .prepare(
      `SELECT id, experiment_id, model, condition_id, task_id, params_json, seed
         FROM runs
        WHERE experiment_id = ? AND status IN ('pending', 'failed')`,
    )
    .all(experimentId) as SelectedRunRow[]

  const runs: ExecutableRun[] = rows.map((r) => ({
    id: r.id,
    experimentId: r.experiment_id,
    model: r.model,
    conditionId: r.condition_id,
    taskId: r.task_id,
    paramsJson: r.params_json,
    seed: r.seed,
  }))

  // Up-front config check: every selected model must have an adapter. Fail loud
  // before dispatching anything.
  for (const model of new Set(runs.map((r) => r.model))) {
    if (!opts.adapters.has(model)) {
      throw new Error(
        `No adapter registered for model "${model}" (required by experiment "${experimentId}")`,
      )
    }
  }

  // 2. Cache-aware physical ordering: group by (model, condition_id) so shared
  // document sets are dispatched consecutively. execution_order is untouched.
  runs.sort((a, b) => {
    if (a.model !== b.model) return a.model < b.model ? -1 : 1
    if (a.conditionId !== b.conditionId) return a.conditionId < b.conditionId ? -1 : 1
    return 0
  })

  const executeOptions: ExecuteOptions = { prices, ...opts.executeOpts }

  const tally: RunExperimentResult = { ok: 0, failed: 0, skippedCeiling: 0 }
  // Once the ceiling is hit, workers stop pulling new runs; in-flight ones finish.
  let ceilingHit = false
  let next = 0

  // 3. Bounded worker pool over the sorted index.
  const worker = async (): Promise<void> => {
    for (;;) {
      if (ceilingHit) return
      const index = next++
      if (index >= runs.length) return
      const run = runs[index]
      const adapter = opts.adapters.get(run.model)!
      const outcome = await executeRun(db, adapter, run, executeOptions)
      if (outcome === 'ok') tally.ok++
      else if (outcome === 'failed') tally.failed++
      else {
        tally.skippedCeiling++
        ceilingHit = true
        return
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, runs.length || 1) }, () => worker()),
  )

  return tally
}
