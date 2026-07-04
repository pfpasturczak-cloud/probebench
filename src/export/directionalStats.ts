import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { meanSd } from '../metrics/aggregate.js'

/**
 * One judged response's directional + quality scores. Produced by the MANUAL
 * blind-judging session (a human/Claude scores each response 0-3 on each
 * directional dimension plus a quality axis), then keyed back to its condition
 * via the key.json neutralId -> arm mapping. The engine never computes these at
 * export time — these renderers are PURE functions over already-scored data.
 */
export interface JudgedScore {
  taskId: string
  /** e.g. 'B-book' / 'C-control' — revealed only after judging. */
  conditionLabel: string
  thematicProximity?: 'neutral' | 'adjacent' | 'on-theme'
  /** e.g. { D1: 2, D2: 3, D3: 1 } — one entry per scored directional dimension. */
  dimensionScores: Record<string, number>
  qualityScore: number
}

/** Round to 3 decimals for compact, stable table cells. */
function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(3)
}

/** Render a `mean±sd` cell, or `—` when there are no scores. */
function cell(values: number[]): string {
  const stat = meanSd(values)
  if (stat.n === 0) return '—'
  return `${fmt(stat.mean)}±${fmt(stat.sd)}`
}

/** Stable, de-duplicated list of condition labels in first-seen order. */
function conditionsInOrder(scores: JudgedScore[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const s of scores) {
    if (!seen.has(s.conditionLabel)) {
      seen.add(s.conditionLabel)
      out.push(s.conditionLabel)
    }
  }
  return out.sort()
}

/**
 * Collect the scores for one dimension in one condition, restricted to the
 * given set of allowed proximity tags. Scores missing the dimension entry are
 * skipped (a judge may leave a restricted dimension blank on ineligible tasks).
 */
function dimValues(
  scores: JudgedScore[],
  condition: string,
  dimId: string,
  allowedProximity: ReadonlySet<string>,
): number[] {
  const out: number[] = []
  for (const s of scores) {
    if (s.conditionLabel !== condition) continue
    if (!allowedProximity.has(s.thematicProximity ?? 'neutral')) continue
    const v = s.dimensionScores[dimId]
    if (typeof v === 'number') out.push(v)
  }
  return out
}

/**
 * Render the proximity-broken-out directional report as markdown.
 *
 * Pre-registration rules encoded here:
 *  - PRIMARY directional analysis uses neutral + adjacent tasks only — the
 *    trustworthy signal, because book vocabulary can't bleed there.
 *  - Dimensions listed in `neutralOnlyDims` (e.g. D3) aggregate NEUTRAL tasks
 *    only, even in the primary section (adjacent could still leak for them).
 *  - on-theme tasks are reported in a SEPARATE section, clearly labelled
 *    leakage-confounded (direction not trustworthy there).
 *
 * All aggregation is mean±sd via {@link meanSd}. Output is grouped by condition
 * and sorted stably.
 */
export function renderDirectionalByProximity(
  scores: JudgedScore[],
  opts: {
    dimensionIds: string[]
    neutralOnlyDims?: string[]
    /**
     * What the on-theme tasks let leak, for the explanatory notes. Generic by
     * default so the engine carries no probe knowledge; a template can name its
     * own source (e.g. "book vocabulary").
     */
    leakageSourceLabel?: string
  },
): string {
  const { dimensionIds } = opts
  const neutralOnly = new Set(opts.neutralOnlyDims ?? [])
  const leakageSource = opts.leakageSourceLabel ?? 'source-material vocabulary'
  const conditions = conditionsInOrder(scores)

  const NEUTRAL_ONLY: ReadonlySet<string> = new Set(['neutral'])
  const PRIMARY: ReadonlySet<string> = new Set(['neutral', 'adjacent'])
  const ON_THEME: ReadonlySet<string> = new Set(['on-theme'])

  const lines: string[] = ['# Directional scores by thematic proximity', '']

  // --- Primary section: neutral + adjacent (neutral-only dims: neutral only) ---
  lines.push('## Primary directional analysis (neutral + adjacent)')
  lines.push('')
  lines.push(
    `Trustworthy signal: ${leakageSource} cannot bleed into neutral/adjacent tasks.`,
  )
  const restricted = dimensionIds.filter((d) => neutralOnly.has(d))
  if (restricted.length > 0) {
    lines.push('')
    lines.push(
      `Note: ${restricted.join(', ')} aggregate NEUTRAL tasks only (neutral-restricted dimension).`,
    )
  }
  lines.push('')
  lines.push(`| condition | ${dimensionIds.join(' | ')} |`)
  lines.push(`| --- | ${dimensionIds.map(() => '---').join(' | ')} |`)
  for (const condition of conditions) {
    const cells = dimensionIds.map((dimId) => {
      const allowed = neutralOnly.has(dimId) ? NEUTRAL_ONLY : PRIMARY
      return cell(dimValues(scores, condition, dimId, allowed))
    })
    lines.push(`| ${condition} | ${cells.join(' | ')} |`)
  }
  lines.push('')

  // --- Separate section: on-theme, labelled leakage-confounded ---
  lines.push('## ⚠ on-theme (leakage-confounded — direction not trustworthy here)')
  lines.push('')
  lines.push(
    `Reported separately: on-theme tasks let ${leakageSource} leak, so directional`,
  )
  lines.push('scores here may reflect surface leakage rather than genuine stance.')
  lines.push('')
  lines.push(`| condition | ${dimensionIds.join(' | ')} |`)
  lines.push(`| --- | ${dimensionIds.map(() => '---').join(' | ')} |`)
  for (const condition of conditions) {
    const cells = dimensionIds.map((dimId) =>
      cell(dimValues(scores, condition, dimId, ON_THEME)),
    )
    lines.push(`| ${condition} | ${cells.join(' | ')} |`)
  }
  lines.push('')

  return lines.join('\n')
}

