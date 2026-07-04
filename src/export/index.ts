import type Database from 'better-sqlite3'
import { join } from 'node:path'
import { collectDataset, writeDatasetJsonl } from './dataset.js'
import { buildBlindedPack, writeBlindedPack } from './blinded.js'
import { buildManifest, writeManifest } from './manifest.js'
import { renderSummaryStats, writeSummaryStats, type MetricSection } from './stats.js'
import { renderRubric, writeRubric } from './rubric.js'

// --- Public re-exports ---
export { collectDataset, writeDatasetJsonl } from './dataset.js'
export type { DatasetRow } from './dataset.js'
export { buildBlindedPack, writeBlindedPack } from './blinded.js'
export type { BlindedItem, KeyEntry, BlindedPack } from './blinded.js'
export { buildManifest, writeManifest } from './manifest.js'
export type { ManifestMeta } from './manifest.js'
export { computeMetricCells, renderSummaryStats, writeSummaryStats } from './stats.js'
export type { MetricSection } from './stats.js'
export { renderRubric, writeRubric } from './rubric.js'

/** Options for {@link exportAll}. */
export interface ExportAllOptions {
  adapterVersion: string
  /** epoch millis — injected, never read from the clock inside export logic. */
  generatedAt: number
  judgingQuestion: string
  /** Pre-aggregated metric cells to render into summary_stats.md (default none). */
  metricSections?: MetricSection[]
  /** Per-batch response-text char budget for the blinded pack. */
  batchCharBudget?: number
}

/**
 * Orchestrate a full experiment export into `outDir`:
 *   - `dataset.jsonl`          — fully-labeled runs (UNBLINDED)
 *   - `blinded_pack/batch_*.json` — blinded responses for judging
 *   - `key.json`               — unblinding key, at outDir ROOT (kept separate)
 *   - `manifest.json`          — reproducibility manifest (both orderings, hashes)
 *   - `summary_stats.md`       — mean±sd tables per metric
 *   - `judging_rubric.md`      — the blinded judging rubric
 *
 * All timestamps are injected via `opts.generatedAt`; this function calls no
 * clock. Every writer creates its parent directories, so `outDir` need not
 * pre-exist.
 */
export function exportAll(
  db: Database.Database,
  experimentId: string,
  outDir: string,
  opts: ExportAllOptions,
): void {
  writeDatasetJsonl(collectDataset(db, experimentId), join(outDir, 'dataset.jsonl'))

  writeBlindedPack(
    buildBlindedPack(db, experimentId, { batchCharBudget: opts.batchCharBudget }),
    outDir,
  )

  writeManifest(
    buildManifest(db, experimentId, {
      adapterVersion: opts.adapterVersion,
      generatedAt: opts.generatedAt,
    }),
    join(outDir, 'manifest.json'),
  )

  writeSummaryStats(
    renderSummaryStats(opts.metricSections ?? []),
    join(outDir, 'summary_stats.md'),
  )

  writeRubric(renderRubric(opts.judgingQuestion), join(outDir, 'judging_rubric.md'))
}
