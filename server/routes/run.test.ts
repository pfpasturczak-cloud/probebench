import { describe, it, expect } from 'vitest'
import { buildApp } from '../app.js'
import { freeze } from '../../src/core/freeze.js'
import { DEFAULT_PRICE_TABLE } from '../../src/core/pricing.js'
import { MockAdapter } from '../../src/providers/mock.js'

/** Spend ceiling frozen onto the tiny test experiment; asserted back via /status. */
const CEILING = 3

/**
 * A minimal, schema-valid config that freezes to exactly 2 pending runs: 1
 * model ('mock-model'), 1 no-doc condition, 1 task, 2 regens, no validators.
 */
function tinyConfig() {
  return {
    name: 'run-test',
    description: 'run route test',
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

describe('server: POST /run + GET /status', () => {
  it('POST /run dispatches server-side; polling /status converges to ok===2', async () => {
    const app = buildMockApp()
    try {
      const id = freezeTiny(app)

      const runRes = await app.inject({ method: 'POST', url: `/run/${id}` })
      expect(runRes.statusCode).toBe(200)
      expect(runRes.json()).toEqual({ started: true })

      // Poll status while the run proceeds server-side (MockAdapter is fast).
      let status = { counts: {} as Record<string, number>, spendUsd: 0, ceiling: 0, running: false }
      for (let i = 0; i < 50; i++) {
        const res = await app.inject({ method: 'GET', url: `/status/${id}` })
        expect(res.statusCode).toBe(200)
        status = res.json()
        if (status.counts.ok === 2 || status.running === false) {
          if (status.counts.ok === 2) break
        }
        await sleep(20)
      }

      expect(status.counts.ok).toBe(2)
      expect(status.spendUsd).toBeGreaterThanOrEqual(0)
      expect(status.ceiling).toBe(CEILING)
    } finally {
      await app.close()
    }
  })

  it('GET /status on a freshly-frozen experiment: 2 pending, not running, $0 spend', async () => {
    const app = buildMockApp()
    try {
      const id = freezeTiny(app)

      const res = await app.inject({ method: 'GET', url: `/status/${id}` })
      expect(res.statusCode).toBe(200)
      const body = res.json()
      expect(body.counts.pending).toBe(2)
      expect(body.counts.ok ?? 0).toBe(0)
      expect(body.running).toBe(false)
      expect(body.spendUsd).toBe(0)
      expect(body.ceiling).toBe(CEILING)
    } finally {
      await app.close()
    }
  })

  it('POST /run while already running returns { started:false, alreadyRunning:true }', async () => {
    // Deterministic guard test: pre-seed the registry running flag for this id
    // (MockAdapter resolves too fast to reliably catch an in-flight real run),
    // then assert POST /run short-circuits without dispatching.
    const app = buildMockApp()
    try {
      const id = freezeTiny(app)
      app.probebench.runs.set(id, { running: true })

      const res = await app.inject({ method: 'POST', url: `/run/${id}` })
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ started: false, alreadyRunning: true })

      // The guard did not dispatch: runs stay pending, nothing executed.
      const status = await app.inject({ method: 'GET', url: `/status/${id}` })
      expect(status.json().counts.pending).toBe(2)
      expect(status.json().counts.ok ?? 0).toBe(0)
    } finally {
      await app.close()
    }
  })

  it('POST /run returns a clear 400 when the API key is missing (real factory)', async () => {
    // No adapterFactory injected → the real OpenRouter default factory runs.
    // With the key unset it must fail with a clear, actionable message, not an
    // opaque auth error mid-run.
    const prev = process.env.OPENROUTER_API_KEY
    delete process.env.OPENROUTER_API_KEY
    const app = buildApp({ dbPath: ':memory:' }) // no adapterFactory
    try {
      const id = freezeTiny(app)
      const res = await app.inject({ method: 'POST', url: `/run/${id}` })
      expect(res.statusCode).toBe(400)
      expect(res.json().error).toMatch(/OPENROUTER_API_KEY/)
      // Nothing dispatched — runs still pending.
      const status = await app.inject({ method: 'GET', url: `/status/${id}` })
      expect(status.json().counts.pending).toBe(2)
    } finally {
      await app.close()
      if (prev !== undefined) process.env.OPENROUTER_API_KEY = prev
    }
  })
})
