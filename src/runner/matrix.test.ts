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
})
