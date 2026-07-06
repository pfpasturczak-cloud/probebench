import type { ReportData } from '../data'

/**
 * The chart-kit contract. Every chart is a framework-free module: it renders
 * itself into a host element from a normalized {@link ReportData}, and it
 * DECLARES its own data requirements. That single `requires` mechanism drives
 * the report composer's availability gating — a chart that can't run on the
 * loaded data explains why, in one string.
 *
 * Framework-free is deliberate: the same modules are inlined into the standalone
 * findings export, which runs without React. The Reader wraps them in one thin
 * <Chart> component; the export calls `render` directly.
 */

/** The outcome of a chart's requirements check against a dataset. */
export type Requirement = { ok: true } | { ok: false; reason: string }

/** Options a host may pass to a chart's render. All optional; charts default. */
export interface ChartOpts {
  /** Which metric to plot, by key (e.g. 'reasoningTokens', 'judge'). Chart-defined default. */
  metric?: string
  /** Called when the user selects an individual run (a per-run dot). */
  onSelectRun?: (runId: string) => void
  /** Called when the user selects a (model, condition) cell (e.g. a slope endpoint). */
  onSelectCell?: (model: string, condition: string) => void
  /** Visual skin. 'light' is the editorial app default; 'dark' is the poster. */
  skin?: 'light' | 'dark'
  /** When true, charts render their final state without entrance/loop motion. */
  reducedMotion?: boolean
}

/** A chart's identity + its self-declared requirements. */
export interface ChartMeta {
  id: string
  title: string
  requires: (data: ReportData) => Requirement
}

/** Cleanup handle returned by a chart's render; idempotent, empties the host. */
export type Cleanup = () => void

/** One chart module: metadata plus a render that returns its cleanup. */
export interface ChartModule {
  meta: ChartMeta
  render: (host: HTMLElement, data: ReportData, opts?: ChartOpts) => Cleanup
}
