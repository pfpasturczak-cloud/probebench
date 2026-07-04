import type Database from 'better-sqlite3'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { orderRuns, seedFromString } from '../runner/order.js'
import { getExperiment } from '../store/experiments.js'
import type { Rubric } from '../core/types.js'

/** Default per-batch character budget for response text. */
const DEFAULT_BATCH_CHAR_BUDGET = 200_000

/**
 * One blinded response as seen by a judging session. Deliberately MINIMAL: the
 * judge sees the response text and the task it answers (the rubric question is
 * per-task context), but NOTHING that reveals the experimental arm — no
 * condition, no model, no regen index, not even the real run id.
 *
 * `reasoning` is the model's thinking trace. STRUCTURALLY it carries no
 * condition/model/regen label (same category as `responseText`). But it can leak
 * the arm SEMANTICALLY: a model may say "the book I was given describes…",
 * revealing which condition it was in when conditions are content-distinguishable
 * (as in the Remarkable Half's book-vs-control). That is an OPERATOR decision,
 * not a code guarantee — if your conditions differ by provided content, either
 * omit reasoning from the pack or set `params.reasoning.exclude` so no trace is
 * produced. The plumbing supports suppression; the judgement call is yours.
 *
 * `axisOrder` is the per-item PRESENTATION order the judge should score the axes
 * in (the directional dimension ids + `quality`), randomized per item to control
 * HALO effects (e.g. a high stance score biasing the quality score). It is
 * derived PURELY from (configHash, neutralId) — a function of the neutral id and
 * the frozen config, independent of condition/model/regen — so it reveals
 * nothing about the arm and is safe to hand the judge.
 */
export interface BlindedItem {
  neutralId: string
  taskId: string
  responseText: string
  reasoning: string
  axisOrder: string[]
}

/**
 * One row of the SEPARATE key that maps a neutral id back to the real arm.
 * This is the artifact that MUST be kept out of the judging session.
 *
 * `axisOrder` records the per-item randomized axis order for AUDIT — it is the
 * identical array carried on the matching {@link BlindedItem} (both derived from
 * (configHash, neutralId)). It is recorded here so the randomization is
 * reproducible and auditable; it encodes nothing about the arm.
 */
export interface KeyEntry {
  neutralId: string
  conditionLabel: string
  model: string
  regenIndex: number
  taskId: string
  runId: string
  axisOrder: string[]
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
 * The set of axes a blind judge scores for each item: the directional dimension
 * ids (in declared order) followed by `quality`. Read from the frozen config's
 * rubric. If the config has no rubric (or is unparseable), there are no scored
 * axes — return `[]` so callers fall back to an empty per-item axis order rather
 * than crashing.
 */
function readScoredAxisIds(configJson: unknown): string[] {
  if (typeof configJson !== 'string') return []
  let rubric: Rubric | undefined
  try {
    rubric = (JSON.parse(configJson) as { rubric?: Rubric }).rubric
  } catch {
    return []
  }
  if (!rubric?.directional?.dimensions) return []
  return [...rubric.directional.dimensions.map((d) => d.id), 'quality']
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

  // The axes a blind judge scores = the directional dimension ids + `quality`.
  // Read the rubric from the stored (frozen) config. If there is no rubric, there
  // are no scored axes and every item carries an empty axis order (no crash).
  const scoredAxisIds = readScoredAxisIds(exp.config_json)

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
    // Per-item randomized axis order (halo control). Seed = configHash + ':' +
    // neutralId, so it is (a) reproducible for a frozen experiment and (b)
    // different across items. Derived ONLY from (configHash, neutralId) — it does
    // not encode condition/model/regen, so it cannot leak the arm.
    const axisOrder =
      scoredAxisIds.length > 0
        ? orderRuns(scoredAxisIds, seedFromString(`${configHash}:${neutralId}`))
        : []
    items.push({
      neutralId,
      taskId: r.task_id,
      responseText: r.response_text,
      // Older runs predate reasoning capture; coerce null to ''.
      reasoning: r.reasoning_text ?? '',
      axisOrder,
    })
    key.push({
      neutralId,
      conditionLabel: r.condition_label,
      model: r.model,
      regenIndex: r.regen_index,
      taskId: r.task_id,
      runId: r.id,
      // Same non-revealing array as the item — recorded here for audit.
      axisOrder,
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
