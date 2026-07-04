import type { FastifyInstance } from 'fastify'
import { runExperiment } from '../../src/runner/scheduler.js'
import { currentSpendUsd } from '../../src/runner/spend.js'
import { countRunsByStatus } from '../../src/store/runs.js'
import { getExperiment } from '../../src/store/experiments.js'
import { DEFAULT_PRICE_TABLE } from '../../src/core/pricing.js'
import { OpenRouterAdapter } from '../../src/providers/openrouter.js'
import type { ProviderAdapter } from '../../src/providers/types.js'

/** Params for the two id-keyed routes. */
interface IdParams {
  id: string
}

/**
 * One experiment's slot in the per-app run registry. `running` is the
 * double-start guard + the value GET /status reports; `lastError` records the
 * last aggregate dispatch rejection (per-run failures live on the run rows).
 */
export interface RunRegistryEntry {
  running: boolean
  lastError?: string
}

/**
 * Register POST /run/:id and GET /status/:id.
 *
 * The run is DISPATCHED but NOT awaited: `runExperiment` proceeds server-side
 * while the browser polls /status. Two invariants make that safe:
 *
 *  - Double-start guard: a per-app in-memory registry (`app.probebench.runs`)
 *    tracks whether an experiment is running. A POST while running replies
 *    `{ started:false, alreadyRunning:true }` and dispatches nothing, so two
 *    overlapping runs can never race on the same rows.
 *  - No unhandled rejection: the fire-and-forget promise carries both a
 *    `.finally` (clears the running flag no matter what) and a `.catch` (records
 *    the error on the registry entry and swallows it). The run rows themselves
 *    already capture per-run failures, so swallowing the aggregate rejection here
 *    only prevents a stray rejection from crashing the process.
 */
export function registerRun(app: FastifyInstance): void {
  app.post<{ Params: IdParams }>('/run/:id', async (request, reply) => {
    const { id } = request.params
    const db = app.probebench.db
    const registry = app.probebench.runs

    // Already running? Short-circuit before building adapters or dispatching.
    const existing = registry.get(id)
    if (existing?.running) {
      return reply.code(200).send({ started: false, alreadyRunning: true })
    }

    // Distinct models with outstanding (pending/failed) work — the exact set the
    // scheduler will select. Build one adapter per model so runExperiment never
    // throws for a missing adapter.
    const rows = db
      .prepare(
        `SELECT DISTINCT model FROM runs
          WHERE experiment_id = ? AND status IN ('pending', 'failed')`,
      )
      .all(id) as { model: string }[]

    const factory =
      app.probebench.adapterFactory ??
      ((model: string): ProviderAdapter => {
        const apiKey = process.env.OPENROUTER_API_KEY
        if (!apiKey) {
          // Fail with a clear, actionable message instead of sending an empty
          // key and getting an opaque auth error back from OpenRouter mid-run.
          throw new Error('OPENROUTER_API_KEY is not set — add it to .env before running.')
        }
        return new OpenRouterAdapter({ apiKey, model })
      })

    const adapters = new Map<string, ProviderAdapter>()
    try {
      for (const { model } of rows) adapters.set(model, factory(model))
    } catch (err) {
      // e.g. the API key isn't configured — surface it as a clear 400 the UI can
      // show, rather than a 500 or an opaque failure once the run is underway.
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) })
    }

    // Mark running BEFORE dispatch so a second POST arriving before the await
    // sees the flag. Store the entry we mutate in the callbacks below.
    const entry: RunRegistryEntry = { running: true, lastError: undefined }
    registry.set(id, entry)

    // Fire-and-forget: do NOT await. `.finally` always clears the flag; `.catch`
    // contains any aggregate rejection so it can't become an unhandled rejection
    // (per-run failures are already recorded on the run rows).
    void runExperiment(db, id, { adapters })
      .catch((err: unknown) => {
        entry.lastError = err instanceof Error ? err.message : String(err)
        app.log.error({ err, experimentId: id }, 'runExperiment failed')
      })
      .finally(() => {
        entry.running = false
      })

    return reply.code(200).send({ started: true })
  })

  app.get<{ Params: IdParams }>('/status/:id', async (request, reply) => {
    const { id } = request.params
    const db = app.probebench.db

    const experiment = getExperiment(db, id)
    const ceiling = Number(experiment?.spend_ceiling_usd ?? 0)

    return reply.code(200).send({
      counts: countRunsByStatus(db, id),
      spendUsd: currentSpendUsd(db, id, DEFAULT_PRICE_TABLE),
      ceiling,
      running: app.probebench.runs.get(id)?.running ?? false,
    })
  })
}
