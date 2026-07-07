import type { ChartModule } from './types'
import { slope } from './slope'
import { strip } from './strip'
import { bubble } from './bubble'
import { map } from './map'
import { flow } from './flow'
import { radar } from './radar'
import { agree } from './agree'

/**
 * The chart registry. Charts append themselves here in declaration order; the
 * report composer lists them in this order. A single source of truth for "which
 * charts exist" that both the Reader and the standalone export consume.
 */

/** Throw if any two modules share an id — ids are identity keys everywhere. */
export function assertUniqueIds(modules: ChartModule[]): void {
  const seen = new Set<string>()
  for (const m of modules) {
    if (seen.has(m.meta.id)) throw new Error(`duplicate chart id: ${m.meta.id}`)
    seen.add(m.meta.id)
  }
}

// Charts are added to this array as they are implemented (Tasks 1.2+).
export const CHARTS: ChartModule[] = [slope, strip, bubble, radar, agree, flow, map]

assertUniqueIds(CHARTS)

/** Look up a registered chart by id, or undefined if none matches. */
export function chartById(id: string): ChartModule | undefined {
  return CHARTS.find((c) => c.meta.id === id)
}

export type { ChartModule, ChartMeta, ChartOpts, Cleanup, Requirement } from './types'
