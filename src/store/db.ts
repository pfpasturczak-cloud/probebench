import Database from 'better-sqlite3'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The single canonical default path for the live, file-backed engine database.
 *
 * BOTH entry points default to this exact path so a `freeze`/`run` via the CLI
 * and the UI server read/write the SAME file — previously the CLI defaulted to
 * `./probebench.db` while the server read `./data/probebench.db`, so live CLI
 * results never showed up in the UI. `data/` is the canonical home (it already
 * holds the real data and is `.gitignore`d). The CLI `--db` flag still overrides
 * this per-invocation. The parent dir (`data/`) is not created here — callers
 * that open a fresh file-backed db must `mkdirSync` it first (better-sqlite3
 * does not create missing parent directories); see `ensureDbParentDir`.
 */
export const DEFAULT_DB_PATH = 'data/probebench.db'

/**
 * Ensure the parent directory of a file-backed db path exists, since
 * better-sqlite3 will NOT create missing parent directories and would otherwise
 * throw `SQLITE_CANTOPEN` on a fresh clone (e.g. opening `data/probebench.db`
 * before `data/` exists). A no-op for `:memory:` and for paths with no parent
 * segment (e.g. a bare filename in cwd). Safe to call repeatedly.
 */
export function ensureDbParentDir(path: string): void {
  if (path === ':memory:') return
  const dir = dirname(path)
  if (dir === '.' || dir === '') return
  mkdirSync(dir, { recursive: true })
}

/**
 * Path to the schema DDL, resolved relative to this module's location so it
 * works both when running the TypeScript source (tsx/vitest) and the compiled
 * output. NOTE: `tsc` does not copy `.sql` files, so a build step must place
 * `schema.sql` next to the compiled `db.js` for the compiled path to work.
 */
const SCHEMA_PATH = fileURLToPath(new URL('./schema.sql', import.meta.url))

/**
 * Open (or create) the ProbeBench SQLite database at `path`, apply pragmas,
 * and ensure the schema exists. Idempotent: the schema uses `IF NOT EXISTS`,
 * so calling this against an already-initialized database is a no-op.
 *
 * Pass ':memory:' for an ephemeral in-memory database (used by tests).
 */
export function openDb(path: string): Database.Database {
  const db = new Database(path)
  // WAL improves concurrent read/write on file-backed databases; it is a no-op
  // (and harmless) for ':memory:' databases.
  db.pragma('journal_mode = WAL')
  // Enforce declared foreign-key constraints (off by default in SQLite).
  db.pragma('foreign_keys = ON')

  const schemaSql = readFileSync(SCHEMA_PATH, 'utf8')
  db.exec(schemaSql)

  return db
}
