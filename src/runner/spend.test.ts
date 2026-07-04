import { describe, it, expect } from 'vitest'
import { openDb } from '../store/db.js'
import type { PriceTable } from '../core/pricing.js'
import { currentSpendUsd } from './spend.js'

/**
 * Insert a bare experiment row (plus a condition + task the runs can reference)
 * good enough for spend accounting. Condition/task ids are `${id}:c` / `${id}:t`.
 */
function seedExperiment(db: ReturnType<typeof openDb>, id: string): void {
  db.prepare(
    `INSERT INTO experiments
       (id, name, description, config_json, config_hash, status, spend_ceiling_usd,
        pricing_snapshot_json, created_at, frozen_at)
     VALUES (?, 'n', null, '{}', 'h', 'frozen', 100, null, 0, 0)`,
  ).run(id)
  db.prepare(
    `INSERT INTO conditions (id, experiment_id, label, system_prompt, prefix, suffix)
     VALUES (?, ?, 'c', null, null, null)`,
  ).run(`${id}:c`, id)
  db.prepare(
    `INSERT INTO tasks (id, experiment_id, category, prompt_text, position)
     VALUES (?, ?, 'cat', 'p', 0)`,
  ).run(`${id}:t`, id)
}

/** Insert a minimal run row with the given model + usage_json. */
function seedRun(
  db: ReturnType<typeof openDb>,
  args: {
    id: string
    experimentId: string
    model: string
    usageJson: string | null
  },
): void {
  db.prepare(
    `INSERT INTO runs
       (id, experiment_id, model, condition_id, task_id, regen_index, status,
        execution_order, params_json, usage_json, attempt_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, 'ok', 0, '{}', ?, 0, 0, 0)`,
  ).run(
    args.id,
    args.experimentId,
    args.model,
    `${args.experimentId}:c`,
    `${args.experimentId}:t`,
    args.usageJson,
  )
}

const PRICES: PriceTable = {
  'model-a': { input: 0.00001, output: 0.00002, cacheRead: 0.000001 },
  'model-b': { input: 0.0000005, output: 0.000001, cacheRead: 0.0000001 },
}

describe('currentSpendUsd', () => {
  it('sums per-model cost from usage_json, billing cached tokens at cacheRead', () => {
    const db = openDb(':memory:')
    seedExperiment(db, 'exp')
    // model-a: prompt 1000 (200 cached), completion 500.
    // cost = (1000-200)*0.00001 + 200*0.000001 + 500*0.00002
    //      = 0.008 + 0.0002 + 0.01 = 0.0182
    seedRun(db, {
      id: 'r1',
      experimentId: 'exp',
      model: 'model-a',
      usageJson: JSON.stringify({ promptTokens: 1000, completionTokens: 500, cachedTokens: 200 }),
    })
    // model-b: prompt 2000 (0 cached), completion 100.
    // cost = 2000*0.0000005 + 0 + 100*0.000001 = 0.001 + 0.0001 = 0.0011
    seedRun(db, {
      id: 'r2',
      experimentId: 'exp',
      model: 'model-b',
      usageJson: JSON.stringify({ promptTokens: 2000, completionTokens: 100, cachedTokens: 0 }),
    })

    expect(currentSpendUsd(db, 'exp', PRICES)).toBeCloseTo(0.0182 + 0.0011, 10)
    db.close()
  })

  it('treats runs with null usage_json as zero cost', () => {
    const db = openDb(':memory:')
    seedExperiment(db, 'exp')
    seedRun(db, { id: 'r1', experimentId: 'exp', model: 'model-a', usageJson: null })
    expect(currentSpendUsd(db, 'exp', PRICES)).toBe(0)
    db.close()
  })

  it('treats an unknown model as zero cost and does not throw', () => {
    const db = openDb(':memory:')
    seedExperiment(db, 'exp')
    seedRun(db, {
      id: 'r1',
      experimentId: 'exp',
      model: 'not-in-table',
      usageJson: JSON.stringify({ promptTokens: 1000, completionTokens: 500, cachedTokens: 0 }),
    })
    expect(currentSpendUsd(db, 'exp', PRICES)).toBe(0)
    db.close()
  })

  it('only counts runs belonging to the given experiment', () => {
    const db = openDb(':memory:')
    seedExperiment(db, 'exp')
    seedExperiment(db, 'other')
    seedRun(db, {
      id: 'r1',
      experimentId: 'other',
      model: 'model-a',
      usageJson: JSON.stringify({ promptTokens: 1000, completionTokens: 500, cachedTokens: 0 }),
    })
    expect(currentSpendUsd(db, 'exp', PRICES)).toBe(0)
    db.close()
  })
})
