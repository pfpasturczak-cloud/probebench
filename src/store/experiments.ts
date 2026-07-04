import type Database from 'better-sqlite3'

/**
 * Row shape for the `experiments` table, insertable via {@link insertExperiment}.
 * Values are already serialized/normalized by the caller (JSON strings, epoch
 * millis, etc.) — this module is a thin, typed insert helper, not a validator.
 */
export interface ExperimentRow {
  id: string
  name: string
  description: string
  configJson: string
  configHash: string
  status: string
  spendCeilingUsd: number
  pricingSnapshotJson: string
  createdAt: number
  frozenAt: number | null
}

/** Insert a single experiment row. Intended to run inside a transaction. */
export function insertExperiment(db: Database.Database, row: ExperimentRow): void {
  db.prepare(
    `INSERT INTO experiments
       (id, name, description, config_json, config_hash, status,
        spend_ceiling_usd, pricing_snapshot_json, created_at, frozen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.name,
    row.description,
    row.configJson,
    row.configHash,
    row.status,
    row.spendCeilingUsd,
    row.pricingSnapshotJson,
    row.createdAt,
    row.frozenAt,
  )
}

/**
 * Fetch an experiment by id, or `undefined` if none exists. Returns the raw
 * snake_case row (the columns callers/tests care about).
 */
export function getExperiment(
  db: Database.Database,
  id: string,
): Record<string, unknown> | undefined {
  return db.prepare('SELECT * FROM experiments WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined
}
