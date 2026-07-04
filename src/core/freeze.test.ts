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

  it('rejects duplicate condition labels before any write', () => {
    const db = openDb(':memory:')
    const cfg = {
      ...baseConfig,
      conditions: [
        { label: 'A', documents: [], systemPrompt: null, prefix: null, suffix: null },
        { label: 'A', documents: [], systemPrompt: null, prefix: null, suffix: null },
      ],
    }
    expect(() => freeze(db, cfg, {}, { experimentId: 'dup' })).toThrow(/duplicate condition label/)
    expect((db.prepare('SELECT count(*) c FROM experiments').get() as any).c).toBe(0)
    db.close()
  })

  it('rejects duplicate task ids before any write', () => {
    const db = openDb(':memory:')
    const cfg = {
      ...baseConfig,
      tasks: [
        { id: 't1', category: 'c', prompt: 'p1', position: 0 },
        { id: 't1', category: 'c', prompt: 'p2', position: 1 },
      ],
    }
    expect(() => freeze(db, cfg, {}, { experimentId: 'dup2' })).toThrow(/duplicate task id/)
    expect((db.prepare('SELECT count(*) c FROM experiments').get() as any).c).toBe(0)
    db.close()
  })

  it('BLOCKS freeze (writes nothing) when a length-match validator sees empty docs', () => {
    const db = openDb(':memory:')
    const cfg = {
      ...baseConfig,
      validators: [{ rule: 'length-match', args: { conditionA: 'A', conditionB: 'B', tolerance: 0.1 } }],
    }
    expect(() => freeze(db, cfg, {}, { experimentId: 'gated' })).toThrow(/length-match/)
    expect((db.prepare('SELECT count(*) c FROM experiments').get() as any).c).toBe(0)
    expect((db.prepare('SELECT count(*) c FROM runs').get() as any).c).toBe(0)
    db.close()
  })

  it('lets freeze succeed once real, length-matched docs are attached', () => {
    const db = openDb(':memory:')
    // Two docs of similar token length so length-match passes within 10%.
    const hA = putDocument(db, 'alpha beta gamma delta epsilon zeta eta theta')
    const hB = putDocument(db, 'one two three four five six seven eight nine')
    const cfg = {
      ...baseConfig,
      conditions: [
        { label: 'A', documents: [hA], systemPrompt: null, prefix: null, suffix: null },
        { label: 'B', documents: [hB], systemPrompt: null, prefix: null, suffix: null },
      ],
      validators: [{ rule: 'length-match', args: { conditionA: 'A', conditionB: 'B', tolerance: 0.5 } }],
    }
    const res = freeze(db, cfg, {}, { experimentId: 'ok', now: 1 })
    expect(res.experimentId).toBe('ok')
    expect((db.prepare("SELECT count(*) c FROM experiments WHERE id='ok'").get() as any).c).toBe(1)
    db.close()
  })

  it('round-trips each model’s seed onto its runs', () => {
    const db = openDb(':memory:')
    freeze(db, baseConfig, {}, { experimentId: 'seeds', now: 1 })
    const seeded = db.prepare("SELECT DISTINCT seed FROM runs WHERE experiment_id='seeds' AND model='openai/gpt-5.5-20260423'").all() as any[]
    expect(seeded).toEqual([{ seed: 7 }])
    const unseeded = db.prepare("SELECT DISTINCT seed FROM runs WHERE experiment_id='seeds' AND model='anthropic/claude-opus-4.8'").all() as any[]
    expect(unseeded).toEqual([{ seed: null }])
    db.close()
  })
})
