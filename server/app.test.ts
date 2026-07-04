import { describe, it, expect } from 'vitest'
import { buildApp } from './app.js'

describe('server: GET /health', () => {
  it('responds 200 with { ok: true }', async () => {
    const app = buildApp({ dbPath: ':memory:' })
    try {
      const res = await app.inject({ method: 'GET', url: '/health' })
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ ok: true })
    } finally {
      await app.close()
    }
  })
})
