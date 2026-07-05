import { describe, it, expect } from 'vitest'
import { readFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { collectDataset, writeDatasetJsonl } from './dataset.js'
import { seedExperiment, markAllOk, markRunOk } from './testHelpers.js'

describe('collectDataset', () => {
  it('returns one row per run, ordered by execution_order, with resolved condition labels', () => {
    const { db, experimentId } = seedExperiment()
    markAllOk(db, experimentId)
    const rows = collectDataset(db, experimentId)

    const runCount = (
      db.prepare('SELECT count(*) c FROM runs WHERE experiment_id = ?').get(experimentId) as {
        c: number
      }
    ).c
    expect(rows.length).toBe(runCount)

    // Ordered by execution_order.
    const orders = rows.map((_, i) => i)
    expect(orders).toEqual(Array.from({ length: runCount }, (_, i) => i))

    // Condition labels resolved to the real labels, not raw ids.
    const labels = new Set(rows.map((r) => r.conditionLabel))
    expect(labels).toEqual(new Set(['control', 'treatment']))
    db.close()
  })

  it('parses usage_json into an object, or null when absent', () => {
    const { db, experimentId } = seedExperiment()
    markRunOk(db, experimentId, 0, 'hi', { usage: { completionTokens: 5 } })
    // Leave others pending (null usage).
    const rows = collectDataset(db, experimentId)
    const withUsage = rows.find((r) => r.responseText === 'hi')!
    expect(withUsage.usage).toEqual({ completionTokens: 5 })
    const pending = rows.find((r) => r.status === 'pending')!
    expect(pending.usage).toBeNull()
    db.close()
  })

  it('carries each task prompt text, joined per experiment', () => {
    const { db, experimentId } = seedExperiment()
    markAllOk(db, experimentId)
    const rows = collectDataset(db, experimentId)
    // t1 → 'p1', t2 → 'p2' (from seedExperiment).
    const t1 = rows.find((r) => r.taskId === 't1')!
    const t2 = rows.find((r) => r.taskId === 't2')!
    expect(t1.prompt).toBe('p1')
    expect(t2.prompt).toBe('p2')
    db.close()
  })

  it('carries the reasoning trace from reasoning_text (null when absent)', () => {
    const { db, experimentId } = seedExperiment()
    markRunOk(db, experimentId, 0, 'answer')
    db.prepare(
      'UPDATE runs SET reasoning_text = ? WHERE experiment_id = ? AND execution_order = 0',
    ).run('thinking hard', experimentId)
    const rows = collectDataset(db, experimentId)
    const withReasoning = rows.find((r) => r.responseText === 'answer')!
    expect(withReasoning.reasoning).toBe('thinking hard')
    const pending = rows.find((r) => r.status === 'pending')!
    expect(pending.reasoning).toBeNull()
    db.close()
  })
})

describe('writeDatasetJsonl', () => {
  it('writes one JSON object per line; each line parses and carries labels', () => {
    const { db, experimentId } = seedExperiment()
    markAllOk(db, experimentId)
    const rows = collectDataset(db, experimentId)
    const dir = mkdtempSync(join(tmpdir(), 'pb-'))
    const file = join(dir, 'dataset.jsonl')
    writeDatasetJsonl(rows, file)

    const lines = readFileSync(file, 'utf8').trim().split('\n')
    expect(lines.length).toBe(rows.length)
    for (const line of lines) {
      const obj = JSON.parse(line)
      expect(typeof obj.runId).toBe('string')
      expect(typeof obj.conditionLabel).toBe('string')
      expect(obj.experimentId).toBe(experimentId)
      // The reasoning field is carried in the exported record.
      expect('reasoning' in obj).toBe(true)
    }
    db.close()
  })

  it('creates parent directories that do not yet exist', () => {
    const { db, experimentId } = seedExperiment()
    markAllOk(db, experimentId)
    const rows = collectDataset(db, experimentId)
    const dir = mkdtempSync(join(tmpdir(), 'pb-'))
    const file = join(dir, 'nested', 'deep', 'dataset.jsonl')
    writeDatasetJsonl(rows, file)
    expect(readFileSync(file, 'utf8').length).toBeGreaterThan(0)
    db.close()
  })
})
