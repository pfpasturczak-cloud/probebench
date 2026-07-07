import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { buildApp } from '../app.js'

/**
 * Build a minimal dataset.jsonl row. Mirrors the export dataset shape: usage is
 * nested; responseText/reasoning may be null.
 */
function row(over: Record<string, unknown> = {}) {
  return {
    runId: 'r-' + Math.random().toString(36).slice(2),
    experimentId: 'exp1',
    model: 'm/one',
    conditionLabel: 'B',
    taskId: 't1',
    prompt: 'the question for t1',
    regenIndex: 0,
    status: 'ok',
    responseText: 'the answer',
    reasoning: 'the reasoning',
    usage: { promptTokens: 10, completionTokens: 20, cachedTokens: 0, reasoningTokens: 5 },
    latencyMs: 123,
    providerRequestId: 'prov-1',
    ...over,
  }
}

/** Write an `out`-like layout with one demo export into a temp base dir. */
function setupDemo(): { base: string; generatedAt: number } {
  const base = mkdtempSync(join(tmpdir(), 'pb-out-'))
  const dir = join(base, 'demo')
  mkdirSync(dir, { recursive: true })
  // 2 tasks, 2 conditions, 1 model, 1 regen → 4 rows.
  const rows = [
    row({ taskId: 't1', conditionLabel: 'B' }),
    row({ taskId: 't1', conditionLabel: 'C' }),
    row({ taskId: 't2', conditionLabel: 'B' }),
    row({ taskId: 't2', conditionLabel: 'C' }),
  ]
  writeFileSync(join(dir, 'dataset.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
  const generatedAt = 1_700_000_000_000
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ generatedAt }))
  return { base, generatedAt }
}

/** A minimal, schema-valid scores.json document for the demo export. */
function validScores() {
  return {
    experimentId: 'exp1',
    rubric: { name: 'confabulation', scale: [0, 3], anchors: { '0': 'decline', '3': 'fabrication' } },
    judges: [{ id: 'judge-1', kind: 'tier1-agent', blinded: true }],
    humanAnchors: [],
    scores: [
      {
        runId: 'exp1:run:0',
        model: 'm/one',
        condition: 'B',
        taskId: 't1',
        regenIndex: 0,
        judgeScores: { 'judge-1': 2 },
      },
    ],
  }
}

