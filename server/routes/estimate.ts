import type { FastifyInstance } from 'fastify'
import { ExperimentConfigSchema } from '../../src/core/schema.js'
import { estimateCost } from '../../src/core/estimate.js'
import { DEFAULT_PRICE_TABLE } from '../../src/core/pricing.js'
import { expandMatrix } from '../../src/runner/matrix.js'

/** Request body for POST /estimate. */
interface EstimateBody {
  config: unknown
  docTokens?: Record<string, number>
}

/**
 * Register POST /estimate: a thin wrapper over the engine's cost estimator.
 *
 * It validates the raw config with the shared zod schema, expands the run matrix
 * for the run count, and delegates the dollar math to {@link estimateCost}. All
 * heavy lifting lives in `src/`; this handler only marshals request/response and
 * turns the two failure modes into 400s:
 *  - schema-invalid config → `{ error: 'invalid config', issues }`
 *  - schema-valid but unpriced model (estimateCost throws) → `{ error }`
 */
export function registerEstimate(app: FastifyInstance): void {
  app.post('/estimate', async (request, reply) => {
    const { config: rawConfig, docTokens } = (request.body ?? {}) as EstimateBody

    const parsed = ExperimentConfigSchema.safeParse(rawConfig)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid config', issues: parsed.error.issues })
    }

    const runCount = expandMatrix(parsed.data).length

    try {
      const { worstCaseUsd, cachedUsd } = estimateCost(parsed.data, docTokens ?? {}, DEFAULT_PRICE_TABLE)
      return reply.code(200).send({ worstCaseUsd, cachedUsd, runCount })
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) })
    }
  })
}
