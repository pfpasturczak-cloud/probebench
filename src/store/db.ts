import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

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
