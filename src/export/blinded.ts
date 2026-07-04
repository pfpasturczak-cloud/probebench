import type Database from 'better-sqlite3'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { orderRuns, seedFromString } from '../runner/order.js'
import { getExperiment } from '../store/experiments.js'

/** Default per-batch character budget for response text. */
const DEFAULT_BATCH_CHAR_BUDGET = 200_000

/**
 * One blinded response as seen by a judging session. Deliberately MINIMAL: the
 * judge sees the response text and the task it answers (the rubric question is
 * per-task context), but NOTHING that reveals the experimental arm — no
 * condition, no model, no regen index, not even the real run id.
 *
 * `reasoning` is the model's thinking trace. It is CONTENT the judge may read
 * (same category as `responseText`), not an arm-revealing label — it carries no
 * condition/model/regen information.
 */
export interface BlindedItem {
  neutralId: string
  taskId: string
  responseText: string
  reasoning: string
}

/**
 * One row of the SEPARATE key that maps a neutral id back to the real arm.
 * This is the artifact that MUST be kept out of the judging session.
 */
export interface KeyEntry {
  neutralId: string
  conditionLabel: string
  model: string
  regenIndex: number
  taskId: string
  runId: string
}

/** A blinded pack: batched blinded items plus the separate unblinding key. */
export interface BlindedPack {
  batches: BlindedItem[][]
  key: KeyEntry[]
}

interface OkRunRow {
  id: string
  model: string
  condition_label: string
  task_id: string
  regen_index: number
  response_text: string
  reasoning_text: string | null
}

/**
 * Build a deterministic blinded pack from an experiment's `ok` runs.
 *
 * Determinism: runs are shuffled with {@link orderRuns} seeded from the
 * experiment's `config_hash`, so the same frozen experiment always yields the
 * same neutral-id assignment and the same batching. Neutral ids are assigned in
 * shuffled order as `item-0001`, `item-0002`, … (zero-padded, stable).
 *
 * Only `ok` runs with a non-empty `response_text` are included. Batching is a
 * greedy fill by response-text length within `batchCharBudget`; a single item
 * larger than the budget occupies its own batch.
 */
export function buildBlindedPack(
  db: Database.Database,
  experimentId: string,
  opts?: { batchCharBudget?: number },
): BlindedPack {
  const budget = opts?.batchCharBudget ?? DEFAULT_BATCH_CHAR_BUDGET

  const exp = getExperiment(db, experimentId)
  if (!exp) throw new Error(`No experiment "${experimentId}"`)
  const configHash = String(exp.config_hash)

  // Load ok runs in a STABLE base order (execution_order) so the shuffle input
  // is itself deterministic before seeding.
  const rows = db
    .prepare(
      `SELECT r.id, r.model, c.label AS condition_label, r.task_id, r.regen_index,
              r.response_text, r.reasoning_text
         FROM runs r
         JOIN conditions c ON c.id = r.condition_id
        WHERE r.experiment_id = ? AND r.status = 'ok'
          AND r.response_text IS NOT NULL AND r.response_text <> ''
        ORDER BY r.execution_order`,
    )
    .all(experimentId) as OkRunRow[]

  // Deterministic shuffle keyed by the config hash.
  const shuffled = orderRuns(rows, seedFromString(configHash))

  // Zero-pad neutral ids to a stable width (min 4) so lexical order matches
  // numeric order for any pack size.
  const width = Math.max(4, String(shuffled.length).length)
  const items: BlindedItem[] = []
  const key: KeyEntry[] = []
  shuffled.forEach((r, i) => {
    const neutralId = `item-${String(i + 1).padStart(width, '0')}`
    items.push({
      neutralId,
      taskId: r.task_id,
      responseText: r.response_text,
      // Older runs predate reasoning capture; coerce null to ''.
      reasoning: r.reasoning_text ?? '',
    })
    key.push({
      neutralId,
      conditionLabel: r.condition_label,
      model: r.model,
      regenIndex: r.regen_index,
      taskId: r.task_id,
      runId: r.id,
    })
  })

  // Greedy fill by response-text length. An item bigger than the whole budget
  // still gets flushed on its own (never dropped, never split).
  const batches: BlindedItem[][] = []
  let current: BlindedItem[] = []
  let currentLen = 0
  for (const item of items) {
    const len = item.responseText.length
    if (current.length > 0 && currentLen + len > budget) {
      batches.push(current)
      current = []
      currentLen = 0
    }
    current.push(item)
    currentLen += len
  }
  if (current.length > 0) batches.push(current)

  return { batches, key }
}

/**
 * Write a blinded pack to disk with the KEY SEPARATED from the pack:
 *   - `<outDir>/blinded_pack/batch_NN.json` — the blinded items (judging input)
 *   - `<outDir>/key.json` — the unblinding key, at outDir ROOT (never inside
 *     blinded_pack/), so a judging session can be handed `blinded_pack/` alone.
 *
 * Batch indices are zero-padded to a stable width. Parent directories are
 * created as needed.
 */
export function writeBlindedPack(pack: BlindedPack, outDir: string): void {
  const packDir = join(outDir, 'blinded_pack')
  mkdirSync(packDir, { recursive: true })

  const width = Math.max(2, String(pack.batches.length).length)
  pack.batches.forEach((batch, i) => {
    const name = `batch_${String(i + 1).padStart(width, '0')}.json`
    writeFileSync(join(packDir, name), JSON.stringify(batch, null, 2) + '\n', 'utf8')
  })

  // The key lives OUTSIDE blinded_pack/ — this separation is the whole point.
  writeFileSync(join(outDir, 'key.json'), JSON.stringify(pack.key, null, 2) + '\n', 'utf8')
}