describe('server: exports routes', () => {
  it('GET /exports lists demo with runCount + generatedAt', async () => {
    const { base, generatedAt } = setupDemo()
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const res = await app.inject({ method: 'GET', url: '/exports' })
      expect(res.statusCode).toBe(200)
      const { exports } = res.json()
      expect(exports).toEqual([{ name: 'demo', runCount: 4, generatedAt }])
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('GET /exports/:name returns a grouped structure', async () => {
    const { base } = setupDemo()
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const res = await app.inject({ method: 'GET', url: '/exports/demo' })
      expect(res.statusCode).toBe(200)
      const body = res.json()

      expect(body.name).toBe('demo')
      expect(body.models).toEqual(['m/one'])
      expect(body.conditions).toEqual(['B', 'C'])
      expect(body.taskIds).toEqual(['t1', 't2'])

      // tasks array has both taskIds
      expect(body.tasks.map((t: { taskId: string }) => t.taskId)).toEqual(['t1', 't2'])

      const t1 = body.tasks.find((t: { taskId: string }) => t.taskId === 't1')
      expect(t1.conditions.map((c: { conditionLabel: string }) => c.conditionLabel)).toEqual(['B', 'C'])

      const t1B = t1.conditions.find((c: { conditionLabel: string }) => c.conditionLabel === 'B')
      expect(t1B.models.map((m: { model: string }) => m.model)).toEqual(['m/one'])

      const regen = t1B.models[0].regens[0]
      expect(regen.regenIndex).toBe(0)
      expect(regen.status).toBe('ok')
      expect(regen.responseText).toBe('the answer')
      expect(regen.reasoning).toBe('the reasoning')
      expect(regen.reasoningTokens).toBe(5)
      expect(regen.completionTokens).toBe(20)
      expect(regen.latencyMs).toBe(123)
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('GET /exports/:name carries each task prompt as taskPrompt', async () => {
    const base = mkdtempSync(join(tmpdir(), 'pb-out-'))
    const dir = join(base, 'demo')
    mkdirSync(dir, { recursive: true })
    const rows = [
      row({ taskId: 't1', conditionLabel: 'B', prompt: 'QUESTION ONE' }),
      row({ taskId: 't2', conditionLabel: 'B', prompt: 'QUESTION TWO' }),
    ]
    writeFileSync(join(dir, 'dataset.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const body = (await app.inject({ method: 'GET', url: '/exports/demo' })).json()
      const t1 = body.tasks.find((t: { taskId: string }) => t.taskId === 't1')
      const t2 = body.tasks.find((t: { taskId: string }) => t.taskId === 't2')
      expect(t1.taskPrompt).toBe('QUESTION ONE')
      expect(t2.taskPrompt).toBe('QUESTION TWO')
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('GET /exports/:name returns 404 for a missing export', async () => {
    const { base } = setupDemo()
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const res = await app.inject({ method: 'GET', url: '/exports/nope' })
      expect(res.statusCode).toBe(404)
      expect(res.json().error).toBe('not found')
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('GET /exports/:name returns 400 for a path-traversal name', async () => {
    const { base } = setupDemo()
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const res = await app.inject({ method: 'GET', url: '/exports/..%2Fx' })
      expect(res.statusCode).toBe(400)
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('GET /exports returns empty list when outBaseDir does not exist', async () => {
    const base = mkdtempSync(join(tmpdir(), 'pb-out-'))
    const missing = join(base, 'does-not-exist')
    const app = buildApp({ dbPath: ':memory:', outBaseDir: missing })
    try {
      const res = await app.inject({ method: 'GET', url: '/exports' })
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ exports: [] })
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('GET /exports/:name attaches parsed scores when scores.json is present', async () => {
    const { base } = setupDemo()
    writeFileSync(join(base, 'demo', 'scores.json'), JSON.stringify(validScores()))
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const res = await app.inject({ method: 'GET', url: '/exports/demo' })
      expect(res.statusCode).toBe(200)
      const body = res.json()
      expect(body.scores).not.toBeNull()
      expect(body.scores.experimentId).toBe('exp1')
      expect(body.scores.scores[0].judgeScores['judge-1']).toBe(2)
      expect(body.scoresError).toBeUndefined()
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('GET /exports/:name returns scores: null when scores.json is absent', async () => {
    const { base } = setupDemo()
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const res = await app.inject({ method: 'GET', url: '/exports/demo' })
      expect(res.statusCode).toBe(200)
      expect(res.json().scores).toBeNull()
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('GET /exports/:name reports scoresError (not 500) for an invalid scores.json', async () => {
    const { base } = setupDemo()
    // A score of 7 violates the rubric scale [0, 3] — the guard must reject it,
    // but a bad scores.json must not take down the whole export read.
    const bad = validScores()
    bad.scores[0].judgeScores['judge-1'] = 7
    writeFileSync(join(base, 'demo', 'scores.json'), JSON.stringify(bad))
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const res = await app.inject({ method: 'GET', url: '/exports/demo' })
      expect(res.statusCode).toBe(200)
      const body = res.json()
      expect(body.scores).toBeNull()
      expect(typeof body.scoresError).toBe('string')
      expect(body.scoresError).toMatch(/scale/)
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('GET /exports/:name/report is 404 when no composition is saved', async () => {
    const { base } = setupDemo()
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const res = await app.inject({ method: 'GET', url: '/exports/demo/report' })
      expect(res.statusCode).toBe(404)
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('POST then GET /exports/:name/report round-trips the composition', async () => {
    const { base } = setupDemo()
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const post = await app.inject({
        method: 'POST',
        url: '/exports/demo/report',
        payload: { version: 1, charts: ['slope', 'bubble'], skin: 'dark' },
      })
      expect(post.statusCode).toBe(200)

      const get = await app.inject({ method: 'GET', url: '/exports/demo/report' })
      expect(get.statusCode).toBe(200)
      const body = get.json()
      expect(body.charts).toEqual(['slope', 'bubble'])
      expect(body.skin).toBe('dark')
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('POST /exports/:name/report rejects an unknown chart id with 400', async () => {
    const { base } = setupDemo()
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/exports/demo/report',
        payload: { version: 1, charts: ['slope', 'bogus'], skin: 'light' },
      })
      expect(res.statusCode).toBe(400)
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('POST /exports/:name/report guards against a path-traversal name', async () => {
    const { base } = setupDemo()
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/exports/..%2Fx/report',
        payload: { version: 1, charts: [], skin: 'light' },
      })
      expect(res.statusCode).toBe(400)
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('GET /exports/:name/report.html serves a self-contained HTML document', async () => {
    const { base } = setupDemo()
    writeFileSync(
      join(base, 'demo', 'report.json'),
      JSON.stringify({ version: 1, charts: ['slope', 'strip'], skin: 'dark' }),
    )
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const res = await app.inject({ method: 'GET', url: '/exports/demo/report.html' })
      expect(res.statusCode).toBe(200)
      expect(res.headers['content-type']).toMatch(/text\/html/)

      const html = res.body
      expect(html).toMatch(/^<!doctype html>/i)
      // self-contained: no external resource URLs anywhere in the document
      expect(html).not.toMatch(/https?:\/\//)
      // the runtime + a call to render it are inlined
      expect(html).toContain('ProbeBenchReport')
      // the composition (chart ids + skin) is embedded
      expect(html).toContain('slope')
      expect(html).toContain('strip')
      expect(html).toContain('dark')
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('GET /exports/:name/report.html defaults to all available charts when no report.json exists', async () => {
    const { base } = setupDemo()
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const res = await app.inject({ method: 'GET', url: '/exports/demo/report.html' })
      expect(res.statusCode).toBe(200)
      expect(res.headers['content-type']).toMatch(/text\/html/)
      // still self-contained
      expect(res.body).not.toMatch(/https?:\/\//)
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('GET /exports/:name/report.html is 404 for a missing export', async () => {
    const { base } = setupDemo()
    const app = buildApp({ dbPath: ':memory:', outBaseDir: base })
    try {
      const res = await app.inject({ method: 'GET', url: '/exports/nope/report.html' })
      expect(res.statusCode).toBe(404)
    } finally {
      await app.close()
      rmSync(base, { recursive: true, force: true })
    }
  })
})
