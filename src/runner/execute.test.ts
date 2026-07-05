import { describe, it, expect } from 'vitest'
import { openDb } from '../store/db.js'
import { putDocument } from '../store/documents.js'
import { MockAdapter } from '../providers/mock.js'
import type {
  GenerateRequest,
  GenerateResult,
  ProviderAdapter,
} from '../providers/types.js'
import type { PriceTable } from '../core/pricing.js'
import { buildRequest, executeRun } from './execute.js'
import type { RunRow } from '../store/runs.js'

type Db = ReturnType<typeof openDb>

const PRICES: PriceTable = {
  'model-a': { input: 0.00001, output: 0.00002, cacheRead: 0.000001 },
}

/**
 * Seed a minimal experiment with one condition (system prompt, prefix, suffix,
 * two ordered documents), one task, and one pending run. Returns ids + the run
 * row (camelCase, as freeze produces it).
 */
function seed(
  db: Db,
  opts?: {
    systemPrompt?: string | null
    prefix?: string | null
    suffix?: string | null
    docs?: string[]
    prompt?: string
    seed?: number | null
    spendCeilingUsd?: number
  },
): { experimentId: string; conditionId: string; taskId: string; run: RunRow } {
  const experimentId = 'exp'
  const conditionId = 'exp:cond:0'
  const taskId = 'exp:task:0'
  const systemPrompt = opts?.systemPrompt === undefined ? 'You are helpful.' : opts.systemPrompt
  const prefix = opts?.prefix === undefined ? 'PRE:' : opts.prefix
  const suffix = opts?.suffix === undefined ? ':SUF' : opts.suffix
  const docs = opts?.docs ?? ['DOC ONE', 'DOC TWO']
  const prompt = opts?.prompt ?? 'What is 2+2?'
  const seed = opts?.seed === undefined ? 42 : opts.seed
  const spendCeilingUsd = opts?.spendCeilingUsd ?? 100

  db.prepare(
    `INSERT INTO experiments
       (id, name, description, config_json, config_hash, status, spend_ceiling_usd,
        pricing_snapshot_json, created_at, frozen_at)
     VALUES (?, 'n', null, '{}', 'h', 'frozen', ?, null, 0, 0)`,
  ).run(experimentId, spendCeilingUsd)
  db.prepare(
    `INSERT INTO conditions (id, experiment_id, label, system_prompt, prefix, suffix)
     VALUES (?, ?, 'label', ?, ?, ?)`,
  ).run(conditionId, experimentId, systemPrompt, prefix, suffix)
  docs.forEach((content, position) => {
    const hash = putDocument(db, content)
    db.prepare(
      `INSERT INTO condition_documents (condition_id, document_hash, position)
       VALUES (?, ?, ?)`,
    ).run(conditionId, hash, position)
  })
  db.prepare(
    `INSERT INTO tasks (id, experiment_id, category, prompt_text, position)
     VALUES (?, ?, 'cat', ?, 0)`,
  ).run(taskId, experimentId, prompt)

  const run: RunRow = {
    id: 'exp:run:0',
    experimentId,
    model: 'model-a',
    conditionId,
    taskId,
    regenIndex: 0,
    status: 'pending',
    executionOrder: 0,
    paramsJson: JSON.stringify({ temperature: 0.7, maxTokens: 256 }),
    seed,
    seedApplied: null,
    attemptCount: 0,
    createdAt: 0,
    updatedAt: 0,
  }
  db.prepare(
    `INSERT INTO runs
       (id, experiment_id, model, condition_id, task_id, regen_index, status,
        execution_order, params_json, seed, seed_applied, attempt_count,
        created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    run.id,
    run.experimentId,
    run.model,
    run.conditionId,
    run.taskId,
    run.regenIndex,
    run.status,
    run.executionOrder,
    run.paramsJson,
    run.seed,
    run.seedApplied,
    run.attemptCount,
    run.createdAt,
    run.updatedAt,
  )

  return { experimentId, conditionId, taskId, run }
}

/** Read the raw persisted run row (snake_case). */
function readRun(db: Db, id: string): Record<string, unknown> {
  return db.prepare('SELECT * FROM runs WHERE id = ?').get(id) as Record<string, unknown>
}

/** An adapter that rejects the first `failCount` calls, then delegates to a MockAdapter. */
class FlakyAdapter implements ProviderAdapter {
  readonly id = 'flaky'
  readonly supports = { seed: true, cacheControl: false }
  calls = 0
  private readonly inner = new MockAdapter({ latencyMs: 5 })
  constructor(private readonly failCount: number) {}
  async generate(req: GenerateRequest): Promise<GenerateResult> {
    this.calls++
    if (this.calls <= this.failCount) throw new Error(`boom ${this.calls}`)
    return this.inner.generate(req)
  }
}

/** An adapter that throws if generate() is ever called (ceiling-skip guard). */
class NeverCalledAdapter implements ProviderAdapter {
  readonly id = 'never'
  readonly supports = { seed: false, cacheControl: false }
  async generate(): Promise<GenerateResult> {
    throw new Error('adapter should not have been called')
  }
}

describe('buildRequest', () => {
  it('assembles model, systemPrompt, ordered documents, userContent, params, seed', () => {
    const db = openDb(':memory:')
    const { run } = seed(db)
    const req = buildRequest(db, run)
    expect(req.model).toBe('model-a')
    expect(req.systemPrompt).toBe('You are helpful.')
    expect(req.documents).toEqual(['DOC ONE', 'DOC TWO'])
    expect(req.userContent).toBe('PRE:What is 2+2?:SUF')
    expect(req.params).toEqual({ temperature: 0.7, maxTokens: 256 })
    expect(req.seed).toBe(42)
    db.close()
  })

  it('handles null systemPrompt/prefix/suffix and no documents; omits seed when null', () => {
    const db = openDb(':memory:')
    const { run } = seed(db, {
      systemPrompt: null,
      prefix: null,
      suffix: null,
      docs: [],
      seed: null,
    })
    const req = buildRequest(db, run)
    expect(req.systemPrompt).toBeNull()
    expect(req.documents).toEqual([])
    expect(req.userContent).toBe('What is 2+2?')
    expect(req.seed).toBeUndefined()
    db.close()
  })

  it('fetches the prompt for the run’s OWN experiment when two experiments share a task id', () => {
    const db = openDb(':memory:')
    // Two experiments, both with task id 't1' but different prompt text.
    for (const [expId, condId, promptText] of [
      ['expA', 'expA:cond:0', 'PROMPT FROM A'],
      ['expB', 'expB:cond:0', 'PROMPT FROM B'],
    ] as const) {
      db.prepare(
        `INSERT INTO experiments (id, name, description, config_json, config_hash, status, spend_ceiling_usd, pricing_snapshot_json, created_at, frozen_at)
         VALUES (?, 'n', null, '{}', 'h', 'frozen', 100, null, 0, 0)`,
      ).run(expId)
      db.prepare(
        `INSERT INTO conditions (id, experiment_id, label, system_prompt, prefix, suffix)
         VALUES (?, ?, 'label', null, null, null)`,
      ).run(condId, expId)
      db.prepare(
        `INSERT INTO tasks (id, experiment_id, category, prompt_text, position)
         VALUES ('t1', ?, 'cat', ?, 0)`,
      ).run(expId, promptText)
    }

    // A run belonging to expB must read expB's prompt, not expA's.
    const run: RunRow = {
      id: 'expB:run:0',
      experimentId: 'expB',
      model: 'model-a',
      conditionId: 'expB:cond:0',
      taskId: 't1',
      regenIndex: 0,
      status: 'pending',
      executionOrder: 0,
      paramsJson: JSON.stringify({ temperature: 0.7, maxTokens: 256 }),
      seed: null,
      seedApplied: null,
      attemptCount: 0,
      createdAt: 0,
      updatedAt: 0,
    }
    const req = buildRequest(db, run)
    expect(req.userContent).toBe('PROMPT FROM B')
    db.close()
  })
})

describe('executeRun', () => {
  it('marks the run ok and persists response, usage, latency, request id, seed_applied', async () => {
    const db = openDb(':memory:')
    const { run } = seed(db)
    const adapter = new MockAdapter({ latencyMs: 7 })
    const result = await executeRun(db, adapter, run, { prices: PRICES, now: () => 999 })
    expect(result).toBe('ok')

    const row = readRun(db, run.id)
    expect(row.status).toBe('ok')
    expect(typeof row.response_text).toBe('string')
    expect((row.response_text as string).startsWith('ECHO:')).toBe(true)
    const usage = JSON.parse(row.usage_json as string)
    expect(usage).toHaveProperty('promptTokens')
    expect(usage).toHaveProperty('completionTokens')
    expect(usage).toHaveProperty('cachedTokens')
    expect(usage).toHaveProperty('reasoningTokens')
    // MockAdapter emits no reasoning trace / tokens.
    expect(usage.reasoningTokens).toBe(0)
    expect(row.reasoning_text).toBe('')
    expect(row.latency_ms).toBe(7)
    expect(typeof row.provider_request_id).toBe('string')
    expect(row.seed_applied).toBe(1)
    expect(row.error).toBeNull()
    expect(row.updated_at).toBe(999)
    db.close()
  })

  it('retries with exponential backoff via injected sleep, then succeeds', async () => {
    const db = openDb(':memory:')
    const { run } = seed(db)
    const adapter = new FlakyAdapter(2) // fail twice, then succeed
    const delays: number[] = []
    const sleep = async (ms: number) => {
      delays.push(ms)
    }
    const result = await executeRun(db, adapter, run, {
      prices: PRICES,
      baseDelayMs: 500,
      sleep,
      now: () => 1,
    })
    expect(result).toBe('ok')
    expect(adapter.calls).toBe(3)
    expect(delays).toEqual([500, 1000]) // 500 * 2^0, 500 * 2^1
    const row = readRun(db, run.id)
    expect(row.status).toBe('ok')
    expect(row.attempt_count).toBe(3)
    db.close()
  })

  it('fails after exhausting maxAttempts and records the error + attempt_count', async () => {
    const db = openDb(':memory:')
    const { run } = seed(db)
    const adapter = new FlakyAdapter(999) // always throws
    const sleep = async () => {}
    const result = await executeRun(db, adapter, run, {
      prices: PRICES,
      maxAttempts: 3,
      baseDelayMs: 10,
      sleep,
      now: () => 1,
    })
    expect(result).toBe('failed')
    expect(adapter.calls).toBe(3)
    const row = readRun(db, run.id)
    expect(row.status).toBe('failed')
    expect(row.attempt_count).toBe(3)
    expect(typeof row.error).toBe('string')
    expect((row.error as string)).toContain('boom')
    db.close()
  })

  it('skips dispatch when spend already meets the ceiling, leaving the run pending', async () => {
    const db = openDb(':memory:')
    // Ceiling of 0.01; pre-insert an already-executed run whose usage exceeds it.
    const { run } = seed(db, { spendCeilingUsd: 0.01 })
    // prompt 2000 @ input 0.00001 = 0.02 spent already > 0.01 ceiling.
    db.prepare(
      `INSERT INTO runs
         (id, experiment_id, model, condition_id, task_id, regen_index, status,
          execution_order, params_json, usage_json, attempt_count, created_at, updated_at)
       VALUES ('exp:run:prior', 'exp', 'model-a', 'exp:cond:0', 'exp:task:0', 1, 'ok', 1, '{}', ?, 0, 0, 0)`,
    ).run(JSON.stringify({ promptTokens: 2000, completionTokens: 0, cachedTokens: 0 }))

    const adapter = new NeverCalledAdapter()
    const result = await executeRun(db, adapter, run, { prices: PRICES, now: () => 1 })
    expect(result).toBe('skipped-ceiling')
    const row = readRun(db, run.id)
    expect(row.status).toBe('pending') // untouched
    expect(row.response_text).toBeNull()
    db.close()
  })
})
