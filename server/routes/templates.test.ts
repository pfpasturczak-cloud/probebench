import { describe, it, expect } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { buildApp } from '../app.js'

/**
 * A minimal, schema-valid config. `name` drives the slug. The model id need not
 * be priced — these routes never estimate, only validate + persist.
 */
function validConfig(name = 'My Probe') {
  return {
    name,
    description: 'templates route test',
    models: [{ id: 'nope/not-real' }],
    conditions: [{ label: 'c1', documents: [], systemPrompt: null, prefix: null, suffix: null }],
    tasks: [{ id: 't1', category: 'general', prompt: 'hello world', position: 0 }],
    regens: 2,
    params: { temperature: 1, maxTokens: 50 },
    spendCeilingUsd: 1,
    validators: [],
    metrics: [],
  }
}

describe('server: templates routes', () => {
  it('POST saves a valid config and writes valid JSON to disk', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pb-tpl-'))
    const app = buildApp({ dbPath: ':memory:', templatesDir: dir })
    try {
      const config = validConfig('My Probe')
      const res = await app.inject({ method: 'POST', url: '/templates', payload: { config } })
      expect(res.statusCode).toBe(200)
      expect(res.json().slug).toBe('my-probe')

      const file = join(dir, 'my-probe.json')
      expect(existsSync(file)).toBe(true)
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(config)
    } finally {
      await app.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('POST returns 409 on an existing slug without overwrite, 200 with overwrite', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pb-tpl-'))
    const app = buildApp({ dbPath: ':memory:', templatesDir: dir })
    try {
      const first = await app.inject({ method: 'POST', url: '/templates', payload: { config: validConfig('My Probe') } })
      expect(first.statusCode).toBe(200)

      const dupe = await app.inject({ method: 'POST', url: '/templates', payload: { config: validConfig('My Probe') } })
      expect(dupe.statusCode).toBe(409)
      expect(dupe.json().slug).toBe('my-probe')

      const forced = await app.inject({
        method: 'POST',
        url: '/templates',
        payload: { config: validConfig('My Probe'), overwrite: true },
      })
      expect(forced.statusCode).toBe(200)
    } finally {
      await app.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('POST returns 400 for an invalid config', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pb-tpl-'))
    const app = buildApp({ dbPath: ':memory:', templatesDir: dir })
    try {
      const bad = { ...validConfig(), conditions: [] }
      const res = await app.inject({ method: 'POST', url: '/templates', payload: { config: bad } })
      expect(res.statusCode).toBe(400)
      expect(res.json().error).toBe('invalid config')
      expect(Array.isArray(res.json().issues)).toBe(true)
    } finally {
      await app.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('POST returns 400 when the name produces an empty slug', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pb-tpl-'))
    const app = buildApp({ dbPath: ':memory:', templatesDir: dir })
    try {
      const res = await app.inject({ method: 'POST', url: '/templates', payload: { config: validConfig('***') } })
      expect(res.statusCode).toBe(400)
      expect(res.json().error).toBe('template name produces an empty filename')
    } finally {
      await app.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('GET /templates lists saved probes with name + slug', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pb-tpl-'))
    const app = buildApp({ dbPath: ':memory:', templatesDir: dir })
    try {
      await app.inject({ method: 'POST', url: '/templates', payload: { config: validConfig('My Probe') } })
      const res = await app.inject({ method: 'GET', url: '/templates' })
      expect(res.statusCode).toBe(200)
      const { templates } = res.json()
      expect(templates).toEqual([
        expect.objectContaining({ slug: 'my-probe', name: 'My Probe' }),
      ])
    } finally {
      await app.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('GET /templates returns empty list when the dir does not exist', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pb-tpl-'))
    const missing = join(dir, 'does-not-exist')
    const app = buildApp({ dbPath: ':memory:', templatesDir: missing })
    try {
      const res = await app.inject({ method: 'GET', url: '/templates' })
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ templates: [] })
    } finally {
      await app.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('GET /templates/:slug returns the config, 404 for missing, 400 for traversal', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pb-tpl-'))
    const app = buildApp({ dbPath: ':memory:', templatesDir: dir })
    try {
      const config = validConfig('My Probe')
      await app.inject({ method: 'POST', url: '/templates', payload: { config } })

      const ok = await app.inject({ method: 'GET', url: '/templates/my-probe' })
      expect(ok.statusCode).toBe(200)
      expect(ok.json()).toEqual(config)

      const missing = await app.inject({ method: 'GET', url: '/templates/nope' })
      expect(missing.statusCode).toBe(404)
      expect(missing.json().error).toBe('not found')

      const traversal = await app.inject({ method: 'GET', url: '/templates/..%2Fetc' })
      expect(traversal.statusCode).toBe(400)
    } finally {
      await app.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
