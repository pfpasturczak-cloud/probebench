import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb } from '../store/db.js'
import { getDocument } from '../store/documents.js'
import { resolveAttachments } from './index.js'

describe('resolveAttachments', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'probebench-attach-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  /** A raw config with @attach refs in conditions AND leakage metric args. */
  function rawConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      name: 'attach-demo',
      description: 'x',
      models: [{ id: 'anthropic/claude-opus-4.8' }],
      conditions: [
        { label: 'A', documents: [], systemPrompt: null, prefix: null, suffix: null },
        { label: 'B', documents: ['@attach:book'], systemPrompt: null, prefix: null, suffix: null },
        { label: 'C', documents: ['@attach:control'], systemPrompt: null, prefix: null, suffix: null },
      ],
      tasks: [{ id: 't1', category: 'c', prompt: 'p', position: 0 }],
      regens: 1,
      params: { temperature: 1, maxTokens: 50 },
      spendCeilingUsd: 10,
      validators: [],
      metrics: [
        {
          module: 'leakage',
          args: { targetDoc: '@attach:book', referenceDoc: '@attach:control', topN: 50 },
        },
      ],
      documentFiles: {
        book: 'book.md',
        control: 'control.txt',
      },
      ...overrides,
    }
  }

  function writeDoc(name: string, content: string): void {
    writeFileSync(join(dir, name), content, 'utf8')
  }

  it('replaces @attach refs in conditions AND leakage metric args with real hashes', () => {
    writeDoc('book.md', 'BOOK CONTENT here')
    writeDoc('control.txt', 'CONTROL CONTENT here')
    const db = openDb(':memory:')
    try {
      const raw = rawConfig()
      const resolved = resolveAttachments(db, raw, { baseDir: dir }) as {
        conditions: { documents: string[] }[]
        metrics: { args?: Record<string, unknown> }[]
        documentFiles?: unknown
      }

      const bookHash = resolved.conditions[1].documents[0]
      const controlHash = resolved.conditions[2].documents[0]

      // No @attach: strings survive.
      expect(bookHash).not.toContain('@attach')
      expect(controlHash).not.toContain('@attach')
      expect(bookHash).toMatch(/^[0-9a-f]{64}$/)
      expect(controlHash).toMatch(/^[0-9a-f]{64}$/)

      // Metric args resolved to the SAME hashes (content-addressed).
      const leakage = resolved.metrics[0].args!
      expect(leakage.targetDoc).toBe(bookHash)
      expect(leakage.referenceDoc).toBe(controlHash)

      // Referenced docs are now in the documents table.
      expect(getDocument(db, bookHash)?.content).toBe('BOOK CONTENT here')
      expect(getDocument(db, controlHash)?.content).toBe('CONTROL CONTENT here')

      // documentFiles dropped from the resolved config.
      expect(resolved.documentFiles).toBeUndefined()
    } finally {
      db.close()
    }
  })

  it('resolves duplicate refs to the same key to the same hash', () => {
    writeDoc('book.md', 'SHARED BOOK')
    writeDoc('control.txt', 'ignored')
    const db = openDb(':memory:')
    try {
      const raw = rawConfig({
        conditions: [
          { label: 'A', documents: ['@attach:book'], systemPrompt: null, prefix: null, suffix: null },
          { label: 'B', documents: ['@attach:book'], systemPrompt: null, prefix: null, suffix: null },
        ],
        metrics: [],
      })
      const resolved = resolveAttachments(db, raw, { baseDir: dir }) as {
        conditions: { documents: string[] }[]
      }
      expect(resolved.conditions[0].documents[0]).toBe(resolved.conditions[1].documents[0])
    } finally {
      db.close()
    }
  })

  it('does not mutate the input raw config', () => {
    writeDoc('book.md', 'BOOK')
    writeDoc('control.txt', 'CONTROL')
    const db = openDb(':memory:')
    try {
      const raw = rawConfig()
      resolveAttachments(db, raw, { baseDir: dir })
      const conditions = raw.conditions as { documents: string[] }[]
      expect(conditions[1].documents[0]).toBe('@attach:book')
      expect(raw.documentFiles).toBeDefined()
    } finally {
      db.close()
    }
  })

  it('throws a clear error naming a missing key', () => {
    const db = openDb(':memory:')
    try {
      const raw = rawConfig({
        conditions: [
          { label: 'A', documents: ['@attach:missing'], systemPrompt: null, prefix: null, suffix: null },
        ],
        metrics: [],
        documentFiles: {},
      })
      expect(() => resolveAttachments(db, raw, { baseDir: dir })).toThrow(/missing/)
    } finally {
      db.close()
    }
  })
})
