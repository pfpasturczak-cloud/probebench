import type { Run } from './data'

/**
 * Cell-level aggregation for the chart kit — the browser-side analogue of the
 * engine's `src/metrics/aggregate.ts`, with identical sample-sd semantics. Kept
 * probe-agnostic: callers pass an accessor for whichever metric a chart needs,
 * so no metric name is hardcoded here.
 */

/** Summary statistics for a group of values. */
export interface CellStat {
  n: number
  mean: number
  sd: number
}

/**
 * Mean and SAMPLE standard deviation (divided by n-1) of `values`.
 *
 * Sample sd because each cell is a sample of repeated draws, not a population.
 * sd is 0 when n <= 1; empty input yields { n: 0, mean: 0, sd: 0 }. Mirrors
 * `meanSd` in the engine so app and export agree to the last digit.
 */
export function meanSd(values: number[]): CellStat {
  const n = values.length
  if (n === 0) return { n: 0, mean: 0, sd: 0 }

  const mean = values.reduce((sum, v) => sum + v, 0) / n
  if (n <= 1) return { n, mean, sd: 0 }

  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (n - 1)
  return { n, mean, sd: Math.sqrt(variance) }
}

/** A partial cell selector; any omitted axis is a wildcard. */
export interface CellSpec {
  model?: string
  condition?: string
  task?: string
}

/**
 * Mean/sd of one metric over the runs matching `spec`.
 *
 * `spec` filters by any subset of (model, condition, task); an empty spec means
 * every run. `metric` reads the value from a run and may return `undefined`
 * (e.g. an unjudged run's `judge?.mean`) — those runs are excluded from the
 * aggregate rather than counted as 0, so an unjudged cell reports n it actually
 * has, not a deflated mean.
 */
export function cellMean(runs: Run[], spec: CellSpec, metric: (run: Run) => number | undefined): CellStat {
  const values: number[] = []
  for (const r of runs) {
    if (spec.model !== undefined && r.model !== spec.model) continue
    if (spec.condition !== undefined && r.condition !== spec.condition) continue
    if (spec.task !== undefined && r.task !== spec.task) continue
    const v = metric(r)
    if (v !== undefined) values.push(v)
  }
  return meanSd(values)
}
