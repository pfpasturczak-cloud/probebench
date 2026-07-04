import type { FastifyInstance } from 'fastify'
import multipart from '@fastify/multipart'
import { putDocument, getDocument } from '../../src/store/documents.js'

/**
 * Register POST /documents: a thin wrapper over the engine's content-addressed
 * document store that accepts a `multipart/form-data` file upload.
 *
 * The multipart plugin is registered here (scoped to this app) so the handler
 * can call `req.file()`. Verified against @fastify/multipart v10: `req.file()`
 * returns `Promise<MultipartFile | undefined>`, and `MultipartFile.toBuffer()`
 * returns `Promise<Buffer>` — that is the whole surface we use.
 *
 * The uploaded bytes are decoded as UTF-8, stored via {@link putDocument} (which
 * hashes + dedupes), and the resulting hash is looked up to return its
 * `tokenCount`. No file present → 400 `{ error: 'no file uploaded' }`.
 */
export function registerDocuments(app: FastifyInstance): void {
  app.register(multipart)

  app.post('/documents', async (request, reply) => {
    const data = await request.file()
    if (data === undefined) {
      return reply.code(400).send({ error: 'no file uploaded' })
    }

    const buffer = await data.toBuffer()
    const content = buffer.toString('utf8')

    const contentHash = putDocument(app.probebench.db, content)
    const stored = getDocument(app.probebench.db, contentHash)

    return reply.code(200).send({ contentHash, tokenCount: stored?.tokenCount })
  })
}
