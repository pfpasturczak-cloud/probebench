import { z } from 'zod'

// ---------------------------------------------------------------------------
// report.json — a study's report composition (which charts the report includes
// and which skin it wears). Written by the composer in the Reader, read back by
// the composer and by the findings-export endpoint. Lives at
// `out/<exp>/report.json`; its absence means "no composition saved — default to
// every available chart", handled by the caller.
//
// This is the ENGINE-side authority for which chart ids are valid, so the server
// can reject an unknown id without importing the web chart registry. The web
// registry (`web/src/viz/charts/index.ts`) stays a subset of this list; a web
// test asserts that.
// ---------------------------------------------------------------------------

/** The seven canonical chart ids (design doc). Source of truth for validation. */
export const KNOWN_CHART_IDS = ['slope', 'strip', 'bubble', 'radar', 'agree', 'flow', 'map'] as const

export type ChartId = (typeof KNOWN_CHART_IDS)[number]
export type Skin = 'light' | 'dark'

/** A parsed, validated report.json document. */
export interface ReportConfig {
  version: number
  charts: ChartId[]
  skin: Skin
}

const ReportConfigSchema = z.object({
  version: z.number(),
  // Every id must be one the kit knows; an unknown id is a client error.
  charts: z.array(z.enum(KNOWN_CHART_IDS)),
  skin: z.enum(['light', 'dark']),
})

/**
 * Parse and validate a report.json string (or already-parsed value) into a
 * {@link ReportConfig}. Throws on a structural mismatch or an unknown chart id.
 * Accepts a string (from disk) or an object (from a request body).
 */
export function parseReportConfig(input: string | unknown): ReportConfig {
  const raw: unknown = typeof input === 'string' ? JSON.parse(input) : input
  return ReportConfigSchema.parse(raw)
}
