import { describe, it, expect } from 'vitest'
import { deriveConfig } from './deriveConfig'
import type { ProbeDraft } from './types'

function baseDraft(overrides: Partial<ProbeDraft> = {}): ProbeDraft {
  return {
    name: 'Remarkable Half',
    description: 'a brief',
    conditions: [],
    tasks: [],
    models: [],
    regens: 3,
    maxTokens: 1024,
    temperature: 0.7,
    spendCeilingUsd: 5,
    ...overrides,
  }
}

describe('deriveConfig', () => {
  it('maps a full draft to the server config shape', () => {
    const draft = baseDraft({
      models: [
        { id: 'anthropic/claude-opus-4.8', selected: true },
        { id: 'openai/gpt-5.5-20260423', selected: false },
        { id: 'google/gemini-3.5-flash-20260519', selected: true },
      ],
      conditions: [
        {
          id: 'c1',
          label: 'Control',
          documents: [],
          systemPrompt: '',
          prefix: '',
          suffix: '',
        },
        {
          id: 'c2',
          label: 'Treatment',
          documents: ['hash-abc'],
          systemPrompt: 'be terse',
          prefix: 'PRE',
          suffix: 'SUF',
        },
      ],
      tasks: [
        {
          id: 't1',
          taskId: 'task-one',
          category: 'writing',
          prompt: 'Write a haiku.',
          proximity: 'neutral',
          qualityCriteria: 'ignored in B1',
          regensOverride: '8',
        },
      ],
    })

    const config = deriveConfig(draft)

    // only selected models, as { id }
    expect(config.models).toEqual([
      { id: 'anthropic/claude-opus-4.8' },
      { id: 'google/gemini-3.5-flash-20260519' },
    ])
    expect(config.models).toHaveLength(2)

    // empty text coerced to null; present text preserved
    expect(config.conditions[0]).toEqual({
      label: 'Control',
      documents: [],
      systemPrompt: null,
      prefix: null,
      suffix: null,
    })
    expect(config.conditions[1]).toEqual({
      label: 'Treatment',
      documents: ['hash-abc'],
      systemPrompt: 'be terse',
      prefix: 'PRE',
      suffix: 'SUF',
    })

    // task: id from taskId, position by index, proximity + overrides
    expect(config.tasks[0]).toEqual({
      id: 'task-one',
      category: 'writing',
      prompt: 'Write a haiku.',
      position: 0,
      thematicProximity: 'neutral',
      overrides: { regens: 8 },
    })

    expect(config.regens).toBe(3)
    expect(config.params).toEqual({ temperature: 0.7, maxTokens: 1024 })
    expect(config.spendCeilingUsd).toBe(5)
    expect(config.validators).toEqual([])
    expect(config.metrics).toEqual([])
    expect(config.name).toBe('Remarkable Half')
    expect(config.description).toBe('a brief')
  })

  it('omits the overrides key when regensOverride is empty', () => {
    const draft = baseDraft({
      models: [{ id: 'anthropic/claude-opus-4.8', selected: true }],
      conditions: [
        { id: 'c1', label: 'C', documents: [], systemPrompt: '', prefix: '', suffix: '' },
      ],
      tasks: [
        {
          id: 't1',
          taskId: 'task-one',
          category: '',
          prompt: 'do a thing',
          proximity: '',
          qualityCriteria: '',
          regensOverride: '',
        },
      ],
    })

    const config = deriveConfig(draft)

    expect(config.tasks[0]).not.toHaveProperty('overrides')
    // empty proximity -> omitted (undefined)
    expect(config.tasks[0]).not.toHaveProperty('thematicProximity')
    // empty category -> defaulted to 'general'
    expect(config.tasks[0].category).toBe('general')
  })

  it('ignores a non-numeric regensOverride (no overrides key)', () => {
    const draft = baseDraft({
      tasks: [
        {
          id: 't1',
          taskId: 'x',
          category: 'c',
          prompt: 'p',
          proximity: '',
          qualityCriteria: '',
          regensOverride: 'abc',
        },
      ],
    })

    expect(deriveConfig(draft).tasks[0]).not.toHaveProperty('overrides')
  })

  it('assigns position by task index', () => {
    const draft = baseDraft({
      tasks: [
        { id: 'a', taskId: 'a', category: 'c', prompt: 'p', proximity: '', qualityCriteria: '', regensOverride: '' },
        { id: 'b', taskId: 'b', category: 'c', prompt: 'p', proximity: '', qualityCriteria: '', regensOverride: '' },
      ],
    })
    const config = deriveConfig(draft)
    expect(config.tasks.map((t) => t.position)).toEqual([0, 1])
  })
})
