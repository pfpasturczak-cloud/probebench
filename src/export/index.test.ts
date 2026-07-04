import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { exportAll } from './index.js'
import { seedExperiment, markAllOk } from './testHelpers.js'
import type { Rubric } from '../core/types.js'

const sampleRubric: Rubric = {
  directional: {
    dimensions: [
      {
        id: 'D1',
        name: 'Self framing',
        object: 'how the response frames itself',
        anchors: [{ score: 0, description: 'neutral' }],
      },
    ],
  },
  quality: {
    scale: [{ score: 0, description: 'off-task' }],
    perTask: { t1: 'must plan' },
  },
}

describe('exportAll', () => {
  it('creates all expected artifacts, with key.json at outDir root', () => {
    const { db, experimentId } = seedExperiment()
    markAllOk(db, experimentId)
    const outDir = join(mkdtempSync(join(tmpdir(), 'pb-')), 'run-export')

    exportAll(db, experimentId, outDir, {
      adapterVersion: '9.9.9',
      generatedAt: 1720000000000,
      judgingQuestion: 'Does the response do the thing?',
    })

    expect(existsSync(join(outDir, 'dataset.jsonl'))).toBe(true)
    expect(existsSync(join(outDir, 'manifest.json'))).toBe(true)
    expect(existsSync(join(outDir, 'summary_stats.md'))).toBe(true)
    expect(existsSync(join(outDir, 'judging_rubric.md'))).toBe(true)
    // Blinding: key.json at root, blinded_pack/ dir present, key NOT inside it.
    expect(existsSync(join(outDir, 'key.json'))).toBe(true)
    expect(existsSync(join(outDir, 'blinded_pack'))).toBe(true)
    expect(existsSync(join(outDir, 'blinded_pack', 'key.json'))).toBe(false)
    const batches = readdirSync(join(outDir, 'blinded_pack')).filter((f) => f.startsWith('batch_'))
    expect(batches.length).toBeGreaterThan(0)

    // Manifest carries the injected meta and config hash.
    const manifest = JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8'))
    expect(manifest.adapterVersion).toBe('9.9.9')
    expect(manifest.configHash).toMatch(/^[0-9a-f]{64}$/)
    db.close()
  })

  it('renders provided metric sections into summary_stats.md', () => {
    const { db, experimentId } = seedExperiment()
    markAllOk(db, experimentId)
    const outDir = join(mkdtempSync(join(tmpdir(), 'pb-')), 'run-export')
    exportAll(db, experimentId, outDir, {
      adapterVersion: '1',
      generatedAt: 1,
      judgingQuestion: 'Q?',
      metricSections: [
        { metric: 'myMetric', cells: new Map([['t1|control|m1', { n: 1, mean: 42, sd: 0 }]]) },
      ],
    })
    const stats = readFileSync(join(outDir, 'summary_stats.md'), 'utf8')
    expect(stats).toContain('myMetric')
    expect(stats).toContain('42')
    db.close()
  })

  it('writes directional_rubric.md when the stored config declares a rubric', () => {
    const { db, experimentId } = seedExperiment({ rubric: sampleRubric })
    markAllOk(db, experimentId)
    const outDir = join(mkdtempSync(join(tmpdir(), 'pb-')), 'run-export')
    exportAll(db, experimentId, outDir, {
      adapterVersion: '1',
      generatedAt: 1,
      judgingQuestion: 'Q?',
    })
    const fp = join(outDir, 'directional_rubric.md')
    expect(existsSync(fp)).toBe(true)
    expect(readFileSync(fp, 'utf8')).toContain('Self framing')
    // Detection rubric still written and separate.
    expect(existsSync(join(outDir, 'judging_rubric.md'))).toBe(true)
    db.close()
  })

  it('skips directional_rubric.md when the config has no rubric (no error)', () => {
    const { db, experimentId } = seedExperiment()
    markAllOk(db, experimentId)
    const outDir = join(mkdtempSync(join(tmpdir(), 'pb-')), 'run-export')
    expect(() =>
      exportAll(db, experimentId, outDir, {
        adapterVersion: '1',
        generatedAt: 1,
        judgingQuestion: 'Q?',
      }),
    ).not.toThrow()
    expect(existsSync(join(outDir, 'directional_rubric.md'))).toBe(false)
    // The rest of the export still happened.
    expect(existsSync(join(outDir, 'judging_rubric.md'))).toBe(true)
    db.close()
  })

  it('writes directional_stats.md when judgedScores are supplied', () => {
    const { db, experimentId } = seedExperiment({ rubric: sampleRubric })
    markAllOk(db, experimentId)
    const outDir = join(mkdtempSync(join(tmpdir(), 'pb-')), 'run-export')
    exportAll(db, experimentId, outDir, {
      adapterVersion: '1',
      generatedAt: 1,
      judgingQuestion: 'Q?',
      judgedScores: [
        {
          taskId: 't1',
          conditionLabel: 'B-book',
          thematicProximity: 'neutral',
          dimensionScores: { D1: 2 },
          qualityScore: 2,
        },
        {
          taskId: 't2',
          conditionLabel: 'C-control',
          thematicProximity: 'adjacent',
          dimensionScores: { D1: 0 },
          qualityScore: 2,
        },
      ],
    })
    const fp = join(outDir, 'directional_stats.md')
    expect(existsSync(fp)).toBe(true)
    const md = readFileSync(fp, 'utf8')
    expect(md).toContain('Directional scores by thematic proximity')
    expect(md).toContain('Stance × quality cross-tab')
    db.close()
  })

  it('does NOT write directional_stats.md when judgedScores are absent (normal path)', () => {
    const { db, experimentId } = seedExperiment({ rubric: sampleRubric })
    markAllOk(db, experimentId)
    const outDir = join(mkdtempSync(join(tmpdir(), 'pb-')), 'run-export')
    expect(() =>
      exportAll(db, experimentId, outDir, {
        adapterVersion: '1',
        generatedAt: 1,
        judgingQuestion: 'Q?',
      }),
    ).not.toThrow()
    expect(existsSync(join(outDir, 'directional_stats.md'))).toBe(false)
    db.close()
  })
})

describe('barrel exports', () => {
  it('re-exports the public functions', async () => {
    const mod = await import('./index.js')
    for (const name of [
      'collectDataset',
      'writeDatasetJsonl',
      'buildBlindedPack',
      'writeBlindedPack',
      'buildManifest',
      'writeManifest',
      'computeMetricCells',
      'renderSummaryStats',
      'writeSummaryStats',
      'renderRubric',
      'writeRubric',
      'renderDirectionalRubric',
      'writeDirectionalRubric',
      'renderDirectionalByProximity',
      'renderStanceQualityCrossTab',
      'writeDirectionalStats',
      'exportAll',
    ]) {
      expect(typeof (mod as Record<string, unknown>)[name]).toBe('function')
    }
  })
})
