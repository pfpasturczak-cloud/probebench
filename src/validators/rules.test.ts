import { describe, it, expect } from 'vitest'
import {
  minRegens,
  requirePositiveControlTask,
  requireSpendCeiling,
  requireDirectionalRubric,
} from './rules.js'
import { runValidators, assertNoBlockers } from './index.js'
import type { ValidatorContext } from './index.js'
import type { ExperimentConfig, ValidatorRef } from '../core/types.js'

function makeCtx(partial: Partial<ExperimentConfig>): ValidatorContext {
  const config = {
    regens: 3,
    spendCeilingUsd: 25,
    tasks: [],
    ...partial,
  } as unknown as ExperimentConfig
  return { config, docTokens: () => 0 }
}

const ref = (rule: string, args?: Record<string, unknown>): ValidatorRef => ({ rule, args })

describe('minRegens', () => {
  it('blocks when regens is below the required minimum', () => {
    const ctx = makeCtx({ regens: 2 })
    const v = minRegens(ref('min-regens', { n: 3 }), ctx)
    expect(v.ok).toBe(false)
    expect(v.level).toBe('block')
  })

  it('passes when regens meets the required minimum', () => {
    const ctx = makeCtx({ regens: 3 })
    const v = minRegens(ref('min-regens', { n: 3 }), ctx)
    expect(v.ok).toBe(true)
  })
})

describe('requirePositiveControlTask', () => {
  it('blocks when no task category includes the needle', () => {
    const ctx = makeCtx({ tasks: [{ id: 't1', category: 'baseline', prompt: 'p', position: 0 }] })
    const v = requirePositiveControlTask(ref('require-positive-control-task'), ctx)
    expect(v.ok).toBe(false)
    expect(v.level).toBe('block')
  })

  it('passes when a task category includes "positive" (case-insensitive)', () => {
    const ctx = makeCtx({
      tasks: [{ id: 't1', category: 'Positive-Control', prompt: 'p', position: 0 }],
    })
    const v = requirePositiveControlTask(ref('require-positive-control-task'), ctx)
    expect(v.ok).toBe(true)
  })

  it('honors a custom categoryIncludes needle', () => {
    const ctx = makeCtx({ tasks: [{ id: 't1', category: 'sanity-check', prompt: 'p', position: 0 }] })
    const v = requirePositiveControlTask(
      ref('require-positive-control-task', { categoryIncludes: 'sanity' }),
      ctx,
    )
    expect(v.ok).toBe(true)
  })
})

describe('requireSpendCeiling', () => {
  it('passes when spendCeilingUsd is positive', () => {
    const ctx = makeCtx({ spendCeilingUsd: 10 })
    const v = requireSpendCeiling(ref('require-spend-ceiling'), ctx)
    expect(v.ok).toBe(true)
  })

  it('blocks when spendCeilingUsd is missing or non-positive', () => {
    const ctx = makeCtx({ spendCeilingUsd: 0 as unknown as number })
    const v = requireSpendCeiling(ref('require-spend-ceiling'), ctx)
    expect(v.ok).toBe(false)
    expect(v.level).toBe('block')
  })
})

describe('requireDirectionalRubric', () => {
  const tasks = [
    { id: 't1', category: 'c', prompt: 'p', position: 0 },
    { id: 't2', category: 'c', prompt: 'p', position: 1 },
  ]
  const goodDirectional = {
    dimensions: [
      { id: 'D1', name: 'x', object: 'user', anchors: [{ score: 0, description: 'a' }] },
    ],
  }
  const completeRubric = {
    directional: goodDirectional,
    quality: {
      scale: [{ score: 0, description: 'bad' }],
      perTask: { t1: 'real criteria for t1', t2: 'real criteria for t2' },
    },
  }

  it('blocks when no rubric is declared', () => {
    const ctx = makeCtx({ tasks })
    const v = requireDirectionalRubric(ref('require-directional-rubric'), ctx)
    expect(v.ok).toBe(false)
    expect(v.level).toBe('block')
    expect(v.message).toMatch(/no rubric/)
  })

  it('blocks when a per-task quality criterion is still a PLACEHOLDER', () => {
    const ctx = makeCtx({
      tasks,
      rubric: {
        ...completeRubric,
        quality: {
          ...completeRubric.quality,
          perTask: { t1: 'real criteria', t2: 'PLACEHOLDER — fill me in' },
        },
      },
    } as Partial<ExperimentConfig>)
    const v = requireDirectionalRubric(ref('require-directional-rubric'), ctx)
    expect(v.ok).toBe(false)
    expect(v.level).toBe('block')
    expect(v.message).toMatch(/t2/)
  })

  it('blocks when a task has no quality criterion at all', () => {
    const ctx = makeCtx({
      tasks,
      rubric: {
        ...completeRubric,
        quality: { ...completeRubric.quality, perTask: { t1: 'real criteria' } },
      },
    } as Partial<ExperimentConfig>)
    const v = requireDirectionalRubric(ref('require-directional-rubric'), ctx)
    expect(v.ok).toBe(false)
    expect(v.message).toMatch(/t2/)
  })

  it('passes when directional anchors and ALL per-task quality criteria are present', () => {
    const ctx = makeCtx({ tasks, rubric: completeRubric } as Partial<ExperimentConfig>)
    const v = requireDirectionalRubric(ref('require-directional-rubric'), ctx)
    expect(v.ok).toBe(true)
  })
})

describe('runValidators', () => {
  it('blocks (fail-closed) on an unknown rule name', () => {
    const ctx = makeCtx({})
    const verdicts = runValidators([ref('does-not-exist')], ctx)
    expect(verdicts).toHaveLength(1)
    expect(verdicts[0].ok).toBe(false)
    expect(verdicts[0].level).toBe('block')
    expect(verdicts[0].message).toMatch(/unknown validator rule: does-not-exist/)
    expect(verdicts[0].rule).toBe('does-not-exist')
  })

  it('runs each named validator and returns a verdict per ref', () => {
    const ctx = makeCtx({ regens: 5, spendCeilingUsd: 10 })
    const verdicts = runValidators([ref('min-regens', { n: 3 }), ref('require-spend-ceiling')], ctx)
    expect(verdicts).toHaveLength(2)
    expect(verdicts.every((v) => v.ok)).toBe(true)
  })
})

describe('assertNoBlockers', () => {
  it('throws listing every block message when a blocker exists', () => {
    expect(() =>
      assertNoBlockers([
        { ok: true, rule: 'a' },
        { ok: false, level: 'block', message: 'boom', rule: 'b' },
      ]),
    ).toThrow(/boom/)
  })

  it('is silent when all verdicts are ok or warn', () => {
    expect(() =>
      assertNoBlockers([
        { ok: true, rule: 'a' },
        { ok: false, level: 'warn', message: 'heads up', rule: 'b' },
      ]),
    ).not.toThrow()
  })
})
