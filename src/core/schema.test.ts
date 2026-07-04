import { describe, it, expect } from 'vitest'
import { ExperimentConfigSchema } from './schema.js'

const valid = {
  name: 'demo', description: 'x',
  models: [{ id: 'openai/gpt-5.5-20260423' }],
  conditions: [{ label: 'A', documents: [], systemPrompt: null, prefix: null, suffix: null }],
  tasks: [{ id: 't1', category: 'c', prompt: 'hi', position: 0 }],
  regens: 2,
  params: { temperature: 1, maxTokens: 1024 },
  spendCeilingUsd: 25,
  validators: [], metrics: [],
}

describe('ExperimentConfigSchema', () => {
  it('accepts a minimal valid config', () => {
    expect(ExperimentConfigSchema.parse(valid)).toBeTruthy()
  })
  it('rejects zero conditions', () => {
    expect(() => ExperimentConfigSchema.parse({ ...valid, conditions: [] })).toThrow()
  })
  it('rejects regens < 1', () => {
    expect(() => ExperimentConfigSchema.parse({ ...valid, regens: 0 })).toThrow()
  })

  it.each([
    ['empty models', { models: [] }],
    ['empty tasks', { tasks: [] }],
    ['non-integer regens', { regens: 2.5 }],
    ['non-positive maxTokens', { params: { temperature: 1, maxTokens: 0 } }],
    ['non-integer maxTokens', { params: { temperature: 1, maxTokens: 10.5 } }],
    ['negative spendCeilingUsd', { spendCeilingUsd: -1 }],
    ['temperature below 0', { params: { temperature: -0.1, maxTokens: 10 } }],
    ['temperature above 2', { params: { temperature: 2.1, maxTokens: 10 } }],
    ['topP above 1', { params: { temperature: 1, maxTokens: 10, topP: 1.5 } }],
    ['negative task position', { tasks: [{ id: 't1', category: 'c', prompt: 'hi', position: -1 }] }],
    ['non-integer seed', { models: [{ id: 'm', seed: 1.5 }] }],
  ])('rejects %s', (_label, override) => {
    expect(() => ExperimentConfigSchema.parse({ ...valid, ...override })).toThrow()
  })

  it('rejects duplicate condition labels', () => {
    const dup = {
      ...valid,
      conditions: [
        { label: 'A', documents: [], systemPrompt: null, prefix: null, suffix: null },
        { label: 'A', documents: [], systemPrompt: null, prefix: null, suffix: null },
      ],
    }
    expect(() => ExperimentConfigSchema.parse(dup)).toThrow(/duplicate condition label/)
  })

  it('rejects duplicate task ids', () => {
    const dup = {
      ...valid,
      tasks: [
        { id: 't1', category: 'c', prompt: 'a', position: 0 },
        { id: 't1', category: 'c', prompt: 'b', position: 1 },
      ],
    }
    expect(() => ExperimentConfigSchema.parse(dup)).toThrow(/duplicate task id/)
  })
})
