import { describe, it, expect } from 'vitest'
import { openDb } from '../store/db.js'
import { MockAdapter } from '../providers/mock.js'
import type {
  GenerateRequest,
  GenerateResult,
  ProviderAdapter,
} from '../providers/types.js'
import type { PriceTable } from '../core/pricing.js'
import { freeze } from '../core/freeze.js'
import { runExperiment } from './scheduler.js'

type Db = ReturnType<typeof openDb>

const PRICES: PriceTable = {
  'model-a': { input: 0.00001, output: 0.00002, cacheRead: 0.000001 },
  'model-b': { input: 0.00001, output: 0.00002, cacheRead: 0.000001 },
}

/**
 * Freeze a tiny experiment with conditions that carry NO documents, so freeze
 * needs no real doc content. Returns the experiment id.
 */
function freezeTiny(
  db: Db,
  opts?: {
    experimentId?: string
    models?: { id: string; seed?: number }[]
    conditionLabels?: string[]
    taskIds?: string[]
    regens?: number
    spendCeilingUsd?: number
  },
): string {
  const experimentId = opts?.experimentId ?? 'exp'
  const models = opts?.models ?? [{ id: 'model-a' }]
  const conditionLabels = opts?.conditionLabels ?? ['A', 'B']
  const taskIds = opts?.taskIds ?? ['t1', 't2']
  const regens = opts?.regens ?? 1
  const spendCeilingUsd = opts?.spendCeilingUsd ?? 1000

  const config = {
    name: 'demo',
    description: 'x',
    models,
    conditions: conditionLabels.map((label) => ({
      label,
      documents: [],
      systemPrompt: `sys-${label}`,
      prefix: null,
      suffix: null,
    })),
    tasks: taskIds.map((id, i) => ({ id, category: 'c', prompt: `p-${id}`, position: i })),
    regens,
    params: { temperature: 1, maxTokens: 50 },
    spendCeilingUsd,
    validators: [],
    metrics: [],
  }
  freeze(db, config, { note: 'prices' }, { experimentId, now: 1 })
  return experimentId
}

function statusCounts(db: Db, experimentId: string): Record<string, number> {
  const rows = db
    .prepare('SELECT status, count(*) c FROM runs WHERE experiment_id = ? GROUP BY status')
    .all(experimentId) as { status: string; c: number }[]
  const out: Record<string, number> = {}
  for (const r of rows) out[r.status] = r.c
  return out
}

