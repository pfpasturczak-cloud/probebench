import type Database from 'better-sqlite3'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { getExperiment } from '../store/experiments.js'
import { countRunsByStatus } from '../store/runs.js'

/** Injected metadata for a manifest (kept out of export logic so it's deterministic). */
export interface ManifestMeta {
  adapterVersion: string
  /** epoch millis — passed in, never read from the clock inside export logic. */
  generatedAt: number
}

/**
 * Build the reproducibility manifest for an experiment: a plain, serializable
 * object recording everything needed to trust and reproduce the run.
 *
 * Notably it records BOTH run orderings:
 *   - `logicalOrder` — run ids in `execution_order`, the randomized order set at
 *     freeze (the order that matters for methodology / anti-position-bias).
 *   - `physicalOrder` — run ids sorted by `(model, condition_id)`, the
 *     cache-aware dispatch order the scheduler actually uses at run time.
 * Recording both makes the difference auditable.
 */
export function buildManifest(
  db: Database.Database,
  experimentId: string,
  meta: ManifestMeta,
): object {
  const exp = getExperiment(db, experimentId)
  if (!exp) throw new Error(`No experiment "${experimentId}"`)

  const rows = db
    .prepare(
      `SELECT id, model, condition_id, execution_order
         FROM runs WHERE experiment_id = ?`,
    )
    .all(experimentId) as {
    id: string
    model: string
    condition_id: string
    execution_order: number
  }[]

  const logicalOrder = rows
    .slice()
    .sort((a, b) => a.execution_order - b.execution_order)
    .map((r) => r.id)

  // Recompute the scheduler's cache-aware physical order: group by
  // (model, condition_id). Mirrors runner/scheduler.ts.
  const physicalOrder = rows
    .slice()
    .sort((a, b) => {
      if (a.model !== b.model) return a.model < b.model ? -1 : 1
      if (a.condition_id !== b.condition_id) return a.condition_id < b.condition_id ? -1 : 1
      return 0
    })
    .map((r) => r.id)

  const docHashes = (
    db
      .prepare(
        `SELECT DISTINCT cd.document_hash AS h
           FROM condition_documents cd
           JOIN conditions c ON c.id = cd.condition_id
          WHERE c.experiment_id = ?
          ORDER BY cd.document_hash`,
      )
      .all(experimentId) as { h: string }[]
  ).map((r) => r.h)

  const pricingSnapshot =
    exp.pricing_snapshot_json == null ? null : JSON.parse(String(exp.pricing_snapshot_json))

  return {
    experimentId,
    configHash: String(exp.config_hash),
    adapterVersion: meta.adapterVersion,
    generatedAt: meta.generatedAt,
    spendCeilingUsd: exp.spend_ceiling_usd,
    pricingSnapshot,
    docHashes,
    logicalOrder,
    physicalOrder,
    orderingNote:
      'logicalOrder = randomized execution_order set at freeze; physicalOrder = cache-aware (model, condition_id) dispatch order used at run time.',
    runCountsByStatus: countRunsByStatus(db, experimentId),
  }
}

/** Write a manifest object as pretty JSON, creating parent directories as needed. */
export function writeManifest(manifest: object, filePath: string): void {
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
}
