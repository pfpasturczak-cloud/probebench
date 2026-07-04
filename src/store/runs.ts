import type Database from 'better-sqlite3'

/**
 * Row shape for a single `runs` insert. The freeze pipeline creates every run
 * in the `pending` state with a fixed `execution_order`; result columns
 * (response_text, usage_json, latency_ms, …) stay NULL until the executor runs
 * the run.
 */
export interface RunRow {
  id: string
  experimentId: string
  model: string
  conditionId: string
  taskId: string
  regenIndex: number
  status: string
  executionOrder: number
  paramsJson: string
  seed: number | null
  seedApplied: number | null
  attemptCount: number
  createdAt: number
  updatedAt: number
}

/** Insert a single run row. Intended to run inside a transaction. */
export function insertRun(db: Database.Database, row: RunRow): void {
  db.prepare(
    `INSERT INTO runs
       (id, experiment_id, model, condition_id, task_id, regen_index,
        status, execution_order, params_json, seed, seed_applied,
        attempt_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.experimentId,
    row.model,
    row.conditionId,
    row.taskId,
    row.regenIndex,
    row.status,
    row.executionOrder,
    row.paramsJson,
    row.seed,
    row.seedApplied,
    row.attemptCount,
    row.createdAt,
    row.updatedAt,
  )
}

/**
 * Count runs for an experiment grouped by status, returned as a
 * `{ [status]: count }` map. Statuses with zero rows are omitted.
 */
export function countRunsByStatus(
  db: Database.Database,
  experimentId: string,
): Record<string, number> {
  const rows = db
    .prepare(
      'SELECT status, count(*) AS c FROM runs WHERE experiment_id = ? GROUP BY status',
    )
    .all(experimentId) as { status: string; c: number }[]
  const out: Record<string, number> = {}
  for (const r of rows) out[r.status] = r.c
  return out
}
