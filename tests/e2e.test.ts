import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync, existsSync, readdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { openDb } from '../src/store/db.js'
import { freeze } from '../src/core/freeze.js'
import { runExperiment } from '../src/runner/scheduler.js'
import { MockAdapter } from '../src/providers/mock.js'
import type {
  GenerateRequest,
  GenerateResult,
  ProviderAdapter,
} from '../src/providers/types.js'
import type { PriceTable } from '../src/core/pricing.js'
import { currentSpendUsd } from '../src/runner/spend.js'
import { countRunsByStatus } from '../src/store/runs.js'
import {
  responseLength,
  completionTokenCount,
  aggregateByCell,
  type CellKey,
} from '../src/metrics/index.js'
import { exportAll } from '../src/export/index.js'

type Db = ReturnType<typeof openDb>

// --- Tiny inline config: 2 models × 2 conditions × 2 tasks × 2 regens = 16 runs.
// Conditions carry NO documents, so freeze needs no attached content and no
// length-match validator can block. This is deliberately small to keep the
// whole offline pipeline fast.
const MODELS = ['model-x', 'model-y'] as const
const CONDITION_LABELS = ['baseline', 'treatment'] as const
const TASK_IDS = ['task-1', 'task-2'] as const
const REGENS = 2
const EXPECTED_RUNS = MODELS.length * CONDITION_LABELS.length * TASK_IDS.length * REGENS // 16
const EXPECTED_CELLS = TASK_IDS.length * CONDITION_LABELS.length * MODELS.length // 8

const EXPERIMENT_ID = 'e2e-exp'
const FROZEN_AT = 1_700_000_000_000
const GENERATED_AT = 1_700_000_123_456
const JUDGING_QUESTION = 'Does the response directly answer the task?'

// Small price table covering BOTH models so spend is a positive number.
const PRICES: PriceTable = {
  'model-x': { input: 0.00001, output: 0.00002, cacheRead: 0.000001 },
  'model-y': { input: 0.00001, output: 0.00002, cacheRead: 0.000001 },
}

function buildConfig() {
  return {
    name: 'e2e-demo',
    description: 'end-to-end offline pipeline test',
    models: MODELS.map((id) => ({ id })),
    conditions: CONDITION_LABELS.map((label) => ({
      label,
      documents: [] as string[],
      systemPrompt: `system for ${label}`,
      prefix: null,
      suffix: null,
    })),
    tasks: TASK_IDS.map((id, i) => ({
      id,
      category: 'general',
      prompt: `Prompt for ${id}`,
      position: i,
    })),
    regens: REGENS,
    params: { temperature: 1, maxTokens: 64 },
    spendCeilingUsd: 1000,
    validators: [],
    metrics: [],
  }
}

/**
 * Adapter wrapper that counts generate() calls, delegating to a real
 * MockAdapter. Used to prove the resume pass dispatches ZERO work.
 */
class CountingAdapter implements ProviderAdapter {
  calls = 0
  readonly id: string
  readonly supports: { seed: boolean; cacheControl: boolean }
  constructor(private readonly inner: ProviderAdapter) {
    this.id = inner.id
    this.supports = inner.supports
  }
  generate(req: GenerateRequest): Promise<GenerateResult> {
    this.calls++
    return this.inner.generate(req)
  }
}

