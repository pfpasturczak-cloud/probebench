import { describe, it, expect } from 'vitest'
import { readFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { buildManifest, writeManifest } from './manifest.js'
import { seedExperiment, markAllOk } from './testHelpers.js'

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
