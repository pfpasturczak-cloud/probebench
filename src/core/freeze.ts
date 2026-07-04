import type Database from 'better-sqlite3'
import { ExperimentConfigSchema } from './schema.js'
import { canonicalHash } from './hash.js'
import { expandMatrix } from '../runner/matrix.js'
import { orderRuns, seedFromString } from '../runner/order.js'
import { insertExperiment } from '../store/experiments.js'
import { insertRun } from '../store/runs.js'
import { getDocument } from '../store/documents.js'
import { runValidators, assertNoBlockers } from '../validators/index.js'
import { randomUUID } from 'node:crypto'

/** Outcome of a successful freeze. */
export interface FreezeResult {
  experimentId: string
  configHash: string
  runCount: number
}

/**
 * Freeze a validated experiment config into persisted state: one `experiments`
 * row, its `conditions` (+ `condition_documents` references), its `tasks`, and
 * the full, randomized matrix of `pending` runs.
 *
 * The whole persistence step runs inside a single `db.transaction`, so it is
 * atomic: if ANY insert throws (e.g. a `condition_documents` FK to a document
 * that hasn't been attached yet), nothing is written. Config validation happens
 * BEFORE the transaction, so an invalid config throws with zero DB effect too.
 *
 * `conditions[].documents` are treated as content-hash REFERENCES to rows that
 * already exist in `documents` (a prior step attaches them). We only insert the
 * reference rows here; we never write raw document content.
 */
export function freeze(
  db: Database.Database,
  rawConfig: unknown,
  pricingSnapshot: unknown,
  opts?: { experimentId?: string; now?: number },
): FreezeResult {
  // 1. Validate first — an invalid config throws before any DB write.
  const config = ExperimentConfigSchema.parse(rawConfig)

  // 1b. Run the template's declared rigor validators. A blocking verdict (e.g.
  // a length-match against an empty control doc) throws HERE, before the
  // transaction, so a blocked freeze writes nothing. Warnings do not block.
  assertNoBlockers(
    runValidators(config.validators, {
      config,
      docTokens: (hash) => getDocument(db, hash)?.tokenCount ?? 0,
    }),
  )

  // 2. Canonical fingerprint of the frozen config; also drives the order seed.
  const configHash = canonicalHash(config)

  const experimentId = opts?.experimentId ?? randomUUID()
  const now = opts?.now ?? Date.now()

  // 3. Expand + deterministically order the matrix (pure, no DB).
  const ordered = orderRuns(expandMatrix(config), seedFromString(configHash))

  // Resolution maps built from the config so RunSpecs (which carry only string
  // ids/labels) resolve to the generated condition ids and per-model seeds.
  const conditionIdByLabel = new Map<string, string>()
  config.conditions.forEach((cond, i) => {
    conditionIdByLabel.set(cond.label, `${experimentId}:cond:${i}`)
  })
  const seedByModel = new Map<string, number | undefined>()
  for (const m of config.models) seedByModel.set(m.id, m.seed)

  // 4. Persist atomically. Any throw rolls the whole transaction back.
  const persist = db.transaction(() => {
    insertExperiment(db, {
      id: experimentId,
      name: config.name,
      description: config.description,
      configJson: JSON.stringify(config),
      configHash,
      status: 'frozen',
      spendCeilingUsd: config.spendCeilingUsd,
      pricingSnapshotJson: JSON.stringify(pricingSnapshot),
      createdAt: now,
      frozenAt: now,
    })

    const insertCondition = db.prepare(
      `INSERT INTO conditions (id, experiment_id, label, system_prompt, prefix, suffix)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    const insertConditionDoc = db.prepare(
      `INSERT INTO condition_documents (condition_id, document_hash, position)
       VALUES (?, ?, ?)`,
    )
    config.conditions.forEach((cond, i) => {
      const conditionId = conditionIdByLabel.get(cond.label)!
      insertCondition.run(
        conditionId,
        experimentId,
        cond.label,
        cond.systemPrompt,
        cond.prefix,
        cond.suffix,
      )
      // Document references only — content is attached elsewhere. A missing
      // referenced hash trips the FK and rolls back the whole freeze.
      cond.documents.forEach((documentHash, position) => {
        insertConditionDoc.run(conditionId, documentHash, position)
      })
    })

    const insertTask = db.prepare(
      `INSERT INTO tasks (id, experiment_id, category, prompt_text, position)
       VALUES (?, ?, ?, ?, ?)`,
    )
    for (const task of config.tasks) {
      // Use the config task id directly as the row id.
      insertTask.run(task.id, experimentId, task.category, task.prompt, task.position)
    }

    // Resolve each run's decoding params + seed per-task: a task's `overrides`
    // win over the experiment defaults, falling back field-by-field. The
    // resolved values are snapshotted onto the run row, so the executor reads
    // exactly what was frozen (and the config hash already covers the overrides).
    const taskById = new Map(config.tasks.map((t) => [t.id, t]))
    ordered.forEach((spec, executionOrder) => {
      const ov = taskById.get(spec.taskId)?.overrides
      const resolvedTopP = ov?.topP ?? config.params.topP
      const resolvedParams: {
        temperature: number
        maxTokens: number
        topP?: number
        reasoning?: typeof config.params.reasoning
      } = {
        temperature: ov?.temperature ?? config.params.temperature,
        maxTokens: config.params.maxTokens,
      }
      if (resolvedTopP !== undefined) resolvedParams.topP = resolvedTopP
      // Carry the reasoning request through to the run (a per-task override isn't
      // supported for reasoning — it's an experiment-level decoding choice).
      if (config.params.reasoning !== undefined) resolvedParams.reasoning = config.params.reasoning
      const resolvedSeed = ov?.seed ?? seedByModel.get(spec.model) ?? null
      insertRun(db, {
        // Run id is derived from execution order by design; a frozen experiment
        // is immutable, so this order is stable. The UNIQUE(experiment_id, model,
        // condition_id, task_id, regen_index) constraint independently guarantees
        // matrix-cell uniqueness regardless of this id scheme.
        id: `${experimentId}:run:${executionOrder}`,
        experimentId,
        model: spec.model,
        conditionId: conditionIdByLabel.get(spec.conditionLabel)!,
        taskId: spec.taskId,
        regenIndex: spec.regenIndex,
        status: 'pending',
        executionOrder,
        paramsJson: JSON.stringify(resolvedParams),
        seed: resolvedSeed,
        seedApplied: null, // unknown until the run actually executes
        attemptCount: 0,
        createdAt: now,
        updatedAt: now,
      })
    })
  })

  persist()

  return { experimentId, configHash, runCount: ordered.length }
}
