import fastify, { type FastifyInstance } from 'fastify'
import type { ProviderAdapter } from '../src/providers/types.js'
import { openDb } from '../src/store/db.js'
import { registerEstimate } from './routes/estimate.js'
import { registerDocuments } from './routes/documents.js'
import { registerFreeze } from './routes/freeze.js'
import { registerRun, type RunRegistryEntry } from './routes/run.js'
import { registerResults } from './routes/results.js'
import { registerTemplates } from './routes/templates.js'
import { registerExport } from './routes/export.js'
import { registerExports } from './routes/exports.js'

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
  /**
   * Directory holding authored probe templates (`*.json`). Injected so tests
   * write to a temp dir instead of the real `templates/`. Defaults to
   * `'templates'` (relative to cwd) for the real server.
   */
  templatesDir?: string
  /**
   * Base directory under which `POST /export/:id` writes each experiment's
   * artifact bundle (into a per-experiment slug subdir). Injected so tests
   * write to a temp dir instead of the real `out/`. Defaults to `'out'`
   * (relative to cwd) for the real server.
   */
  outBaseDir?: string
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

  // Open the SQLite connection ONCE per app and reuse it across every request.
  // This is required for correctness with `:memory:` databases, which are
  // per-connection: a fresh `openDb(':memory:')` inside a handler would see an
  // empty, independent database. Sharing one connection lets an uploaded
  // document persist for a later request in the same app instance (and lets
  // tests inspect the same data the handler wrote).
  const db = openDb(opts.dbPath)

  // Expose the injected config + shared db handle to routes registered later.
  // `runs` is a per-app in-memory registry tracking which experiments have an
  // in-flight (non-blocking) run, so POST /run can reject a double-start while
  // GET /status reports the live running flag. It is intentionally NOT
  // persisted: a fresh process starts with no runs in flight.
  app.decorate('probebench', {
    dbPath: opts.dbPath,
    adapterFactory: opts.adapterFactory,
    templatesDir: opts.templatesDir ?? 'templates',
    outBaseDir: opts.outBaseDir ?? 'out',
    db,
    runs: new Map<string, RunRegistryEntry>(),
  })

  // Close the shared connection when the app closes, so `app.close()` (used by
  // tests in a `finally`) fully tears down and does not leak handles.
  app.addHook('onClose', async () => {
    db.close()
  })

  app.get('/health', async () => ({ ok: true }))

  registerEstimate(app)
  registerDocuments(app)
  registerFreeze(app)
  registerRun(app)
  registerResults(app)
  registerTemplates(app)
  registerExport(app)
  registerExports(app)

  return app
}

// Make `app.probebench` visible to TypeScript on any FastifyInstance.
declare module 'fastify' {
  interface FastifyInstance {
    probebench: {
      dbPath: string
      adapterFactory?: (model: string) => ProviderAdapter
      templatesDir: string
      outBaseDir: string
      db: import('better-sqlite3').Database
      runs: Map<string, RunRegistryEntry>
    }
  }
}
