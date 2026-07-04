import fastify, { type FastifyInstance } from 'fastify'
import type { ProviderAdapter } from '../src/providers/types.js'
import { registerEstimate } from './routes/estimate.js'

/**
 * Options for {@link buildApp}. Everything the server needs to reach the engine
 * is injected here so tests stay hermetic:
 *
 * - `dbPath` — the SQLite path handed to the engine's `openDb`. Tests pass
 *   `':memory:'`; the real server passes a file path.
 * - `adapterFactory` — builds one {@link ProviderAdapter} per model. Tests pass a
 *   factory returning a MockAdapter so nothing hits the network or needs a key;
 *   the real server (in later tasks) defaults to a real OpenRouter adapter. It is
 *   unused by the current route set but is part of the stable app config so later
 *   run/estimate routes can read it without changing this signature.
 */
export interface BuildAppOptions {
  dbPath: string
  adapterFactory?: (model: string) => ProviderAdapter
}

/**
 * Build the (not-yet-listening) Fastify app. This server is a THIN wrapper over
 * the engine in `src/`: routes import and call engine functions, never
 * reimplement them. The returned instance is fully configured but not listening;
 * the caller decides whether to `inject` (tests) or `listen` (real server).
 *
 * The resolved options are decorated onto the instance as `app.probebench` so
 * later routes can read `dbPath` / `adapterFactory` off the app they are
 * registered on.
 */
export function buildApp(opts: BuildAppOptions): FastifyInstance {
  const app = fastify()

  // Expose the injected config to routes registered later.
  app.decorate('probebench', {
    dbPath: opts.dbPath,
    adapterFactory: opts.adapterFactory,
  })

  app.get('/health', async () => ({ ok: true }))

  registerEstimate(app)

  return app
}

// Make `app.probebench` visible to TypeScript on any FastifyInstance.
declare module 'fastify' {
  interface FastifyInstance {
    probebench: {
      dbPath: string
      adapterFactory?: (model: string) => ProviderAdapter
    }
  }
}
