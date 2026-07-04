import { describe, it, expect } from 'vitest'
import { buildApp } from '../app.js'
import { getDocument } from '../../src/store/documents.js'

/**
 * Build a minimal `multipart/form-data` request body by hand.
 *
 * We do NOT use the `form-data` / `form-auto-content` helpers (neither is a
 * dependency) — a hand-built body is fully deterministic and keeps the test
 * dependency-free. Fastify's `inject` accepts a Buffer payload plus an explicit
 * `content-type` carrying the boundary, which @fastify/multipart then parses.
 *
 * The CRLF line endings and the trailing `--<boundary>--` closing delimiter are
 * required by the multipart spec; busboy (used by @fastify/multipart) rejects a
 * body that omits them.
 */
function multipartBody(
  content: string,
  { filename = 'doc.txt', field = 'file' }: { filename?: string; field?: string } = {},
): { payload: Buffer; headers: Record<string, string> } {
  const boundary = '----ProbeBenchTestBoundary' + Math.random().toString(16).slice(2)
  const body =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="${field}"; filename="${filename}"\r\n` +
    `Content-Type: text/plain\r\n` +
    `\r\n` +
    `${content}\r\n` +
    `--${boundary}--\r\n`
  return {
    payload: Buffer.from(body, 'utf8'),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  }
}

describe('server: POST /documents', () => {
  it('stores an uploaded file and returns its contentHash + tokenCount', async () => {
    const app = buildApp({ dbPath: ':memory:' })
    try {
      const content = 'hello world document content'
      const { payload, headers } = multipartBody(content)

      const res = await app.inject({ method: 'POST', url: '/documents', payload, headers })

      expect(res.statusCode).toBe(200)
      const body = res.json()
      expect(body.contentHash).toMatch(/^[0-9a-f]{64}$/)
      expect(body.tokenCount).toBeGreaterThan(0)

      // Prove the document persisted on the SHARED connection: the test reads
      // the same in-memory db the handler wrote to. If buildApp opened a fresh
      // `:memory:` connection per request, this lookup would be undefined.
      const stored = getDocument(app.probebench.db, body.contentHash)
      expect(stored?.content).toBe(content)
    } finally {
      await app.close()
    }
  })

  it('returns 400 when no file is present', async () => {
    const app = buildApp({ dbPath: ':memory:' })
    try {
      // A multipart body with no file part → req.file() resolves undefined.
      const boundary = '----ProbeBenchNoFile'
      const payload = Buffer.from(`--${boundary}--\r\n`, 'utf8')
      const res = await app.inject({
        method: 'POST',
        url: '/documents',
        payload,
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      })

      expect(res.statusCode).toBe(400)
      expect(res.json().error).toBe('no file uploaded')
    } finally {
      await app.close()
    }
  })
})
