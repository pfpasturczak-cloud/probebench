import 'dotenv/config'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { buildApp } from './app.js'

/** Localhost bind: the UI is a local tool; never expose it on 0.0.0.0. */
const HOST = '127.0.0.1'
const PORT = 8787
/** Real (file-backed) engine database for the running server. */
const DB_PATH = 'data/probebench.db'

/**
 * Start the server on localhost. Kept behind the main-module guard below so
 * importing this file (or `app.ts`) in tests never opens a socket.
 */
async function main(): Promise<void> {
  // better-sqlite3 won't create the parent directory, so ensure it exists before
  // opening the file-backed db — otherwise a fresh clone crashes on first run.
  mkdirSync(dirname(DB_PATH), { recursive: true })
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
