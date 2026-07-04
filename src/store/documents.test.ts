import { describe, it, expect } from 'vitest'
import { openDb } from './db.js'
import { putDocument, getDocument } from './documents.js'

describe('document store', () => {
  it('stores and round-trips a document', () => {
    const db = openDb(':memory:')
    const h = putDocument(db, 'hello world')
    expect(h).toMatch(/^[0-9a-f]{64}$/)
    const doc = getDocument(db, h)
    expect(doc?.content).toBe('hello world')
    expect(doc?.tokenCount).toBeGreaterThan(0)
    db.close()
  })
  it('is content-addressed — identical content stored once', () => {
    const db = openDb(':memory:')
    const h1 = putDocument(db, 'same')
    const h2 = putDocument(db, 'same')
    expect(h1).toBe(h2)
    const count = (db.prepare('SELECT count(*) c FROM documents').get() as { c: number }).c
    expect(count).toBe(1)
    db.close()
  })
  it('returns undefined for a missing hash', () => {
    const db = openDb(':memory:')
    expect(getDocument(db, 'deadbeef')).toBeUndefined()
    db.close()
  })
})
