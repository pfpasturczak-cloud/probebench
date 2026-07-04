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
})