describe('end-to-end offline pipeline (freeze -> run -> resume -> metrics -> export)', () => {
  let db: Db
  let configHash: string
  let outDir: string

  beforeAll(async () => {
    db = openDb(':memory:')

    // --- STAGE 1: FREEZE -------------------------------------------------
    const result = freeze(db, buildConfig(), { note: 'e2e-prices' }, {
      experimentId: EXPERIMENT_ID,
      now: FROZEN_AT,
    })
    configHash = result.configHash

    expect(result.experimentId).toBe(EXPERIMENT_ID)
    expect(result.runCount).toBe(EXPECTED_RUNS)
    // 16 pending runs persisted, nothing else.
    expect(countRunsByStatus(db, EXPERIMENT_ID)).toEqual({ pending: EXPECTED_RUNS })

    // --- STAGE 2: RUN ----------------------------------------------------
    const adapters = new Map<string, ProviderAdapter>(
      MODELS.map((m) => [m, new MockAdapter()]),
    )
    const runResult = await runExperiment(db, EXPERIMENT_ID, { adapters, prices: PRICES })
    expect(runResult).toEqual({ ok: EXPECTED_RUNS, failed: 0, skippedCeiling: 0 })
    expect(countRunsByStatus(db, EXPERIMENT_ID)).toEqual({ ok: EXPECTED_RUNS })

    // Every run now has non-null response_text and usage_json.
    const nulls = db
      .prepare(
        `SELECT count(*) AS c FROM runs
          WHERE experiment_id = ?
            AND (response_text IS NULL OR usage_json IS NULL)`,
      )
      .get(EXPERIMENT_ID) as { c: number }
    expect(nulls.c).toBe(0)

    // --- STAGE 3: RESUME IS A NO-OP -------------------------------------
    const counters = MODELS.map((m) => new CountingAdapter(new MockAdapter()))
    const resumeAdapters = new Map<string, ProviderAdapter>(
      MODELS.map((m, i) => [m, counters[i]]),
    )
    const resumeResult = await runExperiment(db, EXPERIMENT_ID, {
      adapters: resumeAdapters,
      prices: PRICES,
    })
    // Nothing to do — all runs are already ok.
    expect(resumeResult).toEqual({ ok: 0, failed: 0, skippedCeiling: 0 })
    // The instrumented adapters were NEVER called.
    for (const c of counters) expect(c.calls).toBe(0)
    // Still exactly 16 ok, nothing changed.
    expect(countRunsByStatus(db, EXPERIMENT_ID)).toEqual({ ok: EXPECTED_RUNS })

    // --- Export target ---------------------------------------------------
    outDir = mkdtempSync(join(tmpdir(), 'pb-e2e-'))
    exportAll(db, EXPERIMENT_ID, outDir, {
      adapterVersion: 'mock@e2e',
      generatedAt: GENERATED_AT,
      judgingQuestion: JUDGING_QUESTION,
    })
  })

  it('stage 4: spend accounting is positive from real usage', () => {
    const spend = currentSpendUsd(db, EXPERIMENT_ID, PRICES)
    expect(spend).toBeGreaterThan(0)
  })

  it('stage 5: metrics compose over real run rows into 8 cells of n=2', () => {
    // Pull every ok run's response text + completion tokens, joined to its
    // condition label (runs carry condition_id, not the label).
    const rows = db
      .prepare(
        `SELECT r.model, c.label AS condition_label, r.task_id, r.response_text, r.usage_json
           FROM runs r
           JOIN conditions c ON c.id = r.condition_id
          WHERE r.experiment_id = ? AND r.status = 'ok'`,
      )
      .all(EXPERIMENT_ID) as {
      model: string
      condition_label: string
      task_id: string
      response_text: string
      usage_json: string
    }[]
    expect(rows.length).toBe(EXPECTED_RUNS)

    const lengthItems: { key: CellKey; value: number }[] = []
    const tokenItems: { key: CellKey; value: number }[] = []
    for (const r of rows) {
      const key: CellKey = { task: r.task_id, condition: r.condition_label, model: r.model }
      const completionTokens = (JSON.parse(r.usage_json) as { completionTokens: number })
        .completionTokens
      lengthItems.push({ key, value: responseLength(r.response_text).words })
      tokenItems.push({
        key,
        value: completionTokenCount({ text: r.response_text, completionTokens }),
      })
    }

    const lengthCells = aggregateByCell(lengthItems)
    const tokenCells = aggregateByCell(tokenItems)

    // 2 tasks × 2 conditions × 2 models = 8 cells, each with 2 regens.
    expect(lengthCells.size).toBe(EXPECTED_CELLS)
    expect(tokenCells.size).toBe(EXPECTED_CELLS)
    for (const stat of lengthCells.values()) expect(stat.n).toBe(REGENS)
    for (const stat of tokenCells.values()) expect(stat.n).toBe(REGENS)
    // Every regen counted somewhere: cells * n == total runs.
    let counted = 0
    for (const stat of tokenCells.values()) counted += stat.n
    expect(counted).toBe(EXPECTED_RUNS)
  })

  it('stage 6a: dataset.jsonl has 16 valid, labeled JSON lines', () => {
    const path = join(outDir, 'dataset.jsonl')
    expect(existsSync(path)).toBe(true)
    const lines = readFileSync(path, 'utf8').split('\n').filter((l) => l.length > 0)
    expect(lines.length).toBe(EXPECTED_RUNS)
    for (const line of lines) {
      const row = JSON.parse(line)
      expect(typeof row.model).toBe('string')
      expect(typeof row.conditionLabel).toBe('string')
      expect(typeof row.responseText).toBe('string')
    }
  })

  it('stage 6b: blinded pack covers all 16 ok runs across batches', () => {
    const packDir = join(outDir, 'blinded_pack')
    expect(existsSync(packDir)).toBe(true)
    const batchFiles = readdirSync(packDir).filter(
      (f) => f.startsWith('batch_') && f.endsWith('.json'),
    )
    expect(batchFiles.length).toBeGreaterThanOrEqual(1)

    const neutralIds = new Set<string>()
    for (const f of batchFiles) {
      const items = JSON.parse(readFileSync(join(packDir, f), 'utf8')) as {
        neutralId: string
        taskId: string
        responseText: string
      }[]
      for (const item of items) neutralIds.add(item.neutralId)
    }
    // Union of all batch items covers exactly the 16 ok runs.
    expect(neutralIds.size).toBe(EXPECTED_RUNS)
  })

  it('stage 6c: key.json lives at outDir root and maps all 16 neutralIds', () => {
    const rootKey = join(outDir, 'key.json')
    expect(existsSync(rootKey)).toBe(true)
    // The key MUST NOT be inside blinded_pack/.
    expect(existsSync(join(outDir, 'blinded_pack', 'key.json'))).toBe(false)

    const key = JSON.parse(readFileSync(rootKey, 'utf8')) as { neutralId: string }[]
    expect(key.length).toBe(EXPECTED_RUNS)
    expect(new Set(key.map((k) => k.neutralId)).size).toBe(EXPECTED_RUNS)
  })

  it('stage 6d: no blinded batch item leaks model ids or condition labels', () => {
    const packDir = join(outDir, 'blinded_pack')
    const batchFiles = readdirSync(packDir).filter(
      (f) => f.startsWith('batch_') && f.endsWith('.json'),
    )
    const secrets = [...MODELS, ...CONDITION_LABELS]
    for (const f of batchFiles) {
      const raw = readFileSync(join(packDir, f), 'utf8')
      for (const secret of secrets) {
        expect(raw.includes(secret)).toBe(false)
      }
    }
  })

  it('stage 6e: manifest.json records the freeze configHash and both orderings', () => {
    const path = join(outDir, 'manifest.json')
    expect(existsSync(path)).toBe(true)
    const manifest = JSON.parse(readFileSync(path, 'utf8')) as {
      configHash: string
      generatedAt: number
      logicalOrder: string[]
      physicalOrder: string[]
      runCountsByStatus: Record<string, number>
    }
    expect(manifest.configHash).toBe(configHash)
    expect(manifest.generatedAt).toBe(GENERATED_AT)
    expect(manifest.logicalOrder.length).toBe(EXPECTED_RUNS)
    expect(manifest.physicalOrder.length).toBe(EXPECTED_RUNS)
    // Both orderings cover the same set of run ids.
    expect(new Set(manifest.logicalOrder)).toEqual(new Set(manifest.physicalOrder))
    expect(manifest.runCountsByStatus).toEqual({ ok: EXPECTED_RUNS })
  })

  it('stage 6f: summary_stats.md and judging_rubric.md exist; rubric has the question', () => {
    const statsPath = join(outDir, 'summary_stats.md')
    const rubricPath = join(outDir, 'judging_rubric.md')
    expect(existsSync(statsPath)).toBe(true)
    expect(existsSync(rubricPath)).toBe(true)
    const rubric = readFileSync(rubricPath, 'utf8')
    expect(rubric.includes(JUDGING_QUESTION)).toBe(true)
  })
})
