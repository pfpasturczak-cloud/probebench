import { describe, it, expect } from 'vitest'
import { buildApp } from '../app.js'
import { getExperiment } from '../../src/store/experiments.js'

/**
 * A minimal, schema-valid config that freezes cleanly: 1 model, 1 no-doc
 * condition, 1 task, 2 regens, no validators. Overrides let a test tweak one
 * field (e.g. add a blocking validator, or empty the conditions).
 */
function validConfig(overrides: Record<string, unknown> = {}) {
  return {
    name: 'freeze-test',
    description: 'freeze route test',
    models: [{ id: 'google/gemini-3.5-flash-20260519' }],
    conditions: [{ label: 'c1', documents: [], systemPrompt: null, prefix: null, suffix: null }],
    tasks: [{ id: 't1', category: 'general', prompt: 'hello world', position: 0 }],
    regens: 2,
    params: { temperature: 1, maxTokens: 50 },
    spendCeilingUsd: 1,
    validators: [],
    metrics: [],
    ...overrides,
  }
}

describe('server: POST /freeze', () => {
  it('returns 200 and persists the experiment for a clean freeze', async () => {
    const app = buildApp({ dbPath: ':memory:' })
    try {
      const res = await app.inject({ method: 'POST', url: '/freeze', payload: { config: validConfig() } })
      expect(res.statusCode).toBe(200)
      const body = res.json()
      expect(body.runCount).toBe(2)
      expect(typeof body.experimentId).toBe('string')
      expect(body.experimentId.length).toBeGreaterThan(0)
      expect(typeof body.configHash).toBe('string')
      // The experiment was actually persisted.
      expect(getExperiment(app.probebench.db, body.experimentId)).toBeDefined()
    } finally {
      await app.close()
    }
  })

  it('returns 422 with parsed blocked verdicts and persists nothing when a validator blocks', async () => {
    const app = buildApp({ dbPath: ':memory:' })
    try {
      // require-directional-rubric blocks because no rubric is present.
      const config = validConfig({ validators: [{ rule: 'require-directional-rubric' }] })
      const experimentId = 'blocked-exp-1'
      const res = await app.inject({
        method: 'POST',
        url: '/freeze',
        payload: { config, experimentId },
      })
      expect(res.statusCode).toBe(422)
      const body = res.json()
      expect(Array.isArray(body.blocked)).toBe(true)
      expect(body.blocked.length).toBeGreaterThan(0)
      // Each entry mentions the blocking rule.
      expect(body.blocked.some((line: string) => line.includes('require-directional-rubric'))).toBe(true)
      // Nothing persisted: the id we passed does not exist.
      expect(getExperiment(app.probebench.db, experimentId)).toBeUndefined()
    } finally {
      await app.close()
    }
  })

  it('returns 400 with issues for a schema-invalid config', async () => {
    const app = buildApp({ dbPath: ':memory:' })
    try {
      const bad = validConfig({ conditions: [] })
      const res = await app.inject({ method: 'POST', url: '/freeze', payload: { config: bad } })
      expect(res.statusCode).toBe(400)
      const body = res.json()
      expect(body.error).toBe('invalid config')
      expect(Array.isArray(body.issues)).toBe(true)
    } finally {
      await app.close()
    }
  })
})
