import type { FastifyInstance } from 'fastify'
import { ExperimentConfigSchema } from '../../src/core/schema.js'
import { freeze } from '../../src/core/freeze.js'
import { DEFAULT_PRICE_TABLE } from '../../src/core/pricing.js'

/** Request body for POST /freeze. */
interface FreezeBody {
  config: unknown
  pricingSnapshot?: unknown
  experimentId?: string
}

/**
 * Prefix that {@link import('../../src/validators/index.js').assertNoBlockers}
 * prepends to a validator-block Error. When a thrown message starts with this,
 * it is a rigor block (a 422), NOT an unexpected failure — its remaining lines
 * are `- [rule] message`, one per blocker.
 */
const BLOCK_PREFIX = 'validator(s) blocked freeze:'

/**
 * Register POST /freeze: a thin wrapper over the engine's {@link freeze}.
 *
 * Two failure modes are distinguished on purpose:
 *  - schema-invalid config → clean 400 `{ error: 'invalid config', issues }`,
 *    caught up-front with `safeParse` so it never reaches `freeze`.
 *  - schema-valid but a rigor validator BLOCKS → `freeze` throws a message
 *    starting with {@link BLOCK_PREFIX}; we parse its `- [rule] msg` lines into
 *    `blocked[]` and reply 422. Any OTHER throw (e.g. a doc-reference FK
 *    failure) is an unexpected 400. `freeze` is transactional, so a block or
 *    other throw persists nothing.
 */
export function registerFreeze(app: FastifyInstance): void {
  app.post('/freeze', async (request, reply) => {
    const { config: rawConfig, pricingSnapshot, experimentId } = (request.body ?? {}) as FreezeBody

    // Validate up-front so a schema error is a clean 400, distinct from a block.
    const parsed = ExperimentConfigSchema.safeParse(rawConfig)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid config', issues: parsed.error.issues })
    }

    try {
      const result = freeze(app.probebench.db, rawConfig, pricingSnapshot ?? DEFAULT_PRICE_TABLE, {
        experimentId,
      })
      return reply.code(200).send(result)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (message.startsWith(BLOCK_PREFIX)) {
        // Parse the `- [rule] message` lines into a flat blocked[] list.
        const blocked = message
          .split('\n')
          .filter((line) => line.startsWith('- '))
          .map((line) => line.slice(2))
        return reply.code(422).send({ blocked })
      }
      return reply.code(400).send({ error: message })
    }
  })
}
