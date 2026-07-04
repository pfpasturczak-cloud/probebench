import { describe, it, expect } from 'vitest'
import { buildApp } from '../app.js'
import { freeze } from '../../src/core/freeze.js'
import { DEFAULT_PRICE_TABLE } from '../../src/core/pricing.js'
import { MockAdapter } from '../../src/providers/mock.js'

/** Spend ceiling frozen onto the tiny test experiment. */
const CEILING = 3

/**
 * A minimal, schema-valid config that freezes to exactly 2 pending runs: 1
 * model ('mock-model'), 1 no-doc condition, 1 task, 2 regens, no validators.
 */
function tinyConfig() {
  return {
    name: 'results-test',
    description: 'results route test',
    models: [{ id: 'mock-model' }],
    conditions: [{ label: 'c1', documents: [], systemPrompt: null, prefix: null, suffix: null }],
    tasks: [{ id: 't1', category: 'general', prompt: 'hello world', position: 0 }],
    regens: 2,
    params: { temperature: 1, maxTokens: 50 },
    spendCeilingUsd: CEILING,
    validators: [],
    metrics: [],
  }
}

/** Build an app whose adapterFactory is always an offline MockAdapter. */
function buildMockApp() {
  return buildApp({ dbPath: ':memory:', adapterFactory: () => new MockAdapter() })
}

/** Freeze the tiny experiment directly on the app's shared db; return its id. */
function freezeTiny(app: ReturnType<typeof buildMockApp>): string {
  const { experimentId } = freeze(app.probebench.db, tinyConfig(), DEFAULT_PRICE_TABLE)
  return experimentId
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Run the experiment server-side and poll /status until both runs are ok. */
async function runToCompletion(app: ReturnType<typeof buildMockApp>, id: string): Promise<void> {
  const runRes = await app.inject({ method: 'POST', url: `/run/${id}` })
  expect(runRes.statusCode).toBe(200)

  for (let i = 0; i < 50; i++) {
    const res = await app.inject({ method: 'GET', url: `/status/${id}` })
    const status = res.json()
    if (status.counts.ok === 2) return
    await sleep(20)
  }
  throw new Error('run did not converge to ok===2')
}

describe('server: GET /experiments/:id/runs', () => {
  it('returns 2 labeled rows with reasoning + usage after a completed run', async () => {
    const app = buildMockApp()
    try {
      const id = freezeTiny(app)
      await runToCompletion(app, id)

      const res = await app.inject({ method: 'GET', url: `/experiments/${id}/runs` })
      expect(res.statusCode).toBe(200)
      const body = res.json()
      expect(Array.isArray(body.runs)).toBe(true)
      expect(body.runs).toHaveLength(2)

      for (const row of body.runs) {
        expect(row.conditionLabel).toBe('c1')
        expect(row.taskId).toBe('t1')
        expect(row.model).toBe('mock-model')
        expect(row.status).toBe('ok')
        expect(typeof row.responseText).toBe('string')
        // reasoning must EXIST on the row even when the adapter produced none.
        expect('reasoning' in row).toBe(true)
        expect(row.usage).toBeTypeOf('object')
        expect(row.usage).not.toBeNull()
        expect(typeof row.usage.completionTokens).toBe('number')
      }
    } finally {
      await app.close()
    }
  })

  it('returns an empty array (not an error) for an unknown experiment id', async () => {
    const app = buildMockApp()
    try {
      const res = await app.inject({ method: 'GET', url: `/experiments/does-not-exist/runs` })
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ runs: [] })
    } finally {
      await app.close()
    }
  })
})
