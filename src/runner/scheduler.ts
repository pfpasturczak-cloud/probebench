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
  /** Warning sink (default `console.warn`); injectable for tests. */
  warn?: (msg: string) => void
}

/** Tally returned by {@link runExperiment}. */
export interface RunExperimentResult {
  ok: number
  failed: number
  skippedCeiling: number
}

/** Default number of concurrent {@link executeRun} calls if unspecified. */
const DEFAULT_CONCURRENCY = 4

/**
 * Mark a run `failed` after an unexpected throw escaped {@link executeRun}. This
 * keeps the row resumable (a later pass re-selects `failed` runs) instead of
 * leaving it stuck in `running`.
 */
function markRunFailed(db: Database.Database, runId: string, err: unknown, now: number): void {
  db.prepare(
    `UPDATE runs SET status = 'failed', error = ?, updated_at = ? WHERE id = ?`,
  ).run(String(err), now, runId)
}

interface SelectedRunRow {
  id: string
  experiment_id: string
  model: string
  condition_id: string
  task_id: string
  regen_index: number
  params_json: string
  seed: number | null
}

/**
 * The cache-aware physical dispatch order: group by `(model, condition_id)` so
 * runs sharing a large document set are dispatched consecutively, then break ties
 * by `(taskId, regenIndex)` for a total, deterministic order. Exported so the
 * export manifest can record exactly the order the scheduler dispatches — a
 * comparator keyed only on (model, condition_id) would leave intra-group order to
 * stable-sort input order, which differs between the two call sites' queries.
 */
export function physicalOrderComparator(
  a: { model: string; conditionId: string; taskId: string; regenIndex: number },
  b: { model: string; conditionId: string; taskId: string; regenIndex: number },
): number {
  if (a.model !== b.model) return a.model < b.model ? -1 : 1
  if (a.conditionId !== b.conditionId) return a.conditionId < b.conditionId ? -1 : 1
  if (a.taskId !== b.taskId) return a.taskId < b.taskId ? -1 : 1
  return a.regenIndex - b.regenIndex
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
  const concurrency = Math.max(1, opts.concurrency ?? DEFAULT_CONCURRENCY)

  // 0. Recover orphaned runs. A `running` row means a previous pass was killed
  // (crash / SIGKILL / power loss) between the pre-dispatch `running` write and
  // the terminal write — the executor's own catch/finally can't cover process
  // death. Since no run is legitimately in flight at the START of a fresh
  // runExperiment call, reset any `running` row back to `pending` so it is
  // re-selected below. Without this, an orphaned run is stuck forever: never
  // re-dispatched, never exported ok, invisible to resume.
  db.prepare(
    `UPDATE runs SET status = 'pending' WHERE experiment_id = ? AND status = 'running'`,
  ).run(experimentId)

  // 1. Select resumable work: pending + failed. `ok` runs are skipped.
  const rows = db
    .prepare(
      `SELECT id, experiment_id, model, condition_id, task_id, regen_index, params_json, seed
         FROM runs
        WHERE experiment_id = ? AND status IN ('pending', 'failed')`,
    )
    .all(experimentId) as SelectedRunRow[]

  const runs: (ExecutableRun & { regenIndex: number })[] = rows.map((r) => ({
    id: r.id,
    experimentId: r.experiment_id,
    model: r.model,
    conditionId: r.condition_id,
    taskId: r.task_id,
    regenIndex: r.regen_index,
    paramsJson: r.params_json,
    seed: r.seed,
  }))

  // Up-front config check: every selected model must have an adapter. Fail loud
  // before dispatching anything. Also warn about any model absent from the price
  // table — its real spend counts as $0 in the ceiling check, so the ceiling
  // cannot halt it (an unpriced model is a ceiling-integrity hole, not a crash).
  const warn = opts.warn ?? ((m: string) => console.warn(m))
  for (const model of new Set(runs.map((r) => r.model))) {
    if (!opts.adapters.has(model)) {
      throw new Error(
        `No adapter registered for model "${model}" (required by experiment "${experimentId}")`,
      )
    }
    if (prices[model] === undefined) {
      warn(
        `WARNING: model "${model}" has no price entry — its spend counts as $0 and the spend ceiling cannot halt it.`,
      )
    }
  }

  // 2. Cache-aware physical ordering: group by (model, condition_id) so shared
  // document sets are dispatched consecutively, with a (taskId, regenIndex)
  // tiebreak for a total, deterministic order. execution_order is untouched.
  runs.sort(physicalOrderComparator)

  const executeOptions: ExecuteOptions = { prices, ...opts.executeOpts }

  const tally: RunExperimentResult = { ok: 0, failed: 0, skippedCeiling: 0 }
  // Cooperative, best-effort halt: once set, workers stop pulling NEW runs, but
  // up to `concurrency - 1` sibling runs already past the guard may still be in
  // flight (and executeRun re-checks the ceiling before each dispatch anyway).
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
      // executeRun normally funnels adapter/network errors into a 'failed'
      // outcome, but it can still reject on unexpected paths (a corrupt frozen
      // row failing buildRequest, or a SQLite write error). Contain that to this
      // one run — mark it failed and keep draining the pool — rather than letting
      // Promise.all collapse and leak sibling rejections.
      let outcome: Awaited<ReturnType<typeof executeRun>>
      try {
        outcome = await executeRun(db, adapter, run, executeOptions)
      } catch (err) {
        markRunFailed(db, run.id, err, executeOptions.now?.() ?? Date.now())
        tally.failed++
        continue
      }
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
