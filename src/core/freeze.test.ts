import { describe, it, expect } from 'vitest'
import { openDb } from '../store/db.js'
import { putDocument } from '../store/documents.js'
import { freeze } from './freeze.js'

const baseConfig = {
  name: 'demo', description: 'x',
  models: [{ id: 'openai/gpt-5.5-20260423', seed: 7 }, { id: 'anthropic/claude-opus-4.8' }],
  conditions: [
    { label: 'A', documents: [], systemPrompt: null, prefix: null, suffix: null },
    { label: 'B', documents: [], systemPrompt: 'sys', prefix: 'pre', suffix: 'suf' },
  ],
  tasks: [
    { id: 't1', category: 'c', prompt: 'p1', position: 0 },
    { id: 't2', category: 'c', prompt: 'p2', position: 1 },
  ],
  regens: 2,
  params: { temperature: 1, maxTokens: 100 },
  spendCeilingUsd: 25,
  validators: [], metrics: [],
}

describe('freeze', () => {
  it('persists experiment + pending runs; runCount = models×conditions×tasks×regens', () => {
    const db = openDb(':memory:')
    const res = freeze(db, baseConfig, { note: 'prices' }, { experimentId: 'exp1', now: 1000 })
    expect(res.experimentId).toBe('exp1')
    expect(res.configHash).toMatch(/^[0-9a-f]{64}$/)
    expect(res.runCount).toBe(2 * 2 * 2 * 2) // 16
    const runCount = (db.prepare("SELECT count(*) c FROM runs WHERE experiment_id='exp1' AND status='pending'").get() as any).c
    expect(runCount).toBe(16)
    const exp = db.prepare("SELECT status, config_hash FROM experiments WHERE id='exp1'").get() as any
    expect(exp.status).toBe('frozen')
    expect(exp.config_hash).toBe(res.configHash)
    // execution_order is a full permutation 0..15
    const orders = db.prepare("SELECT execution_order o FROM runs WHERE experiment_id='exp1' ORDER BY o").all().map((r:any)=>r.o)
    expect(orders).toEqual(Array.from({length:16},(_,i)=>i))
    db.close()
  })

  it('rejects an invalid config before any write (transactional)', () => {
    const db = openDb(':memory:')
    expect(() => freeze(db, { ...baseConfig, conditions: [] }, {}, { experimentId: 'bad' })).toThrow()
    const n = (db.prepare("SELECT count(*) c FROM experiments").get() as any).c
    expect(n).toBe(0)
    db.close()
  })

  it('rolls back fully if a document reference FK fails', () => {
    const db = openDb(':memory:')
    const cfg = { ...baseConfig, conditions: [{ label: 'A', documents: ['missinghash'], systemPrompt: null, prefix: null, suffix: null }] }
    expect(() => freeze(db, cfg, {}, { experimentId: 'exp2' })).toThrow()
    expect((db.prepare("SELECT count(*) c FROM experiments").get() as any).c).toBe(0)
    expect((db.prepare("SELECT count(*) c FROM runs").get() as any).c).toBe(0)
    db.close()
  })

  it('persists attached document references when the doc exists', () => {
    const db = openDb(':memory:')
    const h = putDocument(db, 'the book content')
    const cfg = { ...baseConfig, conditions: [{ label: 'A', documents: [h], systemPrompt: null, prefix: null, suffix: null }, baseConfig.conditions[1]] }
    freeze(db, cfg, {}, { experimentId: 'exp3', now: 1 })
    const cd = db.prepare("SELECT document_hash, position FROM condition_documents").all() as any[]
    expect(cd.length).toBe(1)
    expect(cd[0].document_hash).toBe(h)
    db.close()
  })
})
