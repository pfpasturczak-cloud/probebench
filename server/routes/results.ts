import type { FastifyInstance } from 'fastify'
import { collectDataset } from '../../src/export/dataset.js'

/** Params for the id-keyed results route. */
interface IdParams {
  id: string
}

/**
 * Register GET /experiments/:id/runs — the labeled run rows powering the
 * Results screen.
 *
 * This is a thin wrapper over the engine's {@link collectDataset}, which
 * already joins `runs` to `conditions` (resolving the condition label), parses
 * `usage_json`, and carries the reasoning trace. We reuse it verbatim rather
 * than re-implementing the join, and return ALL rows for the experiment —
 * including still-pending runs — so the screen can show in-progress state.
 *
 * An unknown experiment id simply has no rows: we return `{ runs: [] }` (200),
 * not an error, since "no runs yet" is a normal state the UI renders.
 */
export function registerResults(app: FastifyInstance): void {
  app.get<{ Params: IdParams }>('/experiments/:id/runs', async (request, reply) => {
    const { id } = request.params
    const runs = collectDataset(app.probebench.db, id)
    return reply.code(200).send({ runs })
  })
}
