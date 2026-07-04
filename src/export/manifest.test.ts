import { describe, it, expect } from 'vitest'
import { readFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { buildManifest, writeManifest } from './manifest.js'
import { seedExperiment, markAllOk } from './testHelpers.js'
import { runExperiment } from '../runner/scheduler.js'
import { MockAdapter } from '../providers/mock.js'
import type { ProviderAdapter } from '../providers/types.js'

const meta = { adapterVersion: '1.2.3', generatedAt: 1720000000000 }

describe('buildManifest', () => {
  it('records config_hash, pricing snapshot, spend ceiling, and injected meta', () => {
    const { db, experimentId, configHash } = seedExperiment()
    markAllOk(db, experimentId)
    const m = buildManifest(db, experimentId, meta) as any
    expect(m.experimentId).toBe(experimentId)
    expect(m.configHash).toBe(configHash)
    expect(m.pricingSnapshot).toEqual({ note: 'prices', models: {} })
    expect(m.spendCeilingUsd).toBe(25)
    expect(m.adapterVersion).toBe('1.2.3')
    expect(m.generatedAt).toBe(1720000000000)
  })

  it('records BOTH orderings: logical (execution_order) and physical (cache-aware)', () => {
    const { db, experimentId } = seedExperiment()
    markAllOk(db, experimentId)
    const m = buildManifest(db, experimentId, meta) as any

    const runCount = (
      db.prepare('SELECT count(*) c FROM runs WHERE experiment_id = ?').get(experimentId) as {
        c: number
      }
    ).c
    // Logical order = run ids in execution_order.
    expect(Array.isArray(m.logicalOrder)).toBe(true)
    expect(m.logicalOrder.length).toBe(runCount)
    // Physical order = run ids sorted by (model, condition_id) — the scheduler order.
    expect(Array.isArray(m.physicalOrder)).toBe(true)
    expect(m.physicalOrder.length).toBe(runCount)
    // Both cover the same set of runs.
    expect(new Set(m.logicalOrder)).toEqual(new Set(m.physicalOrder))
    // They differ in arrangement (randomized logical vs grouped physical).
    expect(m.logicalOrder).not.toEqual(m.physicalOrder)
  })

  it('physicalOrder matches the exact order the scheduler dispatches runs', async () => {
    const { db, experimentId } = seedExperiment()

    // Capture the real dispatch order by running the scheduler with an adapter
    // that records each run's provider request as it is dispatched. The mock's
    // deterministic text lets us map back to run ids via response_text after.
    // Record each dispatched run id directly by resolving the request back to its
    // run row inside the spy (avoids relying on unique provider request ids).
    const dispatchedRunIds: string[] = []
    const models = (
      db.prepare('SELECT DISTINCT model FROM runs WHERE experiment_id = ?').all(experimentId) as {
        model: string
      }[]
    ).map((r) => r.model)
    const base = new MockAdapter()
    const makeSpy = (model: string): ProviderAdapter => ({
      id: `spy:${model}`,
      supports: base.supports,
      async generate(req) {
        // The mock's text is a deterministic fingerprint; find the pending run
        // for this exact (model, systemPrompt, userContent) about to be sent.
        const run = db
          .prepare(
            `SELECT r.id AS id FROM runs r
               JOIN tasks t ON t.id = r.task_id
              WHERE r.experiment_id = ? AND r.model = ? AND r.status = 'running'
              ORDER BY r.execution_order LIMIT 1`,
          )
          .get(experimentId, req.model) as { id: string } | undefined
        if (run) dispatchedRunIds.push(run.id)
        return base.generate(req)
      },
    })
    const adapters = new Map<string, ProviderAdapter>(models.map((m) => [m, makeSpy(m)]))
    await runExperiment(db, experimentId, {
      adapters,
      concurrency: 1, // serialize so recorded order is the dispatch order
    })

    const m = buildManifest(db, experimentId, meta)
    expect(m.physicalOrder).toEqual(dispatchedRunIds)
  })

  it('records which tokenizer produced documents.token_count', () => {
    const { db, experimentId } = seedExperiment()
    const m = buildManifest(db, experimentId, meta)
    // Names the canonical counter so token-based comparisons (length-match) are
    // auditable and apples-to-apples.
    expect(m.tokenizer).toBe('estimateTokens:chars/4-heuristic')
  })

  it('records document content-hashes referenced by conditions', () => {
    const { db, experimentId } = seedExperiment()
    // Attach a doc reference to a condition to exercise the doc-hash query.
    const cond = db
      .prepare('SELECT id FROM conditions WHERE experiment_id = ? LIMIT 1')
      .get(experimentId) as { id: string }
    db.prepare(
      "INSERT INTO documents (content_hash, content, token_count, created_at) VALUES ('deadbeef','c',1,0)",
    ).run()
    db.prepare(
      'INSERT INTO condition_documents (condition_id, document_hash, position) VALUES (?, ?, 0)',
    ).run(cond.id, 'deadbeef')
    const m = buildManifest(db, experimentId, meta) as any
    expect(m.docHashes).toContain('deadbeef')
  })

  it('records run counts by status', () => {
    const { db, experimentId } = seedExperiment()
    markAllOk(db, experimentId)
    const m = buildManifest(db, experimentId, meta) as any
    const total = Object.values(m.runCountsByStatus as Record<string, number>).reduce(
      (a, b) => a + b,
      0,
    )
    const runCount = (
      db.prepare('SELECT count(*) c FROM runs WHERE experiment_id = ?').get(experimentId) as {
        c: number
      }
    ).c
    expect(total).toBe(runCount)
    expect(m.runCountsByStatus.ok).toBe(runCount)
  })

  it('is a plain serializable object', () => {
    const { db, experimentId } = seedExperiment()
    const m = buildManifest(db, experimentId, meta)
    expect(() => JSON.stringify(m)).not.toThrow()
  })
})

describe('writeManifest', () => {
  it('writes pretty JSON, creating parent dirs', () => {
    const { db, experimentId } = seedExperiment()
    const m = buildManifest(db, experimentId, meta)
    const file = join(mkdtempSync(join(tmpdir(), 'pb-')), 'sub', 'manifest.json')
    writeManifest(m, file)
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    expect(parsed.experimentId).toBe(experimentId)
  })
})
