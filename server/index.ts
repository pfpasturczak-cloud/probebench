import 'dotenv/config'
import { buildApp } from './app.js'
import { DEFAULT_DB_PATH, ensureDbParentDir } from '../src/store/db.js'

/** Localhost bind: the UI is a local tool; never expose it on 0.0.0.0. */
const HOST = '127.0.0.1'
const PORT = 8787
/**
 * Real (file-backed) engine database for the running server. Shares the ONE
 * canonical default with the CLI (`src/store/db.ts` → DEFAULT_DB_PATH) so a
 * `freeze`/`run` via the CLI and this UI server read/write the SAME file.
 */
const DB_PATH = DEFAULT_DB_PATH

/**
 * Start the server on localhost. Kept behind the main-module guard below so
 * importing this file (or `app.ts`) in tests never opens a socket.
 */
async function main(): Promise<void> {
  // better-sqlite3 won't create the parent directory, so ensure it exists before
  // opening the file-backed db — otherwise a fresh clone crashes on first run.
  ensureDbParentDir(DB_PATH)
  const app = buildApp({ dbPath: DB_PATH })
  const address = await app.listen({ host: HOST, port: PORT })
  app.log.info(`ProbeBench UI server listening at ${address}`)
}

// Only listen when executed as the entry point, mirroring src/cli/index.ts, so
// importing app.ts in tests does not start a server.
const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === new URL(`file://${process.argv[1]}`).href
if (isMain) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
