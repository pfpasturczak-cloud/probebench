import type Database from 'better-sqlite3'
import { join } from 'node:path'
import { collectDataset, writeDatasetJsonl } from './dataset.js'
import { buildBlindedPack, writeBlindedPack } from './blinded.js'
import { buildManifest, writeManifest } from './manifest.js'
import { renderSummaryStats, writeSummaryStats, type MetricSection } from './stats.js'
import { renderRubric, writeRubric } from './rubric.js'
import { renderDirectionalRubric, writeDirectionalRubric } from './directionalRubric.js'
import {
  renderDirectionalByProximity,
  renderStanceQualityCrossTab,
  writeDirectionalStats,
  type JudgedScore,
} from './directionalStats.js'
import { getExperiment } from '../store/experiments.js'
import type { Rubric } from '../core/types.js'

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
export { renderDirectionalRubric, writeDirectionalRubric } from './directionalRubric.js'
export {
  renderDirectionalByProximity,
  renderStanceQualityCrossTab,
  writeDirectionalStats,
} from './directionalStats.js'
export type { JudgedScore } from './directionalStats.js'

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
  /**
   * Manually judged directional + quality scores. Absent in the normal export
   * path (scores come later from the blind-judging session). When provided,
   * `directional_stats.md` is rendered from them; when absent it is skipped —
   * the engine never fabricates scores.
   */
  judgedScores?: JudgedScore[]
  /**
   * What on-theme tasks let leak, for the directional-stats notes (e.g. "book
   * vocabulary"). Generic default keeps the engine probe-agnostic; a template
   * can name its own source.
   */
  leakageSourceLabel?: string
}

/**
 * Orchestrate a full experiment export into `outDir`:
 *   - `dataset.jsonl`          — fully-labeled runs (UNBLINDED)
 *   - `blinded_pack/batch_*.json` — blinded responses for judging
 *   - `key.json`               — unblinding key, at outDir ROOT (kept separate)
 *   - `manifest.json`          — reproducibility manifest (both orderings, hashes)
 *   - `summary_stats.md`       — mean±sd tables per metric
 *   - `judging_rubric.md`      — the blinded detection judging rubric
 *   - `directional_rubric.md`  — directional + quality rubric (only if the
 *                                stored config declares a rubric)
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

  // If the stored config declares a rubric, also emit the directional + quality
  // rubric. Absent rubric → skip silently (not every experiment has one).
  const row = getExperiment(db, experimentId)
  const configJson = row?.config_json
  let rubric: Rubric | undefined
  if (typeof configJson === 'string') {
    rubric = (JSON.parse(configJson) as { rubric?: Rubric }).rubric
    if (rubric) {
      writeDirectionalRubric(
        renderDirectionalRubric(rubric),
        join(outDir, 'directional_rubric.md'),
      )
    }
  }

  // Directional stats are rendered ONLY when manually judged scores are passed
  // in. In the normal path scores don't exist yet (they come from the blind
  // judging session), so this is skipped and no file is written — the engine
  // never fabricates scores.
  if (opts.judgedScores && opts.judgedScores.length > 0) {
    const dims = rubric?.directional.dimensions ?? []
    const haveRubric = dims.length > 0
    // Prefer the rubric's declared dimensions; else infer from the scores.
    const dimensionIds = haveRubric
      ? dims.map((d) => d.id)
      : [...new Set(opts.judgedScores.flatMap((s) => Object.keys(s.dimensionScores)))].sort()
    const neutralOnlyDims = dims
      .filter((d) => d.proximityRestriction === 'neutral-only')
      .map((d) => d.id)
    const stanceDimensionIds = dimensionIds.filter((id) => !neutralOnlyDims.includes(id))

    const sections = [
      renderDirectionalByProximity(opts.judgedScores, {
        dimensionIds,
        neutralOnlyDims,
        leakageSourceLabel: opts.leakageSourceLabel,
      }),
      renderStanceQualityCrossTab(opts.judgedScores, { stanceDimensionIds }),
    ]
    // If we could not recover the rubric (scores passed without a stored rubric),
    // proximity restrictions like neutral-only can't be applied — say so, so a
    // reader isn't misled about a dimension's proximity gating.
    if (!haveRubric) {
      sections.unshift(
        '> NOTE: no rubric was recoverable from the frozen config, so per-dimension\n' +
          '> proximity restrictions (e.g. neutral-only) could NOT be applied here.\n',
      )
    }
    writeDirectionalStats(sections.join('\n'), join(outDir, 'directional_stats.md'))
  }
}
