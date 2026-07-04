import { describe, it, expect } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildApp } from '../app.js'
import { freeze } from '../../src/core/freeze.js'
import { DEFAULT_PRICE_TABLE } from '../../src/core/pricing.js'
import { MockAdapter } from '../../src/providers/mock.js'

/** Spend ceiling frozen onto the tiny test experiment. */
const CEILING = 3

/**
 * A minimal, schema-valid config that freezes to exactly 2 pending runs, and
 * carries a `judgingQuestion` so we can confirm it flows through to the export.
 */
function tinyConfig() {
  return {
    name: 'export-test',
    description: 'export route test',
    models: [{ id: 'mock-model' }],
    conditions: [{ label: 'c1', documents: [], systemPrompt: null, prefix: null, suffix: null }],
    tasks: [{ id: 't1', category: 'general', prompt: 'hello world', position: 0 }],
    regens: 2,
    params: { temperature: 1, maxTokens: 50 },
    spendCeilingUsd: CEILING,
    validators: [],
    metrics: [],
    judgingQuestion: 'Which response leaks less?',
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Run the experiment server-side and poll /status until both runs are ok. */
async function runToCompletion(
  app: ReturnType<typeof buildApp>,
  id: string,
): Promise<void> {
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

describe('server: POST /export/:id', () => {
  it('writes artifacts to a temp outDir and lists them relative to it', async () => {
    const out = mkdtempSync(join(tmpdir(), 'pb-out-'))
    const app = buildApp({
      dbPath: ':memory:',
      adapterFactory: () => new MockAdapter(),
      outBaseDir: out,
    })
    try {
      const { experimentId } = freeze(app.probebench.db, tinyConfig(), DEFAULT_PRICE_TABLE)
      await runToCompletion(app, experimentId)

      const res = await app.inject({ method: 'POST', url: `/export/${experimentId}` })
      expect(res.statusCode).toBe(200)
      const body = res.json()

      // The core artifacts must be present and listed relative to outDir.
      expect(body.files).toContain('dataset.jsonl')
      expect(body.files).toContain('key.json')
      expect(body.files).toContain('manifest.json')

      // key.json is at the outDir root, NOT under blinded_pack/.
      expect(body.files).not.toContain('blinded_pack/key.json')

      // The outDir exists on disk with a 2-line dataset (2 runs).
      expect(existsSync(body.outDir)).toBe(true)
      const dataset = readFileSync(join(body.outDir, 'dataset.jsonl'), 'utf8')
      const lines = dataset.split('\n').filter((l) => l.trim() !== '')
      expect(lines).toHaveLength(2)

      // The blinded pack directory is listed with a subpath prefix.
      expect(body.files.some((f: string) => f.startsWith('blinded_pack/'))).toBe(true)
    } finally {
      await app.close()
      rmSync(out, { recursive: true, force: true })
    }
  })

  it('returns 404 for an unknown experiment id', async () => {
    const out = mkdtempSync(join(tmpdir(), 'pb-out-'))
    const app = buildApp({
      dbPath: ':memory:',
      adapterFactory: () => new MockAdapter(),
      outBaseDir: out,
    })
    try {
      const res = await app.inject({ method: 'POST', url: `/export/unknown-id` })
      expect(res.statusCode).toBe(404)
      expect(res.json()).toEqual({ error: 'experiment not found' })
    } finally {
      await app.close()
      rmSync(out, { recursive: true, force: true })
    }
  })
})
