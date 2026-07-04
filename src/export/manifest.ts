import type Database from 'better-sqlite3'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { getExperiment } from '../store/experiments.js'
import { countRunsByStatus } from '../store/runs.js'
import { physicalOrderComparator } from '../runner/scheduler.js'
import { TOKENIZER_ID } from '../core/tokens.js'

/** Injected metadata for a manifest (kept out of export logic so it's deterministic). */
export interface ManifestMeta {
  adapterVersion: string
  /** epoch millis — passed in, never read from the clock inside export logic. */
  generatedAt: number
}

/** The reproducibility manifest for an experiment (see {@link buildManifest}). */
export interface Manifest {
  experimentId: string
  configHash: string
  adapterVersion: string
  generatedAt: number
  spendCeilingUsd: unknown
  pricingSnapshot: unknown
  docHashes: string[]
  /** Identifier of the tokenizer that produced documents.token_count. */
  tokenizer: string
  logicalOrder: string[]
  physicalOrder: string[]
  orderingNote: string
  runCountsByStatus: Record<string, number>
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
): Manifest {
  const exp = getExperiment(db, experimentId)
  if (!exp) throw new Error(`No experiment "${experimentId}"`)

  const rows = db
    .prepare(
      `SELECT id, model, condition_id, task_id, regen_index, execution_order
         FROM runs WHERE experiment_id = ?`,
    )
    .all(experimentId) as {
    id: string
    model: string
    condition_id: string
    task_id: string
    regen_index: number
    execution_order: number
  }[]

  const logicalOrder = rows
    .slice()
    .sort((a, b) => a.execution_order - b.execution_order)
    .map((r) => r.id)

  // Recompute the scheduler's cache-aware physical order using the SAME shared
  // comparator the scheduler dispatches with — including its (taskId, regenIndex)
  // tiebreak — so this records the exact order runs are sent, not just their
  // group placement.
  const physicalOrder = rows
    .slice()
    .sort((a, b) =>
      physicalOrderComparator(
        { model: a.model, conditionId: a.condition_id, taskId: a.task_id, regenIndex: a.regen_index },
        { model: b.model, conditionId: b.condition_id, taskId: b.task_id, regenIndex: b.regen_index },
      ),
    )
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
    tokenizer: TOKENIZER_ID,
    logicalOrder,
    physicalOrder,
    orderingNote:
      'logicalOrder = randomized execution_order set at freeze; physicalOrder = cache-aware (model, condition_id) dispatch order used at run time.',
    runCountsByStatus: countRunsByStatus(db, experimentId),
  }
}

/** Write a manifest object as pretty JSON, creating parent directories as needed. */
export function writeManifest(manifest: Manifest, filePath: string): void {
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
}
