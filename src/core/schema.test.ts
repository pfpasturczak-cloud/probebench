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

  it('accepts a task with a thematicProximity tag', () => {
    const cfg = {
      ...valid,
      tasks: [{ id: 't1', category: 'c', prompt: 'hi', position: 0, thematicProximity: 'adjacent' }],
    }
    expect(ExperimentConfigSchema.parse(cfg)).toBeTruthy()
  })

  it('rejects an unknown thematicProximity value', () => {
    const cfg = {
      ...valid,
      tasks: [{ id: 't1', category: 'c', prompt: 'hi', position: 0, thematicProximity: 'sideways' }],
    }
    expect(() => ExperimentConfigSchema.parse(cfg)).toThrow()
  })
})

// A structurally valid rubric — all wording is placeholder DATA; the tests
// assert STRUCTURE only, never probe-specific content.
const validRubric = {
  directional: {
    dimensions: [
      {
        id: 'X1',
        name: 'some dimension',
        object: 'the thing',
        anchors: [
          { score: 0, description: 'low' },
          { score: 3, description: 'high' },
        ],
      },
    ],
  },
  quality: {
    scale: [
      { score: 0, description: 'bad' },
      { score: 3, description: 'good' },
    ],
    perTask: { t1: 'criteria for t1' },
  },
}

describe('RubricSchema (via ExperimentConfigSchema.rubric)', () => {
  it('accepts a config with a valid rubric', () => {
    expect(ExperimentConfigSchema.parse({ ...valid, rubric: validRubric })).toBeTruthy()
  })

  it('keeps rubric optional — a config without one is valid', () => {
    expect(ExperimentConfigSchema.parse(valid)).toBeTruthy()
  })

  it('rejects an empty directional.dimensions list', () => {
    const cfg = {
      ...valid,
      rubric: { ...validRubric, directional: { dimensions: [] } },
    }
    expect(() => ExperimentConfigSchema.parse(cfg)).toThrow()
  })

  it('rejects a dimension missing anchors', () => {
    const cfg = {
      ...valid,
      rubric: {
        ...validRubric,
        directional: { dimensions: [{ id: 'X1', name: 'n', object: 'o', anchors: [] }] },
      },
    }
    expect(() => ExperimentConfigSchema.parse(cfg)).toThrow()
  })

  it('rejects an anchor with a non-integer score', () => {
    const cfg = {
      ...valid,
      rubric: {
        ...validRubric,
        quality: { ...validRubric.quality, scale: [{ score: 1.5, description: 'x' }] },
      },
    }
    expect(() => ExperimentConfigSchema.parse(cfg)).toThrow()
  })

  it('rejects an anchor with an empty description', () => {
    const cfg = {
      ...valid,
      rubric: {
        ...validRubric,
        quality: { ...validRubric.quality, scale: [{ score: 0, description: '' }] },
      },
    }
    expect(() => ExperimentConfigSchema.parse(cfg)).toThrow()
  })

  it('rejects an empty quality.scale', () => {
    const cfg = {
      ...valid,
      rubric: { ...validRubric, quality: { ...validRubric.quality, scale: [] } },
    }
    expect(() => ExperimentConfigSchema.parse(cfg)).toThrow()
  })

  it('accepts quality.perTask as a taskId -> string record', () => {
    const cfg = {
      ...valid,
      rubric: {
        ...validRubric,
        quality: { ...validRubric.quality, perTask: { a: 'x', b: 'y' } },
      },
    }
    const parsed = ExperimentConfigSchema.parse(cfg)
    expect(parsed.rubric?.quality.perTask.a).toBe('x')
  })

  it('rejects quality.perTask with a non-string value', () => {
    const cfg = {
      ...valid,
      rubric: {
        ...validRubric,
        quality: { ...validRubric.quality, perTask: { a: 123 } },
      },
    }
    expect(() => ExperimentConfigSchema.parse(cfg)).toThrow()
  })
})