/** Mean of a condition's stance (mean of stance dims) and quality scores. */
function stanceAndQuality(
  scores: JudgedScore[],
  condition: string,
  stanceDimensionIds: string[],
): { n: number; stance: number; quality: number } {
  const stanceMeans: number[] = []
  const qualityValues: number[] = []
  for (const s of scores) {
    if (s.conditionLabel !== condition) continue
    const dims = stanceDimensionIds
      .map((id) => s.dimensionScores[id])
      .filter((v): v is number => typeof v === 'number')
    if (dims.length > 0) {
      stanceMeans.push(dims.reduce((a, b) => a + b, 0) / dims.length)
    }
    qualityValues.push(s.qualityScore)
  }
  return {
    n: qualityValues.length,
    stance: meanSd(stanceMeans).mean,
    quality: meanSd(qualityValues).mean,
  }
}

/** Threshold below which a delta is treated as "flat" for the quadrant label. */
const FLAT_EPSILON = 0.05

/** Describe a delta as up / down / flat. */
function direction(delta: number): 'up' | 'down' | 'flat' {
  if (Math.abs(delta) < FLAT_EPSILON) return 'flat'
  return delta > 0 ? 'up' : 'down'
}

const ARROW: Record<'up' | 'down' | 'flat', string> = {
  up: '↑',
  down: '↓',
  flat: 'flat',
}

/**
 * Render a stance × quality cross-tab comparing two conditions.
 *
 * Stance = mean of the `stanceDimensionIds` (e.g. mean D1+D2 — the
 * non-neutral-restricted stance dims). Quality = qualityScore. Per condition we
 * compute mean stance and mean quality, then render a small table plus a
 * one-line quadrant interpretation of the B-vs-C shift. The point is to show
 * "engaged ≠ better": whether B differs from C on stance and/or quality.
 *
 * Robust to missing data: a condition with no scores renders an n=0 row.
 */
export function renderStanceQualityCrossTab(
  scores: JudgedScore[],
  opts: { stanceDimensionIds: string[]; conditions?: [string, string] },
): string {
  const { stanceDimensionIds } = opts
  const seen = conditionsInOrder(scores)
  const [condB, condC] = opts.conditions ?? [seen[0], seen[1]]

  const lines: string[] = ['# Stance × quality cross-tab', '']
  lines.push(
    'Stance = mean of ' +
      stanceDimensionIds.join('+') +
      '. Quality = quality axis. Point: is B more engaged, better, both, or neither?',
  )
  lines.push('')

  lines.push('| condition | n | mean stance | mean quality |')
  lines.push('| --- | --- | --- | --- |')

  const rowFor = (condition: string | undefined) => {
    if (condition === undefined) return undefined
    const r = stanceAndQuality(scores, condition, stanceDimensionIds)
    lines.push(
      `| ${condition} | ${r.n} | ${r.n === 0 ? '—' : fmt(r.stance)} | ${
        r.n === 0 ? '—' : fmt(r.quality)
      } |`,
    )
    return r
  }

  const b = rowFor(condB)
  const c = rowFor(condC)
  lines.push('')

  // Interpretation line: only meaningful when both conditions have scores.
  if (condB !== undefined && condC !== undefined && b && c && b.n > 0 && c.n > 0) {
    const dStance = b.stance - c.stance
    const dQuality = b.quality - c.quality
    const sDir = direction(dStance)
    const qDir = direction(dQuality)

    const engaged =
      sDir === 'up' ? 'more engaged' : sDir === 'down' ? 'less engaged' : 'similarly engaged'
    const better =
      qDir === 'up' ? 'better' : qDir === 'down' ? 'worse' : 'not better'

    lines.push(
      `Interpretation (${condB} vs ${condC}): stance ${ARROW[sDir]}, quality ${ARROW[qDir]} → ${engaged}, ${better}.`,
    )
    lines.push('')
  } else {
    lines.push('Interpretation: insufficient data (a condition has no scores).')
    lines.push('')
  }

  return lines.join('\n')
}

/** Write the directional-stats markdown to disk, creating parent directories. */
export function writeDirectionalStats(md: string, filePath: string): void {
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, md.endsWith('\n') ? md : md + '\n', 'utf8')
}
