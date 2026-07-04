import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MockAdapter } from '../providers/mock.js'
import type { ProviderAdapter } from '../providers/types.js'
import {
  cmdEstimate,
  cmdFreeze,
  cmdRun,
  cmdExport,
  cmdStatus,
} from './index.js'

/** A minimal valid template (no documents, so freeze needs no attached content). */
function tinyTemplate(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'demo',
    description: 'x',
    models: [{ id: 'anthropic/claude-opus-4.8' }],
    conditions: [
      { label: 'A', documents: [], systemPrompt: 'sys-A', prefix: null, suffix: null },
      { label: 'B', documents: [], systemPrompt: 'sys-B', prefix: null, suffix: null },
    ],
    tasks: [
      { id: 't1', category: 'c', prompt: 'p-1', position: 0 },
      { id: 't2', category: 'c', prompt: 'p-2', position: 1 },
    ],
    regens: 1,
    params: { temperature: 1, maxTokens: 50 },
    spendCeilingUsd: 1000,
    validators: [],
    metrics: [],
    ...overrides,
  }
}

describe('cli handlers', () => {
  let dir: string
  let logs: string[]
  const log = (s: string) => logs.push(s)

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'probebench-cli-'))
    logs = []
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  function writeTemplate(obj: unknown): string {
    const p = join(dir, 'template.json')
    writeFileSync(p, JSON.stringify(obj), 'utf8')
    return p
  }

  const dbPath = () => join(dir, 'probe.db')

  describe('cmdEstimate', () => {
    it('returns worst-case and cached USD figures and logs dollar amounts', async () => {
      const templatePath = writeTemplate(tinyTemplate())

      const result = await cmdEstimate({ templatePath }, { log })

      expect(result.worstCaseUsd).toBeGreaterThan(0)
      expect(result.cachedUsd).toBeGreaterThan(0)
      // cached <= worst case (no docs here so they are equal, but never greater)
      expect(result.cachedUsd).toBeLessThanOrEqual(result.worstCaseUsd)
      expect(logs.join('\n')).toMatch(/\$/)
    })

    it('uses a docTokens map from the template when present', async () => {
      const withoutDocs = writeTemplate(tinyTemplate())
      const baseline = await cmdEstimate({ templatePath: withoutDocs }, { log })

      const templatePath = writeTemplate(
        tinyTemplate({
          conditions: [
            { label: 'A', documents: ['deadbeef'], systemPrompt: 'sys-A', prefix: null, suffix: null },
            { label: 'B', documents: [], systemPrompt: 'sys-B', prefix: null, suffix: null },
          ],
          docTokens: { deadbeef: 100000 },
        }),
      )
      const withDocs = await cmdEstimate({ templatePath }, { log })

      // The 100k-token doc makes worst case strictly more expensive, and caching
      // makes cached strictly cheaper than worst case.
      expect(withDocs.worstCaseUsd).toBeGreaterThan(baseline.worstCaseUsd)
      expect(withDocs.cachedUsd).toBeLessThan(withDocs.worstCaseUsd)
    })

    it('prices @attach documentFiles at their REAL token size (C1 regression)', async () => {
      const baseline = await cmdEstimate({ templatePath: writeTemplate(tinyTemplate()) }, { log })

      // A real ~40k-char doc (~10k tokens at chars/4) written to disk and attached
      // via an @attach placeholder + documentFiles — the path estimate must resolve
      // instead of treating the ref as 0 tokens.
      const docPath = join(dir, 'big-doc.txt')
      writeFileSync(docPath, 'lorem ipsum '.repeat(4000)) // ~48k chars → ~12k tokens
      const templatePath = writeTemplate(
        tinyTemplate({
          conditions: [
            { label: 'A', documents: ['@attach:doc'], systemPrompt: null, prefix: null, suffix: null },
            { label: 'B', documents: [], systemPrompt: null, prefix: null, suffix: null },
          ],
          documentFiles: { doc: docPath },
        }),
      )

      const withDoc = await cmdEstimate({ templatePath }, { log })
      // If the doc were counted as 0 (the C1 bug), this would equal the baseline.
      expect(withDoc.worstCaseUsd).toBeGreaterThan(baseline.worstCaseUsd * 2)
      expect(withDoc.cachedUsd).toBeLessThan(withDoc.worstCaseUsd)
    })
  })

  describe('cmdFreeze', () => {
    it('freezes a valid template and returns experimentId + runCount', async () => {
      const templatePath = writeTemplate(tinyTemplate())

      const result = await cmdFreeze({ templatePath, db: dbPath(), id: 'exp1' }, { log })

      expect(result.experimentId).toBe('exp1')
      // 1 model * 2 conditions * 2 tasks * 1 regen = 4 runs
      expect(result.runCount).toBe(4)
      expect(typeof result.configHash).toBe('string')
      expect(logs.join('\n')).toContain('exp1')
    })

    it('surfaces a blocking validator and does not create the experiment', async () => {
      const templatePath = writeTemplate(
        tinyTemplate({
          validators: [
            { rule: 'length-match', args: { conditionA: 'A', conditionB: 'B', tolerance: 0.05 } },
          ],
        }),
      )

      await expect(
        cmdFreeze({ templatePath, db: dbPath(), id: 'blocked' }, { log }),
      ).rejects.toThrow()

      // No experiment row should have been written; a subsequent status finds nothing.
      const status = await cmdStatus({ experimentId: 'blocked', db: dbPath() }, { log })
      expect(status.counts).toEqual({})
    })

    it('--pilot reduces the matrix using the template pilot preset', async () => {
      const templatePath = writeTemplate(
        tinyTemplate({
          models: [
            { id: 'anthropic/claude-opus-4.8' },
            { id: 'openai/gpt-5.5-20260423' },
          ],
          regens: 3,
          pilot: { models: ['anthropic/claude-opus-4.8'], regens: 1 },
        }),
      )

      // Separate dbs: tasks.id is globally unique per db, so a full and a pilot
      // freeze of the same template cannot share one db.
      const full = await cmdFreeze({ templatePath, db: join(dir, 'full.db'), id: 'full' }, { log })
      // 2 models * 2 conditions * 2 tasks * 3 regens = 24
      expect(full.runCount).toBe(24)

      const pilot = await cmdFreeze(
        { templatePath, db: join(dir, 'pilot.db'), id: 'pilot', pilot: true },
        { log },
      )
      // 1 model * 2 conditions * 2 tasks * 1 regen = 4
      expect(pilot.runCount).toBe(4)
      expect(logs.join('\n').toLowerCase()).toContain('pilot')
    })
  })

  describe('cmdRun', () => {
    it('runs all pending runs to ok via an injected adapter factory', async () => {
      const templatePath = writeTemplate(tinyTemplate())
      await cmdFreeze({ templatePath, db: dbPath(), id: 'exp1' }, { log })

      const adapterFactory = (_model: string): ProviderAdapter => new MockAdapter()

      const result = await cmdRun(
        { experimentId: 'exp1', db: dbPath() },
        { log, adapterFactory },
      )

      expect(result.ok).toBe(4)
      expect(result.failed).toBe(0)
      expect(result.skippedCeiling).toBe(0)
      expect(logs.join('\n')).toMatch(/ok/i)
    })
  })

  describe('cmdStatus', () => {
    it('prints status counts and spend after a run', async () => {
      const templatePath = writeTemplate(tinyTemplate())
      await cmdFreeze({ templatePath, db: dbPath(), id: 'exp1' }, { log })
      const adapterFactory = (_model: string): ProviderAdapter => new MockAdapter()
      await cmdRun({ experimentId: 'exp1', db: dbPath() }, { log, adapterFactory })

      const status = await cmdStatus({ experimentId: 'exp1', db: dbPath() }, { log })

      expect(status.counts.ok).toBe(4)
      expect(status.spendUsd).toBeGreaterThan(0)
      expect(logs.join('\n')).toMatch(/\$/)
    })
  })

  describe('cmdExport', () => {
    it('writes artifacts including key.json at the outDir root', async () => {
      const templatePath = writeTemplate(tinyTemplate({ judgingQuestion: 'Which is better?' }))
      await cmdFreeze({ templatePath, db: dbPath(), id: 'exp1' }, { log })
      const adapterFactory = (_model: string): ProviderAdapter => new MockAdapter()
      await cmdRun({ experimentId: 'exp1', db: dbPath() }, { log, adapterFactory })

      const outDir = join(dir, 'out')
      const result = await cmdExport(
        { experimentId: 'exp1', outDir, db: dbPath() },
        { log, now: () => 12345 },
      )

      expect(result.outDir).toBe(outDir)
      expect(existsSync(join(outDir, 'key.json'))).toBe(true)
      expect(existsSync(join(outDir, 'dataset.jsonl'))).toBe(true)
      expect(existsSync(join(outDir, 'manifest.json'))).toBe(true)
      expect(logs.join('\n')).toContain(outDir)
    })
  })
})
