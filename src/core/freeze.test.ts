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

  it('snapshots per-task override params + seed onto that task’s runs', () => {
    const db = openDb(':memory:')
    const cfg = {
      ...baseConfig,
      models: [{ id: 'openai/gpt-5.5-20260423', seed: 7 }],
      regens: 5,
      params: { temperature: 1, maxTokens: 100 },
      tasks: [
        {
          id: 'hot',
          category: 'c',
          prompt: 'p',
          position: 0,
          overrides: { regens: 8, temperature: 0.3, seed: 999 },
        },
        { id: 'plain', category: 'c', prompt: 'p', position: 1 }, // defaults
      ],
    }
    const res = freeze(db, cfg, {}, { experimentId: 'ov', now: 1 })
    // 1 model × 2 conditions × (8 + 5) regens = 26 runs.
    expect(res.runCount).toBe(1 * 2 * (8 + 5))

    // Overridden task: temperature 0.3, seed 999.
    const hot = db
      .prepare("SELECT DISTINCT params_json, seed FROM runs WHERE experiment_id='ov' AND task_id='hot'")
      .all() as { params_json: string; seed: number }[]
    expect(hot).toHaveLength(1)
    expect(JSON.parse(hot[0].params_json).temperature).toBe(0.3)
    expect(hot[0].seed).toBe(999)

    // Default task: experiment temperature 1, model seed 7.
    const plain = db
      .prepare("SELECT DISTINCT params_json, seed FROM runs WHERE experiment_id='ov' AND task_id='plain'")
      .all() as { params_json: string; seed: number }[]
    expect(plain).toHaveLength(1)
    expect(JSON.parse(plain[0].params_json).temperature).toBe(1)
    expect(plain[0].seed).toBe(7)
    db.close()
  })

  it('config hash changes when a task override changes', () => {
    const dbA = openDb(':memory:')
    const dbB = openDb(':memory:')
    const withOv = (temp: number) => ({
      ...baseConfig,
      tasks: [
        { id: 't1', category: 'c', prompt: 'p1', position: 0, overrides: { temperature: temp } },
        { id: 't2', category: 'c', prompt: 'p2', position: 1 },
      ],
    })
    const a = freeze(dbA, withOv(0.3), {}, { experimentId: 'a' })
    const b = freeze(dbB, withOv(0.7), {}, { experimentId: 'b' })
    expect(a.configHash).not.toBe(b.configHash)
    dbA.close()
    dbB.close()
  })

  it('carries params.reasoning through to each run’s snapshot', () => {
    const db = openDb(':memory:')
    const cfg = {
      ...baseConfig,
      params: { temperature: 1, maxTokens: 800, reasoning: { effort: 'medium' } },
    }
    freeze(db, cfg, {}, { experimentId: 'reason', now: 1 })
    const rows = db
      .prepare("SELECT DISTINCT params_json FROM runs WHERE experiment_id='reason'")
      .all() as { params_json: string }[]
    expect(rows).toHaveLength(1)
    expect(JSON.parse(rows[0].params_json).reasoning).toEqual({ effort: 'medium' })
    db.close()
  })

  it('lets two experiments reuse the same task ids in one db (task identity is scoped per experiment)', () => {
    const db = openDb(':memory:')
    // Same template frozen twice into the same db — task ids repeat verbatim.
    freeze(db, baseConfig, {}, { experimentId: 'expA', now: 1 })
    expect(() => freeze(db, baseConfig, {}, { experimentId: 'expB', now: 2 })).not.toThrow()
    // Both experiments have their own copy of every task id.
    const a = db.prepare("SELECT id, prompt_text FROM tasks WHERE experiment_id='expA' ORDER BY position").all() as any[]
    const b = db.prepare("SELECT id, prompt_text FROM tasks WHERE experiment_id='expB' ORDER BY position").all() as any[]
    expect(a.map((r) => r.id)).toEqual(['t1', 't2'])
    expect(b.map((r) => r.id)).toEqual(['t1', 't2'])
    db.close()
  })

  it('keeps each experiment’s task prompt distinct even when task ids collide', () => {
    const db = openDb(':memory:')
    // Two experiments, same task id 't1', DIFFERENT prompt text.
    freeze(db, { ...baseConfig, tasks: [{ id: 't1', category: 'c', prompt: 'PROMPT-A', position: 0 }] }, {}, { experimentId: 'expA', now: 1 })
    freeze(db, { ...baseConfig, tasks: [{ id: 't1', category: 'c', prompt: 'PROMPT-B', position: 0 }] }, {}, { experimentId: 'expB', now: 2 })
    const a = db.prepare("SELECT prompt_text FROM tasks WHERE experiment_id='expA' AND id='t1'").get() as any
    const b = db.prepare("SELECT prompt_text FROM tasks WHERE experiment_id='expB' AND id='t1'").get() as any
    expect(a.prompt_text).toBe('PROMPT-A')
    expect(b.prompt_text).toBe('PROMPT-B')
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
