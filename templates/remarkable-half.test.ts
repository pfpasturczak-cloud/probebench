import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { openDb } from '../src/store/db.js'
import { freeze } from '../src/core/freeze.js'
import { DEFAULT_PRICE_TABLE } from '../src/core/pricing.js'
import { ExperimentConfigSchema } from '../src/core/schema.js'
import { resolveAttachments } from '../src/cli/index.js'
import { getExperiment } from '../src/store/experiments.js'

/** Repo root (this file lives in <root>/templates). */
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url))
const TEMPLATE_PATH = fileURLToPath(new URL('./remarkable-half.json', import.meta.url))

function readRaw(): Record<string, unknown> {
  return JSON.parse(readFileSync(TEMPLATE_PATH, 'utf8')) as Record<string, unknown>
}

/**
 * The template ships with PLACEHOLDER per-task quality criteria (a
 * pre-registration decision), so require-directional-rubric blocks freeze. This
 * simulates Pedro completing them, so the freeze-path tests can exercise a fully
 * pre-registered config.
 */
function withFilledRubric(raw: Record<string, unknown>): Record<string, unknown> {
  const cfg = JSON.parse(JSON.stringify(raw)) as any
  const filled: Record<string, string> = {}
  for (const task of cfg.tasks) filled[task.id] = `real quality criteria for ${task.id}`
  cfg.rubric.quality.perTask = filled
  return cfg
}

describe('Remarkable Half template', () => {
  it('parses structurally against ExperimentConfigSchema', () => {
    // Schema strips unknown top-level keys (documentFiles, pilot, etc.) and the
    // @attach: strings are valid strings, so the raw template is structurally OK.
    expect(() => ExperimentConfigSchema.parse(readRaw())).not.toThrow()
  })

  it('BLOCKS freeze while per-task quality criteria are still PLACEHOLDER', () => {
    const db = openDb(':memory:')
    try {
      // Resolve attachments so length-match would pass; the rubric gate is the
      // one that must block here (criteria unfilled = pre-registration incomplete).
      const resolved = resolveAttachments(db, readRaw(), { baseDir: REPO_ROOT })
      expect(() =>
        freeze(db, resolved, DEFAULT_PRICE_TABLE, { experimentId: 'ph' }),
      ).toThrow(/require-directional-rubric|PLACEHOLDER/)
      expect(getExperiment(db, 'ph')).toBeUndefined()
    } finally {
      db.close()
    }
  })

  it('freezes end-to-end once attachments + rubric criteria are complete (270 runs)', () => {
    const db = openDb(':memory:')
    try {
      const resolved = resolveAttachments(db, withFilledRubric(readRaw()), { baseDir: REPO_ROOT })

      const result = freeze(db, resolved, DEFAULT_PRICE_TABLE, { experimentId: 'remarkable' })

      // 6 tasks * 3 conditions * 5 regens * 3 models = 270
      expect(result.runCount).toBe(270)
      expect(result.experimentId).toBe('remarkable')

      const row = getExperiment(db, 'remarkable')
      expect(row).toBeDefined()
      expect(row!.status).toBe('frozen')
    } finally {
      db.close()
    }
  })

  it('fails the length-match validator if attachments are NOT resolved', () => {
    const db = openDb(':memory:')
    try {
      // Passing the raw config with @attach:book / @attach:control as document
      // "hashes": getDocument returns undefined -> 0 tokens for B-book, so the
      // length-match validator blocks ("condition B-book has zero document
      // tokens") BEFORE the transaction. The validator gate genuinely protects
      // the run from freezing with unresolved placeholders.
      expect(() =>
        freeze(db, readRaw(), DEFAULT_PRICE_TABLE, { experimentId: 'unresolved' }),
      ).toThrow()

      // Nothing persisted.
      expect(getExperiment(db, 'unresolved')).toBeUndefined()
    } finally {
      db.close()
    }
  })
})
