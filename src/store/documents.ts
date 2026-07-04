import { createHash } from 'node:crypto'
import type Database from 'better-sqlite3'
import { estimateTokens } from '../core/tokens.js'

/**
 * A document as stored in the content-addressed document store, with columns
 * mapped from the underlying snake_case schema to camelCase.
 */
export interface StoredDocument {
  contentHash: string
  content: string
  tokenCount: number
}

/**
 * sha256 hex digest of the raw content string. This is the content address:
 * identical content always yields the same hash, so it is safe as a primary
 * key for deduplication.
 */
function hashContent(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}

/**
 * Store `content` in the content-addressed document store and return its hash.
 *
 * Content-addressed: the row is keyed by the sha256 of the content, and the
 * insert uses `INSERT OR IGNORE`, so putting identical content a second time is
 * a no-op (the existing row, including its original `created_at`, is kept).
 *
 * `now` (epoch millis) is injectable for deterministic tests; it defaults to
 * `Date.now()`.
 */
export function putDocument(
  db: Database.Database,
  content: string,
  now: number = Date.now(),
): string {
  const contentHash = hashContent(content)
  db.prepare(
    'INSERT OR IGNORE INTO documents (content_hash, content, token_count, created_at) VALUES (?, ?, ?, ?)',
  ).run(contentHash, content, estimateTokens(content), now)
  return contentHash
}

/**
 * Fetch a stored document by its content hash, or `undefined` if none exists.
 * Snake_case columns are mapped to camelCase.
 */
export function getDocument(
  db: Database.Database,
  hash: string,
): StoredDocument | undefined {
  const row = db
    .prepare('SELECT content_hash, content, token_count FROM documents WHERE content_hash = ?')
    .get(hash) as { content_hash: string; content: string; token_count: number } | undefined
  if (row === undefined) return undefined
  return {
    contentHash: row.content_hash,
    content: row.content,
    tokenCount: row.token_count,
  }
}
