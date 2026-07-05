import { describe, it, expect } from 'vitest'
import { mkdtempSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DEFAULT_DB_PATH, ensureDbParentDir } from '../store/db.js'
import { buildProgram } from './index.js'

/**
 * Guards the CLI ↔ UI-server database-path UNIFICATION. Regression target: the
 * CLI once defaulted to `./probebench.db` while the server read
 * `./data/probebench.db`, so live CLI results never appeared in the UI. Both
 * MUST default to the single canonical `DEFAULT_DB_PATH`.
 */
describe('default db path is unified across CLI and server', () => {
  it('DEFAULT_DB_PATH is the canonical data/ path', () => {
    expect(DEFAULT_DB_PATH).toBe('data/probebench.db')
  })

  it('every CLI command that opens a db defaults --db to DEFAULT_DB_PATH', () => {
    const program = buildProgram()
    const dbCommands = ['freeze', 'run', 'export', 'status']
    for (const name of dbCommands) {
      const cmd = program.commands.find((c) => c.name() === name)
      expect(cmd, `command ${name} exists`).toBeDefined()
      const dbOption = cmd!.options.find((o) => o.long === '--db')
      expect(dbOption, `command ${name} has --db`).toBeDefined()
      // The default value commander will inject when --db is omitted.
      expect(dbOption!.defaultValue).toBe(DEFAULT_DB_PATH)
    }
  })

  it('server default DB_PATH literal references the same canonical constant', () => {
    // server/index.ts is outside src/, so assert by source: it must import and
    // assign DEFAULT_DB_PATH rather than hardcode a divergent literal.
    const serverIndex = fileURLToPath(new URL('../../server/index.ts', import.meta.url))
    const src = readFileSync(serverIndex, 'utf8')
    expect(src).toContain("import { DEFAULT_DB_PATH")
    expect(src).toMatch(/const DB_PATH = DEFAULT_DB_PATH/)
    // And it must NOT reintroduce a hardcoded divergent path.
    expect(src).not.toMatch(/const DB_PATH = ['"]/)
  })
})

describe('ensureDbParentDir', () => {
  it('creates a missing parent directory for a file-backed db path', () => {
    const base = mkdtempSync(join(tmpdir(), 'probebench-dbdir-'))
    try {
      const dbPath = join(base, 'nested', 'sub', 'probebench.db')
      expect(existsSync(join(base, 'nested'))).toBe(false)
      ensureDbParentDir(dbPath)
      expect(existsSync(join(base, 'nested', 'sub'))).toBe(true)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('is a no-op for :memory: and bare filenames', () => {
    expect(() => ensureDbParentDir(':memory:')).not.toThrow()
    expect(() => ensureDbParentDir('probebench.db')).not.toThrow()
  })
})
