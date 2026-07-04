import { describe, it, expect } from 'vitest'
import { buildApp } from '../app.js'

/**
 * A minimal, schema-valid config: 1 model, 1 no-doc condition, 1 task, 2 regens.
 * The model id MUST be present in DEFAULT_PRICE_TABLE or estimateCost throws.
 */
function validConfig(modelId = 'google/gemini-3.5-flash-20260519') {
  return {
    name: 'estimate-test',
    description: 'estimate route test',
    models: [{ id: modelId }],
    conditions: [{ label: 'c1', documents: [], systemPrompt: null, prefix: null, suffix: null }],
    tasks: [{ id: 't1', category: 'general', prompt: 'hello world', position: 0 }],
    regens: 2,
    params: { temperature: 1, maxTokens: 50 },
    spendCeilingUsd: 1,
    validators: [],
    metrics: [],
  }
}

describe('server: POST /estimate', () => {
  it('returns 200 with cost + runCount for a valid config', async () => {
    const app = buildApp({ dbPath: ':memory:' })
    try {
      const res = await app.inject({ method: 'POST', url: '/estimate', payload: { config: validConfig() } })
      expect(res.statusCode).toBe(200)
      const body = res.json()
      expect(body.worstCaseUsd).toBeGreaterThan(0)
      expect(body.cachedUsd).toBeGreaterThan(0)
      expect(body.runCount).toBe(2)
    } finally {
      await app.close()
    }
  })

  it('returns 400 with issues for an invalid config', async () => {
    const app = buildApp({ dbPath: ':memory:' })
    try {
      const bad = { ...validConfig(), conditions: [] }
      const res = await app.inject({ method: 'POST', url: '/estimate', payload: { config: bad } })
      expect(res.statusCode).toBe(400)
      const body = res.json()
      expect(body.error).toBe('invalid config')
      expect(Array.isArray(body.issues)).toBe(true)
    } finally {
      await app.close()
    }
  })

  it('returns 400 when the config uses an unpriced model', async () => {
    const app = buildApp({ dbPath: ':memory:' })
    try {
      // Schema-valid (any string id passes) but absent from DEFAULT_PRICE_TABLE,
      // so estimateCost throws → 400.
      const res = await app.inject({
        method: 'POST',
        url: '/estimate',
        payload: { config: validConfig('nope/not-real') },
      })
      expect(res.statusCode).toBe(400)
      expect(typeof res.json().error).toBe('string')
    } finally {
      await app.close()
    }
  })
})
