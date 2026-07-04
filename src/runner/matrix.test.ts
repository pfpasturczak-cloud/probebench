import { describe, it, expect } from 'vitest'
import { expandMatrix } from './matrix.js'

const cfg = {
  name: 'm', description: '',
  models: [{ id: 'a' }, { id: 'b' }],
  conditions: [
    { label: 'A', documents: [], systemPrompt: null, prefix: null, suffix: null },
    { label: 'B', documents: [], systemPrompt: null, prefix: null, suffix: null },
  ],
  tasks: [
    { id: 't1', category: 'c', prompt: 'p', position: 0 },
    { id: 't2', category: 'c', prompt: 'p', position: 1 },
  ],
  regens: 3,
  params: { temperature: 1, maxTokens: 100 },
  spendCeilingUsd: 10,
  validators: [], metrics: [],
}

describe('expandMatrix', () => {
  it('produces models × conditions × tasks × regens specs', () => {
    const specs = expandMatrix(cfg as any)
    expect(specs.length).toBe(2 * 2 * 2 * 3) // 24
  })
  it('every (model,condition,task,regen) tuple is unique', () => {
    const specs = expandMatrix(cfg as any)
    const keys = new Set(specs.map((s) => `${s.model}|${s.conditionLabel}|${s.taskId}|${s.regenIndex}`))
    expect(keys.size).toBe(specs.length)
  })
  it('regenIndex ranges 0..regens-1', () => {
    const specs = expandMatrix(cfg as any)
    const idxs = new Set(specs.map((s) => s.regenIndex))
    expect([...idxs].sort()).toEqual([0, 1, 2])
  })
  it('covers every model, condition, and task', () => {
    const specs = expandMatrix(cfg as any)
    expect(new Set(specs.map((s) => s.model))).toEqual(new Set(['a', 'b']))
    expect(new Set(specs.map((s) => s.conditionLabel))).toEqual(new Set(['A', 'B']))
    expect(new Set(specs.map((s) => s.taskId))).toEqual(new Set(['t1', 't2']))
  })

  it('honors a per-task regens override while other tasks use the default', () => {
    const withOverride = {
      ...cfg,
      regens: 5,
      tasks: [
        { id: 't1', category: 'c', prompt: 'p', position: 0, overrides: { regens: 8 } },
        { id: 't2', category: 'c', prompt: 'p', position: 1 }, // default (5)
      ],
    }
    const specs = expandMatrix(withOverride as any)
    // Per (model, condition): t1 → 8 regens, t2 → 5. 2 models × 2 conditions.
    const t1 = specs.filter((s) => s.taskId === 't1')
    const t2 = specs.filter((s) => s.taskId === 't2')
    expect(t1.length).toBe(2 * 2 * 8) // 32
    expect(t2.length).toBe(2 * 2 * 5) // 20
    // t1 has regenIndex 0..7 in each cell; t2 only 0..4.
    expect(Math.max(...t1.map((s) => s.regenIndex))).toBe(7)
    expect(Math.max(...t2.map((s) => s.regenIndex))).toBe(4)
    // Total = 32 + 20 = 52; all tuples still unique.
    expect(specs.length).toBe(52)
    const keys = new Set(specs.map((s) => `${s.model}|${s.conditionLabel}|${s.taskId}|${s.regenIndex}`))
    expect(keys.size).toBe(52)
  })
})