describe('runExperiment', () => {
  it('processes all pending runs to ok', async () => {
    const db = openDb(':memory:')
    freezeTiny(db) // 1 model × 2 conditions × 2 tasks × 1 regen = 4 runs
    const adapters = new Map<string, ProviderAdapter>([['model-a', new MockAdapter()]])
    const res = await runExperiment(db, 'exp', { adapters, prices: PRICES })
    expect(res).toEqual({ ok: 4, failed: 0, skippedCeiling: 0 })
    expect(statusCounts(db, 'exp')).toEqual({ ok: 4 })
    db.close()
  })

  it('bounds in-flight concurrency to the configured limit', async () => {
    const db = openDb(':memory:')
    // 1 model × 2 conditions × 3 tasks × 2 regens = 12 runs.
    freezeTiny(db, { taskIds: ['t1', 't2', 't3'], regens: 2 })

    class InstrumentedAdapter implements ProviderAdapter {
      readonly id = 'instrumented'
      readonly supports = { seed: true, cacheControl: false }
      private readonly inner = new MockAdapter()
      inFlight = 0
      maxInFlight = 0
      async generate(req: GenerateRequest): Promise<GenerateResult> {
        this.inFlight++
        this.maxInFlight = Math.max(this.maxInFlight, this.inFlight)
        await new Promise((r) => setImmediate(r))
        this.inFlight--
        return this.inner.generate(req)
      }
    }

    const adapter = new InstrumentedAdapter()
    const adapters = new Map<string, ProviderAdapter>([['model-a', adapter]])
    const res = await runExperiment(db, 'exp', { adapters, prices: PRICES, concurrency: 2 })
    expect(res.ok).toBe(12)
    expect(adapter.maxInFlight).toBeLessThanOrEqual(2)
    expect(adapter.maxInFlight).toBeGreaterThan(1) // actually overlapped
    db.close()
  })

  it('dispatches runs grouped by (model, condition) even though execution_order is randomized', async () => {
    const db = openDb(':memory:')
    // Multiple conditions/tasks/regens so the randomized execution_order
    // interleaves conditions; the scheduler must regroup them.
    freezeTiny(db, { taskIds: ['t1', 't2', 't3'], regens: 2 })

    class OrderRecordingAdapter implements ProviderAdapter {
      readonly id = 'recorder'
      readonly supports = { seed: true, cacheControl: false }
      private readonly inner = new MockAdapter()
      readonly order: { model: string; system: string | null }[] = []
      async generate(req: GenerateRequest): Promise<GenerateResult> {
        this.order.push({ model: req.model, system: req.systemPrompt })
        return this.inner.generate(req)
      }
    }

    const adapter = new OrderRecordingAdapter()
    const adapters = new Map<string, ProviderAdapter>([['model-a', adapter]])
    // concurrency 1 so dispatch order is observable deterministically.
    await runExperiment(db, 'exp', { adapters, prices: PRICES, concurrency: 1 })

    // System prompt is `sys-A` / `sys-B` per condition; assert each condition's
    // runs form a single contiguous block in dispatch order.
    const seenBlocks: string[] = []
    for (const entry of adapter.order) {
      const key = entry.system ?? ''
      if (seenBlocks[seenBlocks.length - 1] !== key) seenBlocks.push(key)
    }
    // Each condition appears exactly once as a contiguous block.
    expect(seenBlocks.length).toBe(new Set(seenBlocks).size)

    // Sanity: the DB execution_order is NOT the grouped physical order — the
    // grouped order differs from a plain execution_order sort of the systems.
    const byExecOrder = db
      .prepare(
        `SELECT c.system_prompt s
           FROM runs r JOIN conditions c ON c.id = r.condition_id
          WHERE r.experiment_id = 'exp'
          ORDER BY r.execution_order`,
      )
      .all() as { s: string }[]
    const execBlocks: string[] = []
    for (const row of byExecOrder) {
      if (execBlocks[execBlocks.length - 1] !== row.s) execBlocks.push(row.s)
    }
    // The logical order interleaves conditions (more blocks than distinct
    // conditions), proving physical grouping reordered dispatch.
    expect(execBlocks.length).toBeGreaterThan(seenBlocks.length)
    db.close()
  })

  it('is idempotent on resume: never re-dispatches ok runs', async () => {
    const db = openDb(':memory:')
    freezeTiny(db) // 4 runs
    // Pre-mark two runs ok.
    db.prepare("UPDATE runs SET status='ok' WHERE id IN ('exp:run:0','exp:run:1')").run()

    class CountingAdapter implements ProviderAdapter {
      readonly id = 'counting'
      readonly supports = { seed: true, cacheControl: false }
      private readonly inner = new MockAdapter()
      calls = 0
      async generate(req: GenerateRequest): Promise<GenerateResult> {
        this.calls++
        return this.inner.generate(req)
      }
    }

    const adapter = new CountingAdapter()
    const adapters = new Map<string, ProviderAdapter>([['model-a', adapter]])
    const res = await runExperiment(db, 'exp', { adapters, prices: PRICES })
    // Only the 2 non-ok runs were dispatched.
    expect(adapter.calls).toBe(2)
    expect(res).toEqual({ ok: 2, failed: 0, skippedCeiling: 0 })
    // The pre-marked runs are untouched and still ok.
    const preMarked = db
      .prepare("SELECT status, response_text FROM runs WHERE id='exp:run:0'")
      .get() as { status: string; response_text: string | null }
    expect(preMarked.status).toBe('ok')
    expect(preMarked.response_text).toBeNull() // never dispatched
    expect(statusCounts(db, 'exp')).toEqual({ ok: 4 })
    db.close()
  })

  it('resumes failed runs (they are re-dispatched)', async () => {
    const db = openDb(':memory:')
    freezeTiny(db) // 4 runs
    db.prepare("UPDATE runs SET status='failed' WHERE id='exp:run:0'").run()
    const adapters = new Map<string, ProviderAdapter>([['model-a', new MockAdapter()]])
    const res = await runExperiment(db, 'exp', { adapters, prices: PRICES })
    expect(res).toEqual({ ok: 4, failed: 0, skippedCeiling: 0 })
    expect(statusCounts(db, 'exp')).toEqual({ ok: 4 })
    db.close()
  })

  it('halts on spend ceiling: stops dispatching and leaves runs pending', async () => {
    const db = openDb(':memory:')
    // Tiny ceiling that is already exceeded by a pre-existing ok run's usage.
    freezeTiny(db, { spendCeilingUsd: 0.01 })
    // prompt 2000 tokens @ input 0.00001 = 0.02 spent already > 0.01 ceiling.
    db.prepare(
      `INSERT INTO runs
         (id, experiment_id, model, condition_id, task_id, regen_index, status,
          execution_order, params_json, usage_json, attempt_count, created_at, updated_at)
       VALUES ('exp:run:prior', 'exp', 'model-a', 'exp:cond:0', 't1', 9, 'ok', 99, '{}', ?, 0, 1, 1)`,
    ).run(JSON.stringify({ promptTokens: 2000, completionTokens: 0, cachedTokens: 0 }))

    let calls = 0
    class SpyAdapter implements ProviderAdapter {
      readonly id = 'spy'
      readonly supports = { seed: true, cacheControl: false }
      private readonly inner = new MockAdapter()
      async generate(req: GenerateRequest): Promise<GenerateResult> {
        calls++
        return this.inner.generate(req)
      }
    }
    const adapters = new Map<string, ProviderAdapter>([['model-a', new SpyAdapter()]])
    const res = await runExperiment(db, 'exp', { adapters, prices: PRICES, concurrency: 1 })
    // The very first executeRun returns skipped-ceiling; no further dispatch.
    expect(res.skippedCeiling).toBeGreaterThanOrEqual(1)
    expect(res.ok).toBe(0)
    expect(calls).toBe(0) // ceiling checked before dispatch, nothing generated
    // The 4 matrix runs remain pending → resumable.
    const counts = statusCounts(db, 'exp')
    expect(counts.pending).toBe(4)
    db.close()
  })

  it('throws a clear error when a selected run has no registered adapter', async () => {
    const db = openDb(':memory:')
    freezeTiny(db, { models: [{ id: 'model-a' }, { id: 'model-b' }] })
    // Only register model-a; model-b runs have no adapter.
    const adapters = new Map<string, ProviderAdapter>([['model-a', new MockAdapter()]])
    await expect(runExperiment(db, 'exp', { adapters, prices: PRICES })).rejects.toThrow(
      /model-b/,
    )
    db.close()
  })

  it('defaults prices to DEFAULT_PRICE_TABLE when omitted (real model ids)', async () => {
    const db = openDb(':memory:')
    freezeTiny(db, { models: [{ id: 'anthropic/claude-opus-4.8' }] })
    const adapters = new Map<string, ProviderAdapter>([
      ['anthropic/claude-opus-4.8', new MockAdapter()],
    ])
    const res = await runExperiment(db, 'exp', { adapters })
    expect(res.ok).toBe(4)
    db.close()
  })

  it('contains an unexpected executeRun rejection to one run and keeps draining', async () => {
    const db = openDb(':memory:')
    freezeTiny(db, { conditionLabels: ['A', 'B'], taskIds: ['t1', 't2'], regens: 1 }) // 4 runs
    // Corrupt one run's params_json so buildRequest's JSON.parse throws for it,
    // which rejects out of executeRun rather than returning a 'failed' outcome.
    const victim = db.prepare("SELECT id FROM runs LIMIT 1").get() as { id: string }
    db.prepare("UPDATE runs SET params_json = '{not valid json' WHERE id = ?").run(victim.id)

    const adapters = new Map<string, ProviderAdapter>([['model-a', new MockAdapter()]])
    const res = await runExperiment(db, 'exp', { adapters, prices: PRICES, concurrency: 2 })

    // The pool did not collapse: 3 runs completed ok, the corrupt one is failed.
    expect(res.ok).toBe(3)
    expect(res.failed).toBe(1)
    const victimRow = db.prepare('SELECT status, error FROM runs WHERE id = ?').get(victim.id) as {
      status: string
      error: string | null
    }
    expect(victimRow.status).toBe('failed') // resumable, not stuck in 'running'
    expect(victimRow.error).toBeTruthy()
    db.close()
  })

  it('recovers an orphaned running run (crash between dispatch and terminal write)', async () => {
    const db = openDb(':memory:')
    freezeTiny(db, { conditionLabels: ['A', 'B'], taskIds: ['t1', 't2'], regens: 1 }) // 4 runs
    // Simulate a run left 'running' by a killed prior pass.
    const victim = db.prepare("SELECT id FROM runs LIMIT 1").get() as { id: string }
    db.prepare("UPDATE runs SET status = 'running' WHERE id = ?").run(victim.id)

    const adapters = new Map<string, ProviderAdapter>([['model-a', new MockAdapter()]])
    const res = await runExperiment(db, 'exp', { adapters, prices: PRICES })

    // The orphaned run was reset to pending and re-dispatched — all 4 end ok.
    expect(res.ok).toBe(4)
    const stuck = (db.prepare("SELECT count(*) c FROM runs WHERE status='running'").get() as { c: number }).c
    expect(stuck).toBe(0)
    const victimRow = db.prepare('SELECT status FROM runs WHERE id = ?').get(victim.id) as { status: string }
    expect(victimRow.status).toBe('ok')
    db.close()
  })

  it('warns when a run model has no price entry (ceiling-integrity hole)', async () => {
    const db = openDb(':memory:')
    freezeTiny(db, { models: [{ id: 'unpriced-model' }], conditionLabels: ['A'], taskIds: ['t1'], regens: 1 })
    const warnings: string[] = []
    const adapters = new Map<string, ProviderAdapter>([['unpriced-model', new MockAdapter()]])
    // PRICES covers model-a/model-b only, not 'unpriced-model'.
    await runExperiment(db, 'exp', { adapters, prices: PRICES, warn: (m) => warnings.push(m) })
    expect(warnings.some((w) => /unpriced-model/.test(w) && /ceiling/.test(w))).toBe(true)
    db.close()
  })

  it('halts on ceiling under concurrency > 1, leaving remaining runs pending', async () => {
    const db = openDb(':memory:')
    freezeTiny(db, { conditionLabels: ['A', 'B'], taskIds: ['t1', 't2'], regens: 1, spendCeilingUsd: 0.00001 })
    // Pre-spend past the tiny ceiling by marking one run ok with large usage.
    const seed = db.prepare("SELECT id FROM runs LIMIT 1").get() as { id: string }
    db.prepare(
      "UPDATE runs SET status='ok', usage_json=? WHERE id=?",
    ).run(JSON.stringify({ promptTokens: 100000, completionTokens: 100000, cachedTokens: 0 }), seed.id)

    const adapters = new Map<string, ProviderAdapter>([['model-a', new MockAdapter()]])
    const res = await runExperiment(db, 'exp', { adapters, prices: PRICES, concurrency: 2 })

    // Ceiling already exceeded: every remaining run short-circuits, none dispatched.
    expect(res.ok).toBe(0)
    expect(res.skippedCeiling).toBeGreaterThanOrEqual(1)
    const pending = (db.prepare("SELECT count(*) c FROM runs WHERE status='pending'").get() as { c: number }).c
    expect(pending).toBe(3)
    db.close()
  })
})
